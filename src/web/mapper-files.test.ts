import { expect, test } from 'bun:test'
import type { PreviewAnswer } from './api'
import {
  applyLaterPreview,
  createMappingWork,
  getAllLinkedPaths,
  getChangedPaths,
  getConfirmFacts,
  getConfirmLabel,
  getDefaultRangeTarget,
  getFolderActionPaths,
  getFolderCheck,
  getFooterFacts,
  getMapperCounts,
  getMapperFiles,
  getMapperMode,
  getMissingPaths,
  getProblems,
  getShownPaths,
  getFolderVideoPaths,
  hasFileForEveryLinkedEpisode,
  hasUnsavedWork,
} from './mapper-files'
import type { MappedPreview, MappingWork } from './mapper-files'
import {
  PREVIEW_WITH_UNMAPPED_FILE,
  PREVIEW_WITH_UNMAPPED_FOLDER,
  SEASON_FOLDERS_PREVIEW,
  SEASON_ONE_CHOSEN_PREVIEW,
  TOP_FOLDER,
  UNMAPPED_FOLDER,
  UNMAPPED_PATH,
  getNumberedName,
  getNumberedPath,
  getTreeFile,
  createVideoFile,
} from './stories/preview-fixture'

const NCOP_PATH = `${TOP_FOLDER}/Extras/Moonlit Harbor - NCOP [1080p].mkv`
const SAMPLE_PATH = `${TOP_FOLDER}/sample.mkv`
const SEASON_ONE = `${TOP_FOLDER}/Season 1`
const PATH_OF_S01E03 = `${SEASON_ONE}/Moonlit Harbor S01E03 [1080p].mkv`

/** A mapper with rows in which the owner made the given links by hand and ticked the given files. */
function createMapped(
  preview: PreviewAnswer,
  fields: Partial<Omit<MappingWork, 'linksMadeByHand' | 'selectedPaths'>> & {
    /** The code of each link made by hand, by the path of the file. */
    links?: Record<string, string>
    /** Without this field the ticks are those of the preview answer. */
    selected?: string[]
  } = {},
): MappedPreview {
  const { links = {}, selected, ...otherFields } = fields
  const mapping = createMappingWork(preview, 1)
  return {
    preview,
    mapping: {
      ...mapping,
      linksMadeByHand: new Map(Object.entries(links)),
      selectedPaths: selected === undefined ? mapping.selectedPaths : new Set(selected),
      ...otherFields,
    },
  }
}

/** The paths without the top folder, in the order of the set. */
function getShortPaths(paths: ReadonlySet<string>): string[] {
  return [...paths].map((path) => path.slice(TOP_FOLDER.length + 1))
}

function getVideo(mapped: MappedPreview, path: string) {
  return getMapperFiles(mapped).find((file) => file.path === path)!.video!
}

function getState(mapped: MappedPreview, path: string) {
  const preview = { files: getMapperFiles(mapped), episodes: mapped.preview.episodes }
  return getTreeFile(preview, path.slice(path.lastIndexOf('/') + 1)).video!.state
}

test('the mapper is in the mode for an existing source only when the preview answer names a source', () => {
  expect(getMapperMode({ sourceId: null })).toBe('newTopic')
  expect(getMapperMode({ sourceId: 7 })).toBe('existingSource')
})

test('the first ticks are the default selection of the preview', () => {
  // The second version, the extra, the sample and the files 06 and 07 of the running job are not ticked.
  expect(getShortPaths(createMappingWork(SEASON_FOLDERS_PREVIEW, 1).selectedPaths)).toEqual([
    'Moonlit Harbor - 08 [1080p].mkv',
    'Moonlit Harbor - 09 [1080p].mkv',
  ])
})

const STORED_LINK_PATH = `${TOP_FOLDER}/Moonlit Harbor - Special.mkv`
const REMOVED_LINK_PATH = `${TOP_FOLDER}/Moonlit Harbor - 05 [1080p].mkv`
const LOST_EPISODE_PATH = `${TOP_FOLDER}/Moonlit Harbor - Bonus.mkv`

