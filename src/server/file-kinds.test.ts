import { expect, test } from 'bun:test'
import { getFileKinds } from './file-kinds'

const MEGABYTE = 1048576
const GIGABYTE = 1073741824

/** Each file of the result as its name and its kind. A sidecar file has the name of its video in place of the kind. */
function getKinds(files: { name: string; size: number }[], seriesTitles: string[]) {
  const kinds = getFileKinds(files, seriesTitles)
  return kinds.map((file) => [file.name, file.kind === 'sidecar' ? file.videoName : file.kind])
}

/** The kinds of the files that are no video, for files of the series 'Series' with a small size. */
function getKindsWithoutVideos(names: string[]) {
  const files = names.map((name) => ({ name, size: 1000 }))
  return getKinds(files, ['Series']).filter(([, kind]) => kind !== 'video')
}

test('every file that is not a video belongs to the video whose base name starts its name', () => {
  const names = ['Series - 03.mkv', 'Series - 03.rus.ass', 'Series - 03.nfo', 'Series - 03.mka']

  expect(getKindsWithoutVideos(names)).toEqual([
    ['Series - 03.rus.ass', 'Series - 03.mkv'],
    ['Series - 03.nfo', 'Series - 03.mkv'],
    ['Series - 03.mka', 'Series - 03.mkv'],
  ])
})

test('a base name is no prefix when a digit or a letter follows it', () => {
  const names = ['Series - 1.mkv', 'Series - 10.mkv', 'Series - 10.rus.ass', 'Series - 1a.ass', 'Series - 1.ass']

  expect(getKindsWithoutVideos(names)).toEqual([
    ['Series - 10.rus.ass', 'Series - 10.mkv'],
    ['Series - 1a.ass', 'shared'],
    ['Series - 1.ass', 'Series - 1.mkv'],
  ])
})

test('the longest base name wins', () => {
  const names = ['Series - 03.mkv', 'Series - 03 [1080p].mkv', 'Series - 03 [1080p].ass', 'Series - 03 [720p].ass']

  expect(getKindsWithoutVideos(names)).toEqual([
    ['Series - 03 [1080p].ass', 'Series - 03 [1080p].mkv'],
    ['Series - 03 [720p].ass', 'Series - 03.mkv'],
  ])
})

test('the video can lie in another folder, and the letter case does not count', () => {
  const names = ['Show/Series - 03.mkv', 'Show/Subs/Rus/SERIES - 03.ASS', 'Show/Series - 03.nfo']

  expect(getKindsWithoutVideos(names)).toEqual([
    ['Show/Subs/Rus/SERIES - 03.ASS', 'Show/Series - 03.mkv'],
    ['Show/Series - 03.nfo', 'Show/Series - 03.mkv'],
  ])
})

test('of two videos with one base name the one in the folder of the file wins, then the first in name order', () => {
  const names = [
    'Show/1080p/Series - 03.mkv',
    'Show/720p/Series - 03.mkv',
    'Show/1080p/Series - 03.ass',
    'Show/Subs/Series - 03.ass',
  ]

  expect(getKindsWithoutVideos(names)).toEqual([
    ['Show/1080p/Series - 03.ass', 'Show/1080p/Series - 03.mkv'],
    // Both videos are equally far from the folder Subs. In name order 720 comes before 1080.
    ['Show/Subs/Series - 03.ass', 'Show/720p/Series - 03.mkv'],
  ])
})

test('of two videos with one base name in two season folders the one in the nearest folder wins', () => {
  const names = [
    'Show/Season 1/Series - 01.mkv',
    'Show/Season 2/Series - 01.mkv',
    'Show/Season 2/Subs/Series - 01.ass',
  ]

  expect(getKindsWithoutVideos(names)).toEqual([
    ['Show/Season 2/Subs/Series - 01.ass', 'Show/Season 2/Series - 01.mkv'],
  ])
})

test('without a fitting base name a file belongs to the one video of its folder with the same read number', () => {
  const names = ['Show/Series - 03 [1080p].mkv', 'Show/Series - 04 [1080p].mkv', 'Show/[Subs] Series 03.ass']

  expect(getKindsWithoutVideos(names)).toEqual([['Show/[Subs] Series 03.ass', 'Show/Series - 03 [1080p].mkv']])
})

test('an explicit code counts as the read number of a name', () => {
  const names = ['Show/Series.S02E03.1080p.mkv', 'Show/Series.S02E04.1080p.mkv', 'Show/[Subs] Series S02E03.ass']

  expect(getKindsWithoutVideos(names)).toEqual([['Show/[Subs] Series S02E03.ass', 'Show/Series.S02E03.1080p.mkv']])
})

