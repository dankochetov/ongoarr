import { z } from 'zod'
import { findAnimeMovie, getNyaaMovieAnidbId, isAnimeSeries } from './anime-lists'
import type { AnimeLists } from './anime-lists'
import { findAnimeSeason, getAnimeSeasons, getRomajiTitle, getTvdbEpisodes } from './anime-seasons'
import type { AnimeSeason, TvdbEpisode } from './anime-seasons'
import type { RussianTitleReader } from './anime-titles'
import { compareBySeasonAndNumber, formatSingleCode } from '../shared/episodes'
import type { Episode, SeasonAndEpisodeNumber } from '../shared/episodes'
import type { Fact, ReleaseFacts, SubtitleLevel } from '../shared/release-facts'
import { normalizeTitle, removeRepeatedTitles } from '../shared/titles'
import { getEpisodeStatus } from './episode-status'
import { getErrorText, OwnerError } from './errors'
import { detectFromFileList } from './detection'
import type { FileListDetection } from './detection'
import { getDownloadingEpisodeIds } from './jobs'
import type { ParsedJob } from './jobs'
import { getSearchQueries } from './providers/provider'
import type { Provider, ProviderName, ReleaseRow, TitleSearchKind } from './providers/provider'
import { compareMovieReleases, compareSeriesReleases, getBrokenRule, getReleaseFacts, isForItem } from './release-rules'
import { createReuseStore } from './reuse-store'
import { getSearchTitles } from './search-queries'
import type { Movie } from './radarr'
import type { EpisodeFile, SeriesDetails } from './sonarr'
import { getSubtitleLevel } from './track-lists'
import { parseTitle } from './title-parser'
import type { NumberRange, TitleFacts } from './title-parser'
import type { TorrentFile } from './torrent'

/** True for 'Search again': every provider is read again, and no kept read is used. */
const isFreshSchema = z.boolean()

/** One search covers one season of a series or one movie. */
export const releaseSearchRequestSchema = z.union([
  z.object({ seriesId: z.int(), seasonNumber: z.int().min(0), isFresh: isFreshSchema }),
  z.object({ movieId: z.int(), isFresh: isFreshSchema }),
])

const ownerTitlesSchema = z
  .array(
    z.string().trim().refine((title) => normalizeTitle(title) !== '', 'A search title must have at least one letter or digit'),
  )
  .transform(removeRepeatedTitles)

/** The owner's own search titles of one series or one movie. They replace the stored titles of the item. */
export const searchTitlesRequestSchema = z.union([
  z.object({ seriesId: z.int(), titles: ownerTitlesSchema }),
  z.object({ movieId: z.int(), titles: ownerTitlesSchema }),
])

/** A provider read is kept for 10 minutes under its provider, its kind and its normalized query. */
export const PROVIDER_READ_LIFETIME_MILLISECONDS = 10 * 60 * 1000

/** The first screen of a search shows this count of releases, and only these releases get detected values. */
export const DETECTED_RELEASE_COUNT = 20
const DETECTION_READS_AT_ONCE = 4
/** After this time the search shows its releases. A file list or a track list that has not arrived leaves its release assumed. */
export const DETECTION_DEADLINE_MILLISECONDS = 20 * 1000

/** The answer holds an id in place of the link of a release, because that link can hold the Jackett API key. */
export type ReleaseAnswer = {
  id: number
  provider: ProviderName
  title: string
  topicUrl: string | null
  size: number | null
  seeders: number | null
  /** Whether the preview of the release goes through a magnet link. */
  isMagnet: boolean
  facts: ReleaseFacts
  /** The codes of the missing episodes of the searched season that the release covers. */
  coveredCodes: string[]
  /**
   * Every season that the release covers. The seasons come from the title, so they are assumed.
   * A title without a season and a range gives unknown and no season. A movie release has null.
   */
  coveredSeasons: Fact<number[]> | null
  /** The reason of the release rule that the release breaks, or null. */
  brokenRule: string | null
}

export type ReleaseSearchAnswer = {
  missingCodes: string[]
  searchTitles: string[]
  /** The search titles that the owner added. They are also in the search titles. */
  ownerTitles: string[]
  /** True for the search of a movie that has a file. */
  hasMovieFile: boolean
  /** The id of the first release when it breaks no release rule. */
  recommendedId: number | null
  /** In the series sort, or in the movie sort for a movie. */
  releases: ReleaseAnswer[]
}

export type ProviderStatus =
  | { provider: ProviderName; state: 'reading' }
  /** A provider that answered through its fallback has the error text of its failed read. */
  | { provider: ProviderName; state: 'done'; count: number; errorText?: string }
  | { provider: ProviderName; state: 'failed'; errorText: string }

/** The result is null until every provider ended. */
export type SearchProgressAnswer = { providers: ProviderStatus[]; result: ReleaseSearchAnswer | null }

/** What the server keeps in memory for a release of a release search. */
export type KeptRelease = {
  id: number
  /** The download link of the row is the download link, or else the magnet link. It never leaves the server. */
  row: RowWithLink
  /** The item of the search, so that a preview can give the release its detected values. */
  item: SearchItem
  /** The subtitle level that the track list of a nyaa release gave. */
  trackListLevel?: SubtitleLevel
  /** Every episode that the release covers, also when the episode is not missing. Absent means none. */
  coveredEpisodes?: SeasonAndEpisodeNumber[]
}

