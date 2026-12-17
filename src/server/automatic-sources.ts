import { getRequestNumbering, isNumberingUsedByFiles } from '../shared/download-request'
import { compareBySeasonAndNumber, formatSingleCode } from '../shared/episodes'
import type { Episode, SeasonAndEpisodeNumber } from '../shared/episodes'
import { getNamesWithoutConflict } from '../shared/selection'
import { loadCandidates, saveFailedAttempt, saveSearchCandidates, toSeriesRelease } from './candidates'
import {
  loadFollowedSeries,
  loadJobs,
  loadOwnerSearchTitles,
  loadSources,
  loadStoredCodes,
  saveSeriesSearchTime,
} from './db'
import type { Db } from './db'
import { startRequestedJob } from './download'
import type { AddedReason, DownloadRequest } from './download'
import { getEpisodeStatus } from './episode-status'
import { getErrorText } from './errors'
import { passesGate, WITHOUT_FILES } from './gate'
import type { GateRelease } from './gate'
import { getDownloadingEpisodeIds, parseJob } from './jobs'
import type { Numbering } from './mapping'
import type { Services } from './jobs'
import { runPreview } from './preview'
import type { KeptPreviews, PreviewAnswer, PreviewVideo } from './preview'
import { compareSeriesReleases } from './release-rules'
import { buildSeriesSearchItem, buildWithRussianTitle } from './release-search'
import type { ReleaseSearches } from './release-search'
import { NO_ROUND_CANDIDATES } from './round-candidates'
import type { RoundCandidates } from './round-candidates'
import type { Candidate, FollowedSeries, Source } from './schema'
import type { EpisodeFile, SonarrSeries } from './sonarr'
import { compareSources, findSourceOfNewTorrent } from './sources'
import { getStatisticsEpisodes } from './state'
import { getFollowedSeriesStatistics } from './statistics'
import { toStoredTime } from './time'
import { ALL_UNKNOWN, buildIsKept } from './watch-states'

/** A stalled series gets at most one daily search in this time. */
export const DAILY_SEARCH_PAUSE_MILLISECONDS = 24 * 60 * 60 * 1000

/** What the plan needs of a followed series. */
export type AutomaticSourceSeries = {
  /** The status of the series in Sonarr, for example 'continuing' or 'ended'. */
  status: string
  /** The time when following started. */
  startedAt: string
  isStalled: boolean
  /** An unmonitored season gets no automatic work. */
  monitoredSeasonNumbers: readonly number[]
  /** The episode files of the series. Their release groups give the group that the library has. */
  files: readonly Pick<EpisodeFile, 'seasonNumber' | 'releaseGroup'>[]
}

/** A candidate that becomes a source of the season, with the reason. */
export type AutomaticSourceChoice = {
  candidate: Candidate
  seasonNumber: number
  reason: AddedReason
  /**
   * The selected files of the torrent must cover one of these episodes, because the title of a topic can name more
   * episodes than its files have. The reason 'russianOverEnglish' needs no missing episode, so it gives nothing.
   */
  episodesToCover: readonly SeasonAndEpisodeNumber[] | null
}

/** The release must be for the item. A candidate always is, and so is a nyaa row that the list by AniDB id gave. */
export function toGateRelease(release: Pick<GateRelease, 'provider' | 'facts'>): GateRelease {
  return { provider: release.provider, facts: release.facts, isMovie: false, isForItem: true }
}

/**
 * True when the release failed the gate with this info hash. Without an info hash the service cannot see a change of
 * the torrent, so a release that failed with any torrent counts as failed until it gets a new info hash.
 */
export function hasFailedWithCurrentInfoHash(failedGateInfoHash: string | null, infoHash: string | null): boolean {
  return failedGateInfoHash !== null && (infoHash === null || infoHash === failedGateInfoHash)
}