test('a file belongs to no video when two videos of its folder have its read number', () => {
  const names = ['Show/Series - 03 [1080p].mkv', 'Show/Series - 03v2 [1080p].mkv', 'Show/[Subs] Series 03.ass']

  expect(getKindsWithoutVideos(names)).toEqual([['Show/[Subs] Series 03.ass', 'shared']])
})

test('a file in a folder without a video belongs to no video when no base name starts its name', () => {
  const names = ['Show/Series - 03 [1080p].mkv', 'Show/Subs/[Subs] Series 03.ass', 'Show/Fonts/font.ttf']

  expect(getKindsWithoutVideos(names)).toEqual([
    ['Show/Subs/[Subs] Series 03.ass', 'shared'],
    ['Show/Fonts/font.ttf', 'shared'],
  ])
})

test('a file without a number belongs to no video of its folder', () => {
  expect(getKindsWithoutVideos(['Show/Series - NCOP.mkv', 'Show/readme.txt'])).toEqual([['Show/readme.txt', 'shared']])
})

test('a video whose name is only an extension takes no file', () => {
  // An empty base name starts every name. A name that starts with a bracket would fit the rule.
  expect(getKindsWithoutVideos(['Show/.mkv', 'Show/[Group] notes.txt'])).toEqual([
    ['Show/[Group] notes.txt', 'shared'],
  ])
})

test('a file that belongs to no video is a shared file with 100 MB and has the kind other with one byte more', () => {
  const files = [
    { name: 'Show/Series - 03.mkv', size: GIGABYTE },
    { name: 'Show/Extras/small.flac', size: 104857600 },
    { name: 'Show/Extras/large.flac', size: 104857601 },
  ]

  expect(getKinds(files, ['Series'])).toEqual([
    ['Show/Series - 03.mkv', 'video'],
    ['Show/Extras/small.flac', 'shared'],
    ['Show/Extras/large.flac', 'other'],
  ])
})

test('a video is never a sidecar file and never a shared file', () => {
  const files = [
    { name: 'Show/Series - 03.mkv', size: GIGABYTE },
    { name: 'Show/Series - 03.sample.mkv', size: 20 * MEGABYTE },
    { name: 'Show/Sample/sample.mkv', size: 20 * MEGABYTE },
  ]

  expect(getKinds(files, ['Series'])).toEqual([
    ['Show/Series - 03.mkv', 'video'],
    ['Show/Series - 03.sample.mkv', 'video'],
    ['Show/Sample/sample.mkv', 'video'],
  ])
})

test('a torrent with videos, subtitle files in a folder, a font and a large sound file gets all four kinds', () => {
  const files = [
    { name: 'Show/Show - 03.mkv', size: GIGABYTE },
    { name: 'Show/Show - 04.mkv', size: GIGABYTE },
    { name: 'Show/Subs/Show - 03.ass', size: 40000 },
    { name: 'Show/Subs/Show - 04.ass', size: 41000 },
    { name: 'Show/Fonts/font.ttf', size: MEGABYTE },
    { name: 'Show/Extras/sound.flac', size: GIGABYTE },
  ]

  expect(getKinds(files, ['Show'])).toEqual([
    ['Show/Show - 03.mkv', 'video'],
    ['Show/Show - 04.mkv', 'video'],
    ['Show/Subs/Show - 03.ass', 'Show/Show - 03.mkv'],
    ['Show/Subs/Show - 04.ass', 'Show/Show - 04.mkv'],
    ['Show/Fonts/font.ttf', 'shared'],
    ['Show/Extras/sound.flac', 'other'],
  ])
})

test('a subtitle file belongs to its video by the names alone, so no link and no numbering changes it', () => {
  const files = [
    { name: 'Bleach - 001.mkv', size: GIGABYTE },
    { name: 'Bleach - 001.ass', size: 40000 },
    { name: 'Bleach - 002.mkv', size: GIGABYTE },
    { name: 'Bleach - 002.ass', size: 41000 },
  ]

  // The rule has no input for a link or a numbering. The owner can link 'Bleach - 001.mkv' to S09E01 by hand.
  expect(getKinds(files, ['Bleach'])).toEqual([
    ['Bleach - 001.mkv', 'video'],
    ['Bleach - 001.ass', 'Bleach - 001.mkv'],
    ['Bleach - 002.mkv', 'video'],
    ['Bleach - 002.ass', 'Bleach - 002.mkv'],
  ])
})
