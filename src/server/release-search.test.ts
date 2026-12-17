import { expect, test } from 'bun:test'
import { EMPTY_ANIME_LISTS } from './anime-lists'
import { FIXTURE_LISTS, TVDB_IDS } from './anime-lists.fixture'
import { createEpisode } from '../shared/episodes.fixture'
import type { Episode } from '../shared/episodes'
import { createJob } from './jobs.fixture'
import { parseJob } from './jobs'
import { getSearchQueries } from './providers/provider'
import type { ReleaseRow } from './providers/provider'
import {
  buildMovieSearchItem,
  buildReleases,
  buildSeriesSearchItem,
  buildWithRussianTitle,
  createKeptReleaseStore,
  dropRepeatedRows,
  getCoveredEpisodes,
  getMissingEpisodes,
  getReleaseInput,
  releaseSearchRequestSchema,
} from './release-search'
import type { KeptRelease } from './release-search'

const NOW = new Date('2026-10-13T08:00:00Z')
const DOWNLOAD_URL = 'http://jackett:9117/dl/rutracker/?jackett_apikey=invented-jackett-key&path=aW52ZW50ZWQ'
const MAGNET_URL = 'magnet:?xt=urn:btih:6df940d4d7a9b2ee26f994fb5a2ada787be46b5c&dn=Moonlit+Harbor+S02'

/**
 * Season 1 has two episodes with files. In season 2, episode 1 has a file, episodes 2 and 3 are missing, and
 * episode 4 airs after the time of the tests.
 */
const EPISODES = [
  createEpisode(1, 1, { absoluteEpisodeNumber: 1, hasFile: true }),
  createEpisode(1, 2, { absoluteEpisodeNumber: 2, hasFile: true }),
  createEpisode(2, 1, { absoluteEpisodeNumber: 3, hasFile: true }),
  createEpisode(2, 3, { absoluteEpisodeNumber: 5 }),
  createEpisode(2, 2, { absoluteEpisodeNumber: 4 }),
  createEpisode(2, 4, { absoluteEpisodeNumber: 6, airDateUtc: '2026-10-20T15:00:00Z' }),
]

const DETAILS = { title: 'Moonlit Harbor', alternateTitles: ['Лунная гавань'], genres: ['Drama'], year: 2020, tvdbId: null }

function createItem(fields: { releaseGroups?: string[] } = {}) {
  const episodeFiles = (fields.releaseGroups ?? []).map((releaseGroup, index) => ({
    id: 9000 + index,
    seasonNumber: 2,
    releaseGroup,
    resolution: 1080,
    subtitleLanguages: [],
    sceneName: null,
  }))
  return buildSeriesSearchItem({
    seriesId: 101,
    seasonNumber: 2,
    details: DETAILS,
    episodes: EPISODES,
    episodeFiles,
    jobs: [],
    now: NOW,
    animeLists: EMPTY_ANIME_LISTS,
    ownerTitles: [],
  })
}

function createRow(title: string, fields: Partial<ReleaseRow> = {}): ReleaseRow {
  return {
    provider: 'rutracker',
    title,
    topicUrl: null,
    topicKey: null,
    downloadUrl: `${DOWNLOAD_URL}&title=${encodeURIComponent(title)}`,
    seeders: 10,
    size: 4325462000,
    category: null,
    forumId: null,
    infoHash: null,
    ...fields,
  }
}

const RUSSIAN_1080 = 'Лунная гавань / Moonlit Harbor / Сезон: 2 / Серии: 1-3 из 8 [2020, драма, WEB-DL 1080p] Sub (Rus, Eng)'

test('a release search needs a series, a season and the fresh flag, and season 0 is a season', () => {
  const specials = { seriesId: 101, seasonNumber: 0, isFresh: false }
  expect(releaseSearchRequestSchema.parse(specials)).toEqual(specials)
  expect(releaseSearchRequestSchema.safeParse({ seriesId: 101, isFresh: false }).success).toBe(false)
  expect(releaseSearchRequestSchema.safeParse({ seriesId: 101, seasonNumber: 2 }).success).toBe(false)
  expect(releaseSearchRequestSchema.safeParse({ seriesId: '101', seasonNumber: 2, isFresh: false }).success).toBe(false)
  expect(releaseSearchRequestSchema.safeParse({ seriesId: 101, seasonNumber: -1, isFresh: false }).success).toBe(false)
  expect(releaseSearchRequestSchema.safeParse({ seriesId: 101, seasonNumber: 1.5, isFresh: false }).success).toBe(false)
})

