import { expect, test } from 'bun:test'
import { isVideo, readFileName } from './file-names'

const NOTHING = {
  explicitCode: null,
  bareNumbers: [],
  wordSeason: null,
  folderSeason: null,
  version: null,
  extraCause: null,
}

function read(path: string, seriesTitles: string[] = ['Series']) {
  return readFileName(path, seriesTitles)
}

function at(seasonNumber: number, episodeNumber: number) {
  return { seasonNumber, episodeNumber }
}

test.each([
  ['Series S02E03.mkv', { first: at(2, 3), last: at(2, 3) }],
  ['Series s02e03.mkv', { first: at(2, 3), last: at(2, 3) }],
  ['Series S01E01-E02.mkv', { first: at(1, 1), last: at(1, 2) }],
  ['Series s01e01-e02.mkv', { first: at(1, 1), last: at(1, 2) }],
  ['Series S02E03-04.mkv', { first: at(2, 3), last: at(2, 4) }],
  ['Series s02e03-04.mkv', { first: at(2, 3), last: at(2, 4) }],
  ['Series S02E03E04.mkv', { first: at(2, 3), last: at(2, 4) }],
  ['Series s02e03e04.mkv', { first: at(2, 3), last: at(2, 4) }],
  ['Series.S01E01E02E03.1080p.mkv', { first: at(1, 1), last: at(1, 3) }],
  ['Series S01E20-S02E01.mkv', { first: at(1, 20), last: at(2, 1) }],
  ['Series s01e20-s02e01.mkv', { first: at(1, 20), last: at(2, 1) }],
  ['Series 2x08.mkv', { first: at(2, 8), last: at(2, 8) }],
  ['Series 2X08.mkv', { first: at(2, 8), last: at(2, 8) }],
  ['Yani Neko S1 - 09.mkv', { first: at(1, 9), last: at(1, 9) }],
  ['Yani Neko s1 - 09.mkv', { first: at(1, 9), last: at(1, 9) }],
  ['Series S2 - 01-02.mkv', { first: at(2, 1), last: at(2, 2) }],
  ['[Group] Series [S02E03][1080p].mkv', { first: at(2, 3), last: at(2, 3) }],
  ['Series.S02E03.1080p.WEB-DL.DDP5.1.H.264-GROUP.mkv', { first: at(2, 3), last: at(2, 3) }],
  ['Series S02E03-1080p.mkv', { first: at(2, 3), last: at(2, 3) }],
  ['[SonicMaster] Series S3EP01 (BDRemux 1920x1080 AVC).mkv', { first: at(3, 1), last: at(3, 1) }],
  ['Series S3EP01-EP02.mkv', { first: at(3, 1), last: at(3, 2) }],
])('the name %s has an explicit code with its seasons and numbers', (path, explicitCode) => {
  expect(read(path)).toEqual({ ...NOTHING, explicitCode })
})

test('a second part that does not come after the first part is not read', () => {
  expect(read('Series S02E05-E03.mkv').explicitCode).toEqual({ first: at(2, 5), last: at(2, 5) })
})

test('the letter S at the end of a word is no season mark', () => {
  expect(read('News - 05.mkv')).toEqual({ ...NOTHING, bareNumbers: [5] })
  expect(read('News2 - 05.mkv')).toEqual({ ...NOTHING, bareNumbers: [5] })
})

test('a width and a height joined by the letter x are no explicit code', () => {
  expect(read('Series - 03 1920x1080.mkv')).toEqual({ ...NOTHING, bareNumbers: [3] })
  expect(read('[Group] Series - 05 [DVD 16x9 x264].mkv')).toEqual({ ...NOTHING, bareNumbers: [5] })
})

test('the form 2x03 inside the series title is no explicit code', () => {
  expect(read('3x3 Lanterns - 01.mkv', ['3x3 Lanterns'])).toEqual({ ...NOTHING, bareNumbers: [1] })
})

test('a Season N word in the file name is no explicit code and gives the season for the bare number', () => {
  expect(read('Series Season 2 - 05.mkv')).toEqual({ ...NOTHING, bareNumbers: [5], wordSeason: 2 })
  expect(read('Series SEASON 02 - 05.mkv')).toEqual({ ...NOTHING, bareNumbers: [5], wordSeason: 2 })
})

