import { compareBySeasonAndNumber } from '../shared/episodes'
import type { Episode, SeasonAndEpisodeNumber } from '../shared/episodes'
import { getNamesWithoutConflict } from '../shared/selection'
import { hasRussianSubtitleFile } from './detection'
import type { EpisodeWatchStates } from './jellyfin'
import { OwnerError } from './errors'
import { getNewestJobs } from './jobs'
import type { ParsedJob } from './jobs'
import { getStoredPath } from './mapping'
import type { MappedFile, MappingInput, MappingResult, Numbering, VideoMapping } from './mapping'
import { buildGetFilePriority, isCoveredByRunningJob } from './replacements'
import type { Source, StoredCode } from './schema'
import { findStoredCode, getCodeFacts } from './stored-codes'
import type { CodeStep } from './stored-codes'
import { getSiteName } from './sources'
import type { Tracker } from './title-parser'
import { buildIsKept } from './watch-states'

/** A stored job of the series with the fields that a check reads. */
export type CheckJob = {
  id: number
  state: 'downloading' | 'imported' | 'failed'
  /** The creation time in the stored form of times. A retry does not change it. */
  createdAt: string
  /** The import time of an imported job. */
  updatedAt: string
  /** The ids of the episodes of its files. */
  episodeIds: readonly number[]
  /** The ids of the episodes that the import delivered. Empty for an older job, which counts with all its episodes. */
  importedEpisodeIds: ParsedJob['importedEpisodeIds']
  sourceId: number | null
  infoHash: string
  siteName: string | null
  origin: ParsedJob['origin']
}

export type CheckInput = {
  source: Source
  storedCodes: readonly StoredCode[]
  /** The info hash of the fetched torrent. */
  infoHash: string
  torrentName: string
  episodes: readonly Episode[]
  isFollowed: boolean
  /** Every stored job of the series, with the jobs that the same check of the followed series started before. */
  jobs: readonly CheckJob[]
  /** Every source of the series. A priority can have changed since the job of a source imported its file. */
  sources: readonly Pick<Source, 'id' | 'priority'>[]
  /** The current priority of the nyaa source of the series. */
  nyaaPriority: number
  /** A new installation has no time of the migration. */
  migratedAt: string | null
  /** The watch state of each episode. A file of an episode that is not unwatched is never replaced. */
  getWatchState: EpisodeWatchStates
  /** One time value for all sources of one check of a followed series, in the stored form of times. */
  checkedAt: string
}

export type CheckDecision = {
  /** The video files that the source takes, in name order. Without one the check starts no job. */
  files: MappedFile[]
  /** The fields of the source that the check stores. A field that is not named stays as it was. */
  changes: Partial<
    Pick<
      Source,
      | 'infoHash'
      | 'name'
      | 'changedAt'
      | 'seasons'
      | 'needsMappingCheck'
      | 'areCodesRead'
      | 'acceptedUnmappedPaths'
      | 'subtitleLevel'
    >
  >
  /** The stored codes that replace the old ones. With null the stored codes and their failed marks stay. */
  storedCodes: StoredCode[] | null
}

/** The fields of a source that a check stores. A failed check stores only its time and its error text. */
export type CheckedFields = CheckDecision['changes'] & Partial<Pick<Source, 'checkedAt' | 'downloadUrl' | 'error'>>

function getStoredNumber(value: number | null, source: Source, missingPart: string): number {
  if (value === null) {
    throw new OwnerError(
      `The source ${source.id} stores the numbering '${source.numberingKind}' without ${missingPart}. ` +
        'Open the mapper for this source and confirm its mapping again.',
    )
  }
  return value
}

