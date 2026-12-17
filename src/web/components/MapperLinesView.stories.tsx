import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, waitFor, within } from 'storybook/test'
import { getColumnSeasons } from '../episode-rows'
import { getLinkLines } from '../link-lines'
import { applyMapperAction } from '../mapper-actions'
import type { MapperAction } from '../mapper-actions'
import {
  expectArmedOutline,
  expectNotCovered,
  expectWhileHovered,
  getCenter,
  getDownloadMark,
  getDropTargetRows,
  getEpisodeList,
  getEpisodeRow,
  getFilePort,
  getFileTreeRowByName,
  getLineOnScreen,
  getOverlap,
  getPreviewLinesOnScreen,
  getRealUser,
  getRingCenter,
  getRowControls,
  getSeasonHeader,
  getUser,
  queryLinkLineTitles,
  scriptPointer,
} from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import { createLinesStory } from '../stories/MapperRowsWithState'
import { DARK_COLORS } from '../stories/dark-colors'
import {
  PREVIEW_WITH_UNMAPPED_FILE,
  SEASON_FOLDERS_PREVIEW,
  TOP_FOLDER,
  UNMAPPED_PATH,
  createLoadedMapper,
  getNumberedName,
  getNumberedPath,
  getSeasonOneName,
} from '../stories/preview-fixture'
import { EpisodesColumn } from './EpisodesColumn'
import { FileTree } from './FileTree'
import { MapperLinesView } from './MapperLinesView'

const { step } = createLoadedMapper(SEASON_FOLDERS_PREVIEW)
if (step.kind !== 'loaded') throw new Error('The mapper of the fixture shows no rows.')

const LINK_HINT =
  'Press the dot of a file and then an episode to link them. Press the square of a folder and then a season ' +
  'or an episode to map its videos. With Shift a file gets one more episode.'

const onAction = fn()

const meta = {
  title: 'Composites/MapperLinesView',
  component: MapperLinesView,
  // The columns show the preview of the fixture as it arrives. No story of this file changes a link.
  args: {
    fileTree: (
      <FileTree
        mapped={step}
        expandedFolderIds={step.expandedFolderIds}
        view="lines"
        onAction={fn()}
        onOpenPicker={fn()}
      />
    ),
    episodesColumn: (
      <EpisodesColumn
        seriesTitle="Moonlit Harbor"
        seasons={getColumnSeasons(step)}
        collapsedSeasons={step.mapping.collapsedSeasons}
        highlightedCode={null}
        armedPort={null}
        onAction={fn()}
      />
    ),
    lines: getLinkLines(step, step.expandedFolderIds),
    highlightedCode: null,
    armedPort: null,
    portPathToFocus: null,
  },
  // The box has the height of 600 px, and the width that the mapper gives its rows at the width of the window.
  decorators: [
    (Story, { parameters }) => <div style={{ width: parameters.viewWidth ?? 1358, height: 600 }}>{Story()}</div>,
  ],
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'width1440', isRotated: false } },
  beforeEach: async () => {
    onAction.mockReset()
    // The real pointer rests where the story before left it, and the lines of a row under the pointer stand out.
    await (await getRealUser())?.unhover(document.body)
  },
} satisfies Meta<typeof MapperLinesView>

export default meta
type Story = StoryObj<typeof meta>

const FILE_OF_S01E01 = getSeasonOneName(1)

function getColumns(canvas: StoryCanvas) {
  const tree = canvas.getByRole('region', { name: 'Torrent' })
  const episodes = canvas.getByRole('region', { name: 'Sonarr' })
  return { tree, episodes, treeBox: tree.getBoundingClientRect(), episodesBox: episodes.getBoundingClientRect() }
}

/**
 * A part of the middle column, by its distance from the top of the view. The column has no text, so each part
 * is found as the topmost thing at its place: the head in the first 44 px, and the column itself below it.
 */
function getMiddlePart(canvas: StoryCanvas, top: number): Element {
  const { treeBox, episodesBox } = getColumns(canvas)
  return document.elementFromPoint((treeBox.right + episodesBox.left) / 2, treeBox.top + top)!
}

/**
 * The row of the first file of the folder 'Season 1' is readable: its name and its state are printed in full,
 * no text lies under the code field, and the port stands at the end of the row.
 */
async function expectReadableRow(canvas: StoryCanvas) {
  const row = getFileTreeRowByName(canvas, FILE_OF_S01E01)
  const name = within(row).getByText(FILE_OF_S01E01)
  const state = within(row).getByText('Already in Sonarr')
  const codeField = within(row).getByRole('combobox')
  // The name takes two lines at most, and none of its text is cut.
  await expect(name.scrollHeight).toBeLessThanOrEqual(name.clientHeight)
  await expect(name.getBoundingClientRect().width).toBeGreaterThan(150)
  const rowBox = row.getBoundingClientRect()
  for (const text of [name, state, within(row).getByText('1.3 GB')]) {
    const box = text.getBoundingClientRect()
    await expect(box.left).toBeGreaterThanOrEqual(rowBox.left)
    await expect(box.right).toBeLessThanOrEqual(rowBox.right)
    await expect(getOverlap(text, codeField)).toBe(0)
    await expect(getOverlap(text, getFilePort(canvas, FILE_OF_S01E01))).toBe(0)
  }
  await expect(codeField).toHaveValue('S01E01')
  await expect(codeField.scrollWidth).toBeLessThanOrEqual(codeField.clientWidth)
}

async function expectNoSidewaysScroll(canvas: StoryCanvas) {
  for (const list of [canvas.getByRole('list'), getEpisodeList(canvas)]) {
    await expect(list.scrollWidth).toBe(list.clientWidth)
  }
}

/** The opacity of the file list and of the list of the episodes column. */
function getListOpacities(canvas: StoryCanvas): string[] {
  return [canvas.getByRole('list'), getEpisodeList(canvas)].map((list) => getComputedStyle(list).opacity)
}

async function expectHeadsOfTheSameHeight(canvas: StoryCanvas) {
  const heads = [
    canvas.getByRole('heading', { name: 'Torrent' }),
    getMiddlePart(canvas, 10),
    canvas.getByRole('heading', { name: 'Sonarr Moonlit Harbor' }),
  ]
  const boxes = heads.map((head) => head.getBoundingClientRect())
  await expect(boxes.map((box) => [box.top, box.height])).toEqual([
    [0, 44],
    [0, 44],
    [0, 44],
  ])
}

export const ThreeColumns: Story = {
  play: async ({ canvas }) => {
    const { treeBox, episodesBox } = getColumns(canvas)
    // The file tree, the middle column of 168 px and the episodes column fill the width from left to right.
    await expect(treeBox.left).toBe(0)
    await expect(episodesBox.left - treeBox.right).toBe(168)
    await expect(episodesBox.right).toBe(1358)
    await expect(treeBox.width).toBeGreaterThan(episodesBox.width)
    // The lines run through the middle column, from the port of a file row to the row of its episode.
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    const line = getLineOnScreen(canvas, FILE_OF_S01E01, 'S01E01')
    await expect(line.start.x).toBeLessThan(treeBox.right)
    await expect(line.end.x).toBeGreaterThan(episodesBox.left)
    await expect(line.start.y).toBeCloseTo(getCenter(getFilePort(canvas, FILE_OF_S01E01)).y, 0)
    await expect(line.end.y).toBeCloseTo(getCenter(getEpisodeRow(canvas, 'S01E01')).y, 0)
    // The row of the pills stands under all three columns.
    const pill = await canvas.findByRole('button', { name: '16 linked files below' })
    await expect(pill.getBoundingClientRect().top).toBeGreaterThanOrEqual(treeBox.bottom)
  },
}

