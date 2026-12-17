import { z } from 'zod'
import { formatConflict, getConflicts } from '../shared/conflicts'
import { compareBySeasonAndNumber, formatEpisodeCode, resolveEpisodeCode } from '../shared/episodes'
import type { CodeErrorCause, Episode } from '../shared/episodes'
import { compareInNameOrder } from '../shared/name-order'
import { getTopicKey } from '../shared/topic-key'
import { getLastPathPart } from '../shared/versions'
import {
  loadFollowedSeriesIds,
  loadJobs,
  loadSources,
  loadStoredCodes,
  saveJob,
  saveNewSource,
  saveSourceMapping,
} from './db'
import type { Db } from './db'
import { OwnerError } from './errors'
import { isVideo, readFileName } from './file-names'
import { buildJob, getDownloadingFileNames, getReleaseType } from './jobs'
import type { JobFile, Services } from './jobs'
import { getStoredPath } from './mapping'
import { infoHashSchema, runWithKeptPreview, startEpisodeSchema } from './preview'
import type { KeptPreview, KeptPreviews, TorrentPart } from './preview'
import type { Download } from './qbittorrent'
import { getMovieTitles } from './radarr'
import type { RadarrClient } from './radarr'
import type { Job, Source, StoredCode } from './schema'
import { canBeFollowed, findSourceOfNewTorrent, findSourceOfTorrentInSeries, getSiteName, prioritySchema } from './sources'
import type { NewSource } from './sources'
import { findStoredCode, getCodeFacts } from './stored-codes'
import { toStoredTime } from './time'
import type { TorrentFile } from './torrent'

export const downloadRequestSchema = z.object({
  seriesId: z.int(),
  /** The key of the kept preview. */
  infoHash: infoHashSchema,
  /** The numbering that the preview used. A preview under 'Automatic' gives the numbering that 'Automatic' found. */
  numbering: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('season'), seasonNumber: z.int().min(1), isChosenByOwner: z.boolean() }),
    z.object({ kind: z.literal('absolute'), startEpisode: startEpisodeSchema, isChosenByOwner: z.boolean() }),
  ]),
  /**
   * On to add the topic of the torrent as a source of the followed series. No file needs a tick then.
   * For a series that is not followed, the flag has no effect.
   */
  isFollowOn: z.boolean(),
  /** The priority of the new source, when the request adds one. The default is 1. */
  priority: prioritySchema.optional(),
  /** On when at least one link came through the numbering and the owner did not change it. */
  isNumberingUsed: z.boolean(),
  /** Every video file that has a link, and every video file whose link the owner removed, with an empty code. */
  files: z.array(
    z.object({
      path: z.string(),
      code: z.string(),
      isSelected: z.boolean(),
      /** On for a link that the owner made or removed by hand. */
      isMadeByHand: z.boolean(),
    }),
  ),
})

export type DownloadRequest = z.infer<typeof downloadRequestSchema>

export type DownloadAnswer = {
  jobId: number | null
  seriesId: number
  sourceId: number | null
  following: 'sourceAdded' | 'notFollowed'
}

const CODE_PROBLEMS: Record<CodeErrorCause, string> = {
  notACode: 'which is no episode code',
  lastNotAfterFirst: 'whose last episode does not come after its first episode',
  noSuchEpisode: 'which names an episode that Sonarr does not have',
}

export type ResolvedFile = {
  /** The full path inside the torrent. */
  path: string
  /** The code in its standard form, or an empty text for a file whose link the owner removed. */
  code: string
  episodes: Episode[]
  isSelected: boolean
  isMadeByHand: boolean
}

/**
 * Resolves every code of a download request against the episode list of this moment. A request with a problem
 * is refused as a whole, and one text names every file with a bad code and every conflict. The check reads no
 * job, so a running job refuses no file. With the follow flag on, and for a torrent that belongs to a source
 * of the series, no file needs a tick.
 */