/** The preview of a source: one stored link, one stored removed link and one stored link to a lost episode. */
const PREVIEW_OF_A_SOURCE: PreviewAnswer = {
  ...SEASON_FOLDERS_PREVIEW,
  sourceId: 4,
  files: [
    ...SEASON_FOLDERS_PREVIEW.files.filter((file) => file.path !== REMOVED_LINK_PATH),
    createVideoFile(STORED_LINK_PATH, 700_000_000, {
      reading: { way: 'linkMadeByHand' },
      episodes: [{ seasonNumber: 1, episodeNumber: 3 }],
      code: 'S01E03',
    }),
    createVideoFile(REMOVED_LINK_PATH, 700_000_000, { reading: { way: 'linkRemovedByHand' } }),
    createVideoFile(LOST_EPISODE_PATH, 700_000_000, {
      reading: { way: 'linkMadeByHand' },
      reason: { kind: 'noSuchEpisode', seasonNumber: 5, episodeNumber: 1, seasonOrigin: 'code' },
    }),
  ],
}

test('a stored link made by hand and a stored removed link count as changes made by hand', () => {
  const { linksMadeByHand } = createMappingWork(PREVIEW_OF_A_SOURCE, 1)

  expect(linksMadeByHand).toEqual(new Map([[STORED_LINK_PATH, 'S01E03'], [REMOVED_LINK_PATH, '']]))
})

test('a preview that holds no stored link starts without a change made by hand', () => {
  expect(createMappingWork(SEASON_FOLDERS_PREVIEW, 1).linksMadeByHand.size).toBe(0)
})

test('the rows of a source show the stored link and no link for the file whose link the owner removed', () => {
  const mapped = { preview: PREVIEW_OF_A_SOURCE, mapping: createMappingWork(PREVIEW_OF_A_SOURCE, 1) }

  expect(getVideo(mapped, STORED_LINK_PATH)).toMatchObject({ code: 'S01E03', reading: { way: 'linkMadeByHand' } })
  expect(getVideo(mapped, REMOVED_LINK_PATH)).toMatchObject({ code: null, reading: { way: 'linkRemovedByHand' } })
  expect(hasUnsavedWork(mapped.mapping)).toBe(false)
})

test('a stored link made by hand to an episode that Sonarr lost stops the download with its reason', () => {
  const mapped = { preview: PREVIEW_OF_A_SOURCE, mapping: createMappingWork(PREVIEW_OF_A_SOURCE, 1) }

  expect(getProblems(mapped)).toEqual([
    {
      path: LOST_EPISODE_PATH,
      text:
        'Moonlit Harbor - Bonus.mkv has a link made by hand, and Sonarr has no episode S05E01. ' +
        'Link it to another episode or remove the link.',
    },
  ])
})

/** The code and the tick of the file with the number text after a later preview gave the answer. */
function getLinkAfter(mapped: MappedPreview, laterAnswer: PreviewAnswer, numberText: string) {
  const later = { preview: laterAnswer, mapping: applyLaterPreview(mapped.mapping, laterAnswer) }
  const { code, isSelected } = getVideo(later, getNumberedPath(numberText))
  return [code, isSelected]
}

test('a later preview keeps a link that the owner set and a link that the owner removed, with their ticks', () => {
  const mapped = createMapped(SEASON_FOLDERS_PREVIEW, {
    links: { [getNumberedPath('07')]: 'S02E10', [getNumberedPath('08')]: '' },
    selected: ['05', '07', '09'].map(getNumberedPath),
  })

  expect(getLinkAfter(mapped, SEASON_ONE_CHOSEN_PREVIEW, '07')).toEqual(['S02E10', true])
  expect(getLinkAfter(mapped, SEASON_ONE_CHOSEN_PREVIEW, '08')).toEqual([null, false])
})

test('after a later preview a file without a change made by hand takes its link and its tick from the answer', () => {
  // The owner ticked the file 05 and changed no link. The new answer selects no file.
  const mapped = createMapped(SEASON_FOLDERS_PREVIEW, { selected: ['05', '08', '09'].map(getNumberedPath) })

  expect(getLinkAfter(mapped, SEASON_ONE_CHOSEN_PREVIEW, '05')).toEqual(['S01E05', false])
  expect(getLinkAfter(mapped, SEASON_ONE_CHOSEN_PREVIEW, '09')).toEqual(['S01E09', false])
})

