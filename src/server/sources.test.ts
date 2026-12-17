import { expect, test } from 'bun:test'
import { OwnerError } from './errors'
import {
  canBeFollowed,
  findSourceOfTorrent,
  findSourceOfTorrentInSeries,
  findSourceWithInfoHash,
  getFollowPlan,
  getLastChange,
  getMovedRanks,
  getRemovalPlan,
  getSiteName,
  getSource,
  getSourceTorrentRequest,
} from './sources'
import { createSource } from './sources.fixture'

test.each([
  ['rutracker:6877836', null, 'rutracker'],
  ['rutracker:6877836', 'http://jackett:9117/dl/othertracker/?jackett_apikey=invented&path=aW52ZW50ZWQ', 'rutracker'],
  [null, 'http://jackett:9117/dl/exampletracker/?jackett_apikey=invented&path=aW52ZW50ZWQ', 'exampletracker'],
  [null, 'https://host.example/jackett/dl/other-indexer/?jackett_apikey=invented&path=aW52ZW50ZWQ', 'other-indexer'],
  [null, 'http://jackett:9117/DL/exampletracker/?jackett_apikey=invented&path=aW52ZW50ZWQ', 'jackett'],
  [null, 'https://files.example/paper-lanterns.torrent', 'files'],
  [null, 'HTTPS://WWW.Nyaa.Example/download/1.torrent', 'nyaa'],
  [null, 'https://site.example/dl/123/file.torrent', 'site'],
  [null, 'http://192.168.1.5:8080/file.torrent?id=1', '192'],
  [null, 'magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567', 'link'],
  [null, 'paper-lanterns.torrent', 'link'],
  [null, null, 'link'],
])('the site name of the topic key %p and the download link %p is %p', (topicKey, downloadUrl, siteName) => {
  expect(getSiteName({ topicKey, downloadUrl })).toBe(siteName)
})

test.each([
  ['2026-10-11T08:00:00+00:00', '2026-10-11T08:00:00+00:00'],
  [null, '2026-10-01T08:00:00+00:00'],
  ['', '2026-10-01T08:00:00+00:00'],
])('the last change of a source with the change time %p is %p', (changedAt, lastChange) => {
  expect(getLastChange({ changedAt, createdAt: '2026-10-01T08:00:00+00:00' })).toBe(lastChange)
})

const SOURCES_OF_TWO_SERIES = [
  ...[11, 12, 13].map((id, index) => createSource({ id, seriesId: 101, rank: index + 1 })),
  ...[21, 22, 23, 24].map((id, index) => createSource({ id, seriesId: 202, rank: index + 1 })),
]

function getRefusal(run: () => unknown): { message: string; status: number } | null {
  try {
    run()
  } catch (error) {
    if (error instanceof OwnerError) return { message: error.message, status: error.status }
    throw error
  }
  return null
}

test('a move down swaps the ranks of the source and of the source one rank below it in the same series', () => {
  expect(getMovedRanks(SOURCES_OF_TWO_SERIES, 21, 'down')).toEqual([
    { id: 21, rank: 2 },
    { id: 22, rank: 1 },
  ])
})

test('a move up swaps the ranks of the source and of the source one rank above it', () => {
  expect(getMovedRanks(SOURCES_OF_TWO_SERIES, 13, 'up')).toEqual([
    { id: 13, rank: 2 },
    { id: 12, rank: 3 },
  ])
})

test('a move up of the source at the first place is refused', () => {
  expect(getRefusal(() => getMovedRanks(SOURCES_OF_TWO_SERIES, 11, 'up'))).toEqual({
    message: 'This source is already at the end of the list.',
    status: 400,
  })
})

test('a move down of the source at the last place is refused, also when another series has a source below', () => {
  expect(getRefusal(() => getMovedRanks(SOURCES_OF_TWO_SERIES, 13, 'down'))).toEqual({
    message: 'This source is already at the end of the list.',
    status: 400,
  })
})

test('a move of the only source of a followed series is refused in both directions', () => {
  const sources = [createSource({ id: 11, rank: 1 })]

  expect(getRefusal(() => getMovedRanks(sources, 11, 'up'))?.status).toBe(400)
  expect(getRefusal(() => getMovedRanks(sources, 11, 'down'))?.status).toBe(400)
})