/** A release of a finished search with what the server keeps of it. */
export type FinishedRelease = { release: ReleaseAnswer; kept: KeptRelease }

/** What a release search needs of one season of a series. */
export type SeriesSearchItem = {
  seriesId: number
  seasonNumber: number
  /** Every episode of the series. */
  episodes: readonly Episode[]
  missingEpisodes: readonly Episode[]
  isAnime: boolean
  ownerTitles: string[]
  searchTitles: string[]
  years: NumberRange | null
  /** The release groups of the episode files of the searched season. */
  libraryGroups: readonly string[]
  animeSeasons: readonly AnimeSeason[]
  /** The MAL id of the anime season that gives the anime titles of the search. */
  animeMalId: number | null
}

/** What a release search needs of one movie. */
export type MovieSearchItem = {
  movieId: number
  isAnime: boolean
  /** The AniDB id that the nyaa list of an anime movie is read by. A movie without it gets no nyaa read. */
  anidbId: number | null
  animeMalId: number | null
  ownerTitles: string[]
  searchTitles: string[]
  years: NumberRange | null
  hasFile: boolean
}

export type SearchItem = SeriesSearchItem | MovieSearchItem

function getTitleSearchKind(item: SearchItem): TitleSearchKind {
  if ('seriesId' in item) return 'series'
  return item.isAnime ? 'animeMovie' : 'movie'
}

/** The episodes of the season with the status 'missing', by number. A running job covers none of them. */
export function getMissingEpisodes(
  episodes: readonly Episode[],
  seasonNumber: number,
  jobs: readonly Pick<ParsedJob, 'state' | 'episodeIds'>[],
  now: Date,
): Episode[] {
  const downloadingIds = getDownloadingEpisodeIds(jobs)
  return episodes
    .filter((episode) => episode.seasonNumber === seasonNumber)
    .filter((episode) => getEpisodeStatus(episode, now, downloadingIds) === 'missing')
    .sort(compareBySeasonAndNumber)
}

type SeriesSearchInput = {
  seriesId: number
  seasonNumber: number
  details: SeriesDetails
  episodes: readonly Episode[]
  episodeFiles: readonly EpisodeFile[]
  jobs: readonly Pick<ParsedJob, 'state' | 'episodeIds'>[]
  now: Date
  animeLists: AnimeLists
  ownerTitles: readonly string[]
  /** The Russian title of the anime season from Shikimori. */
  russianTitle?: string | null
}

/**
 * The anime season whose titles go into the search titles. It is the last anime season of the searched season that
 * starts before the first missing episode. Without a missing episode, it is the last anime season of the searched
 * season.
 */
function findTitleAnimeSeason(
  animeSeasons: readonly AnimeSeason[],
  seasonNumber: number,
  missingEpisodes: readonly Episode[],
): AnimeSeason | undefined {
  const firstMissing = missingEpisodes[0]
  return animeSeasons
    .filter((season) => season.tvdbSeason === seasonNumber || season.tvdbSeason === 'absolute')
    .findLast((season) => {
      if (firstMissing === undefined) return true
      const number = season.tvdbSeason === 'absolute' ? firstMissing.absoluteEpisodeNumber : firstMissing.episodeNumber
      return (number ?? Infinity) > season.episodeOffset
    })
}

/**
 * Builds the item without a Russian title, then again with the Russian title of its anime. An item that is not anime
 * makes no read.
 */
export async function buildWithRussianTitle<Item extends { animeMalId: number | null }>(
  build: (russianTitle: string | null) => Item,
  readRussianTitle: RussianTitleReader,
): Promise<Item> {
  const item = build(null)
  return item.animeMalId === null ? item : build(await readRussianTitle(item.animeMalId))
}

/**
 * A series counts as anime when the Fribb list has its TVDB id or when Sonarr lists the genre Anime. The years of the series reach from its first year to
 * the last air date of its episodes.
 */
export function buildSeriesSearchItem(input: SeriesSearchInput): SeriesSearchItem {
  const { details, episodes, seasonNumber } = input
  const ownerTitles = [...input.ownerTitles]
  const isAnime = isAnimeSeries(input.animeLists, details)
  const airYears = episodes.flatMap((episode) =>
    episode.airDateUtc ? [new Date(episode.airDateUtc).getUTCFullYear()] : [],
  )
  const years = details.year === null ? airYears : [details.year, ...airYears]
  const missingEpisodes = getMissingEpisodes(episodes, seasonNumber, input.jobs, input.now)
  const animeSeasons = details.tvdbId === null ? [] : getAnimeSeasons(input.animeLists, details.tvdbId)
  const titleSeason = findTitleAnimeSeason(animeSeasons, seasonNumber, missingEpisodes)
  return {
    seriesId: input.seriesId,
    seasonNumber,
    episodes,
    missingEpisodes,
    isAnime,
    ownerTitles,
    searchTitles: getSearchTitles({
      ...details,
      isAnime,
      ownerTitles,
      russianTitle: input.russianTitle,
      romajiTitle: getRomajiTitle(titleSeason?.romajiName),
    }),
    years: years.length === 0 ? null : { first: Math.min(...years), last: Math.max(...years) },
    libraryGroups: input.episodeFiles.flatMap((file) =>
      file.seasonNumber === seasonNumber && file.releaseGroup !== null ? [file.releaseGroup] : [],
    ),
    animeSeasons,
    animeMalId: isAnime ? (titleSeason?.malId ?? null) : null,
  }
}


