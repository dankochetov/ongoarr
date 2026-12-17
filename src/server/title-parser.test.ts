import { describe, expect, test } from 'bun:test'
import { parseTitle } from './title-parser'
import type { NumberRange, TitleFacts, Tracker } from './title-parser'

type TitleRow = { title: string; tracker: Tracker }

type ExpectedCase = TitleRow & {
  seasons: number[]
  tvSeasons: number[]
  part: number | null
  episodes: [number, number] | null
  total: number | null
  years: [number, number] | null
  /** The name of a title shape that the parser must always read correctly. */
  shape?: string
}

const fixtureTitles: TitleRow[] = await Bun.file(new URL('./title-parser.fixture.json', import.meta.url)).json()
const expectedCases: ExpectedCase[] = await Bun.file(new URL('./title-parser.cases.json', import.meta.url)).json()
const jackettKinozalTitles: string[] = await Bun.file(new URL('./kinozal-jackett-titles.fixture.json', import.meta.url)).json()

function range(first: number, last = first): NumberRange {
  return { first, last }
}

function seasonFacts(facts: TitleFacts) {
  const { seasons, tvSeasons, part, episodes, total, years } = facts
  return { seasons, tvSeasons, part, episodes, total, years }
}

function rutracker(title: string) {
  return parseTitle(title, 'rutracker')
}

function kinozal(title: string) {
  return parseTitle(title, 'kinozal')
}

test('every title of the test set parses without an error', () => {
  expect(fixtureTitles).toHaveLength(616)
  for (const row of fixtureTitles) expect(() => parseTitle(row.title, row.tracker)).not.toThrow()
})

