import { expect, test } from 'bun:test'
import { createEpisode } from '../shared/episodes.fixture'
import type { ReleaseFacts } from '../shared/release-facts'
import { createApp, createServiceReleaseSearches } from './app'
import { openTestDatabase } from './db.fixture'
import { OwnerError } from './errors'
import type { Provider, ProviderName, ReleaseRow } from './providers/provider'
import { createProviderRegistry } from './providers/registry'
import { DETECTION_DEADLINE_MILLISECONDS } from './release-search'
import type { SearchProgressAnswer } from './release-search'
import { createInventedQbittorrent, createServices, failTheCase, getPriorities } from './services.fixture'
import { loadCandidates, saveFoundReleases } from './candidates'
import { loadJobs, loadSources, saveMovieFollowing } from './db'
import { startMovieJob } from './download'
import type { MoviePreviewAnswer, PreviewAnswer } from './preview'
import type { QbittorrentClient } from './qbittorrent'
import type { Movie } from './radarr'
import type { Torrent } from './torrent'

const NOW = new Date('2026-10-13T08:00:00Z')
const JACKETT_KEY = 'invented-jackett-key'
const NAME = 'Лунная гавань / Moonlit Harbor'
const RUTRACKER_1080 = `${NAME} / Сезон: 2 / Серии: 1-3 из 8 [2020, драма, WEB-DL 1080p] Sub (Rus, Eng)`
const RUTRACKER_MVO = `${NAME} / Сезон: 2 / Серии: 1-8 из 8 [2020, драма, WEB-DL 1080p] MVO`
const KINOZAL_720 = 'Лунная гавань (2 сезон: 1-3 серии из 8) / Moonlit Harbor / 2020 / СТ / WEB-DL (720p)'
const KINOZAL_SEASON_1 = 'Лунная гавань (1 сезон: 1-2 серии из 2) / Moonlit Harbor / 2020 / СТ / WEB-DL (1080p)'

/** Season 1 has a file for each episode. Season 2 misses its episodes 2 and 3, and season 3 misses its episode 1. */
const EPISODES = [
  createEpisode(1, 1, { hasFile: true }),
  createEpisode(1, 2, { hasFile: true }),
  createEpisode(2, 1, { hasFile: true }),
  createEpisode(2, 2),
  createEpisode(2, 3),
  createEpisode(3, 1),
]

let topicNumber = 640000

function createRow(provider: ProviderName, title: string): ReleaseRow {
  topicNumber += 1
  return {
    provider,
    title,
    topicUrl: `https://${provider}.example/topic/${topicNumber}`,
    topicKey: `${provider}:${topicNumber}`,
    downloadUrl: `http://jackett:9117/dl/${provider}/?jackett_apikey=${JACKETT_KEY}&path=${topicNumber}`,
    seeders: 10,
    size: 4325462000,
    category: 1106,
    forumId: provider === 'rutracker' ? 1106 : null,
    infoHash: null,
  }
}

function stopPreview(): Promise<never> {
  return Promise.reject(new OwnerError('The case stops the preview here.'))
}

/** A provider of the case. It answers each query with the rows that the case gives, and it counts its reads. */
function createFixtureProvider(
  name: ProviderName,
  answer: (query: string) => Promise<ReleaseRow[]>,
  getTorrent: Provider['getTorrent'] = stopPreview,
) {
  const queries: string[] = []
  const torrentRequests: (string | null)[] = []
  const provider: Provider = {
    name,
    capabilities: ['titleSearch', 'torrentDownload'],
    searchTitle: (query) => {
      queries.push(query)
      return answer(query)
    },
    getTorrent: (request) => {
      torrentRequests.push(request.url)
      return getTorrent(request)
    },
  }
  return { provider, queries, torrentRequests }
}

function answerWith(rows: ReleaseRow[]) {
  return () => Promise.resolve(rows)
}

// The deadline of the file lists never comes, unless the case gives a clock that it moves.
function waitForever(): Promise<void> {
  return new Promise(() => {})
}

function createSearchApp(
  providers: Provider[],
  clock = { time: NOW },
  wait: (milliseconds: number) => Promise<void> = waitForever,
) {
  const { services } = createServices({
    sonarr: {
      getSeriesDetails: () =>
        Promise.resolve({ title: 'Moonlit Harbor', alternateTitles: ['Лунная гавань'], genres: ['Drama'], year: 2020, tvdbId: null }),
      getEpisodes: () => Promise.resolve(EPISODES),
      getEpisodeFiles: () => Promise.resolve([]),
      getTitlesAndStatus: () => Promise.resolve({ titles: ['Moonlit Harbor'], status: 'continuing', tvdbId: null }),
      parse: () => Promise.resolve(null),
    },
    providers: createProviderRegistry(providers, failTheCase),
    now: () => clock.time,
    wait,
  })
  const db = openTestDatabase()
  return createApp({
    db,
    services,
    checkIntervalMinutes: 15,
    releaseSearches: createServiceReleaseSearches(db, services),
  })
}

