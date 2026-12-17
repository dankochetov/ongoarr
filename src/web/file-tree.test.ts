import { expect, test } from 'bun:test'
import type { PreviewAnswer, PreviewFile } from './api'
import { getReadingParts } from './file-rows'
import { buildFileTree, filterFileTree, getDefaultExpandedFolderIds, getTreeRows } from './file-tree'
import type { TreeFolder, TreeRow } from './file-tree'
import {
  EXTRA,
  LINK_TO_S01E01,
  NO_NUMBER,
  SEASON_FOLDERS_PREVIEW,
  TOP_FOLDER,
  createSharedFile,
  createVideoFile,
} from './stories/preview-fixture'

type PreviewEpisode = PreviewAnswer['episodes'][number]

function createEpisode(seasonNumber: number, episodeNumber: number, fields: Partial<PreviewEpisode>): PreviewEpisode {
  const pad = (number: number) => String(number).padStart(2, '0')
  const code = `S${pad(seasonNumber)}E${pad(episodeNumber)}`
  return { seasonNumber, episodeNumber, code, status: 'missing', absoluteNumber: null, ...fields }
}

function buildTree(files: PreviewFile[], episodes: PreviewEpisode[] = []): TreeFolder {
  return buildFileTree({ files, episodes })
}

/** Every row with two spaces of indent for each depth. A folder ends with a slash. */
function printRows(rows: TreeRow[]): string[] {
  return rows.map((row) => {
    const name = row.kind === 'folder' ? `${row.folder.name}/` : row.file.name
    return `${'  '.repeat(row.depth)}${name}`
  })
}

function printAllRows(files: PreviewFile[]): string[] {
  const root = buildTree(files)
  return printRows(getTreeRows(root, getDefaultExpandedFolderIds(files)))
}

const EVERY_FOLDER = new Set([TOP_FOLDER, `${TOP_FOLDER}/Extras`, `${TOP_FOLDER}/Fonts`, `${TOP_FOLDER}/Season 1`])

function getFixtureFile(name: string) {
  const rows = getTreeRows(buildFileTree(SEASON_FOLDERS_PREVIEW), EVERY_FOLDER)
  return rows.flatMap((row) => (row.kind === 'file' && row.file.name === name ? [row.file] : []))[0]!
}

test('a torrent with a top folder lists every file at its place in the folder tree', () => {
  const rows = getTreeRows(buildFileTree(SEASON_FOLDERS_PREVIEW), EVERY_FOLDER)

  expect(printRows(rows)).toEqual([
    'Moonlit Harbor [TV-2] [WEB-DL 1080p]/',
    '  Extras/',
    '    Moonlit Harbor - NCOP [1080p].mkv',
    '  Fonts/',
    '    Harbor Sans.ttf',
    '  Season 1/',
    '    Moonlit Harbor S01E01 [1080p].mkv',
    '    Moonlit Harbor S01E02 [1080p].mkv',
    '    Moonlit Harbor S01E03 [1080p].mkv',
    '    Moonlit Harbor S01E04 [1080p].mkv',
    '    Moonlit Harbor S01E05 [1080p].mkv',
    '    Moonlit Harbor S01E06 [1080p].mkv',
    '    Moonlit Harbor S01E07 [1080p].mkv',
    '    Moonlit Harbor S01E08 [1080p].mkv',
    '    Moonlit Harbor S01E09 [1080p].mkv',
    '    Moonlit Harbor S01E10 [1080p].mkv',
    '    Moonlit Harbor S01E11 [1080p].mkv',
    '    Moonlit Harbor S01E12 [1080p].mkv',
    '  Moonlit Harbor - 01 [1080p].mkv',
    '  Moonlit Harbor - 02 [1080p].mkv',
    '  Moonlit Harbor - 03 [1080p].mkv',
    '  Moonlit Harbor - 04 [1080p].mkv',
    '  Moonlit Harbor - 05 [1080p].mkv',
    '  Moonlit Harbor - 06 [1080p].mkv',
    '  Moonlit Harbor - 07 [1080p].mkv',
    '  Moonlit Harbor - 08 [1080p].eng.ass',
    '  Moonlit Harbor - 08 [1080p].jpn.mka',
    '  Moonlit Harbor - 08 [1080p].mkv',
    '  Moonlit Harbor - 09 [1080p].mkv',
    '  Moonlit Harbor - 09v2 [1080p].mkv',
    '  Moonlit Harbor - Soundtrack.zip',
    '  sample.mkv',
  ])
  const files = rows.flatMap((row) => (row.kind === 'file' ? [row.file] : []))
  expect(files.filter((file) => file.kind === 'video')).toHaveLength(24)
  expect(files.filter((file) => file.kind !== 'video').map((file) => file.kind)).toEqual([
    'shared',
    'sidecar',
    'sidecar',
    'other',
  ])
})