export function getResolvedFiles(
  request: Pick<DownloadRequest, 'files' | 'isFollowOn'>,
  torrentFiles: readonly TorrentFile[],
  episodes: readonly Episode[],
  hasSource = false,
): ResolvedFile[] {
  const torrentPaths = new Set(torrentFiles.map((file) => file.name))
  const problems: string[] = []
  const resolvedFiles: ResolvedFile[] = []
  for (const [path, listings] of Map.groupBy(request.files, (file) => file.path)) {
    const { code, isSelected, isMadeByHand } = listings[0]!
    const name = getLastPathPart(path)
    if (listings.length > 1) {
      // One file has one link, so no code of a file that is listed two times is trusted.
      problems.push(`The request lists ${name} more than one time.`)
    } else if (!torrentPaths.has(path)) {
      problems.push(`The torrent has no file ${path}.`)
    } else if (!isVideo(path)) {
      problems.push(`${name} is not a video file.`)
    } else if (code === '') {
      // An empty code stands for a link that the owner removed. Such a file gives the job no episode.
      if (isSelected) problems.push(`${name} is selected and has no episode code.`)
      else if (!isMadeByHand) problems.push(`${name} has no episode code, and its link was not removed by hand.`)
      else resolvedFiles.push({ path, code, episodes: [], isSelected, isMadeByHand })
    } else {
      const resolution = resolveEpisodeCode(code, episodes)
      if ('cause' in resolution) {
        problems.push(`${name} has the code "${code}", ${CODE_PROBLEMS[resolution.cause]}.`)
      } else {
        const standardCode = formatEpisodeCode(resolution.episodes, episodes)
        resolvedFiles.push({ path, code: standardCode, episodes: resolution.episodes, isSelected, isMadeByHand })
      }
    }
  }
  const selectedFiles = resolvedFiles.filter((file) => file.isSelected)
  problems.push(...getConflicts(selectedFiles).map(formatConflict))

  if (problems.length > 0) {
    const advice = 'Correct the mapping, then confirm it again.'
    throw new OwnerError(`The download did not start. ${problems.join(' ')} ${advice}`)
  }
  if (selectedFiles.length === 0 && !request.isFollowOn && !hasSource) {
    throw new OwnerError('Select at least one file to download.')
  }
  return resolvedFiles
}

/** True when a selected file holds an episode that has a file in the library. The job is then a replacement. */
function hasEpisodeWithFile(resolvedFiles: readonly ResolvedFile[]): boolean {
  return resolvedFiles.some((file) => file.isSelected && file.episodes.some((episode) => episode.hasFile))
}

export function getJobFiles(resolvedFiles: readonly ResolvedFile[]): JobFile[] {
  return resolvedFiles
    .filter((file) => file.isSelected)
    .map(({ path, code, episodes }) => ({ name: path, code, episodeIds: episodes.map((episode) => episode.id) }))
}

/** What a confirm stores on a source, and the episodes of all files with a link, sorted and without repeats. */
export type ConfirmedMapping = {
  fields: Pick<
    Source,
    | 'numberingKind'
    | 'numberingSeasonNumber'
    | 'startSeasonNumber'
    | 'startEpisodeNumber'
    | 'isNumberingConfirmed'
    | 'isNumberingChosenByOwner'
    | 'isNumberingUsed'
    | 'seasons'
    | 'acceptedUnmappedPaths'
    | 'linksMadeByHand'
    | 'anidbId'
  >
  episodes: Episode[]
}

/**
 * What a confirm stores from a checked request. The numbering of the request becomes the confirmed numbering.
 * The covered seasons are those of all files with a link, selected or not. Every video of the torrent without
 * a link is accepted as unmapped. Each path is stored without the top folder of the torrent.
 *
 * The list of links made by hand gets the entries that the request marks. Under a numbering that the owner
 * chose, it also gets each file with a bare number whose 'Season N' word or season folder names another season
 * than its link. A later check counts such a file as unmapped, and the stored link keeps what the owner confirmed.
 * The anime season of the preview is stored only with a numbering that the owner did not choose, because only
 * such a numbering maps through the anime season.
 */