type SearchApp = ReturnType<typeof createSearchApp>

function postJson(app: SearchApp, path: string, body: unknown) {
  const headers = { 'Content-Type': 'application/json' }
  return app.request(path, { method: 'POST', headers, body: JSON.stringify(body) })
}

async function startSearch(app: SearchApp, fields: { seasonNumber?: number; isFresh?: boolean } = {}) {
  const body = { seriesId: 101, seasonNumber: 2, isFresh: false, ...fields }
  const response = await postJson(app, '/api/search', body)
  expect(response.status).toBe(200)
  return ((await response.json()) as { searchNumber: number }).searchNumber
}

async function getProgress(app: SearchApp, searchNumber: number): Promise<SearchProgressAnswer> {
  const response = await app.request(`/api/search/${searchNumber}`)
  expect(response.status).toBe(200)
  return (await response.json()) as SearchProgressAnswer
}

/** Lets the provider reads of the case end. A fixture provider answers without a timer. */
async function waitForResult(app: SearchApp, searchNumber: number) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const progress = await getProgress(app, searchNumber)
    if (progress.result !== null) return { ...progress, result: progress.result }
    await Bun.sleep(0)
  }
  throw new Error('The search did not end.')
}

async function search(app: SearchApp, fields: { seasonNumber?: number; isFresh?: boolean } = {}) {
  return waitForResult(app, await startSearch(app, fields))
}

test('the rows of two providers come in one list in the series sort', async () => {
  const rutracker = createFixtureProvider('rutracker', answerWith([createRow('rutracker', RUTRACKER_MVO)]))
  const kinozal = createFixtureProvider('kinozal', answerWith([createRow('kinozal', KINOZAL_720)]))
  const extra = createFixtureProvider('rutracker', answerWith([createRow('rutracker', RUTRACKER_1080)]))

  const { providers, result } = await search(createSearchApp([kinozal.provider, rutracker.provider]))
  const second = await search(createSearchApp([kinozal.provider, extra.provider]))

  expect(providers).toEqual([
    { provider: 'kinozal', state: 'done', count: 1 },
    { provider: 'rutracker', state: 'done', count: 1 },
  ])
  // The MVO release has no subtitles, so it breaks a rule and goes to the end.
  expect(result.releases.map((release) => release.title)).toEqual([KINOZAL_720, RUTRACKER_MVO])
  expect(result.releases[1]!.brokenRule).toBe('The release has no subtitles.')
  // The resolution ranks a 1080p release of rutracker above a 720p release of kinozal.
  expect(second.result.releases.map((release) => release.title)).toEqual([RUTRACKER_1080, KINOZAL_720])
  expect(result.missingCodes).toEqual(['S02E02', 'S02E03'])
  expect(result.searchTitles).toEqual(['Лунная гавань', 'Moonlit Harbor'])
  expect(rutracker.queries).toEqual(['Лунная гавань', 'Moonlit Harbor'])
})

test('a failed provider gives a status that names it, and the rows of the other provider stay', async () => {
  const failure = `Jackett answered 500 to the search: http://jackett:9117/api?apikey=${JACKETT_KEY}`
  const maskedFailure = 'Jackett answered 500 to the search: http://jackett:9117/api?apikey=[secret]'
  const rutracker = createFixtureProvider('rutracker', () => Promise.reject(new OwnerError(failure)))
  const kinozal = createFixtureProvider('kinozal', answerWith([createRow('kinozal', KINOZAL_720)]))

  const { providers, result } = await search(createSearchApp([rutracker.provider, kinozal.provider]))

  expect(providers).toEqual([
    { provider: 'rutracker', state: 'failed', errorText: maskedFailure },
    { provider: 'kinozal', state: 'done', count: 1 },
  ])
  expect(result.releases.map((release) => release.title)).toEqual([KINOZAL_720])
})

test('the count of a provider leaves out a row without a download link, because that row gives no release', async () => {
  const withoutLink = { ...createRow('kinozal', KINOZAL_SEASON_1), downloadUrl: null }
  const kinozal = createFixtureProvider('kinozal', answerWith([createRow('kinozal', KINOZAL_720), withoutLink]))

  const { providers, result } = await search(createSearchApp([kinozal.provider]))

  expect(providers).toEqual([{ provider: 'kinozal', state: 'done', count: 1 }])
  expect(result.releases.map((release) => release.title)).toEqual([KINOZAL_720])
})

