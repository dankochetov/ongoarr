import { expect, test } from 'bun:test'
import { getConflicts } from '../shared/conflicts'
import { formatSingleCode, resolveEpisodeCode } from '../shared/episodes'
import { createLongSeries } from '../shared/episodes.fixture'
import type { PreviewAnswer } from './api'
import { getPressAction } from './episode-rows'
import { getSelectedFiles } from './file-rows'
import { applyMapperAction, getMessageToast } from './mapper-actions'
import type { MapperAction } from './mapper-actions'
import {
  getFolderCheck,
  getFooterFacts,
  getMapperCounts,
  getMapperFiles,
  getShownPaths,
  hasUnsavedWork,
} from './mapper-files'
import type { ArmedPort, MappedPreview, PressTarget } from './mapper-files'
import { applyPreviewResult, openSeriesPicker, startDownload, startPreview } from './mapper-state'
import type { MapperState } from './mapper-state'
import {
  MAPPER_LOADING,
  NESTED_UNMAPPED_PATH,
  NO_NUMBER,
  PREVIEW_WITH_NESTED_UNMAPPED_FILE,
  PREVIEW_WITH_UNMAPPED_FILE,
  SEASON_FOLDERS_PREVIEW,
  TOP_FOLDER,
  UNMAPPED_PATH,
  createLoadedMapper,
  createVideoFile,
  getNumberedPath,
  getTreeFile,
} from './stories/preview-fixture'

/** A press on the toggle of a folder. */
function pressFolderToggle(state: MapperState, folderId: string): MapperState {
  return applyMapperAction(state, { kind: 'toggleFolder', folderId })
}

const SAMPLE_PATH = `${TOP_FOLDER}/sample.mkv`
const FONT_PATH = `${TOP_FOLDER}/Fonts/Harbor Sans.ttf`
const SEASON_ONE = `${TOP_FOLDER}/Season 1`
const PATH_OF_S01E03 = `${SEASON_ONE}/Moonlit Harbor S01E03 [1080p].mkv`
const PATH_OF_S01E05 = `${SEASON_ONE}/Moonlit Harbor S01E05 [1080p].mkv`
const PATH_OF_S01E12 = `${SEASON_ONE}/Moonlit Harbor S01E12 [1080p].mkv`
const NO_CODE_ERROR = 'This is no episode code. Write a code such as S02E09, S02E09-E10 or S01E20-S02E01.'

function openFixture(preview: PreviewAnswer = SEASON_FOLDERS_PREVIEW): MapperState {
  return createLoadedMapper(preview)
}

function applyActions(state: MapperState, ...actions: MapperAction[]): MapperState {
  return actions.reduce(applyMapperAction, state)
}

function getMapped(state: MapperState): MappedPreview {
  if (state.step.kind !== 'loaded') throw new Error('The mapper shows no mapped.')
  return state.step
}

function episode(seasonNumber: number, episodeNumber: number) {
  return { seasonNumber, episodeNumber }
}

function linkFile(path: string, seasonNumber: number, episodeNumber: number): MapperAction {
  return { kind: 'linkFile', path, episode: episode(seasonNumber, episodeNumber) }
}

function toggleFile(path: string): MapperAction {
  return { kind: 'toggleFile', path }
}

const TOP_FOLDER_PORT: ArmedPort = { kind: 'folder', id: TOP_FOLDER }

function episodeTarget(seasonNumber: number, episodeNumber: number): PressTarget {
  return { kind: 'episode', episode: episode(seasonNumber, episodeNumber) }
}

function mapFromPort(port: ArmedPort, target: PressTarget): MapperAction {
  return { kind: 'mapFromPort', port, target }
}

function moveEnd(path: string, from: [number, number], to: [number, number]): MapperAction {
  return { kind: 'moveEnd', path, from: episode(...from), to: episode(...to) }
}

function removeEnd(path: string, [seasonNumber, episodeNumber]: [number, number]): MapperAction {
  return { kind: 'removeEnd', path, episode: episode(seasonNumber, episodeNumber) }
}

function setCode(path: string, text: string): MapperAction {
  return { kind: 'setCode', path, text }
}

/** The code and the tick of a video file. */
function getLink(state: MapperState, path: string): [string | null, boolean] {
  const { code, isSelected } = getMapperFiles(getMapped(state)).find((file) => file.path === path)!.video!
  return [code, isSelected]
}

/** The paths without the top folder. */
function getShortPaths(paths: Iterable<string>): string[] {
  return [...paths].map((path) => path.slice(TOP_FOLDER.length + 1))
}

/** The ticked files in name order, without the top folder. */
function getTickedFiles(state: MapperState): string[] {
  const files = getMapperFiles(getMapped(state))
  return getShortPaths(files.filter((file) => file.video?.isSelected).map((file) => file.path))
}

function getState(state: MapperState, path: string) {
  const mapped = getMapped(state)
  const preview = { files: getMapperFiles(mapped), episodes: mapped.preview.episodes }
  return getTreeFile(preview, path.slice(path.lastIndexOf('/') + 1)).video!.state
}

function getStateConflicts(state: MapperState) {
  return getConflicts(getSelectedFiles(getMapperFiles(getMapped(state))))
}

const getMessages = (state: MapperState) => getMapped(state).mapping.messages
const getProblemList = (state: MapperState) => getMapped(state).mapping.problems
const getWrongCodes = (state: MapperState) => getMapped(state).mapping.wrongCodes
const hasWork = (state: MapperState) => hasUnsavedWork(getMapped(state).mapping)

test('a ticked file that moves to an episode that Sonarr has loses its tick', () => {
  const state = applyActions(openFixture(), linkFile(getNumberedPath('08'), 1, 1))

  expect(getLink(state, getNumberedPath('08'))).toEqual(['S01E01', false])
  expect(getState(state, getNumberedPath('08'))).toBe('inSonarr')
})

test('a link made by hand to a missing episode ticks the file, and a link to an episode with a file does not', () => {
  // File 08 leaves the missing episode S02E08 first, so that the next link to it makes no conflict.
  const state = applyActions(
    openFixture(),
    linkFile(getNumberedPath('08'), 1, 1),
    linkFile(getNumberedPath('07'), 2, 8),
    linkFile(getNumberedPath('06'), 1, 2),
  )

  expect(getLink(state, getNumberedPath('07'))).toEqual(['S02E08', true])
  expect(getState(state, getNumberedPath('07'))).toBe('downloads')
  expect(getLink(state, getNumberedPath('06'))).toEqual(['S01E02', false])
  expect(getMessages(state)).toEqual([])
})

test('a link to an episode that has not aired is made, ticks the file and gives a warning with the code', () => {
  const state = applyActions(openFixture(), linkFile(getNumberedPath('07'), 2, 10))

  expect(getLink(state, getNumberedPath('07'))).toEqual(['S02E10', true])
  expect(getState(state, getNumberedPath('07'))).toBe('notAired')
  expect(getMessages(state)).toEqual([
    { text: 'S02E10 has not aired yet. Check that the file holds this episode.', tone: 'bad', undoStepId: null },
  ])
})

test('a code for several episodes that have not aired gives one warning with every code', () => {
  const state = applyActions(openFixture(), setCode(getNumberedPath('09'), 'S02E09-E11'))

  expect(getMessages(state)).toEqual([
    {
      text: 'S02E10, S02E11 have not aired yet. Check that the file holds these episodes.',
      tone: 'bad',
      undoStepId: null,
    },
  ])
})

test('a file gets several episodes that follow each other, also over a season end', () => {
  const state = applyActions(
    openFixture(),
    { kind: 'addEpisode', path: getNumberedPath('05'), episode: episode(2, 6) },
    { kind: 'addEpisode', path: getNumberedPath('05'), episode: episode(2, 4) },
    { kind: 'addEpisode', path: PATH_OF_S01E12, episode: episode(2, 1) },
  )

  expect(getLink(state, getNumberedPath('05'))).toEqual(['S02E04-E06', false])
  expect(getLink(state, PATH_OF_S01E12)).toEqual(['S01E12-S02E01', false])
})

test('an added episode that leaves a gap changes nothing and gives a message that says why', () => {
  const before = openFixture()
  const state = applyActions(before, { kind: 'addEpisode', path: getNumberedPath('09'), episode: episode(2, 11) })

  expect(getMapperFiles(getMapped(state))).toEqual(getMapperFiles(getMapped(before)))
  expect(hasWork(state)).toBe(false)
  expect(getMessages(state)).toEqual([
    {
      text: 'S02E11 was not added, because the episodes of one file must follow each other. Pick an episode next to S02E09.',
      tone: 'bad',
      undoStepId: null,
    },
  ])
})

test('the messages of a state are those of the last action alone', () => {
  const refused = applyActions(openFixture(), {
    kind: 'addEpisode',
    path: getNumberedPath('09'),
    episode: episode(2, 11),
  })

  expect(getMessages(refused)).toHaveLength(1)
  expect(getMessages(applyActions(refused, toggleFile(getNumberedPath('05'))))).toEqual([])
  expect(getMessages(applyActions(refused, { kind: 'setFilter', filter: 'missing' }))).toEqual([])
  expect(getMessages(applyActions(refused, { kind: 'selectMissing' }))).toEqual([])
})

test('the warning names only the episodes that the action linked', () => {
  const state = applyActions(openFixture(), linkFile(getNumberedPath('07'), 2, 10), {
    kind: 'addEpisode',
    path: getNumberedPath('07'),
    episode: episode(2, 11),
  })

  expect(getLink(state, getNumberedPath('07'))).toEqual(['S02E10-E11', true])
  expect(getMessages(state)).toEqual([
    { text: 'S02E11 has not aired yet. Check that the file holds this episode.', tone: 'bad', undoStepId: null },
  ])
})

test('the rule for the tick after a change of links selects no second version', () => {
  // File 08 has no version suffix, so '09v2' is its second version on the missing episode S02E08.
  const onLinkedEpisode = applyActions(openFixture(), setCode(getNumberedPath('09v2'), 'S02E08'))
  // No other file is linked to S02E10, so '09v2' is an ordinary file there.
  const onFreeEpisode = applyActions(openFixture(), setCode(getNumberedPath('09v2'), 'S02E10'))

  expect(getLink(onLinkedEpisode, getNumberedPath('09v2'))).toEqual(['S02E08', false])
  expect(getLink(onFreeEpisode, getNumberedPath('09v2'))).toEqual(['S02E10', true])
})

test('every video row can be ticked, also an unmapped video, an extra and a second version', () => {
  const state = applyActions(
    openFixture(PREVIEW_WITH_UNMAPPED_FILE),
    toggleFile(UNMAPPED_PATH),
    toggleFile(SAMPLE_PATH),
    toggleFile(getNumberedPath('09v2')),
  )

  expect(getTickedFiles(state)).toEqual([
    'Moonlit Harbor - 08 [1080p].mkv',
    'Moonlit Harbor - 09 [1080p].mkv',
    'Moonlit Harbor - 09v2 [1080p].mkv',
    'sample.mkv',
    'Staff talk [1080p].mkv',
  ])
})

test('a second press on the check box of a file clears its tick', () => {
  const state = applyActions(openFixture(), toggleFile(getNumberedPath('08')))

  expect(getTickedFiles(state)).toEqual(['Moonlit Harbor - 09 [1080p].mkv'])
})

test('a file that is not a video gets no tick', () => {
  const state = applyActions(openFixture(), toggleFile(FONT_PATH))

  expect(getMapped(state).mapping.selectedPaths).toEqual(new Set([getNumberedPath('08'), getNumberedPath('09')]))
  expect(hasWork(state)).toBe(false)
})

test('a ticked video without a link blocks the download until the owner links it or unticks it', () => {
  const ticked = applyActions(openFixture(PREVIEW_WITH_UNMAPPED_FILE), toggleFile(UNMAPPED_PATH))
  const blocked = applyActions(ticked, { kind: 'showProblems' })
  const unticked = applyActions(blocked, toggleFile(UNMAPPED_PATH))
  // A running job covers S02E07, so the link makes no conflict and no tick.
  const linked = applyActions(blocked, linkFile(UNMAPPED_PATH, 2, 7))

  expect(getProblemList(blocked)).toEqual([
    {
      path: UNMAPPED_PATH,
      text: 'Staff talk [1080p].mkv is selected and has no episode. Link it to an episode or clear its tick.',
    },
  ])
  expect(getProblemList(unticked)).toEqual([])
  expect(getProblemList(applyActions(unticked, { kind: 'showProblems' }))).toEqual([])
  expect(getProblemList(linked)).toEqual([])
  expect(getProblemList(applyActions(linked, { kind: 'showProblems' }))).toEqual([])
})