export const DefaultHintInTheMiddleColumn: Story = {
  play: async ({ canvas, globals }) => {
    const { treeBox, episodesBox } = getColumns(canvas)
    const hint = canvas.getByText(LINK_HINT)
    await expect(hint).toBeVisible()
    const box = hint.getBoundingClientRect()
    await expect(box.left).toBeGreaterThanOrEqual(treeBox.right)
    await expect(box.right).toBeLessThanOrEqual(episodesBox.left)
    await expect(box.bottom).toBe(treeBox.bottom)
    if (globals.theme === 'dark') await expect(getComputedStyle(hint).color).toBe(DARK_COLORS.textMuted)
  },
}

export const AFileIsArmed: Story = {
  ...createLinesStory(createLoadedMapper(SEASON_FOLDERS_PREVIEW), onAction),
  play: async ({ canvas, userEvent, globals }) => {
    const user = await getUser(userEvent)
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    const row = getFileTreeRowByName(canvas, FILE_OF_S01E01)
    const port = getFilePort(canvas, FILE_OF_S01E01)
    const { codeField } = getRowControls(canvas, FILE_OF_S01E01)
    const seasonOne = getSeasonHeader(canvas, 'Season 1')
    const [rowOfS01E02, rowOfS01E05] = [getEpisodeRow(canvas, 'S01E02'), getEpisodeRow(canvas, 'S01E05')]
    const armedPort = { kind: 'file', id: `${TOP_FOLDER}/Season 1/${FILE_OF_S01E01}` }

    await user.click(port)

    await expect(onAction).toHaveBeenLastCalledWith({ kind: 'togglePort', port: armedPort })
    await expect(port).toHaveAttribute('aria-pressed', 'true')
    await expectArmedOutline(row, true)
    const armedText = canvas.getByText(
      `Choose an episode for ${FILE_OF_S01E01}. With Shift the file gets one more episode. Escape cancels.`,
    )
    await expect(armedText).toBeVisible()
    await expect(canvas.queryByText(LINK_HINT)).toBeNull()
    if (globals.theme === 'dark') await expect(getComputedStyle(armedText).color).toBe(DARK_COLORS.text)
    await expect(rowOfS01E05).toHaveAccessibleName('Link to S01E05, #5, In Sonarr, 1 linked file')
    await expect(seasonOne).toHaveAccessibleName('Link the file to Season 1 by its number')

    await user.keyboard('{Shift>}')
    await user.click(rowOfS01E02)
    await user.keyboard('{/Shift}')
    await expect(codeField).toHaveValue('S01E01-E02')
    await expect(port).toHaveAttribute('aria-pressed', 'true')
    await expectArmedOutline(row, true)
    await expect(armedText).toBeVisible()

    await user.click(rowOfS01E05)
    const episode = { seasonNumber: 1, episodeNumber: 5 }
    await expect(onAction).toHaveBeenLastCalledWith({ kind: 'linkFile', path: armedPort.id, episode })
    await expect(codeField).toHaveValue('S01E05')
    await expect(port).toHaveAttribute('aria-pressed', 'false')
    await expectArmedOutline(row, false)
    await expect(canvas.getByText(LINK_HINT)).toBeVisible()
    await waitFor(() => expect(port).toHaveFocus())
    await expect(rowOfS01E05).toHaveAccessibleName('S01E05, #5, In Sonarr, 2 linked files')
    await expect(seasonOne).toHaveAccessibleName('Season 1 12 episodes')

    await user.click(rowOfS01E05)
    await expect(onAction).toHaveBeenLastCalledWith({ kind: 'highlightEpisode', code: 'S01E05' })
    await expect(rowOfS01E05).toHaveAttribute('aria-pressed', 'true')
    await expect(codeField).toHaveValue('S01E05')
  },
}

export const TheFocusIsOnThePortAfterAPressThatDoesNotFocusTheEpisodeRow: Story = {
  ...createLinesStory(createLoadedMapper(SEASON_FOLDERS_PREVIEW), onAction),
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    const port = getFilePort(canvas, FILE_OF_S01E01)
    const { codeField } = getRowControls(canvas, FILE_OF_S01E01)
    const rowOfS01E05 = getEpisodeRow(canvas, 'S01E05')

    await user.click(port)
    codeField.focus()
    // Some browsers do not focus a button on a click. A click from a script moves no focus either.
    rowOfS01E05.click()

    await waitFor(() => expect(port).toHaveAttribute('aria-pressed', 'false'))
    await waitFor(() => expect(port).toHaveFocus())
  },
}

export const AFolderIsArmed: Story = {
  ...createLinesStory(createLoadedMapper(SEASON_FOLDERS_PREVIEW), onAction),
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    const folderRow = getFileTreeRowByName(canvas, 'Season 1')
    const folderPort = canvas.getByRole('button', { name: 'Map the videos in Season 1' })
    const seasonOne = getSeasonHeader(canvas, 'Season 1')
    const rowOfS01E03 = getEpisodeRow(canvas, 'S01E03')
    const armedPort = { kind: 'folder', id: `${TOP_FOLDER}/Season 1` }
    const { codeField } = getRowControls(canvas, FILE_OF_S01E01)

    await user.click(folderPort)

    await expect(onAction).toHaveBeenLastCalledWith({ kind: 'togglePort', port: armedPort })
    await expect(folderPort).toHaveAttribute('aria-pressed', 'true')
    await expectArmedOutline(folderRow, true)
    const armedText = 'Choose a season or an episode for the videos in Season 1. Escape cancels.'
    await expect(canvas.getByText(armedText)).toBeVisible()
    await expect(rowOfS01E03).toHaveAccessibleName(
      'Map the videos of the folder from S01E03, #3, In Sonarr, 1 linked file',
    )
    await expect(seasonOne).toHaveAccessibleName('Map the videos of the folder to Season 1')

    // The folder holds the files 1 to 12, and the number 1 lands on the pressed episode.
    await user.click(rowOfS01E03)
    const target = { kind: 'episode', episode: { seasonNumber: 1, episodeNumber: 3 } }
    await expect(onAction).toHaveBeenLastCalledWith({ kind: 'mapFromPort', port: armedPort, target })
    await expect(codeField).toHaveValue('S01E03')
    await expect(folderPort).toHaveAttribute('aria-pressed', 'false')
    await expectArmedOutline(folderRow, false)
    await expect(canvas.queryByText(armedText)).toBeNull()
    await expect(canvas.getByText(LINK_HINT)).toBeVisible()

    // A press on a port arms its row in place of the armed row.
    await user.click(folderPort)
    const filePort = getFilePort(canvas, FILE_OF_S01E01)
    await user.click(filePort)
    await expect(canvas.getAllByRole('button', { pressed: true })).toEqual([filePort])
    await expectArmedOutline(folderRow, false)
    await expectArmedOutline(getFileTreeRowByName(canvas, FILE_OF_S01E01), true)
    await expect(canvas.queryByText(armedText)).toBeNull()
  },
}

