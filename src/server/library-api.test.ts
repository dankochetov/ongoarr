import { expect, test } from 'bun:test'
import { createEpisode } from '../shared/episodes.fixture'
import { createApp, createServiceReleaseSearches } from './app'
import { saveMovieFollowing } from './db'
import { openTestDatabase } from './db.fixture'
import { OwnerError } from './errors'
import { createJob } from './jobs.fixture'
import type { Movie, RadarrClient } from './radarr'
import { createServices } from './services.fixture'
import type { SonarrClient, SonarrSeries } from './sonarr'

const NOT_FOLLOWED: SonarrSeries = {
  id: 202,
  title: 'Paper Lanterns',
  year: 2021,
  added: '2025-03-01T10:00:00Z',
  status: 'ended',
  overview: 'A lantern maker keeps a small town lit.',
  seasons: [
    { seasonNumber: 0, monitored: false },
    { seasonNumber: 1, monitored: true, statistics: { episodeCount: 12, episodeFileCount: 9 } },
    { seasonNumber: 2, monitored: false, statistics: { episodeCount: 0, episodeFileCount: 0 } },
  ],
}
const FOLLOWED: SonarrSeries = {
  id: 101,
  title: 'Moonlit Harbor',
  seasons: [{ seasonNumber: 1, monitored: true, statistics: { episodeCount: 4, episodeFileCount: 4 } }],
}

function createLibraryApp(sonarr: Partial<SonarrClient>, db = openTestDatabase({ followedSeriesIds: [101] })) {
  const { services } = createServices({ sonarr })
  return createApp({
    db,
    services,
    checkIntervalMinutes: 15,
    releaseSearches: createServiceReleaseSearches(db, services),
  })
}

test('the library lists a series that is not followed with its count of missing episodes', async () => {
  const app = createLibraryApp({ getSeries: () => Promise.resolve([NOT_FOLLOWED, FOLLOWED]) })

  const response = await app.request('/api/library')

  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({
    series: [
      { id: 101, title: 'Moonlit Harbor', year: null, addedAt: null, isFollowed: true, missingCount: 0 },
      { id: 202, title: 'Paper Lanterns', year: 2021, addedAt: '2025-03-01T10:00:00Z', isFollowed: false, missingCount: 3 },
    ],
  })
})

async function getMissingCounts(app: ReturnType<typeof createLibraryApp>): Promise<number[]> {
  const answer = (await (await app.request('/api/library')).json()) as { series: { missingCount: number }[] }
  return answer.series.map((tile) => tile.missingCount)
}

const DOWNLOADING_JOB = createJob({ seriesId: 202, state: 'downloading', episodeIds: [1001] })

test('an episode of a downloading job does not count as missing in the library', async () => {
  const app = createLibraryApp(
    {
      getSeries: () => Promise.resolve([NOT_FOLLOWED]),
      getEpisodes: () => Promise.resolve([createEpisode(1, 1), createEpisode(1, 2), createEpisode(1, 3, { hasFile: true })]),
    },
    openTestDatabase({ jobs: [DOWNLOADING_JOB] }),
  )

  expect(await getMissingCounts(app)).toEqual([1])
})

test('a missing special of season 0 does not count in the library, because the detail page has no strip for it', async () => {
  const withSpecial: SonarrSeries = {
    ...NOT_FOLLOWED,
    seasons: [{ seasonNumber: 0, monitored: true, statistics: { episodeCount: 2, episodeFileCount: 0 } }],
  }
  const fromStatistics = createLibraryApp({ getSeries: () => Promise.resolve([withSpecial]) })
  const fromEpisodes = createLibraryApp(
    {
      getSeries: () => Promise.resolve([withSpecial]),
      getEpisodes: () => Promise.resolve([createEpisode(0, 1), createEpisode(0, 2)]),
    },
    openTestDatabase({ jobs: [DOWNLOADING_JOB] }),
  )

  expect(await getMissingCounts(fromStatistics)).toEqual([0])
  expect(await getMissingCounts(fromEpisodes)).toEqual([0])
})

test('a failed read of the episodes gives the series its count from the statistics of Sonarr', async () => {
  const app = createLibraryApp(
    {
      getSeries: () => Promise.resolve([NOT_FOLLOWED]),
      getEpisodes: () => Promise.reject(new Error('Sonarr answered 503 to episode: ')),
    },
    openTestDatabase({ jobs: [DOWNLOADING_JOB] }),
  )

  expect(await getMissingCounts(app)).toEqual([3])
})

test('the detail of a series has a strip for every season except the specials, with its monitored flag', async () => {
  const app = createLibraryApp({
    getSeries: () => Promise.resolve([NOT_FOLLOWED]),
    getEpisodes: () =>
      Promise.resolve([createEpisode(2, 1, { monitored: false }), createEpisode(0, 1), createEpisode(1, 1)]),
  })

  const response = await app.request('/api/library/series/202')

  expect(response.status).toBe(200)
  const answer = (await response.json()) as { strips: { seasonNumber: number; isMonitored: boolean }[] }
  expect(answer).toMatchObject({
    id: 202,
    title: 'Paper Lanterns',
    year: 2021,
    status: 'ended',
    overview: 'A lantern maker keeps a small town lit.',
  })
  expect(answer.strips).toMatchObject([
    { seasonNumber: 1, isMonitored: true, episodes: [{ number: 1, status: 'missing' }] },
    { seasonNumber: 2, isMonitored: false, episodes: [{ number: 1, status: 'unmonitored' }] },
  ])
})

