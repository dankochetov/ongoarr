import { serveStatic } from '@hono/bun'
import { zValidator } from '@hono/zod-validator'
import { sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { compress } from 'hono/compress'
import { z } from 'zod'
import type { Episode } from '../shared/episodes'
import { isAnimeSeries } from './anime-lists'
import {
  loadFollowedMovieIds,
  loadFollowedSeries,
  loadFollowedSeriesIds,
  loadJobs,
  loadMovieSearchTimes,
  loadOwnerSearchTitles,
  loadSources,
  loadStoredCodes,
  saveEmptySubtitleLevels,
  saveFollowing,
  saveMove,
  saveMovieFollowing,
  saveMovieUnfollow,
  saveOwnerSearchTitles,
  saveNyaaSettings,
  savePausedFlag,
  savePriority,
  saveRemoval,
  saveUnfollow,
} from './db'
import {
  dismissCandidate,
  dismissRequestSchema,
  getKnownSubtitleLevels,
  loadMovieCandidates,
  loadSeriesCandidates,
  saveSearchCandidates,
  searchCandidatesRequestSchema,
} from './candidates'
import type { Db } from './db'
import { downloadRequestSchema, movieDownloadRequestSchema, startMovieJob, startRequestedJob } from './download'
import type { DownloadAnswer } from './download'
import { OwnerError, getErrorText, hideSecrets, toErrorAnswer } from './errors'
import { getDownloadingEpisodeIds, loadProgress, parseJob } from './jobs'
import type { Services } from './jobs'
import {
  buildLibraryAnswer,
  buildMovieDetail,
  buildMovieTiles,
  buildSeriesDetail,
  getSeasonsToMonitorOnFollow,
} from './library'
import type { LibraryAnswer, LibraryMoviesPart, MovieDetailAnswer, SeriesDetailAnswer } from './library'
import { retryJob, retryRequestSchema } from './loop'
import { moviePreviewRequestSchema, previewRequestSchema, runMoviePreview, runPreview } from './preview'
import type { KeptPreviews, MoviePreviewAnswer, PreviewAnswer } from './preview'
import type { ListedTorrent } from './qbittorrent'
import type { FoundMovie, Movie, RadarrClient } from './radarr'
import {
  buildMovieSearchItem,
  buildSeriesSearchItem,
  buildWithRussianTitle,
  createReleaseSearches,
  releaseSearchRequestSchema,
  searchTitlesRequestSchema,
} from './release-search'
import type { ReleaseSearches, SearchProgressAnswer } from './release-search'
import type { EpisodeWatchStates } from './jellyfin'
import { createPageWatchStates } from './page-watch-states'
import { checkRecycleBinsForState } from './recycle-bins'
import { createReuseStore } from './reuse-store'
import { runCheckNow, runSourceCheckByHand } from './rounds'
import type { CheckResult } from './rounds'
import type { EpisodeFile, FoundSeries, LookedUpSeries, SeriesChange, SonarrSeries } from './sonarr'
import {
  checkNowRequestSchema,
  followRequestSchema,
  moveRequestSchema,
  nyaaRequestSchema,
  pauseRequestSchema,
  priorityRequestSchema,
  prioritySchema,
  removeRequestSchema,
  sourceCheckRequestSchema,
} from './sources'
import { TESTED_SERVICES } from '../shared/settings'
import type { MissingSetting } from '../shared/settings'
import { getMissingSettingError } from './config'
import { getRequestAddress, savePageAddress } from './notifications'
import type { NewerRelease } from './release-check'
import { buildSettingsAnswer, buildTestConfig, saveSettings } from './settings'
import { version } from '../../package.json'
import type { SettingsRuntime } from './settings'
import { buildStateAnswer, getSeriesIdsToRead } from './state'
import type { NyaaSourceAnswer, StateAnswer } from './state'
import { now, toStoredTime } from './time'

/** The name in a Host header without its port. IPv6 addresses keep their square brackets. */
function getHostName(header: string): string {
  return /^(\[[^\]]*\]|[^:[\]]*)(?::\d*)?$/.exec(header.trim().toLowerCase())?.[1] ?? ''
}

/** Shows a Host header in a message and in the log. The header comes from the client, so it is cut and has no space or control character. */
function describeRefusedHost(header: string | undefined): string {
  if (header === undefined) return 'The request has no Host header, so it is not allowed. Send a Host header, or remove ALLOWED_HOSTS.'
  const shown = header.replace(/[^\x21-\x7e]/g, '?')
  return `The host "${shown.length > 100 ? `${shown.slice(0, 100)}...` : shown}" is not allowed. Add it to the environment variable ALLOWED_HOSTS, then restart the service.`
}

const WORK_ROUTES: ReadonlySet<string> = new Set(['/api/check', '/api/sources/check', '/api/jobs/retry', '/api/download', '/api/download/movie'])

const LIBRARY_REUSE_MILLISECONDS = 15000
const LOOKUP_REUSE_MILLISECONDS = 60 * 60 * 1000