export const APressOnASeasonHeaderWithAnArmedFileMapsTheFileByItsNumber: Story = {
  ...createLinesStory(createLoadedMapper(SEASON_FOLDERS_PREVIEW), onAction),
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    const fileName = getNumberedName('07')
    const port = getFilePort(canvas, fileName)
    port.scrollIntoView({ block: 'nearest' })
    const { codeField } = getRowControls(canvas, fileName)
    // An armed file gives the header another name, so the header is found first.
    const seasonOne = getSeasonHeader(canvas, 'Season 1')
    await user.click(port)
    await expect(codeField).toHaveValue('S02E07')

    await user.click(seasonOne)

    const armedPort = { kind: 'file', id: getNumberedPath('07') }
    const target = { kind: 'season', seasonNumber: 1 }
    await expect(onAction).toHaveBeenLastCalledWith({ kind: 'mapFromPort', port: armedPort, target })
    // The number 7 lands on the seventh episode of the season.
    await expect(codeField).toHaveValue('S01E07')
    await expect(port).toHaveAttribute('aria-pressed', 'false')
    await waitFor(() => expect(port).toHaveFocus())
  },
}

export const AfterALinkByNumberFailedTheFileStaysArmedWithItsOutline: Story = {
  // The file 'Staff talk' has no number in its name and no link.
  ...createLinesStory(createLoadedMapper(PREVIEW_WITH_UNMAPPED_FILE), onAction),
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const fileName = 'Staff talk [1080p].mkv'
    const port = getFilePort(canvas, fileName)
    port.scrollIntoView({ block: 'nearest' })
    const row = getFileTreeRowByName(canvas, fileName)
    const { codeField } = getRowControls(canvas, fileName)
    const [seasonOne, rowOfS01E03] = [getSeasonHeader(canvas, 'Season 1'), getEpisodeRow(canvas, 'S01E03')]
    await user.click(port)
    await expectArmedOutline(row, true)

    await user.click(seasonOne)

    const armedPort = { kind: 'file', id: UNMAPPED_PATH }
    await expect(onAction).toHaveBeenLastCalledWith({
      kind: 'mapFromPort',
      port: armedPort,
      target: { kind: 'season', seasonNumber: 1 },
    })
    await expect(codeField).toHaveValue('')
    await expect(port).toHaveAttribute('aria-pressed', 'true')
    await expectArmedOutline(row, true)

    await user.click(rowOfS01E03)
    await expect(codeField).toHaveValue('S01E03')
    await expect(port).toHaveAttribute('aria-pressed', 'false')
    await expectArmedOutline(row, false)
  },
}

export const AfterAFolderActionMappedNoFileTheFolderStaysArmed: Story = {
  ...createLinesStory(createLoadedMapper(SEASON_FOLDERS_PREVIEW), onAction),
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    // The folder 'Extras' holds one extra, and a folder action takes no extra.
    const folderPort = canvas.getByRole('button', { name: 'Map the videos in Extras' })
    const folderRow = getFileTreeRowByName(canvas, 'Extras')
    const rowOfS01E03 = getEpisodeRow(canvas, 'S01E03')
    await user.click(folderPort)

    await user.click(rowOfS01E03)

    await expect(folderPort).toHaveAttribute('aria-pressed', 'true')
    await expectArmedOutline(folderRow, true)
    await expect(queryLinkLineTitles(canvas)).toHaveLength(22)
  },
}

const NAME_OF_S01E02 = getSeasonOneName(2)
const PATH_OF_S01E01 = `${TOP_FOLDER}/Season 1/${FILE_OF_S01E01}`
const PATH_OF_S01E02 = `${TOP_FOLDER}/Season 1/${NAME_OF_S01E02}`
const PATH_OF_S01E03 = `${TOP_FOLDER}/Season 1/${getSeasonOneName(3)}`

/** A point of the port that lies in its right half, where a line leaves the port. */
function getRightHalfOfThePort(port: HTMLElement) {
  const box = port.getBoundingClientRect()
  return { x: box.left + 22, y: box.top + 16 }
}

/** The ids of the rows in the middle of the columns, in the empty space between them. */
function getEmptySpace(canvas: StoryCanvas) {
  const { treeBox, episodesBox } = getColumns(canvas)
  return { x: (treeBox.right + episodesBox.left) / 2, y: treeBox.top + 300 }
}

async function expectBox(row: HTMLElement, expected: DOMRect) {
  const box = row.getBoundingClientRect()
  await expect([box.left, box.top, box.width, box.height]).toEqual([
    expected.left,
    expected.top,
    expected.width,
    expected.height,
  ])
}

export const AFileIsDragged: Story = {
  // The file of S01E01 has no link, so that the drop makes the first link of the file.
  ...createLinesStory(
    applyMapperAction(createLoadedMapper(SEASON_FOLDERS_PREVIEW), { kind: 'removeLink', path: PATH_OF_S01E01 }),
    onAction,
  ),
  play: async ({ canvas }) => {
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(21))
    const port = getFilePort(canvas, FILE_OF_S01E01)
    const { codeField } = getRowControls(canvas, FILE_OF_S01E01)
    const [rowOfS01E01, rowOfS01E05] = [getEpisodeRow(canvas, 'S01E01'), getEpisodeRow(canvas, 'S01E05')]
    const boxOfS01E01 = rowOfS01E01.getBoundingClientRect()
    const press = getCenter(port)

    scriptPointer.press(port)
    scriptPointer.move({ x: press.x + 4, y: press.y })
    await expect(canvas.queryByText('Drop on an episode or a season')).toBeNull()

    scriptPointer.move({ x: press.x + 5, y: press.y })
    await canvas.findByText('Drop on an episode or a season')
    await expect(getDropTargetRows(canvas)).toEqual([])

    scriptPointer.move(getCenter(rowOfS01E01))
    const label = await canvas.findByText('Link to S01E01')
    await expect(getDropTargetRows(canvas)).toEqual([rowOfS01E01])
    await expectBox(rowOfS01E01, boxOfS01E01)
    const labelBox = label.getBoundingClientRect()
    await expect(labelBox.left).toBeCloseTo(getCenter(rowOfS01E01).x + 14, 0)
    await expect(labelBox.top).toBeCloseTo(getCenter(rowOfS01E01).y + 18, 0)
    // A move inside the same row keeps the target, and the label still follows the pointer.
    const inRow = { x: getCenter(rowOfS01E01).x - 30, y: getCenter(rowOfS01E01).y + 2 }
    scriptPointer.move(inRow)
    await waitFor(() => expect(label.getBoundingClientRect().left).toBeCloseTo(inRow.x + 14, 0))
    await expect(label.getBoundingClientRect().top).toBeCloseTo(inRow.y + 18, 0)
    await expect(getDropTargetRows(canvas)).toEqual([rowOfS01E01])
    await waitFor(() => expect(getPreviewLinesOnScreen(canvas)).toHaveLength(1))
    const [previewLine] = getPreviewLinesOnScreen(canvas)
    await expect(previewLine!.isRefused).toBe(false)
    await expect(previewLine!.start.y).toBeCloseTo(getCenter(port).y, 0)
    await expect(previewLine!.end.y).toBeCloseTo(getCenter(rowOfS01E01).y, 0)

    scriptPointer.move(getCenter(rowOfS01E05))
    await canvas.findByText('Link to S01E05')
    await expect(getDropTargetRows(canvas)).toEqual([rowOfS01E05])
    await expectBox(rowOfS01E01, boxOfS01E01)
    await expect(codeField).toHaveValue('')
    await expect(onAction).not.toHaveBeenCalled()

    scriptPointer.release(getCenter(rowOfS01E05))

    const episode = { seasonNumber: 1, episodeNumber: 5 }
    await waitFor(() => expect(codeField).toHaveValue('S01E05'))
    await expect(onAction).toHaveBeenCalledTimes(1)
    await expect(onAction).toHaveBeenLastCalledWith({ kind: 'linkFile', path: PATH_OF_S01E01, episode })
    await expect(canvas.queryByText('Link to S01E05')).toBeNull()
    await expect(getDropTargetRows(canvas)).toEqual([])
    await expect(getPreviewLinesOnScreen(canvas)).toEqual([])
  },
}