test('the detail of a series that Sonarr does not have answers 404 with an error text', async () => {
  const app = createLibraryApp({ getSeries: () => Promise.resolve([NOT_FOLLOWED]) })

  const response = await app.request('/api/library/series/999')

  expect(response.status).toBe(404)
  expect(await response.json()).toEqual({
    error: 'Sonarr has no series with the id 999. Open the library and choose a series.',
  })
})

test('the image route gives the backdrop of a series from Sonarr', async () => {
  const kinds: string[] = []
  const app = createLibraryApp({
    getImage: (_seriesId, kind) => {
      kinds.push(kind)
      return Promise.resolve(new Uint8Array([255, 216, 255]))
    },
  })

  const response = await app.request('/api/image/series/202/backdrop')

  expect(response.status).toBe(200)
  expect(response.headers.get('Content-Type')).toBe('image/jpeg')
  expect(kinds).toEqual(['backdrop'])
  expect((await app.request('/api/image/series/202/banner')).status).toBe(404)
})

const RELEASED_MOVIE: Movie = {
  id: 707,
  title: 'Quiet Orbit',
  tmdbId: 9001,
  imdbId: null,
  year: 2026,
  status: 'released',
  isMonitored: true,
  file: {
    id: 31,
    movieId: 707,
    resolution: 1080,
    subtitleLanguages: ['English'],
    releaseGroup: null,
    edition: null,
    sceneName: null,
  },
  alternateTitles: [],
  overview: 'A crew waits in a silent orbit.',
  addedAt: '2026-01-10T12:00:00Z',
  digitalRelease: '2026-09-01T00:00:00Z',
}
const ANNOUNCED_MOVIE: Movie = {
  ...RELEASED_MOVIE,
  id: 808,
  title: 'Amber Signal',
  status: 'announced',
  file: null,
  addedAt: null,
  digitalRelease: null,
}

function createMovieApp(radarr: Partial<RadarrClient>) {
  const db = openTestDatabase()
  saveMovieFollowing(db, 707, '2026-10-01T08:00:00+00:00')
  const { services } = createServices({ sonarr: { getSeries: () => Promise.resolve([]) }, radarr })
  return createApp({
    db,
    services,
    checkIntervalMinutes: 15,
    releaseSearches: createServiceReleaseSearches(db, services),
  })
}

test('the library lists every movie of Radarr with its following and its file', async () => {
  const app = createMovieApp({ getMovies: () => Promise.resolve([RELEASED_MOVIE, ANNOUNCED_MOVIE]) })

  const answer = await (await app.request('/api/library')).json()

  expect(answer).toEqual({
    series: [],
    movies: {
      tiles: [
        { id: 808, title: 'Amber Signal', year: 2026, addedAt: null, isFollowed: false, hasFile: false },
        { id: 707, title: 'Quiet Orbit', year: 2026, addedAt: '2026-01-10T12:00:00Z', isFollowed: true, hasFile: true },
      ],
    },
  })
})

test('a failed read of Radarr keeps the series of the library and gives the error text for the movies', async () => {
  const app = createMovieApp({ getMovies: () => Promise.reject(new OwnerError('Radarr answered 503 to movie: ')) })

  const answer = await (await app.request('/api/library')).json()

  expect(answer).toEqual({ series: [], movies: { errorText: 'Radarr answered 503 to movie: ' } })
})

test('without a Radarr key the library has no movie part', async () => {
  const app = createLibraryApp({ getSeries: () => Promise.resolve([]) })

  expect(await (await app.request('/api/library')).json()).toEqual({ series: [] })
})

test('the detail of a movie has its overview, its digital release date and its file with the library level', async () => {
  const app = createMovieApp({ getMovies: () => Promise.resolve([RELEASED_MOVIE]) })

  const response = await app.request('/api/library/movies/707')

  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({
    id: 707,
    title: 'Quiet Orbit',
    year: 2026,
    status: 'released',
    overview: 'A crew waits in a silent orbit.',
    digitalRelease: '2026-09-01T00:00:00Z',
    file: { resolution: 1080, subtitleLevel: 'englishOnly', releaseGroup: null, edition: null, sceneName: null },
  })
})

test('the detail of a movie that Radarr does not have answers 404 with an error text', async () => {
  const app = createMovieApp({ getMovies: () => Promise.resolve([RELEASED_MOVIE]) })

  const response = await app.request('/api/library/movies/999')

  expect(response.status).toBe(404)
  expect(await response.json()).toEqual({ error: 'Radarr has no movie with the id 999. Open the library and choose a movie.' })
})

test('the image route gives the poster of a movie from Radarr, and a movie image without Radarr is missing', async () => {
  const requests: string[] = []
  const app = createMovieApp({
    getImage: (movieId, kind) => {
      requests.push(`${movieId}/${kind}`)
      return Promise.resolve(new Uint8Array([255, 216, 255]))
    },
  })

  const response = await app.request('/api/image/movie/707/poster')

  expect(response.status).toBe(200)
  expect(response.headers.get('Content-Type')).toBe('image/jpeg')
  expect(requests).toEqual(['707/poster'])
  expect((await createLibraryApp({}).request('/api/image/movie/707/poster')).status).toBe(404)
})
