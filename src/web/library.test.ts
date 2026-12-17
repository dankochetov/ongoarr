import { expect, test } from 'bun:test'
import type { LibrarySeriesTile } from './api'
import { getShownTiles } from './library'

function createTile(id: number, title: string, year: number | null, addedAt: string | null): LibrarySeriesTile {
  return { id, title, year, addedAt, isFollowed: false, missingCount: 0 }
}

const TILES = [
  createTile(1, 'paper Lanterns', 2021, '2025-03-01T10:00:00Z'),
  createTile(2, 'Moonlit Harbor', 2024, '2026-01-10T12:00:00Z'),
  createTile(3, 'Glass Orchard', null, null),
  createTile(4, 'Salt Meadow', 2024, '2024-06-01T09:00:00Z'),
]

const getIds = (tiles: readonly LibrarySeriesTile[]) => tiles.map((tile) => tile.id)

test('the title sort orders the tiles by title without regard to case', () => {
  expect(getIds(getShownTiles(TILES, { sort: 'title', filter: '' }))).toEqual([3, 2, 1, 4])
})

test('the sort by date added shows the newest first and a tile without a date last', () => {
  expect(getIds(getShownTiles(TILES, { sort: 'addedAt', filter: '' }))).toEqual([2, 1, 4, 3])
})

test('the year sort shows the newest year first, the same year in title order and no year last', () => {
  expect(getIds(getShownTiles(TILES, { sort: 'year', filter: '' }))).toEqual([2, 4, 1, 3])
})

test('the filter keeps the tiles whose title holds the text, without regard to case and punctuation', () => {
  expect(getIds(getShownTiles(TILES, { sort: 'title', filter: 'HARB' }))).toEqual([2])
  expect(getIds(getShownTiles(TILES, { sort: 'title', filter: '  paper-lanterns ' }))).toEqual([1])
  expect(getShownTiles(TILES, { sort: 'title', filter: 'Ocean' })).toEqual([])
})
