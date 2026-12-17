import { expect, test } from 'bun:test'
import { OwnerError } from '../errors'
import type { NetworkCalls } from './jackett'
import { createConfiguredProviders } from './registry'

const JACKETT_KEY = 'k9x2m4q8w1z7r5t3v6y0b8n4c2j1h5g3'
const JACKETT_LINK = `http://jackett:9117/dl/rutracker/?jackett_apikey=${JACKETT_KEY}&path=aW52ZW50ZWQ&file=Moonlit`
const RUTRACKER_TOPIC_URL = 'https://rutracker.org/forum/viewtopic.php?t=6877836'
const KINOZAL_TOPIC_URL = 'https://kinozal.tv/details.php?id=2051234'
const LOGIN_PAGE = new TextEncoder().encode('<html><body>Log in to download this file</body></html>')

const CONFIG = {
  jackettUrl: 'http://jackett:9117',
  jackettApiKey: JACKETT_KEY,
  jackettRutrackerIndexer: 'rutracker',
  jackettKinozalIndexer: 'kinozal',
  rutrackerForums: [1106, 2491],
}

const EMPTY_FEED = '<?xml version="1.0" encoding="UTF-8"?><rss version="1.0"><channel></channel></rss>'

function createFeed(topicUrl: string): string {
  const link = JACKETT_LINK.replaceAll('&', '&amp;')
  return `<rss version="1.0"><channel><item><title>Moonlit Harbor</title><comments>${topicUrl}</comments><link>${link}</link></item></channel></rss>`
}

/** No test calls Jackett or a tracker. The calls keep each requested address and answer with the values of the case. */
function createCalls(feed = EMPTY_FEED, file: Uint8Array = LOGIN_PAGE) {
  const searchUrls: URL[] = []
  const fileUrls: string[] = []
  const calls: NetworkCalls = {
    getText: (url) => {
      searchUrls.push(new URL(url))
      return Promise.resolve(feed)
    },
    getFile: (url) => {
      fileUrls.push(url)
      return Promise.resolve(file)
    },
  }
  return { calls, searchUrls, fileUrls }
}

function getRejection(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => undefined,
    (error: unknown) => error,
  )
}

test('a rutracker search asks only the rutracker indexer and the categories of series', async () => {
  const { calls, searchUrls } = createCalls()
  const registry = createConfiguredProviders({ ...CONFIG, providers: ['rutracker'] }, calls)

  await registry.providers[0]!.searchTitle('Moonlit Harbor', 'series')

  expect(searchUrls.map((url) => url.pathname)).toEqual(['/api/v2.0/indexers/rutracker/results/torznab/api'])
  expect(searchUrls[0]!.searchParams.get('cat')).toBe('5000')
  expect(searchUrls[0]!.searchParams.get('t')).toBe('search')
  expect(searchUrls[0]!.searchParams.get('q')).toBe('Moonlit Harbor')
})

test('a kinozal search asks only the kinozal indexer and the categories of series', async () => {
  const { calls, searchUrls } = createCalls()
  const registry = createConfiguredProviders({ ...CONFIG, providers: ['kinozal'] }, calls)

  await registry.providers[0]!.searchTitle('Лунная гавань', 'series')

  expect(searchUrls.map((url) => url.pathname)).toEqual(['/api/v2.0/indexers/kinozal/results/torznab/api'])
  expect(searchUrls[0]!.searchParams.get('cat')).toBe('5000')
})

test('the indexer of a provider comes from its variable', async () => {
  const { calls, searchUrls } = createCalls()
  const config = { ...CONFIG, jackettRutrackerIndexer: 'rutracker-patched', providers: ['rutracker' as const] }

  await createConfiguredProviders(config, calls).providers[0]!.searchTitle('Moonlit Harbor', 'series')

  expect(searchUrls[0]!.pathname).toBe('/api/v2.0/indexers/rutracker-patched/results/torznab/api')
})

test('a provider that PROVIDERS does not list is absent, and a search of every provider never calls it', async () => {
  const { calls, searchUrls } = createCalls()
  const registry = createConfiguredProviders({ ...CONFIG, providers: ['kinozal'] }, calls)

  await Promise.all(registry.providers.map((provider) => provider.searchTitle('Moonlit Harbor', 'series')))

  expect(registry.providers.map((provider) => provider.name)).toEqual(['kinozal'])
  expect(registry.findProviderOfSource({ provider: 'rutracker' })).toBeUndefined()
  expect(registry.findProviderOfSource({ provider: 'kinozal' })?.name).toBe('kinozal')
  expect(searchUrls.map((url) => url.pathname)).toEqual(['/api/v2.0/indexers/kinozal/results/torznab/api'])
})

