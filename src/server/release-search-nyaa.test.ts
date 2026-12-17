import { expect, test } from 'bun:test'
import { createEpisode } from '../shared/episodes.fixture'
import { FIXTURE_LISTS, TVDB_IDS } from './anime-lists.fixture'
import { buildMovieSearchItem, buildSeriesSearchItem, createReleaseSearches, getDetectedRelease } from './release-search'
import type { AnimeSeason } from './anime-seasons'
import { EMPTY_ANIME_LISTS, buildAnimeLists } from './anime-lists'
import { createApp, createServiceReleaseSearches } from './app'
import { openTestDatabase } from './db.fixture'
import { OwnerError } from './errors'
import type { NetworkCalls } from './providers/jackett'
import { createNyaaProvider } from './providers/nyaa'
import {
  DAN_DA_DAN_SEASON_2_ANIDB_ID,
  LIST_TEXT,
  LIST_TITLES,
  LIVE_MOVIE_LIST_TEXT,
  RECORD_IDS,
  RSS_TEXT,
  RSS_TITLES,
  TRACK_LIST_TEXTS,
  YOUR_NAME_ANIDB_ID,
} from './providers/nyaa.fixture'
import type { ReleaseRow } from './providers/provider'
import { createProviderRegistry } from './providers/registry'
import type { KeptRelease, ReleaseAnswer, SearchProgressAnswer } from './release-search'
import { createInventedQbittorrent, createServices, failTheCase, getPriorities } from './services.fixture'
import { getRequestNumbering } from '../shared/download-request'
import { loadCandidates } from './candidates'
import { loadJobs, saveFollowing, saveNewSource } from './db'
import { createNewSource } from './sources.fixture'
import { parseJob } from './jobs'
import type { PreviewAnswer } from './preview'
import type { QbittorrentClient } from './qbittorrent'
import { parseTorrent } from './torrent'

const NOW = new Date('2026-10-13T08:00:00Z')
const EPISODES = [createEpisode(1, 1, { hasFile: true }), createEpisode(2, 1), createEpisode(2, 2), createEpisode(2, 3)]
const TRACK_LISTS: Record<number, string> = {
  [RECORD_IDS.judas]: TRACK_LIST_TEXTS.fullRussian,
  [RECORD_IDS.subsPlease3]: TRACK_LIST_TEXTS.notRead,
  [RECORD_IDS.rawGroup]: TRACK_LIST_TEXTS.notRead,
  [RECORD_IDS.otherName]: TRACK_LIST_TEXTS.englishOnly,
}

type Answer = (url: URL) => Promise<string>

/** No test calls the nyaa index or nyaa. The calls keep each requested address and answer with the text of the case. */
function createCalls(answer: Answer) {
  const urls: URL[] = []
  const calls: NetworkCalls = {
    getText: (url) => {
      urls.push(new URL(url))
      return answer(new URL(url))
    },
    getFile: failTheCase,
  }
  const getTrackListIds = () => urls.filter((url) => url.searchParams.has('show')).map((url) => Number(url.searchParams.get('id')))
  return { calls, urls, getTrackListIds }
}

function answerFromFixtures(listText: string | Error = LIST_TEXT): Answer {
  return (url) => {
    if (url.host === 'nyaa.si') return Promise.resolve(RSS_TEXT)
    if (url.searchParams.has('aid')) return listText instanceof Error ? Promise.reject(listText) : Promise.resolve(listText)
    const text = TRACK_LISTS[Number(url.searchParams.get('id'))]
    return text === undefined ? Promise.reject(new Error('The case has no track list for this id.')) : Promise.resolve(text)
  }
}

