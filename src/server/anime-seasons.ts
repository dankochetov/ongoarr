import { normalizeTitle } from '../shared/titles'
import type { AnimeLists, EpisodeMapping, TvdbSeason } from './anime-lists'
import { parseTitle } from './title-parser'
import type { TitleFacts } from './title-parser'

/** One anime season of a series, as the Fribb list knows it, with the facts of the ScudLee list. */
export type AnimeSeason = {
  anidbId: number | null
  malId: number | null
  tvdbId: number
  tvdbSeason: TvdbSeason
  /** The TVDB episode is the episode of the anime season plus this offset, unless a mapping says otherwise. */
  episodeOffset: number
  /** The name of the ScudLee list, or null when that list has no entry with the AniDB id. */
  romajiName: string | null
  mappings: EpisodeMapping[]
}

export type TvdbEpisode = { seasonNumber: number; episodeNumber: number } | { absoluteNumber: number }

/** A numbering for an anime season that the id lists do not know. The owner must confirm it. */
export type ProposedNumbering = { seasonNumber: number; episodeOffset: 0 }

type TitleOfRelease = Pick<TitleFacts, 'titles' | 'years' | 'seasons' | 'tvSeasons' | 'part'>

function compareTvdbSeasons(first: TvdbSeason, second: TvdbSeason): number {
  if (first === second) return 0
  if (first === 'absolute') return -1
  if (second === 'absolute') return 1
  return first - second
}

function compareAnimeSeasons(first: AnimeSeason, second: AnimeSeason): number {
  return compareTvdbSeasons(first.tvdbSeason, second.tvdbSeason) || first.episodeOffset - second.episodeOffset
}

/**
 * The anime seasons of a series, in the order of their TVDB seasons and offsets. An absolute numbering of the
 * ScudLee list replaces the season of the Fribb list. A Fribb entry without a TVDB season takes the season of the
 * ScudLee list. An entry that has a season in neither list is left out.
 */
export function getAnimeSeasons(lists: AnimeLists, tvdbId: number): AnimeSeason[] {
  return (lists.fribbByTvdbId.get(tvdbId) ?? [])
    .flatMap((entry): AnimeSeason[] => {
      const scudLee = entry.anidbId === null ? undefined : lists.scudLeeByAnidbId.get(entry.anidbId)
      const numbering =
        scudLee?.defaultTvdbSeason === 'absolute' || (entry.tvdbSeason === null && scudLee !== undefined)
          ? { tvdbSeason: scudLee.defaultTvdbSeason, episodeOffset: scudLee.episodeOffset }
          : { tvdbSeason: entry.tvdbSeason, episodeOffset: entry.episodeOffset }
      if (numbering.tvdbSeason === null) return []
      return [
        {
          anidbId: entry.anidbId,
          malId: entry.malId,
          tvdbId,
          tvdbSeason: numbering.tvdbSeason,
          episodeOffset: numbering.episodeOffset,
          romajiName: scudLee?.name || null,
          mappings: scudLee?.mappings ?? [],
        },
      ]
    })
    .sort(compareAnimeSeasons)
}

function toTvdbEpisode(season: TvdbSeason, number: number): TvdbEpisode {
  return season === 'absolute' ? { absoluteNumber: number } : { seasonNumber: season, episodeNumber: number }
}

/**
 * The TVDB episodes of one episode of an anime season. AniDB season 1 holds the regular episodes, and AniDB season 0
 * holds the specials. A pair of the mapping list comes first, then a range, then the default season and offset.
 * A special without a mapping gives no episode.
 */
export function getTvdbEpisodes(season: AnimeSeason, episodeNumber: number, anidbSeason = 1): TvdbEpisode[] {
  const mappings = season.mappings.filter((mapping) => mapping.anidbSeason === anidbSeason)
  for (const mapping of mappings) {
    const pair = mapping.pairs.find(([anidbEpisode]) => anidbEpisode === episodeNumber)
    if (pair !== undefined) return pair[1].map((number) => toTvdbEpisode(mapping.tvdbSeason, number))
  }
  const range = mappings.find(
    ({ start, end }) => start !== null && episodeNumber >= start && (end === null || episodeNumber <= end),
  )
  if (range !== undefined) return [toTvdbEpisode(range.tvdbSeason, episodeNumber + range.offset)]
  if (anidbSeason !== 1) return []
  return [toTvdbEpisode(season.tvdbSeason, episodeNumber + season.episodeOffset)]
}

