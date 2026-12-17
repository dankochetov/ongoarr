import { compareBySeasonAndNumber, formatSingleCode } from '../shared/episodes'
import type { Episode, SeasonAndEpisodeNumber } from '../shared/episodes'
import type { SubtitleLevel } from '../shared/release-facts'
import { isAnimeSeries } from './anime-lists'
import type { AnimeSeason } from './anime-seasons'
import {
  buildDownloadRequest,
  checkPreviewGate,
  replacesLibraryFile,
  hasFailedWithCurrentInfoHash,
  isNewEpisode,
  isSameEpisode,
  loadSeriesState,
  toGateRelease,
} from './automatic-sources'
import type { SeriesState } from './automatic-sources'
import { getFoundReleases, loadCandidates, loadDismissedKeys, saveFailedAttempt, saveFoundReleases } from './candidates'
import { loadFollowedSeries, loadJobs, loadOwnerSearchTitles } from './db'
import type { Db } from './db'
import { startRequestedJob } from './download'
import type { DownloadRequest } from './download'
import { getErrorText } from './errors'
import { passesGate, WITHOUT_FILES } from './gate'
import { parseJob } from './jobs'
import type { Services } from './jobs'
import { runPreview } from './preview'
import type { KeptPreviews } from './preview'
import type { Provider, ReleaseRow } from './providers/provider'
import { buildReleases, buildSeriesSearchItem } from './release-search'
import type { KeptRelease, ReleaseAnswer, ReleaseSearches, SeriesSearchItem } from './release-search'
import { areRecycleBinsSet } from './recycle-bins'
import { NO_ROUND_CANDIDATES } from './round-candidates'
import type { RoundCandidates } from './round-candidates'
import { getLibraryLevel } from './release-rules'
import {
  buildGetFilePriority,
  canReplaceOnItsOwn,
  isCoveredByRunningJob,
  isDeliveredByNyaa,
  isReplacementStoppedByJob,
} from './replacements'
import type { ReplaceableFile } from './replacements'
import type { SeriesDetails, SonarrSeries } from './sonarr'
import { getReleaseKey } from './sources'
import { toStoredTime } from './time'
import { getSubtitleLevel } from './track-lists'
import { ALL_UNWATCHED, buildIsKept, createSeriesWatchRead, decideWithWatchStates } from './watch-states'
import type { EpisodeWatchStates } from './jellyfin'

// The time of a read comes a little after the start of its round, so a full hour would skip the round one hour later.
const NYAA_READ_PAUSE_MILLISECONDS = 55 * 60 * 1000

/** After this time from its air date, an episode with an English-only file causes no read of its season. */
const REPLACEMENT_READ_MILLISECONDS = 14 * 24 * 60 * 60 * 1000

/** The part of the release searches that reads the nyaa releases of a season. */
export type NyaaReads = Pick<ReleaseSearches, 'readNyaaReleases'>

/** The time of the last nyaa read of each followed series, by series id. */
export type NyaaReadTimes = Map<number, number>

/** What the plan needs of a followed series. */
export type NyaaJobSeries = {
  /** The status of the series in Sonarr, for example 'continuing' or 'ended'. */
  status: string
  /** The time when following started. */
  startedAt: string
}

/** A nyaa release, as a read judged it from its row. */
export type NyaaRelease = Pick<ReleaseAnswer, 'provider' | 'title' | 'facts' | 'brokenRule'> & {
  kept: Omit<KeptRelease, 'id'>
}

/** A release that starts a job, with the episodes that the job downloads. */
export type NyaaJobChoice<Release extends NyaaRelease> = {
  release: Release
  episodesToCover: Episode[]
}

/**
 * An episode of a monitored season that has a file which nyaa can replace. 'higherPriority': the file has a lower
 * priority than nyaa, so only the gate applies. 'ownFile': the file has the priority of nyaa and came from a nyaa job,
 * so the rules for English-only files apply.
 */
export type EpisodeWithFile = { episode: Episode; file: ReplaceableFile; replacement: 'higherPriority' | 'ownFile' }

function coversEpisode(release: NyaaRelease, episode: SeasonAndEpisodeNumber): boolean {
  return (release.kept.coveredEpisodes ?? []).some((covered) => isSameEpisode(covered, episode))
}