/** A text that is no date counts as no air date, so the episode never counts as new. */
export function isNewEpisode(episode: Pick<Episode, 'airDateUtc'>, startedAt: string): boolean {
  return Date.parse(episode.airDateUtc ?? '') > Date.parse(startedAt)
}

/**
 * A candidate can become a source without the owner when all of these are true:
 * - It is no nyaa release, because a nyaa release is always one job.
 * - It has no proposed numbering, because only the owner can confirm such a numbering.
 * - It did not fail the gate with its current info hash. A row without an info hash shows a change of the torrent
 *   only by a new title or a new size, and that change ends the failure.
 * - Its title facts pass the gate. The files of the torrent are known only after the download.
 */
function canBecomeSource(candidate: Candidate): boolean {
  if (candidate.provider === 'nyaa' || candidate.proposedSeasonNumber !== null) return false
  if (hasFailedWithCurrentInfoHash(candidate.failedGateInfoHash, candidate.infoHash)) return false
  return passesGate(toGateRelease(candidate), WITHOUT_FILES).isPassed
}

export function isSameEpisode(first: SeasonAndEpisodeNumber, second: SeasonAndEpisodeNumber): boolean {
  return compareBySeasonAndNumber(first, second) === 0
}

/** The candidates in the series sort for one season. */
function sortForSeason(
  candidates: readonly Candidate[],
  missingOfSeason: readonly Episode[],
  filesOfSeason: readonly Pick<EpisodeFile, 'seasonNumber' | 'releaseGroup'>[],
): Candidate[] {
  const sorted = candidates.map((candidate) => ({ candidate, release: toSeriesRelease(candidate, missingOfSeason, filesOfSeason) }))
  return sorted.sort((first, second) => compareSeriesReleases(first.release, second.release)).map((item) => item.candidate)
}

function getSeasonNumbers(candidate: Candidate): number[] {
  return candidate.episodes.map((episode) => episode.seasonNumber)
}

/**
 * The candidates that become sources of a followed series, at most one for each season. For each season the first
 * reason that a candidate meets gives the choice, and the first candidate of the series sort is taken:
 * 1. "noActiveSource": the season has no active source. The candidate covers a missing episode of the season that
 *    aired after following started.
 * 2. "stalled": the series is stalled. The candidate covers such an episode too.
 * 3. "russianOverEnglish": the candidate has known Russian subtitles and covers the season. The current source of the
 *    season has English or unseen subtitles. A current source with no stored level does not count. The current source
 *    is the active source of the season with the highest priority, then the lowest rank.
 * An ended series and an unmonitored season get no source. A candidate becomes a source of one season only. A
 * candidate that covers a season of an earlier choice is not taken, so that no season gets two new active sources.
 */
