import { expect, test } from 'bun:test'
import { getCandidateReason } from './candidate-reasons'
import type { FileValues, Replacement } from './candidate-reasons'
import { parseEpisodeCode } from './episodes'
import type { SeasonAndEpisodeNumber } from './episodes'

const ENGLISH_1080: FileValues = { subtitleLevel: 'englishOnly', resolution: 1080 }
const RUSSIAN_1080: FileValues = { subtitleLevel: 'knownRussian', resolution: 1080 }

function getEpisode(code: string): SeasonAndEpisodeNumber {
  return parseEpisodeCode(code)!.first
}

function replaceEnglish(code: string | null): Replacement {
  return { episode: code === null ? null : getEpisode(code), isBetter: true, from: ENGLISH_1080, to: RUSSIAN_1080 }
}

test('missing episodes that follow each other are one range', () => {
  expect(getCandidateReason({ coveredCodes: ['S03E12', 'S03E10', 'S03E11', 'S04E01'], replacements: [] })).toBe(
    'Adds S03E10 to S03E12, S04E01.',
  )
})

test('a candidate that adds and replaces episodes names both', () => {
  const replacements = [replaceEnglish('S03E08'), replaceEnglish('S03E09')]

  expect(getCandidateReason({ coveredCodes: ['S03E10', 'S03E11', 'S03E12'], replacements })).toBe(
    'Adds S03E10 to S03E12. Replaces S03E08 to S03E09: English subtitles to Russian subtitles.',
  )
})

test('after three runs the reason gives only the count of the other episodes', () => {
  const coveredCodes = ['S01E01', 'S01E03', 'S01E05', 'S01E06', 'S01E08', 'S01E10', 'S01E11']

  expect(getCandidateReason({ coveredCodes, replacements: [] })).toBe('Adds S01E01, S01E03, S01E05 to S01E06 and 3 more.')
})

test('the reason names three runs in all its sentences and gives the count of the other episodes', () => {
  const replacements: Replacement[] = [
    { episode: getEpisode('S01E02'), isBetter: true, from: { subtitleLevel: 'englishOnly', resolution: 720 }, to: RUSSIAN_1080 },
    { episode: getEpisode('S01E03'), isBetter: true, from: ENGLISH_1080, to: RUSSIAN_1080 },
    { episode: getEpisode('S01E04'), isBetter: true, from: { subtitleLevel: 'unseen', resolution: 1080 }, to: RUSSIAN_1080 },
    { episode: getEpisode('S01E05'), isBetter: true, from: { subtitleLevel: 'englishOnly', resolution: null }, to: RUSSIAN_1080 },
    { episode: getEpisode('S01E06'), isBetter: true, from: { subtitleLevel: 'englishOnly', resolution: null }, to: RUSSIAN_1080 },
  ]

  expect(getCandidateReason({ coveredCodes: ['S01E01'], replacements })).toBe(
    'Adds S01E01. Replaces S01E02: English subtitles to Russian subtitles, 720p to 1080p. ' +
      'Replaces S01E03: English subtitles to Russian subtitles. Also replaces 3 more episodes.',
  )
})

test('a covered code that does not parse stays in the reason', () => {
  expect(getCandidateReason({ coveredCodes: ['S01E01', 'Special'], replacements: [] })).toBe('Adds S01E01, Special.')
})

test('files with different values are replaced in separate sentences', () => {
  const replacements: Replacement[] = [
    replaceEnglish('S03E09'),
    { episode: getEpisode('S03E10'), isBetter: true, from: { subtitleLevel: 'knownRussian', resolution: 720 }, to: RUSSIAN_1080 },
  ]

  expect(getCandidateReason({ coveredCodes: [], replacements })).toBe(
    'Replaces S03E09: English subtitles to Russian subtitles. Replaces S03E10: 720p to 1080p.',
  )
})

test('a replacement that also changes the resolution names both values', () => {
  const replacements: Replacement[] = [
    {
      episode: getEpisode('S01E01'),
      isBetter: true,
      from: { subtitleLevel: 'unseen', resolution: null },
      to: { subtitleLevel: 'knownRussian', resolution: 720 },
    },
  ]

  expect(getCandidateReason({ coveredCodes: [], replacements })).toBe(
    'Replaces S01E01: unseen subtitles to Russian subtitles, unknown resolution to 720p.',
  )
})

test('a series file that the candidate is not better than is not named', () => {
  const sameFile: Replacement = { episode: getEpisode('S03E08'), isBetter: false, from: RUSSIAN_1080, to: RUSSIAN_1080 }

  expect(getCandidateReason({ coveredCodes: [], replacements: [sameFile, replaceEnglish('S03E09')] })).toBe(
    'Replaces S03E09: English subtitles to Russian subtitles.',
  )
})

test('a movie candidate that is better than the file replaces the file', () => {
  expect(getCandidateReason({ coveredCodes: [], replacements: [replaceEnglish(null)] })).toBe(
    'Replaces the file: English subtitles to Russian subtitles.',
  )
  const higherResolution: Replacement = {
    episode: null,
    isBetter: true,
    from: RUSSIAN_1080,
    to: { subtitleLevel: 'knownRussian', resolution: 2160 },
  }
  expect(getCandidateReason({ coveredCodes: [], replacements: [higherResolution] })).toBe('Replaces the file: 1080p to 2160p.')
})

test('a movie candidate that is not better than the file still names the values that it changes', () => {
  const lowerLevel: Replacement = { episode: null, isBetter: false, from: RUSSIAN_1080, to: { subtitleLevel: 'englishOnly', resolution: 2160 } }

  expect(getCandidateReason({ coveredCodes: [], replacements: [lowerLevel] })).toBe(
    'Replaces the file: Russian subtitles to English subtitles, 1080p to 2160p.',
  )
})

test('a candidate that adds nothing and replaces nothing has no reason', () => {
  expect(getCandidateReason({ coveredCodes: [], replacements: [] })).toBe('')
})