/** The part of the gate that the title data and the track list decide. The files are known only after the download. */
function passesTitleGate(release: NyaaRelease): boolean {
  return release.brokenRule === null && passesGate(toGateRelease(release), WITHOUT_FILES).isPassed
}

/**
 * The nyaa releases that start jobs. The releases come in the series sort. For each missing episode that aired after
 * following started, the first release that covers the episode and passes the title part of the gate is taken. For
 * each episode with a file, the first such release is taken when the file has a lower priority than nyaa. A file with
 * the priority of nyaa needs a release that can replace it as an English-only file. An episode that a
 * taken release covers takes no second release. An active source of the season changes nothing. An ended series
 * takes nothing, so all its releases stay candidates.
 */
export function getNyaaJobPlan<Release extends NyaaRelease>(
  series: NyaaJobSeries,
  releases: readonly Release[],
  missingEpisodes: readonly Episode[],
  episodesWithFile: readonly EpisodeWithFile[] = [],
): NyaaJobChoice<Release>[] {
  if (series.status === 'ended') return []
  const newMissing = missingEpisodes.filter((episode) => isNewEpisode(episode, series.startedAt))
  const targets = [...newMissing, ...episodesWithFile.map((item) => item.episode)].toSorted(compareBySeasonAndNumber)
  const canTake = (release: Release, episode: Episode) => {
    if (!coversEpisode(release, episode)) return false
    const withFile = episodesWithFile.find((item) => item.episode === episode)
    if (withFile === undefined) return true
    if (withFile.replacement === 'higherPriority') return true
    return canReplaceOnItsOwn(withFile.file, release.facts, { isFollowed: true, isMonitored: true })
  }
  const usable = releases.filter(passesTitleGate)
  const choices: NyaaJobChoice<Release>[] = []
  const isTaken = (episode: Episode) => choices.some((choice) => choice.episodesToCover.includes(episode))
  for (const episode of targets) {
    if (isTaken(episode)) continue
    const release = usable.find((item) => canTake(item, episode))
    if (release === undefined) continue
    const episodesToCover = targets.filter((target) => !isTaken(target) && canTake(release, target))
    choices.push({ release, episodesToCover })
  }
  return choices
}

/**
 * The episodes whose file nyaa can replace by its priority. Without the recycle bins the list is empty. A running job
 * covers an episode, so nyaa leaves it. A file of the priority of nyaa counts only when a nyaa job imported it and no
 * job of the series stops its replacement.
 */
function getEpisodesWithFile(db: Db, services: Services, state: SeriesState, nyaaPriority: number): EpisodeWithFile[] {
  if (!areRecycleBinsSet(services)) return []
  const { seriesId } = state.following
  const jobsOfSeries = loadJobs(db).filter((job) => job.seriesId === seriesId).map(parseJob)
  const getFilePriority = buildGetFilePriority(state.episodes, jobsOfSeries, state.sourcesOfSeries, nyaaPriority)
  return state.episodes.flatMap((episode): EpisodeWithFile[] => {
    if (!episode.hasFile || !state.monitoredSeasonNumbers.includes(episode.seasonNumber)) return []
    if (isCoveredByRunningJob(episode.id, jobsOfSeries)) return []
    const file = state.episodeFiles.find((item) => item.id === episode.episodeFileId)
    if (file === undefined) return []
    const priority = getFilePriority(episode)
    if (priority < nyaaPriority) return [{ episode, file, replacement: 'higherPriority' }]
    const isOwnFile =
      priority === nyaaPriority &&
      isDeliveredByNyaa(episode.id, jobsOfSeries) &&
      !isReplacementStoppedByJob(episode.id, jobsOfSeries)
    return isOwnFile ? [{ episode, file, replacement: 'ownFile' }] : []
  })
}

type ReadStates = () => Promise<EpisodeWatchStates>

/**
 * The missing episodes, the episodes whose file has a lower priority than nyaa, and the recent episodes whose English-only
 * file came from nyaa. The read window of 14 days applies only to the last group. A file that must stay, because its
 * episodes are not all unwatched, gets no read. Jellyfin is asked only for a file that a read could replace.
 */
