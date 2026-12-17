import { z } from 'zod'
import { OwnerError } from '../errors'
import { fetchWithDeadline } from '../http'
import { createReuseStore } from '../reuse-store'
import type { SubtitleTrack } from '../track-lists'
import { findItems, getChildText, toInfoHash } from './jackett'
import type { NetworkCalls } from './jackett'
import { getCheckedTorrent, getFile, isHttpLink } from './link-download'
import type { Provider, ReleaseRow } from './provider'

/** The nyaa index needs no API key. The provider never asks another host of the index. */
const INDEX_URL = 'https://feed.animetosho.net/json'
const NYAA_URL = 'https://nyaa.si'
/** The category 'Anime - English-translated' holds no raw release. */
const RSS_CATEGORY = '1_2'
const DEADLINE_SECONDS = 60

const listRecordSchema = z.object({
  id: z.int(),
  title: z.string(),
  link: z.string().nullish(),
  magnet_uri: z.string().nullish(),
  info_hash: z.string().nullish(),
  nyaa_id: z.int().nullish(),
  seeders: z.int().nullish(),
  total_size: z.number().nullish(),
})

const attachmentSchema = z.object({
  type: z.string().nullish(),
  info: z
    .object({ language_code: z.string().nullish(), forced: z.boolean().nullish(), name: z.string().nullish() })
    .nullish(),
})

const torrentRecordSchema = z.object({
  files: z
    .array(
      z.object({
        processed: z.boolean().nullish(),
        attachments: z.array(attachmentSchema).nullish(),
        info: z.object({ mediainfo: z.string().nullish() }).nullish(),
      }),
    )
    .nullish(),
})

export function getListUrl(anidbId: number): string {
  return `${INDEX_URL}?${new URLSearchParams({ t: 'search', aid: String(anidbId) })}`
}

export function getTrackListUrl(trackListId: number): string {
  return `${INDEX_URL}?${new URLSearchParams({ show: 'torrent', id: String(trackListId) })}`
}

export function getRssUrl(title: string): string {
  return `${NYAA_URL}/?${new URLSearchParams({ page: 'rss', q: title, c: RSS_CATEGORY, f: '0' })}`
}

function parseJson<Schema extends z.ZodType>(text: string, schema: Schema): z.infer<Schema> {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new OwnerError('The nyaa index answered with a text that is no JSON. Try the search again later.')
  }
  const result = schema.safeParse(value)
  if (!result.success) throw new OwnerError('The nyaa index answered with data of an unknown form. Try the search again later.')
  return result.data
}

/** A record without a nyaa id came from another tracker, so its download is its magnet link. */
export function parseList(text: string, anidbId: number): ReleaseRow[] {
  return parseJson(text, z.array(listRecordSchema)).map((record) => ({
    provider: 'nyaa',
    title: record.title,
    topicUrl: record.nyaa_id ? `${NYAA_URL}/view/${record.nyaa_id}` : (record.link ?? null),
    topicKey: null,
    downloadUrl: record.nyaa_id ? `${NYAA_URL}/download/${record.nyaa_id}.torrent` : (record.magnet_uri ?? null),
    seeders: record.seeders ?? null,
    size: record.total_size ?? null,
    category: null,
    forumId: null,
    infoHash: toInfoHash(record.info_hash),
    anidbId,
    trackListId: record.id,
  }))
}

// MediaInfo writes the name of a language, such as 'Russian'. The other languages keep their name in lower case.
const LANGUAGE_CODES: Record<string, string> = { russian: 'rus', english: 'eng' }