export function getConfirmedMapping(
  request: Pick<DownloadRequest, 'numbering' | 'isNumberingUsed'>,
  resolvedFiles: readonly ResolvedFile[],
  kept: Pick<KeptPreview, 'files' | 'releaseName' | 'anidbId'>,
  seriesTitles: readonly string[],
): ConfirmedMapping {
  const { numbering } = request
  const linkedFiles = resolvedFiles.filter((file) => file.episodes.length > 0)
  const linkedPaths = new Set(linkedFiles.map((file) => file.path))
  // An episode of two files counts one time, for example the episode of a second version.
  const episodesById = new Map(linkedFiles.flatMap((file) => file.episodes).map((episode) => [episode.id, episode]))
  const episodes = [...episodesById.values()].sort(compareBySeasonAndNumber)

  const isNamedForAnotherSeason = ({ path, episodes: [firstEpisode] }: ResolvedFile) => {
    const reading = readFileName(path, seriesTitles, kept.releaseName)
    const nameSeason = reading.wordSeason ?? reading.folderSeason
    if (reading.explicitCode !== null || nameSeason === null || firstEpisode === undefined) return false
    return nameSeason !== firstEpisode.seasonNumber
  }
  const filesWithStoredLink = resolvedFiles.filter(
    (file) => file.isMadeByHand || (numbering.isChosenByOwner && isNamedForAnotherSeason(file)),
  )

  return {
    fields: {
      numberingKind: numbering.kind,
      numberingSeasonNumber: numbering.kind === 'season' ? numbering.seasonNumber : null,
      startSeasonNumber: numbering.kind === 'absolute' ? numbering.startEpisode.seasonNumber : null,
      startEpisodeNumber: numbering.kind === 'absolute' ? numbering.startEpisode.episodeNumber : null,
      isNumberingConfirmed: true,
      isNumberingChosenByOwner: numbering.isChosenByOwner,
      isNumberingUsed: request.isNumberingUsed,
      seasons: [...new Set(episodes.map((episode) => episode.seasonNumber))],
      acceptedUnmappedPaths: kept.files
        .map((file) => file.name)
        .filter((name) => isVideo(name) && !linkedPaths.has(name))
        .sort(compareInNameOrder)
        .map(getStoredPath),
      linksMadeByHand: filesWithStoredLink.map(({ path, code }) => ({ path: getStoredPath(path), code })),
      anidbId: numbering.isChosenByOwner ? null : kept.anidbId,
    },
    episodes,
  }
}

/** Why the service added a source without the owner. */
export type AddedReason = NonNullable<Source['addedReason']>

/**
 * The source that a download request with the follow flag creates, with its stored codes. The source stores the
 * subtitle level and the forum of the release when the preview knows them. A source that the service added stores
 * the reason and starts with the priority 0. The source of the owner starts with the given priority, or with 1. The
 * source is active, has no mark and has no check time, because no check ran for it. Each code gets the time of
 * storing as its first-seen time, with the flag 'seen when the source was stored' and without a failed mark.
 */
export function buildNewSource(
  torrent: {
    seriesId: number
    infoHash: string
    kept: Pick<KeptPreview, 'releaseName' | 'topicUrl' | 'downloadUrl' | 'subtitleLevel' | 'forumId'>
    priority?: number | undefined
  },
  confirmed: ConfirmedMapping,
  now: Date,
  addedReason: AddedReason | null = null,
): { source: NewSource; storedCodes: Omit<StoredCode, 'sourceId'>[] } {
  const { seriesId, infoHash, kept } = torrent
  const time = toStoredTime(now)
  const topicKey = getTopicKey(kept.topicUrl)
  return {
    source: {
      seriesId,
      topicUrl: topicKey === null ? null : kept.topicUrl,
      topicKey,
      downloadUrl: kept.downloadUrl,
      name: kept.releaseName,
      infoHash,
      priority: addedReason === null ? (torrent.priority ?? 1) : 0,
      isPaused: false,
      ...confirmed.fields,
      needsMappingCheck: false,
      areCodesRead: true,
      checkedAt: null,
      changedAt: time,
      error: null,
      createdAt: time,
      subtitleLevel: kept.subtitleLevel ?? null,
      forumId: kept.forumId ?? null,
      isAddedByService: addedReason !== null,
      addedReason,
    },
    storedCodes: confirmed.episodes.map(({ seasonNumber, episodeNumber }) => ({
      seasonNumber,
      episodeNumber,
      ...getCodeFacts('firstReading', undefined, time),
    })),
  }
}