async function getEpisodesToRead(
  db: Db,
  services: Services,
  state: SeriesState,
  nyaaPriority: number,
  readStates: ReadStates,
): Promise<Episode[]> {
  const firstAirTime = services.now().getTime() - REPLACEMENT_READ_MILLISECONDS
  const episodesToReplace = getEpisodesWithFile(db, services, state, nyaaPriority).filter(
    ({ episode, file, replacement }) =>
      replacement === 'higherPriority' ||
      (getLibraryLevel(file.subtitleLanguages) === 'englishOnly' && Date.parse(episode.airDateUtc ?? '') >= firstAirTime),
  )
  const isKept = episodesToReplace.length === 0 ? null : buildIsKept(state.episodes, await readStates())
  const replaceable = episodesToReplace.filter(({ episode }) => isKept === null || !isKept(episode))
  return [...state.missingEpisodes, ...replaceable.map(({ episode }) => episode)]
}

/**
 * The anime seasons of the item that hold an episode to read. An anime season holds the episodes above its offset, up
 * to the offset of the next anime season with the same TVDB season. An episode without an absolute number counts in
 * every absolute anime season. The mapping list of an anime season is not read, so a season that holds such an
 * episode only through its mapping list gets no read.
 */
function getAnimeSeasonsToRead(item: SeriesSearchItem, episodesToRead: readonly Episode[]): AnimeSeason[] {
  return item.animeSeasons.filter((season) => {
    const nextOffsets = item.animeSeasons
      .filter((other) => other.tvdbSeason === season.tvdbSeason && other.episodeOffset > season.episodeOffset)
      .map((other) => other.episodeOffset)
    const end = Math.min(Infinity, ...nextOffsets)
    return episodesToRead.some((episode) => {
      if (season.tvdbSeason === 'absolute') {
        const number = episode.absoluteEpisodeNumber ?? null
        return number === null || (number > season.episodeOffset && number <= end)
      }
      const { episodeNumber } = episode
      return episode.seasonNumber === season.tvdbSeason && episodeNumber > season.episodeOffset && episodeNumber <= end
    })
  })
}

export type TrackListLevels = { levels: Map<string, SubtitleLevel>; failedUrls: Set<string> }

/**
 * Reads the track lists of the releases. The provider asks the index only for a release that has no kept track list.
 * A release whose read failed starts no job in this round.
 */
export async function readTrackListLevels(
  services: Services,
  provider: Provider,
  releases: readonly NyaaRelease[],
): Promise<TrackListLevels> {
  const result: TrackListLevels = { levels: new Map(), failedUrls: new Set() }
  const { getTrackList } = provider
  if (getTrackList === undefined) return result
  for (const { kept } of releases) {
    const { row } = kept
    if (row.trackListId === undefined) continue
    try {
      const trackList = await getTrackList(row.trackListId)
      if (trackList !== null) result.levels.set(row.downloadUrl, getSubtitleLevel(trackList))
    } catch (error) {
      result.failedUrls.add(row.downloadUrl)
      const errorText = getErrorText(error, services.secrets)
      services.log.warning(`The track list of the nyaa release "${row.title}" was not read: ${errorText}`)
    }
  }
  return result
}

/**
 * Previews the release, applies the gate to its files and starts one job. The job downloads only the files of the
 * episodes to cover. Gives the reason when the release starts no job. Each reason comes again for the same torrent.
 */