export function getAutomaticSourcePlan(
  series: AutomaticSourceSeries,
  candidatesOfSeries: readonly Candidate[],
  sourcesOfSeries: readonly Source[],
  missingEpisodes: readonly Episode[],
): AutomaticSourceChoice[] {
  if (series.status === 'ended') return []
  const isNew = (episode: Episode) => isNewEpisode(episode, series.startedAt)
  const usable = candidatesOfSeries.filter(canBecomeSource)
  const seasonNumbers = [...new Set(usable.flatMap(getSeasonNumbers))].filter((seasonNumber) =>
    series.monitoredSeasonNumbers.includes(seasonNumber),
  )
  const choices: AutomaticSourceChoice[] = []
  const chosenSeasons = new Set<number>()
  for (const seasonNumber of seasonNumbers.sort((first, second) => first - second)) {
    const missingOfSeason = missingEpisodes.filter((episode) => episode.seasonNumber === seasonNumber)
    const newMissing = missingOfSeason.filter(isNew)
    const coversNewMissing = (candidate: Candidate) =>
      candidate.episodes.some((episode) => newMissing.some((missing) => isSameEpisode(missing, episode)))
    const [currentSource] = sourcesOfSeries
      .filter((source) => !source.isPaused && source.seasons.includes(seasonNumber))
      .sort(compareSources)
    const currentLevel = currentSource?.subtitleLevel ?? null
    const isRussianOverEnglish = (candidate: Candidate) =>
      candidate.facts.subtitleLevel.value === 'knownRussian' &&
      candidate.episodes.some((episode) => episode.seasonNumber === seasonNumber)
    const rules: [AddedReason, boolean, (candidate: Candidate) => boolean, Episode[] | null][] = [
      ['noActiveSource', currentSource === undefined, coversNewMissing, newMissing],
      ['stalled', series.isStalled, coversNewMissing, newMissing],
      ['russianOverEnglish', currentLevel === 'englishOnly' || currentLevel === 'unseen', isRussianOverEnglish, null],
    ]
    const left = usable.filter((candidate) => !getSeasonNumbers(candidate).some((season) => chosenSeasons.has(season)))
    const filesOfSeason = series.files.filter((file) => file.seasonNumber === seasonNumber)
    for (const [reason, isApplied, isTaken, episodesToCover] of rules) {
      const [first] = isApplied ? sortForSeason(left.filter(isTaken), missingOfSeason, filesOfSeason) : []
      if (first === undefined) continue
      choices.push({ candidate: first, seasonNumber, reason, episodesToCover })
      for (const season of getSeasonNumbers(first)) chosenSeasons.add(season)
      break
    }
  }
  return choices
}

const NO_KEPT_RELEASES = { findRelease: () => undefined }

type RequestNumbering = Exclude<Numbering, { kind: 'automatic' }>

/** The numbering of a download request when the files of the preview pass the gate, or else the reason of the failure. */
export function checkPreviewGate(release: GateRelease, preview: PreviewAnswer): { numbering: RequestNumbering } | { reason: string } {
  const gateFiles = preview.files.map(({ path, video }) => ({ name: path, video }))
  const videos = preview.files.flatMap(({ video }) => (video === null ? [] : [{ video }]))
  const gate = passesGate(release, {
    result: { files: gateFiles },
    numbering: preview.numbering,
    isNumberingUsed: isNumberingUsedByFiles(videos),
  })
  if (!gate.isPassed) return { reason: gate.reason }
  const numbering = getRequestNumbering(preview)
  if (numbering === undefined || numbering.kind === 'automatic') {
    return { reason: 'The preview of the release found no numbering. Preview the release on the page and confirm the numbering.' }
  }
  return { numbering }
}

/**
 * The numbering of the request when the preview of the candidate can become a source, or else the reason why it
 * cannot. Each reason comes again for the same torrent.
 */
function checkAttempt(
  db: Db,
  seriesId: number,
  candidate: Candidate,
  preview: PreviewAnswer,
  keptPreviews: KeptPreviews,
  episodesToCover: readonly SeasonAndEpisodeNumber[] | null,
): { numbering: RequestNumbering } | { reason: string } {
  const videos = preview.files.flatMap(({ video }) => (video === null ? [] : [{ video }]))
  const gate = checkPreviewGate(toGateRelease(candidate), preview)
  if ('reason' in gate) return gate
  const { numbering } = gate
  const kept = keptPreviews.get(preview.infoHash)
  const sourceOfTorrent =
    kept === undefined ? undefined : findSourceOfNewTorrent(loadSources(db), seriesId, { ...kept, infoHash: preview.infoHash })
  if (sourceOfTorrent !== undefined) {
    return { reason: 'The torrent of the candidate is already a source. Dismiss the candidate on the page.' }
  }
  if (episodesToCover === null) return { numbering }
  const isCovered = (episode: SeasonAndEpisodeNumber) => episodesToCover.some((item) => isSameEpisode(item, episode))
  if (!videos.some(({ video }) => video.isSelected && video.episodes.some(isCovered))) {
    return {
      reason:
        'The files of the torrent cover no missing episode that aired after following started. ' +
        'Preview the candidate on the page to download its files.',
    }
  }
  return { numbering }
}