test('a tick that makes a conflict gives a message with the episode and the files', () => {
  const state = applyActions(openFixture(), toggleFile(getNumberedPath('09v2')))

  expect(getStateConflicts(state)).toEqual([
    { code: 'S02E09', paths: [getNumberedPath('09'), getNumberedPath('09v2')] },
  ])
  expect(getState(state, getNumberedPath('09'))).toBe('conflict')
  expect(getState(state, getNumberedPath('09v2'))).toBe('conflict')
  expect(getMessages(state)).toEqual([
    {
      text: 'S02E09 has 2 selected files: Moonlit Harbor - 09 [1080p].mkv, Moonlit Harbor - 09v2 [1080p].mkv. Keep one file for each episode.',
      tone: 'neutral',
      undoStepId: null,
    },
  ])
})

test('a link made by hand that makes a conflict gives the same message', () => {
  const state = applyActions(openFixture(), linkFile(getNumberedPath('07'), 2, 9))

  expect(getMessages(state)).toEqual([
    {
      text: 'S02E09 has 2 selected files: Moonlit Harbor - 07 [1080p].mkv, Moonlit Harbor - 09 [1080p].mkv. Keep one file for each episode.',
      tone: 'neutral',
      undoStepId: null,
    },
  ])
})

test('an action that takes a file out of a conflict gives no message', () => {
  const twoFilesBefore = applyActions(openFixture(), linkFile(getNumberedPath('07'), 2, 9))
  const threeFiles = applyActions(twoFilesBefore, toggleFile(getNumberedPath('09v2')))
  const twoFiles = applyActions(threeFiles, toggleFile(getNumberedPath('07')))

  expect(getStateConflicts(twoFiles)).toEqual([
    { code: 'S02E09', paths: [getNumberedPath('09'), getNumberedPath('09v2')] },
  ])
  expect(getMessages(twoFiles)).toEqual([])
})

test('Keep this one leaves one file of a conflict ticked and ends the conflict', () => {
  const twoFiles = applyActions(openFixture(), linkFile(getNumberedPath('07'), 2, 9))
  const threeFiles = applyActions(twoFiles, toggleFile(getNumberedPath('09v2')))
  const state = applyActions(threeFiles, { kind: 'keepThisOne', path: getNumberedPath('09v2') })

  expect(getMapperCounts(getMapped(threeFiles)).conflicts).toBe(1)
  expect(getTickedFiles(state)).toEqual(['Moonlit Harbor - 08 [1080p].mkv', 'Moonlit Harbor - 09v2 [1080p].mkv'])
  expect(getStateConflicts(state)).toEqual([])
})

test('a new code in another spelling sets the link and adds one undo step', () => {
  const state = applyActions(openFixture(), setCode(getNumberedPath('07'), 's2e8'))
  const undone = applyActions(state, { kind: 'undo' })

  expect(getLink(state, getNumberedPath('07'))).toEqual(['S02E08', true])
  expect(getLink(undone, getNumberedPath('07'))).toEqual(['S02E07', false])
  expect(hasWork(undone)).toBe(false)
})

test('a code with two seasons is accepted', () => {
  const state = applyActions(openFixture(), setCode(getNumberedPath('01'), 'S01E12-S02E01'))

  expect(getLink(state, getNumberedPath('01'))).toEqual(['S01E12-S02E01', false])
})

test('an empty code removes the link, the file loses its tick, and the message offers Undo', () => {
  const state = applyActions(openFixture(), setCode(getNumberedPath('08'), '  '))
  const [message] = getMessages(state)

  expect(getLink(state, getNumberedPath('08'))).toEqual([null, false])
  expect(getState(state, getNumberedPath('08'))).toBe('notMapped')
  expect(getMessages(state)).toHaveLength(1)
  expect(message).toMatchObject({
    text: 'Removed the link of Moonlit Harbor - 08 [1080p].mkv to S02E08.',
    tone: 'neutral',
  })
  expect(message!.undoStepId).not.toBeNull()
})

test.each([
  ['episode 8', 'notACode'],
  ['S02E09-E08', 'lastNotAfterFirst'],
  ['S02E13', 'noSuchEpisode'],
] as const)('the wrong code %p changes no link, and the state keeps the typed text with its error', (text, cause) => {
  const state = applyActions(openFixture(), setCode(getNumberedPath('07'), text))

  expect(getLink(state, getNumberedPath('07'))).toEqual(['S02E07', false])
  expect(getWrongCodes(state)).toEqual(new Map([[getNumberedPath('07'), { text, cause }]]))
  expect(hasWork(state)).toBe(true)
  expect(getProblemList(applyActions(state, { kind: 'showProblems' }))).toMatchObject([{ path: getNumberedPath('07') }])
})

test('the same wrong code typed again keeps the problem list', () => {
  const wrongCode = setCode(getNumberedPath('07'), 'episode 8')
  const withProblems = applyActions(openFixture(), wrongCode, { kind: 'showProblems' })

  const typedAgain = applyActions(withProblems, wrongCode)

  expect(getProblemList(typedAgain)).toEqual(getProblemList(withProblems))
  expect(getProblemList(typedAgain)).toHaveLength(1)
})

test('a wrong code stays with its error over later actions, and both go when the owner links the file', () => {
  const wrong = applyActions(
    openFixture(),
    setCode(getNumberedPath('07'), 'episode 8'),
    toggleFile(getNumberedPath('05')),
    setCode(getNumberedPath('06'), 'S02E05'),
    { kind: 'selectNone' },
  )
  const linked = applyActions(wrong, linkFile(getNumberedPath('07'), 2, 6))

  expect(getWrongCodes(wrong)).toEqual(new Map([[getNumberedPath('07'), { text: 'episode 8', cause: 'notACode' }]]))
  expect(getWrongCodes(linked)).toEqual(new Map())
  expect(getLink(linked, getNumberedPath('07'))).toEqual(['S02E06', false])
})

test('the code of the current link typed over a wrong code ends the error and adds no undo step', () => {
  const wrong = applyActions(openFixture(), setCode(getNumberedPath('07'), 'episode 8'))
  const state = applyActions(wrong, setCode(getNumberedPath('07'), 's2e7'))

  expect(getWrongCodes(state)).toEqual(new Map())
  expect(getLink(state, getNumberedPath('07'))).toEqual(['S02E07', false])
  expect(hasWork(state)).toBe(false)
})

test('the check box of a folder ticks every video below it that the filter shows, also an unmapped video', () => {
  const state = applyActions(
    openFixture(PREVIEW_WITH_UNMAPPED_FILE),
    { kind: 'removeLink', path: PATH_OF_S01E03 },
    { kind: 'setFilter', filter: 'notMapped' },
    { kind: 'toggleFolderFiles', folderId: TOP_FOLDER },
  )

  // The filter hides the files 08 and 09, which keep their ticks. It shows no extra and no linked file.
  expect(getTickedFiles(state)).toEqual([
    'Moonlit Harbor - 08 [1080p].mkv',
    'Moonlit Harbor - 09 [1080p].mkv',
    'Season 1/Moonlit Harbor S01E03 [1080p].mkv',
    'Staff talk [1080p].mkv',
  ])
  expect(getFolderCheck(getMapped(state), TOP_FOLDER)).toBe('checked')
})

test('the check box of a checked folder clears only the ticks of the files that the filter shows', () => {
  const state = applyActions(
    openFixture(PREVIEW_WITH_UNMAPPED_FILE),
    { kind: 'setFilter', filter: 'notMapped' },
    { kind: 'toggleFolderFiles', folderId: TOP_FOLDER },
    { kind: 'toggleFolderFiles', folderId: TOP_FOLDER },
  )

  expect(getTickedFiles(state)).toEqual(['Moonlit Harbor - 08 [1080p].mkv', 'Moonlit Harbor - 09 [1080p].mkv'])
  expect(getFolderCheck(getMapped(state), TOP_FOLDER)).toBe('unchecked')
})

test('under All the check box of a folder ticks every video below it at any depth', () => {
  const state = applyActions(openFixture(), { kind: 'toggleFolderFiles', folderId: TOP_FOLDER })

  expect(getFooterFacts(getMapped(state)).selectedFileCount).toBe(24)
  expect(getFolderCheck(getMapped(state), SEASON_ONE)).toBe('checked')
})

test('Select missing ticks exactly the files that the filter Missing shows', () => {
  // The files 07, 09 and 09v2 are linked to the missing episode S02E09, and file 01 is ticked by hand.
  const state = applyActions(openFixture(), linkFile(getNumberedPath('07'), 2, 9), toggleFile(getNumberedPath('01')), {
    kind: 'selectMissing',
  })
  const mapped = getMapped(state)

  expect(getTickedFiles(state)).toEqual(['Moonlit Harbor - 07 [1080p].mkv', 'Moonlit Harbor - 08 [1080p].mkv'])
  expect(getShortPaths(getShownPaths(mapped, 'missing'))).toEqual([
    'Moonlit Harbor - 07 [1080p].mkv',
    'Moonlit Harbor - 08 [1080p].mkv',
  ])
  expect(getMapperCounts(mapped).missing).toBe(2)
  expect(getFooterFacts(mapped).selectedFileCount).toBe(2)
  expect(getStateConflicts(state)).toEqual([])
})

test('Select all linked ticks one file for each episode and makes no conflict', () => {
  const state = applyActions(openFixture(), linkFile(getNumberedPath('07'), 2, 9), { kind: 'selectAllLinked' })

  // The files 01 to 08 and the 12 files of the folder 'Season 1'. File 09 shares its episode with file 07.
  expect(getFooterFacts(getMapped(state)).selectedFileCount).toBe(20)
  expect(getTickedFiles(state)).not.toContain('Moonlit Harbor - 09 [1080p].mkv')
  expect(getTickedFiles(state)).not.toContain('Moonlit Harbor - 09v2 [1080p].mkv')
  expect(getStateConflicts(state)).toEqual([])
  expect(getMessages(state)).toEqual([])
})

test('Select none clears every tick', () => {
  expect(getTickedFiles(applyActions(openFixture(), { kind: 'selectNone' }))).toEqual([])
})

/** A mapper with a conflict on S02E09 and a wrong code for file 07, after a press on the confirm button. */
function openBlockedMapper(): MapperState {
  const withConflict = applyActions(openFixture(), toggleFile(getNumberedPath('09v2')))
  return applyActions(withConflict, setCode(getNumberedPath('07'), 'episode 8'), { kind: 'showProblems' })
}

test('a blocked download shows the problem list, and the list goes away with the next change', () => {
  const blocked = openBlockedMapper()

  expect(getProblemList(blocked)).toEqual([
    { path: getNumberedPath('09'), text: 'S02E09 has 2 selected files. Keep one of them.' },
    { path: getNumberedPath('07'), text: `Moonlit Harbor - 07 [1080p].mkv: ${NO_CODE_ERROR}` },
  ])
  expect(getProblemList(applyActions(blocked, { kind: 'keepThisOne', path: getNumberedPath('09') }))).toEqual([])
  expect(getProblemList(applyActions(blocked, setCode(getNumberedPath('07'), 's2e7')))).toEqual([])
  expect(getProblemList(applyActions(blocked, setCode(getNumberedPath('06'), 'episode 6')))).toEqual([])
  expect(getProblemList(applyActions(blocked, { kind: 'setFilter', filter: 'conflicts' }))).toHaveLength(2)
})

test('undo and redo clear the problem list and the wrong codes', () => {
  const undone = applyActions(openBlockedMapper(), { kind: 'undo' })
  const blockedAgain = applyActions(undone, setCode(getNumberedPath('07'), 'episode 8'), { kind: 'showProblems' })
  const redone = applyActions(blockedAgain, { kind: 'redo' })

  expect(getProblemList(undone)).toEqual([])
  expect(getWrongCodes(undone)).toEqual(new Map())
  expect(getProblemList(redone)).toEqual([])
  expect(getWrongCodes(redone)).toEqual(new Map())
})

test('a press on the confirm button shows no problem list for a mapping without a problem', () => {
  expect(getProblemList(applyActions(openFixture(), { kind: 'showProblems' }))).toEqual([])
})