test('the status of a provider that ended shows before the rows, which show when every provider ended', async () => {
  let finishRutracker = (_rows: ReleaseRow[]) => {}
  const slowRows = new Promise<ReleaseRow[]>((resolve) => {
    finishRutracker = resolve
  })
  const rutracker = createFixtureProvider('rutracker', () => slowRows)
  const kinozal = createFixtureProvider('kinozal', answerWith([createRow('kinozal', KINOZAL_720)]))
  const app = createSearchApp([rutracker.provider, kinozal.provider])
  const searchNumber = await startSearch(app)
  await Bun.sleep(0)

  expect(await getProgress(app, searchNumber)).toEqual({
    providers: [
      { provider: 'rutracker', state: 'reading' },
      { provider: 'kinozal', state: 'done', count: 1 },
    ],
    result: null,
  })

  finishRutracker([createRow('rutracker', RUTRACKER_1080)])

  const { result } = await waitForResult(app, searchNumber)
  expect(result.releases.map((release) => release.title)).toEqual([RUTRACKER_1080, KINOZAL_720])
})

test('two searches at the same time share the provider reads, and a search within 10 minutes reads none', async () => {
  const clock = { time: NOW }
  const rutracker = createFixtureProvider('rutracker', answerWith([createRow('rutracker', RUTRACKER_1080)]))
  const app = createSearchApp([rutracker.provider], clock)

  await Promise.all([search(app), search(app)])
  expect(rutracker.queries).toEqual(['Лунная гавань', 'Moonlit Harbor'])

  clock.time = new Date(NOW.getTime() + 9 * 60 * 1000)
  await search(app)
  expect(rutracker.queries).toHaveLength(2)

  clock.time = new Date(NOW.getTime() + 10 * 60 * 1000)
  await search(app)
  expect(rutracker.queries).toHaveLength(4)
})

test('a fresh search reads the providers again and replaces the kept reads', async () => {
  const answers = [[createRow('rutracker', RUTRACKER_1080)], [createRow('rutracker', RUTRACKER_MVO)]]
  let readCount = 0
  // Each search reads two queries, and both queries of one search get the same rows.
  const rutracker = createFixtureProvider('rutracker', () => Promise.resolve(answers[Math.floor(readCount++ / 2)]!))
  const app = createSearchApp([rutracker.provider])

  const first = await search(app)
  const fresh = await search(app, { isFresh: true })
  const later = await search(app)

  expect(rutracker.queries).toHaveLength(4)
  expect(first.result.releases.map((release) => release.title)).toEqual([RUTRACKER_1080])
  expect(fresh.result.releases.map((release) => release.title)).toEqual([RUTRACKER_MVO])
  expect(later.result.releases.map((release) => release.title)).toEqual([RUTRACKER_MVO])
})

test('the id of a release still gives its release 11 minutes later', async () => {
  const clock = { time: NOW }
  const row = createRow('rutracker', RUTRACKER_1080)
  const rutracker = createFixtureProvider('rutracker', answerWith([row]))
  const app = createSearchApp([rutracker.provider], clock)
  const { result } = await search(app)

  clock.time = new Date(NOW.getTime() + 11 * 60 * 1000)
  const body = { seriesId: 101, input: { kind: 'searchResult', id: result.releases[0]!.id } }
  const response = await postJson(app, '/api/preview', body)

  // The provider of the kept release got the kept link, so the server still held the release.
  // The first request is the read of the file list during the search.
  expect(await response.json()).toEqual({ error: 'The case stops the preview here.' })
  expect(rutracker.torrentRequests).toEqual([row.downloadUrl, row.downloadUrl])
})

test('no answer of the search holds a download link or the Jackett key', async () => {
  const rutracker = createFixtureProvider('rutracker', answerWith([createRow('rutracker', RUTRACKER_1080)]))
  const app = createSearchApp([rutracker.provider])
  const searchNumber = await startSearch(app)
  const reading = await getProgress(app, searchNumber)
  const ended = await waitForResult(app, searchNumber)

  for (const answer of [reading, ended]) {
    const answerText = JSON.stringify(answer)
    expect(answerText).not.toContain(JACKETT_KEY)
    expect(answerText).not.toContain('jackett')
    expect(answerText).not.toContain('/dl/')
  }
  expect(ended.result.releases).toHaveLength(1)
})

test('the first release is recommended, and no release is recommended when the first one breaks a rule', async () => {
  const withSubtitles = createFixtureProvider('rutracker', answerWith([createRow('rutracker', RUTRACKER_1080)]))
  const withoutSubtitles = createFixtureProvider('rutracker', answerWith([createRow('rutracker', RUTRACKER_MVO)]))

  const recommended = await search(createSearchApp([withSubtitles.provider]))
  const notRecommended = await search(createSearchApp([withoutSubtitles.provider]))

  expect(recommended.result.recommendedId).toBe(recommended.result.releases[0]!.id)
  expect(notRecommended.result.releases).toHaveLength(1)
  expect(notRecommended.result.recommendedId).toBeNull()
})