export const ADragWithTheRealMouseLinksTheFile: Story = {
  ...createLinesStory(
    applyMapperAction(createLoadedMapper(SEASON_FOLDERS_PREVIEW), { kind: 'removeLink', path: PATH_OF_S01E01 }),
    onAction,
  ),
  play: async ({ canvas }) => {
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(21))
    const port = getFilePort(canvas, FILE_OF_S01E01)
    const { codeField } = getRowControls(canvas, FILE_OF_S01E01)
    const rowOfS01E05 = getEpisodeRow(canvas, 'S01E05')

    // The real mouse presses the dot, moves to the row and releases there. Inside Storybook script events stand in.
    const realUser = await getRealUser()
    if (realUser === undefined) {
      scriptPointer.press(port)
      scriptPointer.move(getCenter(rowOfS01E05))
      scriptPointer.release(getCenter(rowOfS01E05))
    } else {
      await realUser.dragAndDrop(port, rowOfS01E05)
    }

    const episode = { seasonNumber: 1, episodeNumber: 5 }
    await waitFor(() => expect(codeField).toHaveValue('S01E05'))
    await expect(onAction).toHaveBeenCalledTimes(1)
    await expect(onAction).toHaveBeenLastCalledWith({ kind: 'linkFile', path: PATH_OF_S01E01, episode })
    // The release is no click: the port arms nothing, and the row is not highlighted.
    await expect(port).toHaveAttribute('aria-pressed', 'false')
    await expect(rowOfS01E05).toHaveAttribute('aria-pressed', 'false')
    await expect(canvas.queryByText('Link to S01E05')).toBeNull()
  },
}

export const ANewLinkDragThatEndsOnEmptySpaceChangesNothing: Story = {
  ...createLinesStory(createLoadedMapper(SEASON_FOLDERS_PREVIEW), onAction),
  play: async ({ canvas }) => {
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    const port = getFilePort(canvas, FILE_OF_S01E01)
    const { codeField } = getRowControls(canvas, FILE_OF_S01E01)
    const emptySpace = getEmptySpace(canvas)

    // The drag starts from the right half of the port of a linked file, where its line leaves the port.
    const press = getRightHalfOfThePort(port)
    scriptPointer.press(port, press)
    scriptPointer.move(emptySpace)
    await canvas.findByText('Drop on an episode or a season')
    scriptPointer.release(emptySpace)

    await waitFor(() => expect(canvas.queryByText('Drop on an episode or a season')).toBeNull())
    await expect(onAction).not.toHaveBeenCalled()
    await expect(codeField).toHaveValue('S01E01')
    await expect(queryLinkLineTitles(canvas)).toHaveLength(22)
    await expect(port).toHaveAttribute('aria-pressed', 'false')
  },
}

export const ADragWithShiftAddsAnEpisode: Story = {
  ...createLinesStory(createLoadedMapper(SEASON_FOLDERS_PREVIEW), onAction, true),
  play: async ({ canvas }) => {
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    const port = getFilePort(canvas, NAME_OF_S01E02)
    const { codeField } = getRowControls(canvas, NAME_OF_S01E02)
    const [rowOfS01E03, rowOfS01E07] = [getEpisodeRow(canvas, 'S01E03'), getEpisodeRow(canvas, 'S01E07')]
    const withShift = { shiftKey: true }

    scriptPointer.press(port, getRightHalfOfThePort(port))
    scriptPointer.move(getCenter(rowOfS01E03), withShift)
    await canvas.findByText('Add: S01E02-E03')
    await expect(getDropTargetRows(canvas)).toEqual([rowOfS01E03])
    scriptPointer.release(getCenter(rowOfS01E03), withShift)

    const episode = { seasonNumber: 1, episodeNumber: 3 }
    await waitFor(() => expect(codeField).toHaveValue('S01E02-E03'))
    await expect(onAction).toHaveBeenCalledTimes(1)
    await expect(onAction).toHaveBeenLastCalledWith({ kind: 'addEpisode', path: PATH_OF_S01E02, episode })
  },
}

export const ADragWithShiftToAnEpisodeThatLeavesAGapIsRefusedWithAToast: Story = {
  ...createLinesStory(createLoadedMapper(SEASON_FOLDERS_PREVIEW), onAction, true),
  play: async ({ canvas }) => {
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    const port = getFilePort(canvas, NAME_OF_S01E02)
    const { codeField } = getRowControls(canvas, NAME_OF_S01E02)
    const rowOfS01E07 = getEpisodeRow(canvas, 'S01E07')
    const withShift = { shiftKey: true }

    scriptPointer.press(port, getRightHalfOfThePort(port))
    scriptPointer.move(getCenter(rowOfS01E07), withShift)
    await canvas.findByText('Not possible: the episodes do not follow each other')
    await waitFor(() => expect(getPreviewLinesOnScreen(canvas).map((line) => line.isRefused)).toEqual([true]))
    scriptPointer.release(getCenter(rowOfS01E07), withShift)

    const cause = 'S01E07 was not added, because the episodes of one file must follow each other.'
    const stack = await within(document.body).findByRole('status', { name: 'Messages' })
    await within(stack).findByText(`${cause} Pick an episode next to S01E02.`)
    await waitFor(() => expect(canvas.queryByText(/^Not possible/)).toBeNull())
    await expect(codeField).toHaveValue('S01E02')
    const episode = { seasonNumber: 1, episodeNumber: 7 }
    await expect(onAction).toHaveBeenLastCalledWith({ kind: 'addEpisode', path: PATH_OF_S01E02, episode })
  },
}

const TOP_FOLDER_PORT_NAME = `Map the videos in ${TOP_FOLDER}`

