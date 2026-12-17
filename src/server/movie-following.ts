import { findAnimeMovie, getNyaaMovieAnidbId } from './anime-lists'
import { DAILY_SEARCH_PAUSE_MILLISECONDS, hasFailedWithCurrentInfoHash } from './automatic-sources'
import {
  getFoundReleases,
  loadCandidates,
  removeFailuresWithoutTorrent,
  saveCandidateInfoHash,
  saveFailedAttempt,
  saveFoundReleases,
  saveSearchCandidates,
} from './candidates'
import {
  loadFollowedMovieIds,
  loadFollowedMovies,
  loadJobs,
  loadOwnerSearchTitles,
  saveJobResult,
  saveMovieFirstReadDone,
  saveMovieSearchTime,
  saveMovieUnfollow,
} from './db'
import type { Db } from './db'
import { startMovieJob } from './download'
import { getErrorText, OwnerError } from './errors'
import { passesGate, WITHOUT_FILES } from './gate'
import { doesMovieNeedAttention, getNewestMovieJobs } from './jobs'
import type { Services } from './jobs'
import { readTrackListLevels } from './nyaa-jobs'
import { runMoviePreview } from './preview'
import type { KeptPreviews, MoviePreviewAnswer } from './preview'
import type { Movie, RadarrClient } from './radarr'
import { compareMovieReleases } from './release-rules'
import { areRecycleBinsSet } from './recycle-bins'
import { NO_ROUND_CANDIDATES } from './round-candidates'
import type { RoundCandidates } from './round-candidates'
import { canReplaceOnItsOwn } from './replacements'
import type { ReplaceableFile } from './replacements'
import { buildMovieSearchItem, buildReleases, buildWithRussianTitle } from './release-search'
import type { MovieSearchItem, ReleaseSearches } from './release-search'
import type { Candidate, FollowedMovie, Job } from './schema'
import { toStoredTime } from './time'

/** A movie gets its daily title search only while Radarr gives it one of these statuses. */
const SEARCHED_STATUSES = ['inCinemas', 'released']

const NO_KEPT_RELEASES = { findRelease: () => undefined }

/** The parts of the release searches that the daily read of a movie uses. */
export type MovieReads = Pick<ReleaseSearches, 'start' | 'addFinishedListener' | 'readNyaaList'>

/**
 * True in 'needsAttention' when the newest job of the movie failed. That job waits for the owner. True in
 * 'hasRussianImport' when the newest imported job of the movie had known Russian subtitles and imported after the
 * start of following.
 */
export type MovieDownloadState = {
  file: ReplaceableFile | null
  hasRunningJob: boolean
  needsAttention: boolean
  hasRussianImport: boolean
}

const FOLLOWING_ENDED_TEXT = 'Following ended: imported with Russian subtitles.'

// The Radarr monitored flag of a movie equals its following, and the plan runs only for a followed movie.
const FOLLOWED_MOVIE = { isFollowed: true, isMonitored: true }

/**
 * True when the candidate can download without the owner. The service first saw it after following started. It is
 * not from the add search and not from the first daily read. It did not fail with its current info hash. Its title
 * data passes the gate, because the files of the torrent are known only after the download.
 */
function canDownloadOnItsOwn(candidate: Candidate, startedAt: string): boolean {
  if (candidate.isFromAddSearch || !(Date.parse(candidate.firstSeenAt) > Date.parse(startedAt))) return false
  if (hasFailedWithCurrentInfoHash(candidate.failedGateInfoHash, candidate.infoHash)) return false
  const release = { provider: candidate.provider, facts: candidate.facts, isMovie: true, isForItem: true }
  return passesGate(release, WITHOUT_FILES).isPassed
}

/**
 * The release that downloads on its own: the first release of the movie sort that can download without the owner.
 * A movie with a file gets only a release that can replace the file on its own. A movie with a running job or a
 * failed newest job gets nothing. A movie with a file also gets nothing when its newest imported job in this following
 * had known Russian subtitles. The library subtitle list can still show no Russian after such an import, and a replacement would then
 * download the movie again at each change of the release.
 */
