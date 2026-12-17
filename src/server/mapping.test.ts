import { expect, test } from 'bun:test'
import { formatEpisodeCode } from '../shared/episodes'
import type { Episode } from '../shared/episodes'
import {
  createEpisode,
  createLongSeries,
  createTwoSeasons,
  createUnevenlyNumberedSeason,
  createUnnumberedSeries,
} from '../shared/episodes.fixture'
import { FIXTURE_LISTS, TVDB_IDS } from './anime-lists.fixture'
import { getAnimeSeasons } from './anime-seasons'
import { mapFiles } from './mapping'
import type { MappingInput, MappingResult, Numbering, SonarrReading } from './mapping'
import { BLEACH_PREVIEW } from './test-set-previews.fixture'

// The parser of file names lives in Sonarr, so its reading of a name enters every case as a fixed value.
function sonarrReading(reading: Partial<SonarrReading>): SonarrReading {
  return {
    seasonNumber: 0,
    episodeNumbers: [],
    absoluteEpisodeNumbers: [],
    specialAbsoluteEpisodeNumbers: [],
    special: false,
    ...reading,
  }
}

const AUTOMATIC: Numbering = { kind: 'automatic' }

function season(seasonNumber: number, isChosenByOwner: boolean): Numbering {
  return { kind: 'season', seasonNumber, isChosenByOwner }
}

function absolute(seasonNumber: number, episodeNumber: number, isChosenByOwner: boolean): Numbering {
  return { kind: 'absolute', startEpisode: { seasonNumber, episodeNumber }, isChosenByOwner }
}

type Options = Partial<Omit<MappingInput, 'files'>>

function map(names: string[], options: Options = {}): MappingResult {
  return mapFiles({
    files: names.map((name) => ({ name, size: 1000 })),
    sonarrReadings: {},
    releaseSeason: null,
    torrentName: null,
    animeSeason: null,
    episodes: createLongSeries(),
    seriesTitles: ['Series', 'Bleach'],
    numbering: AUTOMATIC,
    sourceSeason: null,
    linksMadeByHand: [],
    ...options,
  })
}

/** The code of the link of each file, or what the file is in place of a linked file. */
function summarize(result: MappingResult, episodes: Episode[] = createLongSeries()) {
  return Object.fromEntries(
    result.files.map((file) => {
      if (file.video === null) return [file.name, 'no video']
      if (file.video.kind === 'extra') return [file.name, `extra: ${file.video.extraCause}`]
      if (file.video.reason !== null) return [file.name, file.video.reason]
      return [file.name, formatEpisodeCode(file.video.episodes, episodes)]
    }),
  )
}

/** The summary of one file, mapped with the given options. */
function mapOne(name: string, options: Options = {}) {
  return summarize(map([name], options), [...(options.episodes ?? createLongSeries())])[name]
}

test('the result holds every file of the torrent in name order, and only a video file carries a mapping', () => {
  const result = map(['Pack/Series - 10.mkv', 'Pack/C.mkv', 'Pack/Series - 9.mkv', 'Pack/b.mkv', 'Pack/Series - 9.ass'])

  expect(result.files.map((file) => [file.name, file.size, file.video !== null])).toEqual([
    ['Pack/b.mkv', 1000, true],
    ['Pack/C.mkv', 1000, true],
    ['Pack/Series - 9.ass', 1000, false],
    ['Pack/Series - 9.mkv', 1000, true],
    ['Pack/Series - 10.mkv', 1000, true],
  ])
})

test('every video row carries what was read, and an unmapped file carries its reason and no sentence', () => {
  const result = map(['Series - 045.mkv', 'Series.mkv'])

  expect(result.files[0]?.video).toEqual({
    kind: 'episodeFile',
    extraCause: null,
    firstVersionPath: null,
    bareNumbers: [45],
    numbersOfExplicitCode: [],
    version: null,
    episodes: [createEpisode(3, 4, { absoluteEpisodeNumber: 45 })],
    reading: { way: 'absoluteNumber' },
    isLinkedThroughNumbering: true,
    nameSeason: null,
    reason: null,
  })
  expect(result.files[1]?.video).toEqual({
    kind: 'episodeFile',
    extraCause: null,
    firstVersionPath: null,
    bareNumbers: [],
    numbersOfExplicitCode: [],
    version: null,
    episodes: [],
    reading: null,
    isLinkedThroughNumbering: false,
    nameSeason: null,
    reason: { kind: 'noNumber' },
  })
})

test('an extra gets no link, also when Sonarr reads a number from its name', () => {
  const result = map(['Bleach - OVA.mkv', 'Bleach - NCOP1.mkv', 'Bleach - 12.5.mkv', 'sample.mkv', 'Bleach - 001.mkv'], {
    sonarrReadings: {
      'Bleach - OVA.mkv': sonarrReading({ special: true, absoluteEpisodeNumbers: [1] }),
      'Bleach - NCOP1.mkv': sonarrReading({ absoluteEpisodeNumbers: [1] }),
      // Sonarr sets the special flag together with the special absolute number.
      'Bleach - 12.5.mkv': sonarrReading({ special: true, specialAbsoluteEpisodeNumbers: [12.5] }),
      'Bleach - 001.mkv': sonarrReading({ absoluteEpisodeNumbers: [1] }),
    },
  })

  expect(summarize(result)).toEqual({
    'Bleach - 001.mkv': 'S01E01',
    'Bleach - 12.5.mkv': 'extra: decimalNumber',
    'Bleach - NCOP1.mkv': 'extra: word',
    'Bleach - OVA.mkv': 'extra: specialFlag',
    'sample.mkv': 'extra: word',
  })
  const extra = result.files.find((file) => file.name === 'Bleach - OVA.mkv')?.video
  expect([extra?.episodes, extra?.bareNumbers, extra?.reading, extra?.reason]).toEqual([[], [], null, null])
})

