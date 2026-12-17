import { expect, test } from 'bun:test'
import { createTwoSeasons } from '../shared/episodes.fixture'
import { passesGate } from './gate'
import type { GateMapping } from './gate'
import { mapFiles } from './mapping'
import type { ProviderName } from './providers/provider'
import { getReleaseFacts } from './release-rules'
import { parseTitle } from './title-parser'

function mappingOf(names: string[]): GateMapping {
  const numbering = { kind: 'automatic' } as const
  const result = mapFiles({
    files: names.map((name) => ({ name, size: 1000 })),
    sonarrReadings: {},
    releaseSeason: null,
    torrentName: null,
    animeSeason: null,
    episodes: createTwoSeasons(),
    seriesTitles: ['Moonlit Harbor'],
    numbering,
    sourceSeason: null,
    linksMadeByHand: [],
  })
  return { result, numbering, isNumberingUsed: false }
}

const CODED_FILES = mappingOf(['Moonlit Harbor S01/Moonlit.Harbor.S01E01.1080p.mkv'])

function gateOf(title: string, provider: ProviderName, mapping = CODED_FILES) {
  const facts = getReleaseFacts(parseTitle(title, provider), provider, { isMovie: false, isAnime: false })
  return passesGate({ provider, facts, isMovie: false, isForItem: true }, mapping)
}

test('a release with known Russian subtitles, a coded file and 1080p passes the gate', () => {
  expect(gateOf('Moonlit Harbor / S1E1 of 8 [2026, WEB-DL 1080p] Original + Sub (Rus)', 'rutracker')).toEqual({
    isPassed: true,
  })
})

test('a release that breaks a release rule fails the gate with the reason of the rule', () => {
  expect(gateOf('Moonlit Harbor / S1E1 of 8 [2026, WEB-DL 1080p] MVO', 'rutracker')).toEqual({
    isPassed: false,
    reason: 'The release has no subtitles.',
  })
})

test('a tracker release at the level unseen fails the gate', () => {
  expect(gateOf('Moonlit Harbor / S1E1 of 8 [2026, WEB-DL 1080p]', 'rutracker')).toEqual({
    isPassed: false,
    reason: 'The subtitles of the release are not known.',
  })
})

test('a nyaa release at the level unseen passes the gate', () => {
  expect(gateOf('[Group] Moonlit Harbor - 01 (1080p) [ABCD1234].mkv', 'nyaa')).toEqual({ isPassed: true })
})

test('a release with English subtitles only passes the gate', () => {
  expect(gateOf('Moonlit Harbor / S1E1 of 8 [2026, WEB-DL 1080p] Original + Sub (Eng)', 'rutracker')).toEqual({
    isPassed: true,
  })
})

test('a release with a file that has no known path to an episode fails the gate', () => {
  const bareNumber = mappingOf(['Moonlit Harbor/Moonlit Harbor - 01.mkv'])
  expect(gateOf('Moonlit Harbor / S1E1 of 8 [2026, WEB-DL 1080p] Original + Sub (Rus)', 'rutracker', bareNumber)).toEqual({
    isPassed: false,
    reason: 'The file Moonlit Harbor/Moonlit Harbor - 01.mkv has no known path to an episode.',
  })
})

test.each([
  'MVO + Sub (Rus)',
  '2x MVO + Sub (Rus)',
  '2xMVO + Sub (Rus, Eng)',
  '2 x MVO (TVShows) + Sub (Rus)',
  'Dub + 2x MVO + AVO + Sub (Rus, Eng)',
])('a release with the tags %p names no original track and fails the gate', (tags) => {
  expect(gateOf(`Moonlit Harbor / S1E1 of 8 [2026, WEB-DL 1080p] ${tags}`, 'rutracker')).toEqual({
    isPassed: false,
    reason: 'The release lists audio tracks and names no original track.',
  })
})

test.each([
  ['Moonlit Harbor / S1E1 of 8 [2026, WEB-DL 720p] Original + Sub (Rus)', 'The resolution 720p is below 1080p.'],
  ['Moonlit Harbor / S1E1 of 8 [2026, WEB-DL] Original + Sub (Rus)', 'The resolution of the release is not known.'],
])('the release %p is below the floor and fails the gate', (title, reason) => {
  expect(gateOf(title, 'rutracker')).toEqual({ isPassed: false, reason })
})
