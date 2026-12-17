import { compareBySeasonAndNumber, compareEpisodeCodes, formatEpisodeCode } from '../shared/episodes'
import type { Episode, EpisodeStatus, SeasonAndEpisodeNumber } from '../shared/episodes'
import { getLabels } from '../shared/labels'
import type { MissingSetting } from '../shared/settings'
import type { SubtitleLevel } from '../shared/release-facts'
import { compareTitles } from '../shared/titles'
import { getShownCandidates, getShownMovieCandidates } from './candidates'
import type { CandidateAnswer } from './candidates'
import { getEpisodeStatus } from './episode-status'
import { doesMovieNeedAttention, getDownloadingEpisodeIds, getNewestJobs, getNewestMovieJobs, needsAttention } from './jobs'
import type { ParsedJob } from './jobs'
import type { ProviderName } from './providers/provider'
import type { MovieFile, Movie } from './radarr'
import { getLibraryLevel } from './release-rules'
import type { Candidate, Source, StoredCode } from './schema'
import type { EpisodeFile, SonarrSeries } from './sonarr'
import type { EpisodeWatchStates, JellyfinProblem } from './jellyfin'
import { getWatchedField } from './page-watch-states'
import type { LibraryName } from './recycle-bins'
import { compareSources, getLastChange, getSiteName } from './sources'
import { getFollowedSeriesStatistics } from './statistics'
import type { FollowedSeriesStatistics } from './statistics'

const NEWEST_JOB_LIMIT = 50

export type StripEpisodeAnswer = {
  number: number
  status: EpisodeStatus
  airTime: string | null
  winnerName: string | null
  leadHours: number | null
  runnerUpName: string | null
  sourcesWith: number
  sourcesTotal: number
  /** True only for a watched episode with a file. */
  isWatched?: boolean
}

/** The answer holds no download link, because that link can hold the API key of an indexer. */
export type SourceAnswer = {
  id: number
  siteName: string
  label: string
  /** The release name. */
  name: string | null
  topicUrl: string | null
  infoHash: string | null
  isPaused: boolean
  /** A whole number from 0 to 99. A higher priority replaces a file with a lower priority. */
  priority: number
  /** The error text of the last check. */
  error: string | null
  needsMappingCheck: boolean
  isStalled: boolean
  checkedAt: string | null
  /** The time of the last change. A source whose torrent never changed reports the time when it was added. */
  changedAt: string
  newestEpisode: SeasonAndEpisodeNumber | null
  winCount: number
  /** Why the service added the source. A source that the owner added has no reason. */
  addedReason: Source['addedReason']
}

/** The nyaa source of a followed anime. It has no topic, and the owner can disable it but not delete it. */
export type NyaaSourceAnswer = { priority: number; isEnabled: boolean }

export type FollowedSeriesAnswer = {
  seriesId: number
  /** A series that Sonarr no longer has carries no title. */
  title: string | null
  seasons: number[]
  strips: { seasonNumber: number; episodes: StripEpisodeAnswer[] }[]
  missingCodes: string[]
  isStalled: boolean
  stalledSince: string | null
  isAllPaused: boolean
  failingSourceCount: number
  /** The newest check time among the sources. */
  checkedAt: string | null
  /** The sources by priority, the highest first, and then by rank. */
  sources: SourceAnswer[]
  /** The nyaa source. It is empty for a series that is no anime, and while the nyaa provider is off. */
  nyaa: NyaaSourceAnswer | null
  /** The candidates that cover a missing episode or are better than an episode file, in the series sort. */
  candidates: CandidateAnswer[]
}

export type JobAnswer = {
  id: number
  /** A job has a series id or a movie id. */
  seriesId: number | null
  seriesTitle: string | null
  movieId: number | null
  movieTitle: string | null
  /** The release name. */
  name: string | null
  codes: string[]
  state: 'downloading' | 'imported' | 'failed'
  failedStep: 'download' | 'import' | null
  message: string | null
  /** The key is always present, also with an empty value. */
  progress: number | null
  createdAt: string
  updatedAt: string
  needsAttention: boolean
}