/** The code in the code field of the file of the top folder by its number text, or of a file by its name. */
function getCode(canvas: StoryCanvas, name: string): string {
  return (getRowControls(canvas, name).codeField as HTMLInputElement).value
}

function getBackground(row: HTMLElement): string {
  return getComputedStyle(row).backgroundColor
}

export const DuringADragTheHoverOfAnotherRowShowsNoHighlight: Story = {
  ...createLinesStory(createLoadedMapper(SEASON_FOLDERS_PREVIEW), onAction),
  play: async ({ canvas }) => {
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    const otherFileRow = getFileTreeRowByName(canvas, NAME_OF_S01E02)
    const rowOfS01E05 = getEpisodeRow(canvas, 'S01E05')
    const resting = getBackground(otherFileRow)

    // The real pointer rests on a file row, which is no target of the drag.
    await expectWhileHovered(otherFileRow, async () => {
      await expect(getBackground(otherFileRow)).not.toBe(resting)

      scriptPointer.press(getFilePort(canvas, FILE_OF_S01E01))
      scriptPointer.move(getCenter(rowOfS01E05))
      await canvas.findByText('Link to S01E05')

      await expect(getBackground(otherFileRow)).toBe(resting)
      await expect(getDropTargetRows(canvas)).toEqual([rowOfS01E05])
      scriptPointer.cancel(getCenter(rowOfS01E05))
    })
  },
}

export const DuringADragTheHoverOfTheDropTargetDoesNotCoverItsTint: Story = {
  ...createLinesStory(createLoadedMapper(SEASON_FOLDERS_PREVIEW), onAction),
  play: async ({ canvas }) => {
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    const rowOfS01E05 = getEpisodeRow(canvas, 'S01E05')
    const resting = getBackground(rowOfS01E05)

    // The real pointer rests on the row where the drag ends, like it does when a person drags.
    await expectWhileHovered(rowOfS01E05, async () => {
      const hovered = getBackground(rowOfS01E05)
      await expect(hovered).not.toBe(resting)

      scriptPointer.press(getFilePort(canvas, FILE_OF_S01E01))
      scriptPointer.move(getCenter(rowOfS01E05))
      await canvas.findByText('Link to S01E05')

      const tinted = getBackground(rowOfS01E05)
      await expect(tinted).not.toBe(hovered)
      await expect(tinted).not.toBe(resting)
      scriptPointer.cancel(getCenter(rowOfS01E05))
    })
  },
}

export const AFolderIsDraggedOnAnEpisode: Story = {
  ...createLinesStory(createLoadedMapper(SEASON_FOLDERS_PREVIEW), onAction),
  play: async ({ canvas }) => {
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    const port = canvas.getByRole('button', { name: TOP_FOLDER_PORT_NAME })
    const rowOfS01E03 = getEpisodeRow(canvas, 'S01E03')

    scriptPointer.press(port)
    scriptPointer.move({ x: getCenter(port).x - 20, y: getCenter(port).y })
    await canvas.findByText('Drop on an episode or a season to map the videos of the folder')
    scriptPointer.move(getCenter(rowOfS01E03))

    // The files 01 to 09 and the second version 09v2 stand directly in the folder. The plan shows a line for each.
    await canvas.findByText('Map 10 files from S01E03 by number')
    await expect(getDropTargetRows(canvas)).toEqual([rowOfS01E03])
    await waitFor(() => expect(getPreviewLinesOnScreen(canvas)).toHaveLength(10))
    await expect(getCode(canvas, getNumberedName('01'))).toBe('S02E01')

    scriptPointer.release(getCenter(rowOfS01E03))

    const target = { kind: 'episode', episode: { seasonNumber: 1, episodeNumber: 3 } }
    await waitFor(() => expect(getCode(canvas, getNumberedName('01'))).toBe('S01E03'))
    await expect(onAction).toHaveBeenLastCalledWith({
      kind: 'mapFromPort',
      port: { kind: 'folder', id: TOP_FOLDER },
      target,
    })
    await expect(getCode(canvas, getNumberedName('09'))).toBe('S01E11')
    await expect(getCode(canvas, getNumberedName('09v2'))).toBe('S01E11')
    await expect(getCode(canvas, getSeasonOneName(3))).toBe('S01E03')
    await expect(getCode(canvas, getSeasonOneName(12))).toBe('S01E12')
    await expect(getCode(canvas, 'sample.mkv')).toBe('')
  },
}

export const AFolderIsDraggedOnASeasonHeader: Story = {
  ...createLinesStory(createLoadedMapper(SEASON_FOLDERS_PREVIEW), onAction),
  play: async ({ canvas }) => {
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    const port = canvas.getByRole('button', { name: TOP_FOLDER_PORT_NAME })
    const seasonOne = getSeasonHeader(canvas, 'Season 1')

    scriptPointer.press(port)
    scriptPointer.move(getCenter(seasonOne))

    // The number 1 lands on the first episode of the season, and each number counts from there.
    await canvas.findByText('Map 10 files to Season 1 by number')
    await expect(getDropTargetRows(canvas)).toEqual([seasonOne])
    scriptPointer.release(getCenter(seasonOne))

    await waitFor(() => expect(getCode(canvas, getNumberedName('01'))).toBe('S01E01'))
    await expect(getCode(canvas, getNumberedName('09'))).toBe('S01E09')
    await expect(onAction).toHaveBeenLastCalledWith({
      kind: 'mapFromPort',
      port: { kind: 'folder', id: TOP_FOLDER },
      target: { kind: 'season', seasonNumber: 1 },
    })
  },
}

export const TheAltKeyChangesNothingDuringAFolderDrag: Story = {
  ...createLinesStory(createLoadedMapper(SEASON_FOLDERS_PREVIEW), onAction),
  play: async ({ canvas }) => {
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    const port = canvas.getByRole('button', { name: TOP_FOLDER_PORT_NAME })
    const rowOfS01E03 = getEpisodeRow(canvas, 'S01E03')
    const withAlt = { altKey: true }

    scriptPointer.press(port)
    scriptPointer.move(getCenter(rowOfS01E03), withAlt)

    await canvas.findByText('Map 10 files from S01E03 by number')
    await expect(canvas.queryByText(/\bAlt\b/)).toBeNull()
    scriptPointer.release(getCenter(rowOfS01E03), withAlt)

    await waitFor(() => expect(getCode(canvas, getNumberedName('01'))).toBe('S01E03'))
    await expect(getCode(canvas, getNumberedName('09'))).toBe('S01E11')
    await expect(getCode(canvas, getSeasonOneName(3))).toBe('S01E03')
  },
}