test('a recap that only the reader of the service sees as a decimal number is an extra', () => {
  expect(mapOne('Bleach - 12.5.mkv')).toBe('extra: decimalNumber')
})

test('a file in a folder for extras is an extra', () => {
  expect(mapOne('Pack/Extras/Series - 03.mkv')).toBe('extra: folderName')
})

test('a file with the explicit code S00E01 and without the special flag maps to the special', () => {
  expect(mapOne('Series S00E01.mkv', { sonarrReadings: { 'Series S00E01.mkv': sonarrReading({ episodeNumbers: [1] }) } })).toBe(
    'S00E01',
  )
})

test.each([
  ['Automatic', AUTOMATIC],
  ['Season 5 that the owner chose', season(5, true)],
  ['Absolute numbers that the owner chose', absolute(9, 1, true)],
])('an explicit code maps to its episodes under the numbering %s', (_description, numbering) => {
  const result = map(['Season 7/Series S02E03-E04.mkv'], { numbering, releaseSeason: 6, sourceSeason: 8 })

  expect(summarize(result)).toEqual({ 'Season 7/Series S02E03-E04.mkv': 'S02E03-E04' })
  expect(result.files[0]?.video?.reading).toEqual({ way: 'explicitCode' })
  expect(result.files[0]?.video?.isLinkedThroughNumbering).toBe(false)
})

test('the pattern of the service reads an explicit code, also when Sonarr reads nothing or other numbers', () => {
  const name = 'Series S02E03-E04.mkv'

  expect(mapOne(name, { sonarrReadings: { [name]: null } })).toBe('S02E03-E04')
  expect(mapOne(name, { sonarrReadings: { [name]: {} } })).toBe('S02E03-E04')
  expect(mapOne(name, { sonarrReadings: { [name]: sonarrReading({ seasonNumber: 5, episodeNumbers: [9] }) } })).toBe(
    'S02E03-E04',
  )
})

test('the explicit forms 2x08 and S01E20-S02E01 map to their episodes', () => {
  expect(mapOne('Series 2x08.mkv')).toBe('S02E08')
  expect(mapOne('Series S01E20-S02E01.mkv')).toBe('S01E20-S02E01')
})

test('an explicit code with a number that the season does not have leaves the file unmapped', () => {
  // Season 1 of the long series has 20 episodes. The absolute number 45 is S03E04.
  expect(mapOne('Bleach S01E45.mkv')).toEqual({
    kind: 'noSuchEpisode',
    seasonNumber: 1,
    episodeNumber: 45,
    seasonOrigin: 'code',
  })
})

test('a file with several numbers in an explicit code is unmapped when one of the numbers does not exist', () => {
  expect(mapOne('Series S01E20-E21.mkv')).toEqual({
    kind: 'noSuchEpisode',
    seasonNumber: 1,
    episodeNumber: 21,
    seasonOrigin: 'code',
  })
})

test.each([
  ['Series S02E03.mkv', [3]],
  ['Series S02E03-E05.mkv', [3, 4, 5]],
  // Season 1 of the long series has 20 episodes.
  ['Series S01E19-S02E01.mkv', [19, 20, 1]],
  // The long series has no season 18 and no episode S01E21.
  ['Series S18E09-E11.mkv', [9, 10, 11]],
  ['Series S01E20-E21.mkv', [20, 21]],
  ['Series S17E12-S18E02.mkv', [12, 2]],
])('the file %s carries the episode numbers of its explicit code, also without a link', (name, numbers) => {
  expect(map([name]).files[0]?.video?.numbersOfExplicitCode).toEqual(numbers)
})

test('a season mark with a dash maps as an explicit code when Sonarr reads a season pack', () => {
  const name = 'Yani Neko S1 - 09.mkv'
  // Sonarr reads this name as a pack of season 1 with empty number lists.
  const reading = { ...sonarrReading({ seasonNumber: 1 }), fullSeason: true }

  expect(mapOne(name, { sonarrReadings: { [name]: reading } })).toBe('S01E09')
})

test("Sonarr's absolute number without a season maps to the episode with that absolute number", () => {
  const result = map(['a - 45.mkv', 'b - 5.mkv', 'c - 21.mkv'], {
    sonarrReadings: {
      'a - 45.mkv': sonarrReading({ absoluteEpisodeNumbers: [45] }),
      'b - 5.mkv': sonarrReading({ absoluteEpisodeNumbers: [5] }),
      'c - 21.mkv': sonarrReading({ absoluteEpisodeNumbers: [21] }),
    },
  })

  expect(summarize(result)).toEqual({ 'a - 45.mkv': 'S03E04', 'b - 5.mkv': 'S01E05', 'c - 21.mkv': 'S02E01' })
})

