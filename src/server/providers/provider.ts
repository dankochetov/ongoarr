import { PROVIDER_NAMES } from '../../shared/settings'
import type { Torrent } from '../torrent'
import type { SubtitleTrack } from '../track-lists'

export type ProviderName = (typeof PROVIDER_NAMES)[number]

export type Capability = 'titleSearch' | 'idSearch' | 'forumFeed' | 'hashLookup' | 'torrentDownload' | 'tagMeanings'

/** One row of the first page of a search of a provider. A value that the provider does not give is empty. */
export type ReleaseRow = {
  provider: ProviderName
  title: string
  topicUrl: string | null
  topicKey: string | null
  /** The link can hold the Jackett API key, so it never leaves the server. */
  downloadUrl: string | null
  seeders: number | null
  size: number | null
  /** The category of the tracker. A rutracker row holds its forum id here. */
  category: number | null
  forumId: number | null
  infoHash: string | null
  /** The AniDB id that the provider searched by. A row that a search by id found is for the item with any title. */
  anidbId?: number
  /** The id of the record of a nyaa release in the nyaa index, which gives its track list. An RSS row has none. */
  trackListId?: number
  /** The nyaa releases of one group that the search joined into this row, in episode order. This row is one of them. */
  joinedRows?: ReleaseRow[]
}

export type TorrentRequest = {
  /** The link that is asked for the torrent: a download link or a topic link. */
  url: string | null
  /** The topic link that belongs to the download link, for the search after a failed download. */
  topicUrl: string | null
  queries: readonly string[]
}

export type FetchedTorrent = {
  torrentBytes: Uint8Array
  torrent: Torrent
  /** The link that served the torrent. It can hold the Jackett API key. */
  downloadUrl: string
}

/** A failed read of a provider. The name of the read completes the sentence "The <provider> <read name> failed". */
export type FailedRead = { readName: string; error: unknown }

/** What a title search looks for. A provider can keep the search to the categories of that kind. */
export type TitleSearchKind = 'series' | 'movie' | 'animeMovie'

/** The service calls only a capability that the provider declares. */
export type Provider = {
  name: ProviderName
  capabilities: readonly Capability[]
  /** Reads the first page of the results of one query. */
  searchTitle: (query: string, kind: TitleSearchKind) => Promise<ReleaseRow[]>
  getTorrent: (request: TorrentRequest) => Promise<FetchedTorrent>
  /** Reads the first page of the releases of one anime season. Only a provider with the capability 'idSearch' has it. */
  searchById?: (anidbId: number) => Promise<ReleaseRow[]>
  /** Gives null when the index has not read the files of the release yet. */
  getTrackList?: (trackListId: number) => Promise<SubtitleTrack[] | null>
  /** Reads from Jackett that its key works and that it has the indexer of this provider. Gives the name of the indexer. */
  checkIndexer?: () => Promise<string>
  /** The loop calls it at the start of each round. */
  startRound?: () => void
  /** The read that failed last, with its error. The provider decides when the failure stops showing. */
  getFailedRead?: () => FailedRead | null
  /** The forums of the configuration. Only a provider with forums has them. */
  forumIds?: readonly number[]
  /** Reads the newest topic updates of one forum. Only a provider with the capability 'forumFeed' has it. */
  readForumFeed?: (forumId: number) => Promise<ReleaseRow[]>
  /**
   * Reads the info hash of each topic of one forum, by topic id, in lower case. Only a provider with the capability
   * 'hashLookup' has it.
   */
  getForumHashes?: (forumId: number) => Promise<Map<string, string>>
}

/** The provider of a topic, by the tracker in its topic key. A topic of another tracker has no provider. */
export function getProviderName(topicKey: string | null): ProviderName | null {
  const tracker = topicKey?.split(':')[0]
  return tracker === 'rutracker' || tracker === 'kinozal' ? tracker : null
}

/** The texts of the search: the first three of the given texts, without empty values and repeats. */
export function getSearchQueries(texts: readonly (string | null)[]): string[] {
  return [...new Set(texts.flatMap((text) => (text ? [text] : [])))].slice(0, 3)
}

/** The query parameter that holds the Jackett API key in a download link of Jackett. */
const JACKETT_KEY_PARAMETER = 'jackett_apikey'

/** A download link of an indexer holds the API key of the indexer, so it is no page that the owner can open. */
export function isIndexerDownloadLink(url: string): boolean {
  return URL.canParse(url) && new URL(url).searchParams.has(JACKETT_KEY_PARAMETER)
}

/** The indexer name in a download link of Jackett, or nothing for every other link. */
export function getIndexerName(url: URL): string | null {
  if (!url.searchParams.has(JACKETT_KEY_PARAMETER)) return null
  return /\/dl\/([^/]+)\//.exec(url.pathname)?.[1] || null
}