export const TheEpisodeEndOfALineIsDraggedToAnotherEpisode: Story = {
  ...createLinesStory(createLoadedMapper(SEASON_FOLDERS_PREVIEW), onAction),
  play: async ({ canvas }) => {
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    const { codeField } = getRowControls(canvas, NAME_OF_S01E02)
    const [rowOfS01E02, rowOfS01E05] = [getEpisodeRow(canvas, 'S01E02'), getEpisodeRow(canvas, 'S01E05')]
    const lineTitle = `${NAME_OF_S01E02} to S01E02`
    await expect(queryLinkLineTitles(canvas)).toContain(lineTitle)

    // The press is on the end marker, which lies above the ring of the row.
    scriptPointer.press(rowOfS01E02, getRingCenter(rowOfS01E02))
    scriptPointer.move(getEmptySpace(canvas))
    await canvas.findByText('Drop on empty space to remove the link to S01E02')
    await waitFor(() => expect(queryLinkLineTitles(canvas)).not.toContain(lineTitle))

    scriptPointer.move(getCenter(rowOfS01E05))
    await canvas.findByText('Move the link to S01E05')
    await expect(getDropTargetRows(canvas)).toEqual([rowOfS01E05])
    await waitFor(() => expect(getPreviewLinesOnScreen(canvas)).toHaveLength(1))
    await expect(queryLinkLineTitles(canvas)).not.toContain(lineTitle)

    scriptPointer.release(getCenter(rowOfS01E05))

    const [from, to] = [{ seasonNumber: 1, episodeNumber: 2 }, { seasonNumber: 1, episodeNumber: 5 }]
    await waitFor(() => expect(codeField).toHaveValue('S01E05'))
    await expect(onAction).toHaveBeenLastCalledWith({ kind: 'moveEnd', path: PATH_OF_S01E02, from, to })
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toContain(`${NAME_OF_S01E02} to S01E05`))
    await expect(queryLinkLineTitles(canvas)).not.toContain(lineTitle)
  },
}

// The file of S01E02 holds S01E02-E03, and the file of S01E03 has no link, so the end marker at S01E03 is its own.
const MAPPER_WITH_A_LINK_OF_TWO_EPISODES = applyMapperAction(
  applyMapperAction(createLoadedMapper(SEASON_FOLDERS_PREVIEW), { kind: 'removeLink', path: PATH_OF_S01E03 }),
  { kind: 'setCode', path: PATH_OF_S01E02, text: 'S01E02-E03' },
)

export const TheEpisodeEndOfALineDraggedToAnEpisodeThatLeavesAGapIsRefusedWithAToast: Story = {
  ...createLinesStory(MAPPER_WITH_A_LINK_OF_TWO_EPISODES, onAction, true),
  play: async ({ canvas }) => {
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    const { codeField } = getRowControls(canvas, NAME_OF_S01E02)
    const [rowOfS01E03, rowOfS01E07] = [getEpisodeRow(canvas, 'S01E03'), getEpisodeRow(canvas, 'S01E07')]

    scriptPointer.press(rowOfS01E03, getRingCenter(rowOfS01E03))
    scriptPointer.move(getCenter(rowOfS01E07))
    await canvas.findByText('Not possible: the episodes do not follow each other')
    await waitFor(() => expect(getPreviewLinesOnScreen(canvas).map((line) => line.isRefused)).toEqual([true]))
    scriptPointer.release(getCenter(rowOfS01E07))

    const cause = 'S01E03 was not moved to S01E07, because the episodes of one file must follow each other.'
    await within(await within(document.body).findByRole('status', { name: 'Messages' })).findByText(cause)
    await expect(codeField).toHaveValue('S01E02-E03')
    const [from, to] = [{ seasonNumber: 1, episodeNumber: 3 }, { seasonNumber: 1, episodeNumber: 7 }]
    await expect(onAction).toHaveBeenLastCalledWith({ kind: 'moveEnd', path: PATH_OF_S01E02, from, to })
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toContain(`${NAME_OF_S01E02} to S01E03`))
  },
}

export const ADragOfTheEpisodeEndWithTheRealMouseMovesTheLink: Story = {
  ...createLinesStory(createLoadedMapper(SEASON_FOLDERS_PREVIEW), onAction),
  play: async ({ canvas }) => {
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    const { codeField } = getRowControls(canvas, NAME_OF_S01E02)
    const [rowOfS01E02, rowOfS01E05] = [getEpisodeRow(canvas, 'S01E02'), getEpisodeRow(canvas, 'S01E05')]

    // The real mouse presses the end marker at the ring of the row, moves to the other row and releases there.
    const realUser = await getRealUser()
    if (realUser === undefined) {
      scriptPointer.press(rowOfS01E02, getRingCenter(rowOfS01E02))
      scriptPointer.move(getCenter(rowOfS01E05))
      scriptPointer.release(getCenter(rowOfS01E05))
    } else {
      const ring = getRingCenter(rowOfS01E02)
      const box = rowOfS01E02.getBoundingClientRect()
      await realUser.dragAndDrop(rowOfS01E02, rowOfS01E05, { sourcePosition: { x: ring.x - box.left, y: 18 } })
    }

    const [from, to] = [{ seasonNumber: 1, episodeNumber: 2 }, { seasonNumber: 1, episodeNumber: 5 }]
    await waitFor(() => expect(codeField).toHaveValue('S01E05'))
    await expect(onAction).toHaveBeenCalledTimes(1)
    await expect(onAction).toHaveBeenLastCalledWith({ kind: 'moveEnd', path: PATH_OF_S01E02, from, to })
    await expect(rowOfS01E02).toHaveAttribute('aria-pressed', 'false')
    await expect(rowOfS01E05).toHaveAttribute('aria-pressed', 'false')
  },
}

export const TheEpisodeEndOfALineStartsADragFromATargetOf24By24Px: Story = {
  ...createLinesStory(createLoadedMapper(SEASON_FOLDERS_PREVIEW), onAction),
  play: async ({ canvas }) => {
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    const rowOfS01E02 = getEpisodeRow(canvas, 'S01E02')
    const ring = getRingCenter(rowOfS01E02)
    const emptySpace = getEmptySpace(canvas)
    const label = 'Drop on empty space to remove the link to S01E02'

    // The marker has a radius of 6 px, and the target reaches 12 px from its center on every side.
    for (const place of [
      { x: ring.x + 11, y: ring.y },
      { x: ring.x, y: ring.y - 11 },
      { x: ring.x, y: ring.y + 11 },
    ]) {
      scriptPointer.press(rowOfS01E02, place)
      scriptPointer.move(emptySpace)
      await canvas.findByText(label)
      scriptPointer.cancel(emptySpace)
      await waitFor(() => expect(canvas.queryByText(label)).toBeNull())
    }

    scriptPointer.press(rowOfS01E02, { x: ring.x + 14, y: ring.y })
    scriptPointer.move(emptySpace)
    scriptPointer.release(emptySpace)
    await expect(onAction).not.toHaveBeenCalled()
  },
}

export const ADragThatEndsOnTheRowWhereItBeganPressesNothing: Story = {
  ...createLinesStory(createLoadedMapper(SEASON_FOLDERS_PREVIEW), onAction),
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    const rowOfS01E02 = getEpisodeRow(canvas, 'S01E02')
    const ring = getRingCenter(rowOfS01E02)
    const further = { x: ring.x + 30, y: ring.y }

    // The end of the line moves within its own row and is released there. The browser sends a click then.
    scriptPointer.press(rowOfS01E02, ring)
    scriptPointer.move(further)
    await canvas.findByText('Move the link to S01E02')
    scriptPointer.release(further)
    rowOfS01E02.click()

    await waitFor(() => expect(canvas.queryByText('Move the link to S01E02')).toBeNull())
    await expect(rowOfS01E02).toHaveAttribute('aria-pressed', 'false')
    await expect(onAction).not.toHaveBeenCalledWith({ kind: 'highlightEpisode', code: 'S01E02' })
    await expect(getRowControls(canvas, NAME_OF_S01E02).codeField).toHaveValue('S01E02')

    await user.click(rowOfS01E02)
    await expect(onAction).toHaveBeenLastCalledWith({ kind: 'highlightEpisode', code: 'S01E02' })
    await expect(rowOfS01E02).toHaveAttribute('aria-pressed', 'true')
  },
}