/**
 * What a confirm stores on an existing source. The numbering and the lists come from the confirmed mapping,
 * the info hash and the release name from the torrent, and the mark ends. The rank and the paused flag stay.
 * The stored codes are those of all files with a link. A code that the source had keeps its first-seen time and
 * its flag, and a new code gets the current time and the flag 'seen when the source was stored'. A new info hash
 * sets the change time and removes the failed marks. A source with no stored subtitle level gets the level that the
 * preview knows.
 */
export function getSourceMappingUpdate(
  source: Pick<Source, 'id' | 'infoHash' | 'subtitleLevel'>,
  currentCodes: readonly StoredCode[],
  infoHash: string,
  kept: Pick<KeptPreview, 'releaseName' | 'subtitleLevel'>,
  confirmed: ConfirmedMapping,
  now: Date,
): { fields: Partial<Source>; storedCodes: StoredCode[] } {
  const time = toStoredTime(now)
  const isInfoHashNew = source.infoHash !== infoHash
  return {
    fields: {
      ...confirmed.fields,
      infoHash,
      name: kept.releaseName,
      needsMappingCheck: false,
      areCodesRead: true,
      ...(isInfoHashNew ? { changedAt: time } : {}),
      ...(source.subtitleLevel === null && kept.subtitleLevel !== undefined ? { subtitleLevel: kept.subtitleLevel } : {}),
    },
    storedCodes: confirmed.episodes.map((episode) => ({
      sourceId: source.id,
      seasonNumber: episode.seasonNumber,
      episodeNumber: episode.episodeNumber,
      ...getCodeFacts(isInfoHashNew ? 'confirmOfNewTorrent' : 'confirm', findStoredCode(currentCodes, episode), time),
    })),
  }
}

/** What the start of one job needs: the video files of the job and the torrent that holds them. */
export type JobInput = Pick<Job, 'infoHash' | 'seriesId' | 'sourceId' | 'siteName' | 'isReplacement' | 'subtitleLevel'> & {
  origin: NonNullable<Job['origin']>
  releaseName: string
  torrentBytes: Uint8Array | null
  torrentFiles: readonly TorrentFile[]
  files: readonly JobFile[]
  seriesTitles: readonly string[]
}

/** Starts the selected files in qBittorrent. The files of the other jobs of the torrent continue to download. */
function startFiles(db: Db, services: Services, download: Omit<Download, 'downloadingFileNames'>): Promise<void> {
  const downloadingFileNames = getDownloadingFileNames(loadJobs(db), download.infoHash)
  return services.qbittorrent.startWantedFiles({ ...download, downloadingFileNames })
}

/** Starts the files of one job in qBittorrent and returns the job without storing it. */
export async function buildStartedJob(db: Db, services: Services, jobInput: JobInput): Promise<Omit<Job, 'id'>> {
  const { infoHash, seriesId, sourceId, siteName, releaseName, files, isReplacement, subtitleLevel, origin } = jobInput
  await startFiles(db, services, {
    infoHash,
    torrentBytes: jobInput.torrentBytes,
    selectedNames: files.map((file) => file.name),
    seriesTitles: jobInput.seriesTitles,
  })
  // The release type follows the videos of the whole torrent, and a job can hold only some of them.
  const videoCount = jobInput.torrentFiles.filter((file) => isVideo(file.name)).length
  const releaseType = getReleaseType(videoCount)
  const job = { infoHash, seriesId, sourceId, siteName, name: releaseName, files, releaseType }
  return buildJob({ ...job, isReplacement, subtitleLevel, origin }, services.now())
}