/** Dan Da Dan has the anime seasons 990311 and 990312 in the fixture lists. The second one is the TVDB season 2. */
function createSearchApp(
  calls: NetworkCalls,
  tvdbId: number | null = TVDB_IDS.danDaDan,
  qbittorrent?: Partial<QbittorrentClient>,
) {
  const db = openTestDatabase()
  const { services } = createServices({
    sonarr: {
      getSeriesDetails: () => Promise.resolve({ title: 'Dan Da Dan', alternateTitles: [], genres: ['Anime'], year: 2024, tvdbId }),
      getEpisodes: () => Promise.resolve(EPISODES),
      getEpisodeFiles: () => Promise.resolve([]),
      getTitles: () => Promise.resolve(['Dan Da Dan']),
      getTitlesAndStatus: () => Promise.resolve({ titles: ['Dan Da Dan'], status: 'continuing', tvdbId }),
      parse: () => Promise.resolve(null),
    },
    ...(qbittorrent === undefined ? {} : { qbittorrent }),
    providers: createProviderRegistry([createNyaaProvider(calls)], failTheCase),
    getAnimeLists: () => FIXTURE_LISTS,
    now: () => NOW,
    // The deadline of the detection never comes.
    wait: () => new Promise(() => {}),
  })
  const app = createApp({
    db,
    services,
    checkIntervalMinutes: 15,
    releaseSearches: createServiceReleaseSearches(db, services),
  })
  return Object.assign(app, { db })
}

type SearchApp = ReturnType<typeof createSearchApp>

async function search(app: SearchApp, isFresh = false) {
  const response = await app.request('/api/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ seriesId: 101, seasonNumber: 2, isFresh }),
  })
  const { searchNumber } = (await response.json()) as { searchNumber: number }
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const progress = (await (await app.request(`/api/search/${searchNumber}`)).json()) as SearchProgressAnswer
    if (progress.result !== null) return { ...progress, searchNumber, result: progress.result }
    await Bun.sleep(0)
  }
  throw new Error('The search did not end.')
}

function postJson(app: SearchApp, path: string, body: unknown) {
  const headers = { 'Content-Type': 'application/json' }
  return app.request(path, { method: 'POST', headers, body: JSON.stringify(body) })
}

function findRelease(releases: readonly ReleaseAnswer[], title: string): ReleaseAnswer {
  const release = releases.find((item) => item.title === title)
  if (release === undefined) throw new Error(`The search has no release "${title}".`)
  return release
}

const UNSEEN = { value: 'unseen', state: 'unknown', origin: null } as const

test('a search of an anime season with an AniDB id reads the nyaa list and the track lists of its rows', async () => {
  const { calls, urls } = createCalls(answerFromFixtures())

  const { providers, result } = await search(createSearchApp(calls))

  expect(urls.filter((url) => url.searchParams.has('aid')).map((url) => url.searchParams.get('aid'))).toEqual([
    String(DAN_DA_DAN_SEASON_2_ANIDB_ID),
  ])
  expect(urls.some((url) => url.host === 'nyaa.si')).toBe(false)
  expect(providers).toEqual([{ provider: 'nyaa', state: 'done', count: 4 }])
  expect(findRelease(result.releases, LIST_TITLES.judas).facts.subtitleLevel).toEqual({
    value: 'knownRussian',
    state: 'detected',
    origin: null,
  })
  expect(findRelease(result.releases, LIST_TITLES.otherName).facts.subtitleLevel.value).toBe('englishOnly')
  expect(result.releases[0]!.title).toBe(LIST_TITLES.judas)
})

test('three releases of one group for one season form one row that covers the three episodes', async () => {
  const { result } = await search(createSearchApp(createCalls(answerFromFixtures()).calls))

  const subsPlease = result.releases.filter((release) => release.title.startsWith('[SubsPlease]'))
  expect(subsPlease).toHaveLength(1)
  expect(subsPlease[0]).toMatchObject({
    title: LIST_TITLES.subsPlease3,
    coveredCodes: ['S02E01', 'S02E02', 'S02E03'],
    coveredSeasons: { value: [2], state: 'assumed', origin: 'nyaa title' },
  })
})