test('a file outside every folder is listed at the top level', () => {
  const files = [createVideoFile('Pack/Series - 01.mkv', 700, NO_NUMBER), createSharedFile('notes.txt')]

  expect(printAllRows(files)).toEqual(['Pack/', '  Series - 01.mkv', 'notes.txt'])
})

test('a torrent with one file has one row and no folder', () => {
  expect(printAllRows([createVideoFile('Series - 01.mkv', 700, NO_NUMBER)])).toEqual(['Series - 01.mkv'])
})

test('nested folders stand one depth below their folder, and the folders of a folder stand before its files', () => {
  const files = [
    createVideoFile('Pack/Series - 01.mkv', 700, NO_NUMBER),
    createVideoFile('Pack/Specials/Part 1/Series - Special 1.mkv', 700, NO_NUMBER),
    createVideoFile('Pack/Specials/Series - Special 2.mkv', 700, NO_NUMBER),
  ]

  expect(printAllRows(files)).toEqual([
    'Pack/',
    '  Specials/',
    '    Part 1/',
    '      Series - Special 1.mkv',
    '    Series - Special 2.mkv',
    '  Series - 01.mkv',
  ])
})

test('two folders with the same name in different folders are two folders', () => {
  const files = [createSharedFile('Pack/Season 1/Fonts/a.ttf'), createSharedFile('Pack/Season 2/Fonts/b.ttf')]

  expect(printAllRows(files)).toEqual([
    'Pack/',
    '  Season 1/',
    '    Fonts/',
    '      a.ttf',
    '  Season 2/',
    '    Fonts/',
    '      b.ttf',
  ])
})

test('a collapsed folder shows no row below it, and a folder inside it stays expanded for later', () => {
  const files = [createSharedFile('Pack/Season 1/Fonts/a.ttf'), createSharedFile('Pack/readme.txt')]
  const root = buildTree(files)

  expect(printRows(getTreeRows(root, new Set(['Pack', 'Pack/Season 1/Fonts'])))).toEqual([
    'Pack/',
    '  Season 1/',
    '  readme.txt',
  ])
  expect(printRows(getTreeRows(root, new Set(['Pack/Season 1'])))).toEqual(['Pack/'])
})

test('a filter leaves out the files that it does not show and the folders without a shown file', () => {
  const shownPaths = new Set([
    `${TOP_FOLDER}/Season 1/Moonlit Harbor S01E03 [1080p].mkv`,
    `${TOP_FOLDER}/Moonlit Harbor - 08 [1080p].mkv`,
  ])
  const root = filterFileTree(buildFileTree(SEASON_FOLDERS_PREVIEW), shownPaths)

  expect(printRows(getTreeRows(root, EVERY_FOLDER))).toEqual([
    'Moonlit Harbor [TV-2] [WEB-DL 1080p]/',
    '  Season 1/',
    '    Moonlit Harbor S01E03 [1080p].mkv',
    '  Moonlit Harbor - 08 [1080p].mkv',
  ])
  // The row of the top folder still counts the 24 video files of the torrent.
  expect(root.folders[0]!.videoCount).toBe(24)
})

test('a filter that shows no file leaves no row', () => {
  const root = filterFileTree(buildFileTree(SEASON_FOLDERS_PREVIEW), new Set())

  expect(getTreeRows(root, EVERY_FOLDER)).toEqual([])
})

test('a folder counts the video files directly in it and below it, with their size', () => {
  const [topFolder] = buildFileTree(SEASON_FOLDERS_PREVIEW).folders
  const folders = [topFolder!, ...topFolder!.folders]

  expect(folders.map(({ name, videoCount, videoSize }) => [name, videoCount, videoSize])).toEqual([
    // 12 files of 1 300 000 000 bytes, 10 files of 1 400 000 000 bytes, the extra and the sample.
    ['Moonlit Harbor [TV-2] [WEB-DL 1080p]', 24, 29_814_000_000],
    ['Extras', 1, 190_000_000],
    ['Fonts', 0, 0],
    ['Season 1', 12, 15_600_000_000],
  ])
})