test('a file whose link the owner set stays without a tick when the answer of a later preview selects it', () => {
  // The owner linked the file 08 to an episode that Sonarr has, so the file lost its tick.
  const mapped = createMapped(SEASON_ONE_CHOSEN_PREVIEW, { links: { [getNumberedPath('08')]: 'S01E01' } })

  expect(getLinkAfter(mapped, SEASON_FOLDERS_PREVIEW, '08')).toEqual(['S01E01', false])
  expect(getLinkAfter(mapped, SEASON_FOLDERS_PREVIEW, '09')).toEqual(['S02E09', true])
})

test('a later preview keeps the filter and ends the wrong codes and the problem list', () => {
  const { mapping } = createMapped(SEASON_FOLDERS_PREVIEW, {
    filter: 'missing',
    wrongCodes: new Map([[getNumberedPath('06'), { text: 'episode 6', cause: 'notACode' }]]),
    problems: [{ path: getNumberedPath('06'), text: 'A problem of the old rows.' }],
  })

  const later = applyLaterPreview(mapping, SEASON_ONE_CHOSEN_PREVIEW)

  expect(later.filter).toBe('missing')
  expect(later.wrongCodes.size).toBe(0)
  expect(later.problems).toEqual([])
})

test('the link of a file is its link made by hand, and the link of the preview answer in every other case', () => {
  const mapped = createMapped(SEASON_FOLDERS_PREVIEW, {
    links: { [getNumberedPath('07')]: 'S02E10', [getNumberedPath('08')]: '' },
    selected: [getNumberedPath('07')],
  })

  expect(getVideo(mapped, getNumberedPath('07'))).toMatchObject({
    episodes: [{ seasonNumber: 2, episodeNumber: 10 }],
    code: 'S02E10',
    reading: { way: 'linkMadeByHand' },
    isLinkedThroughNumbering: false,
    isSelected: true,
  })
  expect(getVideo(mapped, getNumberedPath('08'))).toMatchObject({
    episodes: [],
    code: null,
    reading: { way: 'linkRemovedByHand' },
    isSelected: false,
  })
  const fileOfAnswer = SEASON_FOLDERS_PREVIEW.files.find((file) => file.path === getNumberedPath('06'))!
  expect(getVideo(mapped, getNumberedPath('06'))).toEqual(fileOfAnswer.video!)
})

test('each video file has exactly one of the seven states', () => {
  const mapped = createMapped(SEASON_FOLDERS_PREVIEW, {
    links: { [getNumberedPath('05')]: '', [getNumberedPath('07')]: 'S02E10' },
    selected: ['07', '08', '09', '09v2'].map(getNumberedPath),
  })
  const states = ['01', '05', '06', '07', '08', '09', '09v2'].map((number) => getState(mapped, getNumberedPath(number)))

  expect(states).toEqual([
    'inSonarr',
    'notMapped',
    // A running job covers the episode of file 06.
    'notSelected',
    // The episode S02E10 airs later.
    'notAired',
    'downloads',
    'conflict',
    'conflict',
  ])
  expect(getState(mapped, NCOP_PATH)).toBe('extra')
})

test('a file whose link the owner removed is not mapped with the reason that the link was removed by hand', () => {
  const mapped = createMapped(SEASON_FOLDERS_PREVIEW, { links: { [getNumberedPath('05')]: '' } })
  const preview = { files: getMapperFiles(mapped), episodes: mapped.preview.episodes }

  expect(getTreeFile(preview, 'Moonlit Harbor - 05 [1080p].mkv').video).toMatchObject({
    state: 'notMapped',
    code: null,
    reason: { kind: 'linkRemovedByHand' },
  })
})

test('an extra with a link made by hand is an ordinary linked file', () => {
  const linked = createMapped(SEASON_FOLDERS_PREVIEW, { links: { [SAMPLE_PATH]: 'S02E07' }, selected: [SAMPLE_PATH] })

  expect(getVideo(linked, SAMPLE_PATH)).toMatchObject({ kind: 'episodeFile', extraCause: null, code: 'S02E07' })
  expect(getState(linked, SAMPLE_PATH)).toBe('downloads')
})