export function getMovieDownloadPlan(
  movie: MovieDownloadState,
  following: Pick<FollowedMovie, 'startedAt'>,
  foundReleases: readonly Candidate[],
): Candidate | null {
  const { file } = movie
  if (movie.hasRunningJob || movie.needsAttention || (file !== null && movie.hasRussianImport)) return null
  const toSort = (candidate: Candidate) => ({ facts: candidate.facts, brokenRule: null, seeders: candidate.seeders })
  const usable = foundReleases.filter(
    (candidate) =>
      canDownloadOnItsOwn(candidate, following.startedAt) &&
      (file === null || canReplaceOnItsOwn(file, candidate.facts, FOLLOWED_MOVIE)),
  )
  return usable.toSorted((first, second) => compareMovieReleases(toSort(first), toSort(second)))[0] ?? null
}

/**
 * The nyaa releases of an anime movie. The Fribb list maps the TMDB id or the IMDb id of the movie to its AniDB id,
 * and the list by that AniDB id holds the releases of the movie. After the first read, a release whose track
 * list read failed is left out, so that the next read stores it with its level. The first read keeps it, because each
 * release of the first read must get the mark that keeps it from a download on its own.
 */
async function readNyaaMovieReleases(
  services: Services,
  reads: MovieReads,
  item: MovieSearchItem,
  { anidbId, isFirstRead }: { anidbId: number; isFirstRead: boolean },
) {
  const rows = await reads.readNyaaList(anidbId)
  const provider = services.providers.providers.find((candidate) => candidate.name === 'nyaa')
  if (provider === undefined) return []
  const unbroken = buildReleases(item, rows).filter((release) => release.brokenRule === null)
  const trackLists = await readTrackListLevels(services, provider, unbroken)
  const readRows = isFirstRead
    ? rows
    : rows.filter((row) => row.downloadUrl === null || !trackLists.failedUrls.has(row.downloadUrl))
  return buildReleases(item, readRows, undefined, trackLists.levels)
}

/** Stores the nyaa releases of an anime movie as candidates. Gives false when the read of the nyaa list failed. */
async function saveNyaaMovieReleases(
  db: Db,
  services: Services,
  reads: MovieReads,
  read: { item: MovieSearchItem; movie: Movie; anidbId: number; isFirstRead: boolean },
  roundCandidates: RoundCandidates,
): Promise<boolean> {
  const { item, movie, isFirstRead } = read
  try {
    const releases = await readNyaaMovieReleases(services, reads, item, read)
    const found = getFoundReleases(releases.map((release) => ({ release, kept: release.kept })))
    const foundAt = toStoredTime(services.now())
    roundCandidates.add(saveFoundReleases(db, { itemKind: 'movie', itemId: movie.id }, found, { foundAt, isFromAddSearch: isFirstRead }))
    return true
  } catch (error) {
    services.log.warning(`The nyaa read of the movie ${movie.id} failed: ${getErrorText(error, services.secrets)}`)
    return false
  }
}

/**
 * Runs the daily read of a movie. The read has one title search on every provider that searches by title, while
 * Radarr gives the status 'inCinemas' or 'released'. For an anime movie it also reads the nyaa list by AniDB id, with
 * any status. Each release becomes a candidate. The releases of the first read get the mark that keeps them from a
 * download on its own. The first read is done when its title search stored its releases and its nyaa read did not
 * fail. A read without a title search is done when its nyaa read did not fail. Until then, each read is the first
 * read.
 */
