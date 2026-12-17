import { expect, test } from 'bun:test'
import { formatSingleCode } from '../shared/episodes'
import type { Episode } from '../shared/episodes'
import { createEpisode, createLongSeries, createTwoSeasons } from '../shared/episodes.fixture'
import { FIXTURE_LISTS, TVDB_IDS } from './anime-lists.fixture'
import { getAnimeSeasons } from './anime-seasons'
import type { AnimeSeason } from './anime-seasons'
import { detectFromFileList } from './detection'

const EPISODES = createTwoSeasons()
const TITLES = ['Moonlit Harbor']

function detect(names: readonly string[], animeSeason: AnimeSeason | null = null, episodes: readonly Episode[] = EPISODES) {
  const files = names.map((name) => ({ name, size: name.endsWith('.mkv') ? 1_000_000_000 : 50_000 }))
  return detectFromFileList(files, episodes, animeSeason, TITLES)
}

function getCodes(names: readonly string[], animeSeason: AnimeSeason | null = null, episodes: readonly Episode[] = EPISODES) {
  return detect(names, animeSeason, episodes).coveredEpisodes?.map(formatSingleCode) ?? null
}

function getBleachSeason(romajiName: string): AnimeSeason {
  const season = getAnimeSeasons(FIXTURE_LISTS, TVDB_IDS.bleach).find((item) => item.romajiName === romajiName)
  if (season === undefined) throw new Error(`The fixture lists have no anime season ${romajiName}.`)
  return season
}

test('a subtitle file with the word rus or ru gives known Russian', () => {
  expect(detect(['Show.S01E01.mkv', 'Show.S01E01.rus.srt']).hasRussianSubtitleFile).toBe(true)
  expect(detect(['Show/Show.S01E01.mkv', 'Show/Subs/ru/01.ass']).hasRussianSubtitleFile).toBe(true)
})

test('the letters ru inside another word do not give known Russian', () => {
  expect(detect(['Show.S01E01.mkv', 'Show.S01E01.Krusty.srt']).hasRussianSubtitleFile).toBe(false)
  expect(detect(['Show/Show.S01E01.mkv', 'Show/forum.ass']).hasRussianSubtitleFile).toBe(false)
})

test('a file that is not a subtitle file does not give known Russian', () => {
  expect(detect(['Show/Show.S01E01.mkv', 'Show/Audio/ru/01.mka']).hasRussianSubtitleFile).toBe(false)
})

test('the covered episodes come from the episode codes and the season folders of the files', () => {
  const names = ['Moonlit Harbor/Moonlit.Harbor.S01E12.mkv', 'Moonlit Harbor/Season 2/Moonlit Harbor - 01.mkv']

  expect(getCodes(names)).toEqual(['S01E12', 'S02E01'])
})

test('a bare number without a season gives no covered episode when no anime season is known', () => {
  expect(getCodes(['Moonlit Harbor/Moonlit Harbor - 01.mkv'])).toBeNull()
})

test('the bare numbers of a release with an anime season are episodes of that anime season', () => {
  const [, secondSeason] = getAnimeSeasons(FIXTURE_LISTS, TVDB_IDS.danDaDan)
  const names = ['Dan Da Dan S2/[ReinForce] Dan Da Dan - 03 (BDRip 1920x1080).mkv']

  expect(getCodes(names, secondSeason)).toEqual(['S02E03'])
})

test('an episode code of another season is an episode of the anime season', () => {
  const episodes = [createEpisode(4, 1), createEpisode(17, 41)]
  const names = ['Bleach Kashin-tan/Bleach.S04E01.1080p.mkv']

  expect(getCodes(names, getBleachSeason('Bleach: Sennen Kessen Hen - Kashin Tan'), episodes)).toEqual(['S17E41'])
})

test('an episode code of the TVDB season of the anime season keeps its TVDB reading', () => {
  const episodes = [createEpisode(17, 1), createEpisode(17, 41)]
  const names = ['Bleach Kashin-tan/Bleach.S17E41.1080p.mkv']

  expect(getCodes(names, getBleachSeason('Bleach: Sennen Kessen Hen - Kashin Tan'), episodes)).toEqual(['S17E41'])
})

test('the bare numbers of an anime season follow the ranges of the ScudLee list', () => {
  expect(getCodes(['Bleach/[Group] Bleach - 045.mkv'], getBleachSeason('Bleach'), createLongSeries())).toEqual(['S03E04'])
})

test('a bare number follows a pair of the ScudLee list before the episode offset', () => {
  const episodes = [createEpisode(0, 3), createEpisode(0, 6)]
  const names = ['Memories of Nobody/Memories of Nobody - 04.mkv']

  expect(getCodes(names, getBleachSeason('Gekijouban Bleach: Memories of Nobody'), episodes)).toEqual(['S00E03'])
})

test('a release that covers two seasons lists the episodes of both seasons', () => {
  const names = ['Show/Moonlit.Harbor.S01E12.mkv', 'Show/Moonlit.Harbor.S02E01.mkv']

  expect(new Set(detect(names).coveredEpisodes?.map((episode) => episode.seasonNumber))).toEqual(new Set([1, 2]))
})

test('the group comes from the name of the first episode file', () => {
  expect(detect(['Show/Moonlit.Harbor.S01E01.1080p.WEB-DL.H264-NTb.mkv']).group).toBe('NTb')
  expect(detect(['Show/[SubsPlease] Moonlit Harbor - S01E01 (1080p).mkv']).group).toBe('SubsPlease')
  expect(detect(['Show/Moonlit Harbor - S01E01.mkv']).group).toBeNull()
})

test('a video file without a link also gives the group', () => {
  expect(detect(['[SubsPlease] Moonlit Harbor - 01 (1080p).mkv']).group).toBe('SubsPlease')
  expect(detect(['Moonlit.Harbor.2020.1080p.WEB-DL.H264-NTb.mkv'], null, []).group).toBe('NTb')
})