test('a second version is an ordinary file after its first version got another link', () => {
  const mapped = createMapped(SEASON_FOLDERS_PREVIEW, { links: { [getNumberedPath('09')]: 'S02E10' } })

  expect(getVideo(mapped, getNumberedPath('09v2'))).toMatchObject({ kind: 'episodeFile', firstVersionPath: null })
  expect(getShortPaths(getMissingPaths(mapped))).toEqual([
    'Moonlit Harbor - 08 [1080p].mkv',
    'Moonlit Harbor - 09v2 [1080p].mkv',
  ])
})

test('a file with a version suffix is a second version of the file without a suffix that has the same link', () => {
  const mapped = createMapped(SEASON_FOLDERS_PREVIEW, { links: { [getNumberedPath('09v2')]: 'S02E08' } })

  expect(getVideo(mapped, getNumberedPath('09v2'))).toMatchObject({
    kind: 'secondVersion',
    code: 'S02E08',
    firstVersionPath: getNumberedPath('08'),
  })
})

test('the first version of the same folder wins over a file of another folder that is first in name order', () => {
  // The file in the folder 'Extras' is the first file of the torrent in name order.
  const withBoth = createMapped(SEASON_FOLDERS_PREVIEW, { links: { [NCOP_PATH]: 'S02E09' } })
  const withOtherFolderOnly = createMapped(SEASON_FOLDERS_PREVIEW, {
    links: { [NCOP_PATH]: 'S02E09', [getNumberedPath('09')]: 'S02E10' },
  })

  expect(getVideo(withBoth, getNumberedPath('09v2')).firstVersionPath).toBe(getNumberedPath('09'))
  expect(getVideo(withOtherFolderOnly, getNumberedPath('09v2')).firstVersionPath).toBe(NCOP_PATH)
})

test('the missing set holds one file for each missing episode and no second version', () => {
  const mapped = createMapped(SEASON_FOLDERS_PREVIEW, {
    links: { [getNumberedPath('07')]: 'S02E09', [SAMPLE_PATH]: 'S02E08' },
    selected: [],
  })

  // The files 07, 09 and 09v2 are linked to S02E09, and the file 08 and the sample are linked to S02E08.
  expect(getShortPaths(getMissingPaths(mapped))).toEqual([
    'Moonlit Harbor - 07 [1080p].mkv',
    'Moonlit Harbor - 08 [1080p].mkv',
  ])
})

test('the set of all linked files holds one file for each episode, no second version and no extra', () => {
  const paths = getShortPaths(getAllLinkedPaths(createMapped(SEASON_FOLDERS_PREVIEW)))

  // The nine files with bare numbers and the 12 files of the folder 'Season 1'.
  expect(paths).toHaveLength(21)
  expect(paths).not.toContain('Moonlit Harbor - 09v2 [1080p].mkv')
  expect(paths).not.toContain('Extras/Moonlit Harbor - NCOP [1080p].mkv')
  expect(paths).not.toContain('sample.mkv')
})

test('each filter shows its rows, and a row that is not a video shows only under All', () => {
  const mapped = createMapped(PREVIEW_WITH_UNMAPPED_FILE, {
    links: { [getNumberedPath('05')]: '' },
    selected: ['08', '09', '09v2'].map(getNumberedPath),
  })

  // 25 video files, two sidecar files, the font and the archive.
  expect(getShownPaths(mapped, 'all').size).toBe(29)
  expect(getShortPaths(getShownPaths(mapped, 'missing'))).toEqual([
    'Moonlit Harbor - 08 [1080p].mkv',
    'Moonlit Harbor - 09 [1080p].mkv',
  ])
  // The extra and the sample have no link, and they are no unmapped files.
  expect(getShortPaths(getShownPaths(mapped, 'notMapped'))).toEqual([
    'Moonlit Harbor - 05 [1080p].mkv',
    'Staff talk [1080p].mkv',
  ])
  expect(getShortPaths(getShownPaths(mapped, 'conflicts'))).toEqual([
    'Moonlit Harbor - 09 [1080p].mkv',
    'Moonlit Harbor - 09v2 [1080p].mkv',
  ])
})

