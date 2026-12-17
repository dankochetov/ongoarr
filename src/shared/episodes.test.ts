import { expect, test } from 'bun:test'
import {
  compareEpisodeCodes,
  formatCodeList,
  formatEpisodeCode,
  getAbsoluteNumbers,
  getCodeSeasons,
  getSeriesOrder,
  mapStoredCode,
  resolveEpisodeCode,
} from './episodes'
import type { Episode } from './episodes'
import {
  createEpisode,
  createLongSeries,
  createTwoSeasons,
  createUnevenlyNumberedSeason,
  createUnnumberedSeries,
} from './episodes.fixture'

function find(episodes: Episode[], seasonNumber: number, episodeNumber: number): Episode {
  const episode = episodes.find((item) => item.seasonNumber === seasonNumber && item.episodeNumber === episodeNumber)
  if (episode === undefined) throw new Error(`The fixture has no episode ${seasonNumber}x${episodeNumber}.`)
  return episode
}

function resolveToIds(text: string, episodes: Episode[]): number[] | string {
  const result = resolveEpisodeCode(text, episodes)
  return 'episodes' in result ? result.episodes.map((episode) => episode.id) : result.cause
}

test('the fixture of the long series has 379 episodes with the absolute numbers 1 to 379 and two specials', () => {
  const episodes = createLongSeries()

  expect(episodes).toHaveLength(381)
  expect(find(episodes, 1, 1).absoluteEpisodeNumber).toBe(1)
  expect(find(episodes, 14, 51).absoluteEpisodeNumber).toBe(316)
  expect(find(episodes, 16, 24).absoluteEpisodeNumber).toBe(366)
  expect(find(episodes, 17, 1).absoluteEpisodeNumber).toBe(367)
  expect(find(episodes, 17, 13).absoluteEpisodeNumber).toBe(379)
  expect(episodes.filter((episode) => episode.seasonNumber === 0)).toHaveLength(2)
})

test('the three small fixtures have the episodes of their descriptions', () => {
  expect(createUnnumberedSeries()).toHaveLength(62)
  expect(createTwoSeasons().filter((episode) => episode.hasFile).map((episode) => episode.id)).toEqual([
    1001, 1002, 1003, 1004, 1005, 1006, 1007, 1008, 1009, 1010, 1011, 1012,
  ])
  expect(find(createTwoSeasons(), 2, 1).absoluteEpisodeNumber).toBe(13)
  expect(find(createTwoSeasons(), 2, 12).absoluteEpisodeNumber).toBe(24)
  expect(createUnevenlyNumberedSeason().map((episode) => episode.absoluteEpisodeNumber)).toEqual([
    1, 2, 3, 3, 4, 6, 7, 8,
  ])
})

test('series order sorts the seasons and the episodes as numbers and holds no special', () => {
  const episodes = [
    createEpisode(10, 1),
    createEpisode(9, 10),
    createEpisode(9, 9),
    createEpisode(0, 1),
    createEpisode(9, 1),
    createEpisode(2, 1),
  ]

  const order = getSeriesOrder(episodes).map((episode) => [episode.seasonNumber, episode.episodeNumber])

  expect(order).toEqual([
    [2, 1],
    [9, 1],
    [9, 9],
    [9, 10],
    [10, 1],
  ])
})

test('series order of an empty episode list is empty', () => {
  expect(getSeriesOrder([])).toEqual([])
})

test('an episode without a number from Sonarr gets the absolute number of the previous episode plus 1', () => {
  const episodes = createLongSeries().map((episode) =>
    episode.seasonNumber === 17 ? { ...episode, absoluteEpisodeNumber: null } : episode,
  )

  const absoluteNumbers = getAbsoluteNumbers(episodes)

  expect(absoluteNumbers.get(find(episodes, 16, 24).id)).toBe(366)
  expect(absoluteNumbers.get(find(episodes, 17, 1).id)).toBe(367)
  expect(absoluteNumbers.get(find(episodes, 17, 13).id)).toBe(379)
})

