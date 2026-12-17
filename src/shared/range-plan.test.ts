import { expect, test } from 'bun:test'
import { formatEpisodeCode, formatSingleCode } from './episodes'
import type { SeasonAndEpisodeNumber } from './episodes'
import { createLongSeries } from './episodes.fixture'
import { buildRangePlan, getRangeMethod } from './range-plan'
import type { RangeFile, RangeMethod } from './range-plan'

const LONG_SERIES = createLongSeries()

/** A file with a bare number in its name. Several numbers make a name such as 'Series - 01-02.mkv'. */
function createNumberedFile(...numbers: number[]): RangeFile {
  const numberText = numbers.map((number) => String(number).padStart(2, '0')).join('-')
  return { name: `Series - ${numberText}.mkv`, numbers, firstVersionName: null }
}

function createNamedFile(name: string, fields: Partial<RangeFile> = {}): RangeFile {
  return { name, numbers: [], firstVersionName: null, ...fields }
}

function episode(seasonNumber: number, episodeNumber: number): SeasonAndEpisodeNumber {
  return { seasonNumber, episodeNumber }
}

/** The plan in the long-series fixture, with the new links as pairs of a file name and an episode code. */
function plan(files: RangeFile[], target: SeasonAndEpisodeNumber, method: RangeMethod, numberOnTarget?: number) {
  const { links, skipped } = buildRangePlan(files, target, method, LONG_SERIES, numberOnTarget)
  return { links: links.map(({ name, episodes }) => [name, formatEpisodeCode(episodes, LONG_SERIES)]), skipped }
}

test('by number the files 1 to 25 on S01E01 continue from S01E20 to S02E01', () => {
  const files = Array.from({ length: 25 }, (_, index) => createNumberedFile(index + 1))

  const { links, skipped } = buildRangePlan(files, episode(1, 1), 'byNumber', LONG_SERIES)

  // Season 1 of the fixture has 20 episodes.
  expect(links.map(({ episodes }) => episodes.map(formatSingleCode))).toEqual([
    ['S01E01'],
    ['S01E02'],
    ['S01E03'],
    ['S01E04'],
    ['S01E05'],
    ['S01E06'],
    ['S01E07'],
    ['S01E08'],
    ['S01E09'],
    ['S01E10'],
    ['S01E11'],
    ['S01E12'],
    ['S01E13'],
    ['S01E14'],
    ['S01E15'],
    ['S01E16'],
    ['S01E17'],
    ['S01E18'],
    ['S01E19'],
    ['S01E20'],
    ['S02E01'],
    ['S02E02'],
    ['S02E03'],
    ['S02E04'],
    ['S02E05'],
  ])
  expect(links[19]!.name).toBe('Series - 20.mkv')
  expect(links[24]!.name).toBe('Series - 25.mkv')
  expect(skipped).toEqual([])
})

test('by number the lowest number lands on the target, and a gap in the numbers stays a gap', () => {
  const files = [createNumberedFile(168), createNumberedFile(169), createNumberedFile(171)]

  // No file gets S09E03.
  expect(plan(files, episode(9, 1), 'byNumber').links).toEqual([
    ['Series - 168.mkv', 'S09E01'],
    ['Series - 169.mkv', 'S09E02'],
    ['Series - 171.mkv', 'S09E04'],
  ])
})

test('by number the walk continues over a season end', () => {
  const files = [187, 188, 189, 190, 191].map((number) => createNumberedFile(number))

  // Season 9 of the fixture has 22 episodes.
  expect(plan(files, episode(9, 20), 'byNumber').links).toEqual([
    ['Series - 187.mkv', 'S09E20'],
    ['Series - 188.mkv', 'S09E21'],
    ['Series - 189.mkv', 'S09E22'],
    ['Series - 190.mkv', 'S10E01'],
    ['Series - 191.mkv', 'S10E02'],
  ])
})

test('with a number on the target the number 1 lands on the target also when the files 01 to 04 are absent', () => {
  const files = [5, 6, 7, 8].map((number) => createNumberedFile(number))

  // Season 9 of the fixture has 22 episodes.
  expect(plan(files, episode(9, 1), 'byNumber', 1).links).toEqual([
    ['Series - 05.mkv', 'S09E05'],
    ['Series - 06.mkv', 'S09E06'],
    ['Series - 07.mkv', 'S09E07'],
    ['Series - 08.mkv', 'S09E08'],
  ])
})

test('with a number on the target the walk continues over the season end', () => {
  expect(plan([createNumberedFile(23)], episode(9, 1), 'byNumber', 1).links).toEqual([['Series - 23.mkv', 'S10E01']])
})

test('with a number on the target the method in name order still gives the first file the target', () => {
  const files = [createNumberedFile(5), createNamedFile('Series - Finale.mkv')]

  expect(plan(files, episode(9, 1), 'inNameOrder', 1).links).toEqual([
    ['Series - 05.mkv', 'S09E01'],
    ['Series - Finale.mkv', 'S09E02'],
  ])
})

test('by number a file with several numbers takes that many episodes in a row', () => {
  const files = [createNumberedFile(1, 2), createNumberedFile(3), createNumberedFile(20, 21)]

  expect(plan(files, episode(1, 1), 'byNumber').links).toEqual([
    ['Series - 01-02.mkv', 'S01E01-E02'],
    ['Series - 03.mkv', 'S01E03'],
    ['Series - 20-21.mkv', 'S01E20-S02E01'],
  ])
})

test('by number two files with the same number get the same episode', () => {
  const fileOfOtherFolder = createNamedFile('720p/Series - 05.mkv', { numbers: [5] })
  const files = [fileOfOtherFolder, createNumberedFile(5), createNumberedFile(6)]

  expect(plan(files, episode(2, 3), 'byNumber').links).toEqual([
    ['720p/Series - 05.mkv', 'S02E03'],
    ['Series - 05.mkv', 'S02E03'],
    ['Series - 06.mkv', 'S02E04'],
  ])
})