function getExpandedFolders(state: MapperState): string[] {
  if (state.step.kind !== 'loaded') throw new Error('The mapper shows no rows.')
  return [...state.step.expandedFolderIds].sort()
}

test('Show the file sets the filter to All and expands every folder above the file', () => {
  const opened = openFixture(PREVIEW_WITH_NESTED_UNMAPPED_FILE)
  // No file of the folder 'Recaps' is auto-mapped, so it starts collapsed. The owner collapses 'Season 1' too.
  const collapsed = applyActions(pressFolderToggle(opened, SEASON_ONE), { kind: 'setFilter', filter: 'conflicts' })

  const shown = applyActions(collapsed, { kind: 'showFile', path: NESTED_UNMAPPED_PATH })

  expect(getExpandedFolders(collapsed)).toEqual([TOP_FOLDER])
  expect(getExpandedFolders(shown)).toEqual([TOP_FOLDER, SEASON_ONE, `${SEASON_ONE}/Recaps`])
  expect(getMapped(shown).mapping.filter).toBe('all')
  expect(getShownPaths(getMapped(shown)).has(NESTED_UNMAPPED_PATH)).toBe(true)
})

test('Show the file keeps the problem list, the links, the ticks and the history', () => {
  const shown = applyActions(openBlockedMapper(), { kind: 'showFile', path: getNumberedPath('09') })

  expect(getProblemList(shown)).toEqual([
    { path: getNumberedPath('09'), text: 'S02E09 has 2 selected files. Keep one of them.' },
    { path: getNumberedPath('07'), text: `Moonlit Harbor - 07 [1080p].mkv: ${NO_CODE_ERROR}` },
  ])
  expect(getLink(shown, getNumberedPath('09'))).toEqual(['S02E09', true])
  expect(getLink(shown, getNumberedPath('09v2'))).toEqual(['S02E09', true])
  expect(getWrongCodes(shown)).toEqual(new Map([[getNumberedPath('07'), { text: 'episode 8', cause: 'notACode' }]]))
  // The file 09 stands in the top folder, so no other folder gets expanded.
  expect(getExpandedFolders(shown)).toEqual([TOP_FOLDER, SEASON_ONE])

  // The tick of the file 09v2 is still the one step of the history.
  const undone = applyActions(shown, { kind: 'undo' })
  expect(getLink(undone, getNumberedPath('09v2'))).toEqual(['S02E09', false])
  expect(hasWork(undone)).toBe(false)
})

test('Show the file changes nothing for a file that is not a video', () => {
  const state = applyActions(openFixture(), { kind: 'setFilter', filter: 'missing' })

  const shown = applyActions(state, { kind: 'showFile', path: FONT_PATH })

  expect(getMapped(shown).mapping.filter).toBe('missing')
  expect(getExpandedFolders(shown)).toEqual([TOP_FOLDER, SEASON_ONE])
})

test('a mapper holds unsaved work with a step that can be undone or with a wrong code', () => {
  expect(hasWork(openFixture())).toBe(false)
  expect(hasWork(applyActions(openFixture(), toggleFile(getNumberedPath('05'))))).toBe(true)
  expect(hasWork(applyActions(openFixture(), toggleFile(getNumberedPath('05')), { kind: 'undo' }))).toBe(false)
  expect(hasWork(applyActions(openFixture(), setCode(getNumberedPath('07'), 'episode 8')))).toBe(true)
  expect(hasWork(applyActions(openFixture(), setCode(getNumberedPath('07'), 'S02E10')))).toBe(true)
  expect(hasWork(applyActions(openFixture(), { kind: 'removeLink', path: getNumberedPath('08') }))).toBe(true)
})

test('the filter, the view, a collapsed season and the highlighted episode are no unsaved work', () => {
  const viewChanges: MapperAction[] = [
    { kind: 'setFilter', filter: 'missing' },
    { kind: 'setView', view: 'lines' },
    toggleSeason(1),
    highlightEpisode('S02E08'),
  ]

  for (const action of viewChanges) expect(hasWork(applyActions(openFixture(), action))).toBe(false)
  expect(hasWork(applyActions(openFixture(), ...viewChanges))).toBe(false)
})

test('a link that a range action changed is unsaved work until the action is undone', () => {
  // The files 08 and 09 are ticked. By number they land on S02E09 and S02E10.
  const mapped = applyActions(openFixture(), mapFrom(2, 9))

  expect(getLink(mapped, getNumberedPath('08'))).toEqual(['S02E09', true])
  expect(hasWork(mapped)).toBe(true)
  expect(hasWork(applyActions(mapped, { kind: 'undo' }))).toBe(false)
})

const getCollapsedSeasons = (state: MapperState) => [...getMapped(state).mapping.collapsedSeasons]
const getHighlightedCode = (state: MapperState) => getMapped(state).mapping.highlightedCode

function toggleSeason(seasonNumber: number): MapperAction {
  return { kind: 'toggleSeason', seasonNumber }
}

function highlightEpisode(code: string): MapperAction {
  return { kind: 'highlightEpisode', code }
}

test('the seasons start expanded, and a press on a season header collapses and expands its season', () => {
  const opened = openFixture()
  expect(getCollapsedSeasons(opened)).toEqual([])

  const collapsed = applyActions(opened, toggleSeason(2), toggleSeason(0))
  expect(getCollapsedSeasons(collapsed)).toEqual([2, 0])

  expect(getCollapsedSeasons(applyActions(collapsed, toggleSeason(2)))).toEqual([0])
})

test('a press on an episode highlights it, and a second press on it ends the highlight', () => {
  const opened = openFixture()
  expect(getHighlightedCode(opened)).toBeNull()

  const highlighted = applyActions(opened, highlightEpisode('S02E08'))
  expect(getHighlightedCode(highlighted)).toBe('S02E08')
  const moved = applyActions(highlighted, highlightEpisode('S02E09'))
  expect(getHighlightedCode(moved)).toBe('S02E09')

  expect(getHighlightedCode(applyActions(moved, highlightEpisode('S02E09')))).toBeNull()
})

test('the view, a collapsed season and a highlighted episode are no unsaved work and change no link', () => {
  const opened = openFixture()
  expect(opened.view).toBe('list')
  const changed = applyActions(opened, { kind: 'setView', view: 'lines' }, toggleSeason(1), highlightEpisode('S02E08'))

  expect(changed.view).toBe('lines')
  expect(hasWork(changed)).toBe(false)
  expect(getTickedFiles(changed)).toEqual(['Moonlit Harbor - 08 [1080p].mkv', 'Moonlit Harbor - 09 [1080p].mkv'])
  expect(getLink(changed, getNumberedPath('08'))).toEqual(['S02E08', true])
})

test('the owner switches to the lines and back to the list', () => {
  const lines = applyActions(openFixture(), { kind: 'setView', view: 'lines' })

  expect(applyActions(lines, { kind: 'setView', view: 'list' }).view).toBe('list')
})

const CHANGING_ACTIONS: [string, MapperAction][] = [
  ['a link to an episode', linkFile(getNumberedPath('07'), 2, 9)],
  ['an added episode', { kind: 'addEpisode', path: getNumberedPath('09'), episode: episode(2, 10) }],
  ['a removed link', { kind: 'removeLink', path: getNumberedPath('08') }],
  ['a typed code', setCode(getNumberedPath('01'), 'S01E12-S02E01')],
  ['a tick on a file', toggleFile(getNumberedPath('05'))],
  ['a tick on a folder', { kind: 'toggleFolderFiles', folderId: SEASON_ONE }],
  ['Select missing', { kind: 'selectMissing' }],
  ['Select all linked', { kind: 'selectAllLinked' }],
  ['Select none', { kind: 'selectNone' }],
  ['Keep this one', { kind: 'keepThisOne', path: getNumberedPath('09v2') }],
  ['a moved end', moveEnd(getNumberedPath('07'), [2, 7], [2, 12])],
  ['a removed end', removeEnd(getNumberedPath('08'), [2, 8])],
  ['a folder action', mapFromPort(TOP_FOLDER_PORT, episodeTarget(2, 2))],
]

test.each(CHANGING_ACTIONS)('undo and redo restore links and ticks exactly after %s', (_, action) => {
  // The files 01 and 09v2 are ticked by hand, so that each action of the list changes a link or a tick.
  const before = applyActions(openFixture(), toggleFile(getNumberedPath('09v2')), toggleFile(getNumberedPath('01')))
  const after = applyActions(before, action)
  const undone = applyActions(after, { kind: 'undo' })

  expect(getMapperFiles(getMapped(after))).not.toEqual(getMapperFiles(getMapped(before)))
  expect(getMapperFiles(getMapped(undone))).toEqual(getMapperFiles(getMapped(before)))
  expect(getMapperFiles(getMapped(applyActions(undone, { kind: 'redo' })))).toEqual(getMapperFiles(getMapped(after)))
})

const ACTIONS_WITHOUT_CHANGE: [string, MapperAction][] = [
  ['Select missing on the same selection', { kind: 'selectMissing' }],
  ['the same code in another spelling', setCode(getNumberedPath('08'), 's2e8')],
  ['the episode that is already picked', linkFile(getNumberedPath('08'), 2, 8)],
  ['an episode that the file already has', { kind: 'addEpisode', path: getNumberedPath('08'), episode: episode(2, 8) }],
  ['an end moved to its own episode', moveEnd(getNumberedPath('08'), [2, 8], [2, 8])],
  ['a folder on the episode that gives the links it has', mapFromPort(TOP_FOLDER_PORT, episodeTarget(2, 1))],
  ['Keep this one without a conflict', { kind: 'keepThisOne', path: getNumberedPath('08') }],
  ['a tick on a folder without a video', { kind: 'toggleFolderFiles', folderId: `${TOP_FOLDER}/Fonts` }],
  ['undo without a step', { kind: 'undo' }],
  ['redo without a step', { kind: 'redo' }],
  ['the Undo of a toast without its step', { kind: 'undoToastStep', stepId: 1 }],
]

test.each(ACTIONS_WITHOUT_CHANGE)('%s changes no link and no tick and adds no undo step', (_, action) => {
  const before = openFixture()
  const after = applyActions(before, action)

  expect(getMapperFiles(getMapped(after))).toEqual(getMapperFiles(getMapped(before)))
  expect(hasWork(after)).toBe(false)
})

test('the history keeps the newest 100 steps', () => {
  // 101 ticks and clears of one file. The first press ticks it, and the last press ticks it again.
  let state = openFixture()
  for (let press = 1; press <= 101; press += 1) state = applyActions(state, toggleFile(getNumberedPath('05')))
  for (let undo = 1; undo <= 100; undo += 1) state = applyActions(state, { kind: 'undo' })

  // After 100 undos the state is the one after the first press, and no older step is left.
  expect(getLink(state, getNumberedPath('05'))).toEqual(['S02E05', true])
  expect(hasWork(state)).toBe(false)
  expect(getLink(applyActions(state, { kind: 'undo' }), getNumberedPath('05'))).toEqual(['S02E05', true])
})

test('a new action clears the redo steps', () => {
  const state = applyActions(
    openFixture(),
    toggleFile(getNumberedPath('05')),
    { kind: 'undo' },
    toggleFile(getNumberedPath('06')),
    { kind: 'redo' },
  )

  expect(getTickedFiles(state)).toEqual([
    'Moonlit Harbor - 06 [1080p].mkv',
    'Moonlit Harbor - 08 [1080p].mkv',
    'Moonlit Harbor - 09 [1080p].mkv',
  ])
})

test('the Undo of a toast restores the state before its step, and the later steps become redo steps', () => {
  const before = openFixture()
  const removed = applyActions(before, { kind: 'removeLink', path: getNumberedPath('07') })
  const [message] = getMessages(removed)
  const later = applyActions(removed, toggleFile(getNumberedPath('05')), linkFile(getNumberedPath('06'), 1, 2))
  const restored = applyActions(later, { kind: 'undoToastStep', stepId: message!.undoStepId! })
  const redone = applyActions(restored, { kind: 'redo' }, { kind: 'redo' }, { kind: 'redo' })

  expect(message!.text).toBe('Removed the link of Moonlit Harbor - 07 [1080p].mkv to S02E07.')
  expect(getLink(later, getNumberedPath('07'))).toEqual([null, false])
  expect(getMapperFiles(getMapped(restored))).toEqual(getMapperFiles(getMapped(before)))
  expect(hasWork(restored)).toBe(false)
  expect(getMapperFiles(getMapped(redone))).toEqual(getMapperFiles(getMapped(later)))
})