test('a search for a season with no missing episode returns releases', async () => {
  const kinozal = createFixtureProvider('kinozal', answerWith([createRow('kinozal', KINOZAL_SEASON_1)]))

  const { result } = await search(createSearchApp([kinozal.provider]), { seasonNumber: 1 })

  expect(result.missingCodes).toEqual([])
  expect(result.releases).toMatchObject([{ title: KINOZAL_SEASON_1, coveredCodes: [], coveredSeasons: { state: 'assumed' } }])
})

test('the progress of a search that the service does not hold is refused', async () => {
  const response = await createSearchApp([]).request('/api/search/999')

  expect(response.status).toBe(404)
  expect(await response.json()).toEqual({ error: 'The service no longer holds this search. Search again.' })
})

async function saveSearchTitles(app: SearchApp, body: unknown) {
  const response = await postJson(app, '/api/search-titles', body)
  expect(response.status).toBe(200)
}

test("a stored search title of the owner is in the next search and is its first query, and a removed title is absent", async () => {
  const rutracker = createFixtureProvider('rutracker', answerWith([]))
  const app = createSearchApp([rutracker.provider])

  await saveSearchTitles(app, { seriesId: 101, titles: ['  Gavan Luny  '] })
  const withTitle = await search(app)
  await saveSearchTitles(app, { seriesId: 101, titles: [] })
  const withoutTitle = await search(app, { isFresh: true })

  expect(withTitle.result.searchTitles).toEqual(['Gavan Luny', 'Лунная гавань', 'Moonlit Harbor'])
  expect(withTitle.result.ownerTitles).toEqual(['Gavan Luny'])
  expect(withoutTitle.result.searchTitles).toEqual(['Лунная гавань', 'Moonlit Harbor'])
  expect(withoutTitle.result.ownerTitles).toEqual([])
  expect(rutracker.queries).toEqual(['Gavan Luny', 'Лунная гавань', 'Moonlit Harbor', 'Лунная гавань', 'Moonlit Harbor'])
})

test('a search title that repeats an earlier title in letter case or punctuation is not stored', async () => {
  const app = createSearchApp([createFixtureProvider('rutracker', answerWith([])).provider])

  await saveSearchTitles(app, { seriesId: 101, titles: ['Gavan Luny', 'gavan-luny', 'Harbor at Night'] })
  const { result } = await search(app)

  expect(result.ownerTitles).toEqual(['Gavan Luny', 'Harbor at Night'])
  expect(result.searchTitles).toEqual(['Gavan Luny', 'Harbor at Night', 'Лунная гавань', 'Moonlit Harbor'])
})

test('a search title without a letter or a digit is refused, and the stored titles stay', async () => {
  const app = createSearchApp([createFixtureProvider('rutracker', answerWith([])).provider])
  await saveSearchTitles(app, { seriesId: 101, titles: ['Gavan Luny'] })

  const response = await postJson(app, '/api/search-titles', { seriesId: 101, titles: [' -- '] })

  expect(response.status).toBe(400)
  expect(await response.json()).toEqual({
    error: 'The field "titles.0" of the request body is wrong. A search title must have at least one letter or digit.',
  })
  expect((await search(app)).result.ownerTitles).toEqual(['Gavan Luny'])
})

const MOVIE_RUSSIAN_2160 = 'Тихая орбита / Quiet Orbit [2026, фантастика, WEB-DL 2160p] Sub (Rus, Eng) + Original Eng'
const MOVIE_ENGLISH_2160 = 'Тихая орбита / Quiet Orbit [2026, фантастика, WEB-DL 2160p] Sub (Eng) + Original Eng'
const MOVIE_CAMRIP = 'Тихая орбита / Quiet Orbit [2026, фантастика, CAMRip] Sub (Rus)'
const MOVIE_KINOZAL_WEB = 'Тихая орбита / Quiet Orbit / 2026 / СТ / WEB-DL (1080p)'
const MOVIE_KINOZAL_BLURAY = 'Тихая орбита / Quiet Orbit / 2026 / СТ / BDRip (1080p)'
const MOVIE_OTHER_YEAR = 'Тихая орбита / Quiet Orbit / 1998 / СТ / WEB-DL (1080p)'

const MOVIE: Movie = {
  id: 707,
  title: 'Quiet Orbit',
  tmdbId: 9001,
  imdbId: null,
  year: 2026,
  status: 'released',
  isMonitored: false,
  file: null,
  alternateTitles: ['Тихая орбита'],
  overview: null,
  addedAt: null,
  digitalRelease: null,
}

