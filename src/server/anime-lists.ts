import { OwnerError } from './errors'
import { fetchWithDeadline } from './http'

export const FRIBB_LIST_URL = 'https://raw.githubusercontent.com/Fribb/anime-lists/master/anime-list-full.json'
export const SCUDLEE_LIST_URL = 'https://raw.githubusercontent.com/Anime-Lists/anime-lists/master/anime-list.xml'

const DOWNLOAD_DEADLINE_SECONDS = 120

/** A TVDB season number, or 'absolute' when TVDB numbers the episodes absolutely. */
export type TvdbSeason = number | 'absolute'

/** One entry of the Fribb list. The list has no entry for every anime, and an entry can omit every id. */
export type FribbEntry = {
  anidbId: number | null
  malId: number | null
  tvdbId: number | null
  tvdbSeason: number | null
  /** The TVDB episode is the episode of the anime season plus this offset. */
  episodeOffset: number
  /** TMDB ids of movies. A TMDB id of a series is in another number space, so it is not kept. */
  tmdbMovieIds: number[]
  imdbIds: string[]
}

/**
 * One mapping element of the ScudLee list. It has episode pairs or a range.
 * A range without an end is open.
 */
export type EpisodeMapping = {
  anidbSeason: number
  tvdbSeason: TvdbSeason
  /** The AniDB episode, then its TVDB episodes. An empty list means that TVDB has no such episode. */
  pairs: [number, number[]][]
  start: number | null
  end: number | null
  offset: number
}

/** One entry of the ScudLee list for a series. Entries for movies and other kinds have no TVDB id. */
export type ScudLeeEntry = {
  anidbId: number
  tvdbId: number | null
  defaultTvdbSeason: TvdbSeason | null
  episodeOffset: number
  /** The romaji name. */
  name: string
  mappings: EpisodeMapping[]
}

export type AnimeLists = {
  fribbByTvdbId: Map<number, FribbEntry[]>
  fribbByMalId: Map<number, FribbEntry[]>
  fribbByAnidbId: Map<number, FribbEntry[]>
  fribbByTmdbMovieId: Map<number, FribbEntry[]>
  fribbByImdbId: Map<string, FribbEntry[]>
  scudLeeByAnidbId: Map<number, ScudLeeEntry>
}

function toNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : null
}

function toNumberList(value: unknown): number[] {
  const items = Array.isArray(value) ? value : [value]
  return items.flatMap((item) => toNumber(item) ?? [])
}

type FribbRecord = Record<string, unknown> & {
  season?: { tvdb?: unknown } | null
  episode_offset?: { tvdb?: unknown } | null
  themoviedb_id?: { movie?: unknown } | null
}

export function parseFribbList(text: string): FribbEntry[] {
  const records: unknown = JSON.parse(text)
  if (!Array.isArray(records)) throw new Error('The Fribb list is not a JSON array.')
  return (records as FribbRecord[]).map((record) => ({
    anidbId: toNumber(record.anidb_id),
    malId: toNumber(record.mal_id),
    tvdbId: toNumber(record.tvdb_id),
    tvdbSeason: toNumber(record.season?.tvdb),
    episodeOffset: toNumber(record.episode_offset?.tvdb) ?? 0,
    tmdbMovieIds: toNumberList(record.themoviedb_id?.movie),
    imdbIds: Array.isArray(record.imdb_id) ? record.imdb_id.filter((id) => typeof id === 'string') : [],
  }))
}

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" }

function decodeEntities(text: string): string {
  return text.replace(/&(?:amp|lt|gt|quot|apos);/g, (entity) => ENTITIES[entity] ?? entity)
}

function readAttributes(text: string): Record<string, string> {
  return Object.fromEntries([...text.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, name, value]) => [name, decodeEntities(value!)]))
}

function readSeason(value: string | undefined): TvdbSeason | null {
  if (value === 'a') return 'absolute'
  return value !== undefined && /^\d+$/.test(value) ? Number(value) : null
}

function readInteger(value: string | undefined): number | null {
  return value !== undefined && /^-?\d+$/.test(value) ? Number(value) : null
}

/** Pairs such as ';1-27;2-3;' or ';3-6+7;'. The TVDB episode 0 means that TVDB has no such episode. */
function readPairs(text: string): [number, number[]][] {
  return text.split(';').flatMap((pair) => {
    const match = /^(\d+)-(\d+(?:\+\d+)*)$/.exec(pair.trim())
    if (match === null) return []
    const tvdbEpisodes = match[2]!.split('+').map(Number).filter((episode) => episode !== 0)
    return [[Number(match[1]), tvdbEpisodes] as [number, number[]]]
  })
}

/** A mapping that names only a TMDB season gives no TVDB episode, so it is left out. */
function readMappings(text: string): EpisodeMapping[] {
  return [...text.matchAll(/<mapping\s([^>]*?)(?:\/>|>([^<]*)<\/mapping>)/g)].flatMap(([, attributeText, pairText]) => {
    const attributes = readAttributes(attributeText!)
    const tvdbSeason = readSeason(attributes.tvdbseason)
    const anidbSeason = readInteger(attributes.anidbseason)
    if (tvdbSeason === null || anidbSeason === null) return []
    return [
      {
        anidbSeason,
        tvdbSeason,
        pairs: readPairs(pairText ?? ''),
        start: readInteger(attributes.start),
        end: readInteger(attributes.end),
        offset: readInteger(attributes.offset) ?? 0,
      },
    ]
  })
}

