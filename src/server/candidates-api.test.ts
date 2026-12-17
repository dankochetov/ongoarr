import { expect, test } from 'bun:test'
import { createEpisode } from '../shared/episodes.fixture'
import type { ReleaseFacts } from '../shared/release-facts'
import { createApp, createServiceReleaseSearches } from './app'
import { loadCandidates, saveFoundReleases } from './candidates'
import type { FoundRelease } from './candidates'
import { saveMovieFollowing } from './db'
import type { Db } from './db'
import { loadSourcesSortedById, openTestDatabase } from './db.fixture'
import { OwnerError } from './errors'
import type { Provider, ReleaseRow } from './providers/provider'
import { createProviderRegistry } from './providers/registry'
import type { Movie } from './radarr'
import type { SearchProgressAnswer } from './release-search'
import { createServices, failTheCase } from './services.fixture'
import { createSource } from './sources.fixture'
import type { StateAnswer } from './state'

const NAME = 'Лунная гавань / Moonlit Harbor'
const SERIES_101 = { itemKind: 'series', itemId: 101 } as const

/** Season 2 misses its episodes 2 and 3. */
const EPISODES = [createEpisode(2, 1, { hasFile: true }), createEpisode(2, 2), createEpisode(2, 3)]

function createRow(topicNumber: number, title: string): ReleaseRow {
  return {
    provider: 'rutracker',
    title,
    topicUrl: `https://rutracker.org/forum/viewtopic.php?t=${topicNumber}`,
    topicKey: `rutracker:${topicNumber}`,
    downloadUrl: `https://rutracker.org/forum/dl.php?t=${topicNumber}`,
    seeders: 10,
    size: 4325462000,
    category: 1106,
    forumId: 1106,
    infoHash: null,
  }
}

const ROWS = [
  createRow(640001, `${NAME} / Сезон: 2 / Серии: 1-3 из 8 [2020, драма, WEB-DL 1080p] Sub (Rus, Eng)`),
  createRow(640002, `${NAME} / Сезон: 2 / Серии: 1-3 из 8 [2020, драма, WEB-DL 720p] Sub (Eng)`),
  createRow(640003, `Другой сериал / Another Series / Сезон: 2 / Серии: 1-3 из 8 [2020, WEB-DL 1080p] Sub (Rus)`),
]

// The case reads no torrent, so each file list read ends with a known failure, and the rows stay assumed.
function createProvider(searchTitle: () => Promise<ReleaseRow[]> = () => Promise.resolve(ROWS)): Provider {
  return {
    name: 'rutracker',
    capabilities: ['titleSearch', 'torrentDownload'],
    searchTitle,
    getTorrent: () => Promise.reject(new OwnerError('The case reads no torrent.')),
  }
}

function createCandidateApp(db: Db, provider = createProvider()) {
  const { services } = createServices({
    sonarr: {
      getSeries: () => Promise.resolve([{ id: 101, title: 'Moonlit Harbor', seasons: [] }]),
      getSeriesDetails: () =>
        Promise.resolve({ title: 'Moonlit Harbor', alternateTitles: ['Лунная гавань'], genres: [], year: 2020, tvdbId: null }),
      getEpisodes: () => Promise.resolve(EPISODES),
      getEpisodeFiles: () => Promise.resolve([]),
    },
    providers: createProviderRegistry([provider], failTheCase),
    // The deadline of the file lists never comes.
    wait: () => new Promise(() => {}),
  })
  const app = createApp({
    db,
    services,
    checkIntervalMinutes: 15,
    releaseSearches: createServiceReleaseSearches(db, services),
  })
  const postJson = (path: string, body: unknown) =>
    app.request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  return { app, postJson }
}

async function startSearch(candidateApp: ReturnType<typeof createCandidateApp>): Promise<number> {
  const started = await candidateApp.postJson('/api/search', { seriesId: 101, seasonNumber: 2, isFresh: false })
  return ((await started.json()) as { searchNumber: number }).searchNumber
}

/** Waits until the release search ends. */
async function waitForSearch(candidateApp: Pick<ReturnType<typeof createCandidateApp>, 'app'>, searchNumber: number): Promise<number> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const progress = (await (await candidateApp.app.request(`/api/search/${searchNumber}`)).json()) as SearchProgressAnswer
    if (progress.result !== null) return searchNumber
    await Bun.sleep(0)
  }
  throw new Error('The search did not end.')
}

/** Runs the release search of season 2 until it ends, and returns its number. */
async function runSearch(candidateApp: ReturnType<typeof createCandidateApp>): Promise<number> {
  return waitForSearch(candidateApp, await startSearch(candidateApp))
}