test('a move of a source id that does not exist is refused with the status 404', () => {
  expect(getRefusal(() => getMovedRanks(SOURCES_OF_TWO_SERIES, 99, 'up'))).toEqual({
    message: 'No source has the id 99. Reload the page and try again.',
    status: 404,
  })
})

test('a source is found by its id, and an id that does not exist is refused with the status 404', () => {
  expect(getSource(SOURCES_OF_TWO_SERIES, 12)).toBe(SOURCES_OF_TWO_SERIES[1]!)
  expect(getRefusal(() => getSource(SOURCES_OF_TWO_SERIES, 0))).toEqual({
    message: 'No source has the id 0. Reload the page and try again.',
    status: 404,
  })
})

test('after a source is removed, the sources below it move up, and the ranks of the series have no gap', () => {
  const plan = getRemovalPlan(SOURCES_OF_TWO_SERIES, (source) => source.id === 22)

  expect(plan).toEqual({
    removedIds: [22],
    ranks: [
      { id: 23, rank: 2 },
      { id: 24, rank: 3 },
    ],
  })
})

test('the removal of the source at the last rank changes no rank', () => {
  expect(getRemovalPlan(SOURCES_OF_TWO_SERIES, (source) => source.id === 13)).toEqual({
    removedIds: [13],
    ranks: [],
  })
})

test('an unfollow removes every source of the followed series and changes no rank of another series', () => {
  expect(getRemovalPlan(SOURCES_OF_TWO_SERIES, (source) => source.seriesId === 202)).toEqual({
    removedIds: [21, 22, 23, 24],
    ranks: [],
  })
})

test('the removal of a source and the unfollow of a series that are gone already change nothing', () => {
  const nothing = { removedIds: [], ranks: [] }

  expect(getRemovalPlan(SOURCES_OF_TWO_SERIES, (source) => source.id === 99)).toEqual(nothing)
  expect(getRemovalPlan(SOURCES_OF_TWO_SERIES, (source) => source.seriesId === 303)).toEqual(nothing)
  expect(getRemovalPlan([], (source) => source.id === 11)).toEqual(nothing)
})

const TOPIC_URL = 'https://exampletracker.org/forum/viewtopic.php?t=640001'
const DOWNLOAD_URL = 'http://jackett:9117/dl/othertracker/?jackett_apikey=invented-jackett-key&path=aW52ZW50ZWQ'
const SOURCE_WITH_TOPIC = createSource({ id: 11, seriesId: 101, topicUrl: TOPIC_URL, downloadUrl: DOWNLOAD_URL })
const SOURCE_WITHOUT_TOPIC = createSource({
  id: 21,
  seriesId: 202,
  topicUrl: null,
  topicKey: null,
  downloadUrl: 'https://files.example/paper-lanterns.torrent',
})
const SOURCES_OF_BOTH_KINDS = [SOURCE_WITH_TOPIC, SOURCE_WITHOUT_TOPIC]

test('a torrent with a topic key or with a download link can be followed', () => {
  expect(canBeFollowed({ topicUrl: TOPIC_URL, downloadUrl: null })).toBe(true)
  expect(canBeFollowed({ topicUrl: null, downloadUrl: DOWNLOAD_URL })).toBe(true)
})

test('a torrent without a topic key and without a download link cannot be followed', () => {
  const linkWithoutTopicId = 'https://exampletracker.org/forum/index.php'

  expect(canBeFollowed({ topicUrl: null, downloadUrl: null })).toBe(false)
  expect(canBeFollowed({ topicUrl: linkWithoutTopicId, downloadUrl: null })).toBe(false)
})

test('a topic that is already a source belongs to that source, also on another domain', () => {
  const sameTopic = { topicUrl: TOPIC_URL, downloadUrl: null }
  const otherDomain = { topicUrl: 'https://exampletracker.net/forum/viewtopic.php?t=640001', downloadUrl: null }

  expect(findSourceOfTorrent(SOURCES_OF_BOTH_KINDS, sameTopic)).toBe(SOURCE_WITH_TOPIC)
  expect(findSourceOfTorrent(SOURCES_OF_BOTH_KINDS, otherDomain)).toBe(SOURCE_WITH_TOPIC)
})