async function runDailyRead(
  db: Db,
  services: Services,
  reads: MovieReads,
  following: FollowedMovie,
  movie: Movie,
  roundStartedAt: Date,
  roundCandidates: RoundCandidates,
): Promise<void> {
  const { movieId } = following
  const isFirstRead = !following.isFirstReadDone
  const isTitleSearched = SEARCHED_STATUSES.includes(movie.status)
  const animeLists = services.getAnimeLists()
  const anidbId = getNyaaMovieAnidbId(findAnimeMovie(animeLists, movie))
  if (!isTitleSearched && anidbId === null) return
  removeFailuresWithoutTorrent(db, { itemKind: 'movie', itemId: movieId })
  const ownerTitles = loadOwnerSearchTitles(db, 'movie', movieId)
  const item = await buildWithRussianTitle(
    (russianTitle) => buildMovieSearchItem(movie, ownerTitles, animeLists, russianTitle),
    services.getRussianTitle,
  )
  const isNyaaRead =
    anidbId === null || (await saveNyaaMovieReleases(db, services, reads, { item, movie, anidbId, isFirstRead }, roundCandidates))
  if (isTitleSearched) {
    // The nyaa read above stores the nyaa releases. It keeps out a release whose track list read failed.
    const searchNumber = reads.start({ ...item, anidbId: null }, true)
    const endSearch = roundCandidates.startSearch({ itemKind: 'movie', itemId: movieId })
    reads.addFinishedListener(
      searchNumber,
      (finished) => {
        try {
          roundCandidates.add(saveSearchCandidates(db, finished, { foundAt: toStoredTime(services.now()), isFromAddSearch: isFirstRead }))
          if (isFirstRead && isNyaaRead) saveMovieFirstReadDone(db, movieId)
        } finally {
          endSearch()
        }
      },
      endSearch,
    )
  } else if (isFirstRead && isNyaaRead) {
    saveMovieFirstReadDone(db, movieId)
  }
  saveMovieSearchTime(db, movieId, toStoredTime(roundStartedAt))
  services.log.info(`The daily search of the movie ${movieId} started.`)
}

/**
 * Downloads the release of the plan. The preview finds the one video file of the movie that is not an extra. A
 * torrent without exactly one such file, or with a failed job, starts no job, and the candidate keeps the reason with
 * the info hash. A torrent that the provider refuses also starts no job, so that the plan goes to the next release. If
 * the release has no info hash, the next daily read ends the failure, because a refusal such as a download limit can
 * be temporary.
 */
async function downloadPlannedRelease(db: Db, services: Services, radarr: RadarrClient, movie: Movie): Promise<void> {
  const movieId = movie.id
  // The end of following takes no lock, so following can end before the lock is free.
  const following = loadFollowedMovies(db).find((item) => item.movieId === movieId)
  if (following === undefined || (movie.file !== null && !areRecycleBinsSet(services))) return
  const jobsOfMovie = loadJobs(db).filter((job) => job.movieId === movieId)
  const hasFile = movie.file !== null
  const state = {
    file: movie.file,
    hasRunningJob: jobsOfMovie.some((job) => job.state === 'downloading'),
    needsAttention: doesMovieNeedAttention(getNewestMovieJobs(jobsOfMovie).get(movieId), hasFile),
    hasRussianImport: getRussianImportOfFollowing(jobsOfMovie, following) !== undefined,
  }
  const release = getMovieDownloadPlan(state, following, loadCandidates(db, { itemKind: 'movie', itemId: movieId }))
  if (release === null) return
  // A movie file that Jellyfin does not show as unwatched stays. The release gets no failed mark, so a later round tries again.
  if (hasFile && (await services.jellyfin.readMovieState(movie.tmdbId)) !== 'unwatched') return
  const keptPreviews: KeptPreviews = new Map()
  const request = { movieId, input: { kind: 'candidate', id: release.id } } as const
  const ownerTitles = loadOwnerSearchTitles(db, 'movie', movieId)
  let preview: MoviePreviewAnswer
  try {
    preview = await runMoviePreview(db, radarr, services, request, keptPreviews, NO_KEPT_RELEASES, ownerTitles)
  } catch (error) {
    // Any other error, such as a network failure, can pass in the next round.
    if (!(error instanceof OwnerError)) throw error
    const reason = getErrorText(error, services.secrets)
    saveFailedAttempt(db, release.id, release.infoHash, reason)
    services.log.info(`The candidate "${release.title}" of the movie ${movieId} did not download: ${reason}`)
    return
  }
  const paths = preview.files.filter((file) => file.isSelected).map((file) => file.name)
  const reason =
    paths.length !== 1
      ? 'The torrent does not have exactly one video file of the movie. Download the candidate on the page and pick the file.'
      : jobsOfMovie.some((job) => job.state === 'failed' && job.infoHash === preview.infoHash)
        ? 'An earlier job of this torrent failed. Download the candidate on the page to try it again.'
        : null
  if (reason !== null) {
    saveFailedAttempt(db, release.id, preview.infoHash, reason)
    services.log.info(`The candidate "${release.title}" of the movie ${movieId} did not download: ${reason}`)
    return
  }
  // A row of a search can come without an info hash. The job removes the candidate only by its info hash.
  saveCandidateInfoHash(db, release.id, preview.infoHash)
  const downloadRequest = { movieId, infoHash: preview.infoHash, paths }
  await startMovieJob(db, services, radarr, downloadRequest, keptPreviews, 'service')
}

