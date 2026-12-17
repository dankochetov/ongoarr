import { describe, expect, test } from 'bun:test'
import type { SubtitleLevel } from '../shared/release-facts'
import type { ProviderName } from './providers/provider'
import {
  compareMovieReleases,
  compareSeriesReleases,
  getBrokenRule,
  getLibraryLevel,
  getReleaseFacts,
  isBetterRelease,
  isForItem,
  isSameVersion,
} from './release-rules'
import type { ItemKind, ReleaseToSort, SeriesRelease } from './release-rules'
import { parseTitle } from './title-parser'

const ANIME: ItemKind = { isMovie: false, isAnime: true }
const SERIES: ItemKind = { isMovie: false, isAnime: false }
const MOVIE: ItemKind = { isMovie: true, isAnime: false }

function factsOf(title: string, provider: ProviderName, item = SERIES) {
  return getReleaseFacts(parseTitle(title, provider), provider, item)
}

function brokenRuleOf(title: string, provider: ProviderName, item = SERIES) {
  return getBrokenRule(factsOf(title, provider, item), { isMovie: item.isMovie, isForItem: true })
}

describe('the subtitle level', () => {
  test('Sub in a rutracker anime title gives known Russian as an assumed value', () => {
    const facts = factsOf('Мао / Mao [TV] [26 из 26] [RUS(int), JAP+Sub] [2026, WEB-DL] [1080p]', 'rutracker', ANIME)
    expect(facts.subtitleLevel).toEqual({ value: 'knownRussian', state: 'assumed', origin: 'rutracker tag Sub' })
  })

  test.each<[string, ItemKind, string]>([
    ['Pluribus / S1E1-9 of 9 [2025, WEB-DL 720p] DVO + Original + Sub (Rus, Eng)', SERIES, 'Sub (Rus, Eng)'],
    ['Pluribus / S1E1-9 of 9 [2025, WEB-DL 1080p] MVO + Sub (Rus)', SERIES, 'Sub (Rus)'],
    ['Дюна / Dune (Дени Вильнёв) [2021, США, BDRip 1080p] Original + Sub (Rus)', MOVIE, 'Sub (Rus)'],
    ['Whiplash [2014, BDRemux -> DVD9 (Custom)] MVO + Original Eng + Sub rus + Sub eng', MOVIE, 'Sub rus'],
    ['Pluribus / S1E1-9 of 9 [2025, WEB-DL 1080p] MVO + Original + Sub Eng, Rus', SERIES, 'Sub Eng, Rus'],
  ])('the rutracker title %s gives known Russian as an assumed value', (title, item, tag) => {
    expect(factsOf(title, 'rutracker', item).subtitleLevel).toEqual({ value: 'knownRussian', state: 'assumed', origin: `rutracker tag ${tag}` })
  })

  test('СТ on kinozal gives known Russian as an assumed value', () => {
    const facts = factsOf('Магическая битва (13-24 серии) / Jujutsu Kaisen / 2020 / СТ, ЛМ (AniLibria) / WEBRip (1080p)', 'kinozal', ANIME)
    expect(facts.subtitleLevel).toEqual({ value: 'knownRussian', state: 'assumed', origin: 'kinozal tag СТ' })
  })

  test.each<[string, ItemKind, string]>([
    ['Pluribus / S1E1-9 of 9 [2025, WEB-DL 1080p] Original + Sub (Eng)', SERIES, 'Sub (Eng)'],
    ['Pluribus / S1E1-9 of 9 [2025, WEB-DL 1080p] Original + Sub Eng', ANIME, 'Sub Eng'],
  ])('the rutracker title %s without Rus gives English only', (title, item, tag) => {
    expect(factsOf(title, 'rutracker', item).subtitleLevel).toEqual({ value: 'englishOnly', state: 'assumed', origin: `rutracker tag ${tag}` })
  })

  test('a rutracker title that lists tracks and has no subtitle tag gives the level none and breaks a rule', () => {
    const title = 'Pluribus / S1E1-9 of 9 [2025, WEB-DL 1080p] DVO + Dub (Red Head Sound)'
    expect(factsOf(title, 'rutracker').subtitleLevel.value).toBe('none')
    expect(brokenRuleOf(title, 'rutracker')).toBe('The release has no subtitles.')
  })

  test('a kinozal title with no tag gives unseen with the state unknown', () => {
    const facts = factsOf('Дюна / Dune / 2021 / BDRip (1080p)', 'kinozal', MOVIE)
    expect(facts.subtitleLevel).toEqual({ value: 'unseen', state: 'unknown', origin: null })
  })

  test('a kinozal title with audio tags and without СТ gives unseen with the state unknown', () => {
    expect(factsOf('Дюна / Dune / 2021 / ДБ / BDRip (1080p)', 'kinozal', MOVIE).subtitleLevel).toEqual({
      value: 'unseen',
      state: 'unknown',
      origin: null,
    })
  })

  test('a nyaa title gives unseen with the state unknown', () => {
    expect(factsOf('[Erai-raws] Tank Chair - 04 [1080p][MultiSub]', 'nyaa', ANIME).subtitleLevel).toEqual({
      value: 'unseen',
      state: 'unknown',
      origin: null,
    })
  })
})