/**
 * The AniDB ids of the anime seasons in the searched season. A search sends at most 3 reads to one provider. The
 * anime seasons of the searched TVDB season come first. The absolute anime seasons follow, from the highest offset
 * down. An absolute anime season that starts after the last missing episode is left out.
 */
function getSearchedAnidbIds(item: SeriesSearchItem): number[] {
  const lastMissing = Math.max(0, ...item.missingEpisodes.map((episode) => episode.absoluteEpisodeNumber ?? 0))
  const ofSeason = item.animeSeasons.filter((season) => season.tvdbSeason === item.seasonNumber)
  const absolute = item.animeSeasons
    .filter((season) => season.tvdbSeason === 'absolute' && (lastMissing === 0 || season.episodeOffset < lastMissing))
    .sort((first, second) => second.episodeOffset - first.episodeOffset)
  return [...ofSeason, ...absolute].flatMap((season) => (season.anidbId === null ? [] : [season.anidbId])).slice(0, 3)
}

/** The seasons of a title. A title without a season counts in the searched season. */
function getTitleSeasons(title: Pick<TitleFacts, 'seasons'>, searchedSeason: number): number[] {
  return title.seasons.length === 0 ? [searchedSeason] : title.seasons
}

/**
 * The episodes that a title covers. A range with one season or with no season counts in that season, and a range
 * with no season is read against the searched season. A range over several seasons counts through the episodes of
 * those seasons in order. A season without a range covers the whole season.
 */
export function getCoveredEpisodes(
  title: Pick<TitleFacts, 'seasons' | 'episodes'>,
  episodes: readonly Episode[],
  searchedSeason: number,
): Episode[] | null {
  const range = title.episodes
  if (range === null && title.seasons.length === 0) return null
  const seasonNumbers = getTitleSeasons(title, searchedSeason)
  const ofSeasons = episodes
    .filter((episode) => seasonNumbers.includes(episode.seasonNumber))
    .sort(compareBySeasonAndNumber)
  if (range === null) return ofSeasons
  const isInRange = (number: number) => number >= range.first && number <= range.last
  if (seasonNumbers.length === 1) return ofSeasons.filter((episode) => isInRange(episode.episodeNumber))
  return ofSeasons.filter((_episode, index) => isInRange(index + 1))
}

/** The search item of a movie. A movie is anime when the Fribb list has its TMDB id or its IMDb id. */
export function buildMovieSearchItem(
  movie: Pick<Movie, 'id' | 'title' | 'alternateTitles' | 'year' | 'file' | 'tmdbId' | 'imdbId'>,
  storedOwnerTitles: readonly string[],
  animeLists: AnimeLists,
  russianTitle: string | null = null,
): MovieSearchItem {
  const ownerTitles = [...storedOwnerTitles]
  const entry = findAnimeMovie(animeLists, movie)
  const entryAnidbId = entry?.anidbId ?? null
  const romajiTitle = getRomajiTitle(entryAnidbId === null ? null : animeLists.scudLeeByAnidbId.get(entryAnidbId)?.name)
  const isAnime = entry !== undefined
  return {
    movieId: movie.id,
    isAnime,
    anidbId: getNyaaMovieAnidbId(entry),
    animeMalId: entry?.malId ?? null,
    ownerTitles,
    // The Cyrillic alternate title of a movie names that same movie, so it stands in when Shikimori gives no title.
    searchTitles: getSearchTitles({ ...movie, isAnime: isAnime && russianTitle !== null, ownerTitles, russianTitle, romajiTitle }),
    years: movie.year === null ? null : { first: movie.year, last: movie.year },
    hasFile: movie.file !== null,
  }
}

export function isMagnetLink(url: string): boolean {
  return /^magnet:/i.test(url)
}

/** A release without an id, as the search builds it before the kept store gives the ids. */
type FoundRelease = Omit<ReleaseAnswer, 'id'> & { kept: Omit<KeptRelease, 'id'> }

type RowWithLink = ReleaseRow & { downloadUrl: string }

/** The part of a kept release that gives the input of its preview. */
export type KeptLink = { row: Pick<RowWithLink, 'downloadUrl'> }

/** The detected values of the file lists that the search read, by the download link of the row. */
type Detections = ReadonlyMap<string, FileListDetection>
/** The subtitle levels of the track lists that the search read, by the download link of the row. */
type TrackListLevels = ReadonlyMap<string, SubtitleLevel>

