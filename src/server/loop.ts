import { z } from 'zod'
import { runAutomaticWork } from './automatic-sources'
import type { DailySearches } from './automatic-sources'
import type { Config } from './config'
import { loadJobs, saveJobResult, saveRetry } from './db'
import type { Db } from './db'
import { formatSingleCode } from '../shared/episodes'
import type { MissingSetting } from '../shared/settings'
import { OwnerError, getErrorText } from './errors'
import { runImport, runMovieImport } from './import'
import type { JobResult } from './import'
import type { FeedReads } from './feeds'
import { parseJob } from './jobs'
import type { NotificationData, NotifiedItem } from './notifications'
import type { Services } from './jobs'
import { endMovieFollowingAfterImport, runMovieFollowing } from './movie-following'
import type { MovieReads } from './movie-following'
import type { ListedTorrent } from './qbittorrent'
import { checkRecycleBins } from './recycle-bins'
import { NO_ROUND_CANDIDATES, createRoundCandidates } from './round-candidates'
import { runStalledCheck } from './stalled-series'
import { runRound } from './rounds'
import { runNyaaJobs } from './nyaa-jobs'
import type { NyaaReads, NyaaReadTimes } from './nyaa-jobs'
import type { Job } from './schema'
import { removeSecrets } from './secrets'
import { toStoredTime } from './time'

const PASS_PAUSE_SECONDS = 30
const ERROR_STATES = ['error', 'missingFiles']
/** qBittorrent still works on the files of a torrent in one of these states, also when its progress is complete. */
const BUSY_STATES = ['moving', 'checkingDL', 'checkingUP', 'checkingResumeData', 'metaDL', 'forcedMetaDL', 'allocating']

/** The fields of a torrent in qBittorrent that decide what a pass does with a job. */
type JobTorrent = Pick<ListedTorrent, 'state' | 'progress' | 'savePath'>

type JobBranch = { kind: 'fail'; message: string } | { kind: 'import'; savePath: string } | { kind: 'wait' }

/** What a pass does with a downloading job. No torrent means that qBittorrent does not have the torrent of the job. */
export function getJobBranch(torrent: JobTorrent | null): JobBranch {
  if (torrent === null) return { kind: 'fail', message: 'The torrent was removed from qBittorrent.' }
  if (ERROR_STATES.includes(torrent.state)) {
    return { kind: 'fail', message: `qBittorrent reports the state ${torrent.state}.` }
  }
  const isReady = torrent.progress >= 1 && !BUSY_STATES.includes(torrent.state)
  return isReady ? { kind: 'import', savePath: torrent.savePath } : { kind: 'wait' }
}

/** Where the loop reads the current services and keeps the time of the next round. */
export type LoopRuntime = {
  /** Read at the start of each pass. The job step and the round of a pass keep the services of that start. */
  getCurrent: () => {
    services: Services
    config: Pick<Config, 'checkIntervalMinutes' | 'telegramEnabled' | 'notifyNewCandidates'>
    missingSettings: MissingSetting[]
    /** The page uses the same searches, so a daily search replaces the provider reads that the page kept. */
    releaseSearches: DailySearches & NyaaReads & MovieReads
  }
  getNextRoundTime: () => Date | null
  /** The loop calls it before the first check of each round. */
  saveNextRoundTime: (time: Date) => void
}

type WatchCheck = { kind: 'go' } | { kind: 'wait' } | { kind: 'fail'; message: string }

/**
 * True for an automatic nyaa job and for every other job that the service started. An older job has no origin, and
 * it counts as started by the service when it replaces a file.
 */
function isStartedByService(job: Job): boolean {
  return job.origin === 'nyaa' || job.origin === 'service' || (job.origin === null && job.isReplacement)
}

/**
 * Reads the watch states again for a job that the service started, when its episodes or its movie have a file now.
 * Someone can watch a file, or a file can arrive, while the job downloads. A state that is not known, and a failed
 * read, make the job wait.
 */