export function formatJobLine(jobId: number, releaseName: string, files: readonly JobFile[]): string {
  return `Job ${jobId} downloads ${files.map((file) => file.code).join(', ')} from ${releaseName}.`
}

/**
 * Starts the files of one job in qBittorrent and stores the job. The job is stored only after qBittorrent
 * took every step of the start. Returns the id of the job.
 */
export async function startJob(db: Db, services: Services, jobInput: JobInput): Promise<number> {
  const jobId = saveJob(db, await buildStartedJob(db, services, jobInput))
  services.log.info(formatJobLine(jobId, jobInput.releaseName, jobInput.files))
  return jobId
}

/**
 * Starts one job for each torrent of a joined nyaa row that has a selected file. The jobs are stored only after
 * qBittorrent took every step of each start. Returns the ids of the jobs in the order of the torrents.
 */
async function startPartJobs(
  db: Db,
  services: Services,
  jobInput: JobInput,
  parts: readonly TorrentPart[],
  resolvedFiles: readonly ResolvedFile[],
): Promise<number[]> {
  const started: { job: Omit<Job, 'id'>; part: TorrentPart; files: JobFile[] }[] = []
  for (const part of parts) {
    const names = new Set(part.files.map((file) => file.name))
    const partFiles = resolvedFiles.filter((file) => names.has(file.path))
    const files = getJobFiles(partFiles)
    if (files.length === 0) continue
    const job = await buildStartedJob(db, services, {
      ...jobInput,
      infoHash: part.infoHash,
      releaseName: part.releaseName,
      torrentBytes: part.torrentBytes,
      torrentFiles: part.files,
      files,
      isReplacement: hasEpisodeWithFile(partFiles),
    })
    started.push({ job, part, files })
  }
  return started.map(({ job, part, files }) => {
    const jobId = saveJob(db, job)
    services.log.info(formatJobLine(jobId, part.releaseName, files))
    return jobId
  })
}

/** The error text for a topic that is already a source. It names the series that has the source. */
async function formatSourceRefusal(services: Services, source: Source): Promise<string> {
  const series = (await services.sonarr.getSeries()).find((item) => item.id === source.seriesId)
  const title = series?.title ?? 'Unknown series'
  return `This topic is already a source of ${title}. Turn off "Add as a source" to download from it.`
}

/** The error text for a torrent that cannot become a new source, or nothing for a torrent that can. */
async function getRefusalOfNewSource(
  db: Db,
  services: Services,
  request: Pick<DownloadRequest, 'seriesId' | 'infoHash'>,
  kept: KeptPreview,
): Promise<string | null> {
  if (!canBeFollowed(kept)) {
    return (
      'The service cannot check this torrent for new episodes, because it has no topic link and no download link. ' +
      'Turn off "Add as a source", then confirm the mapping again.'
    )
  }
  const source = findSourceOfNewTorrent(loadSources(db), request.seriesId, { ...kept, infoHash: request.infoHash })
  return source === undefined ? null : formatSourceRefusal(services, source)
}