test('a position past the last episode gives no link, and the file is skipped with that cause', () => {
  const files = [createNumberedFile(1), createNumberedFile(2), createNumberedFile(3), createNumberedFile(4)]

  // Season 17 is the last season of the fixture, and it has 13 episodes.
  expect(plan(files, episode(17, 12), 'byNumber')).toEqual({
    links: [
      ['Series - 01.mkv', 'S17E12'],
      ['Series - 02.mkv', 'S17E13'],
    ],
    skipped: [
      { name: 'Series - 03.mkv', cause: 'pastLastEpisode' },
      { name: 'Series - 04.mkv', cause: 'pastLastEpisode' },
    ],
  })
})

test('a file whose last number is past the last episode gets no link', () => {
  expect(plan([createNumberedFile(1, 2)], episode(17, 13), 'byNumber')).toEqual({
    links: [],
    skipped: [{ name: 'Series - 01-02.mkv', cause: 'pastLastEpisode' }],
  })
})

test.each(['byNumber', 'inNameOrder'] as const)('a target in the specials walks only season 0 (%s)', (method) => {
  const files = [createNumberedFile(1), createNumberedFile(2), createNumberedFile(3)]

  // The fixture has two specials. The walk does not continue with S01E01.
  expect(plan(files, episode(0, 1), method)).toEqual({
    links: [
      ['Series - 01.mkv', 'S00E01'],
      ['Series - 02.mkv', 'S00E02'],
    ],
    skipped: [{ name: 'Series - 03.mkv', cause: 'pastLastEpisode' }],
  })
})

test('a target that the series does not have gives no link', () => {
  expect(plan([createNumberedFile(1)], episode(18, 1), 'byNumber').links).toEqual([])
  expect(plan([createNumberedFile(1)], episode(18, 1), 'inNameOrder').links).toEqual([])
})

test('in name order each file gets the next episode, over a season end', () => {
  // A text sort puts 'Series - 10.mkv' before 'Series - 9.mkv'.
  const files = [
    createNamedFile('Series - 10.mkv', { numbers: [10] }),
    createNamedFile('Series - Finale.mkv'),
    createNamedFile('Series - 9.mkv', { numbers: [9] }),
  ]

  expect(plan(files, episode(1, 19), 'inNameOrder').links).toEqual([
    ['Series - 9.mkv', 'S01E19'],
    ['Series - 10.mkv', 'S01E20'],
    ['Series - Finale.mkv', 'S02E01'],
  ])
})

test('in name order a file with several numbers takes that many episodes', () => {
  const files = [createNumberedFile(4, 5), createNumberedFile(9), createNamedFile('Series - Finale.mkv')]

  expect(plan(files, episode(3, 1), 'inNameOrder').links).toEqual([
    ['Series - 04-05.mkv', 'S03E01-E02'],
    ['Series - 09.mkv', 'S03E03'],
    ['Series - Finale.mkv', 'S03E04'],
  ])
})

test('the method is by number when every file of the set has a number, and in name order in every other case', () => {
  expect(getRangeMethod([createNumberedFile(1), createNumberedFile(2, 3)])).toBe('byNumber')
  expect(getRangeMethod([createNumberedFile(1), createNamedFile('Series - Finale.mkv')])).toBe('inNameOrder')
})

test('by number a file without a number keeps its link, and the other files map', () => {
  const files = [createNumberedFile(7), createNamedFile('Series - Finale.mkv'), createNumberedFile(8)]

  expect(plan(files, episode(4, 1), 'byNumber')).toEqual({
    links: [
      ['Series - 07.mkv', 'S04E01'],
      ['Series - 08.mkv', 'S04E02'],
    ],
    skipped: [{ name: 'Series - Finale.mkv', cause: 'noNumber' }],
  })
})

test('a second version whose first version is in the set gets the link of that file and takes no position', () => {
  const files = [
    createNumberedFile(9),
    createNamedFile('Series - 09v2.mkv', { numbers: [9], firstVersionName: 'Series - 09.mkv' }),
    createNamedFile('Series - Finale.mkv'),
  ]

  expect(plan(files, episode(2, 9), 'inNameOrder').links).toEqual([
    ['Series - 09.mkv', 'S02E09'],
    ['Series - 09v2.mkv', 'S02E09'],
    ['Series - Finale.mkv', 'S02E10'],
  ])
})

test('a second version whose first version is not in the set takes a position of its own', () => {
  const files = [
    createNamedFile('Series - 09v2.mkv', { numbers: [9], firstVersionName: 'Series - 09.mkv' }),
    createNamedFile('Series - Finale.mkv'),
  ]

  expect(plan(files, episode(2, 9), 'inNameOrder').links).toEqual([
    ['Series - 09v2.mkv', 'S02E09'],
    ['Series - Finale.mkv', 'S02E10'],
  ])
})

test('a second version is skipped with the cause of its first version', () => {
  const files = [
    createNumberedFile(1),
    createNumberedFile(2),
    createNamedFile('Series - 02v2.mkv', { numbers: [2], firstVersionName: 'Series - 02.mkv' }),
  ]

  expect(plan(files, episode(17, 13), 'byNumber').skipped).toEqual([
    { name: 'Series - 02.mkv', cause: 'pastLastEpisode' },
    { name: 'Series - 02v2.mkv', cause: 'pastLastEpisode' },
  ])
})

test('the plan of an empty set holds no link and no skipped file', () => {
  expect(plan([], episode(1, 1), 'byNumber')).toEqual({ links: [], skipped: [] })
})
