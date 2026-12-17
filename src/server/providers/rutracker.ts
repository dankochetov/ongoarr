import { z } from 'zod'
import { parseMagnetLink } from '../../shared/magnet'
import { getTopicKey } from '../../shared/topic-key'
import type { Config } from '../config'
import { OwnerError } from '../errors'
import { fetchWithDeadline } from '../http'
import { createJackettProvider, getChildText, getChildren, toInfoHash } from './jackett'
import type { NetworkCalls } from './jackett'
import type { Provider, ReleaseRow } from './provider'

type RutrackerConfig = Pick<Config, 'jackettUrl' | 'jackettApiKey' | 'jackettRutrackerIndexer' | 'rutrackerForums'>

const FEED_URL = 'https://feed.rutracker.cc/atom/f'
const HASH_LIST_URL = 'https://api.rutracker.cc/v1/static/pvc/f'
const DEADLINE_SECONDS = 60

export function getForumFeedUrl(forumId: number): string {
  return `${FEED_URL}/${forumId}.atom`
}

export function getHashListUrl(forumId: number): string {
  return `${HASH_LIST_URL}/${forumId}`
}

/**
 * Reads the Atom feed of one forum. The topic link of an entry is its link with a topic key, and the info hash comes
 * from its magnet link. The topic link is also the download link, because the provider gets the torrent of a topic
 * through Jackett.
 */
export function parseForumFeed(text: string, forumId: number): ReleaseRow[] {
  let root: Bun.XML.Node | undefined
  try {
    root = Bun.XML.parse(text, { compact: false })
  } catch {
    // The reader refuses a text that is no XML, for example the page of a protection against attacks.
  }
  if (root?.name !== 'feed') {
    throw new OwnerError(`The rutracker feed of the forum ${forumId} did not answer with an Atom feed. The service reads it again in the next round.`)
  }
  return getChildren(root, 'entry').flatMap((entry) => {
    const links = getChildren(entry, 'link').flatMap((link) => (link.attributes.href ? [link.attributes.href] : []))
    const topicUrl = links.find((link) => getTopicKey(link) !== null)
    if (topicUrl === undefined) return []
    const magnetLink = links.find((link) => link.startsWith('magnet:'))
    const row: ReleaseRow = {
      provider: 'rutracker',
      title: getChildText(entry, 'title'),
      topicUrl,
      topicKey: getTopicKey(topicUrl),
      downloadUrl: topicUrl,
      seeders: null,
      size: null,
      category: forumId,
      forumId,
      infoHash: magnetLink === undefined ? null : (parseMagnetLink(magnetLink)?.infoHash ?? null),
    }
    return [row]
  })
}

/** The hash list names its columns one time in 'format' and gives one array of values for each topic id. */
const hashListSchema = z.object({
  format: z.object({ topic_id: z.array(z.string()) }),
  result: z.record(z.string(), z.array(z.unknown()).nullable()),
})

/** Reads the hash list of one forum. A topic without a valid info hash is left out. */
export function parseHashList(text: string, forumId: number): Map<string, string> {
  const problem = `The rutracker hash list of the forum ${forumId} has an unknown form, so the check downloads the torrent.`
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new OwnerError(problem)
  }
  const parsed = hashListSchema.safeParse(value)
  const hashColumn = parsed.data?.format.topic_id.indexOf('info_hash') ?? -1
  if (!parsed.success || hashColumn === -1) throw new OwnerError(problem)
  return new Map(
    Object.entries(parsed.data.result).flatMap(([topicId, values]) => {
      const infoHash = toInfoHash(String(values?.[hashColumn] ?? ''))
      return infoHash === null ? [] : [[topicId, infoHash] as const]
    }),
  )
}

async function getPublicText(url: string): Promise<string> {
  const host = new URL(url).host
  const response = await fetchWithDeadline(host, url, { method: 'GET', headers: { 'User-Agent': 'ongoarr' } }, DEADLINE_SECONDS)
  if (!response.ok) throw new OwnerError(`${host} answered with the status ${response.status}. The service tries again in the next round.`)
  return response.text()
}

/**
 * A title search reads all forums, because movies and finished series are not in the feed forums. The forum feed
 * and the hash list are public, so they need no Jackett and no login.
 */
export function createRutrackerProvider(config: RutrackerConfig, calls?: NetworkCalls): Provider {
  const { jackettRutrackerIndexer: indexer, rutrackerForums: forumIds } = config
  const settings = { name: 'rutracker', indexer, hasForums: true } as const
  const provider = createJackettProvider(config, settings, calls)
  const getText = calls?.getText ?? getPublicText
  return {
    ...provider,
    capabilities: [...provider.capabilities, 'forumFeed', 'hashLookup'],
    forumIds,
    readForumFeed: async (forumId) => parseForumFeed(await getText(getForumFeedUrl(forumId)), forumId),
    getForumHashes: async (forumId) => parseHashList(await getText(getHashListUrl(forumId)), forumId),
  }
}
