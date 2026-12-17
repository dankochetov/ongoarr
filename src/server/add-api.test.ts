import { expect, test } from 'bun:test'
import { createEpisode } from '../shared/episodes.fixture'
import { createApp, createServiceReleaseSearches } from './app'
import { openTestDatabase } from './db.fixture'
import { OwnerError } from './errors'
import { createRadarrClient } from './radarr'
import { RADARR_ACCESS, createAnsweringRadarrFetch } from './radarr.fixture'
import { followedMovies, followedSeries } from './schema'
import { createServices } from './services.fixture'
import { FIXTURE_LISTS, TVDB_IDS } from './anime-lists.fixture'
import type { AddSeriesRequest, LookedUpSeries, SeriesChange, SonarrClient } from './sonarr'

const NEW_SERIES: LookedUpSeries = {
  tvdbId: 81189,
  title: 'Moonlit Harbor',
  year: 2024,
  status: 'continuing',
  posterUrl: null,
  seriesId: null,
  seasonNumbers: [1, 2],
  genres: ['Drama'],
}
const LIBRARY_SERIES: LookedUpSeries = { ...NEW_SERIES, tvdbId: 81190, title: 'Moonlit Harbor Tales', seriesId: 202 }

function createAddApp(sonarr: Partial<SonarrClient>, clock = { time: new Date('2026-10-13T08:00:00Z') }) {
  const db = openTestDatabase()
  // An add and a change of the monitored seasons read the series list and the episodes again.
  const reads: Partial<SonarrClient> = { getSeries: () => Promise.resolve([]), getEpisodes: () => Promise.resolve([]) }
  const { services } = createServices({ sonarr: { ...reads, ...sonarr }, now: () => clock.time })
  const app = createApp({
    db,
    services,
    checkIntervalMinutes: 15,
    releaseSearches: createServiceReleaseSearches(db, services),
  })
  const postJson = (path: string, body: unknown) =>
    app.request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  return { db, app, postJson }
}

function createLookupSonarr() {
  const terms: string[] = []
  const sonarr: Partial<SonarrClient> = {
    lookupSeries: (term) => {
      terms.push(term)
      return Promise.resolve([NEW_SERIES, LIBRARY_SERIES])
    },
    getSeries: () => Promise.resolve([{ id: 202, tvdbId: 81190, title: 'Moonlit Harbor Tales' }]),
  }
  return { terms, sonarr }
}

test('two lookups with the same text within 1 hour make one Sonarr lookup', async () => {
  const { terms, sonarr } = createLookupSonarr()
  const clock = { time: new Date('2026-10-13T08:00:00Z') }
  const { app } = createAddApp(sonarr, clock)

  await app.request('/api/lookup?term=Moonlit%20Harbor')
  clock.time = new Date('2026-10-13T08:59:00Z')
  const response = await app.request('/api/lookup?term=%20moonlit%20%20HARBOR')

  expect(response.status).toBe(200)
  expect(terms).toEqual(['Moonlit Harbor'])
  const answer = (await response.json()) as { series: { results: unknown[] } }
  expect(answer.series.results).toHaveLength(2)
})

test('a lookup after 1 hour asks Sonarr again', async () => {
  const { terms, sonarr } = createLookupSonarr()
  const clock = { time: new Date('2026-10-13T08:00:00Z') }
  const { app } = createAddApp(sonarr, clock)

  await app.request('/api/lookup?term=Moonlit%20Harbor')
  clock.time = new Date('2026-10-13T09:00:00Z')
  await app.request('/api/lookup?term=Moonlit%20Harbor')

  expect(terms).toHaveLength(2)
})

test('a lookup result that the series list of Sonarr has carries its library id', async () => {
  // The kept lookup can be older than the add of a series, so its result has no library id yet.
  const sonarr = { ...createLookupSonarr().sonarr, lookupSeries: () => Promise.resolve([NEW_SERIES, { ...LIBRARY_SERIES, seriesId: null }]) }
  const { app } = createAddApp(sonarr)

  const answer = (await (await app.request('/api/lookup?term=Moonlit')).json()) as {
    series: { results: { seriesId: number | null }[] }
  }

  expect(answer.series.results.map((series) => series.seriesId)).toEqual([null, 202])
})

test('a failed series lookup is a part of the answer with its error text', async () => {
  const { app } = createAddApp({
    lookupSeries: () => Promise.reject(new OwnerError('Sonarr answered 503 to series/lookup: ')),
    getSeries: () => Promise.resolve([]),
  })

  const response = await app.request('/api/lookup?term=Moonlit&movies=false')

  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ series: { errorText: 'Sonarr answered 503 to series/lookup: ' } })
})