test('the missing episodes of a season are its episodes with the status missing, sorted by number', () => {
  const episodes = [
    createEpisode(3, 10),
    createEpisode(3, 9),
    createEpisode(3, 1, { hasFile: true }),
    createEpisode(3, 2, { monitored: false }),
    createEpisode(3, 11, { airDateUtc: '2026-10-20T15:00:00Z' }),
    createEpisode(3, 12, { airDateUtc: null }),
    // An episode of another season is missing too.
    createEpisode(2, 5),
  ]

  expect(getMissingEpisodes(episodes, 3, [], NOW).map((episode) => episode.episodeNumber)).toEqual([9, 10])
})

test('an episode that a running job covers is left out of the missing episodes', () => {
  const downloading = parseJob(createJob({ state: 'downloading', episodeIds: [2003] }))
  const failed = parseJob(createJob({ id: 2, state: 'failed', episodeIds: [2002] }))

  const missingEpisodes = getMissingEpisodes(EPISODES, 2, [downloading, failed], NOW)

  // S02E03 is monitored, has aired and has no file, and the downloading job covers it.
  expect(missingEpisodes.map((episode) => episode.id)).toEqual([2002])
})

test('the item of a search has the search titles, the years of the series and the library groups of the season', () => {
  const item = createItem({ releaseGroups: ['NTb'] })

  expect(item.searchTitles).toEqual(['Лунная гавань', 'Moonlit Harbor'])
  expect(item.years).toEqual({ first: 2020, last: 2026 })
  expect(item.libraryGroups).toEqual(['NTb'])
  expect(item.isAnime).toBe(false)
  expect(item.missingEpisodes.map((episode) => episode.id)).toEqual([2002, 2003])
})

test('a series with the genre Anime counts as anime', () => {
  const item = buildSeriesSearchItem({
    seriesId: 101,
    seasonNumber: 2,
    details: { ...DETAILS, genres: ['Anime', 'Drama'] },
    episodes: EPISODES,
    episodeFiles: [],
    jobs: [],
    now: NOW,
    animeLists: EMPTY_ANIME_LISTS,
    ownerTitles: [],
  })

  expect(item.isAnime).toBe(true)
})

test('a series that the Fribb list has counts as anime without the genre Anime', () => {
  const item = buildSeriesSearchItem({
    seriesId: 101,
    seasonNumber: 2,
    details: { ...DETAILS, tvdbId: TVDB_IDS.danDaDan },
    episodes: EPISODES,
    episodeFiles: [],
    jobs: [],
    now: NOW,
    animeLists: FIXTURE_LISTS,
    ownerTitles: [],
  })

  expect(item.isAnime).toBe(true)
})

/** The second season of DAN DA DAN is the anime season with the MAL id 990322 and the romaji title 'Dan Da Dan'. */
const DAN_DA_DAN_INPUT = {
  seriesId: 101,
  seasonNumber: 2,
  details: { title: 'Dan Da Dan', alternateTitles: ['ダンダダン', 'Dandadan'], genres: [], year: 2024, tvdbId: TVDB_IDS.danDaDan },
  episodes: [createEpisode(1, 1, { hasFile: true }), createEpisode(2, 1, { hasFile: true }), createEpisode(2, 2)],
  episodeFiles: [],
  jobs: [],
  now: NOW,
  animeLists: FIXTURE_LISTS,
  ownerTitles: [],
}