function createSingleFileTorrent(name: string): Uint8Array {
  return new TextEncoder().encode(`d4:infod6:lengthi1406977096e4:name${name.length}:${name}ee`)
}

const JOINED_TITLES = [LIST_TITLES.subsPlease1, LIST_TITLES.subsPlease2, LIST_TITLES.subsPlease3]
const JOINED_URLS = JOINED_TITLES.map((_title, index) => `https://nyaa.si/download/219000${index + 1}.torrent`)
const JOINED_INFO_HASHES = JOINED_TITLES.map((title) => parseTorrent(createSingleFileTorrent(title)).infoHash)

/** Searches the nyaa releases. Each download link of the joined row gives a torrent with the file of one episode. */
async function searchJoinedRow() {
  const bytesByUrl = new Map(JOINED_URLS.map((url, index) => [url, createSingleFileTorrent(JOINED_TITLES[index]!)]))
  const qbittorrent = createInventedQbittorrent(
    Object.fromEntries(JOINED_TITLES.map((title, index) => [JOINED_INFO_HASHES[index]!, [{ name: title, size: 1406977096 }]])),
  )
  const getFile = (url: string) => Promise.resolve(bytesByUrl.get(url) ?? failTheCase())
  const calls = { ...createCalls(answerFromFixtures()).calls, getFile }
  const app = createSearchApp(calls, TVDB_IDS.danDaDan, qbittorrent.client)
  const { searchNumber, result } = await search(app)
  const row = findRelease(result.releases, LIST_TITLES.subsPlease3)
  return { app, qbittorrent, searchNumber, row }
}

/** Previews the input and downloads the files that the preview selects. */
async function previewAndDownload(app: SearchApp, input: { kind: 'searchResult' | 'candidate'; id: number }) {
  const previewResponse = await postJson(app, '/api/preview', { seriesId: 101, input })
  const preview = (await previewResponse.json()) as PreviewAnswer
  const files = preview.files.flatMap(({ path, video }) =>
    video?.code == null ? [] : [{ path, code: video.code, isSelected: video.isSelected, isMadeByHand: false }],
  )
  const downloadResponse = await postJson(app, '/api/download', {
    seriesId: 101,
    infoHash: preview.infoHash,
    numbering: getRequestNumbering(preview),
    isFollowOn: false,
    isNumberingUsed: false,
    files,
  })
  return { previewStatus: previewResponse.status, preview, files, downloadStatus: downloadResponse.status }
}

function getJobTorrents(app: SearchApp) {
  return loadJobs(app.db)
    .map(parseJob)
    .map((job) => ({ infoHash: job.infoHash, name: job.name, codes: job.codes, sourceId: job.sourceId }))
}

const ONE_JOB_FOR_EACH_TORRENT = JOINED_TITLES.map((title, index) => ({
  infoHash: JOINED_INFO_HASHES[index]!,
  name: title,
  codes: [`S02E0${index + 1}`],
  sourceId: null,
}))

test('a joined row of three torrents previews the files of all three and downloads each torrent as one job', async () => {
  const { app, qbittorrent, row } = await searchJoinedRow()

  const { previewStatus, preview, files, downloadStatus } = await previewAndDownload(app, { kind: 'searchResult', id: row.id })

  expect(previewStatus).toBe(200)
  expect(files).toEqual(
    JOINED_TITLES.map((title, index) => ({ path: title, code: `S02E0${index + 1}`, isSelected: true, isMadeByHand: false })),
  )
  expect(preview.topicUrl).toBe(row.topicUrl)
  expect(preview.canBeFollowed).toBe(false)
  expect(downloadStatus).toBe(200)
  expect(getJobTorrents(app)).toEqual(ONE_JOB_FOR_EACH_TORRENT)
  expect(JOINED_INFO_HASHES.map((infoHash) => getPriorities(qbittorrent.entries.get(infoHash)))).toEqual(
    JOINED_TITLES.map((title) => ({ [title]: 1 })),
  )
})