function toFoundRelease(
  item: SearchItem,
  row: RowWithLink,
  facts: ReleaseFacts,
  fields: Pick<FoundRelease, 'coveredCodes' | 'coveredSeasons' | 'brokenRule'>,
  trackListLevel: SubtitleLevel | null,
  covered: readonly Episode[] = [],
): FoundRelease {
  const coveredEpisodes = covered.map(({ seasonNumber, episodeNumber }) => ({ seasonNumber, episodeNumber }))
  return {
    provider: row.provider,
    title: row.title,
    topicUrl: row.topicUrl,
    size: row.size,
    seeders: row.seeders,
    isMagnet: isMagnetLink(row.downloadUrl),
    facts,
    ...fields,
    kept: trackListLevel === null ? { row, item, coveredEpisodes } : { row, item, coveredEpisodes, trackListLevel },
  }
}

export function getRowWithLinks(rows: readonly ReleaseRow[]): RowWithLink[] {
  return rows.filter((row): row is RowWithLink => Boolean(row.downloadUrl))
}

/** Judges each row with a download link and sorts the releases by the sort of the item. */
export function buildReleases(
  item: SearchItem,
  rows: readonly ReleaseRow[],
  detections: Detections = new Map(),
  trackListLevels: TrackListLevels = new Map(),
): FoundRelease[] {
  const found = getRowWithLinks(rows).map((row) =>
    judgeRow(item, row, detections.get(row.downloadUrl) ?? null, trackListLevels.get(row.downloadUrl) ?? null),
  )
  return sortReleases(item, found)
}

/**
 * A Russian subtitle file replaces the subtitle level of the title. The title of a tracker carries no group.
 * Only the track list gives the subtitles of a nyaa release, so its subtitle files do not count.
 */
function applyDetection(
  facts: ReleaseFacts,
  detection: FileListDetection | null,
  trackListLevel: SubtitleLevel | null,
  provider: ProviderName,
): ReleaseFacts {
  const detectedFacts =
    detection === null
      ? facts
      : {
          ...facts,
          subtitleLevel:
            provider !== 'nyaa' && detection.hasRussianSubtitleFile
              ? ({ value: 'knownRussian', state: 'detected', origin: null } as const)
              : facts.subtitleLevel,
          group: facts.group ?? detection.group,
        }
  if (trackListLevel === null) return detectedFacts
  return { ...detectedFacts, subtitleLevel: { value: trackListLevel, state: 'detected', origin: null } }
}

function findTvdbEpisode(episodes: readonly Episode[], tvdbEpisode: TvdbEpisode): Episode | undefined {
  if ('seasonNumber' in tvdbEpisode) return episodes.find((episode) => compareBySeasonAndNumber(episode, tvdbEpisode) === 0)
  return episodes.find((episode) => episode.absoluteEpisodeNumber === tvdbEpisode.absoluteNumber)
}

/**
 * The episodes that a title covers inside a known anime season. The episode numbers of the title are episodes of
 * the anime season. A title with the TVDB season of the anime season keeps its TVDB reading.
 */
function getAnimeSeasonEpisodes(
  title: Pick<TitleFacts, 'seasons' | 'episodes'>,
  animeSeason: AnimeSeason,
  episodes: readonly Episode[],
  searchedSeason: number,
): Episode[] | null {
  const range = title.episodes
  if (typeof animeSeason.tvdbSeason === 'number' && title.seasons.includes(animeSeason.tvdbSeason)) {
    return getCoveredEpisodes(title, episodes, searchedSeason)
  }
  if (range === null) return null
  const covered: Episode[] = []
  for (let number = range.first; number <= range.last; number += 1) {
    for (const tvdbEpisode of getTvdbEpisodes(animeSeason, number)) {
      const episode = findTvdbEpisode(episodes, tvdbEpisode)
      if (episode !== undefined) covered.push(episode)
    }
  }
  return covered
}

/** The anime season of a row that a search by AniDB id found. The id gives the identity of the row. */
function findAnimeSeasonOfRow(item: SeriesSearchItem, row: ReleaseRow): AnimeSeason | undefined {
  return row.anidbId === undefined ? undefined : item.animeSeasons.find((season) => season.anidbId === row.anidbId)
}

/**
 * The episodes and seasons that the titles of a row cover. A row of a search by AniDB id reads its titles through
 * that anime season. A joined row covers the episodes of all its titles.
 */
function getTitleCoverage(item: SeriesSearchItem, row: ReleaseRow): { episodes: Episode[] | null; seasons: number[] } {
  const animeSeason = findAnimeSeasonOfRow(item, row)
  const titles = (row.joinedRows ?? [row]).map((part) => parseTitle(part.title, row.provider))
  const lists = titles.map((title) =>
    animeSeason === undefined
      ? getCoveredEpisodes(title, item.episodes, item.seasonNumber)
      : getAnimeSeasonEpisodes(title, animeSeason, item.episodes, item.seasonNumber),
  )
  const known = lists.filter((list) => list !== null)
  const episodes =
    known.length === 0
      ? null
      : [...new Map(known.flat().map((episode) => [episode.id, episode])).values()].sort(compareBySeasonAndNumber)
  const seasons =
    animeSeason === undefined
      ? titles.flatMap((title) => getTitleSeasons(title, item.seasonNumber))
      : (episodes ?? []).map((episode) => episode.seasonNumber)
  return { episodes, seasons: [...new Set(seasons)] }
}