describe('the original audio', () => {
  test.each<[string, ProviderName, string]>([
    ['Мао / Mao [TV] [26 из 26] [RUS(int), JAP+Sub] [2026, WEB-DL] [1080p]', 'rutracker', 'rutracker tag Sub'],
    ['Магическая битва (13-24 серии) / Jujutsu Kaisen / 2020 / СТ, ЛМ (AniLibria) / WEBRip (1080p)', 'kinozal', 'kinozal tag СТ'],
  ])('the subtitle tag of %s gives original audio as an assumed value', (title, provider, origin) => {
    expect(factsOf(title, provider, ANIME).hasOriginalAudio).toEqual({ value: true, state: 'assumed', origin })
  })

  test.each([
    'Pluribus / S1E1-9 of 9 [2025, WEB-DL 1080p] MVO + Sub (Rus)',
    'Pluribus / S1E1-9 of 9 [2025, WEB-DL 1080p] Dub + Sub (Rus, Eng)',
  ])('the title %s is marked as a title that names no original audio', (title) => {
    expect(factsOf(title, 'rutracker').hasOriginalAudio).toMatchObject({ value: false, state: 'assumed' })
  })

  test('a title with the tag Original names the original audio', () => {
    expect(factsOf('Pluribus / S1E1-9 of 9 [2025, WEB-DL 1080p] Dub + Original + Sub (Rus)', 'rutracker').hasOriginalAudio.value).toBe(true)
  })
})

describe('the release rules', () => {
  test.each([
    ['Дюна / Dune (Дени Вильнёв) [2021, США, CAMRip] Original + Sub (Rus)', 'The release is a copy from a cinema (CAM).'],
    ['Дюна / Dune (Дени Вильнёв) [2021, США, TS 1080p] Original + Sub (Rus)', 'The release is a copy from a cinema (TeleSync).'],
    ['Dune 2021 TC 1080p', 'The release is a copy from a cinema (TeleCine).'],
    ['Дюна / Dune (Дени Вильнёв) [2021, США, Blu-ray disc 1080p] Original + Sub (Rus)', 'The release is a disc image.'],
    ['Whiplash [2014, BR-DISK 1080p]', 'The release is a disc image.'],
  ])('the movie title %s breaks a rule with its reason', (title, reason) => {
    expect(brokenRuleOf(title, 'rutracker', MOVIE)).toBe(reason)
  })

  test('a series title with a cinema copy breaks no rule for this reason', () => {
    expect(brokenRuleOf('Pluribus / S1E1-9 of 9 [2025, TS 1080p] Original + Sub (Rus)', 'rutracker')).toBeNull()
  })

  test.each(['[Group] Mao - 04 RAW [1080p]', '[Group] Mao - 04 [Raws][1080p]', '[NanakoRaws] Mao - 04 (TVA TV 1080p HEVC AAC)'])(
    'the nyaa title %s breaks a rule at the level unseen',
    (title) => {
      const facts = factsOf(title, 'nyaa', ANIME)
      expect(facts.subtitleLevel.value).toBe('unseen')
      expect(getBrokenRule(facts, { isMovie: false, isForItem: true })).toBe('The release is raw and has no subtitles.')
    },
  )

  test('a nyaa group whose name ends with lower-case raws is no raw group', () => {
    expect(brokenRuleOf('[Erai-raws] Mao - 04 [1080p][MultiSub]', 'nyaa', ANIME)).toBeNull()
  })

  test('a release that is not for the item breaks the rule "The title does not match"', () => {
    const facts = factsOf('Мао / Mao [TV] [26 из 26] [RUS(int), JAP+Sub] [2026, WEB-DL] [1080p]', 'rutracker', ANIME)
    expect(getBrokenRule(facts, { isMovie: false, isForItem: false })).toBe('The title does not match.')
  })
})

