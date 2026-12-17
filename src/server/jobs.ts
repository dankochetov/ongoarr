import { z } from 'zod'
import type { AnimeLists } from './anime-lists'
import type { RussianTitleReader } from './anime-titles'
import { OwnerError } from './errors'
import type { Log } from './log'
import type { QbittorrentClient } from './qbittorrent'
import type { Job } from './schema'
import type { RadarrClient } from './radarr'
import type { SonarrClient } from './sonarr'
import type { NotificationData } from './notifications'
import type { JellyfinClient } from './jellyfin'
import { toStoredTime } from './time'
import type { Clock } from './time'
import type { ProviderRegistry } from './providers/registry'
import type { RecycleBinCheck } from './recycle-bins'

/**
 * A file of a job in the form that the jobs table stores as JSON text. The keys are in snake case, because the rows
 * from before the migration have this form. A file of a movie job has no code and no episodes.
 */
const storedJobFileSchema = z.object({
  name: z.string(),
  code: z.string().default(''),
  episode_ids: z.array(z.int()).default([]),
  release_type: z.string().nullish(),
})

export type StoredJobFile = z.infer<typeof storedJobFileSchema>

export type ParsedJob = Job & { codes: string[]; episodeIds: number[] }

/**
 * A stored text that is no list of files gives a job without files, and an entry that is no file is left out,
 * so one damaged row cannot fail the state.
 */
export function parseStoredFiles(text: string): StoredJobFile[] {
  let files: unknown
  try {
    files = JSON.parse(text)
  } catch {
    return []
  }
  if (!Array.isArray(files)) return []
  return files.flatMap((file: unknown) => {
    const result = storedJobFileSchema.safeParse(file)
    return result.success ? [result.data] : []
  })
}

export function parseJob(job: Job): ParsedJob {
  const files = parseStoredFiles(job.files)
  const codes = files.flatMap((file) => (file.code === '' ? [] : [file.code]))
  return { ...job, codes, episodeIds: files.flatMap((file) => file.episode_ids) }
}

export function getDownloadingEpisodeIds(jobs: readonly Pick<ParsedJob, 'state' | 'episodeIds'>[]): Set<number> {
  return new Set(jobs.filter((job) => job.state === 'downloading').flatMap((job) => job.episodeIds))
}

/** The torrents whose progress a state request asks from qBittorrent. Several jobs can download from one torrent. */
export function getDownloadingInfoHashes(jobs: readonly Pick<Job, 'state' | 'infoHash'>[]): string[] {
  return [...new Set(jobs.filter((job) => job.state === 'downloading').map((job) => job.infoHash))]
}

/**
 * The progress of the torrents of the downloading jobs, from 0 to 1, by info hash. qBittorrent is asked in one
 * call, and only while a job downloads. When qBittorrent gives no answer, the state answer must still arrive,
 * so no torrent has a progress then, and the log gets one warning.
 */
export async function loadProgress(
  jobs: readonly Pick<Job, 'state' | 'infoHash'>[],
  getProgress: (infoHashes: readonly string[]) => Promise<Map<string, number>>,
  writeWarning: (line: string) => void,
): Promise<Map<string, number>> {
  const infoHashes = getDownloadingInfoHashes(jobs)
  if (infoHashes.length === 0) return new Map()
  try {
    return await getProgress(infoHashes)
  } catch (error) {
    if (!(error instanceof OwnerError)) throw error
    writeWarning(`The state answer holds no progress of the downloading jobs. ${error.message}`)
    return new Map()
  }
}

/** The names of the video files of the jobs that download from a torrent. */
export function getDownloadingFileNames(
  jobs: readonly Pick<Job, 'state' | 'infoHash' | 'files'>[],
  infoHash: string,
): string[] {
  const downloadingJobs = jobs.filter((job) => job.state === 'downloading' && job.infoHash === infoHash)
  return downloadingJobs.flatMap((job) => parseStoredFiles(job.files).map((file) => file.name))
}

/**
 * The release type of the files of a job comes from the count of the videos in the torrent. Sonarr can score an
 * unknown type below the minimum of a quality profile, so a job never stores that type.
 */
export function getReleaseType(videoCount: number): string {
  return videoCount > 1 ? 'multiEpisode' : 'singleEpisode'
}

/** A selected video file of a download with the episodes that its code resolved to. */
export type JobFile = {
  /** The full path inside the torrent. */
  name: string
  /** The code in its standard form. */
  code: string
  episodeIds: number[]
}

type NewJob = Pick<Job, 'infoHash' | 'seriesId' | 'name'> & { origin: NonNullable<Job['origin']> } &
  Partial<Pick<Job, 'sourceId' | 'siteName' | 'movieId' | 'isReplacement' | 'subtitleLevel'>> & {
    files: readonly JobFile[]
    releaseType: string | null
  }

/**
 * The row of a job that starts. A job without a source id and a site name has no source. A movie job has no release
 * type.
 */
export function buildJob({ files, releaseType, ...job }: NewJob, now: Date): Omit<Job, 'id'> {
  const storedFiles: StoredJobFile[] = files.map(({ name, code, episodeIds }) => ({
    name,
    code,
    episode_ids: episodeIds,
    release_type: releaseType,
  }))
  const time = toStoredTime(now)
  return {
    sourceId: null,
    siteName: null,
    movieId: null,
    ...job,
    isReplacement: job.isReplacement ?? false,
    isRetriedByOwner: false,
    importedEpisodeIds: null,
    subtitleLevel: job.subtitleLevel ?? null,
    files: JSON.stringify(storedFiles),
    state: 'downloading',
    message: null,
    failedStep: null,
    createdAt: time,
    updatedAt: time,
  }
}