const NAME_YEAR = /\s*\(((?:19|20)\d\d)\)\s*$/
// The rest of a title after the romaji name, such as 'Season 2', '2', '2nd Season Part 4' or 'S2'.
const SEASON_WORDS = /^(?:\d+(?:st|nd|rd|th)?|season|part|cour|s(?=\d))+$/

/** The romaji title of a ScudLee name without the year that the list adds to tell apart series with one name. */
export function getRomajiTitle(romajiName: string | null | undefined): string | null {
  return romajiName?.replace(NAME_YEAR, '') || null
}

function toKey(text: string): string {
  return normalizeTitle(text).replaceAll(' ', '')
}

/**
 * The numbers that rutracker gives an anime season in the mark 'ТВ-N, часть M'. N counts the TVDB seasons of the
 * series without specials. M counts the anime seasons inside one TVDB season.
 */
function getTrackerNumbers(seasons: readonly AnimeSeason[]): Map<AnimeSeason, { tvSeason: number; part: number; partCount: number }> {
  const regular = seasons.filter((season) => season.tvdbSeason !== 0).sort(compareAnimeSeasons)
  const tvdbSeasons = [...new Set(regular.map((season) => season.tvdbSeason))]
  return new Map(
    regular.map((season) => {
      const sameTvdbSeason = regular.filter((other) => other.tvdbSeason === season.tvdbSeason)
      return [
        season,
        {
          tvSeason: tvdbSeasons.indexOf(season.tvdbSeason) + 1,
          part: sameTvdbSeason.indexOf(season) + 1,
          partCount: sameTvdbSeason.length,
        },
      ]
    }),
  )
}

/**
 * Matches a release title to one anime season by the romaji name of the ScudLee list.
 *
 * 1. A name of the title that equals the romaji name wins over a name that adds only season words to it.
 *    The year in the romaji name, such as 'Dan Da Dan (2025)', does not count in this comparison.
 * 2. If the title has years, a romaji name with a year inside them wins. A romaji name with another year drops out.
 * 3. The mark 'ТВ-N, часть M' cross-checks the match. An anime season with other tracker numbers drops out.
 *    The part counts only when the TVDB season has more than one anime season. A title without this mark uses its
 *    season code, such as 'S2E1-9', because Jackett removes the Cyrillic mark from rutracker titles.
 *
 * Returns null when no anime season or more than one anime season remains.
 */
export function findAnimeSeason(title: TitleOfRelease, animeSeasons: readonly AnimeSeason[]): AnimeSeason | null {
  const titleKeys = title.titles.map(toKey)
  const matches = animeSeasons.flatMap((season) => {
    if (season.romajiName === null) return []
    const nameYear = NAME_YEAR.exec(season.romajiName)?.[1]
    const key = toKey(getRomajiTitle(season.romajiName) ?? '')
    if (key === '') return []
    if (titleKeys.includes(key)) return [{ season, nameYear: nameYear ? Number(nameYear) : null, score: Infinity }]
    const isPrefix = titleKeys.some((titleKey) => titleKey.startsWith(key) && SEASON_WORDS.test(titleKey.slice(key.length)))
    return isPrefix ? [{ season, nameYear: nameYear ? Number(nameYear) : null, score: key.length }] : []
  })
  const bestScore = Math.max(...matches.map((match) => match.score))
  let candidates = matches.filter((match) => match.score === bestScore)

  const years = title.years
  if (years !== null) {
    const isInYears = (year: number) => year >= years.first && year <= years.last
    const inYears = candidates.filter((match) => match.nameYear !== null && isInYears(match.nameYear))
    candidates = inYears.length > 0 ? inYears : candidates.filter((match) => match.nameYear === null)
  }

  const tvSeasons = title.tvSeasons.length > 0 ? title.tvSeasons : title.seasons
  if (tvSeasons.length > 0) {
    const trackerNumbers = getTrackerNumbers(animeSeasons)
    candidates = candidates.filter((match) => {
      const numbers = trackerNumbers.get(match.season)
      if (numbers === undefined || !tvSeasons.includes(numbers.tvSeason)) return false
      return title.part === null || numbers.partCount === 1 || numbers.part === title.part
    })
  }
  return candidates.length === 1 ? candidates[0]!.season : null
}