test('a topic of another followed series belongs to the source of that series', () => {
  const sources = [createSource({ id: 31, seriesId: 303, topicKey: 'othertracker:7702' }), ...SOURCES_OF_BOTH_KINDS]
  const torrent = { topicUrl: 'https://othertracker.example/viewtopic.php?t=7702', downloadUrl: null }

  expect(findSourceOfTorrent(sources, torrent)?.seriesId).toBe(303)
})

test('a torrent without a topic key belongs to the source without a topic key that has its download link', () => {
  const torrent = { topicUrl: null, downloadUrl: 'https://files.example/paper-lanterns.torrent' }

  expect(findSourceOfTorrent(SOURCES_OF_BOTH_KINDS, torrent)).toBe(SOURCE_WITHOUT_TOPIC)
})

test('a download link is compared only when neither the torrent nor the source has a topic key', () => {
  const otherTopic = 'https://exampletracker.org/forum/viewtopic.php?t=640002'
  const otherTopicWithSameLink = { topicUrl: otherTopic, downloadUrl: 'https://files.example/paper-lanterns.torrent' }
  const linkOfSourceWithTopic = { topicUrl: null, downloadUrl: DOWNLOAD_URL }

  expect(findSourceOfTorrent(SOURCES_OF_BOTH_KINDS, otherTopicWithSameLink)).toBeUndefined()
  expect(findSourceOfTorrent(SOURCES_OF_BOTH_KINDS, linkOfSourceWithTopic)).toBeUndefined()
})

test('a torrent with a new topic, with a new download link or with neither belongs to no source', () => {
  const newLink = { topicUrl: null, downloadUrl: 'https://files.example/moonlit-harbor.torrent' }

  expect(findSourceOfTorrent(SOURCES_OF_BOTH_KINDS, { topicUrl: null, downloadUrl: null })).toBeUndefined()
  expect(findSourceOfTorrent(SOURCES_OF_BOTH_KINDS, newLink)).toBeUndefined()
  expect(findSourceOfTorrent([], { topicUrl: TOPIC_URL, downloadUrl: null })).toBeUndefined()
})

const STORED_HASH = 'c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00'
const OTHER_HASH = '89abcdef0123456789abcdef0123456789abcdef'

test('an info hash belongs to the source of the chosen series that stores it', () => {
  const sources = [
    createSource({ id: 41, seriesId: 101, infoHash: OTHER_HASH }),
    createSource({ id: 42, seriesId: 202, infoHash: STORED_HASH }),
  ]

  expect(findSourceWithInfoHash(sources, 202, STORED_HASH)?.id).toBe(42)
})

test('an info hash belongs to no source of another series, and a source without an info hash has none', () => {
  const sources = [
    createSource({ id: 41, seriesId: 101, infoHash: STORED_HASH }),
    createSource({ id: 42, seriesId: 202, infoHash: null }),
  ]

  expect(findSourceWithInfoHash(sources, 202, STORED_HASH)).toBeUndefined()
  expect(findSourceWithInfoHash(sources, 303, STORED_HASH)).toBeUndefined()
  expect(findSourceWithInfoHash(sources, 101, OTHER_HASH)).toBeUndefined()
})

const SOURCES_FOR_PREVIEW = [
  SOURCE_WITH_TOPIC,
  SOURCE_WITHOUT_TOPIC,
  createSource({ id: 31, seriesId: 303, topicKey: 'othertracker:7702', topicUrl: null, infoHash: STORED_HASH }),
]

test('a torrent belongs to a source of the chosen series by its topic key', () => {
  const torrent = { topicUrl: TOPIC_URL, downloadUrl: null, infoHash: OTHER_HASH }

  expect(findSourceOfTorrentInSeries(SOURCES_FOR_PREVIEW, 101, torrent)?.id).toBe(11)
})

test('a torrent without a topic key belongs to a source by its download link', () => {
  const torrent = { topicUrl: null, downloadUrl: 'https://files.example/paper-lanterns.torrent', infoHash: OTHER_HASH }

  expect(findSourceOfTorrentInSeries(SOURCES_FOR_PREVIEW, 202, torrent)?.id).toBe(21)
})

test('a torrent with no link at all belongs to a source by its info hash alone', () => {
  const torrent = { topicUrl: null, downloadUrl: null, infoHash: STORED_HASH }

  expect(findSourceOfTorrentInSeries(SOURCES_FOR_PREVIEW, 303, torrent)?.id).toBe(31)
})

