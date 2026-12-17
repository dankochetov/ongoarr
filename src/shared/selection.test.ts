import { expect, test } from 'bun:test'
import type { EpisodeStatus } from './episodes'
import { createTwoSeasons } from './episodes.fixture'
import { getDefaultSelection, getDownloadFiles, getDownloadSize, getSelectionAfterLinkChange } from './selection'
import type { FileWithKind, LinkedFile } from './selection'

/** Each episode of the link is written as its season number, its episode number and its status. */
function createLinkedFile(
  name: string,
  episodes: [number, number, EpisodeStatus][],
  kind: LinkedFile['kind'] = 'episodeFile',
): LinkedFile {
  return {
    name,
    kind,
    episodes: episodes.map(([seasonNumber, episodeNumber, status]) => ({ seasonNumber, episodeNumber, status })),
  }
}

/**
 * The files 01 to 12, each linked to the episode with its number in one season of the fixture 'two seasons'.
 * Season 1 has files. Every episode of season 2 is monitored, has aired and has no file.
 */
function createFilesOfSeason(seasonNumber: number): LinkedFile[] {
  return createTwoSeasons()
    .filter((episode) => episode.seasonNumber === seasonNumber)
    .map((episode) =>
      createLinkedFile(`Series - ${String(episode.episodeNumber).padStart(2, '0')}.mkv`, [
        [episode.seasonNumber, episode.episodeNumber, episode.hasFile ? 'have' : 'missing'],
      ]),
    )
}

test('the default selection holds the files 01 to 12 when they are linked to the season without files', () => {
  expect([...getDefaultSelection(createFilesOfSeason(2))]).toEqual([
    'Series - 01.mkv',
    'Series - 02.mkv',
    'Series - 03.mkv',
    'Series - 04.mkv',
    'Series - 05.mkv',
    'Series - 06.mkv',
    'Series - 07.mkv',
    'Series - 08.mkv',
    'Series - 09.mkv',
    'Series - 10.mkv',
    'Series - 11.mkv',
    'Series - 12.mkv',
  ])
})

test('the default selection is empty when the same files are linked to the season with files', () => {
  expect([...getDefaultSelection(createFilesOfSeason(1))]).toEqual([])
})

test.each<[string, EpisodeStatus]>([
  ['a running job covers', 'downloading'],
  ['Sonarr does not monitor', 'unmonitored'],
  ['has not aired', 'upcoming'],
])('the default selection omits a file whose episode %s', (_, status) => {
  expect([...getDefaultSelection([createLinkedFile('Series - 03.mkv', [[2, 3, status]])])]).toEqual([])
})

test('the default selection omits an extra without a link, an unmapped file and a second version', () => {
  const files = [
    createLinkedFile('Series - 03.mkv', [[2, 3, 'missing']]),
    createLinkedFile('Series - 03v2.mkv', [[2, 3, 'missing']], 'secondVersion'),
    createLinkedFile('Series - NCOP.mkv', [], 'extra'),
    createLinkedFile('Series - 99.mkv', []),
  ]

  expect([...getDefaultSelection(files)]).toEqual(['Series - 03.mkv'])
})

test('the default selection omits a second version also when its first version is not in the list', () => {
  const files = [createLinkedFile('Series - 03v2.mkv', [[2, 3, 'missing']], 'secondVersion')]

  expect([...getDefaultSelection(files)]).toEqual([])
})

test('the default selection holds an extra with a link made by hand only when its episode is missing', () => {
  expect([...getDefaultSelection([createLinkedFile('Series - NCOP.mkv', [[0, 1, 'missing']], 'extra')])]).toEqual([
    'Series - NCOP.mkv',
  ])
  expect([...getDefaultSelection([createLinkedFile('Series - NCOP.mkv', [[0, 1, 'have']], 'extra')])]).toEqual([])
})

test('the default selection holds a file with two episodes when one of them is missing', () => {
  const files = [
    createLinkedFile('Series - 03-04.mkv', [
      [2, 3, 'have'],
      [2, 4, 'missing'],
    ]),
  ]

  expect([...getDefaultSelection(files)]).toEqual(['Series - 03-04.mkv'])
})

test('the default selection omits a file when a running job covers each of its episodes without a file', () => {
  const files = [
    createLinkedFile('Series - 03-04.mkv', [
      [2, 3, 'have'],
      [2, 4, 'downloading'],
    ]),
  ]

  expect([...getDefaultSelection(files)]).toEqual([])
})

test('of two files for one missing episode the default selection holds the first in name order', () => {
  const files = [
    createLinkedFile('Series/1080p/Series - 03.mkv', [[2, 3, 'missing']]),
    createLinkedFile('Series/720p/Series - 03.mkv', [[2, 3, 'missing']]),
  ]

  // In name order 720 comes before 1080, because a run of digits counts as a number.
  expect([...getDefaultSelection(files)]).toEqual(['Series/720p/Series - 03.mkv'])
})

test('the default selection leaves out a file that shares an episode with an earlier selected file', () => {
  const files = [
    createLinkedFile('Series - 05.mkv', [[2, 5, 'missing']]),
    createLinkedFile('Series - 04-05.mkv', [
      [2, 4, 'missing'],
      [2, 5, 'missing'],
    ]),
    createLinkedFile('Series - 03-04.mkv', [
      [2, 3, 'missing'],
      [2, 4, 'missing'],
    ]),
  ]

  // The file 04-05 shares episode 4 with the file 03-04. After that no selected file holds episode 5.
  expect([...getDefaultSelection(files)]).toEqual(['Series - 03-04.mkv', 'Series - 05.mkv'])
})