test('the Undo of a toast changes nothing when its step is already undone', () => {
  const ticked = applyActions(openFixture(), toggleFile(getNumberedPath('05')))
  const removed = applyActions(ticked, { kind: 'removeLink', path: getNumberedPath('07') })
  const stepId = getMessages(removed)[0]!.undoStepId!
  const undone = applyActions(removed, { kind: 'undo' })

  expect(getTickedFiles(applyActions(undone, { kind: 'undoToastStep', stepId }))).toEqual([
    'Moonlit Harbor - 05 [1080p].mkv',
    'Moonlit Harbor - 08 [1080p].mkv',
    'Moonlit Harbor - 09 [1080p].mkv',
  ])
})

/** The episodes of the fixture 'long series' in the form of a preview answer. None of them has a file. */
const LONG_SERIES_EPISODES: PreviewAnswer['episodes'] = createLongSeries().map((listed) => ({
  seasonNumber: listed.seasonNumber,
  episodeNumber: listed.episodeNumber,
  code: formatSingleCode(listed),
  status: 'missing',
  absoluteNumber: listed.absoluteEpisodeNumber ?? null,
}))

/** The path of a file of the folder 'Series' by the number text of its name, such as '08' or '01-02'. */
function getSeriesPath(numberText: string): string {
  return `Series/Series - ${numberText}.mkv`
}

/** One file for each number, with two digits at least in its name. */
function createNumberedFiles(numbers: readonly number[]): Record<string, number[]> {
  return Object.fromEntries(numbers.map((number) => [getSeriesPath(String(number).padStart(2, '0')), [number]]))
}

/** A mapper with the files of the folder 'Series', all selected. */
function openSelectedSeriesFolder(files: PreviewAnswer['files'], episodes = SEASON_FOLDERS_PREVIEW.episodes) {
  const opened = createLoadedMapper({ ...SEASON_FOLDERS_PREVIEW, files, episodes })
  return applyActions(opened, { kind: 'toggleFolderFiles', folderId: 'Series' })
}

/** Video files without a link, because the numbering counts from a start episode that Sonarr does not have. */
function createUnlinkedFiles(bareNumbersByPath: Record<string, number[]>): PreviewAnswer['files'] {
  return Object.entries(bareNumbersByPath).map(([path, bareNumbers]) =>
    createVideoFile(path, 1_000_000_000, {
      bareNumbers,
      reading: { way: 'absoluteNumber' },
      reason: { kind: 'noSuchStartEpisode', startEpisode: { seasonNumber: 18, episodeNumber: 1 } },
    }),
  )
}

/**
 * A mapper in which every video file is selected and has no link, because the numbering counts from a start
 * episode that Sonarr does not have. Each file is given by its path and by its bare numbers.
 */
function openSelectedFiles(episodes: PreviewAnswer['episodes'], bareNumbersByPath: Record<string, number[]>) {
  return openSelectedSeriesFolder(createUnlinkedFiles(bareNumbersByPath), episodes)
}

function mapFrom(seasonNumber: number, episodeNumber: number): MapperAction {
  return { kind: 'mapSelectedFiles', target: episode(seasonNumber, episodeNumber) }
}

/** The press on the button for the other method in the toast of the last action. */
function mapWithOtherMethod(state: MapperState): MapperAction {
  return { kind: 'mapWithOtherMethod', ...getMessages(state)[0]!.rangeRetry! }
}

function getCodes(state: MapperState, paths: readonly string[]): (string | null)[] {
  return paths.map((path) => getLink(state, path)[0])
}

test('the range action by number maps the files 1 to 25 on S01E01 over the end of season 1', () => {
  const filesByPath = createNumberedFiles(Array.from({ length: 25 }, (_, index) => index + 1))
  const state = applyActions(openSelectedFiles(LONG_SERIES_EPISODES, filesByPath), mapFrom(1, 1))
  const codes = getCodes(state, Object.keys(filesByPath))

  // Season 1 of the fixture has 20 episodes.
  const expectedCodes = [
    ...['S01E01', 'S01E02', 'S01E03', 'S01E04', 'S01E05', 'S01E06', 'S01E07', 'S01E08', 'S01E09', 'S01E10'],
    ...['S01E11', 'S01E12', 'S01E13', 'S01E14', 'S01E15', 'S01E16', 'S01E17', 'S01E18', 'S01E19', 'S01E20'],
    ...['S02E01', 'S02E02', 'S02E03', 'S02E04', 'S02E05'],
  ]
  expect(codes).toEqual(expectedCodes)
  // The server resolves each code of a download request with the same function.
  for (const code of expectedCodes) {
    expect(resolveEpisodeCode(code, LONG_SERIES_EPISODES)).toMatchObject({ episodes: [{ code }] })
  }
  expect(getFooterFacts(getMapped(state)).selectedFileCount).toBe(25)
})

test('the message of a range action names the count, the method and the first and the last pair', () => {
  const filesByPath = createNumberedFiles(Array.from({ length: 25 }, (_, index) => index + 1))
  const state = applyActions(openSelectedFiles(LONG_SERIES_EPISODES, filesByPath), mapFrom(1, 1))

  expect(getMessages(state)).toHaveLength(1)
  expect(getMessages(state)[0]).toMatchObject({
    text: 'Mapped 25 files by number. The first is 01 on S01E01, and the last is 25 on S02E05.',
    tone: 'good',
    undoStepId: null,
    rangeRetry: { method: 'inNameOrder' },
  })
})

test('the message of a range action names its pairs and its codes in episode order, also against name order', () => {
  // None of the three episodes has aired. A text sort puts S01E100 before S01E98.
  const episodes: PreviewAnswer['episodes'] = [98, 99, 100].map((episodeNumber) => ({
    seasonNumber: 1,
    episodeNumber,
    code: `S01E${episodeNumber}`,
    status: 'upcoming',
    absoluteNumber: episodeNumber,
  }))
  // In name order the file with the higher number comes first.
  const selected = openSelectedFiles(episodes, { 'Series/A - 12.mkv': [12], 'Series/B - 10.mkv': [10] })
  const state = applyActions(selected, mapFrom(1, 98))

  expect(getCodes(state, ['Series/A - 12.mkv', 'Series/B - 10.mkv'])).toEqual(['S01E100', 'S01E98'])
  expect(getMessages(state)[0]!.text).toBe(
    'Mapped 2 files by number. The first is 10 on S01E98, and the last is 12 on S01E100. ' +
      'S01E98, S01E100 have not aired yet. Check that the files hold these episodes.',
  )
})

test('a range action with a gap in the numbers leaves the gap, and the lowest number lands on the target', () => {
  const filesByPath = createNumberedFiles([168, 169, 171])
  const state = applyActions(openSelectedFiles(LONG_SERIES_EPISODES, filesByPath), mapFrom(9, 1))

  // No file gets S09E03.
  expect(getCodes(state, Object.keys(filesByPath))).toEqual(['S09E01', 'S09E02', 'S09E04'])
  expect(getMessages(state)[0]!.text).toBe(
    'Mapped 3 files by number. The first is 168 on S09E01, and the last is 171 on S09E04.',
  )
})

test('a range action continues over a season end', () => {
  const filesByPath = createNumberedFiles([187, 188, 189, 190, 191])
  const state = applyActions(openSelectedFiles(LONG_SERIES_EPISODES, filesByPath), mapFrom(9, 20))

  // Season 9 of the fixture has 22 episodes.
  expect(getCodes(state, Object.keys(filesByPath))).toEqual(['S09E20', 'S09E21', 'S09E22', 'S10E01', 'S10E02'])
})

test('a file past the end of the series stays unmapped, and the message names the count of such files', () => {
  const filesByPath = createNumberedFiles([1, 2, 3, 4])
  const state = applyActions(openSelectedFiles(LONG_SERIES_EPISODES, filesByPath), mapFrom(17, 12))

  // Season 17 is the last season of the fixture, and it has 13 episodes. A skipped file keeps its tick.
  expect(Object.keys(filesByPath).map((path) => getLink(state, path))).toEqual([
    ['S17E12', true],
    ['S17E13', true],
    [null, true],
    [null, true],
  ])
  expect(getMessages(state)[0]!.text).toBe(
    'Mapped 2 files by number. The first is 01 on S17E12, and the last is 02 on S17E13. ' +
      '2 files were skipped, because their positions are past the last episode.',
  )
})

test('a range action from a special ends at the last special', () => {
  const filesByPath = createNumberedFiles([1, 2, 3])
  const state = applyActions(openSelectedFiles(LONG_SERIES_EPISODES, filesByPath), mapFrom(0, 1))

  // The fixture has two specials.
  expect(getCodes(state, Object.keys(filesByPath))).toEqual(['S00E01', 'S00E02', null])
  expect(getMessages(state)[0]!.text).toBe(
    'Mapped 2 files by number. The first is 01 on S00E01, and the last is 02 on S00E02. ' +
      '1 file was skipped, because its position is past the last special.',
  )
})

test('with a ticked file without a number the files map in name order, and the message offers Map by number', () => {
  const selected = applyActions(openFixture(PREVIEW_WITH_UNMAPPED_FILE), toggleFile(UNMAPPED_PATH))
  const state = applyActions(selected, mapFrom(2, 8))

  // The ticked unmapped file takes part. It stands after the files 08 and 09 in name order.
  expect(getLink(state, getNumberedPath('08'))).toEqual(['S02E08', true])
  expect(getLink(state, getNumberedPath('09'))).toEqual(['S02E09', true])
  expect(getLink(state, UNMAPPED_PATH)).toEqual(['S02E10', true])
  expect(getMessages(state)).toHaveLength(1)
  expect(getMessages(state)[0]).toMatchObject({
    text:
      'Mapped 3 files in name order. The first is 08 on S02E08, and the last is Staff talk [1080p].mkv on S02E10. ' +
      'S02E10 has not aired yet. Check that the file holds this episode.',
    tone: 'good',
    rangeRetry: { method: 'byNumber' },
  })
})

test('with Map by number chosen in the toast a file without a number keeps its link, and the message counts it', () => {
  const selected = applyActions(openFixture(PREVIEW_WITH_UNMAPPED_FILE), toggleFile(UNMAPPED_PATH))
  const inNameOrder = applyActions(selected, mapFrom(2, 8))
  const state = applyActions(inNameOrder, mapWithOtherMethod(inNameOrder))

  expect(getMapperFiles(getMapped(state))).toEqual(getMapperFiles(getMapped(selected)))
  expect(getLink(state, UNMAPPED_PATH)).toEqual([null, true])
  expect(getMessages(state)[0]).toMatchObject({
    text:
      'Mapped 2 files by number. The first is 08 on S02E08, and the last is 09 on S02E09. ' +
      '1 file was skipped, because its name has no episode number.',
    tone: 'good',
    rangeRetry: { method: 'inNameOrder' },
  })
})

test('Map in name order in a toast replaces exactly the step of that toast, also after later steps', () => {
  const filesByPath = createNumberedFiles([1, 2, 4])
  const paths = Object.keys(filesByPath)
  const selected = openSelectedFiles(LONG_SERIES_EPISODES, filesByPath)
  const byNumber = applyActions(selected, mapFrom(1, 1))
  const later = applyActions(byNumber, toggleFile(paths[2]!), setCode(paths[0]!, 'S03E01'))
  const state = applyActions(later, mapWithOtherMethod(byNumber))

  expect(getCodes(byNumber, paths)).toEqual(['S01E01', 'S01E02', 'S01E04'])
  expect(paths.map((path) => getLink(state, path))).toEqual([
    ['S01E01', true],
    ['S01E02', true],
    ['S01E03', true],
  ])
  expect(getMessages(state)[0]).toMatchObject({
    text: 'Mapped 3 files in name order. The first is 01 on S01E01, and the last is 04 on S01E03.',
    rangeRetry: { method: 'byNumber' },
  })
  // One undo restores the state before the range action, and the two later steps cannot be done again.
  const undone = applyActions(state, { kind: 'undo' })
  expect(getMapperFiles(getMapped(undone))).toEqual(getMapperFiles(getMapped(selected)))
  expect(getMapperFiles(getMapped(applyActions(state, { kind: 'redo' })))).toEqual(getMapperFiles(getMapped(state)))
  // The step before the range action is the tick on the folder.
  expect(hasWork(undone)).toBe(true)
  expect(hasWork(applyActions(undone, { kind: 'undo' }))).toBe(false)
})