async function startNyaaJob(
  db: Db,
  services: Services,
  seriesId: number,
  choice: NyaaJobChoice<NyaaRelease>,
  watch: { episodes: readonly Episode[]; readStates: ReadStates },
): Promise<{ infoHash: string; reason: string | null } | null> {
  const { release, episodesToCover } = choice
  const keptRelease = { ...release.kept, id: 0 }
  const keptPreviews: KeptPreviews = new Map()
  const previewRequest = { seriesId, input: { kind: 'searchResult', id: keptRelease.id } } as const
  const preview = await runPreview(db, services, previewRequest, keptPreviews, { findRelease: () => keptRelease })
  const { infoHash } = preview
  // The file list of the torrent can detect values that the title did not give.
  const facts = preview.searchRelease?.facts ?? release.facts
  const gate = checkPreviewGate(toGateRelease({ provider: release.provider, facts }), preview)
  if ('reason' in gate) return { infoHash, reason: gate.reason }
  const buildWith = (isKept: (episode: SeasonAndEpisodeNumber) => boolean) =>
    buildDownloadRequest(seriesId, preview, gate.numbering, { isFollowOn: false, episodesToCover, isKept })
  const hasSelectedFile = (request: DownloadRequest) => request.files.some((file) => file.isSelected)
  if (!hasSelectedFile(buildWith(() => false))) {
    const reason = 'The files of the release cover no missing episode that aired after following started and no file to replace.'
    return { infoHash, reason }
  }
  // A file of the release must not replace a library file that the plan does not cover, because the priority or the
  // rules for the file do not allow it, also when the file is taken for another episode.
  const codesToCover = new Set(episodesToCover.map(formatSingleCode))
  const codesWithFile = new Set(watch.episodes.filter((episode) => episode.hasFile).map(formatSingleCode))
  const buildWithStates = (getState: EpisodeWatchStates) => {
    const isKeptByWatch = buildIsKept(watch.episodes, getState)
    return buildWith(
      (episode) =>
        isKeptByWatch(episode) ||
        (codesWithFile.has(formatSingleCode(episode)) && !codesToCover.has(formatSingleCode(episode))),
    )
  }
  // A file that holds an episode with a library file needs the watch states.
  const hopefulRequest = buildWithStates(ALL_UNWATCHED)
  const request = replacesLibraryFile(hopefulRequest, preview, watch.episodes) ? buildWithStates(await watch.readStates()) : hopefulRequest
  // Only a library file that must stay refused the files. The release gets no failed mark, so a later read can take it.
  if (!hasSelectedFile(request)) return { infoHash, reason: null }
  await startRequestedJob(db, services, request, keptPreviews, 'nyaa')
  return null
}

/** The info hash with which each release of the series failed the gate, by release key. */
function loadFailedInfoHashes(db: Db, seriesId: number): Map<string, string> {
  return new Map(
    loadCandidates(db, { itemKind: 'series', itemId: seriesId }).flatMap(({ releaseKey, failedGateInfoHash }) =>
      failedGateInfoHash === null ? [] : [[releaseKey, failedGateInfoHash] as const],
    ),
  )
}

function buildNyaaSearchItem(
  db: Db,
  services: Services,
  details: SeriesDetails,
  state: SeriesState,
  seasonNumber: number,
): SeriesSearchItem {
  const { seriesId } = state.following
  return buildSeriesSearchItem({
    seriesId,
    seasonNumber,
    details,
    episodes: state.episodes,
    episodeFiles: state.episodeFiles,
    jobs: loadJobs(db).map(parseJob),
    now: services.now(),
    animeLists: services.getAnimeLists(),
    ownerTitles: loadOwnerSearchTitles(db, 'series', seriesId),
  })
}

type SeasonRead = { rows: ReleaseRow[]; trackLists: TrackListLevels; hasFailedListRead: boolean }

/**
 * Reads the nyaa list of the anime seasons that hold an episode to read, and the track lists of the releases that
 * break no rule. The candidates then get the subtitle levels of the track lists.
 */
async function readSeason(
  services: Services,
  reads: NyaaReads,
  provider: Provider,
  item: SeriesSearchItem,
  episodesToRead: readonly Episode[],
): Promise<SeasonRead> {
  const animeSeasons = getAnimeSeasonsToRead(item, episodesToRead)
  // The read leaves out an absolute anime season that starts after the last missing episode of its item.
  const { rows, errorText } = await reads.readNyaaReleases({ ...item, animeSeasons, missingEpisodes: episodesToRead })
  if (errorText !== null) {
    services.log.warning(`The nyaa read of the series ${item.seriesId}, season ${item.seasonNumber}: ${errorText}`)
  }
  const unbroken = buildReleases(item, rows).filter((release) => release.brokenRule === null)
  const trackLists = await readTrackListLevels(services, provider, unbroken)
  return { rows, trackLists, hasFailedListRead: errorText !== null }
}