/**
 * Starts the download of a request and stores its job. For a followed series with the follow flag on, it also
 * stores the topic of the torrent as a new source, and a request without a selected file then starts no job.
 * A download never starts following, so for a series that is not followed the request is one job. A joined nyaa row
 * is the exception: it starts one job for each torrent that has a selected file, and the answer names the first job.
 * If the start of one torrent fails, the torrents that started before it stay in qBittorrent without a job.
 * With the follow flag off and a torrent that belongs to a source of the series, it saves the mapping on that
 * source, and the job is a job of that source. A request without a selected file then saves the mapping and
 * starts no job. The request is checked before qBittorrent is called and before anything is stored, so a refused
 * request changes nothing. The job and the source are stored only after qBittorrent took every step of the start.
 * If following ends during the start, the request stores only the job. If the topic becomes a source during the
 * start, the request is refused after the start, and the started files stay in qBittorrent without a job.
 * No job of the series refuses a file, so the owner can download the episode of a running job again.
 * The origin says who started the request. A request of the service gives the reason of its new source. Such a request
 * for a series that is not followed is refused before qBittorrent is called.
 */
export function startRequestedJob(
  db: Db,
  services: Services,
  request: DownloadRequest,
  keptPreviews: KeptPreviews,
  origin: NonNullable<Job['origin']>,
  addedReason: AddedReason | null = null,
): Promise<DownloadAnswer> {
  const { seriesId, infoHash } = request
  const { sonarr, log } = services
  return runWithKeptPreview(keptPreviews, infoHash, async (kept): Promise<DownloadAnswer> => {
    const isFollowOn = request.isFollowOn && loadFollowedSeriesIds(db).includes(seriesId)
    if (addedReason !== null && !isFollowOn) {
      throw new OwnerError('Following of the series ended, so the service did not add the topic as a source.')
    }
    // A request with the follow flag on is refused for a torrent of a source, so only the other requests look for it.
    // The torrents of a joined row belong to no source, also when a source has the info hash of one of them.
    const existingSource =
      isFollowOn || kept.parts !== undefined
        ? undefined
        : findSourceOfTorrentInSeries(loadSources(db), seriesId, { ...kept, infoHash })
    const episodes = await sonarr.getEpisodes(seriesId)
    const resolvedFiles = getResolvedFiles({ ...request, isFollowOn }, kept.files, episodes, existingSource !== undefined)
    const files = getJobFiles(resolvedFiles)
    const seriesTitles = await sonarr.getTitles(seriesId)
    const followRefusal = isFollowOn ? await getRefusalOfNewSource(db, services, request, kept) : null
    if (followRefusal !== null) throw new OwnerError(followRefusal)

    const jobInput: JobInput = {
      infoHash,
      seriesId,
      sourceId: existingSource?.id ?? null,
      siteName: existingSource === undefined ? null : getSiteName(existingSource),
      releaseName: kept.releaseName,
      torrentBytes: kept.torrentBytes,
      torrentFiles: kept.files,
      files,
      seriesTitles,
      isReplacement: hasEpisodeWithFile(resolvedFiles),
      subtitleLevel: kept.subtitleLevel ?? null,
      origin,
    }

    if (!isFollowOn && existingSource === undefined && kept.parts !== undefined) {
      // The check of the request refuses a request without a selected file, so at least one job starts.
      const jobIds = await startPartJobs(db, services, jobInput, kept.parts, resolvedFiles)
      return { jobId: jobIds[0]!, seriesId, sourceId: null, following: 'notFollowed' }
    }
    if (!isFollowOn && existingSource === undefined) {
      // The check of the request refuses a request without a selected file, so the job has files.
      const jobId = await startJob(db, services, jobInput)
      return { jobId, seriesId, sourceId: null, following: 'notFollowed' }
    }
    const job = files.length > 0 ? await buildStartedJob(db, services, jobInput) : null
    const confirmed = getConfirmedMapping(request, resolvedFiles, kept, seriesTitles)
    if (existingSource !== undefined) {
      const currentCodes = loadStoredCodes(db, existingSource.id)
      const update = getSourceMappingUpdate(existingSource, currentCodes, infoHash, kept, confirmed, services.now())
      const jobId = saveSourceMapping(db, existingSource.id, update.fields, update.storedCodes, job)
      if (jobId !== null) log.info(formatJobLine(jobId, kept.releaseName, files))
      return { jobId, seriesId, sourceId: existingSource.id, following: 'notFollowed' }
    }
    const { source, storedCodes } = buildNewSource({ seriesId, infoHash, kept, priority: request.priority }, confirmed, services.now(), addedReason)
    const saved = saveNewSource(db, source, storedCodes, job)
    if ('isSeriesFollowed' in saved) {
      if (saved.jobId === null) {
        throw new OwnerError('Following of the series ended before the service stored the source. Follow the series, then confirm the mapping again.')
      }
      log.info(formatJobLine(saved.jobId, kept.releaseName, files))
      return { jobId: saved.jobId, seriesId, sourceId: null, following: 'notFollowed' }
    }
    if ('sourceOfTorrent' in saved) throw new OwnerError(await formatSourceRefusal(services, saved.sourceOfTorrent))
    log.info(`Source ${saved.sourceId} follows ${kept.releaseName} for the series ${seriesId}.`)
    if (saved.jobId !== null) log.info(formatJobLine(saved.jobId, kept.releaseName, files))
    return { seriesId, ...saved, following: 'sourceAdded' }
  })
}