describe('the rutracker shapes', () => {
  test('a range with a total gives the full range and the total', () => {
    const facts = rutracker('Голубая шкатулка / Ao no Hako [TV] [01-08 из 12] [RUS(int), JAP+Sub] [2026, WEB-DL] [1080p]')
    expect(facts.episodes).toEqual(range(1, 8))
    expect(facts.total).toBe(12)
  })

  test('a range in brackets without a total gives that range', () => {
    expect(rutracker('Bleach [TV][191-366][2008, HDTV]').episodes).toEqual(range(191, 366))
  })

  test('a count without a range gives the episodes from the first to that count', () => {
    expect(rutracker('Мао / Mao [TV] [26 из 26] [RUS(int), JAP+Sub] [2026, WEB-DL] [1080p]').episodes).toEqual(range(1, 26))
  })

  test('the range that Jackett writes gives the season, the full range and the total', () => {
    const facts = rutracker('Tensei Shitara Ken Deshita II / S2E1-4 of 10 [JAP+Sub] [2026, WEB-DL] [1080p]')
    expect(facts.seasons).toEqual([2])
    expect(facts.episodes).toEqual(range(1, 4))
    expect(facts.total).toBe(10)
  })

  test.each([
    ['Боевой континент 2 / Soul Land 2 [ONA] [001-175 из 182] [RUS(int), CHI+Sub] [2023, WEB-DL] [1080p]', range(1, 175), 182],
    ['Большой Куш / One Piece [TV] [1156-1180 из 1000+] [RUS(ext), JAP+Sub] [1999, WEB-DL] [1080p]', range(1156, 1180), null],
    ['Black Clover / S1E102-170 of 170 [RUS(int), JAP+Sub] [2017, HDTV] [720p]', range(102, 170), 170],
  ])('the range with three or more digits in %s is read in full', (title, episodes, total) => {
    const facts = rutracker(title)
    expect(facts.episodes).toEqual(episodes)
    expect(facts.total).toBe(total)
  })

  test.each([
    ['Кресло-танк / Tank Chair [TV] [01-03 из XX] [ENG, JAP+Sub] [2026, WEB-DL] [1080p]', range(1, 3)],
    ['Tank Chair [TV] [01-03 XX] [ENG, JAP+Sub] [2026, WEB-DL] [1080p]', range(1, 3)],
    ['Большой Куш / One Piece [TV] [1156-1180 из 1000+] [JAP+Sub] [1999, WEB-DL] [1080p]', range(1156, 1180)],
    ['One Piece / - [TV] [1156-1180 1000+] [RUS(ext), JAP+Sub] [1999, WEB-DL] [1080p]', range(1156, 1180)],
    ['Наруто / Naruto [TV] [1-45 из >45] [JAP+Sub] [2002, DVDRip]', range(1, 45)],
    ['Hunter x Hunter / HunterxHunter [TV][2 ][148 >148][2011, ., HDTV]', range(1, 148)],
    ['Тикава / Chiikawa [TV] [1-382 из ?] [JAP] [Русский хардсаб] [2022, WEBRip] [1080p]', range(1, 382)],
  ])('the unknown total in %s gives an unknown total and the range', (title, episodes) => {
    const facts = rutracker(title)
    expect(facts.episodes).toEqual(episodes)
    expect(facts.total).toBeNull()
  })

  test('the prefix XX / that Jackett leaves is no title', () => {
    const facts = rutracker('XX / Hunter x Hunter / XX / S2E1-148 of 148 [JAP+Sub] [2011, BDRip] [1080p]')
    expect(facts.titles).toEqual(['Hunter x Hunter'])
    expect(seasonFacts(facts)).toEqual({
      seasons: [2],
      tvSeasons: [],
      part: null,
      episodes: range(1, 148),
      total: 148,
      years: range(2011),
    })
  })

  test('the mark ТВ-2 gives the season of the tracker and is no part of the title', () => {
    const facts = rutracker('Сасаки и Пи (ТВ-2) / Sasaki to P-chan 2 [TV] [1-3 из 12] [JAP+Sub] [2026, WEB-DL] [1080p]')
    expect(facts.tvSeasons).toEqual([2])
    expect(facts.seasons).toEqual([])
    expect(facts.part).toBeNull()
    expect(facts.titles).toEqual(['Сасаки и Пи', 'Sasaki to P-chan 2'])
  })

  test('the mark ТВ-2, часть 2 gives the season of the tracker and the part', () => {
    const facts = rutracker('Тёмный демон (ТВ-2, часть 2) / Tougen Anki [TV] [1-4 из 12] [JAP+Sub] [2026, WEB-DL] [720p]')
    expect(facts.tvSeasons).toEqual([2])
    expect(facts.part).toBe(2)
  })

  test('a count with one summand for each season of the mark ТВ-1,2 gives the sum of the summands', () => {
    const facts = rutracker('Карбот (ТВ-1,2) / Hello Carbot [TV] [26+26 из 26+26] [RUS(int)] [2014, 2015, детский, WEB-DL] [1080p]')
    expect(facts.episodes).toEqual(range(1, 52))
    expect(facts.total).toBe(52)
  })

  test('a count with specials gives the episodes without the specials', () => {
    const facts = rutracker('Клоун Попи / Popee the Performer [TV+Special] [39+2 из 39+2] [JAP] [2000, комедия, WEB-DL] [1080p]')
    expect(facts.episodes).toEqual(range(1, 39))
    expect(facts.total).toBe(39)
  })

  test('the mark ТВ-1,2,3 gives each season of the tracker', () => {
    expect(rutracker('Салон дядюшки Брэда (ТВ-1,2,3) / Bread Barbershop [TV] [65 из 65] [RUS(int)] [2019, 2020, 2021, WEB-DL] [1080p]').tvSeasons).toEqual([1, 2, 3])
  })

  test('a single year is a year and no season, episode or absolute number', () => {
    const facts = rutracker('Псайрен / Psyren [Movie] [JAP+Sub] [2026, фантастика, WEB-DL] [720p]')
    expect(seasonFacts(facts)).toEqual({ seasons: [], tvSeasons: [], part: null, episodes: null, total: null, years: range(2026) })
  })

  test.each([
    ['Капитан Фьючер / Captain Future [TV] [52 из 52] [RUS(int), JAP] [1978-1979, приключения, BDRip, 1080p]', range(1978, 1979)],
    ['Карбот (ТВ-1,2) / Hello Carbot [TV] [26 из 26] [RUS(int)] [2014, 2015, детский, WEB-DL] [1080p]', range(2014, 2015)],
    ['Твоё письмо / Your Letter [Movie] [KOR+Sub] [2025 (2024), драма, WEB-DL] [1080p]', range(2024, 2025)],
  ])('the years in %s are a year range', (title, years) => {
    const facts = rutracker(title)
    expect(facts.years).toEqual(years)
    expect(facts.seasons).toEqual([])
  })

  test('joined titles give each title without the marks and the names of the directors', () => {
    const facts = rutracker(
      'Стальной алхимик: Священная звезда Милоса (фильм второй) / Hagane no Renkinjutsushi / Fullmetal Alchemist: The Sacred Star of Milos (Мурата Кадзуя) [Movie] [RUS(int), JAP+Sub] [2011, BDRemux] [2160p]',
    )
    expect(facts.titles).toEqual(['Стальной алхимик: Священная звезда Милоса', 'Hagane no Renkinjutsushi', 'Fullmetal Alchemist: The Sacred Star of Milos'])
  })

  test('a slash between the names of the directors does not split the title', () => {
    const facts = rutracker('Матрица / The Matrix (Энди Вачовски / Andy Wachowski) [1999, США, BDRip 1080p] Dub + Sub (Rus, Eng)')
    expect(facts.titles).toEqual(['Матрица', 'The Matrix'])
  })

  test('a name that has only digits is a title', () => {
    expect(rutracker('86 / Eighty Six [TV] [1-11 из 11] [JAP+Sub] [2021, WEB-DL] [1080p]').titles).toEqual(['86', 'Eighty Six'])
  })

  test('the title of the series sections gives the seasons and the range', () => {
    const facts = rutracker(
      'Принцесса Дореми / Princess Doremi / Сезон: 3-4 / Серии: 1-52 из 52 (Ван Сяохуэй) [2024-2025, Китай, WEB-DL 1080p] Dub [16.39 GB]',
    )
    expect(facts.titles).toEqual(['Принцесса Дореми', 'Princess Doremi'])
    expect(facts.seasons).toEqual([3, 4])
    expect(facts.episodes).toEqual(range(1, 52))
    expect(facts.audioTags).toEqual(['Dub'])
  })

  test('the mark [Обновлено] and the size of the forum feed are removed before the read', () => {
    const plain = 'Мао / Mao [TV] [26 из 26] [RUS(int), JAP+Sub] [2026, Сёнэн, WEB-DL] [1080p]'
    const facts = rutracker(`[Обновлено] ${plain} [25.47 GB]`)
    expect(facts).toEqual(rutracker(plain))
    expect(facts.titles).toEqual(['Мао', 'Mao'])
  })
})