/**
 * Previews the candidate in the way that the owner does, applies the gate to the files and adds the topic as a source
 * of the series. The new source has the priority 0, so it replaces no library file: its job gets only the missing
 * episodes that the preview selects. These include missing episodes that aired before following started. A candidate
 * that fails the gate or another check of the torrent stays a candidate, with the info hash and the reason of the attempt.
 */
async function addAutomaticSource(
  db: Db,
  services: Services,
  seriesId: number,
  choice: Pick<AutomaticSourceChoice, 'candidate' | 'reason' | 'episodesToCover'>,
  episodes: readonly Episode[],
): Promise<void> {
  const { candidate, reason } = choice
  const keptPreviews: KeptPreviews = new Map()
  const previewRequest = { seriesId, input: { kind: 'candidate', id: candidate.id } } as const
  const preview = await runPreview(db, services, previewRequest, keptPreviews, NO_KEPT_RELEASES)
  const attempt = checkAttempt(db, seriesId, candidate, preview, keptPreviews, choice.episodesToCover)
  if ('reason' in attempt) {
    saveFailedAttempt(db, candidate.id, preview.infoHash, attempt.reason)
    services.log.info(`The candidate "${candidate.title}" of the series ${seriesId} did not become a source: ${attempt.reason}`)
    return
  }
  const request = buildDownloadRequest(seriesId, preview, attempt.numbering, {
    isFollowOn: true,
    episodesToCover: null,
    isKept: buildIsKept(episodes, ALL_UNKNOWN),
  })
  await startRequestedJob(db, services, request, keptPreviews, 'service', reason)
}

/**
 * The download request of the files that the preview selects. With episodes to cover, the request selects the files
 * that hold one of these episodes instead. The preview does not select the file of an episode that has a file, and a
 * replacement needs it. A file that holds an episode whose library file must stay is never selected. It also takes
 * no part in the choice among files for the same episode, so another file can still give that episode.
 */
export function buildDownloadRequest(
  seriesId: number,
  preview: PreviewAnswer,
  numbering: RequestNumbering,
  {
    isFollowOn,
    episodesToCover,
    isKept,
  }: {
    isFollowOn: boolean
    episodesToCover: readonly SeasonAndEpisodeNumber[] | null
    isKept: (episode: SeasonAndEpisodeNumber) => boolean
  },
): DownloadRequest {
  const videos = preview.files.flatMap(({ path, video }) => (video === null ? [] : [{ path, video }]))
  const isToCover = (episode: SeasonAndEpisodeNumber) =>
    episodesToCover?.some((item) => isSameEpisode(item, episode)) ?? false
  const statuses = new Map(preview.episodes.map((episode) => [formatSingleCode(episode), episode.status]))
  const isMissing = (episode: SeasonAndEpisodeNumber) => statuses.get(formatSingleCode(episode)) === 'missing'
  const allowedVideos = videos.filter(({ video }) => !video.episodes.some(isKept))
  const names = getNamesWithoutConflict(
    allowedVideos.map(({ path, video }) => ({ name: path, kind: video.kind, episodes: video.episodes })),
    episodesToCover === null ? isMissing : isToCover,
  )
  const isSelected = (path: string, video: PreviewVideo) =>
    episodesToCover === null && allowedVideos.length === videos.length ? video.isSelected : names.has(path)
  return {
    seriesId,
    infoHash: preview.infoHash,
    numbering,
    isFollowOn,
    isNumberingUsed: isNumberingUsedByFiles(videos),
    files: videos.flatMap(({ path, video }) =>
      video.code === null
        ? []
        : [{ path, code: video.code, isSelected: isSelected(path, video), isMadeByHand: false }],
    ),
  }
}

