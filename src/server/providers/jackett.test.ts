import { expect, test } from 'bun:test'
import { OwnerError, toErrorAnswer } from '../errors'
import { findReleaseLink, getTorrent, parseFeed, toJackettError, toReleaseRow } from './jackett'
import { getRedirectUrl } from './link-download'
import { getSearchQueries } from './provider'
import type { TorrentRequest } from './provider'

const JACKETT_KEY = 'invented-jackett-key'
const TOPIC_URL = 'https://exampletracker.org/forum/viewtopic.php?t=640001'
const OTHER_TOPIC_URL = 'https://exampletracker.org/forum/viewtopic.php?t=640002'
const JACKETT_LINK = `http://jackett:9117/dl/exampletracker/?jackett_apikey=${JACKETT_KEY}&path=aW52ZW50ZWQ&file=Moonlit`
const OTHER_JACKETT_LINK = `http://jackett:9117/dl/exampletracker/?jackett_apikey=${JACKETT_KEY}&path=b3RoZXI&file=Paper`
const DIRECT_LINK = 'https://files.example/torrents/moonlit-harbor.torrent'
const MAGNET_LINK = 'magnet:?xt=urn:btih:6df940d4d7a9b2ee26f994fb5a2ada787be46b5c'

const NO_FEED_TEXT =
  "Jackett did not answer with a feed. Check that JACKETT_URL is the address of Jackett and that JACKETT_API_KEY is its API key. Both are in 'Settings'."
const NO_TORRENT_TEXT =
  'The download from jackett:9117 failed: the answer is no valid .torrent file. A tracker answers like this when the link needs a login. Use the topic link of the release.'
const CHECK_INDEXER_TEXT = 'Check that Jackett has an indexer for the tracker of the topic.'

/** A feed holds a link with each ampersand in its encoded form. */
function encodeAmpersands(link: string): string {
  return link.replaceAll('&', '&amp;')
}