describe('the rutracker tags', () => {
  test('an anime title gives the audio tags and the tag Sub', () => {
    const facts = rutracker('Мао / Mao [TV] [26 из 26] [RUS(int), ENG, JAP+Sub] [2026, WEB-DL] [1080p]')
    expect(facts.audioTags).toEqual(['RUS(int)', 'ENG', 'JAP'])
    expect(facts.subtitleTags).toEqual(['Sub'])
  })

  test('a title that lists tracks and has no subtitle tag gives an empty list of subtitle tags', () => {
    const facts = rutracker('Патруль Дино (ТВ-3) / Jurassic Cops [TV] [27 из 27] [RUS(int)] [2021, WEB-DL] [1080p]')
    expect(facts.audioTags).toEqual(['RUS(int)'])
    expect(facts.subtitleTags).toEqual([])
  })

  test('a title without tags gives unknown tags', () => {
    const facts = rutracker('Рики-О / Riki-Oh [OVA] [1] [1989, LDRip]')
    expect(facts.audioTags).toBeNull()
    expect(facts.subtitleTags).toBeNull()
  })

  test('the free text of a series title gives the tags with their languages', () => {
    const facts = rutracker('Pluribus / S1E1-9 of 9 [2025, WEB-DL 720p] DVO + Dub (Red Head Sound) + Original + Sub (Rus, Eng)')
    expect(facts.audioTags).toEqual(['DVO', 'Dub (Red Head Sound)', 'Original'])
    expect(facts.subtitleTags).toEqual(['Sub (Rus, Eng)'])
  })

  test('a hardsub tag is a subtitle tag', () => {
    expect(rutracker('Чиикава / Chiikawa [TV] [1-382 из ?] [JAP] [Русский хардсаб] [2022, WEBRip] [1080p]').subtitleTags).toEqual(['Русский хардсаб'])
  })

  test('the type tags and the tag HWP are no audio tags', () => {
    const facts = rutracker('Мао / Mao [ONA] [26 из 26] [RUS(int), JAP+Sub] [2026, WEBRip] [HWP]')
    expect(facts.audioTags).toEqual(['RUS(int)', 'JAP'])
  })
})