export const ThePointerRestsWithin40PxOfAnEdge: Story = {
  ...createLinesStory(createLoadedMapper(SEASON_FOLDERS_PREVIEW), onAction),
  play: async ({ canvas }) => {
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    const list = getEpisodeList(canvas)
    const port = getFilePort(canvas, FILE_OF_S01E01)
    const box = list.getBoundingClientRect()
    await expect(list.scrollTop).toBe(0)
    scriptPointer.press(port)

    // The pointer moves once to a place 20 px above the end of the list and then rests there.
    const place = { x: box.left + 100, y: box.bottom - 20 }
    scriptPointer.move(place)
    const firstLabel = (await canvas.findByText(/^Link to S\d\dE\d\d$/)).textContent
    await waitFor(() => expect(list.scrollTop).toBeGreaterThan(0))
    const scrolledOnce = list.scrollTop
    await waitFor(() => expect(list.scrollTop).toBeGreaterThan(scrolledOnce + 50))
    await waitFor(() => expect(canvas.getByText(/^Link to S\d\dE\d\d$/).textContent).not.toBe(firstLabel))

    scriptPointer.move({ x: place.x, y: box.top + 20 })
    await waitFor(() => expect(list.scrollTop).toBe(0))

    scriptPointer.release(getEmptySpace(canvas))
    await waitFor(() => expect(canvas.queryByText(/^Link to S\d\dE\d\d$/)).toBeNull())
    await expect(onAction).not.toHaveBeenCalled()
  },
}

export const AMoveOfThePointerWithoutAPressedButtonEndsTheDragWithoutAChange: Story = {
  ...createLinesStory(createLoadedMapper(SEASON_FOLDERS_PREVIEW), onAction),
  play: async ({ canvas }) => {
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    const port = getFilePort(canvas, FILE_OF_S01E01)
    const rowOfS01E05 = getEpisodeRow(canvas, 'S01E05')

    scriptPointer.press(port)
    scriptPointer.move(getCenter(rowOfS01E05))
    await canvas.findByText('Link to S01E05')

    // The page missed the release of the button, for example because it happened outside of the window.
    scriptPointer.move(getCenter(rowOfS01E05), { buttons: 0 })

    await waitFor(() => expect(canvas.queryByText('Link to S01E05')).toBeNull())
    await expect(getDropTargetRows(canvas)).toEqual([])
    scriptPointer.release(getCenter(rowOfS01E05))
    await expect(onAction).not.toHaveBeenCalled()
    await expect(getRowControls(canvas, FILE_OF_S01E01).codeField).toHaveValue('S01E01')
  },
}

export const TheStripAboveAStickySeasonHeaderBelongsToTheHeader: Story = {
  ...createLinesStory(createLoadedMapper(SEASON_FOLDERS_PREVIEW), onAction),
  play: async ({ canvas }) => {
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    const list = getEpisodeList(canvas)
    const seasonOne = getSeasonHeader(canvas, 'Season 1')
    list.scrollTop = 120
    // The header sticks to the top of the list, and an episode row of its season lies under the strip above it.
    const strip = { x: getCenter(seasonOne).x, y: list.getBoundingClientRect().top + 2 }
    const rowsAtTheStrip = within(list)
      .getAllByRole('button')
      .filter((row) => document.elementsFromPoint(strip.x, strip.y).includes(row))
    await expect(rowsAtTheStrip).toHaveLength(1)
    await expect(rowsAtTheStrip[0]).not.toBe(seasonOne)

    scriptPointer.press(getFilePort(canvas, FILE_OF_S01E01))
    scriptPointer.move(strip)

    await waitFor(() => expect(getDropTargetRows(canvas)).toEqual([seasonOne]))
    scriptPointer.cancel(strip)
  },
}

export const ACanceledTouchEndsTheDragWithoutAChange: Story = {
  ...createLinesStory(createLoadedMapper(SEASON_FOLDERS_PREVIEW), onAction),
  play: async ({ canvas }) => {
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    const port = getFilePort(canvas, FILE_OF_S01E01)
    const rowOfS01E05 = getEpisodeRow(canvas, 'S01E05')
    const touch = { pointerType: 'touch' } as const

    scriptPointer.press(port, getCenter(port), touch)
    scriptPointer.move(getCenter(rowOfS01E05), touch)
    await canvas.findByText('Link to S01E05')
    await expect(getDropTargetRows(canvas)).toEqual([rowOfS01E05])

    scriptPointer.cancel(getCenter(rowOfS01E05), touch)

    await waitFor(() => expect(canvas.queryByText('Link to S01E05')).toBeNull())
    await expect(getDropTargetRows(canvas)).toEqual([])
    await expect(getPreviewLinesOnScreen(canvas)).toEqual([])
    await expect(onAction).not.toHaveBeenCalled()
    await expect(getRowControls(canvas, FILE_OF_S01E01).codeField).toHaveValue('S01E01')
  },
}

export const At1023PxAndBelowWithAMiddleColumnOf96Px: Story = {
  parameters: { viewWidth: 973 },
  globals: { viewport: { value: 'width1023', isRotated: false } },
  play: async ({ canvas }) => {
    const { treeBox, episodesBox } = getColumns(canvas)
    await expect(episodesBox.left - treeBox.right).toBe(96)
    await expect(episodesBox.right).toBe(973)
    // The middle column has no hint.
    const middle = getMiddlePart(canvas, 300)
    await expect(middle.getBoundingClientRect().width).toBe(96)
    await expect((middle as HTMLElement).innerText).toBe('')
    await expect(canvas.getByText(LINK_HINT)).not.toBeVisible()
    await expectReadableRow(canvas)
    await expectNoSidewaysScroll(canvas)
  },
}

export const At1023PxAndBelowAnArmedFileIsNamedInTheMiddleColumn: Story = {
  args: { armedPort: { kind: 'file', id: `${TOP_FOLDER}/Season 1/${FILE_OF_S01E01}` } },
  parameters: { viewWidth: 973 },
  globals: { viewport: { value: 'width1023', isRotated: false } },
  play: async ({ canvas }) => {
    const { treeBox, episodesBox } = getColumns(canvas)
    await expect(episodesBox.left - treeBox.right).toBe(96)
    // The head of the middle column is 44 px high, and the text stands below it.
    const armedText = canvas.getByText(
      `Choose an episode for ${FILE_OF_S01E01}. With Shift the file gets one more episode. Escape cancels.`,
    )
    await expect(armedText).toBeVisible()
    const box = armedText.getBoundingClientRect()
    await expect(box.left).toBeGreaterThanOrEqual(treeBox.right)
    await expect(box.right).toBeLessThanOrEqual(episodesBox.left)
    await expect(box.top).toBeGreaterThanOrEqual(treeBox.top + 44)
    await expect(canvas.queryByText(LINK_HINT)).toBeNull()
    await expectNoSidewaysScroll(canvas)
  },
}