test('a joined row downloads each torrent as one job when a source has the info hash of the last torrent', async () => {
  const { app, row } = await searchJoinedRow()
  const lastUrl = JOINED_URLS.at(-1)!
  const handSource = { topicUrl: null, topicKey: null, downloadUrl: lastUrl, infoHash: JOINED_INFO_HASHES.at(-1)! }
  saveFollowing(app.db, 101, '2026-10-12T08:00:00+00:00')
  saveNewSource(app.db, createNewSource(handSource), [], null)

  const { preview, downloadStatus } = await previewAndDownload(app, { kind: 'searchResult', id: row.id })

  expect(preview.sourceId).toBeNull()
  expect(downloadStatus).toBe(200)
  expect(getJobTorrents(app)).toEqual(ONE_JOB_FOR_EACH_TORRENT)
})

test('a candidate from a joined row downloads each torrent as one job', async () => {
  const { app, searchNumber } = await searchJoinedRow()
  saveFollowing(app.db, 101, '2026-10-12T08:00:00+00:00')
  await postJson(app, '/api/candidates/search', { searchNumber, isFromAddSearch: true })
  const candidate = loadCandidates(app.db, { itemKind: 'series', itemId: 101 }).find(
    (item) => item.title === LIST_TITLES.subsPlease3,
  )!

  const { files, downloadStatus } = await previewAndDownload(app, { kind: 'candidate', id: candidate.id })

  expect(files.map((file) => file.code)).toEqual(['S02E01', 'S02E02', 'S02E03'])
  expect(downloadStatus).toBe(200)
  expect(getJobTorrents(app)).toEqual(ONE_JOB_FOR_EACH_TORRENT)
})

test('a release without a track list is unseen and is asked again, and a release with a track list is not', async () => {
  const { calls, getTrackListIds } = createCalls(answerFromFixtures())
  const app = createSearchApp(calls)

  const first = await search(app)
  await search(app)

  expect(findRelease(first.result.releases, LIST_TITLES.subsPlease3).facts.subtitleLevel).toEqual(UNSEEN)
  const reads = getTrackListIds()
  expect(reads.filter((id) => id === RECORD_IDS.subsPlease3)).toHaveLength(2)
  expect(reads.filter((id) => id === RECORD_IDS.judas)).toHaveLength(1)
})

test('a raw release without a track list is unseen and breaks a release rule', async () => {
  const { result } = await search(createSearchApp(createCalls(answerFromFixtures()).calls))

  const raw = findRelease(result.releases, LIST_TITLES.rawGroup)
  expect(raw.facts.subtitleLevel).toEqual(UNSEEN)
  expect(raw.brokenRule).toBe('The release is raw and has no subtitles.')
  expect(result.releases.at(-1)!.title).toBe(LIST_TITLES.rawGroup)
})

test('a row that the search by AniDB id found does not break "Title does not match" with another title', async () => {
  const { result } = await search(createSearchApp(createCalls(answerFromFixtures()).calls))

  expect(result.searchTitles).not.toContain('Dandadan Season 2')
  expect(findRelease(result.releases, LIST_TITLES.otherName).brokenRule).toBeNull()
})

test('a failed list read gives RSS rows at the level unseen, and the status of nyaa names the failure', async () => {
  const failure = new OwnerError('feed.animetosho.net answered with the status 503. Try the search again later.')
  const { calls, getTrackListIds } = createCalls(answerFromFixtures(failure))

  const { providers, result } = await search(createSearchApp(calls))

  expect(providers).toEqual([
    {
      provider: 'nyaa',
      state: 'done',
      count: 2,
      errorText: `The list by AniDB id failed, so the search read the RSS feed by title. ${failure.message}`,
    },
  ])
  expect(result.releases.map((release) => release.title).sort()).toEqual([RSS_TITLES.dkb, RSS_TITLES.erai])
  expect(result.releases.map((release) => release.facts.subtitleLevel)).toEqual([UNSEEN, UNSEEN])
  expect(getTrackListIds()).toEqual([])
})

