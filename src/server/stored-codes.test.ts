import { expect, test } from 'bun:test'
import type { StoredCode } from './schema'
import { findStoredCode, getCodeFacts, getCoveredCodes } from './stored-codes'
import type { CodeFacts, CodeStep } from './stored-codes'

const STEP_TIME = '2026-10-13T08:00:00+00:00'
const FIRST_SEEN_TIME = '2026-09-01T10:00:00+00:00'
const KEPT_CODE: CodeFacts = { firstSeenAt: FIRST_SEEN_TIME, isSeenWhenStored: false, isFailed: true }
const NEW_CODE_WITH_FLAG: CodeFacts = { firstSeenAt: STEP_TIME, isSeenWhenStored: true, isFailed: false }

function createCodes(codes: [number, number][]): StoredCode[] {
  return codes.map(([seasonNumber, episodeNumber]) => ({
    sourceId: 1,
    seasonNumber,
    episodeNumber,
    firstSeenAt: FIRST_SEEN_TIME,
    isSeenWhenStored: false,
    isFailed: false,
  }))
}

test('a first reading gives every code the time of the check and the flag, also a code that the source had', () => {
  expect(getCodeFacts('firstReading', KEPT_CODE, STEP_TIME)).toEqual(NEW_CODE_WITH_FLAG)
  expect(getCodeFacts('firstReading', undefined, STEP_TIME)).toEqual(NEW_CODE_WITH_FLAG)
})

test('after a change a kept code keeps its time and its flag, and a new code gets the time without the flag', () => {
  expect(getCodeFacts('change', KEPT_CODE, STEP_TIME)).toEqual({ ...KEPT_CODE, isFailed: false })
  expect(getCodeFacts('change', { ...KEPT_CODE, isSeenWhenStored: true }, STEP_TIME)).toEqual({
    firstSeenAt: FIRST_SEEN_TIME,
    isSeenWhenStored: true,
    isFailed: false,
  })
  expect(getCodeFacts('change', undefined, STEP_TIME)).toEqual({ ...NEW_CODE_WITH_FLAG, isSeenWhenStored: false })
})

test.each<[CodeStep, boolean]>([
  ['confirm', true],
  ['confirmOfNewTorrent', false],
])('a %p keeps the time and the flag of a kept code, and its failed mark is %p', (step, isFailed) => {
  expect(getCodeFacts(step, KEPT_CODE, STEP_TIME)).toEqual({ ...KEPT_CODE, isFailed })
  expect(getCodeFacts(step, undefined, STEP_TIME)).toEqual(NEW_CODE_WITH_FLAG)
})

test('a stored code is found by its season and its episode, and a special is no episode of season 1', () => {
  const codes = createCodes([
    [0, 1],
    [1, 10],
  ])

  expect(findStoredCode(codes, { seasonNumber: 1, episodeNumber: 10 })).toBe(codes[1])
  expect(findStoredCode(codes, { seasonNumber: 1, episodeNumber: 1 })).toBeUndefined()
  expect(findStoredCode([], { seasonNumber: 0, episodeNumber: 1 })).toBeUndefined()
})

/** The stored codes of source 1 that the job covers, each as its season number and its episode number. */
function getCoveredPairs(storedPairs: [number, number][], jobCodes: string[]): number[][] {
  return getCoveredCodes(createCodes(storedPairs), jobCodes).map((code) => [code.seasonNumber, code.episodeNumber])
}

test('a job covers the stored codes from the first to the last episode of each code of its files', () => {
  const storedPairs: [number, number][] = [
    [2, 1],
    [2, 8],
    [2, 9],
    [2, 10],
    [2, 11],
    [2, 12],
  ]

  // A comparison of texts puts episode 10 before episode 9.
  expect(getCoveredPairs(storedPairs, ['S02E09-E10', 'S02E12'])).toEqual([
    [2, 9],
    [2, 10],
    [2, 12],
  ])
})

test('a job with a code across a season end covers the stored codes of both seasons, and no special', () => {
  const storedPairs: [number, number][] = [
    [0, 1],
    [1, 19],
    [1, 20],
    [1, 21],
    [2, 1],
    [2, 2],
  ]

  expect(getCoveredPairs(storedPairs, ['S01E20-S02E01'])).toEqual([
    [1, 20],
    [1, 21],
    [2, 1],
  ])
  expect(getCoveredPairs(storedPairs, ['S00E01'])).toEqual([[0, 1]])
})

test('a job whose files carry no code covers no stored code', () => {
  expect(getCoveredPairs([[2, 1]], [])).toEqual([])
  expect(getCoveredPairs([[2, 1]], ['', 'Episode 1'])).toEqual([])
})
