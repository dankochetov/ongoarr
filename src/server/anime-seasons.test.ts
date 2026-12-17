import { expect, test } from 'bun:test'
import { FIXTURE_LISTS, TVDB_IDS } from './anime-lists.fixture'
import type { AnimeLists } from './anime-lists'
import { findAnimeSeason, findReleaseAnimeSeason, getAnimeSeasons, getProposedNumbering } from './anime-seasons'
import { parseTitle } from './title-parser'

const danDaDanSeasons = getAnimeSeasons(FIXTURE_LISTS, TVDB_IDS.danDaDan)
const bleachSeasons = getAnimeSeasons(FIXTURE_LISTS, TVDB_IDS.bleach)

function findAnidbId(title: string, seasons = danDaDanSeasons): number | null {
  return findAnimeSeason(parseTitle(title, 'rutracker'), seasons)?.anidbId ?? null
}

test('the anime seasons of a series come in the order of their TVDB seasons and offsets', () => {
  expect(bleachSeasons.filter((season) => season.tvdbSeason !== 0).map((season) => season.anidbId)).toEqual([
    990211, 990212, 990213, 990214, 990215,
  ])
  expect(danDaDanSeasons.map((season) => [season.romajiName, season.tvdbSeason])).toEqual([
    ['Dan Da Dan', 1],
    ['Dan Da Dan (2025)', 2],
  ])
})

test('the title of DAN DA DAN season 2 from the test set matches the anime season of 2025', () => {
  const title = 'Dan Da Dan Season 2 / Dandadan 2 / Dan Dadan 2 / S2E1-12 of 12 [RUS(int), ENG, JAP+Sub] [2025, BDRip] [1080p]'

  expect(findAnidbId(title)).toBe(990312)
})

test('a title of DAN DA DAN from the first year matches the first anime season', () => {
  expect(findAnidbId('Дандадан / Dandadan [TV] [12 из 12] [JAP+Sub] [2024, WEB-DL] [1080p]')).toBe(990311)
})

test('the titles of Bleach "Kashin-tan" from the test set match the fourth part of TVDB season 17', () => {
  const feedTitle =
    '[Обновлено] Блич: Тысячелетняя кровавая война — Бедствие (ТВ-2, часть 4) / Bleach: Sennen Kessen-hen - Kashin-tan / Bleach: Thousand-Year Blood War - The Calamity / Bleach 2nd Season Part 4 [TV] [1-9 из 10] [RUS(int), JAP] & [1-6 из 10] [Sub] [2026, приключения, фэнтези, сёнэн, WEB-DL] [1080p] [13.29 GB]'
  const searchTitle =
    'Bleach: Sennen Kessen-hen - Kashin-tan / Bleach: Thousand-Year Blood War - The Calamity / Bleach 2nd Season Part 4 / S2E1-9 of 10 [RUS(int), JAP] & [Sub] [2026, WEB-DL] [1080p]'

  expect(findAnidbId(feedTitle, bleachSeasons)).toBe(990215)
  expect(findAnidbId(searchTitle, bleachSeasons)).toBe(990215)
})

test('a title with a romaji name of another series matches no anime season', () => {
  expect(findAnidbId('Sousou no Frieren / Frieren: Beyond Journey\'s End [TV] [28 из 28] [JAP+Sub] [2023, BDRip] [1080p]')).toBeNull()
})

test('the mark ТВ-N rejects a romaji match with other tracker numbers', () => {
  const title = 'Дандадан (ТВ-3) / Dan Da Dan Season 3 / Dandadan 3 [TV] [1-2 из 12] [RUS(int), JAP+Sub] [2026, WEB-DL] [1080p]'

  expect(findAnidbId(title)).toBeNull()
  expect(findAnidbId(title.replace('ТВ-3', 'ТВ-2').replace('2026', '2025'))).toBe(990312)
})

