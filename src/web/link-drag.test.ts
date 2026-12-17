import { expect, test } from 'bun:test'
import type { PreviewAnswer } from './api'
import { getDragOutcome, getScrollDirection } from './link-drag'
import type { DragOutcome, DragSource } from './link-drag'
import { applyMapperAction } from './mapper-actions'
import type { MapperAction } from './mapper-actions'
import { getMapperFiles } from './mapper-files'
import type { MappedPreview, PressTarget } from './mapper-files'
import type { MapperState } from './mapper-state'
import {
  PREVIEW_WITH_UNMAPPED_FILE,
  SEASON_FOLDERS_PREVIEW,
  TOP_FOLDER,
  UNMAPPED_PATH,
  createLoadedMapper,
  createVideoFile,
  getNumberedPath,
} from './stories/preview-fixture'

const SEASON_ONE = `${TOP_FOLDER}/Season 1`
const EVERY_FOLDER = new Set([TOP_FOLDER, `${TOP_FOLDER}/Extras`, `${TOP_FOLDER}/Fonts`, SEASON_ONE])

function openState(preview: PreviewAnswer, ...actions: MapperAction[]): MapperState {
  return actions.reduce(applyMapperAction, createLoadedMapper(preview))
}

function getRows({ step }: MapperState) {
  if (step.kind !== 'loaded') throw new Error('The mapper shows no rows.')
  return step
}

function openMapped(preview: PreviewAnswer, ...actions: MapperAction[]): MappedPreview {
  return getRows(openState(preview, ...actions))
}

function episode(seasonNumber: number, episodeNumber: number): PressTarget {
  return { kind: 'episode', episode: { seasonNumber, episodeNumber } }
}

function season(seasonNumber: number): PressTarget {
  return { kind: 'season', seasonNumber }
}

function getOutcome(
  mapped: MappedPreview,
  source: DragSource,
  target: PressTarget | null,
  isShiftHeld = false,
  expandedFolderIds: ReadonlySet<string> = EVERY_FOLDER,
): DragOutcome {
  return getDragOutcome(mapped, expandedFolderIds, source, target, isShiftHeld)
}

const FILE_08: DragSource = { kind: 'file', path: getNumberedPath('08') }
const TOP_FOLDER_SOURCE: DragSource = { kind: 'folder', folderId: TOP_FOLDER }
const END_OF_08: DragSource = {
  kind: 'move',
  path: getNumberedPath('08'),
  episode: { seasonNumber: 2, episodeNumber: 8 },
}

/** The preview of the fixture with a file 13, which season 2 does not have. */
const PREVIEW_WITH_FILE_13: PreviewAnswer = {
  ...SEASON_FOLDERS_PREVIEW,
  files: [
    ...SEASON_FOLDERS_PREVIEW.files,
    createVideoFile(getNumberedPath('13'), 1_000_000_000, { bareNumbers: [13], reading: { way: 'absoluteNumber' } }),
  ],
}

test('a file over no target says where to drop it, and a release there changes nothing', () => {
  const outcome = getOutcome(openMapped(SEASON_FOLDERS_PREVIEW), FILE_08, null)

  expect(outcome).toEqual({ text: 'Drop on an episode or a season', lines: [], isRefused: false, action: null })
})

test('a file over an episode links to that episode, with a line from its row to the row of the episode', () => {
  const outcome = getOutcome(openMapped(SEASON_FOLDERS_PREVIEW), FILE_08, episode(2, 3))

  expect(outcome).toEqual({
    text: 'Link to S02E03',
    lines: [{ start: { kind: 'file', id: getNumberedPath('08') }, end: { kind: 'episode', id: 'S02E03' } }],
    isRefused: false,
    action: { kind: 'linkFile', path: getNumberedPath('08'), episode: { seasonNumber: 2, episodeNumber: 3 } },
  })
})