function getNumbering(source: Source): Numbering {
  const isChosenByOwner = source.isNumberingChosenByOwner
  if (!source.isNumberingConfirmed || source.numberingKind === 'automatic') return { kind: 'automatic' }
  if (source.numberingKind === 'season') {
    const seasonNumber = getStoredNumber(source.numberingSeasonNumber, source, 'its season number')
    return { kind: 'season', seasonNumber, isChosenByOwner }
  }
  const startEpisode = {
    seasonNumber: getStoredNumber(source.startSeasonNumber, source, 'the season number of its start episode'),
    episodeNumber: getStoredNumber(source.startEpisodeNumber, source, 'the episode number of its start episode'),
  }
  return { kind: 'absolute', startEpisode, isChosenByOwner }
}

/** A source with a confirmed numbering gives no single season, so its covered seasons play no role in a mapping. */
export function getMappingParameters(
  source: Source,
): Pick<MappingInput, 'numbering' | 'sourceSeason' | 'linksMadeByHand'> {
  const hasSingleSeason = !source.isNumberingConfirmed && source.seasons.length === 1
  return {
    numbering: getNumbering(source),
    sourceSeason: hasSingleSeason ? source.seasons[0]! : null,
    linksMadeByHand: source.linksMadeByHand,
  }
}

/** A source from a nyaa link stores no provider, so its download link names the tracker. */
export function getTracker(source: Source): Tracker {
  return source.provider ?? (getSiteName(source) === 'nyaa' ? 'nyaa' : 'rutracker')
}

/**
 * The rules of one check for the library files. A library file stays when one of its episodes is not unwatched, or
 * when the priority of the source is not higher than the priority of the file. The priority of a file is the highest
 * priority among its episodes. The air date is not tested.
 */
function buildFileRules(input: CheckInput, getWatchState: EpisodeWatchStates) {
  const isKept = buildIsKept(input.episodes, getWatchState)
  let getFilePriority: ReturnType<typeof buildGetFilePriority> | undefined
  const canReplaceFile = (episode: Episode) => {
    if (!input.isFollowed || !episode.monitored || isKept(episode)) return false
    getFilePriority ??= buildGetFilePriority(input.episodes, input.jobs, input.sources, input.nyaaPriority)
    return input.source.priority > getFilePriority(episode)
  }
  return {
    /** True when a torrent file that holds the episode must not be taken, because the library file of it stays. */
    mustStay: (episode: Episode) => episode.hasFile && !canReplaceFile(episode),
    canBeTaken(episode: Episode): boolean {
      const hasFailedFromThisTorrent = input.jobs.some(
        (job) =>
          job.state === 'failed' &&
          job.sourceId === input.source.id &&
          job.infoHash === input.infoHash &&
          job.episodeIds.includes(episode.id),
      )
      if (!episode.monitored || isCoveredByRunningJob(episode.id, input.jobs) || hasFailedFromThisTorrent) return false
      return !episode.hasFile || canReplaceFile(episode)
    },
  }
}

/** True when a taken file holds an episode that has a file in the library. */
export function isReplacementDecision(decision: Pick<CheckDecision, 'files'>): boolean {
  return decision.files.some(({ video }) => video?.episodes.some((episode) => episode.hasFile) ?? false)
}

type CheckKind =
  | { kind: 'none' }
  | { kind: 'change' }
  | { kind: 'firstReading' }
  /**
   * The episodes that the source takes from its unchanged torrent. Each one has a stored code without a failed mark,
   * and either a library file of a lower priority or a failed newest job.
   */
  | { kind: 'unchanged'; episodes: Episode[] }

