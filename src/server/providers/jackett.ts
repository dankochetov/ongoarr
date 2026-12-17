import { getTopicKey } from '../../shared/topic-key'
import type { Config } from '../config'
import { OwnerError } from '../errors'
import { fetchWithDeadline } from '../http'
import { getCheckedTorrent, getFile, isHttpLink } from './link-download'
import type { GetFile } from './link-download'
import type { FetchedTorrent, Provider, ProviderName, ReleaseRow, TitleSearchKind, TorrentRequest } from './provider'

const DEADLINE_SECONDS = 180

/** Jackett gives each category of a tracker the id of the tracker category plus this number. */
const TRACKER_CATEGORY_START = 100000

const queryList = new Intl.ListFormat('en', { type: 'conjunction' })

/** One item of the search answer of Jackett. A text that the item does not have is empty, and a number is null. */
export type FeedItem = {
  title: string
  topicUrl: string
  link: string
  seeders: number | null
  size: number | null
  /** The category ids of the item, in the form of Jackett, without repeats. */
  categories: number[]
  infoHash: string | null
}

function isElement(child: Bun.XML.Node['children'][number]): child is Bun.XML.Node {
  return typeof child === 'object' && 'name' in child
}

export function findItems(element: Bun.XML.Node): Bun.XML.Node[] {
  return element.children.filter(isElement).flatMap((child) => [
    ...(child.name === 'item' ? [child] : []),
    ...findItems(child),
  ])
}

export function getChildren(element: Bun.XML.Node, name: string): Bun.XML.Node[] {
  return element.children.filter(isElement).filter((item) => item.name === name)
}

/** The reader has already decoded the XML entities. */
function getText(element: Bun.XML.Node | undefined): string {
  const texts = element?.children.filter((part) => typeof part === 'string') ?? []
  return texts.join('').trim()
}

/** The text of the first direct child with the name. */
export function getChildText(element: Bun.XML.Node, name: string): string {
  return getText(getChildren(element, name)[0])
}

/** The values of the Torznab attributes with the name. */
function getAttributeValues(element: Bun.XML.Node, name: string): string[] {
  return getChildren(element, 'torznab:attr').flatMap((child) =>
    child.attributes.name === name && child.attributes.value !== undefined ? [child.attributes.value.trim()] : [],
  )
}

function toWholeNumber(text: string | undefined): number | null {
  return text !== undefined && /^\d+$/.test(text) ? Number(text) : null
}

function readItem(item: Bun.XML.Node): FeedItem {
  const categoryTexts = [
    ...getChildren(item, 'category').map(getText),
    ...getAttributeValues(item, 'category'),
  ]
  const enclosureLength = getChildren(item, 'enclosure')[0]?.attributes.length
  return {
    title: getChildText(item, 'title'),
    topicUrl: getChildText(item, 'comments') || getChildText(item, 'guid'),
    link: getChildText(item, 'link'),
    seeders: toWholeNumber(getAttributeValues(item, 'seeders')[0]),
    size: toWholeNumber(getChildText(item, 'size') || enclosureLength),
    categories: [...new Set(categoryTexts.map(toWholeNumber).filter((category) => category !== null))],
    infoHash: toInfoHash(getAttributeValues(item, 'infohash')[0]),
  }
}

/** The info hash in lower case, or null for a text that is not 40 hexadecimal digits. */
export function toInfoHash(text: string | null | undefined): string | null {
  const infoHash = text?.toLowerCase()
  return infoHash && /^[0-9a-f]{40}$/.test(infoHash) ? infoHash : null
}

/** Reads the search answer of Jackett. The topic of an item is its comments value, or else its guid. */
export function parseFeed(text: string): FeedItem[] {
  let root: Bun.XML.Node | undefined
  try {
    root = Bun.XML.parse(text, { compact: false })
  } catch {
    // The reader refuses a text that is no XML, for example a login page or a JSON text.
  }
  if (root?.name !== 'rss') {
    throw new OwnerError(
      "Jackett did not answer with a feed. Check that JACKETT_URL is the address of Jackett and that JACKETT_API_KEY is its API key. Both are in 'Settings'.",
    )
  }
  return findItems(root).map(readItem)
}