test('a folder counts the ticked video files directly in it and below it', () => {
  const files = [
    createVideoFile('Pack/Season 1/Part 1/Series S01E01.mkv', 700, { ...LINK_TO_S01E01, isSelected: true }),
    createVideoFile('Pack/Season 1/Series - Trailer.mkv', 700, { ...EXTRA, isSelected: true }),
    createVideoFile('Pack/Season 1/Series.mkv', 700, NO_NUMBER),
    createVideoFile('Pack/Series - 02.mkv', 700, { ...NO_NUMBER, isSelected: true }),
    createSharedFile('Pack/readme.txt'),
  ]
  const [pack] = buildTree(files).folders
  const [seasonOne] = pack!.folders

  expect([pack!.selectedCount, seasonOne!.selectedCount, seasonOne!.folders[0]!.selectedCount]).toEqual([3, 2, 1])
  // A filter that hides the ticked files leaves the count of the folder as it is.
  expect(filterFileTree(pack!, new Set(['Pack/Season 1/Series.mkv'])).selectedCount).toBe(3)
})

test('a folder says whether it holds a video file directly, also under a filter that hides the file', () => {
  const files = [
    createVideoFile('Pack/Season 1/Series S01E01.mkv', 700, LINK_TO_S01E01),
    createSharedFile('Pack/Season 1/Fonts/font.ttf'),
    createSharedFile('Pack/readme.txt'),
  ]
  const [pack] = buildTree(files).folders
  const [seasonOne] = pack!.folders

  expect([pack!.hasDirectVideo, seasonOne!.hasDirectVideo, seasonOne!.folders[0]!.hasDirectVideo]).toEqual([
    false,
    true,
    false,
  ])
  expect(filterFileTree(pack!, new Set(['Pack/readme.txt'])).folders).toEqual([])
  expect(filterFileTree(seasonOne!, new Set(['Pack/Season 1/Fonts/font.ttf'])).hasDirectVideo).toBe(true)
})

test('in the fixture only the folders that hold an auto-mapped file start expanded', () => {
  // Sonarr has every episode of the folder 'Season 1', and its files are still auto-mapped.
  expect([...getDefaultExpandedFolderIds(SEASON_FOLDERS_PREVIEW.files)].sort()).toEqual([
    'Moonlit Harbor [TV-2] [WEB-DL 1080p]',
    'Moonlit Harbor [TV-2] [WEB-DL 1080p]/Season 1',
  ])
})

test('an auto-mapped file expands every folder above it, at any depth', () => {
  const files = [
    createVideoFile('Pack/Season 1/Part 1/Series S01E01.mkv', 700, LINK_TO_S01E01),
    createVideoFile('Pack/Season 1/Part 2/Series - Trailer.mkv', 700, EXTRA),
    createVideoFile('Pack/Other/Series.mkv', 700, NO_NUMBER),
  ]

  expect([...getDefaultExpandedFolderIds(files)].sort()).toEqual(['Pack', 'Pack/Season 1', 'Pack/Season 1/Part 1'])
})

test('every folder starts expanded when no file is auto-mapped', () => {
  const files = [
    createVideoFile('Pack/Season 1/Series.mkv', 700, NO_NUMBER),
    createSharedFile('Pack/Fonts/Harbor Sans.ttf'),
  ]

  expect([...getDefaultExpandedFolderIds(files)].sort()).toEqual(['Pack', 'Pack/Fonts', 'Pack/Season 1'])
})

test('a stored link made by hand does not make a file auto-mapped', () => {
  const linkMadeByHand = { ...LINK_TO_S01E01, reading: { way: 'linkMadeByHand' } } as const
  const files = [
    createVideoFile('Pack/By hand/Series.mkv', 700, linkMadeByHand),
    createVideoFile('Pack/By rule/Series S01E01.mkv', 700, LINK_TO_S01E01),
  ]

  expect([...getDefaultExpandedFolderIds(files)].sort()).toEqual(['Pack', 'Pack/By rule'])
  // Without another link every folder is expanded, like in a torrent without an auto-mapped file.
  expect([...getDefaultExpandedFolderIds(files.slice(0, 1))].sort()).toEqual(['Pack', 'Pack/By hand'])
})