test('the reader of the service gives the number when Sonarr reads nothing', () => {
  expect(mapOne('[Group] Bleach - 045 [BD 1080p].mkv')).toBe('S03E04')
})

test("Sonarr's season and episode of a three-digit bare number are not used", () => {
  const result = map(['Bleach.145.mkv', 'Bleach.112.mkv', 'Bleach.168.mkv'], {
    sonarrReadings: {
      'Bleach.145.mkv': sonarrReading({ seasonNumber: 1, episodeNumbers: [45] }),
      'Bleach.112.mkv': sonarrReading({ seasonNumber: 1, episodeNumbers: [12] }),
      'Bleach.168.mkv': sonarrReading({ seasonNumber: 1, episodeNumbers: [68] }),
    },
  })

  expect(summarize(result)).toEqual({
    'Bleach.112.mkv': 'S06E03',
    'Bleach.145.mkv': 'S07E14',
    'Bleach.168.mkv': 'S09E01',
  })
})

test('a file whose name has no number and that Sonarr cannot read is unmapped', () => {
  expect(mapOne('Series.mkv')).toEqual({ kind: 'noNumber' })
})

test('with Season 9 the numbers of the season map, and a higher number is never an absolute number', () => {
  const result = map(['Series - 01.mkv', 'Series - 22.mkv', 'Series - 23.mkv', 'Series - 199.mkv'], {
    numbering: season(9, true),
  })

  expect(summarize(result)).toEqual({
    'Series - 01.mkv': 'S09E01',
    'Series - 22.mkv': 'S09E22',
    'Series - 23.mkv': { kind: 'noSuchEpisode', seasonNumber: 9, episodeNumber: 23, seasonOrigin: 'numbering' },
    'Series - 199.mkv': { kind: 'noSuchEpisode', seasonNumber: 9, episodeNumber: 199, seasonOrigin: 'numbering' },
  })
})

test('with Season 3 the number 5 maps to S03E05, and 45 is unmapped', () => {
  expect(mapOne('Series - 05.mkv', { numbering: season(3, true) })).toBe('S03E05')
  expect(mapOne('Series - 45.mkv', { numbering: season(3, true) })).toEqual({
    kind: 'noSuchEpisode',
    seasonNumber: 3,
    episodeNumber: 45,
    seasonOrigin: 'numbering',
  })
})

test('a season folder gives the season under Automatic when the release name has none', () => {
  const result = map(['Pack/Season 2/Series - 03.mkv', 'Pack/Season 1/Series - 03.mkv'])

  expect(summarize(result)).toEqual({
    'Pack/Season 1/Series - 03.mkv': 'S01E03',
    'Pack/Season 2/Series - 03.mkv': 'S02E03',
  })
  expect(result.files[1]?.video?.reading).toEqual({
    way: 'bareNumberWithSeason',
    seasonNumber: 2,
    seasonOrigin: 'folder',
  })
})

test('a season from a folder is strict', () => {
  // Season 2 of the long series has 21 episodes.
  expect(mapOne('Season 2/021 - Title.mkv', { seriesTitles: [] })).toBe('S02E21')
  expect(mapOne('Season 2/022 - Title.mkv', { seriesTitles: [] })).toEqual({
    kind: 'noSuchEpisode',
    seasonNumber: 2,
    episodeNumber: 22,
    seasonOrigin: 'folder',
  })
})

test('a Season N word in the file name gives the season under Automatic, and a chosen season wins over it', () => {
  expect(mapOne('Series Season 2 - 05.mkv')).toBe('S02E05')
  expect(mapOne('Series Season 2 - 05.mkv', { numbering: season(3, true) })).toBe('S03E05')
})

test('a season that the owner chose wins over a folder, and a folder wins over the release name', () => {
  expect(mapOne('Season 1/Series - 03.mkv', { numbering: season(2, true) })).toBe('S02E03')
  expect(mapOne('Season 1/Series - 03.mkv', { releaseSeason: 2 })).toBe('S01E03')
})

test('a season that the owner did not choose gives way to a word and to a folder', () => {
  const result = map(
    ['Pack/Season 1/Series - 01.mkv', 'Pack/Season 2/Series - 01.mkv', 'Pack/Series - 01.mkv', 'Pack/Series Season 3 - 01.mkv'],
    { numbering: season(2, false), releaseSeason: 5 },
  )

  expect(summarize(result)).toEqual({
    'Pack/Season 1/Series - 01.mkv': 'S01E01',
    'Pack/Season 2/Series - 01.mkv': 'S02E01',
    'Pack/Series - 01.mkv': 'S02E01',
    'Pack/Series Season 3 - 01.mkv': 'S03E01',
  })
})

test('the season of the release name gives the season under Automatic and is strict', () => {
  const result = map(['Series - 03.mkv', 'Series - 21.mkv', 'Series - 22.mkv'], { releaseSeason: 2 })

  expect(summarize(result)).toEqual({
    'Series - 03.mkv': 'S02E03',
    'Series - 21.mkv': 'S02E21',
    'Series - 22.mkv': { kind: 'noSuchEpisode', seasonNumber: 2, episodeNumber: 22, seasonOrigin: 'releaseName' },
  })
})