test('a file over an episode with Shift adds the episode and names the code of the result', () => {
  const outcome = getOutcome(openMapped(SEASON_FOLDERS_PREVIEW), FILE_08, episode(2, 9), true)

  expect(outcome.text).toBe('Add: S02E08-E09')
  expect(outcome.isRefused).toBe(false)
  expect(outcome.action).toEqual({
    kind: 'addEpisode',
    path: getNumberedPath('08'),
    episode: { seasonNumber: 2, episodeNumber: 9 },
  })
})

test('a file over an episode with Shift that does not follow its link is refused with a red line', () => {
  const outcome = getOutcome(openMapped(SEASON_FOLDERS_PREVIEW), FILE_08, episode(2, 11), true)

  expect(outcome).toEqual({
    text: 'Not possible: the episodes do not follow each other',
    lines: [{ start: { kind: 'file', id: getNumberedPath('08') }, end: { kind: 'episode', id: 'S02E11' } }],
    isRefused: true,
    action: { kind: 'addEpisode', path: getNumberedPath('08'), episode: { seasonNumber: 2, episodeNumber: 11 } },
  })
})

test('a file over a season header links to the episode that its number gives, counted from the season start', () => {
  const outcome = getOutcome(openMapped(SEASON_FOLDERS_PREVIEW), FILE_08, season(1))

  expect(outcome.text).toBe('Link to S01E08')
  expect(outcome.lines).toEqual([
    { start: { kind: 'file', id: getNumberedPath('08') }, end: { kind: 'episode', id: 'S01E08' } },
  ])
  expect(outcome.action).toEqual({
    kind: 'mapFromPort',
    port: { kind: 'file', id: getNumberedPath('08') },
    target: season(1),
  })
})

test('a file without a number over a season header is refused because its name has no number', () => {
  const outcome = getOutcome(openMapped(PREVIEW_WITH_UNMAPPED_FILE), { kind: 'file', path: UNMAPPED_PATH }, season(1))

  expect(outcome).toMatchObject({
    text: 'Not possible: the file has no number in its name',
    isRefused: true,
    action: { kind: 'mapFromPort', port: { kind: 'file', id: UNMAPPED_PATH }, target: season(1) },
  })
  expect(outcome.lines).toEqual([{ start: { kind: 'file', id: UNMAPPED_PATH }, end: { kind: 'season', id: 1 } }])
})

test('a file whose number gives a position past the last episode is refused', () => {
  const outcome = getOutcome(
    openMapped(PREVIEW_WITH_FILE_13),
    { kind: 'file', path: getNumberedPath('13') },
    season(2),
  )

  expect(outcome).toMatchObject({
    text: 'Not possible: the position is past the last episode',
    isRefused: true,
    action: { kind: 'mapFromPort', port: { kind: 'file', id: getNumberedPath('13') }, target: season(2) },
  })
})

test('a file in a collapsed folder starts its line at the row of the folder, and a collapsed season ends it', () => {
  const mapped = openMapped(SEASON_FOLDERS_PREVIEW, { kind: 'toggleSeason', seasonNumber: 1 })
  const path = `${SEASON_ONE}/Moonlit Harbor S01E03 [1080p].mkv`
  const expandedFolderIds = new Set([TOP_FOLDER])

  const outcome = getOutcome(mapped, { kind: 'file', path }, season(1), false, expandedFolderIds)

  expect(outcome.lines).toEqual([{ start: { kind: 'folder', id: SEASON_ONE }, end: { kind: 'season', id: 1 } }])
})

test('a folder over no target shows a hint', () => {
  const outcome = getOutcome(openMapped(SEASON_FOLDERS_PREVIEW), TOP_FOLDER_SOURCE, null)

  expect(outcome).toEqual({
    text: 'Drop on an episode or a season to map the videos of the folder',
    lines: [],
    isRefused: false,
    action: null,
  })
})

