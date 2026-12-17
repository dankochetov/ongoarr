import { compareBySeasonAndNumber } from '../shared/episodes'
import type { SeasonAndEpisodeNumber } from '../shared/episodes'

export type Season<ListedEpisode> = { seasonNumber: number; episodes: ListedEpisode[] }

/**
 * The episodes of each season in the order of their numbers. The seasons stand in series order with the
 * specials last.
 */
export function getSeasons<ListedEpisode extends SeasonAndEpisodeNumber>(
  episodes: readonly ListedEpisode[],
): Season<ListedEpisode>[] {
  const seasons = [...Map.groupBy(episodes.toSorted(compareBySeasonAndNumber), (episode) => episode.seasonNumber)]
  return seasons
    .map(([seasonNumber, seasonEpisodes]) => ({ seasonNumber, episodes: seasonEpisodes }))
    .sort((first, second) => Number(first.seasonNumber === 0) - Number(second.seasonNumber === 0))
}

/** The top left corner of a cell, as the browser reports it. */
type CellPlace = { left: number; top: number }

/**
 * The index of the cell that an arrow key moves the focus to, or -1 when no cell lies in that direction.
 * Left and right follow the order of the cells. Up and down go to the nearest row, and there to the cell
 * whose left edge is nearest. The cells can belong to several grids that stand below each other.
 */
export function findCellForKey(cells: readonly CellPlace[], index: number, key: string): number {
  if (key === 'ArrowLeft') return index - 1
  if (key === 'ArrowRight') return index + 1 < cells.length ? index + 1 : -1
  if (key !== 'ArrowUp' && key !== 'ArrowDown') return -1
  const from = cells[index]!
  const direction = key === 'ArrowUp' ? -1 : 1
  const getRowDistance = (cell: CellPlace) => (cell.top - from.top) * direction
  const cellsInDirection = cells.filter((cell) => getRowDistance(cell) > 0)
  const nearestRowDistance = Math.min(...cellsInDirection.map(getRowDistance))
  const cellsOfRow = cellsInDirection.filter((cell) => getRowDistance(cell) === nearestRowDistance)
  const getColumnDistance = (cell: CellPlace) => Math.abs(cell.left - from.left)
  const nearest = cellsOfRow.toSorted((first, second) => getColumnDistance(first) - getColumnDistance(second))[0]
  return nearest === undefined ? -1 : cells.indexOf(nearest)
}
