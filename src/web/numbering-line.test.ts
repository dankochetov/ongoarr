import { expect, test } from 'bun:test'
import type { PreviewAnswer } from './api'
import { getNumberingFacts, getNumberingLine } from './numbering-line'

type NumberingOfAnswer = Pick<PreviewAnswer, 'numbering' | 'automatic' | 'episodes'> &
  Partial<Pick<PreviewAnswer, 'numberingOrigin'>>

const SEASON_2 = { kind: 'season', seasonNumber: 2, isChosenByOwner: false } as const
const FROM_FIRST_EPISODE = {
  kind: 'absolute',
  startEpisode: { seasonNumber: 1, episodeNumber: 1 },
  isChosenByOwner: false,
} as const
const S09E01 = { code: 'S09E01', absoluteNumber: 168 }

function createAutomatic(automatic: NonNullable<PreviewAnswer['automatic']>): NumberingOfAnswer {
  return { numbering: { kind: 'automatic' }, automatic, episodes: [] }
}

function getLine(answer: NumberingOfAnswer): string {
  return getNumberingLine(getNumberingFacts({ numberingOrigin: null, ...answer }))
}

test('Automatic with a season from the release name names the season and the release name', () => {
  expect(getLine(createAutomatic({ origin: 'releaseName', numbering: SEASON_2 }))).toBe(
    'Bare numbers are episodes of season 2. The season comes from the release name.',
  )
})

test('Automatic with a season from a folder or from a file name names no season number', () => {
  const line = getLine(createAutomatic({ origin: 'folder', numbering: SEASON_2 }))

  expect(line).toBe("The season of a bare number comes from a 'Season N' word of a folder or of a file name.")
  expect(line).not.toMatch(/\d/)
  // The release name gave no season, and a folder still gave one to a bare number.
  expect(getLine(createAutomatic({ origin: 'folder', numbering: FROM_FIRST_EPISODE }))).toBe(line)
})

test('Automatic with the single season of the source names the season and the source', () => {
  expect(getLine(createAutomatic({ origin: 'source', numbering: SEASON_2 }))).toBe(
    'Bare numbers are episodes of season 2. The season is the single season of the source.',
  )
})

test('Automatic with an anime season names the anime id lists', () => {
  const line = getLine(createAutomatic({ origin: 'idLists', numbering: SEASON_2 }))

  expect(line).toBe(
    'Bare numbers are episodes of the anime season of the release. The anime id lists give the TVDB episode of each number.',
  )
})

test('Automatic without a season says that bare numbers count from the first episode, and names no sender', () => {
  const line = getLine(createAutomatic({ origin: 'noSeasonFound', numbering: FROM_FIRST_EPISODE }))

  expect(line).toBe(
    'Bare numbers are absolute numbers that count from the first episode of the series. No season was found.',
  )
  expect(line).not.toContain('Sonarr')
})

test('a Season N that the owner chose is named as the choice of the owner', () => {
  const numbering = { kind: 'season', seasonNumber: 3, isChosenByOwner: true } as const

  expect(getLine({ numbering, automatic: null, episodes: [] })).toBe(
    'Bare numbers are episodes of season 3. This numbering is your choice.',
  )
})

test('a Season N that the owner did not choose is the default of a release search', () => {
  expect(getLine({ numbering: SEASON_2, automatic: null, episodes: [] })).toBe(
    'Bare numbers are episodes of season 2. This numbering comes from the release search.',
  )
})

test('Absolute numbers names the start episode with its absolute number from the episode list', () => {
  const numbering = {
    kind: 'absolute',
    startEpisode: { seasonNumber: 9, episodeNumber: 1 },
    isChosenByOwner: true,
  } as const
  const episodes: PreviewAnswer['episodes'] = [
    { seasonNumber: 9, episodeNumber: 1, code: 'S09E01', status: 'have', absoluteNumber: 168 },
  ]

  expect(getLine({ numbering, automatic: null, episodes })).toBe(
    'Bare numbers are absolute numbers that count from the start episode S09E01 #168. This numbering is your choice.',
  )
})

test('Absolute numbers that the owner did not choose come from the source', () => {
  const numbering = {
    kind: 'absolute',
    startEpisode: { seasonNumber: 9, episodeNumber: 1 },
    isChosenByOwner: false,
  } as const

  expect(getLine({ numbering, automatic: null, episodes: [] })).toBe(
    'Bare numbers are absolute numbers that count from the start episode S09E01. This numbering comes from the source.',
  )
})

test('a start episode that Sonarr does not have is named by its code alone', () => {
  const numbering = {
    kind: 'absolute',
    startEpisode: { seasonNumber: 9, episodeNumber: 1 },
    isChosenByOwner: true,
  } as const

  expect(getLine({ numbering, automatic: null, episodes: [] })).toBe(
    'Bare numbers are absolute numbers that count from the start episode S09E01. This numbering is your choice.',
  )
})

test('the stored numbering of a source has the origin source, also when the owner chose it earlier', () => {
  const season = { kind: 'season', seasonNumber: 2, isChosenByOwner: true } as const
  const absolute = {
    kind: 'absolute',
    startEpisode: { seasonNumber: 9, episodeNumber: 1 },
    isChosenByOwner: true,
  } as const
  const numberingOrigin = 'source'

  expect(getLine({ numbering: season, numberingOrigin, automatic: null, episodes: [] })).toBe(
    'Bare numbers are episodes of season 2. This numbering comes from the source.',
  )
  expect(getLine({ numbering: absolute, numberingOrigin, automatic: null, episodes: [] })).toBe(
    'Bare numbers are absolute numbers that count from the start episode S09E01. This numbering comes from the source.',
  )
})

test('a stored Season N that nobody chose is named as the source and not as the release search', () => {
  expect(getLine({ numbering: SEASON_2, numberingOrigin: 'source', automatic: null, episodes: [] })).toBe(
    'Bare numbers are episodes of season 2. This numbering comes from the source.',
  )
})

test('a stored numbering of a source is named with the origin source', () => {
  expect(getNumberingLine({ numbering: 'season', origin: 'source', season: 2 })).toBe(
    'Bare numbers are episodes of season 2. This numbering comes from the source.',
  )
  expect(getNumberingLine({ numbering: 'absolute', origin: 'source', startEpisode: S09E01 })).toBe(
    'Bare numbers are absolute numbers that count from the start episode S09E01 #168. This numbering comes from the source.',
  )
})

test('a proposed numbering of a candidate says that nothing downloads until the owner confirms it', () => {
  expect(getLine({ numbering: SEASON_2, numberingOrigin: 'proposed', automatic: null, episodes: [] })).toBe(
    'Bare numbers are episodes of season 2. The service proposes this numbering because the anime id lists do ' +
      'not know this season. Nothing downloads until you confirm it.',
  )
})