test('the rows of the state are those of its filter', () => {
  const mapped = createMapped(PREVIEW_WITH_UNMAPPED_FILE, { filter: 'notMapped' })

  expect(getShortPaths(getShownPaths(mapped))).toEqual(['Staff talk [1080p].mkv'])
})

test('the count on All is 24 for the fixture, and rows that are not video are in no count', () => {
  expect(getMapperCounts(createMapped(SEASON_FOLDERS_PREVIEW))).toEqual({
    all: 24,
    missing: 2,
    notMapped: 0,
    conflicts: 0,
  })
})

test('the count on Not mapped holds a removed link and no extra, and the confirm button names the same number', () => {
  const mapped = createMapped(PREVIEW_WITH_UNMAPPED_FILE, { links: { [getNumberedPath('05')]: '' } })
  const facts = getConfirmFacts(mapped, false)

  expect(getMapperCounts(mapped).notMapped).toBe(2)
  expect(facts).toEqual({ labelKind: 'download', episodeCount: 2, unmappedVideoCount: 2 })
  expect(getConfirmLabel(facts)).toBe('Download 2 episodes, 2 not mapped')
})

test('conflicts are counted in episodes in the filter bar and in the footer', () => {
  const threeOnOneEpisode = createMapped(SEASON_FOLDERS_PREVIEW, {
    links: { [getNumberedPath('07')]: 'S02E09' },
    selected: ['07', '09', '09v2'].map(getNumberedPath),
  })
  const twoEpisodes = createMapped(SEASON_FOLDERS_PREVIEW, {
    links: { [getNumberedPath('06')]: 'S02E08' },
    selected: ['06', '08', '09', '09v2'].map(getNumberedPath),
  })

  expect(getMapperCounts(threeOnOneEpisode).conflicts).toBe(1)
  expect(getFooterFacts(threeOnOneEpisode).conflictCount).toBe(1)
  expect(getMapperCounts(twoEpisodes).conflicts).toBe(2)
  expect(getFooterFacts(twoEpisodes).conflictCount).toBe(2)
})

test('the folder check box is checked, mixed or disabled by the video files below it that the filter shows', () => {
  const fields = { links: { [PATH_OF_S01E03]: '' }, selected: [getNumberedPath('08'), UNMAPPED_PATH] }
  const underNotMapped = createMapped(PREVIEW_WITH_UNMAPPED_FILE, { ...fields, filter: 'notMapped' })
  const withBothTicked = createMapped(PREVIEW_WITH_UNMAPPED_FILE, {
    ...fields,
    filter: 'notMapped',
    selected: [PATH_OF_S01E03, UNMAPPED_PATH],
  })

  // The filter shows two videos below the top folder: one of the folder 'Season 1' and one of the top folder.
  expect(getShortPaths(getFolderVideoPaths(underNotMapped, TOP_FOLDER))).toEqual([
    'Season 1/Moonlit Harbor S01E03 [1080p].mkv',
    'Staff talk [1080p].mkv',
  ])
  expect(getFolderCheck(underNotMapped, TOP_FOLDER)).toBe('mixed')
  expect(getFolderCheck(underNotMapped, SEASON_ONE)).toBe('unchecked')
  expect(getFolderCheck(underNotMapped, `${TOP_FOLDER}/Extras`)).toBe('disabled')
  expect(getFolderCheck(withBothTicked, TOP_FOLDER)).toBe('checked')
  expect(getFolderCheck(withBothTicked, SEASON_ONE)).toBe('checked')
})

test('the check box of a folder leaves out a folder beside it whose name starts with the same text', () => {
  const seasonTen = createVideoFile(`${TOP_FOLDER}/Season 10/Moonlit Harbor S10E01.mkv`, 1_000, {})
  const preview = { ...SEASON_FOLDERS_PREVIEW, files: [...SEASON_FOLDERS_PREVIEW.files, seasonTen] }

  const paths = getFolderVideoPaths(createMapped(preview), SEASON_ONE)

  expect(paths.size).toBe(12)
  expect(paths.has(seasonTen.path)).toBe(false)
})