type AppParts = {
  db: Db
  services: Services
  checkIntervalMinutes: number
  /** The loop uses the same release searches, so a daily search replaces the provider reads that the page kept. */
  releaseSearches: ReleaseSearches
  /** Lives as long as the process, because a kept preview holds a torrent by info hash and no address. */
  keptPreviews?: KeptPreviews
  /** A request that starts a job or a check is refused while any is missing. */
  missingSettings?: MissingSetting[]
  settings?: SettingsRuntime
  /** Normalized by readConfig. A request whose Host header names no entry is refused. An empty list accepts every host. */
  allowedHosts?: string[]
  /** Names the built page. The state answer carries it, so that an open page can tell that the server has a newer page. */
  buildId?: string
  /** The newest release that is newer than the running version, or null. */
  getNewerRelease?: () => NewerRelease | null
}

/**
 * The release searches of the service. A search gives the subtitle level of each topic to the sources of that topic
 * that have no stored level.
 */
export function createServiceReleaseSearches(db: Db, services: Services): ReleaseSearches {
  // The ids of the releases continue from the start time of the process.
  // An id from before a restart then names no later release.
  return createReleaseSearches({
    providers: services.providers.providers,
    now: services.now,
    secrets: services.secrets,
    firstId: now().getTime(),
    wait: services.wait,
    writeWarning: services.log.warning,
    onFinished: (releases) => saveEmptySubtitleLevels(db, getKnownSubtitleLevels(releases)),
  })
}

const seriesIdParameters = z.object({ seriesId: z.string().regex(/^\d+$/) })
const movieIdParameters = z.object({ movieId: z.string().regex(/^\d+$/) })
const imageParameters = z.object({ id: z.string().regex(/^\d+$/), kind: z.enum(['poster', 'backdrop']) })
const searchParameters = z.object({ searchNumber: z.string().regex(/^\d+$/) })

const lookupParameters = z.object({
  term: z.string().trim().min(1),
  series: z.enum(['true', 'false']).optional(),
  movies: z.enum(['true', 'false']).optional(),
})
const addSeriesRequestSchema = z.object({
  tvdbId: z.int(),
  monitoredSeasons: z.array(z.int()),
  isFollowed: z.boolean(),
  /** The nyaa source of the new series. The defaults are 0 and on. */
  nyaaPriority: prioritySchema.optional(),
  isNyaaEnabled: z.boolean().optional(),
})
const addMovieRequestSchema = z.object({ tmdbId: z.int(), isFollowed: z.boolean() })
const settingsRequestSchema = z.object({
  values: z.record(z.string(), z.string()),
  secrets: z.record(z.string(), z.string()).default({}),
  removedSecrets: z.array(z.string()).default([]),
})
const testSettingsRequestSchema = settingsRequestSchema.extend({ service: z.enum(TESTED_SERVICES) })
const monitorSeasonsRequestSchema = z.object({ seriesId: z.int(), monitoredSeasons: z.array(z.int()) })

/** The lookup of one library: its results, or the error text of its failure. */
type LookupPart<Result> = { results: Result[] } | { errorText: string }

/** One part for each library that the request asked for. */
type LookupAnswer = { series?: LookupPart<FoundSeries>; movies?: LookupPart<FoundMovie> }

/** A lookup is kept under its search text in lower case with single spaces. */
function normalizeTerm(term: string): string {
  return term.trim().toLowerCase().replace(/\s+/g, ' ')
}

function describeRequestIssue(issue: z.core.$ZodIssue, part: 'body' | 'address'): string {
  const place = issue.path.length > 0 ? `The field "${issue.path.join('.')}" of the request ${part}` : `The request ${part}`
  return `${place} is wrong. ${issue.message}.`
}

function validateJson<Schema extends z.ZodType>(schema: Schema, getHiddenTexts: (body: unknown) => string[] = () => []) {
  return zValidator('json', schema, (result) => {
    if (!result.success) {
      throw hideSecrets(new OwnerError(describeRequestIssue(result.error.issues[0]!, 'body')), getHiddenTexts(result.data))
    }
  })
}

/** Reads the raw body, so that the error of a wrong body still hides the secrets. */
function getTypedSecrets(body: unknown): string[] {
  const secrets = (body as { secrets?: unknown } | null)?.secrets
  if (typeof secrets !== 'object' || secrets === null) return []
  return Object.values(secrets).filter((text): text is string => typeof text === 'string')
}