test('the first ticks of the fixture show as the states of the rows', () => {
  const states = Object.fromEntries(
    ['01', '05', '06', '07', '08', '09', '09v2'].map((number) => [
      number,
      getFixtureFile(`Moonlit Harbor - ${number} [1080p].mkv`).video!.state,
    ]),
  )

  expect(states).toEqual({
    '01': 'inSonarr',
    '05': 'inSonarr',
    // A running job covers the episodes 6 and 7, so their files are not ticked.
    '06': 'notSelected',
    '07': 'notSelected',
    '08': 'downloads',
    '09': 'downloads',
    '09v2': 'notSelected',
  })
  expect(getFixtureFile('Moonlit Harbor - NCOP [1080p].mkv').video!.state).toBe('extra')
  expect(getFixtureFile('sample.mkv').video!.state).toBe('extra')
  expect(getFixtureFile('Moonlit Harbor S01E12 [1080p].mkv').video!.state).toBe('inSonarr')
})

test('the ticked files that share an episode have the state for a conflict', () => {
  const link = { episodes: [{ seasonNumber: 2, episodeNumber: 9 }], code: 'S02E09' }
  const files = [
    createVideoFile('Series - 08.mkv', 700, {
      episodes: [{ seasonNumber: 2, episodeNumber: 8 }],
      code: 'S02E08',
      isSelected: true,
    }),
    createVideoFile('Series - 09.mkv', 700, { ...link, isSelected: true }),
    createVideoFile('Series - 09 other release.mkv', 700, link),
    createVideoFile('Series - 09v2.mkv', 700, { ...link, isSelected: true }),
  ]
  const episodes = [createEpisode(2, 8, {}), createEpisode(2, 9, {})]

  const rows = buildTree(files, episodes).files

  expect(rows.map((file) => file.video!.state)).toEqual(['downloads', 'conflict', 'notSelected', 'conflict'])
  // The note of a row names the other ticked files of its conflict, and never the row itself.
  expect(rows.map((file) => file.video!.conflictNames)).toEqual([[], ['Series - 09v2.mkv'], [], ['Series - 09.mkv']])
})

test('a file in two conflicts names each other file one time', () => {
  const createFile = (name: string, episodeNumbers: number[]) =>
    createVideoFile(name, 700, {
      episodes: episodeNumbers.map((episodeNumber) => ({ seasonNumber: 2, episodeNumber })),
      isSelected: true,
    })
  const files = [
    createFile('Pack/Series - 09-10.mkv', [9, 10]),
    createFile('Pack/Series - 09-10 other release.mkv', [9, 10]),
    createFile('Pack/Series - 10.mkv', [10]),
  ]
  const [first, second, third] = buildTree(files).folders[0]!.files

  expect(first!.video!.conflictNames).toEqual(['Series - 09-10 other release.mkv', 'Series - 10.mkv'])
  expect(second!.video!.conflictNames).toEqual(['Series - 09-10.mkv', 'Series - 10.mkv'])
  expect(third!.video!.conflictNames).toEqual(['Series - 09-10.mkv', 'Series - 09-10 other release.mkv'])
})

test('a video row carries the tick of its file, also the row of an unmapped file and of an extra', () => {
  const files = [
    createVideoFile('Series - Trailer.mkv', 700, { ...EXTRA, isSelected: true }),
    createVideoFile('Series.mkv', 700, { ...NO_NUMBER, isSelected: true }),
    createVideoFile('Series S01E01.mkv', 700, LINK_TO_S01E01),
  ]

  expect(buildTree(files).files.map((file) => [file.video!.state, file.video!.isSelected])).toEqual([
    ['extra', true],
    ['notMapped', true],
    ['notSelected', false],
  ])
})

test('a video row carries the code, the read number and the absolute number of its link', () => {
  expect(getFixtureFile('Moonlit Harbor - 08 [1080p].mkv')).toEqual({
    path: 'Moonlit Harbor [TV-2] [WEB-DL 1080p]/Moonlit Harbor - 08 [1080p].mkv',
    name: 'Moonlit Harbor - 08 [1080p].mkv',
    size: 1_400_000_000,
    kind: 'video',
    videoName: null,
    video: {
      state: 'downloads',
      isSelected: true,
      conflictNames: [],
      code: 'S02E08',
      readNumbers: [8],
      readDigitCount: 2,
      absoluteNumbers: [20],
      reason: null,
      extraCause: null,
      firstVersionName: null,
    },
  })
  // A name with an explicit code has no read number.
  expect(getFixtureFile('Moonlit Harbor S01E12 [1080p].mkv').video).toMatchObject({
    code: 'S01E12',
    readNumbers: [],
    absoluteNumbers: [12],
  })
})