test('without any number from Sonarr the first episode gets 1, and a special gets none', () => {
  const episodes = [...createUnnumberedSeries(), createEpisode(0, 1)]

  const absoluteNumbers = getAbsoluteNumbers(episodes)

  expect(absoluteNumbers.get(find(episodes, 1, 1).id)).toBe(1)
  expect(absoluteNumbers.get(find(episodes, 2, 1).id)).toBe(14)
  expect(absoluteNumbers.get(find(episodes, 4, 12).id)).toBe(62)
  expect(absoluteNumbers.has(find(episodes, 0, 1).id)).toBe(false)
})

test('an omitted key of the absolute number counts like null', () => {
  const withOmittedKey = [createEpisode(1, 1, { absoluteEpisodeNumber: 5 }), createEpisode(1, 2)]
  const withNull = [createEpisode(1, 1, { absoluteEpisodeNumber: 5 }), createEpisode(1, 2, { absoluteEpisodeNumber: null })]

  expect('absoluteEpisodeNumber' in withOmittedKey[1]!).toBe(false)
  expect(getAbsoluteNumbers(withOmittedKey).get(1002)).toBe(6)
  expect(getAbsoluteNumbers(withNull).get(1002)).toBe(6)
})

test('a number from Sonarr wins, also when two episodes carry the same number', () => {
  const episodes = createUnevenlyNumberedSeason()
  const absoluteNumbers = getAbsoluteNumbers(episodes)

  expect(episodes.map((episode) => absoluteNumbers.get(episode.id))).toEqual([1, 2, 3, 3, 4, 6, 7, 8])
})

test('one episode prints with at least two digits for each number', () => {
  const episodes = createLongSeries()

  expect(formatEpisodeCode([find(episodes, 2, 3)], episodes)).toBe('S02E03')
  expect(formatEpisodeCode([createEpisode(14, 100)], [createEpisode(14, 100)])).toBe('S14E100')
  expect(formatEpisodeCode([find(episodes, 0, 2)], episodes)).toBe('S00E02')
})

test('several episodes of one season print as the first code and the number of the last episode', () => {
  const episodes = createLongSeries()

  expect(formatEpisodeCode([find(episodes, 2, 4), find(episodes, 2, 3)], episodes)).toBe('S02E03-E04')
  expect(formatEpisodeCode([find(episodes, 2, 11), find(episodes, 2, 9), find(episodes, 2, 10)], episodes)).toBe(
    'S02E09-E11',
  )
  expect(formatEpisodeCode([find(episodes, 0, 2), find(episodes, 0, 1)], episodes)).toBe('S00E01-E02')
})

test('an episode that is given two times counts one time', () => {
  const episodes = createLongSeries()

  expect(formatEpisodeCode([find(episodes, 2, 3), find(episodes, 2, 3)], episodes)).toBe('S02E03')
})

test('an empty list prints as an empty text', () => {
  expect(formatEpisodeCode([], createLongSeries())).toBe('')
})

test('episodes that cross a season end print with both seasons', () => {
  const episodes = createLongSeries()

  expect(formatEpisodeCode([find(episodes, 2, 1), find(episodes, 1, 20)], episodes)).toBe('S01E20-S02E01')
  expect(
    formatEpisodeCode(
      [find(episodes, 1, 19), find(episodes, 1, 20), find(episodes, 2, 1), find(episodes, 2, 2)],
      episodes,
    ),
  ).toBe('S01E19-S02E02')
})

test('episodes with a gap are refused and never printed as a range', () => {
  const episodes = createLongSeries()

  expect(() => formatEpisodeCode([find(episodes, 1, 3), find(episodes, 1, 5)], episodes)).toThrow(
    'The episodes S01E03 and S01E05 do not follow each other, so they have no code.',
  )
  expect(() => formatEpisodeCode([find(episodes, 1, 19), find(episodes, 2, 1)], episodes)).toThrow(
    'The episodes S01E19 and S02E01 do not follow each other, so they have no code.',
  )
})

test('a special together with an episode of another season is refused', () => {
  const episodes = createLongSeries()

  expect(() => formatEpisodeCode([find(episodes, 0, 2), find(episodes, 1, 1)], episodes)).toThrow(
    'The episodes S00E02 and S01E01 do not follow each other, so they have no code.',
  )
})