function judgeRow(
  item: SearchItem,
  row: RowWithLink,
  detection: FileListDetection | null,
  trackListLevel: SubtitleLevel | null,
): FoundRelease {
  const title = parseTitle(row.title, row.provider)
  const isFoundById = row.anidbId !== undefined
  if ('movieId' in item) {
    const releaseFacts = getReleaseFacts(title, row.provider, { isMovie: true, isAnime: item.isAnime })
    const facts = applyDetection(releaseFacts, detection, trackListLevel, row.provider)
    const isForMovie = isForItem(title, item.searchTitles, item.years, isFoundById)
    const brokenRule = getBrokenRule(facts, { isMovie: true, isForItem: isForMovie })
    return toFoundRelease(item, row, facts, { coveredCodes: [], coveredSeasons: null, brokenRule }, trackListLevel)
  }
  const missingIds = new Set(item.missingEpisodes.map((episode) => episode.id))
  const releaseFacts = getReleaseFacts(title, row.provider, { isMovie: false, isAnime: item.isAnime })
  const facts = applyDetection(releaseFacts, detection, trackListLevel, row.provider)
  const detectedEpisodes = detection?.coveredEpisodes ?? null
  const titleCoverage = getTitleCoverage(item, row)
  const covered = detectedEpisodes ?? titleCoverage.episodes
  const coveredMissing = (covered ?? []).filter((episode) => missingIds.has(episode.id))
  const isForSeries = isForItem(title, item.searchTitles, item.years, isFoundById)
  const coveredSeasons: Fact<number[]> =
    detectedEpisodes !== null
      ? { value: [...new Set(detectedEpisodes.map((episode) => episode.seasonNumber))], state: 'detected', origin: null }
      : covered === null
        ? { value: [], state: 'unknown', origin: null }
        : { value: titleCoverage.seasons, state: 'assumed', origin: `${row.provider} title` }
  const fields = {
    coveredCodes: coveredMissing.map(formatSingleCode),
    coveredSeasons,
    brokenRule: getBrokenRule(facts, { isMovie: false, isForItem: isForSeries }),
  }
  return toFoundRelease(item, row, facts, fields, trackListLevel, covered ?? [])
}

function sortReleases(item: SearchItem, releases: FoundRelease[]): FoundRelease[] {
  if ('movieId' in item) return releases.sort(compareMovieReleases)
  const libraryGroups = new Set(item.libraryGroups.map((group) => group.toLowerCase()))
  const toSort = (release: FoundRelease) => ({
    ...release,
    coveredCount: release.coveredCodes.length,
    hasLibraryGroup: release.facts.group !== null && libraryGroups.has(release.facts.group.toLowerCase()),
  })
  return releases.sort((first, second) => compareSeriesReleases(toSort(first), toSort(second)))
}

/**
 * Reads the file list of a torrent for one row of the search. The AniDB id of the row chooses its anime season, or
 * else the title of the row.
 */
function detectRow(item: SearchItem, row: ReleaseRow, files: readonly TorrentFile[]): FileListDetection {
  if ('movieId' in item) return detectFromFileList(files, [], null, item.searchTitles)
  const animeSeason =
    findAnimeSeasonOfRow(item, row) ?? findAnimeSeason(parseTitle(row.title, row.provider), item.animeSeasons)
  return detectFromFileList(files, item.episodes, animeSeason, item.searchTitles)
}

/** The release of a kept search row with the values that the file list of its torrent gives. */
export function getDetectedRelease(kept: KeptRelease, files: readonly TorrentFile[]): ReleaseAnswer {
  const { item, row } = kept
  const { kept: _kept, ...release } = judgeRow(item, row, detectRow(item, row, files), kept.trackListLevel ?? null)
  return { id: kept.id, ...release }
}

/**
 * The rows of the reads of one provider that have a download link, each one time. A row without a download link
 * gives no release, so the count of the provider leaves it out.
 */
function getUsableRows(lists: readonly (readonly ReleaseRow[])[]): ReleaseRow[] {
  return dropRepeatedRows(lists.flat().filter((row) => row.downloadUrl))
}