test('a second version names its first version, and a sidecar file names its video', () => {
  expect(getFixtureFile('Moonlit Harbor - 09v2 [1080p].mkv').video).toMatchObject({
    code: 'S02E09',
    firstVersionName: 'Moonlit Harbor - 09 [1080p].mkv',
  })
  expect(getFixtureFile('Moonlit Harbor - 09 [1080p].mkv').video!.firstVersionName).toBeNull()
  expect(getFixtureFile('Moonlit Harbor - 08 [1080p].eng.ass')).toMatchObject({
    kind: 'sidecar',
    videoName: 'Moonlit Harbor - 08 [1080p].mkv',
    video: null,
  })
})

test('an extra carries its cause, and an unmapped file carries its reason', () => {
  const reason = { kind: 'noSuchEpisode', seasonNumber: 2, episodeNumber: 13, seasonOrigin: 'releaseName' } as const
  const unmapped = createVideoFile('Series - 13.mkv', 700, { bareNumbers: [13], reason })
  const [file] = buildTree([unmapped]).files

  expect(getFixtureFile('sample.mkv').video).toMatchObject({ state: 'extra', extraCause: 'word', reason: null })
  expect(file!.video).toMatchObject({ state: 'notMapped', readNumbers: [13], absoluteNumbers: [], reason })
})

test('a video whose link the owner removed is not mapped, and the page writes its reason', () => {
  const removed = createVideoFile('Series - 03.mkv', 700, { bareNumbers: [3], reading: { way: 'linkRemovedByHand' } })
  const [file] = buildTree([removed]).files

  expect(file!.video).toMatchObject({ state: 'notMapped', reason: { kind: 'linkRemovedByHand' } })
})

test('a ticked file with an episode that has not aired carries the absolute numbers of both episodes', () => {
  const twoEpisodes = createVideoFile('Series - 09-10.mkv', 700, {
    bareNumbers: [9, 10],
    episodes: [
      { seasonNumber: 2, episodeNumber: 9 },
      { seasonNumber: 2, episodeNumber: 10 },
    ],
    code: 'S02E09-E10',
    isSelected: true,
  })
  const episodes = [
    createEpisode(2, 9, { absoluteNumber: 21 }),
    createEpisode(2, 10, { status: 'upcoming', absoluteNumber: 22 }),
  ]
  const [file] = buildTree([twoEpisodes], episodes).files

  expect(file!.video).toMatchObject({ state: 'notAired', code: 'S02E09-E10', absoluteNumbers: [21, 22] })
})

test('a link to a special has no absolute number', () => {
  const special = createVideoFile('Series - S00E01.mkv', 700, {
    episodes: [{ seasonNumber: 0, episodeNumber: 1 }],
    code: 'S00E01',
  })
  const [file] = buildTree([special], [createEpisode(0, 1, { status: 'have' })]).files

  expect(file!.video).toMatchObject({ state: 'inSonarr', code: 'S00E01', absoluteNumbers: [] })
})

test('a code that the episode list does not contain causes no error', () => {
  const [file] = buildTree([createVideoFile('Series S01E01.mkv', 700, LINK_TO_S01E01)]).files

  expect(file!.video).toMatchObject({ state: 'notSelected', code: 'S01E01', absoluteNumbers: [] })
})

test('a number in a file name is no read number when the answer names none', () => {
  // The name holds the number of the title, a part number and a video height. The server read no episode number.
  const file = createVideoFile('Moonlit Harbor 2 - Part 3 [1080p].mkv', 700, NO_NUMBER)
  const [row] = buildTree([file]).files

  expect(row!.video).toMatchObject({ state: 'notMapped', readNumbers: [], reason: { kind: 'noNumber' } })
})

test('a read number prints with the digits of the highest read number of the torrent, and with two at least', () => {
  const createNumberedFile = (bareNumber: number) =>
    createVideoFile(`Series - ${bareNumber}.mkv`, 700, { bareNumbers: [bareNumber] })
  const getReadTexts = (bareNumbers: number[]) =>
    buildTree(bareNumbers.map(createNumberedFile)).files.map(
      ({ video }) => getReadingParts(video!.readNumbers, video!.absoluteNumbers, video!.readDigitCount).readText,
    )

  expect(getReadTexts([9, 10])).toEqual(['09', '10'])
  expect(getReadTexts([45, 145])).toEqual(['045', '145'])
  expect(getReadTexts([7])).toEqual(['07'])
  expect(getReadTexts([5, 1000])).toEqual(['0005', '1000'])
})