/**
 * Starts a job for each release of the plan. Every other release is stored as a candidate. A release that failed in
 * its attempt stays a candidate with the info hash and the reason. The plan uses the state of the series at this
 * time, so a job that started after the read is not started again.
 */
async function startSeasonJobs(
  db: Db,
  services: Services,
  details: SeriesDetails,
  seriesId: number,
  seasonNumber: number,
  read: SeasonRead,
  getSonarrSeries: () => Promise<SonarrSeries[]>,
  readStates: ReadStates,
  roundCandidates: RoundCandidates,
): Promise<void> {
  // The end of following and the switch of nyaa take no lock, so they can change before the lock is free.
  const following = loadFollowedSeries(db).find((item) => item.seriesId === seriesId)
  if (following === undefined || !following.isNyaaEnabled) return
  const { log, secrets } = services
  const state = await loadSeriesState(db, services, following, getSonarrSeries)
  const item = buildNyaaSearchItem(db, services, details, state, seasonNumber)
  const releases = buildReleases(item, read.rows, undefined, read.trackLists.levels)
  const failedInfoHashes = loadFailedInfoHashes(db, seriesId)
  const jobInfoHashes = new Set(loadJobs(db).map((job) => job.infoHash))
  const dismissedKeys = loadDismissedKeys(db, { itemKind: 'series', itemId: seriesId })
  const usable = releases.filter(({ kept: { row } }) => {
    const releaseKey = getReleaseKey(row)
    if (releaseKey !== null && dismissedKeys.has(releaseKey)) return false
    const failedInfoHash = releaseKey === null ? null : (failedInfoHashes.get(releaseKey) ?? null)
    if (hasFailedWithCurrentInfoHash(failedInfoHash, row.infoHash)) return false
    return !read.trackLists.failedUrls.has(row.downloadUrl) && !(row.infoHash !== null && jobInfoHashes.has(row.infoHash))
  })
  const series = { status: state.series?.status ?? '', startedAt: following.startedAt }
  const started = new Set<NyaaRelease>()
  const failed: { release: NyaaRelease; infoHash: string; reason: string }[] = []
  const episodesWithFile = getEpisodesWithFile(db, services, state, following.nyaaPriority).filter(
    ({ episode }) => episode.seasonNumber === seasonNumber,
  )
  // Each release is tried one time. An episode that a tried release handled is not planned again.
  const tried = new Set<NyaaRelease>()
  const handled = new Set<Episode>()
  const getPlan = () =>
    decideWithWatchStates(
      (getState) => {
        const isKept = buildIsKept(state.episodes, getState)
        const replaceable = episodesWithFile.filter(({ episode }) => !isKept(episode) && !handled.has(episode))
        const missing = state.missingEpisodes.filter((episode) => !handled.has(episode))
        return getNyaaJobPlan(series, usable.filter((release) => !tried.has(release)), missing, replaceable)
      },
      (plan) => plan.some((choice) => choice.episodesToCover.some((episode) => episode.hasFile)),
      readStates,
    )
  let choices = await getPlan()
  while (choices.length > 0) {
    let hasRefusal = false
    for (const choice of choices) {
      tried.add(choice.release)
      let isRefused = false
      try {
        const failure = await startNyaaJob(db, services, seriesId, choice, { episodes: state.episodes, readStates })
        if (failure === null) {
          started.add(choice.release)
        } else if (failure.reason === null) {
          isRefused = true
          log.info(`The nyaa release "${choice.release.title}" of the series ${seriesId} replaces no file, because each library file of it must stay. Jellyfin does not show the file as unwatched, or its priority is not lower than the priority of nyaa.`)
        } else {
          failed.push({ release: choice.release, infoHash: failure.infoHash, reason: failure.reason })
          log.info(`The nyaa release "${choice.release.title}" of the series ${seriesId} started no job: ${failure.reason}`)
        }
      } catch (error) {
        const errorText = getErrorText(error, secrets)
        log.warning(`The nyaa release "${choice.release.title}" did not start a job for the series ${seriesId}: ${errorText}`)
      }
      // A refused release leaves its episodes to the next plan of this round.
      if (isRefused) hasRefusal = true
      else choice.episodesToCover.forEach((episode) => handled.add(episode))
    }
    if (!hasRefusal) break
    choices = await getPlan()
  }
  const left = releases.filter((release) => !started.has(release))
  const candidateItem = { itemKind: 'series', itemId: seriesId } as const
  const saved = saveFoundReleases(db, candidateItem, getFoundReleases(left.map((release) => ({ release, kept: release.kept }))), {
    foundAt: toStoredTime(services.now()),
    isFromAddSearch: false,
  })
  roundCandidates.add(saved)
  const candidates = loadCandidates(db, candidateItem)
  for (const { release, infoHash, reason } of failed) {
    const releaseKey = getReleaseKey(release.kept.row)
    const candidate = candidates.find((stored) => stored.releaseKey === releaseKey)
    if (candidate !== undefined) saveFailedAttempt(db, candidate.id, infoHash, reason)
  }
}