describe('a rutracker title that is cut at 250 bytes', () => {
  const full =
    'Придворный маг, пользовавшийся лишь магией поддержки, решил стать сильнейшим / Mikata ga Yowasugite Hojo Mahou ni Tesshite Ita Kyuutei Mahoushi Final [TV] [1-4 из 12] [RUS(int), JAP+Sub] [2026, фэнтези, WEB-DL] [1080p]'

  function cutAt(bytes: number, title: string): string {
    return new TextDecoder().decode(new TextEncoder().encode(title).slice(0, bytes))
  }

  test('the cut ends inside the tags', () => {
    const cut = cutAt(250, full)
    expect(cut.endsWith('[RUS(int), JAP+')).toBe(true)
    const facts = rutracker(cut)
    expect(facts.episodes).toEqual(range(1, 4))
    expect(facts.total).toBe(12)
    expect(facts.audioTags).toBeNull()
    expect(facts.subtitleTags).toBeNull()
    expect(facts.years).toBeNull()
    expect(facts.resolution).toBeNull()
  })

  test.each([200, 230, 236, 240, 246, 256, 262, 270, 280])('a cut at %i bytes gives no wrong value', (bytes) => {
    const facts = rutracker(cutAt(bytes, full))
    const complete = rutracker(full)
    const knownKeys = (['episodes', 'total', 'years', 'resolution', 'ripKind', 'audioTags', 'subtitleTags'] as const).filter(
      (key) => facts[key] !== null,
    )
    const pick = (source: TitleFacts) => Object.fromEntries(knownKeys.map((key) => [key, source[key]]))
    expect(pick(facts)).toEqual(pick(complete))
  })

  test('a cut inside a multibyte letter gives no broken letter in the titles', () => {
    const cut = cutAt(24, full)
    expect(cut.endsWith('�')).toBe(true)
    expect(rutracker(cut).titles.join('')).not.toContain('�')
  })

  test.each(['MV', 'MVO + Origi', 'MVO + Original + Su', 'MVO + Original + Sub (Rus, E'])(
    'a series title that is cut inside the free text at %s gives unknown tags or the full tags',
    (end) => {
      const series =
        'Принцесса Дореми и волшебная музыка / Princess Doremi / Сезон: 3-4 / Серии: 1-52 из 52 (Ван Сяохуэй) [2024-2025, Китай, WEB-DL 1080p] MVO + Original + Sub (Rus, Eng)'
      const complete = rutracker(series)
      expect(complete.subtitleTags).toEqual(['Sub (Rus, Eng)'])
      const facts = rutracker(series.slice(0, series.indexOf(' MVO') + 1) + end)
      for (const key of ['audioTags', 'subtitleTags'] as const) {
        if (facts[key] !== null) expect(facts[key]).toEqual(complete[key]!)
      }
    },
  )

  test('a cut after the joining & gives unknown tags and not an empty list of subtitle tags', () => {
    const facts = rutracker('Блич (ТВ-2, часть 4) / Bleach 2nd Season Part 4 [TV] [1-9 из 10] [RUS(int), JAP] & [1-6 из')
    expect(facts.episodes).toEqual(range(1, 9))
    expect(facts.audioTags).toBeNull()
    expect(facts.subtitleTags).toBeNull()
  })
})