/**
 * The numbering that the service proposes when the id lists do not know the anime season of a title.
 * The proposed season is the TVDB season after the last season that the id lists map for the series.
 * The service proposes it only when Sonarr has that season and the title has the mark 'ТВ-N' with the tracker number
 * after the last tracker number that the id lists know. A 'ТВ-N' of a known anime season or a skipped season gives
 * no proposal.
 * Returns null when the title matches a known anime season.
 */
export function getProposedNumbering(
  title: TitleOfRelease,
  animeSeasons: readonly AnimeSeason[],
  sonarrSeasonNumbers: readonly number[],
): ProposedNumbering | null {
  const knownTvSeasons = new Set([...getTrackerNumbers(animeSeasons).values()].map((numbers) => numbers.tvSeason))
  if (!title.tvSeasons.includes(knownTvSeasons.size + 1) || findAnimeSeason(title, animeSeasons) !== null) return null
  const mappedSeasons = animeSeasons.flatMap((season) =>
    [season.tvdbSeason, ...season.mappings.map((mapping) => mapping.tvdbSeason)].filter(
      (tvdbSeason): tvdbSeason is number => tvdbSeason !== 'absolute' && tvdbSeason > 0,
    ),
  )
  if (mappedSeasons.length === 0) return null
  const seasonNumber = Math.max(...mappedSeasons) + 1
  return sonarrSeasonNumbers.includes(seasonNumber) ? { seasonNumber, episodeOffset: 0 } : null
}

/**
 * Tells if the season in a torrent name contradicts an anime season that matched by its name alone. The name
 * 'Title (S02)' equals the romaji name of the first anime season when the list names the second one 'Title 2'.
 * A release group can count the arcs of a series on its own, so the season 1 contradicts nothing.
 */
function isContradictedBySeason(season: AnimeSeason, namedSeasons: readonly number[], animeSeasons: readonly AnimeSeason[]): boolean {
  if (namedSeasons.length === 0 || namedSeasons.includes(1) || season.tvdbSeason === 'absolute') return false
  const isNamed = (number: number | null) => number !== null && namedSeasons.includes(number)
  if (isNamed(season.tvdbSeason)) return false
  if (animeSeasons.some((other) => other.tvdbSeason !== 'absolute' && isNamed(other.tvdbSeason))) return true
  const numbersInName = getRomajiTitle(season.romajiName)?.match(/\d+/g) ?? []
  return !numbersInName.some((text) => isNamed(Number(text)))
}

/**
 * The anime season of a release: the anime season of the series with the AniDB id of the release, or else the match
 * of the topic title, or else the match of the torrent name. A match of the torrent name drops out when the mark
 * 'ТВ-N' of the topic title or the season in the torrent name contradicts it.
 */
export function findReleaseAnimeSeason(
  lists: AnimeLists,
  tvdbId: number | null,
  release: { torrentName: string; topicTitle: TitleOfRelease | null; anidbId?: number | undefined },
): AnimeSeason | null {
  if (tvdbId === null) return null
  const animeSeasons = getAnimeSeasons(lists, tvdbId)
  const byAnidbId = animeSeasons.find((season) => release.anidbId !== undefined && season.anidbId === release.anidbId)
  if (byAnidbId !== undefined) return byAnidbId
  const byTopicTitle = release.topicTitle === null ? null : findAnimeSeason(release.topicTitle, animeSeasons)
  if (byTopicTitle !== null) return byTopicTitle
  const torrentTitle = parseTitle(release.torrentName, 'nyaa')
  const byTorrentName = findAnimeSeason(
    { ...torrentTitle, seasons: [], tvSeasons: release.topicTitle?.tvSeasons ?? [] },
    animeSeasons,
  )
  if (byTorrentName === null || isContradictedBySeason(byTorrentName, torrentTitle.seasons, animeSeasons)) return null
  return byTorrentName
}

/** The anime season with the AniDB id, or null when the id lists do not know it. */
export function findAnimeSeasonByAnidbId(lists: AnimeLists, anidbId: number): AnimeSeason | null {
  const tvdbId = lists.fribbByAnidbId.get(anidbId)?.find((entry) => entry.tvdbId !== null)?.tvdbId ?? null
  if (tvdbId === null) return null
  return getAnimeSeasons(lists, tvdbId).find((season) => season.anidbId === anidbId) ?? null
}