test('a Season N word that is also a part of an alternate title still gives the season', () => {
  const reading = read('Series Season 2 - 05.mkv', ['Series', 'Series Season 2'])

  expect(reading).toEqual({ ...NOTHING, bareNumbers: [5], wordSeason: 2 })
})

test('the word form 2nd Season gives the season, and the number after it is the episode number', () => {
  expect(read('Series 2nd Season 05.mkv')).toEqual({ ...NOTHING, bareNumbers: [5], wordSeason: 2 })
  expect(read('Series 3rd Season - 11.mkv')).toEqual({ ...NOTHING, bareNumbers: [11], wordSeason: 3 })
})

test.each(['Season 2', 'Season 02', 'season 2', 'S2', 'S02', 's02'])(
  'a folder named %s gives season 2 to the files below it at any depth',
  (folder) => {
    expect(read(`Pack/${folder}/Series - 05.mkv`)).toEqual({ ...NOTHING, bareNumbers: [5], folderSeason: 2 })
    expect(read(`Pack/${folder}/Video/Series - 05.mkv`)).toEqual({ ...NOTHING, bareNumbers: [5], folderSeason: 2 })
  },
)

test('the nearest season folder on the path counts', () => {
  expect(read('Season 1/Season 3/Series - 05.mkv').folderSeason).toBe(3)
  expect(read('Season 3/Season 1/Series - 05.mkv').folderSeason).toBe(1)
})

test('the top folder that has the name of the torrent is no season folder', () => {
  expect(readFileName('S02/Series - 05.mkv', ['Series'], 'S02').folderSeason).toBeNull()
  expect(readFileName('S02/Season 3/Series - 05.mkv', ['Series'], 'S02').folderSeason).toBe(3)
  expect(readFileName('Pack/S02/Series - 05.mkv', ['Series'], 'S02').folderSeason).toBe(2)
})

test('a folder whose name only contains a season is no season folder', () => {
  expect(read('Series Season 2 [1080p]/Series - 05.mkv').folderSeason).toBeNull()
})

test('a folder for season 0 gives no season', () => {
  expect(read('Season 0/Series - 05.mkv').folderSeason).toBeNull()
})

test('a Season 0 word gives no season', () => {
  expect(read('Series Season 0 - 05.mkv').wordSeason).toBeNull()
})

test.each([
  ['[Group] Bleach - 045 [BD 1080p].mkv', [45]],
  ['Bleach 045.mkv', [45]],
  ['Bleach.145.mkv', [145]],
  ['Series.145', [145]],
  ['Series - 03 WEB-DL 1080p H.264 AAC2.0.mkv', [3]],
  ['Dandadan - 03 WEB-DL 1080p H.264 AAC2.0.mkv', [3]],
  ['Series - 03 DDP5.1.mkv', [3]],
  ['Series - 03 - Part 2.mkv', [3]],
  ['Dandadan - 03 - Part 2.mkv', [3]],
  ['Series.Part.2.07.mkv', [7]],
  ['Series - Part 2 - 07.mkv', [7]],
  ['Series 05 Part 2.mkv', [5]],
  ['Series.07.Part.2.mkv', [7]],
  ['Series.Part.2.1.mkv', [1]],
  ['Series 03 Hi10P x265 10bit.mkv', [3]],
  ['Series - 03 Hi10P.mkv', [3]],
  ['Series - 03 x265.mkv', [3]],
  ['Series - 03 10bit.mkv', [3]],
  ['Series 07 1080p 10-bit x265.mkv', [7]],
  ['Series.05.1080p.WEB-DL.AC-3.H.264-GRP.mkv', [5]],
  ['Series 05 H-264.mkv', [5]],
  ['Series 03 480p.mkv', [3]],
  ['Series 03 720p.mkv', [3]],
  ['Series 03 1080p.mkv', [3]],
  ['Series 03 2160p.mkv', [3]],
  ['Series.07.1080p.WEB.H.264.AAC2.0.mkv', [7]],
  ['Series.07.DDP.5.1.mkv', [7]],
  ['Series - 03 720.mkv', [3]],
  ['Series (2024) - 03.mkv', [3]],
  ['Series {tvdb-12345} - 03.mkv', [3]],
  ['Series_-_03_[1080p].mkv', [3]],
  ['Series - Episode 03.mkv', [3]],
  ['Series EP03.mkv', [3]],
  ['Series E03.mkv', [3]],
  ['Series-03.mkv', [3]],
  ['Series - 1899.mkv', [1899]],
])('the name %s gives the bare number %p', (path, bareNumbers) => {
  expect(read(path)).toEqual({ ...NOTHING, bareNumbers })
})