test('the topic of a provider that is off gets no call and fails with an error that names PROVIDERS', async () => {
  const { calls, searchUrls, fileUrls } = createCalls()
  const registry = createConfiguredProviders({ ...CONFIG, providers: ['kinozal'] }, calls)
  const request = { url: null, topicUrl: RUTRACKER_TOPIC_URL, queries: ['Moonlit Harbor'] }

  const error = await getRejection(registry.getTorrent('rutracker', request))

  expect(error).toEqual(
    new OwnerError(
      'No provider that is on can get the topic rutracker:6877836. ' +
        "Add the provider of its tracker to PROVIDERS in 'Settings', or use a download link of the release.",
    ),
  )
  expect(searchUrls).toEqual([])
  expect(fileUrls).toEqual([])
})

test('a download link without a provider is downloaded directly, and no indexer is searched', async () => {
  const { calls, searchUrls, fileUrls } = createCalls()
  const registry = createConfiguredProviders({ ...CONFIG, providers: ['rutracker', 'kinozal'] }, calls)
  const request = { url: 'https://files.example/paper-lanterns.torrent', topicUrl: null, queries: [] }

  await getRejection(registry.getTorrent(null, request))

  expect(fileUrls).toEqual(['https://files.example/paper-lanterns.torrent'])
  expect(searchUrls).toEqual([])
})

test.each([
  ['a provider that is off', 'kinozal' as const],
  ['a link without a provider', null],
])('the Jackett link of %s is never downloaded, and the error names PROVIDERS', async (_description, providerName) => {
  const { calls, searchUrls, fileUrls } = createCalls()
  const registry = createConfiguredProviders({ ...CONFIG, providers: ['rutracker'] }, calls)
  const request = { url: JACKETT_LINK, topicUrl: null, queries: ['Moonlit Harbor'] }

  const error = await getRejection(registry.getTorrent(providerName, request))

  expect(error).toEqual(
    new OwnerError(
      'No provider that is on can get the release. ' +
        "Add the provider of its tracker to PROVIDERS in 'Settings', or use a download link of the release.",
    ),
  )
  expect(searchUrls).toEqual([])
  expect(fileUrls).toEqual([])
})

test('a link without a provider is downloaded directly also when it has a topic parameter', async () => {
  const { calls, searchUrls, fileUrls } = createCalls()
  const registry = createConfiguredProviders({ ...CONFIG, providers: ['rutracker', 'kinozal'] }, calls)
  const request = { url: 'https://nnmclub.to/forum/download.php?id=7702', topicUrl: null, queries: [] }

  await getRejection(registry.getTorrent(null, request))

  expect(fileUrls).toEqual(['https://nnmclub.to/forum/download.php?id=7702'])
  expect(searchUrls).toEqual([])
})

test.each([
  ['a failed download of a link of the provider', 'rutracker' as const, createFeed(RUTRACKER_TOPIC_URL)],
  ['a search that finds no release', 'rutracker' as const, EMPTY_FEED],
  ['a provider that is off', 'kinozal' as const, EMPTY_FEED],
])('the error text of %s holds no Jackett API key', async (_description, providerName, feed) => {
  const { calls } = createCalls(feed)
  const registry = createConfiguredProviders({ ...CONFIG, providers: ['rutracker'] }, calls)
  const topicUrl = providerName === 'kinozal' ? KINOZAL_TOPIC_URL : RUTRACKER_TOPIC_URL
  const request = { url: JACKETT_LINK, topicUrl, queries: ['Moonlit Harbor'] }

  const error = await getRejection(registry.getTorrent(providerName, request))

  expect(error).toBeInstanceOf(OwnerError)
  expect((error as OwnerError).message).not.toContain(JACKETT_KEY)
  expect((error as OwnerError).message).not.toContain('apikey')
})

// The search for the movie 'The Cat in the Hat' found the PC games of that name, because it asked every category.
test.each([
  ['movie', '2000'],
  ['animeMovie', '2000,5070'],
] as const)('a title search for a %s asks only the categories of movies', async (kind, categories) => {
  const { calls, searchUrls } = createCalls()
  const registry = createConfiguredProviders({ ...CONFIG, providers: ['rutracker', 'kinozal'] }, calls)

  await Promise.all(registry.providers.map((provider) => provider.searchTitle('The Cat in the Hat', kind)))

  expect(searchUrls.map((url) => url.searchParams.get('cat'))).toEqual([categories, categories])
})

function createIndexerCalls(answer: string) {
  const urls: URL[] = []
  const calls: NetworkCalls = {
    getText: (url) => (urls.push(new URL(url)), Promise.resolve(answer)),
    getFile: () => Promise.reject(new Error('The case does not expect this call.')),
  }
  return { calls, urls }
}