test('the button for the other method changes nothing when the step of its toast is already undone', () => {
  const selected = openSelectedFiles(LONG_SERIES_EPISODES, createNumberedFiles([1, 2, 4]))
  const byNumber = applyActions(selected, mapFrom(1, 1))
  const state = applyActions(byNumber, { kind: 'undo' }, mapWithOtherMethod(byNumber))

  expect(getMapperFiles(getMapped(state))).toEqual(getMapperFiles(getMapped(selected)))
  expect(getMessages(state)).toEqual([])
})

test('a range action that leaves every link and every tick unchanged adds no undo step', () => {
  // The files 08 and 09 are ticked and linked to S02E08 and S02E09.
  const state = applyActions(openFixture(), mapFrom(2, 8))

  expect(getMapperFiles(getMapped(state))).toEqual(getMapperFiles(getMapped(openFixture())))
  expect(hasWork(state)).toBe(false)
  expect(getMessages(state)[0]!.text).toBe(
    'Mapped 2 files by number. The first is 08 on S02E08, and the last is 09 on S02E09.',
  )
})

test('the button for the other method of an action without a step takes back no later step', () => {
  const unchanged = applyActions(openFixture(), mapFrom(2, 8))
  const later = applyActions(unchanged, toggleFile(getNumberedPath('05')))
  const state = applyActions(later, mapWithOtherMethod(unchanged))

  // In name order the files 08 and 09 get the same episodes, and the later tick on file 05 stays.
  expect(getMapperFiles(getMapped(state))).toEqual(getMapperFiles(getMapped(later)))
})

test('after a range action a file whose new episodes all have files loses its tick', () => {
  const state = applyActions(openFixture(), mapFrom(2, 4))

  expect(getLink(state, getNumberedPath('08'))).toEqual(['S02E04', false])
  expect(getLink(state, getNumberedPath('09'))).toEqual(['S02E05', false])
  expect(getState(state, getNumberedPath('08'))).toBe('inSonarr')
  expect(getTickedFiles(state)).toEqual([])
})

test('of two files of a range action on the same episode only the first in name order gets the tick', () => {
  const selected = openSelectedFiles(SEASON_FOLDERS_PREVIEW.episodes, {
    'Series/720p/Series - 03.mkv': [3],
    'Series/1080p/Series - 03.mkv': [3],
    'Series/1080p/Series - 04.mkv': [4],
  })
  const state = applyActions(selected, mapFrom(2, 8))

  // As a number 720 comes before 1080, so the file of the folder '720p' is the first in name order.
  expect(getLink(state, 'Series/720p/Series - 03.mkv')).toEqual(['S02E08', true])
  expect(getLink(state, 'Series/1080p/Series - 03.mkv')).toEqual(['S02E08', false])
  expect(getLink(state, 'Series/1080p/Series - 04.mkv')).toEqual(['S02E09', true])
  expect(getStateConflicts(state)).toEqual([])
})

test('a ticked extra takes part in a range action and gets an episode', () => {
  const state = applyActions(openFixture(), { kind: 'selectNone' }, toggleFile(SAMPLE_PATH), mapFrom(2, 8))

  expect(getLink(state, SAMPLE_PATH)).toEqual(['S02E08', true])
  expect(getState(state, SAMPLE_PATH)).toBe('downloads')
  expect(getMessages(state)[0]!.text).toBe('Mapped 1 file in name order: sample.mkv on S02E08.')
})

test('a second version in the set gets the link of its first version, takes no position and gets no tick', () => {
  const selected = applyActions(
    openFixture(PREVIEW_WITH_UNMAPPED_FILE),
    toggleFile(getNumberedPath('09v2')),
    toggleFile(UNMAPPED_PATH),
  )
  const state = applyActions(selected, mapFrom(2, 10))

  expect(getLink(state, getNumberedPath('08'))).toEqual(['S02E10', true])
  expect(getLink(state, getNumberedPath('09'))).toEqual(['S02E11', true])
  expect(getLink(state, getNumberedPath('09v2'))).toEqual(['S02E11', false])
  expect(getLink(state, UNMAPPED_PATH)).toEqual(['S02E12', true])
  expect(getStateConflicts(state)).toEqual([])
  expect(getMessages(state)[0]!.text).toBe(
    'Mapped 4 files in name order. The first is 08 on S02E10, and the last is Staff talk [1080p].mkv on S02E12. ' +
      'S02E10, S02E11, S02E12 have not aired yet. Check that the files hold these episodes.',
  )
})

test('the message of a range action names every conflict that the action left', () => {
  // By number file 01 lands on S02E08, and the positions of the files 08 and 09 are past the end of season 2.
  const state = applyActions(openFixture(), toggleFile(getNumberedPath('01')), mapFrom(2, 8))

  expect(getLink(state, getNumberedPath('01'))).toEqual(['S02E08', true])
  expect(getLink(state, getNumberedPath('08'))).toEqual(['S02E08', true])
  expect(getMessages(state)).toHaveLength(1)
  expect(getMessages(state)[0]!.text).toBe(
    'Mapped 1 file by number: 01 on S02E08. ' +
      '2 files were skipped, because their positions are past the last episode. ' +
      'S02E08 has 2 selected files: Moonlit Harbor - 01 [1080p].mkv, Moonlit Harbor - 08 [1080p].mkv. ' +
      'Keep one file for each episode.',
  )
})

test('the message of a range action names no conflict between files outside its set', () => {
  // The files 08 and 09 already have the links of the range action, so the action adds no step.
  const unchanged = applyActions(openFixture(), mapFrom(2, 8))
  // Later the owner makes a conflict on S02E06 between the files 06 and 07, which are not in the set.
  const later = applyActions(
    unchanged,
    toggleFile(getNumberedPath('06')),
    linkFile(getNumberedPath('07'), 2, 6),
    toggleFile(getNumberedPath('07')),
  )
  const state = applyActions(later, mapWithOtherMethod(unchanged))

  expect(getStateConflicts(state)).toEqual([
    { code: 'S02E06', paths: [getNumberedPath('06'), getNumberedPath('07')] },
  ])
  expect(getMessages(state)[0]!.text).toBe(
    'Mapped 2 files in name order. The first is 08 on S02E08, and the last is 09 on S02E09.',
  )
})

test('a range action gives no second warning for a file that stays on an episode that has not aired', () => {
  const mapped = applyActions(openFixture(), mapFrom(2, 10))
  const mappedAgain = applyActions(mapped, mapFrom(2, 10))

  expect(getMessages(mapped)[0]!.text).toBe(
    'Mapped 2 files by number. The first is 08 on S02E10, and the last is 09 on S02E11. ' +
      'S02E10, S02E11 have not aired yet. Check that the files hold these episodes.',
  )
  expect(getMessages(mappedAgain)[0]!.text).toBe(
    'Mapped 2 files by number. The first is 08 on S02E10, and the last is 09 on S02E11.',
  )
})

test('a range action ends the wrong code of a file that it maps, and a skipped file keeps its wrong code', () => {
  const wrong = applyActions(
    openFixture(),
    setCode(getNumberedPath('08'), 'episode 8'),
    setCode(getNumberedPath('09'), 'episode 9'),
  )
  // S02E12 is the last episode of the series, so the position of file 09 is past the end.
  const state = applyActions(wrong, mapFrom(2, 12))

  expect(getLink(state, getNumberedPath('08'))).toEqual(['S02E12', true])
  expect(getLink(state, getNumberedPath('09'))).toEqual(['S02E09', true])
  expect(getWrongCodes(state)).toEqual(new Map([[getNumberedPath('09'), { text: 'episode 9', cause: 'notACode' }]]))
})

test('a range action that maps no file changes nothing, adds no undo step and says why in the bad tone', () => {
  const selected = openSelectedFiles(LONG_SERIES_EPISODES, { [getSeriesPath('01-02')]: [1, 2] })
  const state = applyActions(selected, mapFrom(17, 13))

  expect(getMapperFiles(getMapped(state))).toEqual(getMapperFiles(getMapped(selected)))
  // The tick on the folder is the only step.
  expect(hasWork(applyActions(state, { kind: 'undo' }))).toBe(false)
  expect(getMessages(state)).toEqual([
    {
      text:
        'No file was mapped by number, so nothing changed. ' +
        '1 file was skipped, because its position is past the last episode. Pick an earlier episode.',
      tone: 'bad',
      undoStepId: null,
    },
  ])
})

test('Map by number for files without a number keeps the mapping in name order and says why', () => {
  const opened = openFixture(PREVIEW_WITH_UNMAPPED_FILE)
  const selected = applyActions(opened, { kind: 'selectNone' }, toggleFile(UNMAPPED_PATH))
  const inNameOrder = applyActions(selected, mapFrom(2, 8))
  const state = applyActions(inNameOrder, mapWithOtherMethod(inNameOrder))

  expect(getLink(state, UNMAPPED_PATH)).toEqual(['S02E08', true])
  expect(getMessages(state)).toEqual([
    {
      text:
        'No file was mapped by number, so nothing changed. ' +
        '1 file was skipped, because its name has no episode number. ' +
        'Map the files in name order, or link each file by hand.',
      tone: 'bad',
      undoStepId: null,
    },
  ])
})

test('the number of a file with an explicit code is the episode number of that code', () => {
  const unselected = applyActions(openFixture(), { kind: 'selectNone' })
  const state = applyActions(unselected, toggleFile(PATH_OF_S01E03), toggleFile(PATH_OF_S01E05), mapFrom(2, 1))

  // By number the gap between 3 and 5 stays. Sonarr has both episodes, so no file is ticked.
  expect(getLink(state, PATH_OF_S01E03)).toEqual(['S02E01', false])
  expect(getLink(state, PATH_OF_S01E05)).toEqual(['S02E03', false])
  expect(getMessages(state)[0]!.text).toBe(
    'Mapped 2 files by number. The first is 03 on S02E01, and the last is 05 on S02E03.',
  )
})

/** A file of the folder 'Series' with an explicit code in its name. Sonarr lacks an episode of the code. */
function createFileWithUnknownCode(
  codeText: string,
  numbersOfExplicitCode: number[],
  missingEpisode: ReturnType<typeof episode>,
) {
  return createVideoFile(`Series/Series ${codeText}.mkv`, 1_000_000_000, {
    numbersOfExplicitCode,
    reason: { kind: 'noSuchEpisode', ...missingEpisode, seasonOrigin: 'code' },
  })
}

test('a file with an explicit code that Sonarr does not have takes one episode for each number of the code', () => {
  // Sonarr has no season 3, so the reason of each file names the first episode of its code.
  const files = [
    createFileWithUnknownCode('S03E01-E02', [1, 2], episode(3, 1)),
    createFileWithUnknownCode('S03E03', [3], episode(3, 3)),
  ]
  const state = applyActions(openSelectedSeriesFolder(files), mapFrom(2, 8))

  expect(getCodes(state, ['Series/Series S03E01-E02.mkv', 'Series/Series S03E03.mkv'])).toEqual([
    'S02E08-E09',
    'S02E10',
  ])
})

test('the number of an explicit code is its first episode number, also when Sonarr lacks a later one', () => {
  const linkToS02E11 = { numbersOfExplicitCode: [11], episodes: [episode(2, 11)], code: 'S02E11' }
  const files = [
    createVideoFile('Series/Series S02E11.mkv', 1_000_000_000, linkToS02E11),
    // Season 2 has 12 episodes, so the reason of this file names the episode 13.
    createFileWithUnknownCode('S02E12-E13', [12, 13], episode(2, 13)),
  ]
  const state = applyActions(openSelectedSeriesFolder(files), mapFrom(2, 9))

  expect(getCodes(state, ['Series/Series S02E11.mkv', 'Series/Series S02E12-E13.mkv'])).toEqual([
    'S02E09',
    'S02E10-E11',
  ])
})

test('the number of a file comes from the preview answer, also after the owner linked the file by hand', () => {
  const state = applyActions(
    openFixture(),
    { kind: 'selectNone' },
    linkFile(PATH_OF_S01E03, 2, 8),
    toggleFile(PATH_OF_S01E05),
    mapFrom(2, 1),
  )

  // The name of the first file holds the code S01E03, so its number is 3, also with the link to S02E08.
  // By number the gap between 3 and 5 stays.
  expect(getCodes(state, [PATH_OF_S01E03, PATH_OF_S01E05])).toEqual(['S02E01', 'S02E03'])
})