test('in the series with two seasons the number 15 is unmapped with the release season 2 and maps without a season', () => {
  const episodes = createTwoSeasons()

  expect(mapOne('Series - 03.mkv', { episodes, releaseSeason: 2 })).toBe('S02E03')
  expect(mapOne('Series - 15.mkv', { episodes, releaseSeason: 2 })).toEqual({
    kind: 'noSuchEpisode',
    seasonNumber: 2,
    episodeNumber: 15,
    seasonOrigin: 'releaseName',
  })
  expect(mapOne('Series - 15.mkv', { episodes })).toBe('S02E03')
})

test('the single season of a source gives the season under Automatic', () => {
  const episodes = [
    ...createLongSeries().filter((episode) => episode.seasonNumber !== 17),
    ...Array.from({ length: 50 }, (_, index) => createEpisode(17, index + 1, { absoluteEpisodeNumber: 367 + index })),
  ]

  const result = map(['Series - 41.mkv', 'Series - 01.mkv'], { episodes, sourceSeason: 17 })

  expect(summarize(result, episodes)).toEqual({ 'Series - 01.mkv': 'S17E01', 'Series - 41.mkv': 'S17E41' })
  expect(result.files[0]?.video?.reading).toEqual({
    way: 'bareNumberWithSeason',
    seasonNumber: 17,
    seasonOrigin: 'source',
  })
})

test('the release name wins over the single season of a source', () => {
  expect(mapOne('Series - 03.mkv', { releaseSeason: 2, sourceSeason: 5 })).toBe('S02E03')
})

test.each([
  ['the release name', { releaseSeason: 0 }],
  ['the single season of the source', { sourceSeason: 0 }],
  ['a folder', {}],
])('season 0 from %s counts as no season', (_description, options) => {
  expect(mapOne('Season 0/Series - 03.mkv', options)).toBe('S01E03')
})

test('a file with two numbers is unmapped when the season lacks one of them', () => {
  // Season 1 of the long series has 20 episodes.
  const name = 'Series - 20-21.mkv'

  expect(mapOne(name, { numbering: season(1, true) })).toEqual({
    kind: 'noSuchEpisode',
    seasonNumber: 1,
    episodeNumber: 21,
    seasonOrigin: 'numbering',
  })
})

test.each([
  [45, 'S03E04'],
  [168, 'S09E01'],
  [300, 'S14E35'],
  [366, 'S16E24'],
  [367, 'S17E01'],
])('with the start episode S01E01 the absolute number %i maps to %s', (number, code) => {
  expect(mapOne(`Series - ${number}.mkv`, { numbering: absolute(1, 1, true) })).toBe(code)
  expect(mapOne(`Series - ${number}.mkv`)).toBe(code)
})

test('an absolute number that no episode has leaves the file unmapped with its values', () => {
  expect(mapOne('Series - 380.mkv', { numbering: absolute(1, 1, true) })).toEqual({
    kind: 'noSuchAbsoluteNumber',
    bareNumber: 380,
    startEpisode: { seasonNumber: 1, episodeNumber: 1 },
    absoluteNumber: 380,
  })
})

test.each([
  [1, 'S09E01'],
  [22, 'S09E22'],
  [23, 'S10E01'],
  [199, 'S16E24'],
  [200, 'S17E01'],
])('with the start episode S09E01 the number %i maps to %s', (number, code) => {
  expect(mapOne(`Series - ${number}.mkv`, { numbering: absolute(9, 1, true) })).toBe(code)
})

test('with the start episode S09E01 the number 213 is unmapped', () => {
  expect(mapOne('Series - 213.mkv', { numbering: absolute(9, 1, true) })).toEqual({
    kind: 'noSuchAbsoluteNumber',
    bareNumber: 213,
    startEpisode: { seasonNumber: 9, episodeNumber: 1 },
    absoluteNumber: 380,
  })
})

test('a start episode inside a season counts from that episode', () => {
  const numbering = absolute(17, 8, true)

  expect(mapOne('Series - 01.mkv', { numbering })).toBe('S17E08')
  expect(mapOne('Series - 06.mkv', { numbering })).toBe('S17E13')
  expect(mapOne('Series - 07.mkv', { numbering })).toEqual({
    kind: 'noSuchAbsoluteNumber',
    bareNumber: 7,
    startEpisode: { seasonNumber: 17, episodeNumber: 8 },
    absoluteNumber: 380,
  })
})

test('Absolute numbers that the owner chose use no season folder and no release name', () => {
  expect(mapOne('Season 2/Series - 03.mkv', { numbering: absolute(1, 1, true), releaseSeason: 2 })).toBe('S01E03')
})

test('with Absolute numbers that the owner did not choose, a season folder wins', () => {
  const numbering = absolute(1, 1, false)

  expect(mapOne('Season 2/Series - 03.mkv', { numbering })).toBe('S02E03')
  expect(mapOne('Pack/Series - 03.mkv', { numbering, releaseSeason: 2, sourceSeason: 2 })).toBe('S01E03')
})