test('the add with Follow on creates the followed series', async () => {
  const requests: AddSeriesRequest[] = []
  const { db, postJson } = createAddApp({
    addSeries: (request) => {
      requests.push(request)
      return Promise.resolve(303)
    },
  })

  const response = await postJson('/api/add/series', { tvdbId: 81189, monitoredSeasons: [1, 2], isFollowed: true })

  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ seriesId: 303 })
  expect(requests).toEqual([{ tvdbId: 81189, monitoredSeasons: [1, 2], isFollowed: true }])
  expect(db.select().from(followedSeries).all()).toEqual([
    { seriesId: 303, startedAt: '2026-10-13T08:00:00+00:00', searchedAt: null, nyaaPriority: 0, isNyaaEnabled: true, wasStalled: null },
  ])
})

test('the add stores the nyaa values together with the following', async () => {
  const requests: AddSeriesRequest[] = []
  const { db, postJson } = createAddApp({
    addSeries: (request) => {
      requests.push(request)
      return Promise.resolve(303)
    },
  })

  const response = await postJson('/api/add/series', {
    tvdbId: 81189,
    monitoredSeasons: [1],
    isFollowed: true,
    nyaaPriority: 3,
    isNyaaEnabled: false,
  })

  expect(response.status).toBe(200)
  expect(requests).toEqual([{ tvdbId: 81189, monitoredSeasons: [1], isFollowed: true }])
  expect(db.select().from(followedSeries).all()).toMatchObject([{ seriesId: 303, nyaaPriority: 3, isNyaaEnabled: false }])
})

test.each([[100], [-1], [1.5]])('the add refuses the nyaa priority %p and changes nothing', async (nyaaPriority) => {
  const { db, postJson } = createAddApp({ addSeries: () => Promise.resolve(303) })

  const response = await postJson('/api/add/series', { tvdbId: 81189, monitoredSeasons: [1], isFollowed: true, nyaaPriority })

  expect(response.status).toBe(400)
  expect(db.select().from(followedSeries).all()).toEqual([])
})

test('the lookup says which result is an anime, by the genre or by the id lists', async () => {
  const sonarr = {
    ...createLookupSonarr().sonarr,
    lookupSeries: () =>
      Promise.resolve([
        { ...NEW_SERIES, genres: ['Anime'] },
        { ...LIBRARY_SERIES, tvdbId: TVDB_IDS.bleach },
        { ...LIBRARY_SERIES, tvdbId: 5 },
      ]),
  }
  const db = openTestDatabase()
  const { services } = createServices({ sonarr, getAnimeLists: () => FIXTURE_LISTS })
  const app = createApp({ db, services, checkIntervalMinutes: 15, releaseSearches: createServiceReleaseSearches(db, services) })

  const answer = (await (await app.request('/api/lookup?term=Moonlit&movies=false')).json()) as {
    series: { results: { isAnime: boolean; genres?: unknown }[] }
  }

  expect(answer.series.results.map((series) => series.isAnime)).toEqual([true, true, false])
  expect(answer.series.results.every((series) => series.genres === undefined)).toBe(true)
})

test('the add with Follow off creates no followed series', async () => {
  const { db, postJson } = createAddApp({ addSeries: () => Promise.resolve(303) })

  await postJson('/api/add/series', { tvdbId: 81189, monitoredSeasons: [1], isFollowed: false })

  expect(db.select().from(followedSeries).all()).toEqual([])
})

test('a failed add creates no followed series and answers with the error of Sonarr', async () => {
  const error = 'SONARR_ROOT_FOLDER is empty, and Sonarr has more than one value for it.'
  const { db, postJson } = createAddApp({ addSeries: () => Promise.reject(new OwnerError(error)) })

  const response = await postJson('/api/add/series', { tvdbId: 81189, monitoredSeasons: [1], isFollowed: true })

  expect(response.status).toBe(400)
  expect(await response.json()).toEqual({ error })
  expect(db.select().from(followedSeries).all()).toEqual([])
})

test('the change of monitored seasons goes to Sonarr as a series update', async () => {
  const changes: [number, SeriesChange][] = []
  const { postJson } = createAddApp({
    updateSeries: (seriesId, change) => {
      changes.push([seriesId, change])
      return Promise.resolve()
    },
  })

  const response = await postJson('/api/seasons/monitor', { seriesId: 202, monitoredSeasons: [2] })

  expect(response.status).toBe(200)
  expect(changes).toEqual([[202, { monitoredSeasons: [2] }]])
})

test('the state answer right after an add shows the new followed series with its title', async () => {
  const library = [{ id: 202, tvdbId: 81190, title: 'Moonlit Harbor Tales' }]
  const { app, postJson } = createAddApp({
    getSeries: () => Promise.resolve([...library]),
    getEpisodes: () => Promise.resolve([createEpisode(1, 1)]),
    addSeries: () => {
      library.push({ id: 303, tvdbId: 81189, title: 'Moonlit Harbor' })
      return Promise.resolve(303)
    },
  })
  await app.request('/api/state')

  await postJson('/api/add/series', { tvdbId: 81189, monitoredSeasons: [1], isFollowed: true })
  const answer = (await (await app.request('/api/state')).json()) as { series: { id: number; title: string }[] }

  expect(answer.series.find((series) => series.id === 303)?.title).toBe('Moonlit Harbor')
})