test('the same episode number in two seasons is no shared episode', () => {
  const files = [
    createLinkedFile('Series/Season 1/Series - 03.mkv', [[1, 3, 'missing']]),
    createLinkedFile('Series/Season 2/Series - 03.mkv', [[2, 3, 'missing']]),
  ]

  expect([...getDefaultSelection(files)]).toEqual([
    'Series/Season 1/Series - 03.mkv',
    'Series/Season 2/Series - 03.mkv',
  ])
})

test('of a first and a second version the default selection holds the first version', () => {
  const files = [
    createLinkedFile('Dandadan - 09v2.mkv', [[2, 9, 'missing']], 'secondVersion'),
    createLinkedFile('Dandadan - 09.mkv', [[2, 9, 'missing']]),
  ]

  expect([...getDefaultSelection(files)]).toEqual(['Dandadan - 09.mkv'])
})

test('of two versions without a first version the default selection holds the first in name order', () => {
  const files = [
    createLinkedFile('Series - 09v3.mkv', [[2, 9, 'missing']]),
    createLinkedFile('Series - 09v2.mkv', [[2, 9, 'missing']]),
  ]

  expect([...getDefaultSelection(files)]).toEqual(['Series - 09v2.mkv'])
})

test.each<EpisodeStatus>(['missing', 'upcoming'])(
  'a file is selected after a change of its link to an episode with the status %p',
  (status) => {
    const changedFiles = [createLinkedFile('Series - 03.mkv', [[2, 3, status]])]

    expect([...getSelectionAfterLinkChange(changedFiles)]).toEqual(['Series - 03.mkv'])
  },
)

test.each<EpisodeStatus>(['have', 'downloading', 'unmonitored'])(
  'a file loses its tick after a change of its link to an episode with the status %p',
  (status) => {
    const changedFiles = [createLinkedFile('Series - 03.mkv', [[2, 3, status]])]

    expect([...getSelectionAfterLinkChange(changedFiles)]).toEqual([])
  },
)

test('after a change of links a file is selected when one of its new episodes is missing', () => {
  const changedFiles = [
    createLinkedFile('Series - 03-04.mkv', [
      [2, 3, 'have'],
      [2, 4, 'missing'],
    ]),
  ]

  expect([...getSelectionAfterLinkChange(changedFiles)]).toEqual(['Series - 03-04.mkv'])
})

test('of two changed files on the same episode only the first in name order is selected', () => {
  const changedFiles = [
    createLinkedFile('Series - 10.mkv', [[2, 3, 'upcoming']]),
    createLinkedFile('Series - 9.mkv', [[2, 3, 'upcoming']]),
  ]

  expect([...getSelectionAfterLinkChange(changedFiles)]).toEqual(['Series - 9.mkv'])
})

test('after a change of links no second version and no file without a link is selected', () => {
  const changedFiles = [
    createLinkedFile('Series - 03v2.mkv', [[2, 3, 'missing']], 'secondVersion'),
    createLinkedFile('Series - 04.mkv', []),
  ]

  expect([...getSelectionAfterLinkChange(changedFiles)]).toEqual([])
})

const GIGABYTE = 1073741824

const FILES: FileWithKind[] = [
  { name: 'Show/Show - 03.mkv', size: GIGABYTE, kind: 'video' },
  { name: 'Show/Show - 04.mkv', size: GIGABYTE, kind: 'video' },
  { name: 'Show/Sample.mkv', size: 20971520, kind: 'video' },
  { name: 'Show/Subs/Show - 03.ass', size: 40000, kind: 'sidecar', videoName: 'Show/Show - 03.mkv' },
  { name: 'Show/Subs/Show - 04.ass', size: 41000, kind: 'sidecar', videoName: 'Show/Show - 04.mkv' },
  { name: 'Show/Fonts/font.ttf', size: 1048576, kind: 'shared' },
  { name: 'Show/Extras/sound.flac', size: GIGABYTE, kind: 'other' },
]

test('a selected video downloads with its sidecar file and with every shared file', () => {
  const selectedNames = new Set(['Show/Show - 03.mkv'])

  expect(getDownloadFiles(FILES, selectedNames).map((file) => file.name)).toEqual([
    'Show/Show - 03.mkv',
    'Show/Subs/Show - 03.ass',
    'Show/Fonts/font.ttf',
  ])
  // 1073741824 + 40000 + 1048576
  expect(getDownloadSize(FILES, selectedNames)).toBe(1074830400)
})

test('nothing downloads without a selected video', () => {
  expect(getDownloadFiles(FILES, new Set())).toEqual([])
  expect(getDownloadSize(FILES, new Set())).toBe(0)
})

test('a name in the selection that is no video selects nothing', () => {
  const selectedNames = new Set(['Show/Subs/Show - 03.ass', 'Show/Fonts/font.ttf', 'Show/Extras/sound.flac'])

  expect(getDownloadFiles(FILES, selectedNames)).toEqual([])
})

test('every selected video downloads, and a file of the kind other never downloads', () => {
  const selectedNames = new Set(['Show/Show - 03.mkv', 'Show/Show - 04.mkv', 'Show/Sample.mkv'])

  expect(getDownloadFiles(FILES, selectedNames).map((file) => file.name)).toEqual([
    'Show/Show - 03.mkv',
    'Show/Show - 04.mkv',
    'Show/Sample.mkv',
    'Show/Subs/Show - 03.ass',
    'Show/Subs/Show - 04.ass',
    'Show/Fonts/font.ttf',
  ])
  // 1073741824 + 1073741824 + 20971520 + 40000 + 41000 + 1048576
  expect(getDownloadSize(FILES, selectedNames)).toBe(2169584744)
})
