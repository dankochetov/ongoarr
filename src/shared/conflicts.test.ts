import { expect, test } from 'bun:test'
import { formatConflict, getConflicts } from './conflicts'

/** A selected file with its link. Each episode is written as its season number and its episode number. */
function createSelectedFile(path: string, episodes: [number, number][]) {
  return { path, episodes: episodes.map(([seasonNumber, episodeNumber]) => ({ seasonNumber, episodeNumber })) }
}

test('three selected files on one episode are one conflict', () => {
  const files = [
    createSelectedFile('Series - 09.mkv', [[2, 9]]),
    createSelectedFile('Series - 09v2.mkv', [[2, 9]]),
    createSelectedFile('Series - 09v3.mkv', [[2, 9]]),
    createSelectedFile('Series - 10.mkv', [[2, 10]]),
  ]

  expect(getConflicts(files)).toEqual([
    { code: 'S02E09', paths: ['Series - 09.mkv', 'Series - 09v2.mkv', 'Series - 09v3.mkv'] },
  ])
})

test('a file with two episodes is in the conflict of each episode that it shares', () => {
  const files = [
    createSelectedFile('Series - 09-10.mkv', [
      [2, 9],
      [2, 10],
    ]),
    createSelectedFile('Series - 09.mkv', [[2, 9]]),
    createSelectedFile('Series - 10.mkv', [[2, 10]]),
  ]

  expect(getConflicts(files)).toEqual([
    { code: 'S02E09', paths: ['Series - 09-10.mkv', 'Series - 09.mkv'] },
    { code: 'S02E10', paths: ['Series - 09-10.mkv', 'Series - 10.mkv'] },
  ])
})

test('the same episode number in two seasons is no conflict', () => {
  const files = [createSelectedFile('Series S01E09.mkv', [[1, 9]]), createSelectedFile('Series S02E09.mkv', [[2, 9]])]

  expect(getConflicts(files)).toEqual([])
})

test('the conflicts stand in the order of their episodes', () => {
  // A sort of the codes as texts puts S01E100 before S01E99.
  const files = [
    createSelectedFile('Series - 100.mkv', [[1, 100]]),
    createSelectedFile('Series - 100v2.mkv', [[1, 100]]),
    createSelectedFile('Series - 99.mkv', [[1, 99]]),
    createSelectedFile('Series - 99v2.mkv', [[1, 99]]),
  ]

  expect(getConflicts(files).map((conflict) => conflict.code)).toEqual(['S01E99', 'S01E100'])
})

test('the sentence of a conflict names the episode and each file without its folders', () => {
  const conflict = { code: 'S02E09', paths: ['Pack/Season 2/Series - 09.mkv', 'Pack/Series - 09v2.mkv'] }

  expect(formatConflict(conflict)).toBe('S02E09 has 2 selected files: Series - 09.mkv, Series - 09v2.mkv.')
})