test('a range action without a selected video changes nothing and gives no message', () => {
  const state = applyActions(openFixture(), { kind: 'selectNone' }, mapFrom(2, 8))

  expect(getTickedFiles(state)).toEqual([])
  expect(getMessages(state)).toEqual([])
})

test('a preview for another series starts from its answer, without the history and the filter of before', () => {
  const linked = applyActions(openFixture(), linkFile(getNumberedPath('07'), 2, 10))
  const withWrongCode = applyActions(linked, setCode(getNumberedPath('06'), 'episode 6'))
  const edited = applyActions(withWrongCode, { kind: 'setFilter', filter: 'missing' })
  const loading = startPreview(openSeriesPicker(edited), 202)
  const again = applyPreviewResult(loading, loading.id, loading.requestNumber, { answer: SEASON_FOLDERS_PREVIEW })!

  expect(getLink(again, getNumberedPath('07'))).toEqual(['S02E07', false])
  expect(getMapped(again).mapping.filter).toBe('all')
  expect(hasWork(again)).toBe(false)
  expect(getLink(applyActions(again, { kind: 'undo' }), getNumberedPath('07'))).toEqual(['S02E07', false])
})

test('a preview for another series expands the seasons again, ends the highlight and keeps the view', () => {
  const edited = applyActions(
    openFixture(),
    toggleSeason(2),
    highlightEpisode('S01E03'),
    { kind: 'setView', view: 'lines' },
  )
  const loading = startPreview(openSeriesPicker(edited), 202)
  const again = applyPreviewResult(loading, loading.id, loading.requestNumber, { answer: SEASON_FOLDERS_PREVIEW })!

  expect(getCollapsedSeasons(again)).toEqual([])
  expect(getHighlightedCode(again)).toBeNull()
  expect(again.view).toBe('lines')
})

test('the Undo of an old toast changes nothing in a later preview of the same mapper', () => {
  const removed = applyActions(openFixture(), { kind: 'removeLink', path: getNumberedPath('08') })
  const stepId = getMessages(removed)[0]!.undoStepId!
  const loading = startPreview(openSeriesPicker(removed), 202)
  const again = applyPreviewResult(loading, loading.id, loading.requestNumber, { answer: SEASON_FOLDERS_PREVIEW })!
  const ticked = applyActions(again, toggleFile(getNumberedPath('05')))

  const afterOldUndo = applyActions(ticked, { kind: 'undoToastStep', stepId })

  expect(getTickedFiles(afterOldUndo)).toEqual([
    'Moonlit Harbor - 05 [1080p].mkv',
    'Moonlit Harbor - 08 [1080p].mkv',
    'Moonlit Harbor - 09 [1080p].mkv',
  ])
  expect(hasWork(afterOldUndo)).toBe(true)
})

test('the button for the other method of an action without a step changes nothing in a later preview', () => {
  // The files 08 and 09 already have the links of the range action, so the action adds no step.
  const unchanged = applyActions(openFixture(), mapFrom(2, 8))
  const loading = startPreview(openSeriesPicker(unchanged), 202)
  // In the answer for the other series the two files have no link and no tick.
  const pathsOfRange = [getNumberedPath('08'), getNumberedPath('09')]
  const files = SEASON_FOLDERS_PREVIEW.files.map((file) =>
    pathsOfRange.includes(file.path) ? createVideoFile(file.path, file.size, NO_NUMBER) : file,
  )
  const preview = { ...SEASON_FOLDERS_PREVIEW, files }
  const again = applyPreviewResult(loading, loading.id, loading.requestNumber, { answer: preview })!

  const afterOldButton = applyActions(again, mapWithOtherMethod(unchanged))

  expect(pathsOfRange.map((path) => getLink(afterOldButton, path))).toEqual([
    [null, false],
    [null, false],
  ])
  expect(hasWork(afterOldButton)).toBe(false)
  expect(getMessages(afterOldButton)).toEqual([])
})

test('the step ids of a mapper continue after a failed preview for another series', () => {
  const removed = applyActions(openFixture(), { kind: 'removeLink', path: getNumberedPath('08') })
  const stepId = getMessages(removed)[0]!.undoStepId!
  const loading = startPreview(openSeriesPicker(removed), 202)
  const noAnswer = { errorText: 'Sonarr did not answer.' }
  const failed = applyPreviewResult(loading, loading.id, loading.requestNumber, noAnswer)!
  const retried = startPreview(failed, 202)
  const again = applyPreviewResult(retried, retried.id, retried.requestNumber, { answer: SEASON_FOLDERS_PREVIEW })!
  const ticked = applyActions(again, toggleFile(getNumberedPath('05')))

  expect(hasWork(applyActions(ticked, { kind: 'undoToastStep', stepId }))).toBe(true)
})

test('an action changes nothing in a mapper that shows no rows', () => {
  expect(applyActions(MAPPER_LOADING, { kind: 'selectNone' })).toBe(MAPPER_LOADING)
})

test('no action changes a mapper whose download request runs, also the Undo of a toast', () => {
  const removed = applyActions(openFixture(), { kind: 'removeLink', path: getNumberedPath('08') })
  const stepId = getMessages(removed)[0]!.undoStepId!
  const busy = startDownload(removed)

  expect(applyActions(busy, { kind: 'undoToastStep', stepId })).toBe(busy)
  expect(applyActions(busy, { kind: 'selectNone' })).toBe(busy)
  expect(applyActions(busy, { kind: 'setFilter', filter: 'missing' })).toBe(busy)
})

test('the undo keys and the buttons of the problem list change nothing while the download request runs', () => {
  const ticked = applyActions(openFixture(PREVIEW_WITH_UNMAPPED_FILE), toggleFile(UNMAPPED_PATH), {
    kind: 'setFilter',
    filter: 'missing',
  })
  const undone = applyActions(ticked, { kind: 'undo' })

  for (const busy of [startDownload(ticked), startDownload(undone)]) {
    expect(applyActions(busy, { kind: 'undo' })).toBe(busy)
    expect(applyActions(busy, { kind: 'redo' })).toBe(busy)
    expect(applyActions(busy, { kind: 'showProblems' })).toBe(busy)
    expect(applyActions(busy, { kind: 'showFile', path: UNMAPPED_PATH })).toBe(busy)
  }
})

test('the view, the seasons and the highlighted episode stay as they are while the download request runs', () => {
  const busy = startDownload(applyActions(openFixture(), toggleSeason(1), highlightEpisode('S02E08')))

  expect(applyActions(busy, { kind: 'setView', view: 'lines' })).toBe(busy)
  expect(applyActions(busy, toggleSeason(2))).toBe(busy)
  expect(applyActions(busy, toggleSeason(1))).toBe(busy)
  expect(applyActions(busy, highlightEpisode('S02E09'))).toBe(busy)
  expect(applyActions(busy, highlightEpisode('S02E08'))).toBe(busy)
})

test('the range action and the button for the other method change nothing while the download request runs', () => {
  const selected = openSelectedFiles(LONG_SERIES_EPISODES, createNumberedFiles([1, 2, 4]))
  const byNumber = applyActions(selected, mapFrom(1, 1))
  const busy = startDownload(byNumber)

  expect(applyActions(busy, mapFrom(2, 1))).toBe(busy)
  expect(applyActions(busy, mapWithOtherMethod(byNumber))).toBe(busy)
})

test('the toast of a message with a step has the Undo action, and the action names that step', () => {
  const actions: MapperAction[] = []
  const message = { text: 'Removed the link of Series - 03.mkv to S02E03.', tone: 'neutral', undoStepId: 7 } as const
  const toast = getMessageToast(message, (action) => actions.push(action))

  expect(toast).toMatchObject({ message: message.text, tone: 'neutral', icon: 'unfollow', action: { label: 'Undo' } })
  toast.action!.onRun()
  expect(actions).toEqual([{ kind: 'undoToastStep', stepId: 7 }])
})

test('the toast of a message without a step has the alert icon, the tone of the message and no action', () => {
  const warning = { text: 'S02E10 has not aired yet. Check that the file holds this episode.', tone: 'bad' } as const
  const conflict = { text: 'S02E09 has 2 selected files.', tone: 'neutral' } as const
  const applyAction = () => {}

  expect(getMessageToast({ ...warning, undoStepId: null }, applyAction)).toEqual({
    message: warning.text,
    tone: 'bad',
    icon: 'alert',
  })
  expect(getMessageToast({ ...conflict, undoStepId: null }, applyAction)).toEqual({
    message: conflict.text,
    tone: 'neutral',
    icon: 'alert',
  })
})

test.each([
  ['Map in name order', 'inNameOrder'],
  ['Map by number', 'byNumber'],
] as const)('the toast of a range action has the check icon and the button %p', (label, method) => {
  const actions: MapperAction[] = []
  const target = { seasonNumber: 2, episodeNumber: 8 }
  const paths = [getNumberedPath('08')]
  const rangeRetry = { stepId: 4, requestNumber: 2, paths, target, method, isOnSeasonHeader: false }
  const text = 'Mapped 1 file by number: 08 on S02E08.'
  const toast = getMessageToast({ text, tone: 'good', undoStepId: null, rangeRetry }, (action) => actions.push(action))

  expect(toast).toMatchObject({ message: text, tone: 'good', icon: 'check', action: { label } })
  toast.action!.onRun()
  expect(actions).toEqual([{ kind: 'mapWithOtherMethod', ...rangeRetry }])
})

const getArmedPort = (state: MapperState) => getMapped(state).mapping.armedPort
const getPortPathToFocus = (state: MapperState) => getMapped(state).mapping.portPathToFocus
const SEASON_ONE_PORT: ArmedPort = { kind: 'folder', id: SEASON_ONE }

/** The port of a video file of the top folder, by the number text of its name. */
function getFilePort(numberText: string): ArmedPort {
  return { kind: 'file', id: getNumberedPath(numberText) }
}

function togglePort(port: ArmedPort): MapperAction {
  return { kind: 'togglePort', port }
}

/** A press on a row of the episodes column. The column reports the action for the armed port of that moment. */
function press(state: MapperState, target: PressTarget, isShiftHeld = false): MapperState {
  return applyMapperAction(state, getPressAction(getArmedPort(state), target, isShiftHeld))
}

function pressEpisode(state: MapperState, seasonNumber: number, episodeNumber: number, isShiftHeld = false) {
  return press(state, { kind: 'episode', episode: episode(seasonNumber, episodeNumber) }, isShiftHeld)
}

test('a press on a port arms its row, and a second press on the same port disarms it', () => {
  const armed = applyActions(openFixture(), togglePort(getFilePort('07')))
  expect(getArmedPort(armed)).toEqual({ kind: 'file', id: getNumberedPath('07') })

  expect(getArmedPort(applyActions(armed, togglePort(getFilePort('07'))))).toBeNull()
})

test('at most one row is armed: a press on another port arms that row in place of the first', () => {
  const folderArmed = applyActions(openFixture(), togglePort(getFilePort('07')), togglePort(SEASON_ONE_PORT))
  expect(getArmedPort(folderArmed)).toEqual({ kind: 'folder', id: SEASON_ONE })

  const fileArmed = applyActions(folderArmed, togglePort(getFilePort('08')))
  expect(getArmedPort(fileArmed)).toEqual({ kind: 'file', id: getNumberedPath('08') })
})

test('the Escape key disarms the row, and it changes nothing when no row is armed', () => {
  const armed = applyActions(openFixture(), togglePort(SEASON_ONE_PORT))

  expect(getArmedPort(applyActions(armed, { kind: 'disarmPort' }))).toBeNull()
  expect(getArmedPort(applyActions(openFixture(), { kind: 'disarmPort' }))).toBeNull()
})

test('an armed row is no unsaved work and changes no link and no tick', () => {
  const before = openFixture()
  const armed = applyActions(before, togglePort(getFilePort('07')))

  expect(hasWork(armed)).toBe(false)
  expect(getMapperFiles(getMapped(armed))).toEqual(getMapperFiles(getMapped(before)))
})

test('a press on an episode with an armed file links the file to that one episode and ends the armed state', () => {
  // File 09 holds two episodes before the press.
  const withTwoEpisodes = applyActions(openFixture(), setCode(getNumberedPath('09'), 'S02E09-E10'))
  const armed = applyActions(withTwoEpisodes, togglePort(getFilePort('09')))

  const linked = pressEpisode(armed, 2, 5)

  expect(getLink(linked, getNumberedPath('09'))).toEqual(['S02E05', false])
  expect(getArmedPort(linked)).toBeNull()
})