describe('the kinozal shapes', () => {
  test('the season and the range with a total are read', () => {
    const facts = kinozal('Розвелл (3 сезон: 4-15 серии из 18) / Roswell / 2001 / ПМ (НТВ+) / DVDRip')
    expect(seasonFacts(facts)).toEqual({ seasons: [3], tvSeasons: [], part: null, episodes: range(4, 15), total: 18, years: range(2001) })
    expect(facts.titles).toEqual(['Розвелл', 'Roswell'])
  })

  test('a single episode number gives the episodes from the first to that number', () => {
    const facts = kinozal('Рыжая (104 серия) / 2008 / РУ / SATRip')
    expect(facts.episodes).toEqual(range(1, 104))
    expect(facts.titles).toEqual(['Рыжая'])
  })

  test('a range without a season gives the episodes of an unknown season', () => {
    const facts = kinozal('Магическая битва (13-24 серии) / Jujutsu Kaisen / 2020 / СТ, ЛМ (AniLibria) / WEBRip (1080p)')
    expect(facts.seasons).toEqual([])
    expect(facts.episodes).toEqual(range(13, 24))
    expect(facts.total).toBeNull()
  })

  test('the codes give the audio tags and the subtitle tag СТ', () => {
    const facts = kinozal('Магическая битва (13-24 серии) / Jujutsu Kaisen / 2020 / СТ, ЛМ (AniLibria) / WEBRip (1080p)')
    expect(facts.audioTags).toEqual(['ЛМ (AniLibria)'])
    expect(facts.subtitleTags).toEqual(['СТ'])
    expect(facts.resolution).toBe(1080)
  })

  test('a year range is a year range', () => {
    expect(kinozal('Блич / Bleach / 2004-2012 / ДБ / BDRip (1080p)').years).toEqual(range(2004, 2012))
  })

  test('a movie whose name looks like a year gives its name and the year of the release', () => {
    const facts = kinozal('2012 / 2012 / 2009 / ДБ / BDRip')
    expect(facts.titles).toContain('2012')
    expect(facts.years).toEqual(range(2009))
    expect(facts.audioTags).toEqual(['ДБ'])
  })

  test('the range that Jackett writes is read', () => {
    const facts = kinozal('Kusuriya no Hitorigoto - S1-3E1-49 - 2023-2026  MVO, Sub WEBDL 1080p - RUSSIAN')
    expect(facts.seasons).toEqual([1, 2, 3])
    expect(facts.episodes).toEqual(range(1, 49))
    expect(facts.years).toEqual(range(2023, 2026))
    expect(facts.audioTags).toEqual(['MVO'])
    expect(facts.subtitleTags).toEqual(['Sub'])
  })
})

describe('the nyaa titles', () => {
  test('the leading group is the group', () => {
    const facts = parseTitle('[AnoZu] Bleach S17E41-E50 1080p CR WEB-DL | Bleach: Sennen Kessen-hen - Kashin-tan', 'nyaa')
    expect(facts.group).toBe('AnoZu')
    expect(facts.seasons).toEqual([17])
    expect(facts.episodes).toEqual(range(41, 50))
  })

  test('a group whose name ends with Raws keeps its name', () => {
    const facts = parseTitle('[NanakoRaws] Black Clover S2 - 04 (TVA TV 1080p HEVC AAC)', 'nyaa')
    expect(facts.group).toBe('NanakoRaws')
    expect(facts.titles).toEqual(['Black Clover'])
  })

  test('a nyaa title gives no subtitle tags', () => {
    expect(parseTitle('[Erai-raws] Tank Chair - 04 [1080p AMZN WEBRip HEVC EAC3][MultiSub]', 'nyaa').subtitleTags).toBeNull()
  })

  test('the years in a list of series are a year range and no episode', () => {
    const facts = parseTitle('[Furretar] Hunter x Hunter (1999 + 2011 + Movies) (Mandarin Chinese Dub)', 'nyaa')
    expect(facts.episodes).toBeNull()
    expect(facts.years).toEqual(range(1999, 2011))
  })

  test('a batch after a season mark gives the full range', () => {
    const facts = parseTitle('[Group] Show S2 - 01-12 [1080p]', 'nyaa')
    expect(facts.seasons).toEqual([2])
    expect(facts.episodes).toEqual(range(1, 12))
  })

  test('a movie with a number in its name gives the year of the release', () => {
    expect(parseTitle('Blade Runner 2049 (2017) 1080p BluRay', 'nyaa').years).toEqual(range(2017))
  })
})

