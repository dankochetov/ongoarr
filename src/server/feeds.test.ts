import { expect, test } from 'bun:test'
import { sql } from 'drizzle-orm'
import { createLongSeries, createTwoSeasons } from '../shared/episodes.fixture'
import { FIXTURE_LISTS, TVDB_IDS } from './anime-lists.fixture'
import { loadSeriesCandidates, saveFoundReleases } from './candidates'
import { loadSources } from './db'
import { openTestDatabase } from './db.fixture'
import { OwnerError } from './errors'
import { readForumFeeds } from './feeds'
import type { FeedReads } from './feeds'
import { getForumFeedUrl, getHashListUrl, createRutrackerProvider } from './providers/rutracker'
import { FEED_TEXT, FORUM_ID, TOPICS, createFeedText, createHashListText, getTopicUrl } from './providers/rutracker.fixture'
import { createProviderRegistry } from './providers/registry'
import { runRound } from './rounds'
import { dismissedReleases } from './schema'
import type { SeriesDetails } from './sonarr'
import { createServices, failTheCase } from './services.fixture'
import { createSource } from './sources.fixture'

const PSYREN = 101
const BLEACH = 202
const LABYRINTH = 303
const SWORD = 404
const NOT_FOLLOWED = 505

const DETAILS: Record<number, SeriesDetails> = {
  [PSYREN]: { title: 'Psyren', alternateTitles: [], genres: [], year: 2026, tvdbId: null },
  [BLEACH]: { title: 'Bleach', alternateTitles: [], genres: ['Anime'], year: 2004, tvdbId: TVDB_IDS.bleach },
  [LABYRINTH]: { title: 'Labyrinth', alternateTitles: [], genres: [], year: 2025, tvdbId: null },
  [SWORD]: { title: 'Tensei Shitara Ken Deshita II', alternateTitles: [], genres: ['Anime'], year: 2026, tvdbId: null },
  [NOT_FOLLOWED]: { title: 'Psyren', alternateTitles: [], genres: [], year: 2026, tvdbId: null },
}

/**
 * The services of a round with the real rutracker provider. Its feed and its hash list answer with the texts of the
 * case, and a missing text fails the read. Sonarr answers with the details of the series of the case.
 */
function createFeedServices(texts: Record<string, string | Error>, now?: () => Date) {
  const askedUrls: string[] = []
  const config = {
    jackettUrl: 'http://jackett:9117',
    jackettApiKey: 'invented-jackett-key',
    jackettRutrackerIndexer: 'rutracker',
    rutrackerForums: [FORUM_ID],
  }
  const provider = createRutrackerProvider(config, {
    getFile: failTheCase,
    getText: (url) => {
      askedUrls.push(url)
      const text = texts[url]
      if (text === undefined) return failTheCase()
      return text instanceof Error ? Promise.reject(text) : Promise.resolve(text)
    },
  })
  const { services, logEntries } = createServices({
    providers: createProviderRegistry([provider], failTheCase),
    getAnimeLists: () => FIXTURE_LISTS,
    ...(now === undefined ? {} : { now }),
    sonarr: {
      getSeriesDetails: (seriesId) => Promise.resolve(DETAILS[seriesId] ?? failTheCase()),
      getEpisodes: (seriesId) => Promise.resolve(seriesId === BLEACH ? createLongSeries() : createTwoSeasons()),
    },
  })
  return { services, logEntries, askedUrls }
}

function getCandidateKeys(db: Parameters<typeof loadSeriesCandidates>[0]): [number, string | null][] {
  return loadSeriesCandidates(db).map((candidate) => [candidate.itemId, candidate.topicKey])
}

test('an entry for a followed series becomes a candidate of that series', async () => {
  const db = openTestDatabase({ followedSeriesIds: [PSYREN] })
  const { services } = createFeedServices({ [getForumFeedUrl(FORUM_ID)]: FEED_TEXT })

  await readForumFeeds(db, services, new Map())

  expect(loadSeriesCandidates(db)).toMatchObject([
    {
      itemKind: 'series',
      itemId: PSYREN,
      provider: 'rutracker',
      topicKey: `rutracker:${TOPICS.psyren.topicId}`,
      infoHash: TOPICS.psyren.infoHash.toLowerCase(),
      title: TOPICS.psyren.title,
      topicUrl: getTopicUrl(TOPICS.psyren.topicId),
      downloadUrl: getTopicUrl(TOPICS.psyren.topicId),
      episodes: [1, 2, 3, 4].map((episodeNumber) => ({ seasonNumber: 2, episodeNumber })),
      firstSeenAt: '2026-10-13T08:00:00+00:00',
      isFromAddSearch: false,
    },
  ])
})