/**
 * The nyaa work of one followed anime series, for each season with an episode to read. The reads run without the lock.
 * The jobs and the candidates of each season are made under the lock. Gives true when a list read failed.
 */
async function runSeriesNyaaJobs(
  db: Db,
  services: Services,
  reads: NyaaReads,
  provider: Provider,
  seriesId: number,
  getSonarrSeries: () => Promise<SonarrSeries[]>,
  roundCandidates: RoundCandidates,
): Promise<boolean> {
  const following = loadFollowedSeries(db).find((item) => item.seriesId === seriesId)
  if (following === undefined || !following.isNyaaEnabled) return false
  const details = await services.sonarr.getSeriesDetails(seriesId)
  if (!isAnimeSeries(services.getAnimeLists(), details)) return false
  const state = await loadSeriesState(db, services, following, getSonarrSeries)
  // One read serves the whole work of this series. The next round reads again.
  const readStates = createSeriesWatchRead(services, seriesId)
  const episodesToRead = await getEpisodesToRead(db, services, state, following.nyaaPriority, readStates)
  const seasonNumbers = [...new Set(episodesToRead.map((episode) => episode.seasonNumber))].sort(
    (first, second) => first - second,
  )
  let hasFailedListRead = false
  for (const seasonNumber of seasonNumbers) {
    const item = buildNyaaSearchItem(db, services, details, state, seasonNumber)
    const episodesOfSeason = episodesToRead.filter((episode) => episode.seasonNumber === seasonNumber)
    const read = await readSeason(services, reads, provider, item, episodesOfSeason)
    hasFailedListRead ||= read.hasFailedListRead
    await services.runLocked(() =>
      startSeasonJobs(db, services, details, seriesId, seasonNumber, read, getSonarrSeries, readStates, roundCandidates),
    )
  }
  return hasFailedListRead
}

/**
 * Reads the nyaa list of each followed anime series that has an episode to read, about one time each hour, and starts
 * the jobs of the plan. An error in the work of one series never stops the work of the other series. A series whose
 * work failed, or whose list read failed, is read again in the next round.
 */
export async function runNyaaJobs(
  db: Db,
  services: Services,
  reads: NyaaReads,
  readTimes: NyaaReadTimes,
  roundCandidates: RoundCandidates = NO_ROUND_CANDIDATES,
): Promise<void> {
  const provider = services.providers.providers.find((item) => item.name === 'nyaa')
  if (provider === undefined) return
  const now = services.now().getTime()
  let sonarrSeries: Promise<SonarrSeries[]> | undefined
  const getSonarrSeries = () => (sonarrSeries ??= services.sonarr.getSeries())
  for (const { seriesId, isNyaaEnabled } of loadFollowedSeries(db)) {
    if (!isNyaaEnabled) continue
    const lastRead = readTimes.get(seriesId)
    if (lastRead !== undefined && now - lastRead < NYAA_READ_PAUSE_MILLISECONDS) continue
    try {
      const hasFailedListRead = await runSeriesNyaaJobs(db, services, reads, provider, seriesId, getSonarrSeries, roundCandidates)
      if (!hasFailedListRead) readTimes.set(seriesId, now)
    } catch (error) {
      services.log.error(`The nyaa work of the series ${seriesId} failed.`, error)
    }
  }
}