test.each([
  ['Series - 01-02.mkv', [1, 2]],
  ['Bleach - 045-046.mkv', [45, 46]],
  ['Series - 01-03.mkv', [1, 2, 3]],
  ['Series 11-12.mkv', [11, 12]],
])('two numbers joined by a hyphen are a range: %s', (path, bareNumbers) => {
  expect(read(path)).toEqual({ ...NOTHING, bareNumbers })
})

test.each([
  'Bleach - 000.mkv',
  'Series 2024.mkv',
  'Series - 1900.mkv',
  'Series.mkv',
  'Series [1080p].mkv',
  'Series 1080.mkv',
  'Series - Part 2.mkv',
])('the name %s gives no number', (path) => {
  expect(read(path)).toEqual(NOTHING)
})

test('a number of the series title is never the episode number', () => {
  const titles = ['Kaijuu 8-gou', 'Beast No. 8']

  expect(read('Kaijuu 8-gou - 05.mkv', titles)).toEqual({ ...NOTHING, bareNumbers: [5] })
  expect(read('Kaijuu 8-gou [1080p].mkv', titles)).toEqual(NOTHING)
  expect(read('[Group] Beast No.8 - 05 [1080p].mkv', titles)).toEqual({ ...NOTHING, bareNumbers: [5] })
  expect(read('kaijuu.8-gou.05.mkv', titles)).toEqual({ ...NOTHING, bareNumbers: [5] })
})

test('a series whose title is a number keeps the episode with the same number', () => {
  expect(read('404 - 05.mkv', ['404'])).toEqual({ ...NOTHING, bareNumbers: [5] })
  expect(read('404 - 404.mkv', ['404'])).toEqual({ ...NOTHING, bareNumbers: [404] })
})

test('a title that starts with another title of the series is removed as a whole', () => {
  expect(read('Bleach 2.mkv', ['Bleach', 'Bleach 2'])).toEqual(NOTHING)
})

test.each([
  'Dandadan - 09v2.mkv',
  'Series - 09 [v2].mkv',
  'Series - 09 (v2).mkv',
  'Series - 09_v2.mkv',
  'Series - 09V2.mkv',
])('a version suffix does not change the number: %s', (path) => {
  expect(read(path)).toEqual({ ...NOTHING, bareNumbers: [9], version: 2 })
})

test('a version suffix is read next to an explicit code', () => {
  expect(read('Series S02E03v3.mkv')).toEqual({
    ...NOTHING,
    explicitCode: { first: at(2, 3), last: at(2, 3) },
    version: 3,
  })
})

test('the letter v with the digit 1 or with two digits is no version suffix', () => {
  expect(read('Series - 09v1.mkv').version).toBeNull()
  expect(read('Series - 09v12.mkv').version).toBeNull()
})

test.each([
  'Bleach - NCOP1.mkv',
  'Series - NCED.mkv',
  'series - ncop.mkv',
  'sample.mkv',
  'Series - Trailer.mkv',
  'Series - NC OP.mkv',
  'Series - Creditless.mkv',
])('a list word in a name without an episode number makes an extra: %s', (path) => {
  expect(read(path)).toEqual({ ...NOTHING, extraCause: 'word' })
})

test.each([
  'Series - PV 2.mkv',
  'Series - Preview 05.mkv',
  'Series - OP 01.mkv',
  'Series - NC ED 2.mkv',
  'Series - NCED S01E03.mkv',
])('a list word before the episode number or before the explicit code makes an extra: %s', (path) => {
  expect(read(path)).toEqual({ ...NOTHING, extraCause: 'word' })
})

test.each([
  ['Series - 05 - The Preview.mkv', { bareNumbers: [5] }],
  ['Series - 07 - Special Training.mkv', { bareNumbers: [7] }],
  ['Series - 05 - The ED.mkv', { bareNumbers: [5] }],
  ['Series.S02E10.The.Menu.mkv', { explicitCode: { first: at(2, 10), last: at(2, 10) } }],
  ['Severance.S02E10.The.Menu.1080p.WEB.mkv', { explicitCode: { first: at(2, 10), last: at(2, 10) } }],
  ['Severance.S02E08.Free.Samples.1080p.WEB.mkv', { explicitCode: { first: at(2, 8), last: at(2, 8) } }],
])('a list word after the number or after the code belongs to the episode title: %s', (path, reading) => {
  expect(read(path)).toEqual({ ...NOTHING, ...reading })
})