test('a folder over an episode names the count of files, the target and the method, and plans lines', () => {
  const outcome = getOutcome(openMapped(SEASON_FOLDERS_PREVIEW), TOP_FOLDER_SOURCE, episode(1, 3))

  // The files 01 to 09 and the second version 09v2 stand directly in the folder. The sample is an extra.
  expect(outcome.text).toBe('Map 10 files from S01E03 by number')
  expect(outcome.isRefused).toBe(false)
  expect(outcome.lines).toHaveLength(10)
  expect(outcome.lines[0]).toEqual({
    start: { kind: 'file', id: getNumberedPath('01') },
    end: { kind: 'episode', id: 'S01E03' },
  })
  expect(outcome.lines[8]).toEqual({
    start: { kind: 'file', id: getNumberedPath('09') },
    end: { kind: 'episode', id: 'S01E11' },
  })
  expect(outcome.action).toEqual({
    kind: 'mapFromPort',
    port: { kind: 'folder', id: TOP_FOLDER },
    target: episode(1, 3),
  })
})

test('a folder over a season header names the season', () => {
  const outcome = getOutcome(openMapped(SEASON_FOLDERS_PREVIEW), TOP_FOLDER_SOURCE, season(2))

  expect(outcome.text).toBe('Map 10 files to Season 2 by number')
})

test('a folder with a file without a number is mapped in name order, and the label names that method', () => {
  const outcome = getOutcome(openMapped(PREVIEW_WITH_UNMAPPED_FILE), TOP_FOLDER_SOURCE, episode(1, 1))

  expect(outcome.text).toBe('Map 11 files from S01E01 in name order')
})

test('a folder whose files reach past the last episode names the count of skipped files', () => {
  const outcome = getOutcome(openMapped(SEASON_FOLDERS_PREVIEW), TOP_FOLDER_SOURCE, episode(2, 6))

  // The files 01 to 07 land on S02E06 to S02E12. The files 08, 09 and 09v2 have no episode.
  expect(outcome.text).toBe('Map 7 files from S02E06 by number, 3 skipped')
  expect(outcome.lines).toHaveLength(7)
  expect(outcome.isRefused).toBe(false)
})

test('a folder that maps no file is refused with the cause of its first skipped file', () => {
  const onlyFile13 = openMapped({ ...SEASON_FOLDERS_PREVIEW, files: [PREVIEW_WITH_FILE_13.files.at(-1)!] })

  expect(getOutcome(onlyFile13, TOP_FOLDER_SOURCE, season(2))).toEqual({
    text: 'Not possible: the position is past the last episode',
    lines: [{ start: { kind: 'folder', id: TOP_FOLDER }, end: { kind: 'season', id: 2 } }],
    isRefused: true,
    action: { kind: 'mapFromPort', port: { kind: 'folder', id: TOP_FOLDER }, target: season(2) },
  })
})

test('a folder without a video that a folder action takes is refused', () => {
  const extras: DragSource = { kind: 'folder', folderId: `${TOP_FOLDER}/Extras` }

  expect(getOutcome(openMapped(SEASON_FOLDERS_PREVIEW), extras, episode(1, 1))).toMatchObject({
    text: 'Not possible: no video of the folder takes part',
    isRefused: true,
    action: { kind: 'mapFromPort', port: { kind: 'folder', id: `${TOP_FOLDER}/Extras` }, target: episode(1, 1) },
  })
})

test('the episode end of a line over no target says that a drop on empty space removes the link', () => {
  const outcome = getOutcome(openMapped(SEASON_FOLDERS_PREVIEW), END_OF_08, null)

  expect(outcome).toEqual({
    text: 'Drop on empty space to remove the link to S02E08',
    lines: [],
    isRefused: false,
    action: { kind: 'removeEnd', path: getNumberedPath('08'), episode: { seasonNumber: 2, episodeNumber: 8 } },
  })
})

test('the episode end of a line over another episode moves the link there', () => {
  const outcome = getOutcome(openMapped(SEASON_FOLDERS_PREVIEW), END_OF_08, episode(2, 10))

  expect(outcome).toEqual({
    text: 'Move the link to S02E10',
    lines: [{ start: { kind: 'file', id: getNumberedPath('08') }, end: { kind: 'episode', id: 'S02E10' } }],
    isRefused: false,
    action: {
      kind: 'moveEnd',
      path: getNumberedPath('08'),
      from: { seasonNumber: 2, episodeNumber: 8 },
      to: { seasonNumber: 2, episodeNumber: 10 },
    },
  })
})