/** The category of the tracker, which Jackett gives next to its own categories. */
function getTrackerCategory(item: FeedItem): number | null {
  const category = item.categories.find((value) => value >= TRACKER_CATEGORY_START)
  return category === undefined ? null : category - TRACKER_CATEGORY_START
}

/** A rutracker category is a forum id. A provider without forums gives no forum id. */
export function toReleaseRow(provider: ProviderName, item: FeedItem, hasForums: boolean): ReleaseRow {
  const category = getTrackerCategory(item)
  return {
    provider,
    title: item.title,
    topicUrl: item.topicUrl || null,
    topicKey: getTopicKey(item.topicUrl),
    downloadUrl: item.link || null,
    seeders: item.seeders,
    size: item.size,
    category,
    forumId: hasForums ? category : null,
    infoHash: item.infoHash,
  }
}

/** The link of the first item of the topic. An item without a link is skipped. */
export function findReleaseLink(
  items: readonly Pick<FeedItem, 'topicUrl' | 'link'>[],
  topicKey: string,
): string | null {
  return items.find((item) => item.link !== '' && getTopicKey(item.topicUrl) === topicKey)?.link ?? null
}

export function toJackettError(status: number, body: Uint8Array): OwnerError {
  const text = new TextDecoder().decode(body.subarray(0, 500)).trim()
  return new OwnerError(`Jackett answered ${status} to the search${text === '' ? '.' : `: ${text}`}`)
}

type Calls = {
  getFile: GetFile
  /** Gives the text of the answer of Jackett for one query. */
  getFeed: (query: string) => Promise<string>
}

/**
 * Gets the .torrent file for a link. A link without a topic key is downloaded directly. A topic is searched through
 * Jackett, because a download link of a tracker needs a session there. An error of the search or of the link that
 * Jackett returned ends the sequence.
 */
export async function getTorrent(request: TorrentRequest, calls: Calls): Promise<FetchedTorrent> {
  const { url, topicUrl, queries } = request
  let directFailure: string | null = null
  if (isHttpLink(url) && getTopicKey(url) === null) {
    try {
      return await getCheckedTorrent(url, calls.getFile)
    } catch (error) {
      if (!(error instanceof OwnerError)) throw error
      directFailure = error.message
    }
  }
  const topicKey = getTopicKey(topicUrl) ?? getTopicKey(url)
  if (topicKey === null) {
    throw new OwnerError(directFailure ?? 'The URL is neither a torrent link nor a tracker topic.')
  }
  for (const query of queries) {
    const link = findReleaseLink(parseFeed(await calls.getFeed(query)), topicKey)
    if (link === null) continue
    if (!isHttpLink(link)) {
      throw new OwnerError(
        'Jackett returned a link for the release that is no http link, so it serves no .torrent file. Use the magnet link of the release.',
      )
    }
    return getCheckedTorrent(link, calls.getFile)
  }
  const quotedQueries = queryList.format(queries.map((query) => `"${query}"`))
  const noRelease =
    `Jackett found no release for the topic ${topicKey} when it searched for ${quotedQueries}. ` +
    'Check that Jackett has an indexer for the tracker of the topic.'
  throw new OwnerError(directFailure === null ? noRelease : `${directFailure} ${noRelease}`)
}

export type JackettAccess = Pick<Config, 'jackettUrl' | 'jackettApiKey'>

/**
 * The Torznab categories that Jackett maps the forums of a tracker to. Without them a search also finds games, music
 * and books of the same name. Rutracker keeps anime movies in its anime forums, which have the anime category 5070.
 */
const KIND_CATEGORIES: Record<TitleSearchKind, readonly number[]> = {
  series: [5000],
  movie: [2000],
  animeMovie: [2000, 5070],
}