test('an info hash that a source stores wins over a topic key that no source of the series has', () => {
  const otherTopic = 'https://othertracker.example/viewtopic.php?t=9999'
  const torrent = { topicUrl: otherTopic, downloadUrl: null, infoHash: STORED_HASH }

  expect(findSourceOfTorrentInSeries(SOURCES_FOR_PREVIEW, 303, torrent)?.id).toBe(31)
})

test('the same torrent names no source when the chosen series is another series', () => {
  const byTopic = { topicUrl: TOPIC_URL, downloadUrl: null, infoHash: OTHER_HASH }
  const byLink = { topicUrl: null, downloadUrl: 'https://files.example/paper-lanterns.torrent', infoHash: OTHER_HASH }
  const byInfoHash = { topicUrl: null, downloadUrl: null, infoHash: STORED_HASH }

  expect(findSourceOfTorrentInSeries(SOURCES_FOR_PREVIEW, 303, byTopic)).toBeUndefined()
  expect(findSourceOfTorrentInSeries(SOURCES_FOR_PREVIEW, 101, byLink)).toBeUndefined()
  expect(findSourceOfTorrentInSeries(SOURCES_FOR_PREVIEW, 101, byInfoHash)).toBeUndefined()
})

test('the request for the torrent of a source holds its links and the queries of a check', () => {
  const source = createSource({ name: 'Moonlit Harbor S01 1080p', downloadUrl: DOWNLOAD_URL })

  expect(getSourceTorrentRequest(source, ['Moonlit Harbor', 'Moonlit Harbour'])).toEqual({
    url: DOWNLOAD_URL,
    topicUrl: TOPIC_URL,
    queries: ['Moonlit Harbor', 'Moonlit Harbour', 'Moonlit Harbor S01 1080p'],
  })
})

test('the request for the torrent of a source without links and without a name asks for nothing more', () => {
  const source = createSource({ topicUrl: null, downloadUrl: null, name: null })

  expect(getSourceTorrentRequest(source, ['Moonlit Harbor'])).toEqual({
    url: null,
    topicUrl: null,
    queries: ['Moonlit Harbor'],
  })
})

test('a new source with no subtitle level gets the last rank of its series, and the first source of a series gets rank 1', () => {
  expect(getFollowPlan(SOURCES_OF_TWO_SERIES, 101, null)).toEqual({ rank: 4, ranks: [] })
  expect(getFollowPlan(SOURCES_OF_TWO_SERIES, 202, null)).toEqual({ rank: 5, ranks: [] })
  expect(getFollowPlan(SOURCES_OF_TWO_SERIES, 303, 'knownRussian')).toEqual({ rank: 1, ranks: [] })
  expect(getFollowPlan([], 101, null)).toEqual({ rank: 1, ranks: [] })
})

const RUSSIAN_THEN_ENGLISH = [
  createSource({ id: 11, rank: 1, subtitleLevel: 'knownRussian' }),
  createSource({ id: 12, rank: 2, subtitleLevel: 'englishOnly' }),
  createSource({ id: 13, rank: 3, subtitleLevel: 'englishOnly' }),
]

test('a new source with known Russian subtitles goes directly above the first English source, and the sources below move down', () => {
  expect(getFollowPlan(RUSSIAN_THEN_ENGLISH, 101, 'knownRussian')).toEqual({
    rank: 2,
    ranks: [
      { id: 12, rank: 3 },
      { id: 13, rank: 4 },
    ],
  })
})

test('a new source with an equal subtitle level goes to the last rank', () => {
  expect(getFollowPlan(RUSSIAN_THEN_ENGLISH, 101, 'englishOnly')).toEqual({ rank: 4, ranks: [] })
})

test('a source with no stored subtitle level never counts as lower, so a new source goes below it', () => {
  const sources = [createSource({ id: 11, rank: 1 }), createSource({ id: 12, rank: 2, subtitleLevel: 'englishOnly' })]
  expect(getFollowPlan(sources, 101, 'knownRussian')).toEqual({ rank: 2, ranks: [{ id: 12, rank: 3 }] })
  expect(getFollowPlan([createSource({ id: 11, rank: 1 })], 101, 'knownRussian')).toEqual({ rank: 2, ranks: [] })
})