test('a start episode that the series does not have leaves every bare number unmapped', () => {
  const result = map(['Series - 01.mkv', 'Series - 05.mkv', 'Series S02E03.mkv'], { numbering: absolute(18, 1, true) })
  const reason = { kind: 'noSuchStartEpisode', startEpisode: { seasonNumber: 18, episodeNumber: 1 } }

  expect(summarize(result)).toEqual({
    'Series - 01.mkv': reason,
    'Series - 05.mkv': reason,
    'Series S02E03.mkv': 'S02E03',
  })
})

test('absolute numbers count through a series without numbers from Sonarr', () => {
  const episodes = createUnnumberedSeries()

  expect(mapOne('Series - 05.mkv', { episodes })).toBe('S01E05')
  expect(mapOne('Series - 14.mkv', { episodes })).toBe('S02E01')
  expect(mapOne('Series - 45.mkv', { episodes })).toBe('S03E20')
  expect(mapOne('Series - 62.mkv', { episodes })).toBe('S04E12')
  expect(mapOne('Series - 63.mkv', { episodes })).toEqual({
    kind: 'noSuchAbsoluteNumber',
    bareNumber: 63,
    startEpisode: { seasonNumber: 1, episodeNumber: 1 },
    absoluteNumber: 63,
  })
})

test('with uneven absolute numbers the first episode with a number wins, and a number that no episode has is unmapped', () => {
  const episodes = createUnevenlyNumberedSeason()

  expect(mapOne('Series - 03.mkv', { episodes })).toBe('S01E03')
  expect(mapOne('Series - 06.mkv', { episodes })).toBe('S01E06')
  expect(mapOne('Series - 05.mkv', { episodes })).toEqual({
    kind: 'noSuchAbsoluteNumber',
    bareNumber: 5,
    startEpisode: { seasonNumber: 1, episodeNumber: 1 },
    absoluteNumber: 5,
  })
})

test('with uneven absolute numbers a start episode counts from its own absolute number', () => {
  const episodes = createUnevenlyNumberedSeason()
  // S01E05 has the absolute number 4.
  const numbering = absolute(1, 5, true)

  expect(mapOne('Series - 01.mkv', { episodes, numbering })).toBe('S01E05')
  expect(mapOne('Series - 03.mkv', { episodes, numbering })).toBe('S01E06')
  expect(mapOne('Series - 02.mkv', { episodes, numbering })).toEqual({
    kind: 'noSuchAbsoluteNumber',
    bareNumber: 2,
    startEpisode: { seasonNumber: 1, episodeNumber: 5 },
    absoluteNumber: 5,
  })
})

test('no bare number maps to a special', () => {
  const episodes = [createEpisode(0, 1, { absoluteEpisodeNumber: 1 }), createEpisode(1, 1), createEpisode(1, 2)]

  expect(mapOne('Series - 01.mkv', { episodes })).toBe('S01E01')
  expect(mapOne('Series - 03.mkv', { episodes })).toEqual({
    kind: 'noSuchAbsoluteNumber',
    bareNumber: 3,
    startEpisode: { seasonNumber: 1, episodeNumber: 1 },
    absoluteNumber: 3,
  })
})

test('a bare number in a series without episodes is unmapped', () => {
  expect(mapOne('Series - 01.mkv', { episodes: [] })).toEqual({
    kind: 'noSuchStartEpisode',
    startEpisode: { seasonNumber: 1, episodeNumber: 1 },
  })
})

test('several absolute numbers in one file map from the lowest to the highest episode', () => {
  const result = map(['a - 20-21.mkv', 'b - 45-46.mkv'], {
    sonarrReadings: {
      'a - 20-21.mkv': sonarrReading({ absoluteEpisodeNumbers: [21, 20] }),
      'b - 45-46.mkv': sonarrReading({ absoluteEpisodeNumbers: [45, 46] }),
    },
  })

  expect(summarize(result)).toEqual({ 'a - 20-21.mkv': 'S01E20-S02E01', 'b - 45-46.mkv': 'S03E04-E05' })
  expect(result.files[0]?.video?.bareNumbers).toEqual([20, 21])
})

test('several numbers with a season map to the episodes of that season', () => {
  expect(mapOne('Series - 05-06.mkv', { numbering: season(3, true) })).toBe('S03E05-E06')
})

test('the reader of the service gives both numbers of a range when Sonarr reads nothing', () => {
  expect(mapOne('Bleach - 045-046.mkv')).toBe('S03E04-E05')
})

test('a file with several absolute numbers is unmapped when one of them does not resolve', () => {
  expect(mapOne('Series - 379-380.mkv')).toEqual({
    kind: 'noSuchAbsoluteNumber',
    bareNumber: 380,
    startEpisode: { seasonNumber: 1, episodeNumber: 1 },
    absoluteNumber: 380,
  })
})