async function checkWatchBeforeImport(job: Job, services: Services): Promise<WatchCheck> {
  // A retry by the owner is a decision of the owner, so it skips this check whatever Jellyfin says.
  if (job.isRetriedByOwner || !isStartedByService(job)) return { kind: 'go' }
  const failure = (what: string): WatchCheck => ({
    kind: 'fail',
    message: `Jellyfin shows ${what} as watched, so the library file stays and the new file is not imported. To replace the file, download it again by hand.`,
  })
  if (job.movieId !== null) {
    const movie = services.radarr === null ? null : await services.radarr.getMovie(job.movieId)
    if (movie === null || movie.file === null) return { kind: 'go' }
    const state = await services.jellyfin.readMovieState(movie.tmdbId)
    return state === 'unwatched' ? { kind: 'go' } : state === 'watched' ? failure('the movie') : { kind: 'wait' }
  }
  if (job.seriesId === null) return { kind: 'go' }
  const { episodeIds } = parseJob(job)
  const episodes = await services.sonarr.getEpisodes(job.seriesId)
  const jobFileIds = new Set(
    episodes.filter((episode) => episodeIds.includes(episode.id) && episode.hasFile).map((episode) => episode.episodeFileId),
  )
  // One library file can hold more episodes than the job has, and every one of them counts.
  const filesToReplace = episodes.filter((episode) => episode.hasFile && jobFileIds.has(episode.episodeFileId))
  if (filesToReplace.length === 0) return { kind: 'go' }
  const getState = await services.jellyfin.readEpisodeStates((await services.sonarr.getSeriesDetails(job.seriesId)).tvdbId)
  const states = filesToReplace.map((episode) => ({ episode, state: getState(episode) }))
  const watched = states.filter(({ state }) => state === 'watched')
  if (watched.length > 0) return failure(watched.map(({ episode }) => formatSingleCode(episode)).join(', '))
  return states.every(({ state }) => state === 'unwatched') ? { kind: 'go' } : { kind: 'wait' }
}

/**
 * Looks one time at every job in the state downloading. A failed import fails only its own job. A failed call
 * of qBittorrent ends the step with its error, so the jobs after it wait for the next pass. A job that waits for a
 * watch state stays downloading, and its id goes into the set of waiting jobs, so the log names the wait one time.
 * When the services are no longer current, the rest of the jobs waits for the next pass.
 */
export async function advanceJobs(
  db: Db,
  services: Services,
  waitingJobIds: Set<number> = new Set(),
  areServicesCurrent: () => boolean = () => true,
): Promise<void> {
  const { log, secrets } = services
  for (const job of loadJobs(db).filter((item) => item.state === 'downloading')) {
    if (!areServicesCurrent()) return
    const branch = getJobBranch(await services.qbittorrent.getTorrent(job.infoHash))
    if (branch.kind === 'wait') continue
    let result: JobResult
    if (branch.kind === 'fail') {
      result = { state: 'failed', message: branch.message, failedStep: 'download' }
    } else {
      let watchCheck: WatchCheck
      try {
        watchCheck = await checkWatchBeforeImport(job, services)
      } catch (error) {
        if (!waitingJobIds.has(job.id)) {
          log.warning(`The watch state for job ${job.id} was not read: ${getErrorText(error, secrets)}`)
        }
        watchCheck = { kind: 'wait' }
      }
      if (watchCheck.kind === 'wait') {
        if (!waitingJobIds.has(job.id)) {
          waitingJobIds.add(job.id)
          log.info(`Job ${job.id} is complete and waits, because Jellyfin does not show the watch state of its library file.`)
        }
        continue
      }
      waitingJobIds.delete(job.id)
      if (watchCheck.kind === 'fail') {
        result = { state: 'failed', message: watchCheck.message, failedStep: 'import' }
      } else {
        try {
          result = await importJob(job, branch.savePath, services)
        } catch (error) {
          log.error(`The import of job ${job.id} failed.`, error)
          result = { state: 'failed', message: getErrorText(error, secrets), failedStep: 'import' }
        }
      }
    }
    if (result.state === 'imported') {
      const message = await endMovieFollowingAfterImport(db, services, job, result.message)
      if (message !== null) result = { ...result, message }
    }
    // A message can quote an answer of Sonarr or Radarr, and such an answer can hold a link with the API key of an indexer.
    const message = removeSecrets(result.message, secrets)
    saveJobResult(db, job.id, {
      state: result.state,
      message,
      failedStep: result.state === 'failed' ? result.failedStep : null,
      importedEpisodeIds: result.state === 'imported' ? result.importedEpisodeIds : null,
      updatedAt: toStoredTime(services.now()),
    })
    log.info(`Job ${job.id} is ${result.state}: ${message}`)
    services.sendNotification(buildJobEndNotification(job, result, message))
  }
}

function buildJobEndNotification(job: Job, result: JobResult, message: string): NotificationData {
  const item: NotifiedItem = job.movieId === null ? { kind: 'series', id: job.seriesId! } : { kind: 'movie', id: job.movieId }
  const { codes, episodeIds } = parseJob(job)
  if (result.state === 'failed') {
    return { kind: 'failedJobs', item, codes, failedStep: result.failedStep, failureText: message, releaseName: job.name }
  }
  return {
    kind: 'newContent',
    item,
    episodeIds: result.importedEpisodeIds ?? episodeIds,
    codes,
    isReplacement: job.isReplacement,
    releaseName: job.name,
  }
}