test('without the mark ТВ-N, the season mark of the title cross-checks the match', () => {
  // Jackett removes the Cyrillic part with the mark ТВ-N and adds the season code S3E1-2.
  const jackettTitle = 'Dan Da Dan Season 3 / Dandadan 3 / S3E1-2 of 12 [RUS(int), JAP+Sub] [2026, WEB-DL] [1080p]'

  expect(findAnidbId(jackettTitle)).toBeNull()
  expect(findAnidbId(jackettTitle.replaceAll('3', '2').replace('2026', '2025'))).toBe(990312)
})

const SONARR_SEASONS_TO_3 = [0, 1, 2, 3]

test('a title with ТВ-3 gets season 3 with offset 0 as the proposed numbering, when Sonarr has season 3', () => {
  const title = parseTitle(
    'Дандадан (ТВ-3) / Dan Da Dan Season 3 / Dandadan 3 [TV] [1-2 из 12] [RUS(int), JAP+Sub] [2026, WEB-DL] [1080p]',
    'rutracker',
  )

  expect(getProposedNumbering(title, danDaDanSeasons, SONARR_SEASONS_TO_3)).toEqual({ seasonNumber: 3, episodeOffset: 0 })
})

test('a title without ТВ-N gets no proposed numbering', () => {
  const title = parseTitle('Dan Da Dan Season 3 / Dandadan 3 [TV] [1-2 из 12] [RUS(int), JAP+Sub] [2026, WEB-DL] [1080p]', 'rutracker')

  expect(getProposedNumbering(title, danDaDanSeasons, SONARR_SEASONS_TO_3)).toBeNull()
})

test('a title with ТВ-3 gets no proposed numbering when Sonarr has no season 3', () => {
  const title = parseTitle('Дандадан (ТВ-3) / Dan Da Dan Season 3 [TV] [1-2 из 12] [JAP+Sub] [2026, WEB-DL] [1080p]', 'rutracker')

  expect(getProposedNumbering(title, danDaDanSeasons, [0, 1, 2])).toBeNull()
})

test('a title that matches a known anime season gets no proposed numbering', () => {
  const title = parseTitle('Дандадан (ТВ-2) / Dan Da Dan Season 2 [TV] [12 из 12] [JAP+Sub] [2025, WEB-DL] [1080p]', 'rutracker')

  expect(getProposedNumbering(title, danDaDanSeasons, SONARR_SEASONS_TO_3)).toBeNull()
})

test('a title with the ТВ-N of a known anime season gets no proposed numbering, also when its romaji name matches nothing', () => {
  const sonarrSeasons = [0, 1, 2, 3, 4, 5]
  const titles = [
    'Дандадан (ТВ-2) / Dandadan: Evil Eye [TV] [1 из 12] [JAP+Sub] [2025, WEB-DL] [1080p]',
    'Дандадан (ТВ-2) / Dan Da Dan [TV] [12 из 12] [JAP+Sub] [2024, WEB-DL] [1080p]',
  ]

  for (const title of titles) {
    expect(getProposedNumbering(parseTitle(title, 'rutracker'), danDaDanSeasons, sonarrSeasons)).toBeNull()
  }
  const bleachTitle = parseTitle(
    'Блич: Тысячелетняя кровавая война (ТВ-2) / Bleach: Thousand-Year Blood War [TV] [13 из 13] [JAP+Sub] [2022, WEB-DL] [1080p]',
    'rutracker',
  )
  expect(getProposedNumbering(bleachTitle, bleachSeasons, Array.from({ length: 19 }, (_, index) => index))).toBeNull()
})

test('a title with a ТВ-N that skips a season gets no proposed numbering', () => {
  const title = parseTitle('Дандадан (ТВ-5) / Dan Da Dan Season 5 [TV] [1 из 12] [JAP+Sub] [2028, WEB-DL] [1080p]', 'rutracker')

  expect(getProposedNumbering(title, danDaDanSeasons, [0, 1, 2, 3, 4, 5])).toBeNull()
})