/** The facts of a movie file. The subtitle level comes from the library subtitle list. */
export type MovieFileAnswer = Pick<MovieFile, 'resolution' | 'releaseGroup' | 'edition' | 'sceneName'> & {
  subtitleLevel: SubtitleLevel
}

/**
 * The state of a followed movie. The first match wins: a failed newest job without a file, a downloading job, no
 * file, then the subtitle level of the file.
 */
export type MovieState =
  | 'attention'
  | 'downloading'
  | 'waiting'
  | 'waitingForRussian'
  | 'subtitlesUnknown'
  | 'hasRussian'

export type FollowedMovieAnswer = {
  movieId: number
  /** A movie that Radarr no longer has carries no title, no year and no status. */
  title: string | null
  year: number | null
  /** The Radarr status, for example 'announced', 'inCinemas' or 'released'. */
  status: string | null
  /** The digital release date that Radarr knows. */
  digitalRelease: string | null
  /** The time of the last daily search, or nothing before the first one. */
  searchedAt: string | null
  file: MovieFileAnswer | null
  state: MovieState
  /** The newest job of the movie failed, and the movie has no file. */
  needsAttention: boolean
  /** The jobs of the movie, the newest first. */
  jobs: JobAnswer[]
  /** The candidates that a file of the movie does not cover, in the movie sort. */
  candidates: CandidateAnswer[]
}

export type StateAnswer = {
  checkIntervalMinutes: number
  followedSeries: FollowedSeriesAnswer[]
  /** The answer has no movie part when movies are off. */
  followedMovies?: FollowedMovieAnswer[]
  jobs: JobAnswer[]
  /** Every Sonarr series, for the pickers. */
  series: Pick<SonarrSeries, 'id' | 'title'>[]
  /** The provider reads that failed last. Each provider decides when its failure stops showing. */
  failedReads: FailedReadAnswer[]
  /**
   * The service replaces no file without the owner while one of these libraries has no recycle bin path. It is null
   * until the service reads the paths, and the service replaces no file without the owner in that time too.
   */
  librariesWithoutRecycleBin: LibraryName[] | null
  /**
   * The service replaces no file without the owner while it cannot read the watch states: the Jellyfin key is empty,
   * or the last read failed. The error text never holds a secret.
   */
  jellyfinProblem: JellyfinProblem | null
  /**
   * The required settings that have no value. The service does no work while one is missing. The answer then holds only
   * what the database gives, and the facts of the libraries are not known, so the page shows no warning about them.
   */
  missingSettings: MissingSetting[]
}

/** The error text never holds a secret. */
export type FailedReadAnswer = { provider: ProviderName; readName: string; errorText: string }

export type StateInput = {
  checkIntervalMinutes: number
  followedSeriesIds: readonly number[]
  /** The nyaa source of each followed anime, by series id. It is empty while the nyaa provider is off. */
  nyaaBySeriesId: ReadonlyMap<number, NyaaSourceAnswer>
  sources: readonly Source[]
  /** The stored codes of every source. */
  storedCodes: readonly StoredCode[]
  /** Every stored job. */
  jobs: readonly ParsedJob[]
  series: readonly SonarrSeries[]
  /** Every Radarr movie, or nothing when movies are off. */
  movies: readonly Movie[] | null
  followedMovieIds: readonly number[]
  /** The time of the last daily search of each followed movie that had one. */
  movieSearchTimes: ReadonlyMap<number, string>
  /** The episode lists that getSeriesIdsToRead names. A series without an entry has no episodes. */
  episodesBySeriesId: ReadonlyMap<number, readonly Episode[]>
  /** The progress of each torrent that qBittorrent reports, from 0 to 1, by info hash. */
  progressByInfoHash: ReadonlyMap<string, number>
  /** The candidates of the followed series. */
  candidates: readonly Candidate[]
  /** The candidates of the followed movies. */
  movieCandidates: readonly Candidate[]
  /** The episode files of each followed series that has candidates. */
  episodeFilesBySeriesId: ReadonlyMap<number, readonly EpisodeFile[]>
  now: Date
  failedReads: readonly FailedReadAnswer[]
  librariesWithoutRecycleBin: readonly LibraryName[] | null
  jellyfinProblem: JellyfinProblem | null
  missingSettings?: MissingSetting[]
  /** The kept watch states of the series that have them. A series without an entry shows no checkmarks. */
  watchStatesBySeriesId?: ReadonlyMap<number, EpisodeWatchStates>
}