test('with nothing armed a press on an episode only highlights it', () => {
  const before = openFixture()

  const pressed = pressEpisode(before, 2, 5)

  expect(getHighlightedCode(pressed)).toBe('S02E05')
  expect(getMapperFiles(getMapped(pressed))).toEqual(getMapperFiles(getMapped(before)))
  expect(hasWork(pressed)).toBe(false)
})

test('a link through an armed file ticks the file on a missing episode and not on an episode with a file', () => {
  // File 08 leaves the missing episode S02E08 first, so that the next link to it makes no conflict.
  const moved = pressEpisode(applyActions(openFixture(), togglePort(getFilePort('08'))), 1, 1)
  const linked = pressEpisode(applyActions(moved, togglePort(getFilePort('07'))), 2, 8)

  expect(getLink(moved, getNumberedPath('08'))).toEqual(['S01E01', false])
  expect(getLink(linked, getNumberedPath('07'))).toEqual(['S02E08', true])
  expect(getMessages(linked)).toEqual([])
})

test('through an armed file a link to an episode that has not aired ticks the file and gives the warning', () => {
  const linked = pressEpisode(applyActions(openFixture(), togglePort(getFilePort('07'))), 2, 10)

  expect(getLink(linked, getNumberedPath('07'))).toEqual(['S02E10', true])
  expect(getState(linked, getNumberedPath('07'))).toBe('notAired')
  expect(getMessages(linked)).toEqual([
    { text: 'S02E10 has not aired yet. Check that the file holds this episode.', tone: 'bad', undoStepId: null },
  ])
  expect(getArmedPort(linked)).toBeNull()
})

test('a link through an armed file that makes a conflict gives the message with the episode and the files', () => {
  const linked = pressEpisode(applyActions(openFixture(), togglePort(getFilePort('07'))), 2, 9)

  expect(getMessages(linked)).toEqual([
    {
      text: 'S02E09 has 2 selected files: Moonlit Harbor - 07 [1080p].mkv, Moonlit Harbor - 09 [1080p].mkv. Keep one file for each episode.',
      tone: 'neutral',
      undoStepId: null,
    },
  ])
})

test('with Shift the armed file gets one more episode, also over a season end, and it stays armed', () => {
  const port: ArmedPort = { kind: 'file', id: PATH_OF_S01E12 }
  const armed = applyActions(openFixture(), togglePort(port))

  const overSeasonEnd = pressEpisode(armed, 2, 1, true)
  expect(getLink(overSeasonEnd, PATH_OF_S01E12)).toEqual(['S01E12-S02E01', false])
  expect(getArmedPort(overSeasonEnd)).toEqual({ kind: 'file', id: PATH_OF_S01E12 })

  const threeEpisodes = pressEpisode(overSeasonEnd, 2, 2, true)
  expect(getLink(threeEpisodes, PATH_OF_S01E12)).toEqual(['S01E12-S02E02', false])
  expect(getArmedPort(threeEpisodes)).toEqual({ kind: 'file', id: PATH_OF_S01E12 })
})

test('after a refused add nothing changes, the file stays armed, and the next press links the file', () => {
  const armed = applyActions(openFixture(), togglePort(getFilePort('09')))

  const refused = pressEpisode(armed, 2, 11, true)

  expect(getMapperFiles(getMapped(refused))).toEqual(getMapperFiles(getMapped(armed)))
  expect(hasWork(refused)).toBe(false)
  expect(getMessages(refused)).toEqual([
    {
      text: 'S02E11 was not added, because the episodes of one file must follow each other. Pick an episode next to S02E09.',
      tone: 'bad',
      undoStepId: null,
    },
  ])
  expect(getArmedPort(refused)).toEqual({ kind: 'file', id: getNumberedPath('09') })

  const linked = pressEpisode(refused, 2, 11)
  expect(getLink(linked, getNumberedPath('09'))).toEqual(['S02E11', true])
  expect(getArmedPort(linked)).toBeNull()
})

test('a press on the episode that the armed file already has adds no undo step, with and without Shift', () => {
  const armed = applyActions(openFixture(), togglePort(getFilePort('08')))

  const pressed = pressEpisode(armed, 2, 8)
  expect(getLink(pressed, getNumberedPath('08'))).toEqual(['S02E08', true])
  expect(hasWork(pressed)).toBe(false)
  expect(getArmedPort(pressed)).toBeNull()

  const pressedWithShift = pressEpisode(armed, 2, 8, true)
  expect(getLink(pressedWithShift, getNumberedPath('08'))).toEqual(['S02E08', true])
  expect(hasWork(pressedWithShift)).toBe(false)
  expect(getArmedPort(pressedWithShift)).toEqual({ kind: 'file', id: getNumberedPath('08') })
})

test('a link through an armed file adds one undo step, and Undo restores the link and the tick', () => {
  const linked = pressEpisode(applyActions(openFixture(), togglePort(getFilePort('08'))), 1, 1)
  expect(getLink(linked, getNumberedPath('08'))).toEqual(['S01E01', false])

  const undone = applyActions(linked, { kind: 'undo' })
  expect(getLink(undone, getNumberedPath('08'))).toEqual(['S02E08', true])
  expect(hasWork(undone)).toBe(false)
})

test('an episode that Shift added through an armed file is one undo step of its own', () => {
  const armed = applyActions(openFixture(), togglePort(getFilePort('05')))
  const added = pressEpisode(pressEpisode(armed, 2, 6, true), 2, 4, true)
  expect(getLink(added, getNumberedPath('05'))).toEqual(['S02E04-E06', false])

  const afterOneUndo = applyActions(added, { kind: 'undo' })
  expect(getLink(afterOneUndo, getNumberedPath('05'))).toEqual(['S02E05-E06', false])
  expect(hasWork(applyActions(afterOneUndo, { kind: 'undo' }))).toBe(false)
})

test('the switch to the list disarms the row, and a press on Lines in the lines view keeps it', () => {
  const armed = applyActions(openFixture(), { kind: 'setView', view: 'lines' }, togglePort(getFilePort('07')))

  const stillLines = applyActions(armed, { kind: 'setView', view: 'lines' })
  expect(getArmedPort(stillLines)).toEqual({ kind: 'file', id: getNumberedPath('07') })

  const list = applyActions(armed, { kind: 'setView', view: 'list' })
  expect(list.view).toBe('list')
  expect(getArmedPort(list)).toBeNull()
  // The lines view comes back with no armed row.
  expect(getArmedPort(applyActions(list, { kind: 'setView', view: 'lines' }))).toBeNull()
})

test('a press on a port changes nothing while the download request runs', () => {
  const busy = startDownload(openFixture())

  expect(applyActions(busy, togglePort(getFilePort('07')))).toBe(busy)
  expect(applyActions(busy, togglePort(SEASON_ONE_PORT))).toBe(busy)
})

test('only a press that links the armed file names its port for the focus, also when the link stays the same', () => {
  const armed = applyActions(openFixture(), togglePort(getFilePort('08')))
  expect(getPortPathToFocus(armed)).toBeNull()

  const linked = pressEpisode(armed, 1, 1)
  expect(getPortPathToFocus(linked)).toBe(getNumberedPath('08'))
  // File 08 already holds the episode S02E08.
  expect(getPortPathToFocus(pressEpisode(armed, 2, 8))).toBe(getNumberedPath('08'))

  // The next action names no port, so a state that is drawn again does not move the focus.
  expect(getPortPathToFocus(applyActions(linked, { kind: 'highlightEpisode', code: 'S01E02' }))).toBeNull()

  // A link of a file that is not armed, for example a pick in the episode picker, names no port.
  const path = getNumberedPath('08')
  expect(getPortPathToFocus(applyActions(openFixture(), { kind: 'linkFile', path, episode: episode(1, 1) }))).toBeNull()
})

test.each([
  ['another file', getFilePort('08')],
  ['a folder', SEASON_ONE_PORT],
] as const)('a link of file 09 keeps %s armed and leaves the focus where it is', (_, port) => {
  const armed = applyActions(openFixture(), togglePort(port))

  const linked = applyActions(armed, { kind: 'linkFile', path: getNumberedPath('09'), episode: episode(1, 1) })

  expect(getLink(linked, getNumberedPath('09'))).toEqual(['S01E01', false])
  expect(getArmedPort(linked)).toEqual(port)
  expect(getPortPathToFocus(linked)).toBeNull()
})

test('a press with Shift, a refused press and the Escape key name no port for the focus', () => {
  const armed = applyActions(openFixture(), togglePort(getFilePort('09')))

  expect(getPortPathToFocus(pressEpisode(armed, 2, 10, true))).toBeNull()
  expect(getPortPathToFocus(pressEpisode(armed, 2, 11, true))).toBeNull()
  expect(getPortPathToFocus(applyActions(armed, { kind: 'disarmPort' }))).toBeNull()
})

const SERIES_FOLDER_PORT: ArmedPort = { kind: 'folder', id: 'Series' }
const SEASON_NINE: PressTarget = { kind: 'season', seasonNumber: 9 }

/** A mapper with the long series and the files of the folder 'Series' without a link and without a tick. */
function openSeriesFolder(bareNumbersByPath: Record<string, number[]>): MapperState {
  const files = createUnlinkedFiles(bareNumbersByPath)
  return openFixture({ ...SEASON_FOLDERS_PREVIEW, files, episodes: LONG_SERIES_EPISODES })
}

test('a folder on the header of season 9 counts each file number from the first episode of that season', () => {
  const filesByPath = createNumberedFiles([5, 6, 7, 8])

  const state = applyActions(openSeriesFolder(filesByPath), mapFromPort(SERIES_FOLDER_PORT, SEASON_NINE))

  // The files 01 to 04 are absent, and file 05 still lands on the fifth episode.
  expect(getCodes(state, Object.keys(filesByPath))).toEqual(['S09E05', 'S09E06', 'S09E07', 'S09E08'])
})

test('a folder on the header of season 9 continues over the season end for a file 23', () => {
  const filesByPath = createNumberedFiles([23])

  const state = applyActions(openSeriesFolder(filesByPath), mapFromPort(SERIES_FOLDER_PORT, SEASON_NINE))

  expect(getCodes(state, Object.keys(filesByPath))).toEqual(['S10E01'])
})

test('one file on a season header is mapped by its number, and the armed file ends and names its port', () => {
  const filesByPath = createNumberedFiles([5, 23])
  const [path05, path23] = Object.keys(filesByPath) as [string, string]
  const armed = applyActions(openSeriesFolder(filesByPath), togglePort({ kind: 'file', id: path23 }))

  const pressed = press(armed, SEASON_NINE)

  expect(getCodes(pressed, [path05, path23])).toEqual([null, 'S10E01'])
  expect(getArmedPort(pressed)).toBeNull()
  expect(getPortPathToFocus(pressed)).toBe(path23)
})

test('the header of a season takes the first file in name order for the method in name order', () => {
  const filesByPath = { ...createNumberedFiles([5, 6]), [getSeriesPath('Finale')]: [] }
  const paths = Object.keys(filesByPath)
  const dropped = applyActions(openSeriesFolder(filesByPath), mapFromPort(SERIES_FOLDER_PORT, SEASON_NINE))

  expect(getCodes(dropped, paths)).toEqual(['S09E01', 'S09E02', 'S09E03'])
  expect(getMessages(dropped)[0]).toMatchObject({ rangeRetry: { method: 'byNumber', isOnSeasonHeader: true } })

  // The button for the other method keeps the number 1 on the first episode of the season. The file without
  // a number keeps the link that it had before the step of the toast.
  const byNumber = applyActions(dropped, mapWithOtherMethod(dropped))
  expect(getCodes(byNumber, paths)).toEqual(['S09E05', 'S09E06', null])
  expect(getMessages(byNumber)[0]).toMatchObject({ rangeRetry: { method: 'inNameOrder', isOnSeasonHeader: true } })
})