test('an episode that the series does not have is refused', () => {
  expect(() => formatEpisodeCode([createEpisode(5, 5)], createTwoSeasons())).toThrow(
    'The episode S05E05 is not in the episode list of the series, so it has no code.',
  )
})

test('every printed code of the long series resolves to exactly the same episodes', () => {
  const episodes = createLongSeries()
  const order = getSeriesOrder(episodes)
  const runs = [
    ...order.map((episode) => [episode]),
    // Every pair of neighbors, inside a season and across each season end.
    ...order.slice(1).map((episode, index) => [order[index]!, episode]),
    [find(episodes, 0, 1)],
    [find(episodes, 0, 1), find(episodes, 0, 2)],
  ]

  for (const run of runs) {
    const code = formatEpisodeCode(run, episodes)
    expect([code, resolveToIds(code, episodes)]).toEqual([code, run.map((episode) => episode.id)])
  }
  expect(runs).toHaveLength(379 + 378 + 2)
})

test('a printed code resolves to the same episodes when the series lacks a number inside a season', () => {
  const episodes = [createEpisode(1, 1), createEpisode(1, 2), createEpisode(1, 4), createEpisode(2, 2)]

  expect(formatEpisodeCode([episodes[1]!, episodes[2]!], episodes)).toBe('S01E02-E04')
  expect(resolveToIds('S01E02-E04', episodes)).toEqual([1002, 1004])
  expect(formatEpisodeCode([episodes[2]!, episodes[3]!], episodes)).toBe('S01E04-S02E02')
  expect(resolveToIds('S01E04-S02E02', episodes)).toEqual([1004, 2002])
  expect(resolveToIds('S01E02-E03', episodes)).toBe('noSuchEpisode')
})

test('a typed code ignores the letter case and the outer spaces', () => {
  const episodes = createTwoSeasons()

  expect(resolveToIds('s2e3-e4', episodes)).toEqual([2003, 2004])
  expect(resolveToIds(' S02E12 ', episodes)).toEqual([2012])
})

test('the short spellings of a code resolve', () => {
  const episodes = createTwoSeasons()

  expect(resolveToIds('S2E8', episodes)).toEqual([2008])
  expect(resolveToIds('s02e08-9', episodes)).toEqual([2008, 2009])
})

test('codes of specials resolve', () => {
  const episodes = createLongSeries()

  expect(resolveToIds('s00e02', episodes)).toEqual([2])
  expect(resolveToIds('S00E01-E02', episodes)).toEqual([1, 2])
})

test('a code with two seasons resolves to every episode from the first to the last in series order', () => {
  const episodes = createLongSeries()

  expect(resolveToIds('S01E20-S02E01', episodes)).toEqual([1020, 2001])
  expect(resolveToIds('S01E19-S02E02', episodes)).toEqual([1019, 1020, 2001, 2002])
  expect(resolveToIds('s1e20-s3e1', episodes)).toHaveLength(23)
})

test.each(['episode 3', 'abc', 'S02 E08', '2x08', '', '   ', 'S02E08 extra', 'S02E', 'S02E08-'])(
  'the text "%s" is no code',
  (text) => {
    expect(resolveToIds(text, createLongSeries())).toBe('notACode')
  },
)

test.each(['S02E09-E08', 'S02E09-E09', 'S02E09-8', 'S02E01-S01E20', 'S02E05-S02E05', 'S00E02-S01E01'])(
  'the last episode of the code %s does not come after the first',
  (text) => {
    expect(resolveToIds(text, createLongSeries())).toBe('lastNotAfterFirst')
  },
)

test.each(['S02E13', 'S03E01', 'S02E12-E14', 'S02E12-S03E01', 'S00E01', 'S01E12-S02E13', 'S01E13-S02E01'])(
  'the series with two seasons of 12 episodes has no episode of the code %s',
  (text) => {
    expect(resolveToIds(text, createTwoSeasons())).toBe('noSuchEpisode')
  },
)