/** True when a selected file of the request holds an episode that has a file in the library. */
export function replacesLibraryFile(
  request: DownloadRequest,
  preview: PreviewAnswer,
  episodes: readonly Episode[],
): boolean {
  const codesWithFile = new Set(episodes.filter((episode) => episode.hasFile).map(formatSingleCode))
  const selectedPaths = new Set(request.files.filter((file) => file.isSelected).map((file) => file.path))
  return preview.files.some(
    ({ path, video }) => selectedPaths.has(path) && (video?.episodes.some((episode) => codesWithFile.has(formatSingleCode(episode))) ?? false),
  )
}

/** The parts of the release searches that a daily search uses. */
export type DailySearches = Pick<ReleaseSearches, 'start' | 'addFinishedListener'>

export type SeriesState = {
  following: FollowedSeries
  series: SonarrSeries | undefined
  episodes: readonly Episode[]
  episodeFiles: readonly EpisodeFile[]
  sourcesOfSeries: readonly Source[]
  missingEpisodes: readonly Episode[]
  monitoredSeasonNumbers: number[]
  isStalled: boolean
  stalledEpisodes: readonly Episode[]
}

export async function loadSeriesState(
  db: Db,
  services: Services,
  following: FollowedSeries,
  getSonarrSeries: () => Promise<SonarrSeries[]>,
): Promise<SeriesState> {
  const { seriesId } = following
  const { sonarr } = services
  const [allSeries, episodes, episodeFiles] = await Promise.all([
    getSonarrSeries(),
    sonarr.getEpisodes(seriesId),
    sonarr.getEpisodeFiles(seriesId),
  ])
  const series = allSeries.find((item) => item.id === seriesId)
  const sourcesOfSeries = loadSources(db).filter((source) => source.seriesId === seriesId)
  const jobs = loadJobs(db)
    .filter((job) => job.seriesId === seriesId)
    .map(parseJob)
  const now = services.now()
  const downloadingIds = getDownloadingEpisodeIds(jobs)
  const statuses = new Map(episodes.map((episode) => [episode.id, getEpisodeStatus(episode, now, downloadingIds)]))
  const statistics = getFollowedSeriesStatistics({
    sources: sourcesOfSeries,
    storedCodes: sourcesOfSeries.flatMap((source) => loadStoredCodes(db, source.id)),
    jobs,
    episodes: getStatisticsEpisodes(sourcesOfSeries, series, episodes),
    statuses,
    now,
  })
  // An unmonitored season has no missing episodes.
  const monitoredSeasons = new Set(
    (series?.seasons ?? []).filter((season) => season.monitored).map((season) => season.seasonNumber),
  )
  const missingEpisodes = episodes.filter(
    (episode) => statuses.get(episode.id) === 'missing' && monitoredSeasons.has(episode.seasonNumber),
  )
  return {
    following,
    series,
    episodes,
    episodeFiles,
    sourcesOfSeries,
    missingEpisodes,
    monitoredSeasonNumbers: [...monitoredSeasons],
    isStalled: statistics.isStalled,
    stalledEpisodes: statistics.stalledEpisodes,
  }
}

/**
 * Starts a title search on every provider for the last season with a missing episode. The search reads every
 * provider again, and its releases become candidates when it ends.
 */
async function startDailySearch(
  db: Db,
  services: Services,
  searches: DailySearches,
  state: SeriesState,
  roundCandidates: RoundCandidates,
): Promise<void> {
  const { seriesId } = state.following
  const seasonNumber = Math.max(...state.missingEpisodes.map((episode) => episode.seasonNumber))
  const input = {
    seriesId,
    seasonNumber,
    details: await services.sonarr.getSeriesDetails(seriesId),
    episodes: state.episodes,
    episodeFiles: state.episodeFiles,
    jobs: loadJobs(db).map(parseJob),
    now: services.now(),
    animeLists: services.getAnimeLists(),
    ownerTitles: loadOwnerSearchTitles(db, 'series', seriesId),
  }
  const item = await buildWithRussianTitle(
    (russianTitle) => buildSeriesSearchItem({ ...input, russianTitle }),
    services.getRussianTitle,
  )
  const searchNumber = searches.start(item, true)
  const endSearch = roundCandidates.startSearch({ itemKind: 'series', itemId: seriesId })
  searches.addFinishedListener(
    searchNumber,
    (finished) => {
      try {
        roundCandidates.add(saveSearchCandidates(db, finished, { foundAt: toStoredTime(services.now()), isFromAddSearch: false }))
      } finally {
        endSearch()
      }
    },
    endSearch,
  )
  services.log.info(`The daily search of the stalled series ${seriesId} started for season ${seasonNumber}.`)
}