/** The address of a search of one indexer. It holds the API key, so no error text names it. */
export function getSearchUrl(
  { jackettUrl, jackettApiKey }: JackettAccess,
  indexer: string,
  query: string,
  trackerCategories: readonly number[],
  standardCategories: readonly number[] = [],
): string {
  const parameters = new URLSearchParams({ apikey: jackettApiKey, t: 'search', q: query })
  const categories = [...standardCategories, ...trackerCategories.map((category) => category + TRACKER_CATEGORY_START)]
  if (categories.length > 0) parameters.set('cat', categories.join(','))
  return `${jackettUrl}/api/v2.0/indexers/${encodeURIComponent(indexer)}/results/torznab/api?${parameters}`
}

/** The list of the indexers that Jackett has set up. The Torznab route takes the API key, and the UI route needs cookies. */
export function getIndexerListUrl({ jackettUrl, jackettApiKey }: JackettAccess): string {
  const parameters = new URLSearchParams({ t: 'indexers', configured: 'true', apikey: jackettApiKey })
  return `${jackettUrl}/api/v2.0/indexers/all/results/torznab/api?${parameters}`
}

/** Jackett answers a wrong key with the status 200 and an error document. */
export function readConfiguredIndexers(text: string): string[] {
  let root: Bun.XML.Node | undefined
  try {
    root = Bun.XML.parse(text, { compact: false })
  } catch {
    // The reader refuses a text that is no XML, for example a login page or a JSON text.
  }
  if (root?.name === 'error') {
    const reason = root.attributes.description?.trim() || 'no reason given'
    throw new OwnerError(`Jackett refused the request: ${reason}. Check the API key of Jackett in 'Settings'.`)
  }
  if (root?.name !== 'indexers') {
    throw new OwnerError(
      "Jackett did not answer with a list of indexers. Check that JACKETT_URL is the address of Jackett and that JACKETT_API_KEY is its API key. Both are in 'Settings'.",
    )
  }
  return getChildren(root, 'indexer').flatMap((indexer) =>
    indexer.attributes.configured === 'true' && indexer.attributes.id ? [indexer.attributes.id] : [],
  )
}

async function getFeedText(url: string): Promise<string> {
  const response = await fetchWithDeadline('Jackett', url, { method: 'GET' }, DEADLINE_SECONDS)
  if (!response.ok) throw toJackettError(response.status, await response.bytes())
  return response.text()
}

/** The calls of a provider to the network. A test gives its own calls. */
export type NetworkCalls = { getFile: GetFile; getText: (url: string) => Promise<string> }

const networkCalls: NetworkCalls = { getFile, getText: getFeedText }

export type IndexerSettings = {
  name: ProviderName
  indexer: string
  /** `true` if the category of a row is the forum of its topic. */
  hasForums: boolean
}

/** A provider that searches and downloads through one Jackett indexer. */
export function createJackettProvider(
  access: JackettAccess,
  { name, indexer, hasForums }: IndexerSettings,
  calls: NetworkCalls = networkCalls,
): Provider {
  const readFeed = (query: string, categories: readonly number[]) =>
    calls.getText(getSearchUrl(access, indexer, query, categories))
  return {
    name,
    capabilities: ['titleSearch', 'torrentDownload'],
    checkIndexer: async () => {
      if (!readConfiguredIndexers(await calls.getText(getIndexerListUrl(access))).includes(indexer)) {
        throw new OwnerError(
          `Jackett has no set up indexer "${indexer}". Set it up in Jackett, or correct the indexer name in 'Settings'.`,
        )
      }
      return indexer
    },
    searchTitle: async (query, kind) => {
      const text = await calls.getText(getSearchUrl(access, indexer, query, [], KIND_CATEGORIES[kind]))
      return parseFeed(text).map((item) => toReleaseRow(name, item, hasForums))
    },
    getTorrent: (request) => getTorrent(request, { getFile: calls.getFile, getFeed: (query) => readFeed(query, []) }),
  }
}