function getCheckKind(input: CheckInput): CheckKind {
  const { source, storedCodes, episodes, jobs } = input
  // A check that stored a change for a paused source would find no change after the resume.
  if (source.isPaused) return { kind: 'none' }
  if (source.infoHash !== null && source.infoHash !== input.infoHash) return { kind: 'change' }
  if (source.infoHash === null || !source.areCodesRead) return { kind: 'firstReading' }
  if (source.needsMappingCheck) return { kind: 'none' }

  const codesWithoutFailedMark = storedCodes.filter((code) => !code.isFailed)
  const { canBeTaken } = buildFileRules(input, input.getWatchState)
  const newestJobs = getNewestJobs(jobs)
  // A job from before the migration never counts as the failed newest job, so the upgrade starts no download.
  const hasFailedNewestJob = (episode: Episode) => {
    const newestJob = newestJobs.get(episode.id)
    return newestJob?.state === 'failed' && (input.migratedAt === null || newestJob.createdAt >= input.migratedAt)
  }
  const episodesToTake = episodes.filter(
    (episode) =>
      findStoredCode(codesWithoutFailedMark, episode) !== undefined &&
      (episode.hasFile || hasFailedNewestJob(episode)) &&
      canBeTaken(episode),
  )
  return episodesToTake.length === 0 ? { kind: 'none' } : { kind: 'unchanged', episodes: episodesToTake }
}

/**
 * What a check of one source takes and stores, or the step that decides it from the mapping of the fetched torrent.
 * A check maps the fetched torrent after a change, for a first reading and for a take from an unchanged torrent.
 * In every other case it leaves the torrent unread, so it asks Sonarr about no file name.
 */
export type CheckPlan =
  | { needsMapping: false; decision: CheckDecision }
  | {
      needsMapping: true
      /** True when the plan takes a library file from an unchanged torrent. The watch states can still stop it. */
      isReplacingFromUnchangedTorrent: boolean
      decide: (mapping: MappingResult) => CheckDecision
    }

export function getCheckPlan(input: CheckInput): CheckPlan {
  const check = getCheckKind(input)
  if (check.kind === 'none') return { needsMapping: false, decision: { files: [], changes: {}, storedCodes: null } }
  const isReplacingFromUnchangedTorrent = check.kind === 'unchanged' && check.episodes.some((episode) => episode.hasFile)
  return { needsMapping: true, isReplacingFromUnchangedTorrent, decide: (mapping) => getCheckDecision(input, check, mapping) }
}

/** The parts of a video mapping that decide if a check accepts its link. A preview gives them too. */
export type LinkToAccept = Pick<VideoMapping, 'reading' | 'isLinkedThroughNumbering' | 'nameSeason'> & {
  episodes: readonly SeasonAndEpisodeNumber[]
}

/**
 * A check accepts fewer links than a preview shows, because nobody looks at its result before the download.
 * A file whose link the check does not accept counts as an unmapped file in that check. Under 'Automatic', a bare
 * number needs a 'Season N' word or a season folder, because the single season of the source is no known path.
 */
export function isLinkAccepted(video: LinkToAccept, numbering: Numbering, isNumberingUsed: boolean): boolean {
  const { reading } = video
  const way = reading?.way
  if (numbering.kind === 'automatic') {
    if (reading?.way !== 'bareNumberWithSeason') return way !== 'absoluteNumber'
    return reading.seasonOrigin === 'word' || reading.seasonOrigin === 'folder'
  }
  if (!isNumberingUsed && video.isLinkedThroughNumbering) return false
  // Under a numbering that the owner chose, a 'Season N' word or a season folder must not name another season.
  if (!numbering.isChosenByOwner || video.nameSeason === null) return true
  if (numbering.kind === 'season') return way !== 'bareNumberWithSeason' || video.nameSeason === numbering.seasonNumber
  return way !== 'absoluteNumber' || video.nameSeason === video.episodes[0]!.seasonNumber
}

/**
 * Says what a check of one source takes and stores. The mapping is the result of the mapping rules for
 * the fetched torrent with the parameters of the source.
 */
