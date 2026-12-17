import { expect, test } from 'bun:test'
import { TRACK_LIST_TEXTS } from './providers/nyaa.fixture'
import { parseTrackList } from './providers/nyaa'
import { getSubtitleLevel } from './track-lists'

function getLevel(text: string) {
  return getSubtitleLevel(parseTrackList(text))
}

test('a Russian track that is not forced gives known Russian', () => {
  expect(getLevel(TRACK_LIST_TEXTS.fullRussian)).toBe('knownRussian')
})

test('a forced Russian track does not count, so an English track gives English only', () => {
  expect(getLevel(TRACK_LIST_TEXTS.forcedRussian)).toBe('englishOnly')
})

test('a Russian track with signs or the Cyrillic word for forced in its name does not count', () => {
  expect(getLevel(TRACK_LIST_TEXTS.signsRussian)).toBe('englishOnly')
  expect(getLevel(TRACK_LIST_TEXTS.cyrillicForcedRussian)).toBe('englishOnly')
})

test('a track list with English and no Russian track gives English only', () => {
  expect(getLevel(TRACK_LIST_TEXTS.englishOnly)).toBe('englishOnly')
})

test('a track list without a subtitle track gives none', () => {
  expect(getLevel(TRACK_LIST_TEXTS.noSubtitles)).toBe('none')
})

test('a release whose files the index has not read has no track list and is unseen', () => {
  expect(parseTrackList(TRACK_LIST_TEXTS.notRead)).toBeNull()
  expect(getLevel(TRACK_LIST_TEXTS.notRead)).toBe('unseen')
})

test('a batch gives its level from the text tracks in the MediaInfo text of its files', () => {
  expect(getLevel(TRACK_LIST_TEXTS.batchWithRussian)).toBe('knownRussian')
  expect(getLevel(TRACK_LIST_TEXTS.batchEnglishOnly)).toBe('englishOnly')
})