export const movieDownloadRequestSchema = z.object({
  movieId: z.int(),
  /** The key of the kept preview. */
  infoHash: infoHashSchema,
  /** The full path of the one selected video file. Its sidecar files and the shared files download with it. */
  paths: z.array(z.string()),
})

export type MovieDownloadRequest = z.infer<typeof movieDownloadRequestSchema>

/** The error text of a movie download request with a wrong file list, or nothing for a correct list. */
export function getMovieFilesProblem(
  paths: readonly string[],
  torrentFiles: readonly TorrentFile[],
  movieTitles: readonly string[],
): string | null {
  // The import gives every file of a movie job to Radarr as the movie, so a movie job holds one video file.
  const [path] = paths
  if (path === undefined || paths.length > 1) return 'Select one video file of the movie, then download again.'
  const name = getLastPathPart(path)
  if (!torrentFiles.some((file) => file.name === path)) {
    return `The download did not start. The torrent has no file ${path}. Preview the torrent again.`
  }
  if (!isVideo(path)) return `The download did not start. ${name} is not a video file. Preview the torrent again.`
  if (readFileName(path, movieTitles).extraCause !== null) {
    return `The download did not start. ${name} is an extra, such as a sample or a trailer. Select the video file of the movie, then download again.`
  }
  return null
}

/**
 * Starts the selected file of a movie torrent as one job of the movie, and stores the job after qBittorrent took
 * every step of the start. A movie has no sources, so the download adds none. The job of a movie that has a file is a
 * replacement.
 */
export function startMovieJob(
  db: Db,
  services: Services,
  radarr: RadarrClient,
  request: MovieDownloadRequest,
  keptPreviews: KeptPreviews,
  origin: NonNullable<Job['origin']>,
): Promise<{ jobId: number; movieId: number }> {
  const { movieId, infoHash, paths } = request
  return runWithKeptPreview(keptPreviews, infoHash, async (kept) => {
    const movie = await radarr.getMovie(movieId)
    const movieTitles = getMovieTitles(movie)
    const isReplacement = movie.file !== null
    const problem = getMovieFilesProblem(paths, kept.files, movieTitles)
    if (problem !== null) throw new OwnerError(problem)
    await startFiles(db, services, {
      infoHash,
      torrentBytes: kept.torrentBytes,
      selectedNames: paths,
      seriesTitles: movieTitles,
    })
    const files = paths.map((name) => ({ name, code: '', episodeIds: [] }))
    const subtitleLevel = kept.subtitleLevel ?? null
    const job = buildJob(
      { infoHash, seriesId: null, movieId, name: kept.releaseName, files, releaseType: null, subtitleLevel, isReplacement, origin },
      services.now(),
    )
    const jobId = saveJob(db, job)
    services.log.info(`Job ${jobId} downloads the movie ${movieId} from ${kept.releaseName}.`)
    return { jobId, movieId }
  })
}