test('a folder action takes the video files directly in the folder and no extra and no file of a subfolder', () => {
  // The folder beside the folder 'Season 1' has a name that starts with the same text.
  const seasonTen = createVideoFile(`${TOP_FOLDER}/Season 10/Moonlit Harbor S10E01.mkv`, 1_000, {})
  const preview = { ...SEASON_FOLDERS_PREVIEW, files: [...SEASON_FOLDERS_PREVIEW.files, seasonTen] }

  const paths = getFolderActionPaths(preview, TOP_FOLDER)

  // The files 01 to 09 and the second version 09v2. The sample is an extra, and the other files lie in subfolders.
  expect(paths.map((path) => path.slice(TOP_FOLDER.length + 1))).toEqual([
    'Moonlit Harbor - 01 [1080p].mkv',
    'Moonlit Harbor - 02 [1080p].mkv',
    'Moonlit Harbor - 03 [1080p].mkv',
    'Moonlit Harbor - 04 [1080p].mkv',
    'Moonlit Harbor - 05 [1080p].mkv',
    'Moonlit Harbor - 06 [1080p].mkv',
    'Moonlit Harbor - 07 [1080p].mkv',
    'Moonlit Harbor - 08 [1080p].mkv',
    'Moonlit Harbor - 09 [1080p].mkv',
    'Moonlit Harbor - 09v2 [1080p].mkv',
  ])
  expect(getFolderActionPaths(preview, `${TOP_FOLDER}/Season 10`)).toEqual([seasonTen.path])
  // A folder that holds an extra alone and a folder that holds no video give no file.
  expect(getFolderActionPaths(preview, `${TOP_FOLDER}/Extras`)).toEqual([])
  expect(getFolderActionPaths(preview, `${TOP_FOLDER}/Fonts`)).toEqual([])
})

test('under All a folder without a video file has a disabled check box', () => {
  const mapped = createMapped(SEASON_FOLDERS_PREVIEW)

  expect(getFolderCheck(mapped, `${TOP_FOLDER}/Fonts`)).toBe('disabled')
  expect(getFolderCheck(mapped, `${TOP_FOLDER}/Extras`)).toBe('unchecked')
  // The files 08 and 09 of the 24 videos are ticked.
  expect(getFolderCheck(mapped, TOP_FOLDER)).toBe('mixed')
})

test('the size in the footer is the sum of the ticked videos, their sidecar files and the shared files', () => {
  // Two videos of 1 400 000 000 bytes, the subtitle file and the audio file of file 08, and the font:
  // 2 800 000 000 + 48 000 + 96 000 000 + 412 000.
  expect(getFooterFacts(createMapped(SEASON_FOLDERS_PREVIEW))).toEqual({
    selectedFileCount: 2,
    downloadSize: 2_896_460_000,
    conflictCount: 0,
  })
  // File 09 has no sidecar file: 1 400 000 000 + 412 000.
  expect(getFooterFacts(createMapped(SEASON_FOLDERS_PREVIEW, { selected: [getNumberedPath('09')] }))).toEqual({
    selectedFileCount: 1,
    downloadSize: 1_400_412_000,
    conflictCount: 0,
  })
})

test('nothing downloads without a ticked file, also no shared file', () => {
  expect(getFooterFacts(createMapped(SEASON_FOLDERS_PREVIEW, { selected: [] }))).toEqual({
    selectedFileCount: 0,
    downloadSize: 0,
    conflictCount: 0,
  })
})

test('a sidecar file follows its video after the owner linked the video to another episode', () => {
  const mapped = createMapped(SEASON_FOLDERS_PREVIEW, {
    links: { [getNumberedPath('08')]: 'S01E01' },
    selected: [getNumberedPath('08')],
  })

  // The video, its subtitle file, its audio file and the font: 1 400 000 000 + 48 000 + 96 000 000 + 412 000.
  expect(getFooterFacts(mapped).downloadSize).toBe(1_496_460_000)
})