/**
 * The series whose episodes a state request reads from Sonarr: each followed series, and each other series
 * with a failed job that can need attention. A series that Sonarr no longer has is left out.
 */
export function getSeriesIdsToRead(
  followedSeriesIds: readonly number[],
  jobs: readonly ParsedJob[],
  series: readonly SonarrSeries[],
): number[] {
  const newestJobs = new Set(getNewestJobs(jobs).values())
  const failedJobs = jobs.filter((job) => job.state === 'failed' && newestJobs.has(job))
  const failedSeriesIds = failedJobs.flatMap((job) => (job.seriesId === null ? [] : [job.seriesId]))
  const wantedIds = new Set([...followedSeriesIds, ...failedSeriesIds])
  return series.map((item) => item.id).filter((id) => wantedIds.has(id)).sort((first, second) => first - second)
}

/**
 * A series with sources shows the seasons that its sources cover. A series with no sources shows its monitored
 * seasons.
 */
function getShownSeasons(sourcesOfSeries: readonly Source[], series: SonarrSeries | undefined): number[] {
  const seasons =
    sourcesOfSeries.length > 0
      ? sourcesOfSeries.flatMap((source) => source.seasons)
      : (series?.seasons ?? []).filter((season) => season.monitored).map((season) => season.seasonNumber)
  return [...new Set(seasons)].sort((first, second) => first - second)
}

/**
 * The episodes that the statistics of a followed series read. An unmonitored season has no missing episodes, so it
 * cannot make a series with no sources stalled.
 */
export function getStatisticsEpisodes(
  sourcesOfSeries: readonly Source[],
  series: SonarrSeries | undefined,
  episodes: readonly Episode[],
): readonly Episode[] {
  if (sourcesOfSeries.length > 0) return episodes
  const seasons = getShownSeasons(sourcesOfSeries, series)
  return episodes.filter((episode) => seasons.includes(episode.seasonNumber))
}