/** A job with a movie id goes to Radarr, and every other job goes to Sonarr. */
function importJob(job: Job, savePath: string, services: Services): Promise<JobResult> {
  if (job.movieId !== null) {
    if (services.radarr === null) {
      throw new OwnerError("This job is for a movie, but the API key of Radarr is not set. Enter it in 'Settings', then retry the job.")
    }
    return runMovieImport({ ...job, movieId: job.movieId }, savePath, services.radarr)
  }
  if (job.seriesId === null) throw new OwnerError(`Job ${job.id} has no series and no movie, so nothing can import it.`)
  return runImport({ ...job, seriesId: job.seriesId }, savePath, services.sonarr)
}

/**
 * Runs one pass after the other and never ends. No timer starts a pass: a pass can last 30 minutes because
 * of the wait for an import, and a second pass at the same time could import a job two times.
 * The first pass begins a round. Each later round begins one check interval after the start of the round before it.
 */
export async function runLoop(db: Db, runtime: LoopRuntime): Promise<never> {
  let categoryServices: Services | null = null
  const feedReads: FeedReads = new Map()
  const nyaaReadTimes: NyaaReadTimes = new Map()
  const waitingJobIds = new Set<number>()
  let isWaitingForSettings = false
  for (;;) {
    const { services, config, releaseSearches, missingSettings } = runtime.getCurrent()
    if (missingSettings.length > 0) {
      if (!isWaitingForSettings) {
        const names = missingSettings.map(({ label }) => label).join(', ')
        services.log.info(`The service does no work, because required settings are not set: ${names}. Enter them in 'Settings'.`)
        isWaitingForSettings = true
      }
      await services.wait(PASS_PAUSE_SECONDS * 1000)
      continue
    }
    isWaitingForSettings = false
    try {
      if (categoryServices !== services) {
        await services.qbittorrent.createMissingCategory()
        categoryServices = services
      }
      const areServicesCurrent = () => runtime.getCurrent().services === services
      await advanceJobs(db, services, waitingJobIds, areServicesCurrent)
      // An import can last 30 minutes, and the round after it must not start with old clients.
      if (!areServicesCurrent()) continue
      const time = services.now()
      const nextRoundTime = runtime.getNextRoundTime()
      if (nextRoundTime === null || time >= nextRoundTime) {
        runtime.saveNextRoundTime(new Date(time.getTime() + config.checkIntervalMinutes * 60_000))
        // A kind that a save turns on during the round stays silent about the candidates that the round found.
        const roundCandidates =
          config.telegramEnabled && config.notifyNewCandidates ? createRoundCandidates(db, services) : NO_ROUND_CANDIDATES
        try {
          services.providers.startRound()
          await checkRecycleBins(services)
          await runRound(db, services, feedReads, roundCandidates)
          await runAutomaticWork(db, services, releaseSearches, time, roundCandidates)
          await runNyaaJobs(db, services, releaseSearches, nyaaReadTimes, roundCandidates)
          await runMovieFollowing(db, services, releaseSearches, time, roundCandidates)
          await runStalledCheck(db, services)
        } finally {
          roundCandidates.close()
        }
      }
    } catch (error) {
      services.log.error(`The background loop failed. It tries again in ${PASS_PAUSE_SECONDS} seconds.`, error)
    }
    await services.wait(PASS_PAUSE_SECONDS * 1000)
  }
}

export const retryRequestSchema = z.object({ jobId: z.int() })

/**
 * Puts a failed job back to the state downloading, so the next pass of the loop continues it. The torrent starts
 * only when qBittorrent has it. Without the torrent the next pass fails the job again with the reason.
 * The job is stored only after the torrent started, so a torrent that does not start leaves the job failed.
 */
export async function retryJob(db: Db, services: Services, jobId: number): Promise<void> {
  const { qbittorrent } = services
  const job = loadJobs(db).find((item) => item.id === jobId)
  if (job === undefined) throw new OwnerError(`No job has the id ${jobId}. Reload the page and try again.`, 404)
  if (job.state !== 'failed') throw new OwnerError(`Job ${job.id} did not fail, so there is nothing to retry.`)
  if ((await qbittorrent.getTorrent(job.infoHash)) !== null) await qbittorrent.startTorrent(job.infoHash)
  saveRetry(db, job.id, toStoredTime(services.now()))
}