test('an anime without an AniDB id reads the RSS feed, reports no failure and gets no level other than unseen', async () => {
  const { calls, urls } = createCalls(answerFromFixtures())

  const { providers, result } = await search(createSearchApp(calls, null))

  expect(providers).toEqual([{ provider: 'nyaa', state: 'done', count: 2 }])
  expect(urls.map((url) => url.host)).toEqual(['nyaa.si'])
  expect(result.releases.every((release) => release.facts.subtitleLevel.value === 'unseen')).toBe(true)
})

test('the search reads the track lists of the first 20 rows 4 at a time, and row 21 gets no track list read', async () => {
  const records = Array.from({ length: 21 }, (_, index) => ({
    id: 910000 + index,
    title: `[Group${index + 1}] Dan Da Dan - 03 (1080p).mkv`,
    nyaa_id: 2200000 + index,
    seeders: 100 - index,
  }))
  let runningCount = 0
  let mostRunning = 0
  const { calls, getTrackListIds } = createCalls(async (url) => {
    if (url.searchParams.has('aid')) return JSON.stringify(records)
    runningCount += 1
    mostRunning = Math.max(mostRunning, runningCount)
    await Bun.sleep(0)
    runningCount -= 1
    return TRACK_LIST_TEXTS.englishOnly
  })

  const { result } = await search(createSearchApp(calls))

  expect(mostRunning).toBe(4)
  expect(getTrackListIds().sort()).toEqual(records.slice(0, 20).map((record) => record.id))
  expect(result.releases.at(-1)).toMatchObject({ seeders: 80, facts: { subtitleLevel: UNSEEN } })
})

test('a preview of a row that the search by AniDB id found maps its files through the anime season of that id', () => {
  const item = buildSeriesSearchItem({
    seriesId: 101,
    seasonNumber: 2,
    details: { title: 'Dan Da Dan', alternateTitles: [], genres: ['Anime'], year: 2024, tvdbId: TVDB_IDS.danDaDan },
    episodes: [...EPISODES, createEpisode(1, 3, { hasFile: true })],
    episodeFiles: [],
    jobs: [],
    now: NOW,
    animeLists: FIXTURE_LISTS,
    ownerTitles: [],
  })
  const kept: KeptRelease = {
    id: 1,
    item,
    row: {
      provider: 'nyaa',
      title: LIST_TITLES.subsPlease3,
      topicUrl: 'https://nyaa.si/view/2190003',
      topicKey: null,
      downloadUrl: 'https://nyaa.si/download/2190003.torrent',
      seeders: 20,
      size: 1406977096,
      category: null,
      forumId: null,
      infoHash: null,
      anidbId: DAN_DA_DAN_SEASON_2_ANIDB_ID,
    },
  }

  const release = getDetectedRelease(kept, [{ name: LIST_TITLES.subsPlease3, size: 1406977096 }])

  expect(release.coveredCodes).toEqual(['S02E03'])
  expect(release.coveredSeasons).toEqual({ value: [2], state: 'detected', origin: null })
})

test('a failed list read and a failed RSS read give a failed status that names both failures', async () => {
  const listFailure = new OwnerError('feed.animetosho.net answered with the status 503. Try the search again later.')
  const rssFailure = new OwnerError('nyaa.si answered with the status 502. Try the search again later.')
  const { calls } = createCalls((url) => Promise.reject(url.host === 'nyaa.si' ? rssFailure : listFailure))

  const { providers } = await search(createSearchApp(calls))

  expect(providers).toEqual([
    {
      provider: 'nyaa',
      state: 'failed',
      errorText: `The list by AniDB id failed: ${listFailure.message} The RSS feed by title also failed: ${rssFailure.message}`,
    },
  ])
})

function createAbsoluteSeason(anidbId: number, episodeOffset: number): AnimeSeason {
  return { anidbId, malId: null, tvdbId: 1, tvdbSeason: 'absolute', episodeOffset, romajiName: null, mappings: [] }
}