function getCheckDecision(
  input: CheckInput,
  check: Exclude<CheckKind, { kind: 'none' }>,
  mapping: MappingResult,
): CheckDecision {
  const { source, storedCodes, checkedAt } = input

  const { canBeTaken, mustStay } = buildFileRules(input, input.getWatchState)
  // The mapping lists its files in name order, and every list below keeps that order.
  const numbering = getNumbering(source)
  const videos = mapping.files.flatMap((file) => (file.video === null ? [] : [{ file, video: file.video }]))
  const linkedVideos = videos.filter(
    ({ video }) => video.episodes.length > 0 && isLinkAccepted(video, numbering, source.isNumberingUsed),
  )
  const unmappedPaths = videos
    .filter((entry) => entry.video.kind === 'episodeFile' && !linkedVideos.includes(entry))
    .map(({ file }) => getStoredPath(file.name))
  // An episode of two files counts one time, also when the two files hold two objects for it.
  const linkedEpisodesById = new Map<number, Episode>()
  for (const { video } of linkedVideos) {
    for (const episode of video.episodes) linkedEpisodesById.set(episode.id, episode)
  }
  const linkedEpisodes = [...linkedEpisodesById.values()].sort(compareBySeasonAndNumber)

  const getTakenFiles = (isWanted: (episode: Episode) => boolean): MappedFile[] => {
    // A file that holds an episode with a library file that must stay is never taken, also when it is wanted for
    // another episode. It also takes no part in the conflict rule, so another file can still give the wanted episode.
    const candidates = linkedVideos
      .filter(({ video }) => !video.episodes.some(isWanted) || !video.episodes.some(mustStay))
      .map(({ file, video }) => ({ name: file.name, ...video }))
    const names = getNamesWithoutConflict(candidates, isWanted)
    return linkedVideos.filter(({ file }) => names.has(file.name)).map(({ file }) => file)
  }
  const toStoredCode = (episode: Episode, step: CodeStep): StoredCode => ({
    sourceId: source.id,
    seasonNumber: episode.seasonNumber,
    episodeNumber: episode.episodeNumber,
    ...getCodeFacts(step, findStoredCode(storedCodes, episode), checkedAt),
  })

  if (check.kind === 'unchanged') {
    const wantedIds = new Set(check.episodes.map((episode) => episode.id))
    return { files: getTakenFiles((episode) => wantedIds.has(episode.id)), changes: {}, storedCodes: null }
  }

  // A source with no stored subtitle level gets the level that the file list gives. Only a track list gives the
  // subtitles of a nyaa release.
  const detectedLevel =
    source.subtitleLevel === null && getTracker(source) !== 'nyaa' && hasRussianSubtitleFile(mapping.files)
      ? { subtitleLevel: 'knownRussian' as const }
      : {}

  if (check.kind === 'firstReading') {
    // The first reading takes nothing. The change time, the covered seasons and the mark stay.
    return {
      files: [],
      changes: {
        ...(source.infoHash === null ? { infoHash: input.infoHash } : {}),
        areCodesRead: true,
        acceptedUnmappedPaths: unmappedPaths,
        ...detectedLevel,
      },
      storedCodes: linkedEpisodes.map((episode) => toStoredCode(episode, 'firstReading')),
    }
  }

  const pathsMadeByHand = source.linksMadeByHand.map((link) => link.path)
  const hasNewUnmappedFile = unmappedPaths.some(
    (path) => !source.acceptedUnmappedPaths.includes(path) && !pathsMadeByHand.includes(path),
  )
  const changes: CheckDecision['changes'] = {
    infoHash: input.infoHash,
    name: input.torrentName,
    changedAt: checkedAt,
    needsMappingCheck: hasNewUnmappedFile,
    areCodesRead: true,
    ...detectedLevel,
  }
  // With the mark the covered seasons and the list of accepted unmapped files stay as they were.
  // The covered seasons also stay when the new mapping gives no link.
  if (!hasNewUnmappedFile) {
    changes.acceptedUnmappedPaths = unmappedPaths
    if (linkedEpisodes.length > 0) changes.seasons = [...new Set(linkedEpisodes.map((episode) => episode.seasonNumber))]
  }
  return {
    files: hasNewUnmappedFile ? [] : getTakenFiles(canBeTaken),
    changes,
    storedCodes: linkedEpisodes.map((episode) => toStoredCode(episode, 'change')),
  }
}