test('an entry whose title names an anime season of a followed series becomes a candidate of that anime season', async () => {
  const db = openTestDatabase({ followedSeriesIds: [BLEACH] })
  const { services } = createFeedServices({ [getForumFeedUrl(FORUM_ID)]: FEED_TEXT })

  await readForumFeeds(db, services, new Map())

  expect(loadSeriesCandidates(db)).toMatchObject([{ itemId: BLEACH, topicKey: `rutracker:${TOPICS.bleach.topicId}`, anidbId: 990215 }])
})

test('an entry for a series that is not followed gives no candidate', async () => {
  // The series NOT_FOLLOWED has a source, so the feed step knows the series, but nobody follows it.
  const source = createSource({ seriesId: NOT_FOLLOWED, provider: 'rutracker', topicKey: 'rutracker:1' })
  const db = openTestDatabase({ sources: [source], followedSeriesIds: [] })
  const { services } = createFeedServices({ [getForumFeedUrl(FORUM_ID)]: FEED_TEXT })

  await readForumFeeds(db, services, new Map())

  expect(getCandidateKeys(db)).toEqual([])
})

test('a movie entry gives no candidate of a series with the same title', async () => {
  const db = openTestDatabase({ followedSeriesIds: [LABYRINTH] })
  const { services } = createFeedServices({ [getForumFeedUrl(FORUM_ID)]: FEED_TEXT })

  await readForumFeeds(db, services, new Map())

  expect(getCandidateKeys(db)).toEqual([])
})

test('a dismissed topic gives no candidate', async () => {
  const db = openTestDatabase({ followedSeriesIds: [PSYREN] })
  db.insert(dismissedReleases)
    .values({ itemKind: 'series', itemId: PSYREN, releaseKey: `rutracker:${TOPICS.psyren.topicId}` })
    .run()
  const { services } = createFeedServices({ [getForumFeedUrl(FORUM_ID)]: FEED_TEXT })

  await readForumFeeds(db, services, new Map())

  expect(getCandidateKeys(db)).toEqual([])
})

test('an updated entry keeps the seeders and the detected subtitle level that a title search stored', async () => {
  const db = openTestDatabase({ followedSeriesIds: [PSYREN] })
  const texts = { [getForumFeedUrl(FORUM_ID)]: createFeedText([TOPICS.psyren]) }
  const clock = { time: new Date('2026-10-13T08:00:00Z') }
  const { services } = createFeedServices(texts, () => clock.time)
  const feedReads: FeedReads = new Map()
  await readForumFeeds(db, services, feedReads)
  const { id, itemKind, itemId, releaseKey, firstSeenAt, isFromAddSearch, ...found } = loadSeriesCandidates(db)[0]!
  const detectedLevel = { value: 'englishOnly', state: 'detected', origin: null } as const
  const searchItem = { itemKind, itemId }
  const fromSearch = { foundAt: firstSeenAt, isFromAddSearch }
  const searchRelease = { ...found, size: null, seeders: 42, facts: { ...found.facts, subtitleLevel: detectedLevel } }
  saveFoundReleases(db, searchItem, [searchRelease], fromSearch)
  const updatedTitle = TOPICS.psyren.title.replace('[1-4 из 12]', '[1-5 из 12]')
  texts[getForumFeedUrl(FORUM_ID)] = createFeedText([{ ...TOPICS.psyren, title: updatedTitle }])
  clock.time = new Date('2026-10-13T09:00:00Z')

  await readForumFeeds(db, services, feedReads)

  const [candidate] = loadSeriesCandidates(db)
  expect(candidate).toMatchObject({ title: updatedTitle, seeders: 42 })
  expect(candidate?.facts.subtitleLevel).toEqual(detectedLevel)
  expect(candidate?.episodes).toHaveLength(5)
})

test('a later read matches only the new entries of a feed', async () => {
  const db = openTestDatabase({ followedSeriesIds: [PSYREN] })
  const clock = { time: new Date('2026-10-13T08:00:00Z') }
  const askedSeriesIds: number[] = []
  const { services } = createFeedServices({ [getForumFeedUrl(FORUM_ID)]: FEED_TEXT }, () => clock.time)
  const getSeriesDetails = services.sonarr.getSeriesDetails
  services.sonarr.getSeriesDetails = (seriesId) => {
    askedSeriesIds.push(seriesId)
    return getSeriesDetails(seriesId)
  }
  const feedReads: FeedReads = new Map()
  await readForumFeeds(db, services, feedReads)
  clock.time = new Date('2026-10-13T09:00:00Z')

  await readForumFeeds(db, services, feedReads)

  expect(askedSeriesIds).toEqual([PSYREN])
})