test('a file with a version suffix is a second version when the torrent holds a first version with the same link', () => {
  const result = map(['Pack/Dandadan - 09v2.mkv', 'Pack/Dandadan - 09.mkv', 'Pack/Dandadan - 10v2.mkv'], {
    seriesTitles: ['Dandadan'],
  })

  expect(result.files.map((file) => [file.name, file.video?.kind, file.video?.firstVersionPath, file.video?.version])).toEqual([
    ['Pack/Dandadan - 09.mkv', 'episodeFile', null, null],
    ['Pack/Dandadan - 09v2.mkv', 'secondVersion', 'Pack/Dandadan - 09.mkv', 2],
    ['Pack/Dandadan - 10v2.mkv', 'episodeFile', null, 2],
  ])
  expect(summarize(result)['Pack/Dandadan - 09v2.mkv']).toBe('S01E09')
})

test('the first version of the same folder wins, and after that the first in name order', () => {
  const inAnotherFolder = map(['Pack/v2/Dandadan - 09v2.mkv', 'Pack/b/Dandadan - 09.mkv', 'Pack/a/Dandadan - 09.mkv'], {
    seriesTitles: ['Dandadan'],
  })
  const inTheSameFolder = map(['Pack/b/Dandadan - 09v2.mkv', 'Pack/b/Dandadan - 09.mkv', 'Pack/a/Dandadan - 09.mkv'], {
    seriesTitles: ['Dandadan'],
  })

  expect(inAnotherFolder.files.find((file) => file.video?.kind === 'secondVersion')?.video?.firstVersionPath).toBe(
    'Pack/a/Dandadan - 09.mkv',
  )
  expect(inTheSameFolder.files.find((file) => file.video?.kind === 'secondVersion')?.video?.firstVersionPath).toBe(
    'Pack/b/Dandadan - 09.mkv',
  )
})

test('a link through an absolute number or through a season of the numbering comes through the numbering', () => {
  const throughNumbering = (name: string, options: Options) =>
    map([name], options).files[0]?.video?.isLinkedThroughNumbering

  expect(throughNumbering('Series - 03.mkv', {})).toBe(true)
  expect(throughNumbering('Series - 03.mkv', { numbering: season(2, true) })).toBe(true)
  expect(throughNumbering('Series - 03.mkv', { releaseSeason: 2 })).toBe(true)
  expect(throughNumbering('Series - 03.mkv', { sourceSeason: 2 })).toBe(true)
  expect(throughNumbering('Series S02E03.mkv', { numbering: season(2, true) })).toBe(false)
})

test('a link whose season a word or a folder names does not come through the numbering', () => {
  const read = (name: string, numbering: Numbering) => {
    const video = map([name], { numbering }).files[0]?.video
    return [formatEpisodeCode(video?.episodes ?? [], createLongSeries()), video?.isLinkedThroughNumbering, video?.nameSeason]
  }

  expect(read('Season 3/Series - 01.mkv', season(2, false))).toEqual(['S03E01', false, 3])
  expect(read('Season 2/Series - 01.mkv', season(2, true))).toEqual(['S02E01', false, 2])
  expect(read('Season 3/Series - 01.mkv', season(2, true))).toEqual(['S02E01', true, 3])
  expect(read('Series Season 3 - 01.mkv', season(2, true))).toEqual(['S02E01', true, 3])
  expect(read('Season 2/Series - 01.mkv', absolute(1, 1, true))).toEqual(['S01E01', true, 2])
})

test('Automatic names the origin folder when a word or a folder gave a season to a bare number', () => {
  expect(map(['Season 2/Series - 03.mkv'], { releaseSeason: 5 }).automatic?.origin).toBe('folder')
  expect(map(['Series Season 2 - 03.mkv'], { sourceSeason: 5 }).automatic?.origin).toBe('folder')
})

test('Automatic names the origins release name, source and no season found in this sequence', () => {
  const names = ['Series - 03.mkv', 'Season 2/Series S02E04.mkv']

  expect(map(names, { releaseSeason: 2, sourceSeason: 5 }).automatic).toEqual({
    origin: 'releaseName',
    numbering: { kind: 'season', seasonNumber: 2, isChosenByOwner: false },
  })
  expect(map(names, { sourceSeason: 5 }).automatic).toEqual({
    origin: 'source',
    numbering: { kind: 'season', seasonNumber: 5, isChosenByOwner: false },
  })
  expect(map(names).automatic).toEqual({
    origin: 'noSeasonFound',
    numbering: { kind: 'absolute', startEpisode: { seasonNumber: 1, episodeNumber: 1 }, isChosenByOwner: false },
  })
})

test('Automatic names its numbering also when no file has a bare number, and from the release name next to a folder', () => {
  expect(map(['Series S02E04.mkv'], { releaseSeason: 2 }).automatic?.numbering).toEqual({
    kind: 'season',
    seasonNumber: 2,
    isChosenByOwner: false,
  })
  expect(map(['Season 3/Series - 03.mkv'], { releaseSeason: 2 }).automatic).toEqual({
    origin: 'folder',
    numbering: { kind: 'season', seasonNumber: 2, isChosenByOwner: false },
  })
})

test('a numbering that is not Automatic reports no origin', () => {
  expect(map(['Series - 03.mkv'], { numbering: season(2, true) }).automatic).toBeNull()
  expect(map(['Series - 03.mkv'], { numbering: absolute(1, 1, false) }).automatic).toBeNull()
})