const MOVIE_FOLDER = 'Quiet Orbit 2026 1080p'
const MOVIE_VIDEO = `${MOVIE_FOLDER}/Quiet Orbit 2026 1080p.mkv`
const MOVIE_SUBTITLES = `${MOVIE_FOLDER}/Quiet Orbit 2026 1080p.rus.srt`
const MOVIE_SAMPLE = `${MOVIE_FOLDER}/Sample/Quiet Orbit sample.mkv`
const MOVIE_TORRENT: Torrent = {
  infoHash: 'd00dfeedd00dfeedd00dfeedd00dfeedd00dfeed',
  name: MOVIE_FOLDER,
  comment: '',
  files: [
    { name: MOVIE_VIDEO, size: 4000000000 },
    { name: MOVIE_SUBTITLES, size: 80000 },
    { name: MOVIE_SAMPLE, size: 50000000 },
  ],
}

function withSeeders(row: ReleaseRow, seeders: number): ReleaseRow {
  return { ...row, seeders }
}

function createMovieApp(providers: Provider[], fields: { movie?: Movie; qbittorrent?: Partial<QbittorrentClient> } = {}) {
  const db = openTestDatabase()
  const { services } = createServices({
    radarr: { getMovie: () => Promise.resolve(fields.movie ?? MOVIE) },
    qbittorrent: fields.qbittorrent,
    providers: createProviderRegistry(providers, failTheCase),
    now: () => NOW,
    wait: waitForever,
  })
  const releaseSearches = createServiceReleaseSearches(db, services)
  return { db, app: createApp({ db, services, checkIntervalMinutes: 15, releaseSearches }) }
}

async function searchMovie(app: SearchApp) {
  const response = await postJson(app, '/api/search', { movieId: 707, isFresh: false })
  expect(response.status).toBe(200)
  return waitForResult(app, ((await response.json()) as { searchNumber: number }).searchNumber)
}

test('a movie search sorts by subtitle level, resolution and seeders, and a CAMRip release is last with its reason', async () => {
  const rutracker = createFixtureProvider(
    'rutracker',
    answerWith([
      createRow('rutracker', MOVIE_CAMRIP),
      createRow('rutracker', MOVIE_ENGLISH_2160),
      createRow('rutracker', MOVIE_RUSSIAN_2160),
    ]),
  )
  const kinozal = createFixtureProvider(
    'kinozal',
    answerWith([
      withSeeders(createRow('kinozal', MOVIE_KINOZAL_WEB), 10),
      withSeeders(createRow('kinozal', MOVIE_KINOZAL_BLURAY), 50),
    ]),
  )

  const { result } = await searchMovie(createMovieApp([rutracker.provider, kinozal.provider]).app)

  expect(result.releases.map((release) => release.title)).toEqual([
    MOVIE_RUSSIAN_2160,
    MOVIE_KINOZAL_BLURAY,
    MOVIE_KINOZAL_WEB,
    MOVIE_ENGLISH_2160,
    MOVIE_CAMRIP,
  ])
  expect(result.releases.at(-1)!.brokenRule).toBe('The release is a copy from a cinema (CAM).')
  expect(result.recommendedId).toBe(result.releases[0]!.id)
  expect(result.releases[0]!.coveredSeasons).toBeNull()
  expect(result).toMatchObject({ missingCodes: [], hasMovieFile: false })
  // The Russian title is the alternate title with Cyrillic letters, and it comes first.
  expect(rutracker.queries).toEqual(['Тихая орбита', 'Quiet Orbit'])
})

test('a movie release with another year breaks the rule "Title does not match"', async () => {
  const kinozal = createFixtureProvider(
    'kinozal',
    answerWith([createRow('kinozal', MOVIE_OTHER_YEAR), createRow('kinozal', MOVIE_KINOZAL_WEB)]),
  )

  const { result } = await searchMovie(createMovieApp([kinozal.provider]).app)

  expect(result.releases.map((release) => [release.title, release.brokenRule])).toEqual([
    [MOVIE_KINOZAL_WEB, null],
    [MOVIE_OTHER_YEAR, 'The title does not match.'],
  ])
})

test('the search of a movie that has a file runs and says that the movie has a file', async () => {
  const kinozal = createFixtureProvider('kinozal', answerWith([createRow('kinozal', MOVIE_KINOZAL_WEB)]))
  const file = { id: 31, movieId: 707, resolution: 720, subtitleLanguages: ['eng'], releaseGroup: null, edition: null, sceneName: null }

  const { result } = await searchMovie(createMovieApp([kinozal.provider], { movie: { ...MOVIE, file } }).app)

  expect(result.hasMovieFile).toBe(true)
  expect(result.releases).toHaveLength(1)
})