test('rounds 15 minutes apart read a forum feed about one time each hour', async () => {
  const db = openTestDatabase({ followedSeriesIds: [] })
  const clock = { time: new Date('2026-10-13T08:00:00Z') }
  const emptyFeed = '<feed xmlns="http://www.w3.org/2005/Atom"></feed>'
  const { services, askedUrls } = createFeedServices({ [getForumFeedUrl(FORUM_ID)]: emptyFeed }, () => clock.time)
  const feedReads: FeedReads = new Map()

  for (const minutes of [0, 15, 30, 45, 60]) {
    clock.time = new Date(Date.parse('2026-10-13T08:00:00Z') + minutes * 60_000)
    await runRound(db, services, feedReads)
  }

  expect(askedUrls).toEqual([getForumFeedUrl(FORUM_ID), getForumFeedUrl(FORUM_ID)])
})

test('an entry for the topic of a source gives the source its forum and its subtitle level when it has none', async () => {
  const source = createSource({
    seriesId: SWORD,
    provider: 'rutracker',
    topicUrl: getTopicUrl(TOPICS.sword.topicId),
    topicKey: `rutracker:${TOPICS.sword.topicId}`,
  })
  const db = openTestDatabase({ sources: [source] })
  const { services } = createFeedServices({ [getForumFeedUrl(FORUM_ID)]: FEED_TEXT })

  await readForumFeeds(db, services, new Map())

  expect(loadSources(db)).toEqual([{ ...source, forumId: FORUM_ID, subtitleLevel: 'knownRussian' }])
  expect(getCandidateKeys(db)).toEqual([])
})

test('the forum of a source joins the configured forums, and each forum feed is read one time', async () => {
  const sources = [
    createSource({ provider: 'rutracker', forumId: 2491 }),
    createSource({ id: 2, provider: 'rutracker', forumId: FORUM_ID, topicKey: 'rutracker:1', rank: 2 }),
  ]
  const db = openTestDatabase({ sources, followedSeriesIds: [] })
  const emptyFeed = '<feed xmlns="http://www.w3.org/2005/Atom"></feed>'
  const { services, askedUrls } = createFeedServices({
    [getForumFeedUrl(FORUM_ID)]: emptyFeed,
    [getForumFeedUrl(2491)]: emptyFeed,
  })

  await readForumFeeds(db, services, new Map())

  expect(askedUrls).toEqual([getForumFeedUrl(FORUM_ID), getForumFeedUrl(2491)])
})

test('a failed feed read is logged and the round still checks the sources', async () => {
  const source = createSource({
    provider: 'rutracker',
    topicKey: `rutracker:${TOPICS.sword.topicId}`,
    infoHash: TOPICS.sword.infoHash.toLowerCase(),
    forumId: FORUM_ID,
    areCodesRead: true,
  })
  const db = openTestDatabase({ sources: [source] })
  const failure = new OwnerError('feed.rutracker.cc answered with the status 503. The service tries again in the next round.')
  const hashList = createHashListText({ [TOPICS.sword.topicId]: TOPICS.sword.infoHash })
  const { services, logEntries } = createFeedServices({
    [getForumFeedUrl(FORUM_ID)]: failure,
    [getHashListUrl(FORUM_ID)]: hashList,
  })

  await runRound(db, services)

  expect(loadSources(db)).toEqual([{ ...source, checkedAt: '2026-10-13T08:00:00+00:00' }])
  expect(logEntries).toEqual([
    {
      level: 'warning',
      message: `The forum feed of the rutracker forum ${FORUM_ID} was not read: ${failure.message}`,
    },
  ])
})

test('a database error in the feed step is logged and the round still checks the sources', async () => {
  const source = createSource({
    provider: 'rutracker',
    topicKey: `rutracker:${TOPICS.sword.topicId}`,
    infoHash: TOPICS.sword.infoHash.toLowerCase(),
    forumId: FORUM_ID,
    areCodesRead: true,
  })
  const psyrenKey = `rutracker:${TOPICS.psyren.topicId}`
  const pausedSource = createSource({ id: 2, rank: 2, provider: 'rutracker', topicKey: psyrenKey, isPaused: true })
  const db = openTestDatabase({ sources: [source, pausedSource] })
  // The trigger makes the database refuse the forum that the feed gives the paused source.
  // A real database error cannot be caused on purpose, so the trigger stands for one.
  db.run(sql`CREATE TRIGGER refuse_forum BEFORE UPDATE OF forum_id ON sources BEGIN SELECT RAISE(ABORT, 'The disk is full.'); END`)
  const { services, logEntries } = createFeedServices({
    [getForumFeedUrl(FORUM_ID)]: FEED_TEXT,
    [getHashListUrl(FORUM_ID)]: createHashListText({ [TOPICS.sword.topicId]: TOPICS.sword.infoHash }),
  })

  await runRound(db, services)

  expect(loadSources(db)[0]).toEqual({ ...source, checkedAt: '2026-10-13T08:00:00+00:00' })
  expect(logEntries).toMatchObject([{ level: 'error', message: 'The forum feeds were not read.' }])
})