describe('the match of a release to the item', () => {
  const kaiju = parseTitle('Кайдзю №8 / Kaiju No. 8 [TV] [1-12 из 12] [JAP+Sub] [2024, WEB-DL] [1080p]', 'rutracker')
  const years = { first: 2024, last: 2026 }

  test('a title is for the item when it equals a search title without regard to letter case and punctuation', () => {
    expect(isForItem(kaiju, ['KAIJU NO 8'], years, false)).toBe(true)
  })

  test('the signs × and x are equal', () => {
    const title = parseTitle('[Group] Hunter × Hunter - 01 [1080p]', 'nyaa')
    expect(isForItem(title, ['Hunter x Hunter'], null, false)).toBe(true)
  })

  test('a title that equals no search title is not for the item', () => {
    expect(isForItem(kaiju, ['Kaiju No. 9', 'Kaiju'], years, false)).toBe(false)
  })

  test('a year that does not fit the item makes the title not for the item', () => {
    expect(isForItem(kaiju, ['Kaiju No. 8'], { first: 2019, last: 2019 }, false)).toBe(false)
  })

  test('a row that was found by id is for the item with another title', () => {
    expect(isForItem(kaiju, ['Another Title'], { first: 2019, last: 2019 }, true)).toBe(true)
  })
})

function release(level: SubtitleLevel, resolution: number | null, other: Partial<SeriesRelease> = {}): SeriesRelease {
  return {
    facts: { subtitleLevel: { value: level, state: 'assumed', origin: null }, resolution: { value: resolution, state: 'assumed', origin: null } },
    brokenRule: null,
    seeders: 0,
    coveredCount: 0,
    hasLibraryGroup: false,
    ...other,
  }
}

function sortedNames<Release extends ReleaseToSort>(releases: Record<string, Release>, compare: (first: Release, second: Release) => number) {
  return Object.entries(releases)
    .sort(([, first], [, second]) => compare(first, second))
    .map(([name]) => name)
}

describe('the series sort', () => {
  test('the subtitle level comes before the resolution', () => {
    const releases = { english2160: release('englishOnly', 2160), russian720: release('knownRussian', 720) }
    expect(sortedNames(releases, compareSeriesReleases)).toEqual(['russian720', 'english2160'])
  })

  test('with equal levels, a higher resolution comes first and an unknown resolution comes last', () => {
    const releases = { unknown: release('knownRussian', null), full: release('knownRussian', 1080), ultra: release('knownRussian', 2160) }
    expect(sortedNames(releases, compareSeriesReleases)).toEqual(['ultra', 'full', 'unknown'])
  })

  test('the covered count, then the library group, then the seeders decide', () => {
    const releases = {
      seeders: release('knownRussian', 1080, { coveredCount: 2, seeders: 900 }),
      group: release('knownRussian', 1080, { coveredCount: 2, hasLibraryGroup: true, seeders: 1 }),
      covered: release('knownRussian', 1080, { coveredCount: 3, seeders: 0 }),
      last: release('knownRussian', 1080, { coveredCount: 2, seeders: 5 }),
    }
    expect(sortedNames(releases, compareSeriesReleases)).toEqual(['covered', 'group', 'seeders', 'last'])
  })

  test('a release that breaks a rule comes after every release that breaks none', () => {
    const releases = {
      broken: release('knownRussian', 2160, { brokenRule: 'The title does not match.', coveredCount: 9, seeders: 900 }),
      none: release('englishOnly', null),
    }
    expect(sortedNames(releases, compareSeriesReleases)).toEqual(['none', 'broken'])
  })
})