test('a Skip in the add search of a followed series stores the rows for the series as candidates', async () => {
  const db = openTestDatabase({ followedSeriesIds: [101] })
  const candidateApp = createCandidateApp(db)
  const searchNumber = await runSearch(candidateApp)

  const response = await candidateApp.postJson('/api/candidates/search', { searchNumber, isFromAddSearch: true })

  expect(response.status).toBe(200)
  // The row of another series is not for the series, so it is no candidate.
  expect(loadCandidates(db, SERIES_101).map((candidate) => [candidate.topicKey, candidate.isFromAddSearch])).toEqual([
    ['rutracker:640001', true],
    ['rutracker:640002', true],
  ])
  expect(loadCandidates(db, SERIES_101)[0]!.episodes).toEqual([
    { seasonNumber: 2, episodeNumber: 1 },
    { seasonNumber: 2, episodeNumber: 2 },
    { seasonNumber: 2, episodeNumber: 3 },
  ])
})

test('a Skip while the add search still runs stores the rows when the search ends', async () => {
  const db = openTestDatabase({ followedSeriesIds: [101] })
  const { promise: rows, resolve: giveRows } = Promise.withResolvers<ReleaseRow[]>()
  const candidateApp = createCandidateApp(db, createProvider(() => rows))
  const searchNumber = await startSearch(candidateApp)

  const response = await candidateApp.postJson('/api/candidates/search', { searchNumber, isFromAddSearch: true })
  expect(loadCandidates(db, SERIES_101)).toEqual([])
  giveRows(ROWS)
  await waitForSearch(candidateApp, searchNumber)

  expect(response.status).toBe(200)
  expect(loadCandidates(db, SERIES_101).map((candidate) => candidate.topicKey)).toEqual([
    'rutracker:640001',
    'rutracker:640002',
  ])
})

test('a search row gives a source its subtitle level only when the title names the subtitles', async () => {
  const db = openTestDatabase({
    sources: [
      createSource({ id: 1, rank: 1, seriesId: 101, topicKey: 'rutracker:640001' }),
      createSource({ id: 2, rank: 2, seriesId: 101, topicKey: 'rutracker:640004' }),
    ],
  })
  const rowWithoutTags = createRow(640004, `${NAME} / Сезон: 2 / Серии: 1-3 из 8 [2020, драма, WEB-DL 1080p]`)
  const candidateApp = createCandidateApp(db, createProvider(() => Promise.resolve([ROWS[0]!, rowWithoutTags])))

  await runSearch(candidateApp)

  expect(loadSourcesSortedById(db).map((source) => source.subtitleLevel)).toEqual(['knownRussian', null])
})

test('a Skip in the add search of a series that is not followed stores no candidates', async () => {
  const db = openTestDatabase({ followedSeriesIds: [] })
  const candidateApp = createCandidateApp(db)
  const searchNumber = await runSearch(candidateApp)

  const response = await candidateApp.postJson('/api/candidates/search', { searchNumber, isFromAddSearch: true })

  expect(response.status).toBe(200)
  expect(loadCandidates(db, SERIES_101)).toEqual([])
})

function createFacts(subtitleLevel: 'knownRussian' | 'englishOnly', resolution: number): ReleaseFacts {
  return {
    subtitleLevel: { value: subtitleLevel, state: 'assumed', origin: 'rutracker tag Sub' },
    hasOriginalAudio: { value: true, state: 'assumed', origin: 'rutracker tag Sub' },
    resolution: { value: resolution, state: 'assumed', origin: 'rutracker title' },
    ripKind: 'WEB-DL',
    isDiscImage: false,
    isRaw: false,
    group: null,
    editionWords: [],
  }
}

function createFoundRelease(topicNumber: number, facts: ReleaseFacts): FoundRelease {
  const { provider: providerName, topicKey, infoHash, title, topicUrl, downloadUrl, seeders } = createRow(topicNumber, `${NAME} ${topicNumber}`)
  return {
    provider: providerName,
    topicKey,
    infoHash,
    title,
    topicUrl,
    downloadUrl: downloadUrl!,
    seeders,
    anidbId: null,
    facts,
    episodes: [{ seasonNumber: 2, episodeNumber: 2 }],
    proposedSeasonNumber: null,
    size: null,
  }
}

test('the state answer lists the candidates of a followed series in the series sort, without a dismissed candidate', async () => {
  const db = openTestDatabase({ followedSeriesIds: [101] })
  const releases = [
    createFoundRelease(640011, createFacts('englishOnly', 1080)),
    createFoundRelease(640012, createFacts('knownRussian', 720)),
    createFoundRelease(640013, createFacts('knownRussian', 1080)),
  ]
  saveFoundReleases(db, SERIES_101, releases, { foundAt: '2026-10-13T08:00:00+00:00', isFromAddSearch: false })
  const { app, postJson } = createCandidateApp(db)

  const candidateId = loadCandidates(db, SERIES_101).find((candidate) => candidate.topicKey === 'rutracker:640012')!.id
  const dismissed = await postJson('/api/candidates/dismiss', { candidateId })
  const answer = (await (await app.request('/api/state')).json()) as StateAnswer

  expect(dismissed.status).toBe(200)
  const candidates = answer.followedSeries[0]!.candidates
  expect(candidates.map((candidate) => [candidate.title, candidate.coveredCodes])).toEqual([
    [`${NAME} 640013`, ['S02E02']],
    [`${NAME} 640011`, ['S02E02']],
  ])
  // The answer holds no download link.
  expect(JSON.stringify(answer)).not.toContain('dl.php')
})

