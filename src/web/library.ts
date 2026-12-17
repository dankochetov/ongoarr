import { compareTitles, normalizeTitle } from '../shared/titles'
import type { MovieDetail, SeriesDetail } from './api'
import type { DetailItem } from './components/DetailPage'
import { formatMovieStatus, formatSeriesStatus } from './formats'

export type LibrarySort = 'title' | 'addedAt' | 'year'

export type LibraryTab = 'series' | 'movies'

/** The tab, the sort and the title filter of the Library page. They stay when the owner opens a detail page and goes back. */
export type LibraryView = { tab: LibraryTab; sort: LibrarySort; filter: string }

/** The values of a series tile or a movie tile that the sort and the filter read. */
type SortedTile = { title: string; year: number | null; addedAt: string | null }

export const LIBRARY_SORT_LABELS: Record<LibrarySort, string> = {
  title: 'Title',
  addedAt: 'Date added',
  year: 'Year',
}

/** The newest first. A tile without the value goes to the end. */
function compareNewestFirst(first: number | null, second: number | null): number {
  return (second ?? -Infinity) - (first ?? -Infinity) || 0
}

function getAddedTime(tile: SortedTile): number | null {
  const time = Date.parse(tile.addedAt ?? '')
  return Number.isNaN(time) ? null : time
}

/**
 * The tiles whose title holds the filter text, in the order of the sort. The filter ignores case and punctuation.
 * Tiles with the same date or year are in title order.
 */
export function getShownTiles<Tile extends SortedTile>(
  tiles: readonly Tile[],
  view: Pick<LibraryView, 'sort' | 'filter'>,
): Tile[] {
  const filter = normalizeTitle(view.filter)
  const byTitle = (first: Tile, second: Tile) => compareTitles(first.title, second.title)
  const compare = {
    title: byTitle,
    addedAt: (first: Tile, second: Tile) =>
      compareNewestFirst(getAddedTime(first), getAddedTime(second)) || byTitle(first, second),
    year: (first: Tile, second: Tile) => compareNewestFirst(first.year, second.year) || byTitle(first, second),
  }[view.sort]
  return tiles.filter((tile) => normalizeTitle(tile.title).includes(filter)).toSorted(compare)
}

export function formatMissingCount(count: number): string {
  return count === 1 ? '1 missing episode' : `${count} missing episodes`
}

export function getSeriesDetailItem(series: SeriesDetail): DetailItem {
  const statusText = series.status === null ? null : formatSeriesStatus(series.status)
  return { title: series.title, year: series.year, overview: series.overview, statusText }
}

export function getMovieDetailItem(movie: MovieDetail): DetailItem {
  return { title: movie.title, year: movie.year, overview: movie.overview, statusText: formatMovieStatus(movie.status) }
}