test('the queries of an anime season are its Russian title, then its romaji title, then the main title', async () => {
  const malIds: number[] = []
  const readRussianTitle = (malId: number) => {
    malIds.push(malId)
    return Promise.resolve('Блич: Тысячелетняя кровавая война')
  }
  const details = { title: 'Bleach', alternateTitles: ['ブリーチ'], genres: [], year: 2004, tvdbId: TVDB_IDS.bleach }

  const item = await buildWithRussianTitle(
    (russianTitle) =>
      buildSeriesSearchItem({ ...DAN_DA_DAN_INPUT, seasonNumber: 17, details, episodes: [createEpisode(17, 27)], russianTitle }),
    readRussianTitle,
  )

  expect(malIds).toEqual([990224])
  expect(getSearchQueries(item.searchTitles)).toEqual([
    'Блич: Тысячелетняя кровавая война',
    'Bleach: Sennen Kessen Hen - Soukoku Tan',
    'Bleach',
  ])
})

test('the romaji title of an anime season is sent without the year of the ScudLee list', () => {
  const item = buildSeriesSearchItem(DAN_DA_DAN_INPUT)

  expect(item.animeMalId).toBe(990322)
  expect(item.searchTitles).toEqual(['Dan Da Dan', 'Dandadan'])
})

test("the owner's search titles of an anime come before its Russian title", async () => {
  const item = await buildWithRussianTitle(
    (russianTitle) => buildSeriesSearchItem({ ...DAN_DA_DAN_INPUT, ownerTitles: ['Dandadan S2'], russianTitle }),
    () => Promise.resolve('Дандадан 2'),
  )

  expect(getSearchQueries(item.searchTitles)).toEqual(['Dandadan S2', 'Дандадан 2', 'Dan Da Dan'])
})

test('the anime titles come from the anime season of the first missing episode, or else from the last anime season', () => {
  const details = { title: 'Bleach', alternateTitles: [], genres: [], year: 2004, tvdbId: TVDB_IDS.bleach }
  const getTitleSeason = (episodes: Episode[]) => {
    const item = buildSeriesSearchItem({ ...DAN_DA_DAN_INPUT, seasonNumber: 17, details, episodes })
    return { malId: item.animeMalId, romajiTitle: item.searchTitles[0] }
  }

  expect(getTitleSeason([createEpisode(17, 27), createEpisode(17, 41)])).toEqual({
    malId: 990224,
    romajiTitle: 'Bleach: Sennen Kessen Hen - Soukoku Tan',
  })
  expect(getTitleSeason([createEpisode(17, 41, { hasFile: true })])).toEqual({
    malId: 990225,
    romajiTitle: 'Bleach: Sennen Kessen Hen - Kashin Tan',
  })
})

test('a series that is not anime makes no read of a Russian title', async () => {
  const item = await buildWithRussianTitle(
    (russianTitle) => buildSeriesSearchItem({ ...DAN_DA_DAN_INPUT, animeLists: EMPTY_ANIME_LISTS, russianTitle }),
    () => Promise.reject(new Error('The case does not expect this read.')),
  )

  expect(item.isAnime).toBe(false)
  expect(item.searchTitles).toEqual(['Dan Da Dan', 'Dandadan'])
})

test('a movie that the Fribb list has by its TMDB id is anime and gets the anime titles', async () => {
  const lookBack = { id: 707, title: 'Look Back', alternateTitles: ['ルックバック'], year: 2024, file: null, tmdbId: 990511, imdbId: null }
  const malIds: number[] = []

  const item = await buildWithRussianTitle(
    (russianTitle) => buildMovieSearchItem(lookBack, [], FIXTURE_LISTS, russianTitle),
    (malId) => {
      malIds.push(malId)
      return Promise.resolve('Взгляд назад')
    },
  )

  expect(item.isAnime).toBe(true)
  expect(malIds).toEqual([990521])
  expect(item.searchTitles).toEqual(['Взгляд назад', 'Look Back'])
})

test('an anime movie without a Russian title from Shikimori keeps its Cyrillic alternate title in the queries', async () => {
  const lookBack = {
    id: 707,
    title: 'Look Back',
    alternateTitles: ['Rukku Bakku', 'Взгляд назад'],
    year: 2024,
    file: null,
    tmdbId: 990511,
    imdbId: null,
  }

  const item = await buildWithRussianTitle(
    (russianTitle) => buildMovieSearchItem(lookBack, [], FIXTURE_LISTS, russianTitle),
    () => Promise.resolve(null),
  )

  expect(item.isAnime).toBe(true)
  expect(getSearchQueries(item.searchTitles)).toEqual(['Взгляд назад', 'Look Back', 'Rukku Bakku'])
})