function buildFollowedSeries(
  seriesId: number,
  sourcesOfSeries: readonly Source[],
  series: SonarrSeries | undefined,
  seasons: number[],
  episodes: readonly Episode[],
  statuses: ReadonlyMap<number, EpisodeStatus>,
  statistics: FollowedSeriesStatistics,
  candidates: CandidateAnswer[],
  nyaa: NyaaSourceAnswer | null,
  getState: EpisodeWatchStates | undefined,
): FollowedSeriesAnswer {
  const sourcesByRank = sourcesOfSeries.toSorted(compareSources)
  // The page numbers the rows by their places, so a label carries the place and not the stored rank.
  const labels = getLabels(sourcesByRank.map((source, index) => ({ ...source, siteName: getSiteName(source), rank: index + 1 })))
  const episodesOfStrips = episodes
    .filter((episode) => seasons.includes(episode.seasonNumber))
    .sort(compareBySeasonAndNumber)
  const checkTimes = sourcesByRank.flatMap((source) => (source.checkedAt === null ? [] : [source.checkedAt]))
  return {
    seriesId,
    title: series?.title ?? null,
    seasons,
    strips: seasons.map((seasonNumber) => ({
      seasonNumber,
      episodes: episodesOfStrips
        .filter((episode) => episode.seasonNumber === seasonNumber)
        .map((episode) => ({
          number: episode.episodeNumber,
          status: statuses.get(episode.id)!,
          airTime: episode.airDateUtc ?? null,
          ...statistics.episodes.get(episode.id)!,
          ...getWatchedField(episode, getState),
        })),
    })),
    missingCodes: episodesOfStrips
      .filter((episode) => statuses.get(episode.id) === 'missing')
      .map((episode) => formatEpisodeCode([episode], episodes)),
    isStalled: statistics.isStalled,
    stalledSince: statistics.stalledSince,
    isAllPaused: sourcesByRank.length > 0 && sourcesByRank.every((source) => source.isPaused),
    failingSourceCount: sourcesByRank.filter((source) => !source.isPaused && source.error !== null).length,
    // Stored times have one form, so the last one in text order is the newest.
    checkedAt: checkTimes.sort().at(-1) ?? null,
    sources: sourcesByRank.map((source) => ({
      id: source.id,
      siteName: getSiteName(source),
      label: labels.get(source.id)!,
      name: source.name,
      topicUrl: source.topicUrl,
      infoHash: source.infoHash,
      isPaused: source.isPaused,
      priority: source.priority,
      error: source.error,
      needsMappingCheck: source.needsMappingCheck,
      checkedAt: source.checkedAt,
      changedAt: getLastChange(source),
      addedReason: source.addedReason,
      ...statistics.sources.get(source.id)!,
    })),
    candidates,
    nyaa,
  }
}

export function toMovieFileAnswer(file: MovieFile): MovieFileAnswer {
  return {
    resolution: file.resolution,
    subtitleLevel: getLibraryLevel(file.subtitleLanguages),
    releaseGroup: file.releaseGroup,
    edition: file.edition,
    sceneName: file.sceneName,
  }
}

function getMovieState(file: MovieFileAnswer | null, jobs: readonly JobAnswer[], needsAttention: boolean): MovieState {
  if (needsAttention) return 'attention'
  if (jobs.some((job) => job.state === 'downloading')) return 'downloading'
  if (file === null) return 'waiting'
  if (file.subtitleLevel === 'knownRussian') return 'hasRussian'
  return file.subtitleLevel === 'englishOnly' ? 'waitingForRussian' : 'subtitlesUnknown'
}

function buildFollowedMovies(
  input: Pick<StateInput, 'followedMovieIds' | 'movieSearchTimes' | 'movieCandidates'>,
  moviesById: ReadonlyMap<number, Movie>,
  jobAnswers: readonly JobAnswer[],
): FollowedMovieAnswer[] {
  const { followedMovieIds: movieIds, movieSearchTimes } = input
  return movieIds.toSorted((first, second) => first - second).map((movieId) => {
    const movie = moviesById.get(movieId)
    const file = movie?.file ? toMovieFileAnswer(movie.file) : null
    const jobs = jobAnswers.filter((job) => job.movieId === movieId)
    // Only the newest job of a movie can need attention.
    const needsAttention = jobs.some((job) => job.needsAttention)
    return {
      movieId,
      title: movie?.title ?? null,
      year: movie?.year ?? null,
      status: movie?.status ?? null,
      digitalRelease: movie?.digitalRelease ?? null,
      searchedAt: movieSearchTimes.get(movieId) ?? null,
      file,
      state: getMovieState(file, jobs, needsAttention),
      needsAttention,
      jobs,
      candidates: getShownMovieCandidates(
        input.movieCandidates.filter((candidate) => candidate.itemId === movieId),
        movie?.file ?? null,
      ),
    }
  })
}