test('a stored link made by hand wins over every rule and never comes through the numbering', () => {
  const linksMadeByHand = [{ path: 'Season 2/Series - 03.mkv', code: 'S05E07' }]

  for (const numbering of [AUTOMATIC, season(9, true), absolute(9, 1, true)]) {
    const video = map(['Pack/Season 2/Series - 03.mkv'], { numbering, linksMadeByHand }).files[0]?.video

    expect(formatEpisodeCode(video?.episodes ?? [], createLongSeries())).toBe('S05E07')
    expect(video?.reading).toEqual({ way: 'linkMadeByHand' })
    expect(video?.isLinkedThroughNumbering).toBe(false)
  }
})

test('the stored path of a torrent with one file is the file name', () => {
  const linksMadeByHand = [{ path: 'Series - 03.mkv', code: 'S05E07' }]

  expect(mapOne('Series - 03.mkv', { linksMadeByHand })).toBe('S05E07')
  expect(mapOne('Pack/Series - 03.mkv', { linksMadeByHand })).toBe('S05E07')
  expect(mapOne('Pack/Season 1/Series - 03.mkv', { linksMadeByHand })).toBe('S01E03')
})

test('a stored link gives an extra a link, and the file counts as an episode file', () => {
  const video = map(['Pack/Extras/Series - 03.mkv'], { linksMadeByHand: [{ path: 'Extras/Series - 03.mkv', code: 'S00E02' }] })
    .files[0]?.video

  expect([video?.kind, video?.extraCause, video?.episodes.map((episode) => episode.id)]).toEqual(['episodeFile', null, [2]])
})

test('a stored entry with an empty code gives no link and no reason', () => {
  const video = map(['Pack/Series - 03.mkv'], { linksMadeByHand: [{ path: 'Series - 03.mkv', code: '' }] }).files[0]?.video

  expect([video?.episodes, video?.reading, video?.reason]).toEqual([[], { way: 'linkRemovedByHand' }, null])
})

test('a stored code with an episode that the series no longer has gives no link', () => {
  const video = map(['Pack/Series - 03.mkv'], { linksMadeByHand: [{ path: 'Series - 03.mkv', code: 'S18E01-E02' }] })
    .files[0]?.video

  expect([video?.episodes, video?.reading, video?.reason]).toEqual([
    [],
    { way: 'linkMadeByHand' },
    { kind: 'noSuchEpisode', seasonNumber: 18, episodeNumber: 1, seasonOrigin: 'code' },
  ])
})

test.each(['S02E05-E03', 'abc'])('the stored code %s that names no episodes gives no link and a reason', (code) => {
  const video = map(['Pack/Series - 03.mkv'], { linksMadeByHand: [{ path: 'Series - 03.mkv', code }] }).files[0]?.video

  expect([video?.episodes, video?.reading, video?.reason]).toEqual([[], { way: 'linkMadeByHand' }, { kind: 'noNumber' }])
})

test('a Season N word of the file name wins over a season folder', () => {
  const video = map(['Season 2/Series Season 3 - 03.mkv']).files[0]?.video

  expect(video?.reading).toEqual({ way: 'bareNumberWithSeason', seasonNumber: 3, seasonOrigin: 'word' })
  expect(video?.episodes.map((episode) => episode.id)).toEqual([3003])
  expect(video?.nameSeason).toBe(3)
})

test('a link does not come through the numbering when the folder names its season and the word names another', () => {
  const video = map(['Season 2/Series Season 3 - 03.mkv'], { numbering: season(2, true) }).files[0]?.video

  expect(video?.episodes.map((episode) => episode.id)).toEqual([2003])
  expect(video?.isLinkedThroughNumbering).toBe(false)
})

test.each([
  ['a missing reading', undefined],
  ['a reading that is null', null],
  ['an empty reading', {}],
  ['a reading with empty lists', sonarrReading({})],
  ['a reading with the absolute number 0', sonarrReading({ absoluteEpisodeNumbers: [0] })],
])('with %s the reader of the service gives the bare number', (_description, reading) => {
  const name = '[Group] Bleach - 045 [BD 1080p].mkv'

  expect(mapOne(name, { sonarrReadings: { [name]: reading } })).toBe('S03E04')
})

test('a numbering Season 0 counts as no season', () => {
  expect(mapOne('Series - 03.mkv', { numbering: season(0, true) })).toBe('S01E03')
  expect(mapOne('Series - 03.mkv', { numbering: season(0, false) })).toBe('S01E03')
})

test("Sonarr's special flag makes an extra, also of a name with an explicit code", () => {
  const name = 'Series S01E03.mkv'

  expect(mapOne(name, { sonarrReadings: { [name]: sonarrReading({ special: true }) } })).toBe('extra: specialFlag')
})

test('a code that starts with a special and ends in another season maps to the special alone', () => {
  expect(mapOne('Series S00E02-S01E01.mkv')).toBe('S00E02')
})

test('a link with three episodes holds them in series order', () => {
  const name = 'Series - 045-047.mkv'
  const video = map([name], { sonarrReadings: { [name]: sonarrReading({ absoluteEpisodeNumbers: [47, 45] }) } })
    .files[0]?.video

  expect(video?.bareNumbers).toEqual([45, 47])
  expect(video?.episodes.map((episode) => episode.id)).toEqual([3004, 3005, 3006])
})