test('a movie that the Fribb list has by its IMDb id is anime, and every other movie is not', () => {
  const movie = { id: 707, title: 'Look Back', alternateTitles: ['Взгляд'], year: 2024, file: null, tmdbId: null }

  expect(buildMovieSearchItem({ ...movie, imdbId: 'tt9990501' }, [], FIXTURE_LISTS).isAnime).toBe(true)
  const other = buildMovieSearchItem({ ...movie, imdbId: 'tt0000001' }, [], FIXTURE_LISTS)
  expect(other.isAnime).toBe(false)
  expect(other.searchTitles).toEqual(['Взгляд', 'Look Back'])
})

test('a range with one season counts the episode numbers of that season', () => {
  const covered = getCoveredEpisodes({ seasons: [1], episodes: { first: 2, last: 9 } }, EPISODES, 2)

  expect(covered?.map((episode) => episode.id)).toEqual([1002])
})

test('a range with an unknown season is read against the searched season', () => {
  const covered = getCoveredEpisodes({ seasons: [], episodes: { first: 2, last: 3 } }, EPISODES, 2)

  expect(covered?.map((episode) => episode.id)).toEqual([2002, 2003])
})

test('a season without a range covers the whole season, and a title without both covers an unknown set', () => {
  expect(getCoveredEpisodes({ seasons: [1], episodes: null }, EPISODES, 2)?.map((episode) => episode.id)).toEqual([
    1001, 1002,
  ])
  expect(getCoveredEpisodes({ seasons: [], episodes: null }, EPISODES, 2)).toBeNull()
})

test('a range over several seasons counts through the episodes of those seasons in order', () => {
  const covered = getCoveredEpisodes({ seasons: [1, 2], episodes: { first: 2, last: 4 } }, EPISODES, 2)

  // The episodes of seasons 1 and 2 in order are S01E01, S01E02, S02E01, S02E02 and so on.
  expect(covered?.map((episode) => episode.id)).toEqual([1002, 2001, 2002])
})

test('a release has its facts, the missing codes that it covers and the reason of a broken rule', () => {
  const [release] = buildReleases(createItem(), [createRow(RUSSIAN_1080)])

  expect(release).toMatchObject({
    provider: 'rutracker',
    title: RUSSIAN_1080,
    coveredCodes: ['S02E02', 'S02E03'],
    coveredSeasons: { value: [2], state: 'assumed', origin: 'rutracker title' },
    brokenRule: null,
    isMagnet: false,
  })
  expect(release!.facts.subtitleLevel).toEqual({
    value: 'knownRussian',
    state: 'assumed',
    origin: 'rutracker tag Sub (Rus, Eng)',
  })
  expect(release!.facts.resolution.value).toBe(1080)
})

test('a release lists every season that it covers, and a release with unknown episodes lists none', () => {
  const name = 'Лунная гавань / Moonlit Harbor'
  const releases = buildReleases(createItem(), [
    createRow(`${name} / Сезон: 1-2 / Серии: 1-16 из 16 [2020, драма, WEB-DL 1080p] Sub (Rus)`),
    createRow(`${name} [2020, драма, WEB-DL 1080p] Sub (Rus)`),
  ])

  expect(releases.map((release) => release.coveredSeasons)).toEqual([
    { value: [1, 2], state: 'assumed', origin: 'rutracker title' },
    { value: [], state: 'unknown', origin: null },
  ])
})

test('a release with another title breaks a rule, and a row without a download link is left out', () => {
  const otherTitle = 'Чужая гавань / Other Harbor / Сезон: 2 / Серии: 1-3 из 8 [2020, драма, WEB-DL 1080p] Sub (Rus, Eng)'

  const releases = buildReleases(createItem(), [createRow(otherTitle), createRow(RUSSIAN_1080, { downloadUrl: null })])

  expect(releases.map((release) => release.brokenRule)).toEqual(['The title does not match.'])
})