test('the episode end of a line over an episode that leaves a gap in the link is refused', () => {
  const mapped = openMapped(SEASON_FOLDERS_PREVIEW, {
    kind: 'setCode',
    path: getNumberedPath('08'),
    text: 'S02E08-E09',
  })

  const outcome = getOutcome(mapped, { ...END_OF_08, episode: { seasonNumber: 2, episodeNumber: 9 } }, episode(2, 11))

  expect(outcome).toMatchObject({
    text: 'Not possible: the episodes do not follow each other',
    isRefused: true,
    action: {
      kind: 'moveEnd',
      path: getNumberedPath('08'),
      from: { seasonNumber: 2, episodeNumber: 9 },
      to: { seasonNumber: 2, episodeNumber: 11 },
    },
  })
})

test('the episode end of a line over a season header is refused, because the header is no empty space', () => {
  const outcome = getOutcome(openMapped(SEASON_FOLDERS_PREVIEW), END_OF_08, season(1))

  expect(outcome).toMatchObject({
    text: 'Not possible: a season takes no end of a line',
    isRefused: true,
    action: null,
  })
  expect(outcome.lines).toEqual([
    { start: { kind: 'file', id: getNumberedPath('08') }, end: { kind: 'season', id: 1 } },
  ])
})

/** The code of the file and the messages of the mapper after the action. */
function getResultOfAction(state: MapperState, path: string, action: MapperAction) {
  const step = getRows(applyMapperAction(state, action))
  const code = getMapperFiles(step).find((file) => file.path === path)!.video!.code
  return { code, messages: step.mapping.messages.map(({ text, tone }) => ({ text, tone })) }
}

test('a release on a refused move sends an action that changes nothing and tells why', () => {
  const state = openState(SEASON_FOLDERS_PREVIEW, { kind: 'setCode', path: getNumberedPath('08'), text: 'S02E08-E09' })
  const source = { ...END_OF_08, episode: { seasonNumber: 2, episodeNumber: 9 } }

  const { action } = getOutcome(getRows(state), source, episode(2, 11))

  expect(getResultOfAction(state, getNumberedPath('08'), action!)).toEqual({
    code: 'S02E08-E09',
    messages: [
      {
        text: 'S02E09 was not moved to S02E11, because the episodes of one file must follow each other.',
        tone: 'bad',
      },
    ],
  })
})

test('a release on a refused Shift add sends an action that changes nothing and tells why', () => {
  const state = openState(SEASON_FOLDERS_PREVIEW)

  const { action } = getOutcome(getRows(state), FILE_08, episode(2, 11), true)

  expect(getResultOfAction(state, getNumberedPath('08'), action!)).toEqual({
    code: 'S02E08',
    messages: [
      {
        text:
          'S02E11 was not added, because the episodes of one file must follow each other. ' +
          'Pick an episode next to S02E08.',
        tone: 'bad',
      },
    ],
  })
})

test('a release of a file without a number on a season header changes nothing and names the file', () => {
  const state = openState(PREVIEW_WITH_UNMAPPED_FILE)

  const { action } = getOutcome(getRows(state), { kind: 'file', path: UNMAPPED_PATH }, season(1))

  expect(getResultOfAction(state, UNMAPPED_PATH, action!)).toEqual({
    code: null,
    messages: [{ text: 'The name of Staff talk [1080p].mkv has no episode number, so nothing changed.', tone: 'bad' }],
  })
})

test.each([
  [44, 44, 444, -1],
  [84, 44, 444, -1],
  [85, 44, 444, 0],
  [243, 44, 444, 0],
  [403, 44, 444, 0],
  [404, 44, 444, 1],
  [444, 44, 444, 1],
  [20, 44, 444, -1],
  [500, 44, 444, 1],
] as const)('a pointer at %i in a list from %i to %i scrolls in the direction %i', (pointerY, top, bottom, step) => {
  expect(getScrollDirection(pointerY, top, bottom)).toBe(step)
})