test('codes sort by season and episode as numbers, and a text without a code sorts first', () => {
  const codes = ['S10E01', 'S14E100', 'S02E10', 'S14E99', 'S02E09', 'S100E01', 'not a code', 'S02E09-E10', 'S00E02']

  expect(codes.toSorted(compareEpisodeCodes)).toEqual([
    'not a code',
    'S00E02',
    'S02E09',
    'S02E09-E10',
    'S02E10',
    'S10E01',
    'S14E99',
    'S14E100',
    'S100E01',
  ])
})

test('the seasons of a code keep season 0 and hold both seasons of a code with two seasons', () => {
  expect(getCodeSeasons('S02E03')).toEqual([2])
  expect(getCodeSeasons('S02E03-E04')).toEqual([2])
  expect(getCodeSeasons('S00E01')).toEqual([0])
  expect(getCodeSeasons('S01E20-S02E01')).toEqual([1, 2])
  expect(getCodeSeasons('not a code')).toEqual([])
  expect(getCodeSeasons('')).toEqual([])
})

test('a list of up to six episode codes is printed in full, and a longer list in the short form', () => {
  const sevenCodes = ['S01E01', 'S01E02', 'S01E03', 'S01E04', 'S01E05', 'S01E06', 'S01E07']

  expect(formatCodeList(sevenCodes.slice(0, 6))).toBe('S01E01, S01E02, S01E03, S01E04, S01E05, S01E06')
  expect(formatCodeList(sevenCodes)).toBe('7 episodes, S01E01 to S01E07')
  expect(formatCodeList(['S02E03'])).toBe('S02E03')
})

test('the short form counts every episode of a code for several episodes and ends with its last episode', () => {
  const codes = ['S01E01', 'S01E02', 'S01E03', 'S01E04', 'S01E05', 'S01E06', 'S01E07-E08']

  expect(formatCodeList(codes)).toBe('8 episodes, S01E01 to S01E08')
  expect(formatCodeList(['S01E09-E10', 'S01E11', 'S01E12', 'S01E13', 'S01E14', 'S01E15', 'S01E16-E18'])).toBe(
    '10 episodes, S01E09 to S01E18',
  )
})

test('the short form prints no number for a list with a code across a season end', () => {
  // The text of the code S01E20-S02E01 does not say how many episodes season 1 has after episode 20.
  const codes = ['S01E15', 'S01E16', 'S01E17', 'S01E18', 'S01E19', 'S01E20-S02E01', 'S02E02']

  expect(formatCodeList(codes)).toBe('S01E15 to S02E02')
  // A code with two full parts in one season says it.
  expect(formatCodeList([...codes.slice(0, 5), 'S01E20', 'S02E01-S02E02'])).toBe('8 episodes, S01E15 to S02E02')
})

test('a stored code gives its episodes, the reading of a link made by hand and no reason', () => {
  const episodes = createTwoSeasons()

  expect(mapStoredCode('S01E02-E03', episodes)).toEqual({
    episodes: [find(episodes, 1, 2), find(episodes, 1, 3)],
    reading: { way: 'linkMadeByHand' },
    reason: null,
  })
})

test('an empty stored code is a link that the owner removed, with no episode and no reason', () => {
  expect(mapStoredCode('', createTwoSeasons())).toEqual({
    episodes: [],
    reading: { way: 'linkRemovedByHand' },
    reason: null,
  })
})

test('a stored code with an episode that the series lost stays a link made by hand with a reason', () => {
  expect(mapStoredCode('S02E01-S03E01', createTwoSeasons())).toEqual({
    episodes: [],
    reading: { way: 'linkMadeByHand' },
    reason: { kind: 'noSuchEpisode', seasonNumber: 3, episodeNumber: 1, seasonOrigin: 'code' },
  })
})

test.each(['abc', 'S02E05-E03'])('the stored code %s that names no episodes stays a link made by hand', (code) => {
  expect(mapStoredCode(code, createTwoSeasons())).toEqual({
    episodes: [],
    reading: { way: 'linkMadeByHand' },
    reason: { kind: 'noNumber' },
  })
})