test('the confirm button counts different episodes and uses the singular for one episode', () => {
  const twoEpisodesInOneFile = createMapped(SEASON_FOLDERS_PREVIEW, {
    links: { [getNumberedPath('09')]: 'S02E09-E10' },
    selected: [getNumberedPath('09')],
  })
  const twoFilesOnOneEpisode = createMapped(SEASON_FOLDERS_PREVIEW, {
    selected: [getNumberedPath('09'), getNumberedPath('09v2')],
  })
  const getLabel = (mapped: MappedPreview) => getConfirmLabel(getConfirmFacts(mapped, false))

  expect(getLabel(createMapped(SEASON_FOLDERS_PREVIEW))).toBe('Download 2 episodes')
  expect(getLabel(twoEpisodesInOneFile)).toBe('Download 2 episodes')
  expect(getLabel(twoFilesOnOneEpisode)).toBe('Download 1 episode')
})

test.each([
  ['an unmapped video', UNMAPPED_PATH],
  ['an extra without a link', SAMPLE_PATH],
])('with only %s ticked the confirm button has the label for no ticked file', (_, path) => {
  const newTopic = createMapped(PREVIEW_WITH_UNMAPPED_FILE, { selected: [path] })
  const existingSource = createMapped({ ...PREVIEW_WITH_UNMAPPED_FILE, sourceId: 7 }, { selected: [path] })
  const notFollowed = createMapped({ ...PREVIEW_WITH_UNMAPPED_FILE, isSeriesFollowed: false }, { selected: [path] })
  const getLabel = (mapped: MappedPreview, isFollowOn: boolean) => getConfirmLabel(getConfirmFacts(mapped, isFollowOn))

  expect(getLabel(newTopic, true)).toBe('Add as a source')
  expect(getLabel(newTopic, false)).toBe('Select files to download')
  // A series that is not followed has no follow switch, so the flag does not count.
  expect(getLabel(notFollowed, true)).toBe('Select files to download')
  // The mapper of an existing source has no follow switch.
  expect(getLabel(existingSource, false)).toBe('Save the mapping')
})

test('the mapper of an existing source reads Download N episodes when a ticked file has an episode', () => {
  const mapped = createMapped({ ...SEASON_FOLDERS_PREVIEW, sourceId: 7 }, { selected: [getNumberedPath('08')] })

  expect(getConfirmLabel(getConfirmFacts(mapped, false))).toBe('Download 1 episode')
})

test('a ticked video without a link, a conflict and a wrong code are the problems that stop a download', () => {
  const mapped = createMapped(PREVIEW_WITH_UNMAPPED_FILE, {
    selected: [UNMAPPED_PATH, getNumberedPath('08'), getNumberedPath('09'), getNumberedPath('09v2')],
    wrongCodes: new Map([[getNumberedPath('07'), { text: 'episode 8', cause: 'notACode' }]]),
  })

  expect(getProblems(mapped)).toEqual([
    {
      path: UNMAPPED_PATH,
      text: 'Staff talk [1080p].mkv is selected and has no episode. Link it to an episode or clear its tick.',
    },
    { path: getNumberedPath('09'), text: 'S02E09 has 2 selected files. Keep one of them.' },
    {
      path: getNumberedPath('07'),
      text: 'Moonlit Harbor - 07 [1080p].mkv: This is no episode code. Write a code such as S02E09, S02E09-E10 or S01E20-S02E01.',
    },
  ])
})

test('a conflict is one problem for its episode, with the first file of the conflict in name order', () => {
  const mapped = createMapped(SEASON_FOLDERS_PREVIEW, {
    links: { [SAMPLE_PATH]: 'S02E09' },
    selected: [SAMPLE_PATH, getNumberedPath('09v2'), getNumberedPath('09')],
  })

  expect(getProblems(mapped)).toEqual([
    { path: getNumberedPath('09'), text: 'S02E09 has 3 selected files. Keep one of them.' },
  ])
})

test('a mapping without a problem has an empty problem list', () => {
  expect(getProblems(createMapped(SEASON_FOLDERS_PREVIEW))).toEqual([])
})