describe('the movie sort', () => {
  test('the covered count and the library group do not change the order', () => {
    const releases = {
      covered: release('knownRussian', 1080, { coveredCount: 9, hasLibraryGroup: true, seeders: 1 }),
      seeders: release('knownRussian', 1080, { seeders: 50 }),
      broken: release('knownRussian', 2160, { brokenRule: 'The release is a disc image.', seeders: 900 }),
    }
    expect(sortedNames(releases, compareMovieReleases)).toEqual(['seeders', 'covered', 'broken'])
  })
})

describe('the version', () => {
  test('Extended is another version than a plain release', () => {
    const extended = parseTitle('Dune 2021 Extended 1080p BluRay', 'nyaa')
    const plain = parseTitle('Dune 2021 1080p BluRay', 'nyaa')
    expect(isSameVersion(extended.editionWords, plain.editionWords)).toBe(false)
  })

  test('the same edition words in another order and letter case give the same version', () => {
    expect(isSameVersion(['Remastered', 'COLOR.VER'], ['color.ver', 'remastered'])).toBe(true)
  })
})

describe('the library level', () => {
  test.each<[string[], SubtitleLevel]>([
    [['English', 'Russian'], 'knownRussian'],
    [['eng', 'rus'], 'knownRussian'],
    [['English'], 'englishOnly'],
    [[], 'unseen'],
    [['Japanese'], 'unseen'],
  ])('the list %p gives %s', (languages, level) => {
    expect(getLibraryLevel(languages)).toBe(level)
  })
})

describe('a better release', () => {
  test('a higher level is better at a lower resolution', () => {
    expect(isBetterRelease({ subtitleLevel: 'englishOnly', resolution: 2160 }, release('knownRussian', 720).facts)).toBe(true)
  })

  test('with an equal level, a higher resolution is better', () => {
    expect(isBetterRelease({ subtitleLevel: 'englishOnly', resolution: 720 }, release('englishOnly', 1080).facts)).toBe(true)
    expect(isBetterRelease({ subtitleLevel: 'englishOnly', resolution: 1080 }, release('englishOnly', 1080).facts)).toBe(false)
  })

  test('a lower level is not better at a higher resolution', () => {
    expect(isBetterRelease({ subtitleLevel: 'knownRussian', resolution: 720 }, release('englishOnly', 2160).facts)).toBe(false)
  })
  // The hint named a nyaa release without a track list as better than an episode file with English subtitles.
  test('unseen subtitles are not better than English subtitles, also at a higher resolution', () => {
    expect(isBetterRelease({ subtitleLevel: 'englishOnly', resolution: 1080 }, release('unseen', 1080).facts)).toBe(false)
    expect(isBetterRelease({ subtitleLevel: 'englishOnly', resolution: 720 }, release('unseen', 2160).facts)).toBe(false)
    expect(isBetterRelease({ subtitleLevel: 'none', resolution: 1080 }, release('unseen', 1080).facts)).toBe(true)
  })
})

// Jackett rewrites the kinozal tag 'СТ' to 'Sub', and the rule of the tracker still holds for it.
test('a kinozal title that Jackett rewrote with Sub has known Russian subtitles', () => {
  const facts = getReleaseFacts(parseTitle('Кот The Cat in the Hat 2003 DUB, Sub BDRip 1080p', 'kinozal'), 'kinozal', MOVIE)
  expect(facts.subtitleLevel).toEqual({ value: 'knownRussian', state: 'assumed', origin: 'kinozal tag Sub' })
})