const MOVIE_707 = { itemKind: 'movie', itemId: 707 } as const

const MOVIE: Movie = {
  id: 707,
  title: 'Quiet Orbit',
  tmdbId: 9001,
  imdbId: null,
  year: 2026,
  status: 'released',
  isMonitored: true,
  file: null,
  alternateTitles: ['Тихая орбита'],
  overview: null,
  addedAt: null,
  digitalRelease: null,
}

function createMovieRow(topicNumber: number, title: string, infoHash: string): ReleaseRow {
  return {
    provider: 'kinozal',
    title,
    topicUrl: `https://kinozal.tv/details.php?id=${topicNumber}`,
    topicKey: `kinozal:${topicNumber}`,
    downloadUrl: `https://kinozal.tv/download.php?id=${topicNumber}`,
    seeders: 10,
    size: 4325462000,
    category: null,
    forumId: null,
    infoHash,
  }
}

const MOVIE_ROWS = [
  createMovieRow(990001, 'Тихая орбита / Quiet Orbit / 2026 / СТ / WEB-DL (720p)', '1'.repeat(40)),
  createMovieRow(990002, 'Тихая орбита / Quiet Orbit / 2026 / СТ / WEB-DL (1080p)', '2'.repeat(40)),
  createMovieRow(990003, 'Другой фильм / Another Movie / 2026 / СТ / WEB-DL (1080p)', '3'.repeat(40)),
]

function createMovieCandidateApp(db: Db) {
  const kinozal: Provider = {
    name: 'kinozal',
    capabilities: ['titleSearch', 'torrentDownload'],
    searchTitle: () => Promise.resolve(MOVIE_ROWS),
    getTorrent: () => Promise.reject(new OwnerError('The case reads no torrent.')),
  }
  const { services } = createServices({
    sonarr: { getSeries: () => Promise.resolve([]) },
    radarr: { getMovie: () => Promise.resolve(MOVIE), getMovies: () => Promise.resolve([MOVIE]) },
    providers: createProviderRegistry([kinozal], failTheCase),
    qbittorrent: { getProgress: () => Promise.resolve(new Map()) },
  })
  const app = createApp({
    db,
    services,
    checkIntervalMinutes: 15,
    releaseSearches: createServiceReleaseSearches(db, services),
  })
  const postJson = (path: string, body: unknown) =>
    app.request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  return { app, postJson }
}

/** Runs a release search of the movie 707, then sends its Skip with the flag of the add search. */
async function skipMovieSearch(db: Db, isFromAddSearch: boolean) {
  const movieApp = createMovieCandidateApp(db)
  const started = await movieApp.postJson('/api/search', { movieId: 707, isFresh: false })
  const { searchNumber } = (await started.json()) as { searchNumber: number }
  await waitForSearch(movieApp, searchNumber)
  const response = await movieApp.postJson('/api/candidates/search', { searchNumber, isFromAddSearch })
  expect(response.status).toBe(200)
  return movieApp
}

test('a Skip in the add search of a followed movie stores the rows for the movie with the mark of the add search', async () => {
  const db = openTestDatabase()
  saveMovieFollowing(db, 707, '2026-10-01T00:00:00+00:00')

  await skipMovieSearch(db, true)

  // The row of another movie is not for the movie, so it is no candidate.
  expect(loadCandidates(db, MOVIE_707).map((candidate) => [candidate.topicKey, candidate.isFromAddSearch])).toEqual([
    ['kinozal:990001', true],
    ['kinozal:990002', true],
  ])
})

test('a Skip in the add search of a movie that is not followed stores no candidates', async () => {
  const db = openTestDatabase()

  await skipMovieSearch(db, true)

  expect(loadCandidates(db, MOVIE_707)).toEqual([])
})

test('a Skip in a later search of a followed movie stores the rows without the mark of the add search', async () => {
  const db = openTestDatabase()
  saveMovieFollowing(db, 707, '2026-10-01T00:00:00+00:00')

  await skipMovieSearch(db, false)

  expect(loadCandidates(db, MOVIE_707).map((candidate) => candidate.isFromAddSearch)).toEqual([false, false])
})

test('the state answer lists the candidates of a followed movie in the movie sort', async () => {
  const db = openTestDatabase()
  saveMovieFollowing(db, 707, '2026-10-01T00:00:00+00:00')
  const movieApp = await skipMovieSearch(db, false)

  const answer = (await (await movieApp.app.request('/api/state')).json()) as StateAnswer

  expect(answer.followedMovies![0]!.candidates.map((candidate) => candidate.title)).toEqual([
    'Тихая орбита / Quiet Orbit / 2026 / СТ / WEB-DL (1080p)',
    'Тихая орбита / Quiet Orbit / 2026 / СТ / WEB-DL (720p)',
  ])
  expect(JSON.stringify(answer)).not.toContain('download.php')
})