test('the letters of a list word inside a longer word make no extra', () => {
  expect(read('Edge of Opus - 03.mkv', [])).toEqual({ ...NOTHING, bareNumbers: [3] })
  expect(read('Menus and Extrasensory Edits - 03.mkv', [])).toEqual({ ...NOTHING, bareNumbers: [3] })
})

test.each(['Series - 01 [1080p] sample.mkv', 'Bleach S1 - 02 sample.mkv', 'Series.S02E03.1080p.SAMPLE.mkv'])(
  'the word sample as the last word makes an extra, also after a number or a code: %s',
  (path) => {
    expect(read(path)).toEqual({ ...NOTHING, extraCause: 'word' })
  },
)

test('the word sample before another word of the episode title makes no extra', () => {
  expect(read('Series - 04 - Sample Size.mkv')).toEqual({ ...NOTHING, bareNumbers: [4] })
})

test('a list word inside brackets or inside the series title makes no extra', () => {
  expect(read('Series - 03 [Menu].mkv')).toEqual({ ...NOTHING, bareNumbers: [3] })
  expect(read('Bonus Track - 03.mkv', ['Bonus Track'])).toEqual({ ...NOTHING, bareNumbers: [3] })
})

test.each(['Sample', 'Samples', 'Extra', 'Extras', 'Bonus', 'NC', 'extras', 'BONUS'])(
  'a file in a folder named %s is an extra',
  (folder) => {
    expect(read(`Pack/${folder}/Series - 03.mkv`)).toEqual({ ...NOTHING, extraCause: 'folderName' })
  },
)

test('a folder named Menu makes no extra', () => {
  expect(read('Pack/Menu/Series - 03.mkv')).toEqual({ ...NOTHING, bareNumbers: [3] })
})

test('a decimal number at the place of the episode number makes an extra', () => {
  expect(read('Bleach - 12.5.mkv')).toEqual({ ...NOTHING, extraCause: 'decimalNumber' })
  expect(read('[Group] Bleach 12.5 [1080p].mkv')).toEqual({ ...NOTHING, extraCause: 'decimalNumber' })
})

test('a decimal number directly after an explicit code makes an extra', () => {
  expect(read('[Group] Series S2 - 12.5 (1080p).mkv')).toEqual({ ...NOTHING, extraCause: 'decimalNumber' })
  expect(read('Series S02E12.5 [1080p].mkv')).toEqual({ ...NOTHING, extraCause: 'decimalNumber' })
})

test('a point between the words of a name makes no decimal number', () => {
  expect(read('Series.Part.2.07.mkv')).toEqual({ ...NOTHING, bareNumbers: [7] })
  expect(read('Series.S02E12.1080p.mkv').extraCause).toBeNull()
})

test('an extra has no number, although its title holds one', () => {
  expect(read('Kaijuu 8-gou - NCOP [1080p].mkv', ['Kaijuu 8-gou'])).toEqual({ ...NOTHING, extraCause: 'word' })
})

test('the name of a file that is no video is read in the same way', () => {
  expect(read('Series - 03.rus.ass')).toEqual({ ...NOTHING, bareNumbers: [3] })
  expect(read('Subs/Season 2/Series - 03.ass')).toEqual({ ...NOTHING, bareNumbers: [3], folderSeason: 2 })
})

test.each(['mkv', 'mp4', 'avi', 'm4v', 'ts', 'webm', 'wmv'])('a name with the extension %s is a video', (extension) => {
  expect(isVideo(`Pack/Series - 03.${extension}`)).toBe(true)
  expect(isVideo(`Pack/Series - 03.${extension.toUpperCase()}`)).toBe(true)
})

test.each(['Series - 03.m2ts', 'Series - 03.mov', 'Series - 03.ass', 'Series - 03', 'mkv', 'Series.mkv/readme'])(
  'the name %s is no video',
  (path) => {
    expect(isVideo(path)).toBe(false)
  },
)