test('the changed paths are the files whose link or whose tick differs between two mappings', () => {
  const before = createMapped(SEASON_FOLDERS_PREVIEW, {
    links: { [getNumberedPath('06')]: 'S02E10', [getNumberedPath('07')]: 'S02E11' },
    selected: [getNumberedPath('08'), getNumberedPath('09')],
  }).mapping
  // File 05 gets a tick, file 06 keeps its link, file 07 gets another link, file 08 loses its tick,
  // and the link of the sample is new.
  const after = createMapped(SEASON_FOLDERS_PREVIEW, {
    links: { [getNumberedPath('06')]: 'S02E10', [getNumberedPath('07')]: '', [SAMPLE_PATH]: 'S02E12' },
    selected: [getNumberedPath('05'), getNumberedPath('09')],
  }).mapping

  expect(getShortPaths(getChangedPaths(before, after)).sort()).toEqual([
    'Moonlit Harbor - 05 [1080p].mkv',
    'Moonlit Harbor - 07 [1080p].mkv',
    'Moonlit Harbor - 08 [1080p].mkv',
    'sample.mkv',
  ])
})

test('two mappings with the same links and the same ticks have no changed path', () => {
  const mapped = createMapped(SEASON_FOLDERS_PREVIEW, { links: { [SAMPLE_PATH]: 'S02E12' } })
  const withOtherFilter = { ...mapped.mapping, filter: 'missing' } as const

  expect(getChangedPaths(mapped.mapping, withOtherFilter).size).toBe(0)
})

test('the notice is on when at least one file is linked and every linked episode already has a file', () => {
  // Sonarr has the 12 episodes of the folder 'Season 1', and no other file of the preview has a link.
  expect(hasFileForEveryLinkedEpisode(createMapped(PREVIEW_WITH_UNMAPPED_FOLDER))).toBe(true)
})

test.each([
  ['a missing episode', 'S02E08'],
  ['an episode that a running job covers', 'S02E06'],
  ['an episode that has not aired', 'S02E10'],
])('the notice is off when one file is linked to %s', (_, code) => {
  const links = { [`${UNMAPPED_FOLDER}/${getNumberedName('13')}`]: code }

  expect(hasFileForEveryLinkedEpisode(createMapped(PREVIEW_WITH_UNMAPPED_FOLDER, { links }))).toBe(false)
})

test('the notice is off when no file is linked', () => {
  const files = PREVIEW_WITH_UNMAPPED_FOLDER.files.filter(({ path }) => path.startsWith(`${UNMAPPED_FOLDER}/`))

  expect(hasFileForEveryLinkedEpisode(createMapped({ ...PREVIEW_WITH_UNMAPPED_FOLDER, files }))).toBe(false)
})

const SPECIAL = { seasonNumber: 0, episodeNumber: 1, code: 'S00E01', absoluteNumber: null } as const

test('the picker of the range control starts at the first missing episode', () => {
  // Sonarr has season 1, and S02E08 is the first episode of season 2 that is missing.
  expect(getDefaultRangeTarget(SEASON_FOLDERS_PREVIEW.episodes)?.code).toBe('S02E08')
})

const EPISODES_WITH_FILES = SEASON_FOLDERS_PREVIEW.episodes.map((episode) => ({ ...episode, status: 'have' }) as const)

test('a missing special comes after the missing episodes of the seasons', () => {
  const missingSpecial = { ...SPECIAL, status: 'missing' } as const

  expect(getDefaultRangeTarget([missingSpecial, ...SEASON_FOLDERS_PREVIEW.episodes])?.code).toBe('S02E08')
  expect(getDefaultRangeTarget([missingSpecial, ...EPISODES_WITH_FILES])?.code).toBe('S00E01')
})

test('the picker of the range control starts at the first episode when no episode is missing', () => {
  expect(getDefaultRangeTarget([{ ...SPECIAL, status: 'have' }, ...EPISODES_WITH_FILES])?.code).toBe('S01E01')
})

test('the picker of the range control has no episode for a series without episodes', () => {
  expect(getDefaultRangeTarget([])).toBeUndefined()
})