/** The subtitle tracks in the 'Text' sections of the MediaInfo text of one file. */
function parseMediaInfoTracks(mediaInfo: string): SubtitleTrack[] {
  return mediaInfo
    .split(/\r?\n\s*\r?\n/)
    .map((section) => section.trim().split(/\r?\n/))
    .filter(([heading]) => /^Text( #\d+)?$/.test(heading?.trim() ?? ''))
    .map((lines) => {
      const fields = new Map(
        lines.slice(1).map((line) => {
          const separator = line.indexOf(':')
          return [line.slice(0, separator).trim(), line.slice(separator + 1).trim()] as const
        }),
      )
      const language = fields.get('Language')?.toLowerCase()
      return {
        languageCode: language === undefined ? null : (LANGUAGE_CODES[language] ?? language),
        isForced: fields.get('Forced') === 'Yes',
        name: fields.get('Title') ?? null,
      }
    })
}

/**
 * The subtitle tracks of a release. The index lists the subtitle attachments of each file that it has read. It can
 * list fewer attachments than the file has subtitle tracks, for example when it does not extract an image track. If
 * the MediaInfo text of a file has more tracks than the attachments, the tracks come from the MediaInfo text. The list
 * is null until the index has read at least one file of the release.
 */
export function parseTrackList(text: string): SubtitleTrack[] | null {
  const files = (parseJson(text, torrentRecordSchema).files ?? []).filter((file) => file.processed === true)
  if (files.length === 0) return null
  return files.flatMap((file) => {
    const subtitles = (file.attachments ?? []).filter((attachment) => attachment.type === 'subtitle')
    const mediaInfoTracks = parseMediaInfoTracks(file.info?.mediainfo ?? '')
    if (mediaInfoTracks.length > subtitles.length) return mediaInfoTracks
    return subtitles.map((attachment) => ({
      languageCode: attachment.info?.language_code ?? null,
      isForced: attachment.info?.forced ?? false,
      name: attachment.info?.name ?? null,
    }))
  })
}

const SIZE = /^([\d.]+)\s*(Bytes|KiB|MiB|GiB|TiB)$/
const SIZE_UNITS = ['Bytes', 'KiB', 'MiB', 'GiB', 'TiB']

/** Nyaa writes a size with a binary unit, such as '304.5 MiB'. */
function parseSize(text: string): number | null {
  const match = SIZE.exec(text)
  return match ? Math.round(Number(match[1]) * 1024 ** SIZE_UNITS.indexOf(match[2]!)) : null
}

export function parseRss(text: string): ReleaseRow[] {
  let root: Bun.XML.Node | undefined
  try {
    root = Bun.XML.parse(text, { compact: false })
  } catch {
    // The reader refuses a text that is no XML, for example the page of a protection against attacks.
  }
  if (root?.name !== 'rss') throw new OwnerError('Nyaa did not answer with an RSS feed. Try the search again later.')
  return findItems(root).map((item) => {
    const seeders = getChildText(item, 'nyaa:seeders')
    return {
      provider: 'nyaa',
      title: getChildText(item, 'title'),
      topicUrl: getChildText(item, 'guid') || null,
      topicKey: null,
      downloadUrl: getChildText(item, 'link') || null,
      seeders: /^\d+$/.test(seeders) ? Number(seeders) : null,
      size: parseSize(getChildText(item, 'nyaa:size')),
      category: null,
      forumId: null,
      infoHash: toInfoHash(getChildText(item, 'nyaa:infoHash')),
    }
  })
}

async function getText(url: string): Promise<string> {
  const host = new URL(url).host
  const init = { method: 'GET', headers: { 'User-Agent': 'ongoarr' } }
  const response = await fetchWithDeadline(host, url, init, DEADLINE_SECONDS)
  if (!response.ok) throw new OwnerError(`${host} answered with the status ${response.status}. Try the search again later.`)
  return response.text()
}

const networkCalls: NetworkCalls = { getFile, getText }

/**
 * The provider reads the list of an anime season by its AniDB id and the track list of a release from the nyaa index.
 * Its title search reads the nyaa RSS feed. After a failed list read, every list read of the round fails with the same
 * error and asks nothing, until the loop starts the next round. The page shows the failure until a list read succeeds
 * or until a round ends without a failed list read.
 */
export function createNyaaProvider(calls: NetworkCalls = networkCalls): Provider {
  let listFailure: unknown = null
  let shownFailure: unknown = null
  const trackLists = new Map<number, SubtitleTrack[]>()
  // A read that runs is shared. A release without a track list is asked again at the next read.
  const shareTrackListRead = createReuseStore<SubtitleTrack[] | null>(0)
  return {
    name: 'nyaa',
    capabilities: ['idSearch', 'titleSearch', 'torrentDownload'],
    searchTitle: async (query) => parseRss(await calls.getText(getRssUrl(query))),
    async searchById(anidbId) {
      if (listFailure !== null) throw listFailure
      try {
        const rows = parseList(await calls.getText(getListUrl(anidbId)), anidbId)
        shownFailure = null
        return rows
      } catch (error) {
        listFailure = error
        shownFailure = error
        throw error
      }
    },
    async getTrackList(trackListId) {
      const kept = trackLists.get(trackListId)
      if (kept !== undefined) return kept
      const trackList = await shareTrackListRead(String(trackListId), 0, async () =>
        parseTrackList(await calls.getText(getTrackListUrl(trackListId))),
      )
      if (trackList !== null) trackLists.set(trackListId, trackList)
      return trackList
    },
    startRound() {
      if (listFailure === null) shownFailure = null
      listFailure = null
    },
    getFailedRead: () => (shownFailure === null ? null : { readName: 'list by AniDB id', error: shownFailure }),
    async getTorrent({ url }) {
      if (!isHttpLink(url)) throw new OwnerError('A nyaa release without a .torrent link downloads through its magnet link.')
      return getCheckedTorrent(url, calls.getFile)
    },
  }
}
