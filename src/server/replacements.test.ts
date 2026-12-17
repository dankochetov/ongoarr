import { expect, test } from 'bun:test'
import type { SubtitleLevel } from '../shared/release-facts'
import { canReplaceOnItsOwn } from './replacements'
import type { ReplaceableFile, ReplacementFacts } from './replacements'

const ENGLISH_FILE: ReplaceableFile = { subtitleLanguages: ['English'], sceneName: 'Quiet.Orbit.2026.2160p.WEB-DL-HarborSubs' }
const FOLLOWED = { isFollowed: true, isMonitored: true }

function createFacts(subtitleLevel: SubtitleLevel, resolution: number | null = 1080, editionWords: string[] = []): ReplacementFacts {
  return {
    subtitleLevel: { value: subtitleLevel, state: 'assumed', origin: 'kinozal tag СТ' },
    resolution: { value: resolution, state: 'assumed', origin: 'kinozal title' },
    editionWords,
  }
}

const RUSSIAN = createFacts('knownRussian')

test('a file with English and no Russian is replaced by a release with assumed known Russian subtitles', () => {
  expect(canReplaceOnItsOwn(ENGLISH_FILE, RUSSIAN, FOLLOWED)).toBe(true)
})

test.each([
  ['an empty list', []],
  ['a list with Russian', ['English', 'Russian']],
  ['a list with only another language', ['Japanese']],
])('a file with %s is not replaced', (_, subtitleLanguages) => {
  expect(canReplaceOnItsOwn({ ...ENGLISH_FILE, subtitleLanguages }, RUSSIAN, FOLLOWED)).toBe(false)
})

test('a release without known Russian subtitles does not replace a file', () => {
  expect(canReplaceOnItsOwn(ENGLISH_FILE, createFacts('unseen'), FOLLOWED)).toBe(false)
})

test('a file of an unmonitored season is not replaced', () => {
  expect(canReplaceOnItsOwn(ENGLISH_FILE, RUSSIAN, { isFollowed: true, isMonitored: false })).toBe(false)
})

test('a file of an item that is not followed is not replaced', () => {
  expect(canReplaceOnItsOwn(ENGLISH_FILE, RUSSIAN, { isFollowed: false, isMonitored: true })).toBe(false)
})

test('an Extended release does not replace a plain file', () => {
  expect(canReplaceOnItsOwn(ENGLISH_FILE, createFacts('knownRussian', 1080, ['Extended Edition']), FOLLOWED)).toBe(false)
})

test('an Extended release replaces a file whose Radarr edition is Extended', () => {
  const extendedFile = { ...ENGLISH_FILE, sceneName: null, edition: 'Extended' }

  expect(canReplaceOnItsOwn(extendedFile, createFacts('knownRussian', 1080, ['Extended Edition']), FOLLOWED)).toBe(true)
})

test('a 1080p release replaces a 2160p file', () => {
  expect(canReplaceOnItsOwn(ENGLISH_FILE, createFacts('knownRussian', 1080), FOLLOWED)).toBe(true)
})

test.each([720, null])('a release with the resolution %p does not replace a file', (resolution) => {
  expect(canReplaceOnItsOwn(ENGLISH_FILE, createFacts('knownRussian', resolution), FOLLOWED)).toBe(false)
})