/**
 * The work of one followed series. A series that got a daily search in the last 24 hours reads Sonarr only when a
 * candidate can become a source. An error of the daily search does not stop the automatic sources.
 */
async function runSeriesWork(
  db: Db,
  services: Services,
  searches: DailySearches,
  seriesId: number,
  roundStartedAt: Date,
  getSonarrSeries: () => Promise<SonarrSeries[]>,
  roundCandidates: RoundCandidates,
): Promise<void> {
  // The end of following takes no lock, so following can end before the lock is free.
  const following = loadFollowedSeries(db).find((item) => item.seriesId === seriesId)
  if (following === undefined) return
  const candidates = loadCandidates(db, { itemKind: 'series', itemId: seriesId })
  // A text that is no time never makes a search wait.
  const isSearchDue = !(roundStartedAt.getTime() - Date.parse(following.searchedAt ?? '') < DAILY_SEARCH_PAUSE_MILLISECONDS)
  const hasCandidateForSource = candidates.some(canBecomeSource)
  if (!isSearchDue && !hasCandidateForSource) return
  const state = await loadSeriesState(db, services, following, getSonarrSeries)
  if (isSearchDue && state.isStalled && state.missingEpisodes.length > 0) {
    try {
      await startDailySearch(db, services, searches, state, roundCandidates)
      saveSeriesSearchTime(db, seriesId, toStoredTime(roundStartedAt))
    } catch (error) {
      const errorText = getErrorText(error, services.secrets)
      services.log.warning(`The daily search of the series ${seriesId} did not start: ${errorText}`)
    }
  }
  if (!hasCandidateForSource) return
  const series = {
    status: state.series?.status ?? '',
    startedAt: following.startedAt,
    isStalled: state.isStalled,
    monitoredSeasonNumbers: state.monitoredSeasonNumbers,
    files: state.episodeFiles,
  }
  for (const choice of getAutomaticSourcePlan(series, candidates, state.sourcesOfSeries, state.missingEpisodes)) {
    try {
      await addAutomaticSource(db, services, seriesId, choice, state.episodes)
    } catch (error) {
      const errorText = getErrorText(error, services.secrets)
      services.log.warning(`The candidate "${choice.candidate.title}" did not become a source of the series ${seriesId}: ${errorText}`)
    }
  }
}

/**
 * Runs the automatic work of each followed series after the checks of a round: the daily search of a stalled series
 * and the automatic sources. The work of each series runs under the lock. An error in the work of one series never
 * stops the work of the other series.
 *
 * The daily search compares the start times of rounds. A round starts one check interval or more after the round
 * before it, so the round 24 hours after a search is never too early for the next search.
 */
export async function runAutomaticWork(
  db: Db,
  services: Services,
  searches: DailySearches,
  roundStartedAt: Date,
  roundCandidates: RoundCandidates = NO_ROUND_CANDIDATES,
): Promise<void> {
  let sonarrSeries: Promise<SonarrSeries[]> | undefined
  const getSonarrSeries = () => (sonarrSeries ??= services.sonarr.getSeries())
  for (const { seriesId } of loadFollowedSeries(db)) {
    try {
      await services.runLocked(() => runSeriesWork(db, services, searches, seriesId, roundStartedAt, getSonarrSeries, roundCandidates))
    } catch (error) {
      services.log.error(`The automatic work of the series ${seriesId} failed.`, error)
    }
  }
}
