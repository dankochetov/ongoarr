import { compareBySeasonAndNumber } from '../shared/episodes'
import type { Episode } from '../shared/episodes'
import { compareTitles } from '../shared/titles'
import { getEpisodeStatus } from './episode-status'
import type { EpisodeWatchStates } from './jellyfin'
import { getWatchedField } from './page-watch-states'
import type { Movie } from './radarr'
import type { SonarrSeries } from './sonarr'
import { toMovieFileAnswer } from './state'
import type { MovieFileAnswer, StripEpisodeAnswer } from './state'

export type LibrarySeriesTile = {
  id: number
  title: string
  year: number | null
  /** The time when Sonarr added the series. */
  addedAt: string | null
  isFollowed: boolean
  missingCount: number
}

export type LibraryMovieTile = {
  id: number
  title: string
  year: number | null
  /** The time when Radarr added the movie. */
  addedAt: string | null
  isFollowed: boolean
  hasFile: boolean
}

/** The movies of Radarr, or the error text of a failed read, so that the page still shows the series. */
export type LibraryMoviesPart = { tiles: LibraryMovieTile[] } | { errorText: string }

/** The answer has no movie part when movies are off. */
export type LibraryAnswer = { series: LibrarySeriesTile[]; movies?: LibraryMoviesPart }

export type MovieDetailAnswer = {
  id: number
  title: string
  year: number | null
  /** For example 'announced', 'inCinemas' or 'released'. */
  status: string
  overview: string | null
  /** The digital release date that Radarr knows. */
  digitalRelease: string | null
  file: MovieFileAnswer | null
}

export type DetailStrip = { seasonNumber: number; isMonitored: boolean; episodes: StripEpisodeAnswer[] }

export type SeriesDetailAnswer = {
  id: number
  title: string
  year: number | null
  /** For example 'continuing', 'ended' or 'upcoming'. */
  status: string | null
  overview: string | null
  /** Every season without the specials of season 0, in season order. */
  strips: DetailStrip[]
}

/**
 * Sonarr counts an episode in episodeCount when it has a file, or when it is monitored and aired. The difference
 * to the file count is then the monitored episodes that aired and have no file. The specials of season 0 do not
 * count, because the detail page shows no strip for them.
 */
function countMissingFromStatistics(series: SonarrSeries): number {
  let missingCount = 0
  for (const season of series.seasons ?? []) {
    if (season.seasonNumber === 0) continue
    const { episodeCount = 0, episodeFileCount = 0 } = season.statistics ?? {}
    missingCount += Math.max(0, episodeCount - episodeFileCount)
  }
  return missingCount
}

/**
 * The statistics of Sonarr do not know the running jobs. So a series with a downloading episode has an entry in
 * the episode lists, and its count comes from the episode statuses.
 */
export function buildLibraryAnswer(input: {
  series: readonly SonarrSeries[]
  followedSeriesIds: readonly number[]
  episodesBySeriesId: ReadonlyMap<number, readonly Episode[]>
  downloadingEpisodeIds: ReadonlySet<number>
  now: Date
}): LibraryAnswer {
  const followedIds = new Set(input.followedSeriesIds)
  const tiles = input.series.map((series) => {
    const episodes = input.episodesBySeriesId.get(series.id)
    const missingCount =
      episodes === undefined
        ? countMissingFromStatistics(series)
        : episodes.filter(
            (episode) =>
              episode.seasonNumber > 0 &&
              getEpisodeStatus(episode, input.now, input.downloadingEpisodeIds) === 'missing',
          ).length
    return {
      id: series.id,
      title: series.title,
      year: series.year || null,
      addedAt: series.added ?? null,
      isFollowed: followedIds.has(series.id),
      missingCount,
    }
  })
  return { series: tiles.sort((first, second) => compareTitles(first.title, second.title)) }
}

/**
 * The monitored seasons of the series without its complete seasons. A season is complete when Sonarr lists episodes
 * for it and each of these episodes has a file. The specials of season 0 are not in the list.
 */
export function getSeasonsToMonitorOnFollow(series: SonarrSeries, episodes: readonly Episode[]): number[] {
  const seasonNumbers = (series.seasons ?? [])
    .filter((season) => season.seasonNumber > 0 && season.monitored)
    .map((season) => season.seasonNumber)
  return seasonNumbers.filter((seasonNumber) => {
    const episodesOfSeason = episodes.filter((episode) => episode.seasonNumber === seasonNumber)
    return episodesOfSeason.length === 0 || episodesOfSeason.some((episode) => !episode.hasFile)
  })
}

export function buildSeriesDetail(
  series: SonarrSeries,
  episodes: readonly Episode[],
  downloadingEpisodeIds: ReadonlySet<number>,
  now: Date,
  getState?: EpisodeWatchStates,
): SeriesDetailAnswer {
  const seasons = (series.seasons ?? [])
    .filter((season) => season.seasonNumber > 0)
    .sort((first, second) => first.seasonNumber - second.seasonNumber)
  const sortedEpisodes = episodes.toSorted(compareBySeasonAndNumber)
  return {
    id: series.id,
    title: series.title,
    year: series.year || null,
    status: series.status ?? null,
    overview: series.overview || null,
    strips: seasons.map((season) => ({
      seasonNumber: season.seasonNumber,
      isMonitored: season.monitored,
      episodes: sortedEpisodes
        .filter((episode) => episode.seasonNumber === season.seasonNumber)
        .map((episode) => ({
          number: episode.episodeNumber,
          status: getEpisodeStatus(episode, now, downloadingEpisodeIds),
          airTime: episode.airDateUtc ?? null,
          winnerName: null,
          leadHours: null,
          runnerUpName: null,
          sourcesWith: 0,
          sourcesTotal: 0,
          ...getWatchedField(episode, getState),
        })),
    })),
  }
}

export function buildMovieTiles(movies: readonly Movie[], followedMovieIds: readonly number[]): LibraryMovieTile[] {
  const followedIds = new Set(followedMovieIds)
  return movies
    .map((movie) => ({
      id: movie.id,
      title: movie.title,
      year: movie.year,
      addedAt: movie.addedAt,
      isFollowed: followedIds.has(movie.id),
      hasFile: movie.file !== null,
    }))
    .sort((first, second) => compareTitles(first.title, second.title))
}

export function buildMovieDetail(movie: Movie): MovieDetailAnswer {
  return {
    id: movie.id,
    title: movie.title,
    year: movie.year,
    status: movie.status,
    overview: movie.overview,
    digitalRelease: movie.digitalRelease,
    file: movie.file === null ? null : toMovieFileAnswer(movie.file),
  }
}