function createFeed(items: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="1.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:torznab="http://torznab.com/schemas/2015/feed">
  <channel>
    <atom:link href="http://jackett:9117/" rel="self" type="application/rss+xml" />
    <title>AggregateSearch</title>
    ${items}
  </channel>
</rss>`
}

const OTHER_ITEM = `<item>
      <title>Paper Lanterns S02 1080p</title>
      <guid isPermaLink="true">${OTHER_TOPIC_URL}</guid>
      <jackettindexer id="exampletracker">ExampleTracker</jackettindexer>
      <comments>${OTHER_TOPIC_URL}</comments>
      <link>${encodeAmpersands(OTHER_JACKETT_LINK)}</link>
      <torznab:attr name="seeders" value="4" />
    </item>`

const TOPIC_ITEM = `<item>
      <title>Moonlit Harbor S01 1080p</title>
      <guid isPermaLink="true">${TOPIC_URL}</guid>
      <comments>${TOPIC_URL}</comments>
      <link>${encodeAmpersands(JACKETT_LINK)}</link>
      <enclosure url="${encodeAmpersands(JACKETT_LINK)}" length="4325462000" type="application/x-bittorrent" />
      <torznab:attr name="seeders" value="12" />
    </item>`

function getThrownError(run: () => unknown): unknown {
  try {
    run()
  } catch (error) {
    return error
  }
  return undefined
}

function getRejection(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => undefined,
    (error: unknown) => error,
  )
}

function expectOwnerError(error: unknown, message: string) {
  expect(error).toBeInstanceOf(OwnerError)
  expect((error as OwnerError).message).toBe(message)
}

function getTopicAndLink(items: ReturnType<typeof parseFeed>) {
  return items.map(({ topicUrl, link }) => ({ topicUrl, link }))
}

test('a feed with several items gives one pair of a topic and a link for each item', () => {
  expect(getTopicAndLink(parseFeed(createFeed(OTHER_ITEM + TOPIC_ITEM)))).toEqual([
    { topicUrl: OTHER_TOPIC_URL, link: OTHER_JACKETT_LINK },
    { topicUrl: TOPIC_URL, link: JACKETT_LINK },
  ])
})

test('a feed with one item gives a list with one pair', () => {
  expect(getTopicAndLink(parseFeed(createFeed(TOPIC_ITEM)))).toEqual([{ topicUrl: TOPIC_URL, link: JACKETT_LINK }])
})

const RUTRACKER_ITEM = `<item>
      <title>Лунная гавань / Moonlit Harbor [TV] [01-08 из 12] [2026, WEB-DL 1080p] [RUS(int), JAP+Sub]</title>
      <guid>https://rutracker.org/forum/viewtopic.php?t=6877836</guid>
      <jackettindexer id="rutracker">RuTracker.org</jackettindexer>
      <type>semi-private</type>
      <comments>https://rutracker.org/forum/viewtopic.php?t=6877836</comments>
      <pubDate>Fri, 13 Nov 2026 18:02:11 +0000</pubDate>
      <size>21474836480</size>
      <link>${encodeAmpersands(JACKETT_LINK)}</link>
      <category>5070</category>
      <category>101106</category>
      <enclosure url="${encodeAmpersands(JACKETT_LINK)}" length="21474836480" type="application/x-bittorrent" />
      <torznab:attr name="category" value="5070" />
      <torznab:attr name="category" value="101106" />
      <torznab:attr name="seeders" value="318" />
      <torznab:attr name="peers" value="341" />
      <torznab:attr name="infohash" value="6DF940D4D7A9B2EE26F994FB5A2ADA787BE46B5C" />
    </item>`

test('the reader gives the title, the seeders, the size, the categories and the info hash of an item', () => {
  expect(parseFeed(createFeed(RUTRACKER_ITEM))).toEqual([
    {
      title: 'Лунная гавань / Moonlit Harbor [TV] [01-08 из 12] [2026, WEB-DL 1080p] [RUS(int), JAP+Sub]',
      topicUrl: 'https://rutracker.org/forum/viewtopic.php?t=6877836',
      link: JACKETT_LINK,
      seeders: 318,
      size: 21474836480,
      categories: [5070, 101106],
      infoHash: '6df940d4d7a9b2ee26f994fb5a2ada787be46b5c',
    },
  ])
})

test('an item without a size element takes the size of its enclosure', () => {
  const [item] = parseFeed(createFeed(TOPIC_ITEM))

  expect(item).toMatchObject({ title: 'Moonlit Harbor S01 1080p', seeders: 12, size: 4325462000, categories: [] })
})

test('an item without seeders, size, categories and info hash gives empty values', () => {
  const [item] = parseFeed(createFeed(`<item><title>Paper Lanterns</title><guid>${TOPIC_URL}</guid></item>`))

  expect(item).toEqual({
    title: 'Paper Lanterns',
    topicUrl: TOPIC_URL,
    link: '',
    seeders: null,
    size: null,
    categories: [],
    infoHash: null,
  })
})

test('a rutracker row keeps the tracker category as its forum id, and a kinozal row has no forum id', () => {
  const [item] = parseFeed(createFeed(RUTRACKER_ITEM))

  expect(toReleaseRow('rutracker', item!, true)).toEqual({
    provider: 'rutracker',
    title: item!.title,
    topicUrl: 'https://rutracker.org/forum/viewtopic.php?t=6877836',
    topicKey: 'rutracker:6877836',
    downloadUrl: JACKETT_LINK,
    seeders: 318,
    size: 21474836480,
    category: 1106,
    forumId: 1106,
    infoHash: '6df940d4d7a9b2ee26f994fb5a2ada787be46b5c',
  })
  expect(toReleaseRow('kinozal', item!, false)).toMatchObject({ category: 1106, forumId: null })
})

test('a feed without an item gives an empty list', () => {
  expect(parseFeed(createFeed(''))).toEqual([])
})

test('a link with an encoded ampersand in the feed comes out with a plain ampersand', () => {
  const [item] = parseFeed(createFeed(TOPIC_ITEM))

  expect(item!.link).toBe(
    'http://jackett:9117/dl/exampletracker/?jackett_apikey=invented-jackett-key&path=aW52ZW50ZWQ&file=Moonlit',
  )
})

test('the topic of an item is its comments value, or else its guid', () => {
  const items = `
    <item><comments>${TOPIC_URL}</comments><guid>https://exampletracker.org/guid/1</guid></item>
    <item><guid>${OTHER_TOPIC_URL}</guid></item>
    <item><comments></comments><guid>${OTHER_TOPIC_URL}</guid></item>
    <item><title>An item without a topic</title></item>`

  const topicUrls = parseFeed(createFeed(items)).map((item) => item.topicUrl)

  expect(topicUrls).toEqual([TOPIC_URL, OTHER_TOPIC_URL, OTHER_TOPIC_URL, ''])
})

test('items are found at any depth of the answer', () => {
  const feed = `<rss>
    <item><link>https://files.example/1.torrent</link></item>
    <channel>
      <item><link>https://files.example/2.torrent</link></item>
      <results><page>
        <item><link>https://files.example/3.torrent</link></item>
      </page></results>
    </channel>
  </rss>`

  expect(parseFeed(feed).map((item) => item.link)).toEqual([
    'https://files.example/1.torrent',
    'https://files.example/2.torrent',
    'https://files.example/3.torrent',
  ])
})

test('an element with attributes is read, and a name with a prefix is another name', () => {
  const items = `<item>
      <guid isPermaLink="false">${TOPIC_URL}</guid>
      <atom:link href="https://exampletracker.org/feed" rel="self">https://exampletracker.org/feed</atom:link>
      <source><link>https://exampletracker.org/inside-another-element</link></source>
    </item>`

  expect(getTopicAndLink(parseFeed(createFeed(items)))).toEqual([{ topicUrl: TOPIC_URL, link: '' }])
})

test.each([
  ['an empty text', ''],
  ['a JSON text', '{"error": "Invalid API Key"}'],
  ['a login page', '<html><head><meta charset="utf-8"></head><body>Log in to Jackett</body></html>'],
  ['an error element of Jackett', '<error code="100" description="Invalid API Key" />'],
])('%s is no feed and is refused with an error for the owner', (_description, text) => {
  const error = getThrownError(() => parseFeed(text))

  expect(toErrorAnswer(error, [])).toEqual({ status: 400, body: { error: NO_FEED_TEXT } })
})

test('an HTTP error of Jackett names the status and the first 500 bytes of the body, and maps to status 400', () => {
  const body = new TextEncoder().encode(`${'a'.repeat(499)}bcd`)

  const error = toJackettError(401, body)

  expect(error.message).toBe(`Jackett answered 401 to the search: ${'a'.repeat(499)}b`)
  expect(toErrorAnswer(error, []).status).toBe(400)
})

test('an HTTP error of Jackett with an empty body does not end with a colon', () => {
  expect(toJackettError(404, new Uint8Array()).message).toBe('Jackett answered 404 to the search.')
  expect(toJackettError(404, new TextEncoder().encode(' \n')).message).toBe('Jackett answered 404 to the search.')
})

test('the first pair with the topic key of the wanted topic gives the link', () => {
  const items = [
    { topicUrl: OTHER_TOPIC_URL, link: OTHER_JACKETT_LINK },
    { topicUrl: TOPIC_URL, link: JACKETT_LINK },
    { topicUrl: TOPIC_URL, link: DIRECT_LINK },
  ]

  expect(findReleaseLink(items, 'exampletracker:640001')).toBe(JACKETT_LINK)
})

test('a pair of the same topic on another domain ending fits', () => {
  const items = [{ topicUrl: 'https://exampletracker.net/forum/viewtopic.php?t=640001', link: JACKETT_LINK }]

  expect(findReleaseLink(items, 'exampletracker:640001')).toBe(JACKETT_LINK)
})

test('a pair with an empty link is skipped', () => {
  const items = [
    { topicUrl: TOPIC_URL, link: '' },
    { topicUrl: TOPIC_URL, link: JACKETT_LINK },
  ]

  expect(findReleaseLink(items, 'exampletracker:640001')).toBe(JACKETT_LINK)
})

test('no pair of the topic gives no link', () => {
  expect(findReleaseLink([{ topicUrl: OTHER_TOPIC_URL, link: OTHER_JACKETT_LINK }], 'exampletracker:640001')).toBeNull()
  expect(findReleaseLink([{ topicUrl: '', link: JACKETT_LINK }], 'exampletracker:640001')).toBeNull()
  expect(findReleaseLink([], 'exampletracker:640001')).toBeNull()
})

test('the search uses the series title, its alternate titles and the release name, in this sequence', () => {
  expect(getSearchQueries(['Moonlit Harbor', 'Tsuki no Minato', 'Moonlit Harbor S01 1080p'])).toEqual([
    'Moonlit Harbor',
    'Tsuki no Minato',
    'Moonlit Harbor S01 1080p',
  ])
})

test('the search uses the first three texts only', () => {
  const texts = ['Moonlit Harbor', 'Tsuki no Minato', 'Harbor of the Moon', 'Moonlit Harbor S01 1080p']

  expect(getSearchQueries(texts)).toEqual(['Moonlit Harbor', 'Tsuki no Minato', 'Harbor of the Moon'])
})

test('empty values and repeats are omitted from the search texts', () => {
  const texts = ['Moonlit Harbor', '', 'Moonlit Harbor', null, 'Tsuki no Minato', 'Moonlit Harbor S01 1080p']

  expect(getSearchQueries(texts)).toEqual(['Moonlit Harbor', 'Tsuki no Minato', 'Moonlit Harbor S01 1080p'])
  expect(getSearchQueries(['', null])).toEqual([])
})

test('an answer with a success status holds the file', () => {
  expect(getRedirectUrl(DIRECT_LINK, 200, null)).toBeNull()
})

test('a redirect names the next address, also when the location is a path', () => {
  expect(getRedirectUrl(DIRECT_LINK, 302, 'https://mirror.example/moonlit-harbor.torrent')).toBe(
    'https://mirror.example/moonlit-harbor.torrent',
  )
  expect(getRedirectUrl(DIRECT_LINK, 301, '/files/moonlit-harbor.torrent?session=1')).toBe(
    'https://files.example/files/moonlit-harbor.torrent?session=1',
  )
})

test('a redirect to a magnet link is a failure of the link, and the message names the host and never the link', () => {
  const error = getThrownError(() => getRedirectUrl(JACKETT_LINK, 302, MAGNET_LINK))

  expectOwnerError(
    error,
    'The download from jackett:9117 failed: the link leads to a magnet link or to another address that is no http address. Use the magnet link or the topic link of the release.',
  )
})

test('an error status is a failure of the link, and the message names the host and the status', () => {
  const error = getThrownError(() => getRedirectUrl(JACKETT_LINK, 404, null))

  expectOwnerError(
    error,
    'The download from jackett:9117 failed: the answer has the status 404. Check that the link still works.',
  )
})

/** One byte for each character. */
function toBytes(text: string): Uint8Array {
  return Uint8Array.from(text, (character) => character.charCodeAt(0))
}

const TORRENT_BYTES = toBytes('d4:infod6:lengthi42e4:name18:Moonlit Harbor.mkvee')
const LOGIN_PAGE_BYTES = toBytes('<html><body>Log in to download this file</body></html>')
/** The torrent of TORRENT_BYTES. The info hash is the SHA-1 of the bytes of its info value. */
const TORRENT = {
  infoHash: '401b8f61cdf55ee308ab0e2086bd7643df78cb9f',
  name: 'Moonlit Harbor.mkv',
  comment: '',
  files: [{ name: 'Moonlit Harbor.mkv', size: 42 }],
}

/**
 * No test calls a tracker or Jackett. These two functions stand in for the download of a link and for the search
 * of Jackett, and they answer with the values of the case. A link or a query that the case does not list is an
 * unexpected error, so a download or a search that must not happen fails the case.
 */
function createCalls(files: Record<string, Uint8Array | Error>, feeds: Record<string, string | Error> = {}) {
  const answer = <Value>(values: Record<string, Value | Error>, key: string): Promise<Value> => {
    const value = values[key]
    if (value === undefined) return Promise.reject(new Error(`The case does not expect the request ${key}.`))
    return value instanceof Error ? Promise.reject(value) : Promise.resolve(value)
  }
  return {
    getFile: (url: string) => answer(files, url),
    getFeed: (query: string) => answer(feeds, query),
  }
}

function createRequest(fields: Partial<TorrentRequest>): TorrentRequest {
  return { url: null, topicUrl: null, queries: ['Moonlit Harbor', 'Tsuki no Minato'], ...fields }
}

test('a link without a topic key is downloaded directly, and Jackett is not searched', async () => {
  const calls = createCalls({ [DIRECT_LINK]: TORRENT_BYTES })

  const torrent = await getTorrent(createRequest({ url: DIRECT_LINK }), calls)

  expect(torrent).toEqual({ torrentBytes: TORRENT_BYTES, torrent: TORRENT, downloadUrl: DIRECT_LINK })
})

test('a login page with a success status is a failure of the link', async () => {
  const calls = createCalls({ [JACKETT_LINK]: LOGIN_PAGE_BYTES })

  const error = await getRejection(getTorrent(createRequest({ url: JACKETT_LINK }), calls))

  expectOwnerError(error, NO_TORRENT_TEXT)
})

test('the failure of a direct link is the message when the request has no topic link with a topic key', async () => {
  const failure = new OwnerError('files.example did not answer within 180 seconds.')
  const calls = createCalls({ [DIRECT_LINK]: failure })
  const request = createRequest({ url: DIRECT_LINK, topicUrl: 'https://exampletracker.org/forum/index.php' })

  const error = await getRejection(getTorrent(request, calls))

  expectOwnerError(error, 'files.example did not answer within 180 seconds.')
})

test('a topic is searched through Jackett, one query after another, until an item of the topic is found', async () => {
  const calls = createCalls(
    { [JACKETT_LINK]: TORRENT_BYTES },
    { 'Moonlit Harbor': createFeed(OTHER_ITEM), 'Tsuki no Minato': createFeed(OTHER_ITEM + TOPIC_ITEM) },
  )

  const torrent = await getTorrent(createRequest({ url: TOPIC_URL }), calls)

  expect(torrent).toEqual({ torrentBytes: TORRENT_BYTES, torrent: TORRENT, downloadUrl: JACKETT_LINK })
})

test('the search ends at the first query that finds the topic', async () => {
  // The stand-in has no feed for the second query, so a second search would fail the case.
  const calls = createCalls({ [JACKETT_LINK]: TORRENT_BYTES }, { 'Moonlit Harbor': createFeed(TOPIC_ITEM) })

  const torrent = await getTorrent(createRequest({ url: TOPIC_URL }), calls)

  expect(torrent.downloadUrl).toBe(JACKETT_LINK)
})

test('a download link of a topic is not downloaded directly', async () => {
  // The stand-in has no answer for the download link of the tracker, so a direct download would fail the case.
  const calls = createCalls({ [JACKETT_LINK]: TORRENT_BYTES }, { 'Moonlit Harbor': createFeed(TOPIC_ITEM) })
  const request = createRequest({ url: 'https://exampletracker.org/forum/dl.php?t=640001' })

  const torrent = await getTorrent(request, calls)

  expect(torrent.downloadUrl).toBe(JACKETT_LINK)
})

test('a failed direct link continues with the search for the topic link of the request', async () => {
  const calls = createCalls(
    { [DIRECT_LINK]: LOGIN_PAGE_BYTES, [JACKETT_LINK]: TORRENT_BYTES },
    { 'Moonlit Harbor': createFeed(TOPIC_ITEM) },
  )

  const torrent = await getTorrent(createRequest({ url: DIRECT_LINK, topicUrl: TOPIC_URL }), calls)

  expect(torrent).toEqual({ torrentBytes: TORRENT_BYTES, torrent: TORRENT, downloadUrl: JACKETT_LINK })
})

test('when no item fits, the message says that Jackett found no release and names the queries', async () => {
  const calls = createCalls({}, { 'Moonlit Harbor': createFeed(OTHER_ITEM), 'Tsuki no Minato': createFeed('') })

  const error = await getRejection(getTorrent(createRequest({ url: TOPIC_URL }), calls))

  expectOwnerError(
    error,
    `Jackett found no release for the topic exampletracker:640001 when it searched for "Moonlit Harbor" and "Tsuki no Minato". ${CHECK_INDEXER_TEXT}`,
  )
})

test('after a failed direct link and a search without a fitting item the message joins both reasons', async () => {
  const calls = createCalls({ [JACKETT_LINK]: LOGIN_PAGE_BYTES }, { 'Moonlit Harbor': createFeed(OTHER_ITEM) })
  const request = createRequest({ url: JACKETT_LINK, topicUrl: TOPIC_URL, queries: ['Moonlit Harbor'] })

  const error = await getRejection(getTorrent(request, calls))

  expectOwnerError(
    error,
    `${NO_TORRENT_TEXT} Jackett found no release for the topic exampletracker:640001 when it searched for "Moonlit Harbor". ${CHECK_INDEXER_TEXT}`,
  )
  expect((error as OwnerError).message).not.toContain(JACKETT_KEY)
  expect((error as OwnerError).message).not.toContain('jackett_apikey')
})

test.each([
  ['a missing link', null],
  ['an empty text', ''],
  ['a text that is no link', 'Moonlit Harbor S01 1080p'],
  ['a magnet link', MAGNET_LINK],
])('%s is neither a torrent link nor a tracker topic', async (_description, url) => {
  const error = await getRejection(getTorrent(createRequest({ url }), createCalls({})))

  expectOwnerError(error, 'The URL is neither a torrent link nor a tracker topic.')
})

test('an error of the Jackett search ends the sequence with that error', async () => {
  const searchError = new OwnerError('Jackett answered 500 to the search: the indexer failed')
  const calls = createCalls(
    { [JACKETT_LINK]: TORRENT_BYTES },
    { 'Moonlit Harbor': searchError, 'Tsuki no Minato': createFeed(TOPIC_ITEM) },
  )

  const error = await getRejection(getTorrent(createRequest({ url: TOPIC_URL }), calls))

  expect(error).toBe(searchError)
})

test('an answer of Jackett that is no feed ends the sequence and does not count as an empty result', async () => {
  const calls = createCalls(
    { [JACKETT_LINK]: TORRENT_BYTES },
    { 'Moonlit Harbor': '<html><body>Log in', 'Tsuki no Minato': createFeed(TOPIC_ITEM) },
  )

  const error = await getRejection(getTorrent(createRequest({ url: TOPIC_URL }), calls))

  expectOwnerError(error, NO_FEED_TEXT)
})

test('an error of the link that Jackett returned ends the sequence with that error', async () => {
  const calls = createCalls(
    { [JACKETT_LINK]: LOGIN_PAGE_BYTES },
    { 'Moonlit Harbor': createFeed(TOPIC_ITEM), 'Tsuki no Minato': createFeed(TOPIC_ITEM) },
  )

  const error = await getRejection(getTorrent(createRequest({ url: TOPIC_URL }), calls))

  expectOwnerError(error, NO_TORRENT_TEXT)
})

test('a link of Jackett that is no http link is an error for the owner', async () => {
  const magnetItem = `<item><guid>${TOPIC_URL}</guid><link>${encodeAmpersands(MAGNET_LINK)}</link></item>`
  const calls = createCalls({}, { 'Moonlit Harbor': createFeed(magnetItem) })

  const error = await getRejection(getTorrent(createRequest({ url: TOPIC_URL }), calls))

  expectOwnerError(
    error,
    'Jackett returned a link for the release that is no http link, so it serves no .torrent file. Use the magnet link of the release.',
  )
})
