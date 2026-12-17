import { expect, test } from 'bun:test'
import { findCellForKey, getSeasons } from './episode-grid'

function episode(seasonNumber: number, episodeNumber: number) {
  return { seasonNumber, episodeNumber }
}

test('the seasons stand in the order of their numbers with the specials last', () => {
  const episodes = [episode(10, 1), episode(0, 1), episode(9, 1), episode(2, 1)]

  expect(getSeasons(episodes).map((season) => season.seasonNumber)).toEqual([2, 9, 10, 0])
})

test('the episodes of a season stand in the order of their numbers', () => {
  const episodes = [episode(1, 10), episode(1, 9), episode(2, 1), episode(1, 1)]

  expect(getSeasons(episodes)).toEqual([
    { seasonNumber: 1, episodes: [episode(1, 1), episode(1, 9), episode(1, 10)] },
    { seasonNumber: 2, episodes: [episode(2, 1)] },
  ])
})

test('a series without episodes has no season', () => {
  expect(getSeasons([])).toEqual([])
})

/**
 * The cells of two grids with three columns, as a browser places them. The first grid has the cells 0 to 4 in
 * two rows. A heading stands between the grids, and the second grid has the cells 5 to 8 in two rows.
 */
const CELLS = [
  { left: 0, top: 0 },
  { left: 90, top: 0 },
  { left: 180, top: 0 },
  { left: 0, top: 50 },
  { left: 90, top: 50 },
  { left: 0, top: 130 },
  { left: 90, top: 130 },
  { left: 180, top: 130 },
  { left: 0, top: 180 },
]

test('the left and the right arrow key follow the order of the cells, also from one grid to the next', () => {
  expect(findCellForKey(CELLS, 1, 'ArrowRight')).toBe(2)
  expect(findCellForKey(CELLS, 2, 'ArrowRight')).toBe(3)
  expect(findCellForKey(CELLS, 4, 'ArrowRight')).toBe(5)
  expect(findCellForKey(CELLS, 5, 'ArrowLeft')).toBe(4)
  expect(findCellForKey(CELLS, 1, 'ArrowLeft')).toBe(0)
})

test('the up and the down arrow key go to the cell of the same column in the nearest row', () => {
  expect(findCellForKey(CELLS, 1, 'ArrowDown')).toBe(4)
  expect(findCellForKey(CELLS, 4, 'ArrowUp')).toBe(1)
  // The nearest row below the first grid is the first row of the second grid.
  expect(findCellForKey(CELLS, 3, 'ArrowDown')).toBe(5)
  expect(findCellForKey(CELLS, 6, 'ArrowUp')).toBe(4)
})

test('a row without a cell in the column gives its nearest cell', () => {
  // The second row of the first grid has no third cell.
  expect(findCellForKey(CELLS, 2, 'ArrowDown')).toBe(4)
  expect(findCellForKey(CELLS, 7, 'ArrowUp')).toBe(4)
  expect(findCellForKey(CELLS, 7, 'ArrowDown')).toBe(8)
})

test('an arrow key at the edge of the grid and every other key find no cell', () => {
  expect(findCellForKey(CELLS, 0, 'ArrowLeft')).toBe(-1)
  expect(findCellForKey(CELLS, 8, 'ArrowRight')).toBe(-1)
  expect(findCellForKey(CELLS, 1, 'ArrowUp')).toBe(-1)
  expect(findCellForKey(CELLS, 8, 'ArrowDown')).toBe(-1)
  expect(findCellForKey(CELLS, 4, 'Home')).toBe(-1)
  expect(findCellForKey(CELLS, 4, 'a')).toBe(-1)
})