test('the search reads the anime season of the searched season, then the absolute ones that hold the missing episodes', async () => {
  const searchedIds: number[] = []
  const searches = createReleaseSearches({
    providers: [
      {
        name: 'nyaa',
        capabilities: ['idSearch', 'titleSearch', 'torrentDownload'],
        searchTitle: () => Promise.resolve([]),
        searchById: (anidbId) => {
          searchedIds.push(anidbId)
          return Promise.resolve([])
        },
        getTorrent: failTheCase,
      },
    ],
    now: () => NOW,
    secrets: [],
    firstId: 1,
    wait: () => new Promise(() => {}),
    writeWarning: failTheCase,
  })
  const item = buildSeriesSearchItem({
    seriesId: 101,
    seasonNumber: 2,
    details: { title: 'Long Anime', alternateTitles: [], genres: ['Anime'], year: 2020, tvdbId: null },
    episodes: [
      createEpisode(2, 1, { absoluteEpisodeNumber: 3, hasFile: true }),
      createEpisode(2, 2, { absoluteEpisodeNumber: 4 }),
      createEpisode(2, 3, { absoluteEpisodeNumber: 5 }),
    ],
    episodeFiles: [],
    jobs: [],
    now: NOW,
    animeLists: EMPTY_ANIME_LISTS,
    ownerTitles: [],
  })
  // The anime season 504 holds the absolute episode 5. The anime season 505 starts after the last missing episode.
  const animeSeasons = [
    ...[501, 502, 503].map((anidbId, index) => createAbsoluteSeason(anidbId, index)),
    createAbsoluteSeason(504, 4),
    createAbsoluteSeason(505, 6),
    { ...createAbsoluteSeason(600, 0), tvdbSeason: 2 },
  ]

  const searchNumber = searches.start({ ...item, isAnime: true, animeSeasons }, false)
  while (searches.getProgress(searchNumber).result === null) await Bun.sleep(0)

  expect(searchedIds).toEqual([600, 504, 503])
})

test('the search of an anime movie gets its AniDB id from the Fribb list by the TMDB id and reads its nyaa records', async () => {
  const { calls, urls } = createCalls((url) =>
    url.searchParams.has('aid')
      ? Promise.resolve(LIVE_MOVIE_LIST_TEXT)
      : Promise.reject(new Error('The case has no track list for this id.')),
  )
  const searches = createReleaseSearches({
    providers: [createNyaaProvider(calls)],
    now: () => NOW,
    secrets: [],
    firstId: 1,
    wait: () => new Promise(() => {}),
    writeWarning: () => {},
  })
  const movie = { id: 707, title: 'Your Name.', alternateTitles: [], year: 2016, file: null, tmdbId: 990611, imdbId: null }
  const item = buildMovieSearchItem(movie, [], FIXTURE_LISTS)

  const searchNumber = searches.start(item, false)
  while (searches.getProgress(searchNumber).result === null) await Bun.sleep(0)

  expect(item.anidbId).toBe(YOUR_NAME_ANIDB_ID)
  expect(urls.filter((url) => url.searchParams.has('aid')).map((url) => url.searchParams.get('aid'))).toEqual(['990601'])
  const releases = searches.getProgress(searchNumber).result!.releases
  expect(releases.every((release) => release.brokenRule === null)).toBe(true)
  expect(releases.map((release) => release.title).toSorted()).toEqual([
    '[BlackRabbit] Your Name. (2016) [Bluray-2160p][Opus 5.1][Dual Audio][AV1]',
    '[BlackRose] Your Name. (2016) (BD 1080p H.264 10-bit Opus) [Dual-Audio] | Kimi no Na wa.',
    '[BlackRose] Your Name. (2016) (BD 1080p HEVC 10-bit Opus) [Dual-Audio] | Kimi no Na wa.',
  ])
})