test('with a season, every number of a range must be an episode of the season', () => {
  const episodes = [createEpisode(2, 3), createEpisode(2, 5), createEpisode(2, 6)]

  expect(mapOne('Series - 05-06.mkv', { episodes, numbering: season(2, true) })).toBe('S02E05-E06')
  expect(mapOne('Series - 03-05.mkv', { episodes, numbering: season(2, true) })).toEqual({
    kind: 'noSuchEpisode',
    seasonNumber: 2,
    episodeNumber: 4,
    seasonOrigin: 'numbering',
  })
})

// AniDB 990215 is the fourth part of TVDB season 17 of Bleach, with the episode offset 40. Season 17 has 50 episodes.
const KASHIN_TAN = getAnimeSeasons(FIXTURE_LISTS, TVDB_IDS.bleach).find((season) => season.anidbId === 990215)!

function mapAnime(name: string, options: Options = {}) {
  return mapOne(name, { animeSeason: KASHIN_TAN, episodes: BLEACH_PREVIEW.episodes, ...options })
}

test('with an anime season, a bare number and a code of another season are episodes of the anime season', () => {
  expect(mapAnime('Bleach - 01.mkv')).toBe('S17E41')
  expect(mapAnime('Bleach S04E02.mkv')).toBe('S17E42')
  expect(mapAnime('Bleach S04E01-E02.mkv')).toBe('S17E41-E42')
  const [file] = map(['Bleach - 01.mkv'], { animeSeason: KASHIN_TAN, episodes: BLEACH_PREVIEW.episodes }).files
  expect(file!.video).toMatchObject({ reading: { way: 'idLists' }, isLinkedThroughNumbering: false })
})

test('with an anime season, a code of its TVDB season and a code of season 0 keep their reading', () => {
  expect(mapAnime('Bleach S17E45.mkv')).toBe('S17E45')
  expect(mapAnime('Bleach S00E02.mkv')).toBe('S00E02')
})

test('with an anime season, a number that gives no Sonarr episode leaves the file without a link', () => {
  const reason = { kind: 'noSuchEpisode', seasonNumber: 17, episodeNumber: 51, seasonOrigin: 'code' }

  expect(mapAnime('Bleach - 11.mkv')).toEqual(reason)
})

// AniDB 990211 is the first Bleach series, which the id lists map to the absolute TVDB numbering.
const BLEACH_ABSOLUTE = getAnimeSeasons(FIXTURE_LISTS, TVDB_IDS.bleach).find((season) => season.anidbId === 990211)!

test('with an anime season, the codes of a pack of several seasons keep their reading', () => {
  const names = ['Bleach S01-S16/Bleach S02E05.mkv', 'Bleach S01-S16/Bleach S03E05.mkv']

  for (const animeSeason of [BLEACH_ABSOLUTE, KASHIN_TAN]) {
    const result = map(names, { animeSeason, episodes: BLEACH_PREVIEW.episodes, torrentName: 'Bleach S01-S16' })
    expect(Object.values(summarize(result, BLEACH_PREVIEW.episodes))).toEqual(['S02E05', 'S03E05'])
  }
})

test('with an absolute anime season, a code keeps its reading', () => {
  expect(mapAnime('Bleach S02E05.mkv', { animeSeason: BLEACH_ABSOLUTE })).toBe('S02E05')
})

test('with an absolute anime season and an offset, a missing episode names its absolute number', () => {
  const animeSeason = { ...BLEACH_ABSOLUTE, episodeOffset: 400, mappings: [] }

  expect(mapAnime('Bleach - 20.mkv', { animeSeason })).toEqual({
    kind: 'noSuchAbsoluteNumber',
    bareNumber: 420,
    startEpisode: { seasonNumber: 1, episodeNumber: 1 },
    absoluteNumber: 420,
  })
})

test('under Automatic, the numbering of an anime season is its TVDB season, from the id lists', () => {
  const options = { episodes: BLEACH_PREVIEW.episodes, releaseSeason: 4 }

  expect(map(['Bleach - 01.mkv'], { ...options, animeSeason: KASHIN_TAN }).automatic).toEqual({
    origin: 'idLists',
    numbering: season(17, false),
  })
  expect(map(['Bleach - 01.mkv'], { ...options, animeSeason: BLEACH_ABSOLUTE }).automatic).toEqual({
    origin: 'idLists',
    numbering: absolute(1, 1, false),
  })
})

test('a numbering that the owner chose wins over the anime season, and a default numbering does not', () => {
  expect(mapAnime('Bleach - 01.mkv', { numbering: season(17, true) })).toBe('S17E01')
  expect(mapAnime('Bleach - 01.mkv', { numbering: season(17, false) })).toBe('S17E41')
})

test('the top folder that has the name of the torrent gives no season to a bare number', () => {
  const options = { torrentName: 'Season 2', releaseSeason: 3 }

  expect(mapOne('Season 2/Series - 03.mkv', options)).toBe('S03E03')
  expect(mapOne('Season 2/Series - 03.mkv', { ...options, torrentName: 'Pack' })).toBe('S02E03')
})