export function buildStateAnswer(input: StateInput): StateAnswer {
  const { sources, series, episodesBySeriesId, now } = input
  const seriesById = new Map(series.map((item) => [item.id, item]))
  const jobs = input.jobs.toSorted((first, second) => second.id - first.id)
  const newestJobs = getNewestJobs(jobs)
  const downloadingIds = getDownloadingEpisodeIds(jobs)
  const allEpisodes = [...episodesBySeriesId.values()].flat()
  const statuses = new Map(
    allEpisodes.map((episode) => [episode.id, getEpisodeStatus(episode, now, downloadingIds)]),
  )
  const missingIds = new Set([...statuses].filter(([, status]) => status === 'missing').map(([id]) => id))
  const moviesById = new Map((input.movies ?? []).map((movie) => [movie.id, movie]))
  const newestMovieJobs = getNewestMovieJobs(jobs)
  const doesJobNeedAttention = (job: ParsedJob) => {
    if (job.movieId === null) return needsAttention(job, newestJobs, missingIds)
    const hasFile = Boolean(moviesById.get(job.movieId)?.file)
    return newestMovieJobs.get(job.movieId) === job && doesMovieNeedAttention(job, hasFile)
  }

  const jobAnswers: JobAnswer[] = jobs.map((job) => ({
    id: job.id,
    seriesId: job.seriesId,
    seriesTitle: job.seriesId === null ? null : (seriesById.get(job.seriesId)?.title ?? null),
    movieId: job.movieId,
    movieTitle: job.movieId === null ? null : (moviesById.get(job.movieId)?.title ?? null),
    name: job.name,
    codes: job.codes.toSorted(compareEpisodeCodes),
    state: job.state,
    failedStep: job.failedStep,
    message: job.message,
    progress: job.state === 'downloading' ? (input.progressByInfoHash.get(job.infoHash) ?? null) : null,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    needsAttention: doesJobNeedAttention(job),
  }))
  const seriesIds = input.followedSeriesIds.toSorted((first, second) => first - second)

  return {
    checkIntervalMinutes: input.checkIntervalMinutes,
    followedSeries: seriesIds.map((seriesId) => {
      const sourcesOfSeries = sources.filter((source) => source.seriesId === seriesId)
      const sourceIds = new Set(sourcesOfSeries.map((source) => source.id))
      const episodes = episodesBySeriesId.get(seriesId) ?? []
      const seriesOfId = seriesById.get(seriesId)
      const seasons = getShownSeasons(sourcesOfSeries, seriesOfId)
      const statistics = getFollowedSeriesStatistics({
        sources: sourcesOfSeries,
        storedCodes: input.storedCodes.filter((code) => sourceIds.has(code.sourceId)),
        jobs: jobs.filter((job) => job.seriesId === seriesId),
        episodes: getStatisticsEpisodes(sourcesOfSeries, seriesOfId, episodes),
        statuses,
        now,
      })
      const candidates = getShownCandidates(
        input.candidates.filter((candidate) => candidate.itemId === seriesId),
        {
          episodes,
          missingEpisodes: episodes.filter((episode) => statuses.get(episode.id) === 'missing'),
          files: input.episodeFilesBySeriesId.get(seriesId) ?? [],
        },
      )
      return buildFollowedSeries(
        seriesId,
        sourcesOfSeries,
        seriesOfId,
        seasons,
        episodes,
        statuses,
        statistics,
        candidates,
        input.nyaaBySeriesId.get(seriesId) ?? null,
        input.watchStatesBySeriesId?.get(seriesId),
      )
    }),
    ...(input.movies === null
      ? {}
      : { followedMovies: buildFollowedMovies(input, moviesById, jobAnswers) }),
    // The badge and the banners of the page must never lose a job that downloads or needs attention.
    jobs: jobAnswers.filter(
      (job, index) => index < NEWEST_JOB_LIMIT || job.state === 'downloading' || job.needsAttention,
    ),
    series: series
      .map(({ id, title }) => ({ id, title }))
      .sort((first, second) => compareTitles(first.title, second.title)),
    failedReads: [...input.failedReads],
    librariesWithoutRecycleBin:
      input.librariesWithoutRecycleBin === null ? null : [...input.librariesWithoutRecycleBin],
    jellyfinProblem: input.jellyfinProblem,
    missingSettings: input.missingSettings ?? [],
  }
}