test('the proposed season follows the last season that the mapping list of the series maps', () => {
  const title = parseTitle('Блич (ТВ-3) / Bleach: New Arc [TV] [1 из 12] [JAP+Sub] [2027, WEB-DL] [1080p]', 'rutracker')

  expect(getProposedNumbering(title, bleachSeasons, [0, ...Array.from({ length: 18 }, (_, index) => index + 1)])).toEqual({
    seasonNumber: 18,
    episodeOffset: 0,
  })
})

test('a series that the Fribb list does not know gets no proposed numbering', () => {
  const title = parseTitle('Новое аниме (ТВ-2) / Shin Anime [TV] [1 из 12] [JAP+Sub] [2026, WEB-DL] [1080p]', 'rutracker')

  expect(getProposedNumbering(title, [], SONARR_SEASONS_TO_3)).toBeNull()
})

function findReleaseAnidbId(torrentName: string, anidbId?: number): number | null {
  const release = { torrentName, topicTitle: parseTitle(torrentName, 'nyaa'), anidbId }
  return findReleaseAnimeSeason(FIXTURE_LISTS, TVDB_IDS.danDaDan, release)?.anidbId ?? null
}

test('the AniDB id of a release chooses its anime season over a title that names another anime season', () => {
  const torrentName = '[Judas] Dan Da Dan - S01E03 [1080p][HEVC x265 10bit][Multi-Subs]'

  expect(findReleaseAnidbId(torrentName)).toBe(990311)
  expect(findReleaseAnidbId(torrentName, 990312)).toBe(990312)
})

test('an AniDB id of another series does not choose the anime season, so the title does', () => {
  expect(findReleaseAnidbId('[Judas] Dan Da Dan - S02E03 [1080p][HEVC x265 10bit][Multi-Subs]', 990211)).toBe(990312)
})

const QUARTET_LISTS: AnimeLists = {
  ...FIXTURE_LISTS,
  fribbByTvdbId: new Map([
    [
      990701,
      [1, 2, 3].map((number) => ({ anidbId: 990710 + number, malId: null, tvdbId: 990701, tvdbSeason: number, episodeOffset: 0, tmdbMovieIds: [], imdbIds: [] })),
    ],
  ]),
  scudLeeByAnidbId: new Map(
    [1, 2, 3].map((number) => [
      990710 + number,
      { anidbId: 990710 + number, tvdbId: 990701, name: number === 1 ? 'Paper Quartet' : `Paper Quartet ${number}`, defaultTvdbSeason: number, episodeOffset: 0, mappings: [] },
    ]),
  ),
}

test.each([
  ['[Group] Paper Quartet [BDRip 1080p x264 FLAC]', 990711],
  ['[Group] Paper Quartet (S01) (2019) [BDRip 1080p x264 FLAC]', 990711],
  ['[Group] Paper Quartet 2 [BDRip 1080p x264 FLAC]', 990712],
  ['[Group] Paper Quartet (S02) (2020) [BDRip 1080p x264 FLAC]', null],
  ['[Group] Paper Quartet S03 [WEBRip 1080p]', null],
])('the torrent name "%s" matches no anime season that its own season contradicts', (torrentName, anidbId) => {
  const release = { torrentName, topicTitle: null }
  expect(findReleaseAnimeSeason(QUARTET_LISTS, 990701, release)?.anidbId ?? null).toBe(anidbId)
})

test('the mark of the season in a topic title contradicts a torrent name without a season', () => {
  const topicTitle = parseTitle('Бумажный квартет (ТВ-2) / Paper Quartet Second [TV] [12 из 12] [2020, BDRip] [1080p]', 'rutracker')
  const release = { torrentName: 'Paper Quartet [BDRip 1080p]', topicTitle }
  expect(findReleaseAnimeSeason(QUARTET_LISTS, 990701, release)).toBeNull()
})