export const At900PxFileNamesAndStatesStayReadable: Story = {
  parameters: { viewWidth: 850 },
  globals: { viewport: { value: 'width900', isRotated: false } },
  play: async ({ canvas }) => {
    const { treeBox, episodesBox } = getColumns(canvas)
    await expect(episodesBox.left - treeBox.right).toBe(96)
    await expectReadableRow(canvas)
    await expectNoSidewaysScroll(canvas)
    await expectHeadsOfTheSameHeight(canvas)
  },
}

export const At768PxFileNamesAndStatesStayReadable: Story = {
  parameters: { viewWidth: 718 },
  globals: { viewport: { value: 'width768', isRotated: false } },
  play: async ({ canvas }) => {
    const { treeBox, episodesBox } = getColumns(canvas)
    await expect(episodesBox.left - treeBox.right).toBe(96)
    await expect(episodesBox.width).toBeGreaterThanOrEqual(240)
    await expectReadableRow(canvas)
    await expectNoSidewaysScroll(canvas)
    await expectHeadsOfTheSameHeight(canvas)
    // The row of an episode shows its label, its absolute number and its status swatch inside the column.
    const row = within(getEpisodeRow(canvas, 'S01E10'))
    for (const part of [row.getByText('E10'), row.getByText('#10'), row.getByRole('img', { name: 'In Sonarr' })]) {
      const box = part.getBoundingClientRect()
      await expect(box.width).toBeGreaterThan(0)
      await expect(box.right).toBeLessThanOrEqual(episodesBox.right)
    }
  },
}

// The second version '09v2' is ticked beside its first version. Season 1 is collapsed, so that the episode of
// both files is in view.
const CONFLICT_ACTIONS: MapperAction[] = [
  { kind: 'toggleFile', path: getNumberedPath('09v2') },
  { kind: 'toggleSeason', seasonNumber: 1 },
]

export const At768PxTheNotesOfAConflictRowStayInsideTheColumn: Story = {
  ...createLinesStory(CONFLICT_ACTIONS.reduce(applyMapperAction, createLoadedMapper(SEASON_FOLDERS_PREVIEW)), fn()),
  parameters: { viewWidth: 718, layout: 'fullscreen' },
  globals: { viewport: { value: 'width768', isRotated: false } },
  play: async ({ canvas }) => {
    const row = getEpisodeRow(canvas, 'S02E09')
    await expect(row).toHaveAccessibleName(
      'S02E09, #21, Missing, 2 linked files, conflict of 2 selected files, downloads',
    )
    // The row holds two notes and the download mark. Each of them lies inside the row, and nothing covers it.
    await expect(row.scrollWidth).toBe(row.clientWidth)
    const rowBox = row.getBoundingClientRect()
    const mark = getDownloadMark(row)
    await expect(mark.getBoundingClientRect().width).toBeGreaterThan(12)
    for (const part of [within(row).getByText('2 files'), within(row).getByText('2 selected'), mark]) {
      const box = part.getBoundingClientRect()
      await expect(box.left).toBeGreaterThanOrEqual(rowBox.left)
      await expect(box.right).toBeLessThanOrEqual(rowBox.right)
      await expect(box.top).toBeGreaterThanOrEqual(rowBox.top)
      await expect(box.bottom).toBeLessThanOrEqual(rowBox.bottom)
      await expectNotCovered(part)
    }
    await expectNoSidewaysScroll(canvas)
  },
}

export const TheThreeColumnHeadsHaveTheSameHeight: Story = {
  play: async ({ canvas }) => {
    await expectHeadsOfTheSameHeight(canvas)
    // The lists of both columns start directly under the heads.
    const listTops = [canvas.getByRole('list'), getEpisodeList(canvas)].map((list) => list.getBoundingClientRect().top)
    await expect(listTops).toEqual([44, 44])
  },
}

export const BothColumnsScrollOnTheirOwnAndTheLinesFollow: Story = {
  play: async ({ canvas }) => {
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    const fileList = canvas.getByRole('list')
    const episodeList = getEpisodeList(canvas)
    const port = getFilePort(canvas, FILE_OF_S01E01)
    const row = getEpisodeRow(canvas, 'S01E01')
    // The y of the start and of the end of the line, and the y of the middle of the port and of the episode row.
    const getYOfLineEnds = () => {
      const line = getLineOnScreen(canvas, FILE_OF_S01E01, 'S01E01')
      return [Math.round(line.start.y), Math.round(line.end.y)]
    }
    const getYOfRows = () => [Math.round(getCenter(port).y), Math.round(getCenter(row).y)]
    await expect(getYOfLineEnds()).toEqual(getYOfRows())
    const [portYAtStart, rowYAtStart] = getYOfRows() as [number, number]

    // The file list moves by 100 px. The episodes column stays, and the line follows its file row.
    fileList.scrollTop = 100
    await expect(episodeList.scrollTop).toBe(0)
    await expect(getYOfRows()).toEqual([portYAtStart - 100, rowYAtStart])
    await waitFor(() => expect(getYOfLineEnds()).toEqual(getYOfRows()))

    // The episodes column moves by 20 px. The file list stays, and the line follows its episode row.
    episodeList.scrollTop = 20
    await expect(fileList.scrollTop).toBe(100)
    await expect(getYOfRows()).toEqual([portYAtStart - 100, rowYAtStart - 20])
    await waitFor(() => expect(getYOfLineEnds()).toEqual(getYOfRows()))
  },
}

export const ThePreviewLoadsAgainWithTheOldRowsVisible: Story = {
  args: { isLoading: true },
  play: async ({ canvas }) => {
    // The busy mark is a bar without a value over the whole width of the view.
    const bar = canvas.getByRole('progressbar', { name: 'Loading the preview again' })
    await expect(bar).not.toHaveAttribute('aria-valuenow')
    const box = bar.getBoundingClientRect()
    await expect([box.left, box.top, box.width]).toEqual([0, 0, 1358])
    // The view around both columns is marked busy for assistive technology.
    await expect(canvas.getByRole('region', { name: 'Sonarr' }).closest('[aria-busy="true"]')).toContainElement(bar)
    // The old rows and their lines stay. The rows of both columns are dimmed, because the new answer can change them.
    await expect(within(getFileTreeRowByName(canvas, FILE_OF_S01E01)).getByRole('combobox')).toHaveValue('S01E01')
    await expect(getEpisodeRow(canvas, 'S01E01')).toBeVisible()
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    await expect(getListOpacities(canvas)).toEqual(['0.6', '0.6'])
  },
}

export const WithoutALoadTheViewHasNoBusyMark: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole('progressbar')).toBeNull()
    await expect(canvas.getByRole('region', { name: 'Sonarr' }).closest('[aria-busy]')).toBeNull()
    await expect(getListOpacities(canvas)).toEqual(['1', '1'])
  },
}