describe('the year 2026', () => {
  test.each<[string, Tracker]>([
    ['Псайрен / Psyren [TV] [1-4 из 12] [JAP+Sub] [2026, WEB-DL] [720p]', 'rutracker'],
    ['Lookism / S1E1-8 of 8 [2026, WEB-DL] [1080p]', 'rutracker'],
    ['Дьявол носит Prada 2 / The Devil Wears Prada 2 / 2026 / ДБ / CAMRip', 'kinozal'],
    ['Sousou no Frieren - S2E1-10 - 2026  MVO (AniLiberty), Sub WEBDL 1080p - RUSSIAN', 'kinozal'],
    ['Prada 2 The Devil Wears Prada 2 2026 DUB, Sub BDRip 720p - RUSSIAN', 'kinozal'],
    ['Show 2026 1080p WEB-DL', 'nyaa'],
    ['[Group] Show 2026 [1080p]', 'nyaa'],
    ['[NanakoRaws] Magic Knight Rayearth (2026) - 03 (NBN TV 1080p HEVC AAC)', 'nyaa'],
    ['[WZF]Magic_Knight_Rayearth_2026)_-_Ep_02[HI10p][1920x1080][X264-AAC][WEB].mkv', 'nyaa'],
  ])('the title %s never gives season 20 or episode 26', (title, tracker) => {
    const facts = parseTitle(title, tracker)
    expect(facts.years).toEqual(range(2026))
    expect(facts.seasons).not.toContain(20)
    expect(facts.tvSeasons).not.toContain(20)
    if (facts.episodes) expect(facts.episodes.first <= 26 && facts.episodes.last >= 26).toBe(false)
  })
})

describe('the other facts', () => {
  test('the resolution 4k is 2160 lines', () => {
    expect(parseTitle('[Group] Show - 01 [4K WEB-DL]', 'nyaa').resolution).toBe(2160)
  })

  test('the edition words include COLOR.VER', () => {
    expect(parseTitle('Movie 1999 Remastered COLOR.VER 1080p BluRay', 'nyaa').editionWords).toEqual(['Remastered', 'COLOR.VER'])
  })

  test.each([
    'Whiplash [2014, BDRemux -> DVD9 (Custom)] MVO + Original Eng + Sub rus + Sub eng',
    'Дюна / Dune (Дени Вильнёв) [2021, США, Blu-ray disc 1080p] Original + Sub (Rus)',
    'Dune 2021 BDMV 1080p',
    'Dune 2021 BD50 1080p',
    'Dune 2021 1080p ISO',
  ])('the title %s names a disc image', (title) => {
    expect(rutracker(title).isDiscImage).toBe(true)
  })

  test('a Blu-ray rip is no disc image', () => {
    expect(rutracker('Дюна / Dune (Дени Вильнёв) [2021, США, Blu-ray 1080p] Original + Sub (Rus)').isDiscImage).toBe(false)
  })

  test.each<[string, boolean]>([
    ['[Group] Mao - 04 RAW [1080p]', true],
    ['[Group] Mao - 04 [Raws][1080p]', true],
    ['[Erai-raws] Mao - 04 [1080p][MultiSub]', false],
  ])('the word RAW in the title %s is found: %p', (title, hasRawWord) => {
    expect(parseTitle(title, 'nyaa').hasRawWord).toBe(hasRawWord)
  })

  test('the rip kind is read', () => {
    expect(kinozal('Матрица / The Matrix / 1999 / ДБ / CAMRip').ripKind).toBe('CAM')
  })

  test('the HTML entities of the forum feed are decoded in the titles', () => {
    expect(rutracker('Кайдзю / Kaiju No. 8: Narumi&#039;s Week at Work [ONA] [4 из 4] [JAP+Sub] [2026, WEB-DL] [1080p]').titles).toEqual([
      'Кайдзю',
      "Kaiju No. 8: Narumi's Week at Work",
    ])
  })
})