test('a lookup with a wrong library flag names that flag in its error', async () => {
  const { app } = createAddApp({})

  const response = await app.request('/api/lookup?term=Moonlit&series=yes')

  expect(response.status).toBe(400)
  expect(((await response.json()) as { error: string }).error).toStartWith('The field "series" of the request address')
})

const LOOKUP_MOVIE = { tmdbId: 9001, title: 'Quiet Orbit', year: 2026, status: 'announced' }

function createMovieAddApp(answers: Record<string, unknown>) {
  const { requests, fetchAnswer } = createAnsweringRadarrFetch(answers)
  const db = openTestDatabase()
  const { services } = createServices({ radarr: createRadarrClient(RADARR_ACCESS, fetchAnswer) })
  const app = createApp({
    db,
    services,
    checkIntervalMinutes: 15,
    releaseSearches: createServiceReleaseSearches(db, services),
  })
  const postJson = (path: string, body: unknown) =>
    app.request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  return { db, app, requests, postJson }
}

const ADD_ANSWERS = {
  'GET movie/lookup': [LOOKUP_MOVIE],
  'GET rootfolder': [{ id: 1, path: '/media/movies' }],
  'GET qualityprofile': [{ id: 4, name: 'HD-1080p' }],
  'POST movie': { id: 707 },
  'GET movie': [],
}

test('a movie add with Follow off sends monitored false to Radarr and follows nothing', async () => {
  const { db, requests, postJson } = createMovieAddApp(ADD_ANSWERS)

  const response = await postJson('/api/add/movie', { tmdbId: 9001, isFollowed: false })

  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ movieId: 707 })
  const added = requests.find((request) => request.method === 'POST')!.body as Record<string, unknown>
  expect(added).toMatchObject({ monitored: false, addOptions: { searchForMovie: false } })
  expect(db.select().from(followedMovies).all()).toEqual([])
})

test('a movie add with Follow on follows the new movie', async () => {
  const { db, postJson } = createMovieAddApp(ADD_ANSWERS)

  await postJson('/api/add/movie', { tmdbId: 9001, isFollowed: true })

  expect(db.select().from(followedMovies).all()).toMatchObject([{ movieId: 707 }])
})

test('the lookup returns movies with their library id next to the series', async () => {
  const sonarr = createLookupSonarr().sonarr
  const { fetchAnswer } = createAnsweringRadarrFetch({
    'GET movie/lookup': [LOOKUP_MOVIE, { ...LOOKUP_MOVIE, tmdbId: 9002, title: 'Quiet Orbit Returns' }],
    'GET movie': [{ id: 708, title: 'Quiet Orbit Returns', tmdbId: 9002 }],
  })
  const { services } = createServices({ sonarr, radarr: createRadarrClient(RADARR_ACCESS, fetchAnswer) })
  const db = openTestDatabase()
  const app = createApp({
    db,
    services,
    checkIntervalMinutes: 15,
    releaseSearches: createServiceReleaseSearches(db, services),
  })

  const answer = (await (await app.request('/api/lookup?term=Quiet%20Orbit')).json()) as {
    series: { results: unknown[] }
    movies: { results: { tmdbId: number; movieId: number | null }[] }
  }

  expect(answer.series.results).toHaveLength(2)
  expect(answer.movies.results.map((movie) => [movie.tmdbId, movie.movieId])).toEqual([
    [9001, null],
    [9002, 708],
  ])
})

test('a failed movie lookup is a part of the answer, and the series results stay', async () => {
  const { fetchAnswer } = createAnsweringRadarrFetch({})
  const failingFetch: typeof fetchAnswer = () => Promise.reject(new OwnerError('Radarr answered 503 to movie/lookup.'))
  const { services } = createServices({ sonarr: createLookupSonarr().sonarr, radarr: createRadarrClient(RADARR_ACCESS, failingFetch) })
  const db = openTestDatabase()
  const app = createApp({
    db,
    services,
    checkIntervalMinutes: 15,
    releaseSearches: createServiceReleaseSearches(db, services),
  })

  const answer = (await (await app.request('/api/lookup?term=Quiet')).json()) as {
    series: { results: unknown[] }
    movies: { errorText: string }
  }

  expect(answer.series.results).toHaveLength(2)
  expect(answer.movies).toEqual({ errorText: 'Radarr answered 503 to movie/lookup.' })
})

test('a movie lookup without a Radarr key names RADARR_API_KEY in the movie part', async () => {
  const { services } = createServices({ sonarr: createLookupSonarr().sonarr })
  const db = openTestDatabase()
  const app = createApp({
    db,
    services,
    checkIntervalMinutes: 15,
    releaseSearches: createServiceReleaseSearches(db, services),
  })

  const answer = (await (await app.request('/api/lookup?term=Quiet&series=false')).json()) as {
    movies: { errorText: string }
  }

  expect(answer.movies.errorText).toContain('API key of Radarr is not set')
})