test('the search titles of a movie are stored apart from the search titles of a series with the same id', async () => {
  const rutracker = createFixtureProvider('rutracker', answerWith([]))
  const { app } = createMovieApp([rutracker.provider])

  await saveSearchTitles(app, { movieId: 707, titles: ['Orbita'] })
  await saveSearchTitles(app, { seriesId: 707, titles: ['Another Title'] })
  const { result } = await searchMovie(app)

  expect(result.searchTitles).toEqual(['Orbita', 'Тихая орбита', 'Quiet Orbit'])
  expect(result.ownerTitles).toEqual(['Orbita'])
})

test('a picked movie release downloads as one job of the movie, and no source appears', async () => {
  const row = createRow('rutracker', MOVIE_RUSSIAN_2160)
  const provider: Provider = {
    name: 'rutracker',
    capabilities: ['titleSearch', 'torrentDownload'],
    searchTitle: answerWith([row]),
    getTorrent: () => Promise.resolve({ torrentBytes: new Uint8Array([1]), torrent: MOVIE_TORRENT, downloadUrl: row.downloadUrl! }),
  }
  const qbittorrent = createInventedQbittorrent({ [MOVIE_TORRENT.infoHash]: MOVIE_TORRENT.files })
  const { db, app } = createMovieApp([provider], { qbittorrent: qbittorrent.client })

  const { result } = await searchMovie(app)
  const previewResponse = await postJson(app, '/api/preview/movie', {
    movieId: 707,
    input: { kind: 'searchResult', id: result.releases[0]!.id },
  })
  const preview = (await previewResponse.json()) as MoviePreviewAnswer
  const paths = preview.files.filter((file) => file.isSelected).map((file) => file.name)
  const downloadResponse = await postJson(app, '/api/download/movie', { movieId: 707, infoHash: preview.infoHash, paths })

  expect(downloadResponse.status).toBe(200)
  expect(paths).toEqual([MOVIE_VIDEO])
  const [job] = loadJobs(db)
  expect(await downloadResponse.json()).toEqual({ jobId: job!.id, movieId: 707 })
  expect(job).toMatchObject({ movieId: 707, seriesId: null, sourceId: null, state: 'downloading', name: MOVIE_FOLDER })
  expect(loadSources(db)).toEqual([])
  // The subtitle file of the video downloads with it, and the sample stays off.
  expect(getPriorities(qbittorrent.entries.get(MOVIE_TORRENT.infoHash))).toEqual({
    [MOVIE_VIDEO]: 1,
    [MOVIE_SUBTITLES]: 1,
    [MOVIE_SAMPLE]: 0,
  })
})

test('a movie candidate downloads through its preview, and its Russian subtitle file raises the level of the job', async () => {
  const row = createRow('rutracker', MOVIE_ENGLISH_2160)
  const provider: Provider = {
    name: 'rutracker',
    capabilities: ['titleSearch', 'torrentDownload'],
    searchTitle: failTheCase,
    getTorrent: () => Promise.resolve({ torrentBytes: new Uint8Array([1]), torrent: MOVIE_TORRENT, downloadUrl: row.downloadUrl! }),
  }
  const qbittorrent = createInventedQbittorrent({ [MOVIE_TORRENT.infoHash]: MOVIE_TORRENT.files })
  const { db, app } = createMovieApp([provider], { qbittorrent: qbittorrent.client })
  saveMovieFollowing(db, 707, '2026-10-01T00:00:00+00:00')
  const found = { ...row, downloadUrl: row.downloadUrl!, anidbId: null, episodes: [], proposedSeasonNumber: null }
  const facts: ReleaseFacts = {
    subtitleLevel: { value: 'englishOnly', state: 'assumed', origin: 'rutracker tag Sub (Eng)' },
    hasOriginalAudio: { value: true, state: 'assumed', origin: 'rutracker tag Sub (Eng)' },
    resolution: { value: 2160, state: 'assumed', origin: 'rutracker title' },
    ripKind: 'WEB-DL',
    isDiscImage: false,
    isRaw: false,
    group: null,
    editionWords: [],
  }
  saveFoundReleases(db, { itemKind: 'movie', itemId: 707 }, [{ ...found, facts }], {
    foundAt: '2026-10-12T08:00:00+00:00',
    isFromAddSearch: false,
  })
  const [candidate] = loadCandidates(db, { itemKind: 'movie', itemId: 707 })

  const previewResponse = await postJson(app, '/api/preview/movie', { movieId: 707, input: { kind: 'candidate', id: candidate!.id } })
  const preview = (await previewResponse.json()) as MoviePreviewAnswer
  const paths = preview.files.filter((file) => file.isSelected).map((file) => file.name)
  const downloadResponse = await postJson(app, '/api/download/movie', { movieId: 707, infoHash: preview.infoHash, paths })

  expect(downloadResponse.status).toBe(200)
  expect(paths).toEqual([MOVIE_VIDEO])
  // The title of the candidate says English only, and the torrent has a Russian subtitle file.
  expect(loadJobs(db)).toMatchObject([{ movieId: 707, infoHash: MOVIE_TORRENT.infoHash, subtitleLevel: 'knownRussian' }])
})