/** A row that two queries of one provider found is kept one time. */
export function dropRepeatedRows(rows: readonly ReleaseRow[]): ReleaseRow[] {
  const seen = new Set<string>()
  return rows.filter((row) => {
    const key = row.topicKey ?? row.downloadUrl ?? row.title
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/**
 * Joins the nyaa releases of one group, one season and one resolution into one row. Only releases of one episode
 * join. The row takes the links of the release with the highest episode and keeps the rows of all its releases.
 */
export function joinGroupReleases(rows: readonly ReleaseRow[], searchedSeason: number): ReleaseRow[] {
  const parts = new Map<string, { row: ReleaseRow; episode: number }[]>()
  const single: ReleaseRow[] = []
  for (const row of rows) {
    if (row.provider !== 'nyaa') {
      single.push(row)
      continue
    }
    const title = parseTitle(row.title, 'nyaa')
    const episode = title.episodes !== null && title.episodes.first === title.episodes.last ? title.episodes.first : null
    if (title.group === null || episode === null) {
      single.push(row)
      continue
    }
    const season = row.anidbId === undefined ? getTitleSeasons(title, searchedSeason).join(',') : `aid ${row.anidbId}`
    const key = [title.group.toLowerCase(), season, title.resolution].join('\n')
    parts.set(key, [...(parts.get(key) ?? []), { row, episode }])
  }
  const joined = [...parts.values()].map((group) => {
    if (group.length === 1) return group[0]!.row
    const ordered = group.sort((first, second) => first.episode - second.episode)
    return { ...ordered.at(-1)!.row, joinedRows: ordered.map((part) => part.row) }
  })
  return [...joined, ...single]
}

/**
 * Keeps the releases of the newest result of each search key until the restart. The 10-minute lifetime of the
 * provider reads does not end a kept release. A release with the link of a kept release of the same key keeps its id,
 * so a page that shows an earlier result of the key can still preview it.
 */
export function createKeptReleaseStore(firstId: number) {
  let nextId = firstId
  const keptByKey = new Map<string, KeptRelease[]>()

  return {
    /** A result that is not the newest of its key adds its releases and removes no kept release. */
    keep(searchKey: string, releases: readonly Omit<KeptRelease, 'id'>[], isNewest: boolean): KeptRelease[] {
      const earlier = keptByKey.get(searchKey) ?? []
      const kept = releases.map((release) => ({
        ...release,
        id: earlier.find((item) => item.row.downloadUrl === release.row.downloadUrl)?.id ?? nextId++,
      }))
      const added = kept.filter((release) => !earlier.some((item) => item.id === release.id))
      keptByKey.set(searchKey, isNewest ? kept : [...earlier, ...added])
      return kept
    },
    /**
     * The kept release with the id among the releases of every key. The series of a preview can differ from the
     * series of the search, because the owner can change the series in the mapper.
     */
    findRelease(id: number): KeptRelease | undefined {
      for (const releases of keptByKey.values()) {
        const release = releases.find((item) => item.id === id)
        if (release !== undefined) return release
      }
      return undefined
    },
  }
}

export type KeptReleaseStore = ReturnType<typeof createKeptReleaseStore>

type FinishedListener = (releases: readonly FinishedRelease[]) => void

type SearchState = SearchProgressAnswer & {
  failure?: unknown
  /** The functions that get the releases when the search ends. */
  listeners: FinishedListener[]
  /** The functions that learn that the search failed. */
  failureListeners: (() => void)[]
}

// The oldest searches are dropped above this count. A page asks only for the progress of its last search.
const KEPT_SEARCH_COUNT = 50

type ReleaseSearchParts = {
  providers: readonly Provider[]
  now: () => Date
  /** No error text may hold one of these texts. */
  secrets: readonly string[]
  firstId: number
  wait: (milliseconds: number) => Promise<void>
  writeWarning: (line: string) => void
  /** Gets the releases of each search when the search ends. */
  onFinished?: FinishedListener
}

/**
 * Runs release searches on the providers that can search by title. A search starts at once and gets a number.
 * The page then asks for its progress by that number.
 */
export function createReleaseSearches(parts: ReleaseSearchParts) {
  const { providers, now, secrets, firstId, wait, writeWarning } = parts
  const reuseRead = createReuseStore<ReleaseRow[]>(PROVIDER_READ_LIFETIME_MILLISECONDS)
  const reuseFileList = createReuseStore<TorrentFile[]>(PROVIDER_READ_LIFETIME_MILLISECONDS)
  const keptReleases = createKeptReleaseStore(firstId)
  const searches = new Map<number, SearchState>()
  const newestByKey = new Map<string, number>()
  let lastNumber = 0

  async function readProvider(
    provider: Provider,
    queries: readonly string[],
    isFresh: boolean,
    kind: TitleSearchKind,
  ) {
    const lists = await Promise.all(
      queries.map((query) => {
        const key = [provider.name, 'titleSearch', kind, normalizeTitle(query)].join('\n')
        return reuseRead(key, now().getTime(), () => provider.searchTitle(query, kind), { isFresh })
      }),
    )
    return getUsableRows(lists)
  }

  async function readNyaaList(provider: Provider, anidbId: number, isFresh: boolean): Promise<ReleaseRow[]> {
    const searchById = provider.capabilities.includes('idSearch') ? provider.searchById : undefined
    if (searchById === undefined) return []
    const key = [provider.name, 'idSearch', anidbId].join('\n')
    return getUsableRows([await reuseRead(key, now().getTime(), () => searchById(anidbId), { isFresh })])
  }

  async function readNyaaMovie(provider: Provider, item: MovieSearchItem, isFresh: boolean): Promise<ReleaseRow[]> {
    if (item.anidbId === null) return []
    return readNyaaList(provider, item.anidbId, isFresh)
  }

  /**
   * Reads the nyaa list by the AniDB ids of the searched season. A season without an AniDB id reads the RSS feed by
   * title. A failed list read also reads the RSS feed, and its error text goes into the status of the provider.
   */
  async function readNyaa(
    provider: Provider,
    item: SeriesSearchItem,
    queries: readonly string[],
    isFresh: boolean,
    isJoined = true,
  ): Promise<{ rows: ReleaseRow[]; errorText: string | null }> {
    const join = (rows: readonly ReleaseRow[]) => (isJoined ? joinGroupReleases(rows, item.seasonNumber) : [...rows])
    const searchById = provider.capabilities.includes('idSearch') ? provider.searchById : undefined
    const anidbIds = getSearchedAnidbIds(item)
    if (searchById === undefined || anidbIds.length === 0) {
      return { rows: join(await readProvider(provider, queries, isFresh, 'series')), errorText: null }
    }
    try {
      const lists = await Promise.all(
        anidbIds.map((anidbId) => {
          const key = [provider.name, 'idSearch', anidbId].join('\n')
          return reuseRead(key, now().getTime(), () => searchById(anidbId), { isFresh })
        }),
      )
      return { rows: join(getUsableRows(lists)), errorText: null }
    } catch (listError) {
      const listText = getErrorText(listError, secrets)
      let rows: ReleaseRow[]
      try {
        rows = join(await readProvider(provider, queries, isFresh, 'series'))
      } catch (rssError) {
        throw new OwnerError(
          `The list by AniDB id failed: ${listText} The RSS feed by title also failed: ${getErrorText(rssError, secrets)}`,
        )
      }
      return { rows, errorText: `The list by AniDB id failed, so the search read the RSS feed by title. ${listText}` }
    }
  }

  /**
   * Reads the rutracker file lists and the nyaa track lists of the releases, 4 at a time. The service reads a kinozal
   * file list only on a preview. At the deadline no new read starts, and a read that ends later gives nothing. A failed
   * read also leaves its release assumed. A read that runs at the deadline continues until its own end, because a
   * provider read takes no abort signal. The shared reads keep a repeated search from starting the same read again.
   */
  async function readDetections(
    releases: readonly FoundRelease[],
    item: SearchItem,
  ): Promise<{ detections: Detections; trackListLevels: TrackListLevels }> {
    const rutracker = providers.find(
      (provider) => provider.name === 'rutracker' && provider.capabilities.includes('torrentDownload'),
    )
    const getTrackList = providers.find((provider) => provider.name === 'nyaa')?.getTrackList
    const waiting = releases.filter((release) =>
      release.provider === 'rutracker'
        ? rutracker !== undefined
        : release.kept.row.trackListId !== undefined && getTrackList !== undefined,
    )
    const detections = new Map<string, FileListDetection>()
    const trackListLevels = new Map<string, SubtitleLevel>()
    const queries = getSearchQueries(item.searchTitles)
    let isOver = false
    async function read(row: RowWithLink): Promise<void> {
      if (row.trackListId !== undefined && getTrackList !== undefined) {
        const trackList = await getTrackList(row.trackListId)
        if (!isOver && trackList !== null) trackListLevels.set(row.downloadUrl, getSubtitleLevel(trackList))
        return
      }
      const provider = rutracker!
      const files = await reuseFileList(`rutracker:fileList:${row.downloadUrl}`, now().getTime(), async () => {
        const { torrent } = await provider.getTorrent({ url: row.downloadUrl, topicUrl: row.topicUrl, queries })
        return torrent.files
      })
      if (!isOver) detections.set(row.downloadUrl, detectRow(item, row, files))
    }
    async function readNext(): Promise<void> {
      for (let release = waiting.shift(); release !== undefined && !isOver; release = waiting.shift()) {
        const { row } = release.kept
        try {
          await read(row)
        } catch (error) {
          // An owner error is a known failure of the tracker. The release keeps its assumed values.
          if (!(error instanceof OwnerError)) {
            writeWarning(`The search could not detect the values of the release "${row.title}": ${getErrorText(error, secrets)}`)
          }
        }
      }
    }
    if (waiting.length === 0) return { detections, trackListLevels }
    const reads = Array.from({ length: DETECTION_READS_AT_ONCE }, readNext)
    await Promise.race([Promise.all(reads), wait(DETECTION_DEADLINE_MILLISECONDS)])
    isOver = true
    return { detections, trackListLevels }
  }

  /**
   * The title data chooses the first releases. Only these get detected values, and the sort runs again among them.
   * The other releases follow in the order of the title data.
   */
  async function finish(
    state: SearchState,
    item: SearchItem,
    searchKey: string,
    rows: readonly ReleaseRow[],
    searchNumber: number,
  ) {
    const byTitle = buildReleases(item, rows)
    const firstReleases = byTitle.slice(0, DETECTED_RELEASE_COUNT)
    const { detections, trackListLevels } = await readDetections(firstReleases, item)
    const found = [
      ...buildReleases(item, firstReleases.map((release) => release.kept.row), detections, trackListLevels),
      ...byTitle.slice(DETECTED_RELEASE_COUNT),
    ]
    const isNewest = newestByKey.get(searchKey) === searchNumber
    const kept = keptReleases.keep(searchKey, found.map((release) => release.kept), isNewest)
    const releases = found.map(({ kept: _kept, ...release }, index) => ({ id: kept[index]!.id, ...release }))
    state.result = {
      missingCodes: 'movieId' in item ? [] : item.missingEpisodes.map(formatSingleCode),
      searchTitles: item.searchTitles,
      ownerTitles: item.ownerTitles,
      hasMovieFile: 'movieId' in item && item.hasFile,
      recommendedId: releases[0]?.brokenRule === null ? releases[0].id : null,
      releases,
    }
    const finished = releases.map((release, index) => ({ release, kept: kept[index]! }))
    for (const listener of [...(parts.onFinished === undefined ? [] : [parts.onFinished]), ...state.listeners]) {
      // A failed listener is no failure of the search, so the page still gets the rows.
      try {
        listener(finished)
      } catch (error) {
        writeWarning(`The service could not store the results of a release search: ${getErrorText(error, secrets)}`)
      }
    }
    state.listeners = []
  }

  return {
    start(item: SearchItem, isFresh: boolean): number {
      const searchNumber = (lastNumber += 1)
      const searchKey = 'movieId' in item ? `movie:${item.movieId}` : `${item.seriesId}:${item.seasonNumber}`
      newestByKey.set(searchKey, searchNumber)
      // Nyaa holds only anime. A movie gets only the nyaa list by its AniDB id.
      const isNyaaSearched = 'seriesId' in item ? item.isAnime : item.anidbId !== null
      const searching = providers.filter(
        (provider) => provider.capabilities.includes('titleSearch') && (provider.name !== 'nyaa' || isNyaaSearched),
      )
      const queries = getSearchQueries(item.searchTitles)
      const state: SearchState = {
        providers: searching.map((provider) => ({ provider: provider.name, state: 'reading' })),
        result: null,
        listeners: [],
        failureListeners: [],
      }
      searches.set(searchNumber, state)
      for (const oldNumber of [...searches.keys()].slice(0, -KEPT_SEARCH_COUNT)) searches.delete(oldNumber)

      const reads = searching.map(async (provider, index) => {
        const { name } = provider
        try {
          const { rows, errorText } =
            name !== 'nyaa'
              ? { rows: await readProvider(provider, queries, isFresh, getTitleSearchKind(item)), errorText: null }
              : 'seriesId' in item
                ? await readNyaa(provider, item, queries, isFresh)
                : { rows: await readNyaaMovie(provider, item, isFresh), errorText: null }
          const count = rows.length
          state.providers[index] = { provider: name, state: 'done', count, ...(errorText === null ? {} : { errorText }) }
          return rows
        } catch (error) {
          state.providers[index] = { provider: name, state: 'failed', errorText: getErrorText(error, secrets) }
          return []
        }
      })
      void Promise.all(reads)
        .then((lists) => finish(state, item, searchKey, lists.flat(), searchNumber))
        .catch((error: unknown) => {
          state.failure = error
          for (const listener of state.failureListeners) listener()
          state.failureListeners = []
        })
      return searchNumber
    },

    /** An error of the search itself is thrown here, so that the page gets it as the answer to its request. */
    getProgress(searchNumber: number): SearchProgressAnswer {
      const state = searches.get(searchNumber)
      if (state === undefined) {
        throw new OwnerError('The service no longer holds this search. Search again.', 404)
      }
      if (state.failure !== undefined) throw state.failure
      return { providers: [...state.providers], result: state.result }
    },

    findRelease: keptReleases.findRelease,

    /**
     * Reads the nyaa releases of the season for the automatic work. The read uses no kept read, and its result
     * replaces the kept read. Each release stays a separate row, because a nyaa release is always one job.
     */
    readNyaaReleases(item: SeriesSearchItem): Promise<{ rows: ReleaseRow[]; errorText: string | null }> {
      const provider = providers.find((candidate) => candidate.name === 'nyaa')
      if (provider === undefined) return Promise.resolve({ rows: [], errorText: null })
      return readNyaa(provider, item, getSearchQueries(item.searchTitles), true, false)
    },

    /**
     * Reads the nyaa list of one AniDB id for the automatic work of an anime movie. The read uses no kept read, and
     * its result replaces the kept read. Without the nyaa provider the list is empty.
     */
    readNyaaList(anidbId: number): Promise<ReleaseRow[]> {
      const provider = providers.find((candidate) => candidate.name === 'nyaa')
      return provider === undefined ? Promise.resolve([]) : readNyaaList(provider, anidbId, true)
    },

    /**
     * Gives the releases of the search to the listener: at once for a finished search, or else when the search ends.
     * A failed search and a search that the service no longer holds never call the listener. They call onFailed.
     */
    addFinishedListener(searchNumber: number, listener: FinishedListener, onFailed: () => void = () => {}): void {
      const state = searches.get(searchNumber)
      if (state === undefined || state.failure !== undefined) {
        onFailed()
        return
      }
      if (state.result === null) {
        state.listeners.push(listener)
        state.failureListeners.push(onFailed)
        return
      }
      listener(
        state.result.releases.flatMap((release) => {
          const kept = keptReleases.findRelease(release.id)
          return kept === undefined ? [] : [{ release, kept }]
        }),
      )
    },
  }
}

export type ReleaseSearches = ReturnType<typeof createReleaseSearches>

/**
 * The preview of a search result continues like the preview of its kept link, which is a magnet link or a link.
 * A result that the server no longer keeps is refused.
 */
export function getReleaseInput(release: KeptLink | undefined): { kind: 'magnet' | 'link'; url: string } {
  if (release === undefined) {
    throw new OwnerError('The service no longer holds this search result. Search again, then preview a release.')
  }
  const url = release.row.downloadUrl
  return { kind: isMagnetLink(url) ? 'magnet' : 'link', url }
}