test('one file without a number that is put on a season header is refused, and its link stays', () => {
  const linked = applyActions(openFixture(PREVIEW_WITH_UNMAPPED_FILE), linkFile(UNMAPPED_PATH, 2, 1))

  const unmappedPort: ArmedPort = { kind: 'file', id: UNMAPPED_PATH }
  const refused = applyActions(linked, mapFromPort(unmappedPort, { kind: 'season', seasonNumber: 1 }))

  expect(getLink(refused, UNMAPPED_PATH)).toEqual(['S02E01', false])
  // The message names the cause and offers no other method, because this file is always mapped by its number.
  expect(getMessages(refused)).toEqual([
    {
      text: 'The name of Staff talk [1080p].mkv has no episode number, so nothing changed.',
      tone: 'bad',
      undoStepId: null,
    },
  ])
  // The link made by hand is the only step.
  expect(getLink(applyActions(refused, { kind: 'undo' }), UNMAPPED_PATH)).toEqual([null, false])
  expect(hasWork(applyActions(refused, { kind: 'undo' }, { kind: 'undo' }))).toBe(false)
})

test('after a link by number failed, the file stays armed and the next press on an episode links it', () => {
  const port: ArmedPort = { kind: 'file', id: UNMAPPED_PATH }
  const armed = applyActions(openFixture(PREVIEW_WITH_UNMAPPED_FILE), togglePort(port))

  const refused = press(armed, { kind: 'season', seasonNumber: 1 })

  expect(getArmedPort(refused)).toEqual(port)
  expect(getPortPathToFocus(refused)).toBeNull()
  expect(getMessages(refused)).toHaveLength(1)
  const linked = pressEpisode(refused, 2, 1)
  expect(getLink(linked, UNMAPPED_PATH)).toEqual(['S02E01', false])
  expect(getArmedPort(linked)).toBeNull()
})

test('a folder dropped on an episode maps only the video files directly in it and no extra', () => {
  const sample = applyActions(openFixture(), linkFile(SAMPLE_PATH, 2, 1))

  const state = applyActions(sample, mapFromPort(TOP_FOLDER_PORT, episodeTarget(1, 3)))

  // The files 01 to 09 of the top folder move to S01E03 and the episodes after it, and 09v2 goes with 09.
  expect(getCodes(state, [getNumberedPath('01'), getNumberedPath('05'), getNumberedPath('09')])).toEqual([
    'S01E03',
    'S01E07',
    'S01E11',
  ])
  expect(getLink(state, getNumberedPath('09v2'))).toEqual(['S01E11', false])
  // The files with explicit codes in the folder 'Season 1' keep their links.
  expect(getLink(state, PATH_OF_S01E03)).toEqual(['S01E03', false])
  expect(getLink(state, PATH_OF_S01E12)).toEqual(['S01E12', false])
  // Neither the extra in the folder 'Extras' nor the sample, which the owner linked by hand, is touched.
  expect(getLink(state, `${TOP_FOLDER}/Extras/Moonlit Harbor - NCOP [1080p].mkv`)).toEqual([null, false])
  expect(getLink(state, SAMPLE_PATH)).toEqual(['S02E01', false])
})

test('after a folder action a second version has the episode of its first version and is not ticked', () => {
  const state = applyActions(openFixture(), mapFromPort(TOP_FOLDER_PORT, episodeTarget(2, 2)))

  // The files 07, 08 and 09 land on S02E08, S02E09 and S02E10. Sonarr misses the first two, and S02E10 airs later.
  expect(getCodes(state, [getNumberedPath('07'), getNumberedPath('08'), getNumberedPath('09')])).toEqual([
    'S02E08',
    'S02E09',
    'S02E10',
  ])
  expect(getLink(state, getNumberedPath('09v2'))).toEqual(['S02E10', false])
  expect(getTickedFiles(state)).toEqual([
    'Moonlit Harbor - 07 [1080p].mkv',
    'Moonlit Harbor - 08 [1080p].mkv',
    'Moonlit Harbor - 09 [1080p].mkv',
  ])
})

test('a press on an episode with an armed folder maps its videos, ends the armed state and keeps the focus', () => {
  const armed = applyActions(openFixture(), togglePort(TOP_FOLDER_PORT))

  const pressed = pressEpisode(armed, 1, 3)

  expect(getLink(pressed, getNumberedPath('01'))).toEqual(['S01E03', false])
  expect(getArmedPort(pressed)).toBeNull()
  expect(getPortPathToFocus(pressed)).toBeNull()
})

test('a press with an armed folder that maps no file changes nothing and keeps the folder armed', () => {
  const extrasPort: ArmedPort = { kind: 'folder', id: `${TOP_FOLDER}/Extras` }
  const armed = applyActions(openFixture(), togglePort(extrasPort))

  const pressed = pressEpisode(armed, 1, 3)

  expect(getMapperFiles(getMapped(pressed))).toEqual(getMapperFiles(getMapped(armed)))
  expect(hasWork(pressed)).toBe(false)
  expect(getArmedPort(pressed)).toEqual(extrasPort)
  expect(getMessages(pressed)).toEqual([
    {
      text:
        'No video file of Extras takes part, so nothing changed. ' +
        'A folder action takes only the videos directly in the folder, and no extra.',
      tone: 'bad',
      undoStepId: null,
    },
  ])
})

test('a folder dropped while another row is armed keeps that row armed', () => {
  const filePort = getFilePort('07')
  const armed = applyActions(openFixture(), togglePort(filePort))

  const dropped = applyActions(armed, mapFromPort(TOP_FOLDER_PORT, episodeTarget(1, 3)))

  expect(getLink(dropped, getNumberedPath('01'))).toEqual(['S01E03', false])
  expect(getArmedPort(dropped)).toEqual(filePort)
})

test('the button of the toast of a folder action maps with the other method as one new step, after later steps', () => {
  const filesByPath = createNumberedFiles([1, 2, 4])
  const paths = Object.keys(filesByPath)
  const opened = openSeriesFolder(filesByPath)
  const dropped = applyActions(opened, mapFromPort(SERIES_FOLDER_PORT, episodeTarget(1, 1)))
  const later = applyActions(dropped, toggleFile(paths[0]!))

  const state = applyActions(later, mapWithOtherMethod(dropped))

  expect(getCodes(dropped, paths)).toEqual(['S01E01', 'S01E02', 'S01E04'])
  expect(getCodes(state, paths)).toEqual(['S01E01', 'S01E02', 'S01E03'])
  expect(getMessages(state)[0]).toMatchObject({
    text: 'Mapped 3 files in name order. The first is 01 on S01E01, and the last is 04 on S01E03.',
    rangeRetry: { method: 'byNumber' },
  })
  // One undo restores the state before the folder action.
  expect(getMapperFiles(getMapped(applyActions(state, { kind: 'undo' })))).toEqual(getMapperFiles(getMapped(opened)))
})

test('the message of a folder action names the skipped files with their causes', () => {
  const filesByPath = { ...createNumberedFiles([1, 2]), [getSeriesPath('Finale')]: [] }

  const state = applyActions(openSeriesFolder(filesByPath), mapFromPort(SERIES_FOLDER_PORT, episodeTarget(17, 13)))

  expect(getMessages(state)[0]!.text).toBe(
    'Mapped 1 file in name order: 01 on S17E13. ' +
      '2 files were skipped, because their positions are past the last episode.',
  )
})

const PATH_08 = getNumberedPath('08')
const PATH_07 = getNumberedPath('07')
const NAME_08 = 'Moonlit Harbor - 08 [1080p].mkv'

test('the episode end of a line that is dropped on another episode replaces the old episode in the link', () => {
  const state = applyActions(openFixture(), moveEnd(PATH_07, [2, 7], [2, 12]))

  // Season 2 airs the episode 12 later, so the file gets its tick and the warning.
  expect(getLink(state, PATH_07)).toEqual(['S02E12', true])
  expect(getMessages(state)).toEqual([
    {
      text: 'S02E12 has not aired yet. Check that the file holds this episode.',
      tone: 'bad',
      undoStepId: null,
    },
  ])
})

test('a moved end of a link with two episodes keeps the other episode', () => {
  const two = applyActions(openFixture(), setCode(PATH_07, 'S02E07-E08'))

  const moved = applyActions(two, moveEnd(PATH_07, [2, 7], [2, 9]))

  expect(getLink(moved, PATH_07)).toEqual(['S02E08-E09', true])
})

test('a moved end that leaves a gap in the link changes nothing, and a message says why', () => {
  const two = applyActions(openFixture(), setCode(PATH_07, 'S02E07-E08'))

  const refused = applyActions(two, moveEnd(PATH_07, [2, 8], [2, 10]))

  expect(getLink(refused, PATH_07)).toEqual(['S02E07-E08', true])
  expect(getMessages(refused)).toEqual([
    {
      text: 'S02E08 was not moved to S02E10, because the episodes of one file must follow each other.',
      tone: 'bad',
      undoStepId: null,
    },
  ])
  // The code made by hand is the only step.
  expect(getLink(applyActions(refused, { kind: 'undo' }), PATH_07)).toEqual(['S02E07', false])
})

test('a moved end of a line changes nothing when the file has no line at that episode', () => {
  const state = applyActions(openFixture(), moveEnd(PATH_07, [2, 3], [2, 9]))

  expect(getLink(state, PATH_07)).toEqual(['S02E07', false])
  expect(hasWork(state)).toBe(false)
})

test('a moved end onto an episode of the same link leaves a link with that one episode', () => {
  const two = applyActions(openFixture(), setCode(PATH_07, 'S02E07-E08'))

  expect(getLink(applyActions(two, moveEnd(PATH_07, [2, 7], [2, 8])), PATH_07)[0]).toBe('S02E08')
})

test('a moved end onto an episode of the same link that would leave a gap is refused', () => {
  const four = applyActions(openFixture(), setCode(PATH_07, 'S02E07-E10'))

  const refused = applyActions(four, moveEnd(PATH_07, [2, 8], [2, 7]))

  expect(getLink(refused, PATH_07)[0]).toBe('S02E07-E10')
  expect(getMessages(refused)[0]!.tone).toBe('bad')
})

test('the episode end of a line that is dropped on empty space removes the link of a file with one episode', () => {
  const removed = applyActions(openFixture(), removeEnd(PATH_08, [2, 8]))

  // File 08 was ticked, and a file without a link loses its tick.
  expect(getLink(removed, PATH_08)).toEqual([null, false])
  expect(getMessages(removed)).toEqual([
    { text: `Removed the link of ${NAME_08} to S02E08.`, tone: 'neutral', undoStepId: 1 },
  ])
})

test('the episode end of a line that is dropped on empty space leaves the other episodes of the link', () => {
  const two = applyActions(openFixture(), setCode(PATH_08, 'S02E08-E09'))

  const removed = applyActions(two, removeEnd(PATH_08, [2, 9]))

  expect(getLink(removed, PATH_08)).toEqual(['S02E08', true])
  expect(getMessages(removed)).toEqual([
    { text: `Removed S02E09 from the link of ${NAME_08}.`, tone: 'neutral', undoStepId: 2 },
  ])
  // Undo restores the link with both episodes.
  expect(getLink(applyActions(removed, { kind: 'undo' }), PATH_08)).toEqual(['S02E08-E09', true])
})

test('a removed end in the middle of a link would leave a gap, so nothing changes and a message says why', () => {
  const three = applyActions(openFixture(), setCode(PATH_07, 'S02E07-E09'))

  const refused = applyActions(three, removeEnd(PATH_07, [2, 8]))

  expect(getLink(refused, PATH_07)).toEqual(['S02E07-E09', true])
  expect(getMessages(refused)).toEqual([
    {
      text: 'S02E08 was not removed, because the episodes of one file must follow each other.',
      tone: 'bad',
      undoStepId: null,
    },
  ])
})

test('the Undo of the toast of a removed end restores the state before that step, also after later steps', () => {
  const before = openFixture()
  const removed = applyActions(before, removeEnd(PATH_08, [2, 8]))
  const later = applyActions(removed, toggleFile(getNumberedPath('05')), linkFile(getNumberedPath('06'), 1, 2))

  const restored = applyActions(later, { kind: 'undoToastStep', stepId: getMessages(removed)[0]!.undoStepId! })

  expect(getMapperFiles(getMapped(restored))).toEqual(getMapperFiles(getMapped(before)))
  expect(hasWork(restored)).toBe(false)
})

test('an action of a drag changes nothing while the download request runs', () => {
  const busy = startDownload(openFixture())

  expect(applyActions(busy, mapFromPort(TOP_FOLDER_PORT, episodeTarget(1, 3)))).toBe(busy)
  expect(applyActions(busy, moveEnd(PATH_07, [2, 7], [2, 12]))).toBe(busy)
  expect(applyActions(busy, removeEnd(PATH_08, [2, 8]))).toBe(busy)
})