export function createApp(parts: AppParts) {
  const { db, services, checkIntervalMinutes, missingSettings = [], allowedHosts = [], buildId = '', getNewerRelease = () => null } = parts
  const isMissing = (name: MissingSetting['name']) => missingSettings.some((setting) => setting.name === name)
  const { log, secrets, sonarr, radarr, qbittorrent, runLocked } = services
  // Only the state route, the library routes and the lookup reuse the answers of Sonarr and Radarr.
  const reuseSeries = createReuseStore<SonarrSeries[]>(LIBRARY_REUSE_MILLISECONDS)
  const reuseEpisodes = createReuseStore<Episode[]>(LIBRARY_REUSE_MILLISECONDS)
  const reuseEpisodeFiles = createReuseStore<EpisodeFile[]>(LIBRARY_REUSE_MILLISECONDS)
  const reuseMovies = createReuseStore<Movie[]>(LIBRARY_REUSE_MILLISECONDS)
  const reuseLookup = createReuseStore<LookedUpSeries[]>(LOOKUP_REUSE_MILLISECONDS)
  const reuseMovieLookup = createReuseStore<FoundMovie[]>(LOOKUP_REUSE_MILLISECONDS)
  // An image is asked from Sonarr or Radarr one time and kept until the restart. A failed request is not kept.
  // Each backdrop that the owner opens stays in memory. A full-size backdrop can be several megabytes.
  const images = new Map<string, Promise<Uint8Array<ArrayBuffer> | null>>()
  // Each previewed torrent stays in memory under its info hash until a download of it succeeded or until the restart.
  const keptPreviews: KeptPreviews = parts.keptPreviews ?? new Map()
  const { releaseSearches } = parts
  // The kept watch states are only for the answers of the page. The decisions about files never reach this store.
  const pageWatchStates = createPageWatchStates(services)

  /**
   * The kept watch states of a series for the page. The builder of the answer asks it only for an episode with a file
   * that the answer shows, so the store gets its first request, and a read can start, only for such a series.
   */
  function getPageStates(series: SonarrSeries): EpisodeWatchStates {
    let kept: EpisodeWatchStates | undefined | null = null
    return (episode) => {
      if (kept === null) kept = pageWatchStates.get(series.id, series.tvdbId || null)
      return kept?.(episode) ?? 'unknown'
    }
  }

  /** A failed lookup of one library is a part of the answer, so that the page still shows the other library. */
  async function toLookupPart<Result>(kind: string, term: string, lookUp: () => Promise<Result[]>): Promise<LookupPart<Result>> {
    try {
      return { results: await lookUp() }
    } catch (error) {
      const errorText = getErrorText(error, secrets)
      log.warning(`The ${kind} lookup for "${term}" failed: ${errorText}`)
      return { errorText }
    }
  }

  /**
   * The kept lookup can be older than an add, so the library series of the state route decide which results the
   * library has.
   */
  function lookUpSeries(term: string): Promise<LookupPart<FoundSeries>> {
    return toLookupPart('series', term, async () => {
      const time = services.now()
      const [found, library] = await Promise.all([
        reuseLookup(normalizeTerm(term), time.getTime(), () => sonarr.lookupSeries(term)),
        reuseSeries('series', time.getTime(), () => sonarr.getSeries()),
      ])
      const idsByTvdbId = new Map(library.map((series) => [series.tvdbId, series.id]))
      const animeLists = services.getAnimeLists()
      return found.map(({ genres, ...series }) => ({
        ...series,
        seriesId: idsByTvdbId.get(series.tvdbId) ?? null,
        isAnime: isAnimeSeries(animeLists, { tvdbId: series.tvdbId, genres }),
      }))
    })
  }

  /** The library movies of Radarr decide which results the library has, as for the series lookup. */
  function lookUpMovies(term: string): Promise<LookupPart<FoundMovie>> {
    return toLookupPart('movie', term, async () => {
      const radarrClient = getRadarr()
      const time = services.now()
      const [found, library] = await Promise.all([
        reuseMovieLookup(normalizeTerm(term), time.getTime(), () => radarrClient.lookupMovies(term)),
        reuseMovies('movies', time.getTime(), () => radarrClient.getMovies()),
      ])
      const idsByTmdbId = new Map(library.map((movie) => [movie.tmdbId, movie.id]))
      return found.map((movie) => ({ ...movie, movieId: idsByTmdbId.get(movie.tmdbId) ?? null }))
    })
  }

  /** A library that cannot be reached gives an error text, so that the other library still gives its lists. */
  async function readLibraryOptions(library: Pick<RadarrClient, 'getRootFolders' | 'getQualityProfiles'>) {
    try {
      const [rootFolders, qualityProfiles] = await Promise.all([library.getRootFolders(), library.getQualityProfiles()])
      return { rootFolders, qualityProfiles }
    } catch (error) {
      return { errorText: getErrorText(error, secrets) }
    }
  }

  /** The page loads an image with an image element, so the answer has no JSON, also for an error. */
  async function serveImage(key: string, load: () => Promise<Uint8Array<ArrayBuffer> | null>): Promise<Response> {
    const kept = images.get(key) ?? load()
    images.set(key, kept)
    const image = await kept
    if (image === null) {
      if (images.get(key) === kept) images.delete(key)
      return new Response('No image', { status: 404 })
    }
    return new Response(image, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=86400' } })
  }

  const validateImageParameters = zValidator('param', imageParameters, (result, c) => {
    if (!result.success) return c.text('No image', 404)
  })

  function getSettingsRuntime(action: string): SettingsRuntime {
    if (parts.settings === undefined) throw new OwnerError(`The service has no settings to ${action}.`, 404)
    return parts.settings
  }

  /** An error of a settings route must not quote a secret that the request carried. */
  async function hidingSecrets<Result>(request: { secrets: Record<string, string> }, run: () => Result | Promise<Result>): Promise<Result> {
    try {
      return await run()
    } catch (error) {
      throw hideSecrets(error, Object.values(request.secrets))
    }
  }

  function getRadarr(): RadarrClient {
    if (radarr === null) throw new OwnerError("Movies are off, because the API key of Radarr is not set. Enter it in 'Settings'.")
    return radarr
  }

  /** A failed read of Radarr is a part of the answer, so that the Library page still shows the series. */
  async function getLibraryMovies(time: Date): Promise<LibraryMoviesPart> {
    const radarrClient = getRadarr()
    try {
      const movies = await reuseMovies('movies', time.getTime(), () => radarrClient.getMovies())
      return { tiles: buildMovieTiles(movies, loadFollowedMovieIds(db)) }
    } catch (error) {
      const errorText = getErrorText(error, secrets)
      log.warning(`Radarr could not be read for the library: ${errorText}`)
      return { errorText }
    }
  }

  /**
   * Starts new reads of the series list and of the episodes of the series. The next state answer and the next lookup
   * share these reads, so they show the change.
   */
  function renewSeries(seriesId: number) {
    const time = now().getTime()
    void reuseSeries('series', time, () => sonarr.getSeries(), { isFresh: true })
    void reuseEpisodes(String(seriesId), time, () => sonarr.getEpisodes(seriesId), { isFresh: true })
  }

  /**
   * The nyaa source of each followed anime. The series list of Sonarr holds the genres and the TVDB id, so the anime
   * check needs no further call. There is no nyaa source while the nyaa provider is off.
   */
  function getNyaaSources(series: readonly SonarrSeries[]): Map<number, NyaaSourceAnswer> {
    const result = new Map<number, NyaaSourceAnswer>()
    if (!services.providers.providers.some((provider) => provider.name === 'nyaa')) return result
    const animeLists = services.getAnimeLists()
    for (const { seriesId, nyaaPriority, isNyaaEnabled } of loadFollowedSeries(db)) {
      const found = series.find((item) => item.id === seriesId)
      if (found === undefined) continue
      if (!isAnimeSeries(animeLists, { tvdbId: found.tvdbId || null, genres: found.genres ?? [] })) continue
      result.set(seriesId, { priority: nyaaPriority, isEnabled: isNyaaEnabled })
    }
    return result
  }

  // The typed client of the page sees only the routes of this one chain.
  const app = new Hono()
    .use(compress())
    .use(async (c, next) => {
      // The health check of the container calls the address inside, so it has any Host header.
      if (allowedHosts.length === 0 || c.req.path === '/health') return next()
      const header = c.req.header('Host')
      if (header !== undefined && allowedHosts.includes(getHostName(header))) return next()
      const message = describeRefusedHost(header)
      log.warning(`A request is refused. ${message}`)
      return c.text(message, 403)
    })
    .get('/health', (c) => {
      try {
        db.all(sql`select 1 from sources limit 1`)
        return c.json({ status: 'ok' }, 200)
      } catch (error) {
        log.error('The health check could not read the database.', error)
        return c.json({ status: 'unhealthy' }, 503)
      }
    })
    .use('/api/*', async (c, next) => {
      if (missingSettings.length > 0 && c.req.method === 'POST' && WORK_ROUTES.has(c.req.path)) {
        throw getMissingSettingError(missingSettings[0]!.name)
      }
      await next()
    })
    .get('/api/state', async (c) => {
      if (missingSettings.length === 0) await checkRecycleBinsForState(services)
      const time = now()
      const [series, movies] = await Promise.all([
        isMissing('SONARR_API_KEY')
          ? []
          : reuseSeries('series', time.getTime(), () => sonarr.getSeries()).catch((error: unknown) => {
              // Without this answer the page would not learn which settings are still missing.
              if (missingSettings.length > 0) return []
              throw error
            }),
        // A Radarr failure must not hide the series. The followed movies then show without their Radarr facts.
        radarr === null
          ? null
          : reuseMovies('movies', time.getTime(), () => radarr.getMovies()).catch((error: unknown) => {
              log.warning(`Radarr could not be read for the state answer: ${getErrorText(error, secrets)}`)
              return []
            }),
      ])
      // The followed items, the search times, the sources, the stored codes and the jobs are read without a wait, so
      // one answer holds one database state.
      const followedSeriesIds = loadFollowedSeriesIds(db)
      const followedMovieIds = loadFollowedMovieIds(db)
      const movieSearchTimes = loadMovieSearchTimes(db)
      const sources = loadSources(db)
      const nyaaBySeriesId = getNyaaSources(series)
      const storedCodes = sources.flatMap((source) => loadStoredCodes(db, source.id))
      const jobs = loadJobs(db).map(parseJob)
      const candidates = loadSeriesCandidates(db).filter((candidate) => followedSeriesIds.includes(candidate.itemId))
      const movieCandidates = loadMovieCandidates(db).filter((candidate) => followedMovieIds.includes(candidate.itemId))
      const seriesIds = getSeriesIdsToRead(followedSeriesIds, jobs, series)
      // Only a series with candidates needs its episode files, to tell which candidates are better than a file.
      const seriesIdsWithCandidates = [...new Set(candidates.map((candidate) => candidate.itemId))]
      const [episodeLists, episodeFileLists] = await Promise.all([
        Promise.all(seriesIds.map((id) => reuseEpisodes(String(id), time.getTime(), () => sonarr.getEpisodes(id)))),
        Promise.all(
          seriesIdsWithCandidates.map((id) =>
            reuseEpisodeFiles(String(id), time.getTime(), () => sonarr.getEpisodeFiles(id)),
          ),
        ),
      ])
      const answer: StateAnswer = buildStateAnswer({
        checkIntervalMinutes,
        followedSeriesIds,
        nyaaBySeriesId,
        sources,
        storedCodes,
        jobs,
        series,
        movies,
        followedMovieIds,
        movieSearchTimes,
        episodesBySeriesId: new Map(seriesIds.map((id, index) => [id, episodeLists[index]!])),
        candidates,
        movieCandidates,
        episodeFilesBySeriesId: new Map(seriesIdsWithCandidates.map((id, index) => [id, episodeFileLists[index]!])),
        watchStatesBySeriesId: new Map(
          followedSeriesIds.flatMap((id) => {
            const found = series.find((item) => item.id === id)
            return found === undefined ? [] : [[id, getPageStates(found)] as const]
          }),
        ),
        progressByInfoHash: isMissing('QBIT_PASSWORD')
          ? new Map()
          : await loadProgress(jobs, (infoHashes) => qbittorrent.getProgress(infoHashes), log.warning),
        now: time,
        failedReads: services.providers.getFailedReads().map(({ provider, readName, error }) => ({
          provider,
          readName,
          errorText: getErrorText(error, secrets),
        })),
        librariesWithoutRecycleBin: services.recycleBins.librariesWithoutPath,
        jellyfinProblem: services.jellyfin.getProblem(),
        missingSettings,
      })
      return c.json({ ...answer, buildId, version, newerRelease: getNewerRelease() }, 200)
    })
    .get('/api/image/series/:id/:kind', validateImageParameters, (c) => {
      const { id, kind } = c.req.valid('param')
      return serveImage(`series/${id}/${kind}`, () => sonarr.getImage(Number(id), kind))
    })
    // Without a Radarr key every movie has no image.
    .get('/api/image/movie/:id/:kind', validateImageParameters, (c) => {
      const { id, kind } = c.req.valid('param')
      if (radarr === null) return new Response('No image', { status: 404 })
      return serveImage(`movie/${id}/${kind}`, () => radarr.getImage(Number(id), kind))
    })
    .get('/api/settings', (c) => {
      const runtime = getSettingsRuntime('show')
      const address = getRequestAddress(c.req.raw.headers, c.req.url)
      if (address !== null) savePageAddress(db, address)
      return c.json(buildSettingsAnswer(db, runtime), 200)
    })
    .get('/api/settings/options', async (c) => {
      const [sonarrPart, radarrPart] = await Promise.all([readLibraryOptions(sonarr), radarr === null ? null : readLibraryOptions(radarr)])
      return c.json({ sonarr: sonarrPart, radarr: radarrPart }, 200)
    })
    .post('/api/settings', validateJson(settingsRequestSchema, getTypedSecrets), async (c) => {
      const runtime = getSettingsRuntime('save')
      const request = c.req.valid('json')
      const outcome = await hidingSecrets(request, () => saveSettings(db, runtime, request))
      // The save is stored and live now, so a failed test is a result and never an error.
      const tests = await Promise.all(outcome.changedServices.map((service) => runtime.testService(service, outcome.config)))
      return c.json({ ...outcome.answer, tests }, 200)
    })
    .post('/api/settings/test', validateJson(testSettingsRequestSchema, getTypedSecrets), async (c) => {
      const runtime = getSettingsRuntime('test')
      const { service, ...request } = c.req.valid('json')
      const result = await hidingSecrets(request, () => runtime.testService(service, buildTestConfig(db, runtime, service, request)))
      return c.json(result, 200)
    })
    .post('/api/settings/test-notifications', validateJson(settingsRequestSchema, getTypedSecrets), async (c) => {
      const runtime = getSettingsRuntime('test')
      const request = c.req.valid('json')
      const result = await hidingSecrets(request, () => runtime.testNotifications(buildTestConfig(db, runtime, 'notifications', request)))
      return c.json(result, 200)
    })
    .get('/api/library', async (c) => {
      const time = services.now()
      const series = await reuseSeries('series', time.getTime(), () => sonarr.getSeries())
      const jobs = loadJobs(db).map(parseJob)
      // Only a series with a downloading job needs its episodes. Each other series has its count from Sonarr.
      const downloadingSeriesIds = new Set(jobs.filter((job) => job.state === 'downloading').map((job) => job.seriesId))
      const seriesIds = series.map((item) => item.id).filter((id) => downloadingSeriesIds.has(id))
      // A failed read of the episodes gives that series its count from Sonarr.
      const episodeLists = await Promise.all(
        seriesIds.map((id) =>
          reuseEpisodes(String(id), time.getTime(), () => sonarr.getEpisodes(id)).catch(() => undefined),
        ),
      )
      const episodesBySeriesId = new Map<number, Episode[]>()
      seriesIds.forEach((id, index) => {
        const episodes = episodeLists[index]
        if (episodes !== undefined) episodesBySeriesId.set(id, episodes)
      })
      const answer: LibraryAnswer = buildLibraryAnswer({
        series,
        followedSeriesIds: loadFollowedSeriesIds(db),
        episodesBySeriesId,
        downloadingEpisodeIds: getDownloadingEpisodeIds(jobs),
        now: time,
      })
      if (radarr !== null) answer.movies = await getLibraryMovies(time)
      return c.json(answer, 200)
    })
    .get(
      '/api/library/series/:seriesId',
      zValidator('param', seriesIdParameters, (result) => {
        if (!result.success) throw new OwnerError('The series id must be a whole number.', 404)
      }),
      async (c) => {
        const seriesId = Number(c.req.valid('param').seriesId)
        const time = services.now()
        const series = await reuseSeries('series', time.getTime(), () => sonarr.getSeries())
        const found = series.find((item) => item.id === seriesId)
        if (found === undefined) {
          throw new OwnerError(`Sonarr has no series with the id ${seriesId}. Open the library and choose a series.`, 404)
        }
        const episodes = await reuseEpisodes(String(seriesId), time.getTime(), () => sonarr.getEpisodes(seriesId))
        const downloadingEpisodeIds = getDownloadingEpisodeIds(loadJobs(db).map(parseJob))
        const answer: SeriesDetailAnswer = buildSeriesDetail(found, episodes, downloadingEpisodeIds, time, getPageStates(found))
        return c.json(answer, 200)
      },
    )
    .get(
      '/api/library/movies/:movieId',
      zValidator('param', movieIdParameters, (result) => {
        if (!result.success) throw new OwnerError('The movie id must be a whole number.', 404)
      }),
      async (c) => {
        const movieId = Number(c.req.valid('param').movieId)
        const radarrClient = getRadarr()
        const movies = await reuseMovies('movies', services.now().getTime(), () => radarrClient.getMovies())
        const found = movies.find((movie) => movie.id === movieId)
        if (found === undefined) {
          throw new OwnerError(`Radarr has no movie with the id ${movieId}. Open the library and choose a movie.`, 404)
        }
        const answer: MovieDetailAnswer = buildMovieDetail(found)
        return c.json(answer, 200)
      },
    )
    .post('/api/sources/pause', validateJson(pauseRequestSchema), (c) => {
      const { sourceId, isPaused } = c.req.valid('json')
      savePausedFlag(db, sourceId, isPaused)
      return c.json({ ok: true }, 200)
    })
    .post('/api/sources/priority', validateJson(priorityRequestSchema), (c) => {
      const { sourceId, priority } = c.req.valid('json')
      savePriority(db, sourceId, priority)
      return c.json({ ok: true }, 200)
    })
    .post('/api/nyaa', validateJson(nyaaRequestSchema), (c) => {
      const { seriesId, priority, isEnabled } = c.req.valid('json')
      saveNyaaSettings(db, seriesId, { priority, isEnabled })
      return c.json({ ok: true }, 200)
    })
    .post('/api/sources/move', validateJson(moveRequestSchema), (c) => {
      const { sourceId, direction } = c.req.valid('json')
      saveMove(db, sourceId, direction)
      return c.json({ ok: true }, 200)
    })
    // The removal answers with success for a source that is gone already, and it calls no other service.
    .post('/api/sources/remove', validateJson(removeRequestSchema), (c) => {
      const { sourceId } = c.req.valid('json')
      saveRemoval(db, (source) => source.id === sourceId)
      return c.json({ ok: true }, 200)
    })
    // The dismiss answers with success for a candidate that is gone already.
    .post('/api/candidates/dismiss', validateJson(dismissRequestSchema), (c) => {
      dismissCandidate(db, c.req.valid('json').candidateId)
      return c.json({ ok: true }, 200)
    })
    // The request is for the Skip or the close of a release search. The rows of a search that still runs are stored
    // when the search ends. An item that is not followed gets no candidates.
    .post('/api/candidates/search', validateJson(searchCandidatesRequestSchema), (c) => {
      const { searchNumber, isFromAddSearch } = c.req.valid('json')
      releaseSearches.addFinishedListener(searchNumber, (finished) =>
        saveSearchCandidates(db, finished, { foundAt: toStoredTime(services.now()), isFromAddSearch }),
      )
      return c.json({ ok: true }, 200)
    })
    // The end of following answers with success for an item that is not followed. For a series it calls no other
    // service. The Radarr monitored flag of a movie always equals its following, so a movie change writes the flag first.
    .post('/api/follow', validateJson(followRequestSchema), async (c) => {
      const request = c.req.valid('json')
      const { isFollowed } = request
      if ('movieId' in request) {
        await getRadarr().setMonitored(request.movieId, isFollowed)
        if (isFollowed) saveMovieFollowing(db, request.movieId, toStoredTime(services.now()))
        else saveMovieUnfollow(db, request.movieId)
        void reuseMovies('movies', now().getTime(), () => getRadarr().getMovies(), { isFresh: true })
        return c.json({ ok: true }, 200)
      }
      const { seriesId } = request
      if (isFollowed) {
        const change: SeriesChange = { monitorNewItems: 'all' }
        // A complete season of a series that the library had before the follow must not get automatic replacements.
        if (!loadFollowedSeriesIds(db).includes(seriesId)) {
          const time = now().getTime()
          const [allSeries, episodes] = await Promise.all([
            reuseSeries('series', time, () => sonarr.getSeries(), { isFresh: true }),
            reuseEpisodes(String(seriesId), time, () => sonarr.getEpisodes(seriesId), { isFresh: true }),
          ])
          const series = allSeries.find((item) => item.id === seriesId)
          if (series !== undefined) change.monitoredSeasons = getSeasonsToMonitorOnFollow(series, episodes)
        }
        await sonarr.updateSeries(seriesId, change)
        saveFollowing(db, seriesId, toStoredTime(services.now()))
        renewSeries(seriesId)
      } else {
        saveUnfollow(db, seriesId)
      }
      return c.json({ ok: true }, 200)
    })
    // A failed lookup of one library is a part of the answer, so the page can show the results of the other library.
    .get(
      '/api/lookup',
      zValidator('query', lookupParameters, (result) => {
        if (result.success) return
        const issue = result.error.issues[0]!
        if (issue.path[0] === 'term') {
          throw new OwnerError('The lookup needs a search text. Type a title, then search again.')
        }
        throw new OwnerError(describeRequestIssue(issue, 'address'))
      }),
      async (c) => {
        const query = c.req.valid('query')
        const answer: LookupAnswer = {}
        // Without a Radarr key the movie part holds the error text about the missing key.
        const [series, movies] = await Promise.all([
          query.series === 'false' ? undefined : lookUpSeries(query.term),
          query.movies === 'false' ? undefined : lookUpMovies(query.term),
        ])
        if (series !== undefined) answer.series = series
        if (movies !== undefined) answer.movies = movies
        return c.json(answer, 200)
      },
    )
    // A failed add stores nothing, so the series is followed only when Sonarr has it.
    .post('/api/add/series', validateJson(addSeriesRequestSchema), async (c) => {
      const request = c.req.valid('json')
      const { nyaaPriority, isNyaaEnabled, ...libraryRequest } = request
      const seriesId = await sonarr.addSeries(libraryRequest)
      if (request.isFollowed) saveFollowing(db, seriesId, toStoredTime(services.now()), { nyaaPriority, isNyaaEnabled })
      renewSeries(seriesId)
      return c.json({ seriesId }, 200)
    })
    // The Radarr monitored flag of the new movie equals the Follow switch. A failed add stores nothing.
    .post('/api/add/movie', validateJson(addMovieRequestSchema), async (c) => {
      const request = c.req.valid('json')
      const movieId = await getRadarr().addMovie(request)
      if (request.isFollowed) saveMovieFollowing(db, movieId, toStoredTime(services.now()))
      void reuseMovies('movies', now().getTime(), () => getRadarr().getMovies(), { isFresh: true })
      return c.json({ movieId }, 200)
    })
    .post('/api/seasons/monitor', validateJson(monitorSeasonsRequestSchema), async (c) => {
      const { seriesId, monitoredSeasons } = c.req.valid('json')
      await sonarr.updateSeries(seriesId, { monitoredSeasons })
      renewSeries(seriesId)
      return c.json({ ok: true }, 200)
    })
    // Both checks answer after the check ended. A check that fails inside is a result and no failed request.
    .post('/api/sources/check', validateJson(sourceCheckRequestSchema), async (c) => {
      const results: CheckResult[] = await runSourceCheckByHand(db, services, c.req.valid('json').sourceId)
      return c.json({ results }, 200)
    })
    .post('/api/check', validateJson(checkNowRequestSchema), async (c) => {
      const results: CheckResult[] = await runCheckNow(db, services, c.req.valid('json').seriesId)
      return c.json({ results }, 200)
    })
    // The retry takes no lock, because it only starts a torrent and stores the state of one job.
    .post('/api/jobs/retry', validateJson(retryRequestSchema), async (c) => {
      await retryJob(db, services, c.req.valid('json').jobId)
      return c.json({ ok: true }, 200)
    })
    .get('/api/torrents', async (c) => {
      const answer: ListedTorrent[] = await qbittorrent.getTorrents()
      return c.json(answer, 200)
    })
    // The Sonarr reads end before the answer, so their error is the answer. The provider reads continue after it.
    .post('/api/search', validateJson(releaseSearchRequestSchema), async (c) => {
      const request = c.req.valid('json')
      if ('movieId' in request) {
        const ownerTitles = loadOwnerSearchTitles(db, 'movie', request.movieId)
        const movie = await getRadarr().getMovie(request.movieId)
        const item = await buildWithRussianTitle(
          (russianTitle) => buildMovieSearchItem(movie, ownerTitles, services.getAnimeLists(), russianTitle),
          services.getRussianTitle,
        )
        return c.json({ searchNumber: releaseSearches.start(item, request.isFresh) }, 200)
      }
      const { seriesId, seasonNumber, isFresh } = request
      const [details, episodes, episodeFiles] = await Promise.all([
        sonarr.getSeriesDetails(seriesId),
        sonarr.getEpisodes(seriesId),
        sonarr.getEpisodeFiles(seriesId),
      ])
      const input = {
        seriesId,
        seasonNumber,
        details,
        episodes,
        episodeFiles,
        jobs: loadJobs(db).map(parseJob),
        now: services.now(),
        animeLists: services.getAnimeLists(),
        ownerTitles: loadOwnerSearchTitles(db, 'series', seriesId),
      }
      const item = await buildWithRussianTitle(
        (russianTitle) => buildSeriesSearchItem({ ...input, russianTitle }),
        services.getRussianTitle,
      )
      return c.json({ searchNumber: releaseSearches.start(item, isFresh) }, 200)
    })
    // The next search of the item reads the stored titles. A search that runs keeps its queries.
    .post('/api/search-titles', validateJson(searchTitlesRequestSchema), (c) => {
      const request = c.req.valid('json')
      if ('movieId' in request) saveOwnerSearchTitles(db, 'movie', request.movieId, request.titles)
      else saveOwnerSearchTitles(db, 'series', request.seriesId, request.titles)
      return c.json({ ok: true }, 200)
    })
    .get(
      '/api/search/:searchNumber',
      zValidator('param', searchParameters, (result) => {
        if (!result.success) throw new OwnerError('The search number must be a whole number.', 404)
      }),
      (c) => {
        const answer: SearchProgressAnswer = releaseSearches.getProgress(Number(c.req.valid('param').searchNumber))
        return c.json(answer, 200)
      },
    )
    .post('/api/preview', validateJson(previewRequestSchema), async (c) => {
      const answer: PreviewAnswer = await runPreview(db, services, c.req.valid('json'), keptPreviews, releaseSearches)
      return c.json(answer, 200)
    })
    .post('/api/preview/movie', validateJson(moviePreviewRequestSchema), async (c) => {
      const request = c.req.valid('json')
      const ownerTitles = loadOwnerSearchTitles(db, 'movie', request.movieId)
      const answer: MoviePreviewAnswer = await runMoviePreview(
        db,
        getRadarr(),
        services,
        request,
        keptPreviews,
        releaseSearches,
        ownerTitles,
      )
      return c.json(answer, 200)
    })
    .post('/api/download/movie', validateJson(movieDownloadRequestSchema), async (c) => {
      const request = c.req.valid('json')
      const radarrClient = getRadarr()
      const answer = await runLocked(() => startMovieJob(db, services, radarrClient, request, keptPreviews, 'owner'))
      return c.json(answer, 200)
    })
    .post('/api/download', validateJson(downloadRequestSchema), async (c) => {
      const request = c.req.valid('json')
      // The kept preview is read under the lock, so a second request for one torrent sees what the first one did.
      const answer: DownloadAnswer = await runLocked(() => startRequestedJob(db, services, request, keptPreviews, 'owner'))
      return c.json(answer, 200)
    })

  app.all('/api/*', (c) => {
    throw new OwnerError(`The API has no route ${c.req.method} ${c.req.path}. Check the method and the path.`, 404)
  })

  // The root is resolved against the working directory, so the server must start from the project root.
  app.use(
    '/*',
    serveStatic({
      root: './dist',
      onFound: (path, c) => {
        c.header('Cache-Control', path.includes('/assets/') ? 'public, immutable, max-age=31536000' : 'no-cache')
      },
    }),
  )

  // The page reads its own address, so each address of a page gets the page.
  const servePage = serveStatic({ path: './dist/index.html', onFound: (_path, c) => c.header('Cache-Control', 'no-cache') })
  app.get('/library', servePage)
  app.get('/library/*', servePage)

  app.onError((error, c) => {
    const answer = toErrorAnswer(error, secrets)
    const request = `${c.req.method} ${c.req.path}`
    if (answer.status === 500) log.error(`${request} failed.`, error)
    else log.warning(`${request} failed: ${answer.body.error}`)
    return c.json(answer.body, answer.status)
  })

  return app
}

export type AppType = ReturnType<typeof createApp>