const INDEXER_LIST = (rutracker: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><indexers><indexer id="kinozal" configured="true"><title>Kinozal</title></indexer><indexer id="rutracker" configured="${rutracker}"><title>RuTracker.org</title></indexer></indexers>`
const WRONG_KEY_ANSWER = '<?xml version="1.0" encoding="UTF-8"?><error code="100" description="Invalid API Key" />'

test('the indexer check asks the Torznab route for the set up indexers with the key, and it gives the name of the indexer', async () => {
  const { calls, urls } = createIndexerCalls(INDEXER_LIST('true'))
  const registry = createConfiguredProviders({ ...CONFIG, providers: ['rutracker', 'nyaa'] }, calls)

  const names = await Promise.all(registry.providers.flatMap((provider) => (provider.checkIndexer ? [provider.checkIndexer()] : [])))

  expect(names).toEqual(['rutracker'])
  expect(urls[0]!.pathname).toBe('/api/v2.0/indexers/all/results/torznab/api')
  expect(urls[0]!.searchParams.get('t')).toBe('indexers')
  expect(urls[0]!.searchParams.get('configured')).toBe('true')
  expect(urls[0]!.searchParams.get('apikey')).toBe(JACKETT_KEY)
})

test('a provider that is off has no indexer check, and nyaa has none', () => {
  const { calls } = createIndexerCalls('<indexers />')
  const registry = createConfiguredProviders({ ...CONFIG, providers: ['nyaa'] }, calls)

  expect(registry.providers.map((provider) => provider.checkIndexer)).toEqual([undefined])
})

test('an indexer that Jackett has not set up fails the check with the name of the indexer', async () => {
  const { calls } = createIndexerCalls(INDEXER_LIST('false'))
  const registry = createConfiguredProviders({ ...CONFIG, providers: ['rutracker'] }, calls)

  const error = await getRejection(registry.providers[0]!.checkIndexer!())

  expect((error as OwnerError).message).toContain('"rutracker"')
})

test('the error document of a wrong key fails the check with the reason of Jackett and the advice for the key', async () => {
  const { calls } = createIndexerCalls(WRONG_KEY_ANSWER)
  const registry = createConfiguredProviders({ ...CONFIG, providers: ['kinozal'] }, calls)

  const error = await getRejection(registry.providers[0]!.checkIndexer!())

  expect((error as OwnerError).message).toBe("Jackett refused the request: Invalid API Key. Check the API key of Jackett in 'Settings'.")
})

test.each([
  ['a login page', '<html><body>Jackett login</body></html>'],
  ['a JSON text', '[{"id":"kinozal","configured":true}]'],
])('%s fails the indexer check with the advice for the address, and without the key', async (_description, answer) => {
  const { calls } = createIndexerCalls(answer)
  const registry = createConfiguredProviders({ ...CONFIG, providers: ['kinozal'] }, calls)

  const error = await getRejection(registry.providers[0]!.checkIndexer!())

  expect((error as OwnerError).message).toContain('Check that JACKETT_URL is the address of Jackett')
  expect((error as OwnerError).message).not.toContain(JACKETT_KEY)
})

test('without a Jackett API key every read of a Jackett provider is refused and sends no request', async () => {
  const { calls, searchUrls, fileUrls } = createCalls()
  const registry = createConfiguredProviders({ ...CONFIG, jackettApiKey: '', providers: ['rutracker', 'kinozal', 'nyaa'] }, calls)
  const [rutracker, kinozal] = registry.providers

  const failures = [
    await getRejection(rutracker!.searchTitle('Moonlit Harbor', 'series')),
    await getRejection(kinozal!.getTorrent({ url: JACKETT_LINK, topicUrl: KINOZAL_TOPIC_URL, queries: [] })),
    await getRejection(rutracker!.readForumFeed!(1106)),
  ]

  for (const failure of failures) {
    expect(failure).toBeInstanceOf(OwnerError)
    expect((failure as OwnerError).message).toBe("The API key of Jackett is not set. Enter it in 'Settings'.")
  }
  expect(searchUrls).toEqual([])
  expect(fileUrls).toEqual([])
  expect(rutracker!.name).toBe('rutracker')
})

test.each(['https://nyaa.si/view/2060192', 'https://nyaa.si/view/2060192#comments'])(
  'the page link %s of a nyaa release downloads the .torrent file of the release',
  async (url) => {
    const { calls, fileUrls } = createCalls()
    const registry = createConfiguredProviders({ ...CONFIG, providers: ['nyaa'] }, calls)

    await getRejection(registry.getTorrent(null, { url, topicUrl: null, queries: [] }))

    expect(fileUrls).toEqual(['https://nyaa.si/download/2060192.torrent'])
  },
)