test('the preview of a candidate that the movie does not have is refused', async () => {
  const { app } = createMovieApp([])

  const response = await postJson(app, '/api/preview/movie', { movieId: 707, input: { kind: 'candidate', id: 5 } })

  expect(response.status).toBe(404)
  expect(await response.json()).toEqual({
    error: 'The movie has no candidate with the id 5. Reload the page and try again.',
  })
})

test('a movie download is refused and starts nothing unless it selects one video file that is not an extra', async () => {
  const secondMovie = `${MOVIE_FOLDER}/Quiet Orbit Returns 2028 1080p.mkv`
  const files = [...MOVIE_TORRENT.files, { name: secondMovie, size: 4000000000 }]
  const kept = { torrentBytes: null, files, releaseName: MOVIE_FOLDER, topicUrl: null, downloadUrl: null, anidbId: null }
  const keptPreviews = new Map([[MOVIE_TORRENT.infoHash, kept]])
  const db = openTestDatabase()
  // The request is refused before the start, so qBittorrent fails the case.
  const { services } = createServices({ radarr: { getMovie: () => Promise.resolve(MOVIE) } })
  const download = (paths: string[]) =>
    startMovieJob(db, services, services.radarr!, { movieId: 707, infoHash: MOVIE_TORRENT.infoHash, paths }, keptPreviews, 'owner')

  await expect(download([])).rejects.toThrow('Select one video file of the movie, then download again.')
  await expect(download([MOVIE_VIDEO, secondMovie])).rejects.toThrow('Select one video file of the movie, then download again.')
  await expect(download([MOVIE_SAMPLE])).rejects.toThrow(
    'The download did not start. Quiet Orbit sample.mkv is an extra, such as a sample or a trailer.',
  )
  await expect(download([MOVIE_SUBTITLES])).rejects.toThrow(
    'The download did not start. Quiet Orbit 2026 1080p.rus.srt is not a video file. Preview the torrent again.',
  )
  expect(loadJobs(db)).toEqual([])
  expect(keptPreviews.has(MOVIE_TORRENT.infoHash)).toBe(true)
})

/** A real clock would make the case wait 20 seconds for the deadline of the file lists. */
function createFakeClock() {
  let time = 0
  const timers: { dueTime: number; resolve: () => void }[] = []
  return {
    wait: (milliseconds: number) =>
      new Promise<void>((resolve) => {
        timers.push({ dueTime: time + milliseconds, resolve })
      }),
    moveBy(milliseconds: number) {
      time += milliseconds
      for (const timer of timers.filter((item) => item.dueTime <= time)) timer.resolve()
    },
  }
}

function createTorrent(names: readonly string[]): Torrent {
  const files = names.map((name) => ({ name, size: name.endsWith('.mkv') ? 1_000_000_000 : 40_000 }))
  return { infoHash: 'c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00', name: 'Moonlit Harbor', comment: '', files }
}

const RUSSIAN_SUBTITLES_TORRENT = createTorrent([
  'Moonlit Harbor/Moonlit.Harbor.S02E02.mkv',
  'Moonlit Harbor/Moonlit.Harbor.S02E03.mkv',
  'Moonlit Harbor/Moonlit.Harbor.S02E03.rus.srt',
])

function fetchTorrent(torrent: Torrent) {
  return Promise.resolve({ torrentBytes: new Uint8Array([1]), torrent, downloadUrl: 'http://jackett:9117/dl/' })
}

async function letReadsRun() {
  for (let step = 0; step < 20; step += 1) await Bun.sleep(0)
}