describe('the cases with facts that were written by hand', () => {
  function expectedFacts(row: ExpectedCase) {
    return {
      seasons: row.seasons,
      tvSeasons: row.tvSeasons,
      part: row.part,
      episodes: row.episodes && range(...row.episodes),
      total: row.total,
      years: row.years && range(...row.years),
    }
  }

  function wrongFacts(row: ExpectedCase): string[] {
    const facts = seasonFacts(parseTitle(row.title, row.tracker))
    const expected = expectedFacts(row)
    return Object.keys(expected).filter((key) => !Bun.deepEquals(facts[key as keyof typeof facts], expected[key as keyof typeof expected]))
  }

  test('the cases cover each tracker', () => {
    const count = (tracker: Tracker) => expectedCases.filter((row) => row.tracker === tracker).length
    expect(count('rutracker')).toBeGreaterThanOrEqual(60)
    expect(count('nyaa')).toBeGreaterThanOrEqual(30)
    expect(count('kinozal')).toBeGreaterThan(0)
  })

  test.each(expectedCases.filter((row) => row.shape))('the case of the shape $shape is read correctly: $title', (row) => {
    expect(seasonFacts(parseTitle(row.title, row.tracker))).toEqual(expectedFacts(row))
  })

  // Season 3 is the last word of the name. A rule that reads this number as a season would also read 'Part 2 - 03' and 'Kaiju No. 8 - 04' as a season.
  const knownWrongTitles = ['[Naruto-Kun.Hu] Spy X Family 3 - 02 [1080p].mkv']

  test('the parser gives any wrong fact only for the known wrong cases', () => {
    const wrongCases = expectedCases.filter((row) => wrongFacts(row).length > 0)
    expect(wrongCases.map((row) => row.title)).toEqual(knownWrongTitles)
  })
})

// Jackett rewrites every kinozal title: 'ДБ' becomes 'DUB', 'СТ' becomes 'Sub', and ' / ' becomes a space.
describe('the kinozal titles that Jackett rewrote', () => {

  test.each([
    ['Кот The Cat in the Hat 2003 DUB, Sub BDRip 1080p', ['DUB'], ['Sub']],
    [
      'Миротворец  Peacemaker - S2E1-8 - 2025  7 x MVO, AVO (Петров), MVO, Sub 4K, HEVC, HDR, Dolby Vision P8 WEBDL 2160p',
      ['7 x MVO', 'AVO', 'MVO'],
      ['Sub'],
    ],
    ['Миротворец  Peacemaker - S1E1-8 - 2022  MVO (HDRezka Studio) WEBDL 1080p', ['MVO'], []],
    ['Миротворец The Peacemaker 1997 DVO DVDRip', ['DVO'], []],
  ])('%s gives its voice tags and its subtitle tag', (title, audioTags, subtitleTags) => {
    const facts = kinozal(title)
    expect(facts.audioTags).toEqual(audioTags)
    expect(facts.subtitleTags).toEqual(subtitleTags)
  })

  test('the season code that Jackett writes stays readable next to the tags', () => {
    const facts = kinozal('Миротворец  Peacemaker - S1-2E1-16 - 2022-2025  MVO (LostFilm) WEBDL')
    expect(facts.seasons).toEqual([1, 2])
    expect(facts.episodes).toEqual(range(1, 16))
    expect(facts.audioTags).toEqual(['MVO'])
  })

  test('every live title with the tag Sub after its year gets that tag', () => {
    for (const title of jackettKinozalTitles) {
      const tagPart = title.slice(title.search(/(?:19|20)\d\d(?!.*(?:19|20)\d\d)/))
      const hasSubTag = /(?:^|,\s*)Sub\b/.test(tagPart.replace(/^\S+\s*/, ''))
      expect({ title, subtitleTags: kinozal(title).subtitleTags ?? [] }).toEqual({ title, subtitleTags: hasSubTag ? ['Sub'] : [] })
    }
  })
})