/**
 * Gives the newest imported job of the movie when that job had known Russian subtitles and imported after the start
 * of following. An older import does not count, so that the owner can follow the movie again.
 */
function getRussianImportOfFollowing(jobs: readonly Job[], following: FollowedMovie): Job | undefined {
  const job = getNewestMovieJobs(jobs.filter((item) => item.state === 'imported')).get(following.movieId)
  // Stored times have one form, so two of them compare as texts.
  return job?.subtitleLevel === 'knownRussian' && job.updatedAt >= following.startedAt ? job : undefined
}

/**
 * Ends the following of the movie of an imported job that had known Russian subtitles. The Radarr monitored flag of a
 * movie always equals its following, so the flag changes first. If Radarr refuses the change, following continues.
 * Gives the job message with the text of the end, or null when following did not end.
 */
export async function endMovieFollowingAfterImport(
  db: Db,
  services: Services,
  job: Pick<Job, 'movieId' | 'subtitleLevel'>,
  message: string | null,
): Promise<string | null> {
  const { movieId } = job
  if (movieId === null || job.subtitleLevel !== 'knownRussian' || services.radarr === null) return null
  if (!loadFollowedMovieIds(db).includes(movieId)) return null
  try {
    await services.radarr.setMonitored(movieId, false)
  } catch (error) {
    services.log.warning(`Following of the movie ${movieId} did not end: ${getErrorText(error, services.secrets)}`)
    return null
  }
  saveMovieUnfollow(db, movieId)
  services.log.info(`The movie ${movieId}: ${FOLLOWING_ENDED_TEXT}`)
  return [message, FOLLOWING_ENDED_TEXT].filter(Boolean).join(' ')
}

/**
 * Ends the following that the import of a job with known Russian subtitles did not end, because Radarr refused the
 * change. Gives true when following ended.
 */
async function retryEndOfFollowing(db: Db, services: Services, movieId: number): Promise<boolean> {
  // The owner can end and start following again while the round works on the movies before this one.
  const following = loadFollowedMovies(db).find((item) => item.movieId === movieId)
  const job = following === undefined ? undefined : getRussianImportOfFollowing(loadJobs(db), following)
  if (job === undefined) return false
  const message = await endMovieFollowingAfterImport(db, services, job, job.message)
  if (message === null) return false
  saveJobResult(db, job.id, { state: job.state, message, failedStep: job.failedStep, updatedAt: job.updatedAt })
  return true
}

/**
 * Runs the automatic work of each followed movie after the checks of a round: the daily read, then the download of
 * the plan under the lock. The reads run without the lock. An error in the work of one movie never stops the work of
 * the other movies. A movie gets no forum feed read.
 */
export async function runMovieFollowing(
  db: Db,
  services: Services,
  reads: MovieReads,
  roundStartedAt: Date,
  roundCandidates: RoundCandidates = NO_ROUND_CANDIDATES,
): Promise<void> {
  const { radarr, log, secrets } = services
  const followedMovies = loadFollowedMovies(db)
  if (radarr === null || followedMovies.length === 0) return
  let movies: Movie[]
  try {
    movies = await radarr.getMovies()
  } catch (error) {
    log.warning(`Radarr could not be read for the followed movies: ${getErrorText(error, secrets)}`)
    return
  }
  for (const following of followedMovies) {
    const movie = movies.find((item) => item.id === following.movieId)
    if (movie === undefined) continue
    // A text that is no time never makes a search wait.
    const isSearchDue = !(roundStartedAt.getTime() - Date.parse(following.searchedAt ?? '') < DAILY_SEARCH_PAUSE_MILLISECONDS)
    try {
      if (await retryEndOfFollowing(db, services, following.movieId)) continue
      if (isSearchDue) await runDailyRead(db, services, reads, following, movie, roundStartedAt, roundCandidates)
      await services.runLocked(() => downloadPlannedRelease(db, services, radarr, movie))
    } catch (error) {
      log.warning(`The automatic work of the movie ${following.movieId} failed: ${getErrorText(error, secrets)}`)
    }
  }
}