test('the search reads 4 file lists at one time and shows its rows at the deadline of 20 seconds', async () => {
  const clock = createFakeClock()
  const rows = [6, 5, 4, 3, 2, 1].map((seeders) => ({ ...createRow('rutracker', RUTRACKER_1080), seeders }))
  const slowUrl = rows[1]!.downloadUrl
  let runningCount = 0
  let mostRunning = 0
  const rutracker = createFixtureProvider('rutracker', answerWith(rows), async (request) => {
    runningCount += 1
    mostRunning = Math.max(mostRunning, runningCount)
    // This read takes 30 seconds.
    if (request.url === slowUrl) await clock.wait(30 * 1000)
    else await Bun.sleep(0)
    runningCount -= 1
    return fetchTorrent(RUSSIAN_SUBTITLES_TORRENT)
  })
  const app = createSearchApp([rutracker.provider], { time: NOW }, clock.wait)
  const searchNumber = await startSearch(app)
  await letReadsRun()

  expect((await getProgress(app, searchNumber)).result).toBeNull()
  expect(rutracker.torrentRequests).toHaveLength(6)

  clock.moveBy(DETECTION_DEADLINE_MILLISECONDS - 1)
  await letReadsRun()
  expect((await getProgress(app, searchNumber)).result).toBeNull()

  clock.moveBy(1)
  const { result } = await waitForResult(app, searchNumber)

  expect(mostRunning).toBe(4)
  const states = result.releases.map((release) => [release.seeders, release.facts.subtitleLevel.state])
  // The file lists and the titles cover the same episodes, so the order of the seeders stays.
  expect(states).toEqual([
    [6, 'detected'],
    [5, 'assumed'],
    [4, 'detected'],
    [3, 'detected'],
    [2, 'detected'],
    [1, 'detected'],
  ])
})

test('only the first 20 rows get detected values, and the later rows keep their place', async () => {
  const englishOnly = `${NAME} / Сезон: 2 / Серии: 1-3 из 8 [2020, драма, WEB-DL 1080p] Sub (Eng)`
  const rows = Array.from({ length: 22 }, (_, index) => ({ ...createRow('rutracker', englishOnly), seeders: 100 - index }))
  const rutracker = createFixtureProvider('rutracker', answerWith(rows), () => fetchTorrent(RUSSIAN_SUBTITLES_TORRENT))

  const { result } = await search(createSearchApp([rutracker.provider]))

  expect(rutracker.torrentRequests).toHaveLength(20)
  expect(result.releases.map((release) => release.seeders)).toEqual(rows.map((row) => row.seeders))
  expect(result.releases.slice(0, 20).every((release) => release.facts.subtitleLevel.state === 'detected')).toBe(true)
  expect(result.releases.slice(20).map((release) => release.facts.subtitleLevel)).toEqual([
    { value: 'englishOnly', state: 'assumed', origin: 'rutracker tag Sub (Eng)' },
    { value: 'englishOnly', state: 'assumed', origin: 'rutracker tag Sub (Eng)' },
  ])
})

test('a row of a release with the files of S02 and S03 lists both seasons after detection', async () => {
  const torrent = createTorrent(['Moonlit Harbor/Moonlit.Harbor.S02E03.mkv', 'Moonlit Harbor/Moonlit.Harbor.S03E01.mkv'])
  const rutracker = createFixtureProvider('rutracker', answerWith([createRow('rutracker', RUTRACKER_1080)]), () =>
    fetchTorrent(torrent),
  )

  const { result } = await search(createSearchApp([rutracker.provider]))

  expect(result.releases[0]).toMatchObject({
    coveredSeasons: { value: [2, 3], state: 'detected', origin: null },
    coveredCodes: ['S02E03'],
  })
})

test('a second search of the season inside the lifetime of a provider read reads no file list again', async () => {
  const rutracker = createFixtureProvider('rutracker', answerWith([createRow('rutracker', RUTRACKER_1080)]), () =>
    fetchTorrent(RUSSIAN_SUBTITLES_TORRENT),
  )
  const app = createSearchApp([rutracker.provider])

  await search(app)
  const { result } = await search(app)

  expect(rutracker.torrentRequests).toHaveLength(1)
  expect(result.releases[0]!.facts.subtitleLevel.state).toBe('detected')
})

test('a search downloads no kinozal torrent, and the preview of a kinozal row gives its detected values', async () => {
  const kinozal = createFixtureProvider('kinozal', answerWith([createRow('kinozal', KINOZAL_720)]), () =>
    fetchTorrent(RUSSIAN_SUBTITLES_TORRENT),
  )
  const app = createSearchApp([kinozal.provider])

  const { result } = await search(app)

  expect(kinozal.torrentRequests).toEqual([])
  expect(result.releases[0]!.facts.subtitleLevel.state).toBe('assumed')

  const [release] = result.releases
  const response = await postJson(app, '/api/preview', { seriesId: 101, input: { kind: 'searchResult', id: release!.id } })
  const preview = (await response.json()) as PreviewAnswer

  expect(preview.searchRelease).toEqual({
    ...release!,
    facts: { ...release!.facts, subtitleLevel: { value: 'knownRussian', state: 'detected', origin: null } },
    coveredSeasons: { value: [2], state: 'detected', origin: null },
  })
})