/**
 * One lock lets a single check or a single download run at a time. Each action starts after the action
 * before it ended, also when that action failed.
 */
export function createLock() {
  let lastAction: Promise<unknown> = Promise.resolve()
  return <Result>(run: () => Promise<Result>): Promise<Result> => {
    const action = lastAction.then(run, run)
    lastAction = action
    return action
  }
}

export type Lock = ReturnType<typeof createLock>

/** The other services and the values of the process that a job function uses next to the database. */
export type Services = Pick<Clock, 'wait'> & {
  sonarr: SonarrClient
  /** Movies are off when the configuration has no Radarr API key. */
  radarr: RadarrClient | null
  qbittorrent: QbittorrentClient
  /** Gives the watch states. Without a key every state is not known, and the service replaces no file on its own. */
  jellyfin: JellyfinClient
  providers: ProviderRegistry
  /** The anime id lists of the last download. */
  getAnimeLists: () => AnimeLists
  /** Gives no title when the read fails. */
  getRussianTitle: RussianTitleReader
  log: Log
  /** No stored text and no answer may hold one of these texts. */
  secrets: readonly string[]
  now: () => Date
  /** The one lock of the service. Each check of a source and each download request run under it. */
  runLocked: Lock
  /** The loop reads the paths again at the start of each round. */
  recycleBins: RecycleBinCheck
  /** Never throws and never waits for Telegram. A kind that is off, or notifications that are off, send nothing. */
  sendNotification: (notification: NotificationData) => void
}

type DatedJob = { id: number; createdAt: string; episodeIds: readonly number[] }

// Stored times have one form, so two of them compare as texts.
function isNewerJob<Field extends 'createdAt' | 'updatedAt'>(
  job: Pick<Job, 'id' | Field>,
  other: Pick<Job, 'id' | Field>,
  timeField: Field,
): boolean {
  return job[timeField] > other[timeField] || (job[timeField] === other[timeField] && job.id > other.id)
}

/**
 * The newest job of each episode, by the id of the episode: the job that was created last among the jobs
 * that cover the episode. A retry changes only the update time, so it does not make a job newer.
 */
export function getNewestJobs<SomeJob extends DatedJob>(jobs: readonly SomeJob[]): Map<number, SomeJob> {
  const newestJobs = new Map<number, SomeJob>()
  for (const job of jobs) {
    for (const episodeId of job.episodeIds) {
      const newest = newestJobs.get(episodeId)
      if (newest === undefined || isNewerJob(job, newest, 'createdAt')) newestJobs.set(episodeId, job)
    }
  }
  return newestJobs
}

export type DeliveringJob = Pick<Job, 'id' | 'state' | 'updatedAt' | 'importedEpisodeIds'> & {
  episodeIds: readonly number[]
}

/**
 * The job that delivered the library file of each episode, by the id of the episode: among the imported jobs that
 * delivered the episode, the one with the latest import time, then the one with the highest id. The update time of an
 * imported job is its import time, so a retry of an older job makes it the delivering job when it imports last.
 * A job delivered the episodes that it imported. A job from before the list of imported episodes delivered all its
 * episodes.
 */
export function getDeliveringJobs<SomeJob extends DeliveringJob>(jobs: readonly SomeJob[]): Map<number, SomeJob> {
  const deliveringJobs = new Map<number, SomeJob>()
  for (const job of jobs) {
    if (job.state !== 'imported') continue
    for (const episodeId of job.importedEpisodeIds ?? job.episodeIds) {
      const delivering = deliveringJobs.get(episodeId)
      if (delivering === undefined || isNewerJob(job, delivering, 'updatedAt')) deliveringJobs.set(episodeId, job)
    }
  }
  return deliveringJobs
}

/** A failed job needs attention while it is the newest job of at least one of its episodes that is missing. */
export function needsAttention(
  job: ParsedJob,
  newestJobs: ReadonlyMap<number, ParsedJob>,
  missingEpisodeIds: ReadonlySet<number>,
): boolean {
  if (job.state !== 'failed') return false
  return job.episodeIds.some((id) => missingEpisodeIds.has(id) && newestJobs.get(id) === job)
}

/** The newest job of each movie, by the id of the movie. A retry does not make a job newer. */
export function getNewestMovieJobs<SomeJob extends Pick<Job, 'id' | 'createdAt' | 'movieId'>>(
  jobs: readonly SomeJob[],
): Map<number, SomeJob> {
  const newestJobs = new Map<number, SomeJob>()
  for (const job of jobs) {
    if (job.movieId === null) continue
    const newest = newestJobs.get(job.movieId)
    if (newest === undefined || isNewerJob(job, newest, 'createdAt')) newestJobs.set(job.movieId, job)
  }
  return newestJobs
}

/** A movie needs attention when its newest job failed and the movie has no file. */
export function doesMovieNeedAttention(newestJob: Pick<Job, 'state'> | undefined, hasFile: boolean): boolean {
  return newestJob?.state === 'failed' && !hasFile
}