// Regular expressions read the fixed layout of the ScudLee file. An XML parser is necessary if that layout changes.
export function parseScudLeeList(text: string): ScudLeeEntry[] {
  if (!text.includes('<anime-list')) throw new Error('The ScudLee list has no <anime-list> element.')
  return [...text.matchAll(/<anime\s([^>]*?)(?:\/>|>([\s\S]*?)<\/anime>)/g)].flatMap(([, attributeText, body = '']) => {
    const attributes = readAttributes(attributeText!)
    const anidbId = readInteger(attributes.anidbid)
    if (anidbId === null) return []
    return [
      {
        anidbId,
        tvdbId: readInteger(attributes.tvdbid),
        defaultTvdbSeason: readSeason(attributes.defaulttvdbseason),
        episodeOffset: readInteger(attributes.episodeoffset) ?? 0,
        name: decodeEntities(/<name>([^<]*)<\/name>/.exec(body)?.[1] ?? ''),
        mappings: readMappings(body),
      },
    ]
  })
}

function indexBy<Key>(entries: readonly FribbEntry[], getKeys: (entry: FribbEntry) => (Key | null)[]): Map<Key, FribbEntry[]> {
  const index = new Map<Key, FribbEntry[]>()
  for (const entry of entries) {
    for (const key of getKeys(entry)) {
      if (key === null) continue
      index.set(key, [...(index.get(key) ?? []), entry])
    }
  }
  return index
}

export function buildAnimeLists(fribb: readonly FribbEntry[], scudLee: readonly ScudLeeEntry[]): AnimeLists {
  return {
    fribbByTvdbId: indexBy(fribb, (entry) => [entry.tvdbId]),
    fribbByMalId: indexBy(fribb, (entry) => [entry.malId]),
    fribbByAnidbId: indexBy(fribb, (entry) => [entry.anidbId]),
    fribbByTmdbMovieId: indexBy(fribb, (entry) => entry.tmdbMovieIds),
    fribbByImdbId: indexBy(fribb, (entry) => entry.imdbIds),
    scudLeeByAnidbId: new Map(scudLee.map((entry) => [entry.anidbId, entry])),
  }
}

export const EMPTY_ANIME_LISTS: AnimeLists = buildAnimeLists([], [])

/** A series is anime when the Fribb list has its TVDB id or when Sonarr lists the genre Anime. */
export function isAnimeSeries(lists: AnimeLists, series: { tvdbId: number | null; genres: readonly string[] }): boolean {
  return (series.tvdbId !== null && lists.fribbByTvdbId.has(series.tvdbId)) || series.genres.includes('Anime')
}

/** The Fribb entry of a movie, by its TMDB id or else by its IMDb id. */
export function findAnimeMovie(
  lists: AnimeLists,
  movie: { tmdbId: number | null; imdbId: string | null },
): FribbEntry | undefined {
  const byTmdbId = movie.tmdbId === null ? undefined : lists.fribbByTmdbMovieId.get(movie.tmdbId)?.[0]
  return byTmdbId ?? (movie.imdbId === null ? undefined : lists.fribbByImdbId.get(movie.imdbId)?.[0])
}

/**
 * The AniDB id that the nyaa list of a movie is read by. The nyaa records of one AniDB id do not show which movie a
 * record is for. Thus an entry with more than one TMDB id or IMDb id gives no AniDB id.
 */
export function getNyaaMovieAnidbId(entry: FribbEntry | undefined): number | null {
  if (entry === undefined || entry.tmdbMovieIds.length > 1 || entry.imdbIds.length > 1) return null
  return entry.anidbId
}

export async function downloadListText(url: string): Promise<string> {
  const response = await fetchWithDeadline('GitHub', url, { headers: { 'User-Agent': 'ongoarr' } }, DOWNLOAD_DEADLINE_SECONDS)
  if (!response.ok) {
    throw new OwnerError(
      `GitHub answered ${response.status} to the download of ${url}. The service tries the download again later. No action is necessary unless this error repeats.`,
    )
  }
  return response.text()
}

/**
 * Keeps the anime id lists in memory. Before the first download, the lists are empty.
 * A failed download or a list that cannot be read keeps the lists of the last download.
 */
export function createAnimeListStore(download: (url: string) => Promise<string>) {
  let lists = EMPTY_ANIME_LISTS
  return {
    getLists: (): AnimeLists => lists,
    async refresh(): Promise<void> {
      const [fribbText, scudLeeText] = await Promise.all([download(FRIBB_LIST_URL), download(SCUDLEE_LIST_URL)])
      lists = buildAnimeLists(parseFribbList(fribbText), parseScudLeeList(scudLeeText))
    },
  }
}

export type AnimeListStore = ReturnType<typeof createAnimeListStore>