test('the releases are in the series sort: rule, subtitle level, resolution, covered episodes, library group, seeders', () => {
  const name = 'Лунная гавань / Moonlit Harbor'
  const rows = [
    createRow(`${name} / Сезон: 2 / Серии: 1-8 из 8 [2020, драма, WEB-DL 1080p] MVO`, { seeders: 900 }),
    createRow(`${name} / Сезон: 2 / Серии: 3 из 8 [2020, драма, WEB-DL 1080p] Sub (Rus)`, { seeders: 500 }),
    createRow(`${name} / Сезон: 2 / Серии: 1-3 из 8 [2020, драма, WEB-DL 720p] Sub (Rus)`, { seeders: 800 }),
    createRow(`${name} / Сезон: 2 / Серии: 1-3 из 8 [2020, драма, WEB-DL 1080p] Sub (Eng)`, { seeders: 700 }),
    createRow(`${name} / Сезон: 2 / Серии: 1-3 из 8 [2020, драма, WEB-DL 1080p] Sub (Rus)`, { seeders: 5 }),
    createRow(`${name} / Сезон: 2 / Серии: 1-3 из 8 [2020, драма, WEB-DL 1080p] Sub (Rus)`, { seeders: 50 }),
  ]

  const releases = buildReleases(createItem(), rows)

  expect(releases.map((release) => release.seeders)).toEqual([50, 5, 500, 800, 700, 900])
})

// Only a nyaa title carries a group.
test('a release of the group that the library has ranks above an equal release of another group', () => {
  const ofGroup = (group: string) =>
    createRow(`[${group}] Moonlit Harbor - S02 [1080p]`, { provider: 'nyaa', topicKey: null })
  const releases = buildReleases(createItem({ releaseGroups: ['NTb'] }), [ofGroup('Other'), ofGroup('NTb')])

  expect(releases.map((release) => release.facts.group)).toEqual(['NTb', 'Other'])
})

test('a row that two queries of one provider found is kept one time', () => {
  const first = createRow(RUSSIAN_1080, { topicKey: 'rutracker:640001' })
  const other = createRow('Other', { topicKey: 'rutracker:640002' })

  expect(dropRepeatedRows([first, other, { ...first, seeders: 11 }])).toEqual([first, other])
})

function createKept(url: string): Omit<KeptRelease, 'id'> {
  return { row: { ...createRow(RUSSIAN_1080), downloadUrl: url, forumId: 1106 }, item: createItem() }
}

test('a newer result of a search key replaces the kept releases, and a release with the same link keeps its id', () => {
  const store = createKeptReleaseStore(7)
  store.keep('101:2', [createKept(DOWNLOAD_URL), createKept(MAGNET_URL)], true)

  const newer = store.keep('101:2', [createKept(MAGNET_URL), createKept(`${DOWNLOAD_URL}&new`)], true)

  expect(newer.map((release) => release.id)).toEqual([8, 9])
  expect(store.findRelease(7)).toBeUndefined()
  expect(store.findRelease(8)?.row).toMatchObject({ downloadUrl: MAGNET_URL, provider: 'rutracker', forumId: 1106 })
})

test('a result of another key or an older result removes no kept release', () => {
  const store = createKeptReleaseStore(7)
  store.keep('101:2', [createKept(DOWNLOAD_URL)], true)
  store.keep('202:1', [createKept(MAGNET_URL)], true)

  const older = store.keep('101:2', [createKept(`${DOWNLOAD_URL}&older`)], false)

  expect(older.map((release) => release.id)).toEqual([9])
  expect([7, 8, 9].map((id) => store.findRelease(id)?.row.downloadUrl)).toEqual([DOWNLOAD_URL, MAGNET_URL, `${DOWNLOAD_URL}&older`])
})

test('the preview of a result continues with its kept link as a magnet link or as a link', () => {
  expect(getReleaseInput({ row: { downloadUrl: DOWNLOAD_URL } })).toEqual({ kind: 'link', url: DOWNLOAD_URL })
  expect(getReleaseInput({ row: { downloadUrl: MAGNET_URL } })).toEqual({ kind: 'magnet', url: MAGNET_URL })
  expect(() => getReleaseInput(undefined)).toThrow(
    'The service no longer holds this search result. Search again, then preview a release.',
  )
})
