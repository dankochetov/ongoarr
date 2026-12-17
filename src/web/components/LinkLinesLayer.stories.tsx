import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, waitFor, within } from 'storybook/test'
import type { DrawnLine } from '../link-lines'
import { applyMapperAction } from '../mapper-actions'
import type { MapperAction } from '../mapper-actions'
import type { MapperState } from '../mapper-state'
import {
  expectWhileHovered,
  getCenter,
  getEpisodeList,
  getEpisodeRow,
  getFilePort,
  getFileTreeRowByName,
  getLineOnScreen,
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
  SEASON_FOLDERS_PREVIEW,
  TOP_FOLDER,
  createLoadedMapper,
  getNumberedName,
  getNumberedPath,
  getSeasonOneName,
} from '../stories/preview-fixture'
import { LinkLinesLayer } from './LinkLinesLayer'

const FILE_NAME = getNumberedName('08')

/** A line through a layer of 480 by 200 px, from the left to the right. */
const LINE: DrawnLine = {
  path: getNumberedPath('08'),
  code: 'S02E08',
  state: 'downloads',
  from: { x: 40, y: 40 },
  to: { x: 440, y: 160 },
  isCut: false,
  hasEndMarker: true,
  isHighlighted: false,
}

const onAction = fn()

const meta = {
  title: 'Composites/LinkLinesLayer',
  component: LinkLinesLayer,
  args: { lines: [LINE] },
  // The layer covers the box around it. A story with the whole lines view brings its own box.
  decorators: [
    (Story, { parameters }) =>
      parameters.isWholeTree ? (
        Story()
      ) : (
        <div role="group" aria-label="Layer place" style={{ position: 'relative', width: 480, height: 200 }}>
          {Story()}
        </div>
      ),
  ],
  globals: { viewport: { value: 'width1440', isRotated: false } },
  beforeEach: async () => {
    onAction.mockReset()
    // The real pointer rests where the story before left it, and the lines of a row under the pointer stand out.
    await (await getRealUser())?.unhover(document.body)
  },
} satisfies Meta<typeof LinkLinesLayer>

export default meta
type Story = StoryObj<typeof meta>

const SEASON_FOLDERS_MAPPER = createLoadedMapper(SEASON_FOLDERS_PREVIEW)
const SEASON_ONE_FOLDER = `${TOP_FOLDER}/Season 1`

function applyActions(...actions: MapperAction[]): MapperState {
  return actions.reduce(applyMapperAction, SEASON_FOLDERS_MAPPER)
}

/** The lines view of the fixture after the given actions of the owner. */
function createStoryAfter(...actions: MapperAction[]) {
  return createLinesStory(applyActions(...actions), onAction)
}

/** The box that the layer covers in a story without the lines view. */
function getLayerPlace(canvas: StoryCanvas): DOMRect {
  return canvas.getByRole('group', { name: 'Layer place' }).getBoundingClientRect()
}

/** The style of the curve of the one line of a story without the lines view, and the style of its end marker. */
function getLineStyles(canvas: StoryCanvas) {
  const { curve, endMarker } = getLineOnScreen(canvas, FILE_NAME, 'S02E08')
  return { curve: getComputedStyle(curve), endMarker: getComputedStyle(endMarker!) }
}

async function expectAt(place: { x: number; y: number }, expected: { x: number; y: number }) {
  await expect(place.x).toBeCloseTo(expected.x, 0)
  await expect(place.y).toBeCloseTo(expected.y, 0)
}

export const LineWithTheStateDownloads: Story = {
  play: async ({ canvas, globals }) => {
    const { curve, endMarker } = getLineStyles(canvas)
    await expect([curve.strokeDasharray, curve.strokeWidth, curve.fill]).toEqual(['none', '2.5px', 'none'])
    if (globals.theme === 'dark') {
      await expect([curve.stroke, endMarker.fill]).toEqual([DARK_COLORS.accent, DARK_COLORS.accent])
    }
    // The line runs between its two places, and the end marker stands at the episode end.
    const line = getLineOnScreen(canvas, FILE_NAME, 'S02E08')
    const layer = getLayerPlace(canvas)
    await expectAt(line.start, { x: layer.left + 40, y: layer.top + 40 })
    await expectAt(line.end, { x: layer.left + 440, y: layer.top + 160 })
    await expectAt(getCenter(line.endMarker!), line.end)
  },
}

export const LineWithTheStateAlreadyInSonarrIsDashed: Story = {
  args: { lines: [{ ...LINE, state: 'inSonarr' }] },
  play: async ({ canvas }) => {
    const { curve } = getLineStyles(canvas)
    await expect([curve.strokeDasharray, curve.strokeWidth]).toEqual(['4px, 4px', '1.5px'])
  },
}

export const LineWithTheStateLinkedNotSelected: Story = {
  args: { lines: [{ ...LINE, state: 'notSelected' }] },
  play: async ({ canvas, globals }) => {
    const { curve } = getLineStyles(canvas)
    await expect([curve.strokeDasharray, curve.strokeWidth]).toEqual(['none', '1.5px'])
    if (globals.theme === 'dark') await expect(curve.stroke).toBe(DARK_COLORS.borderStrong)
  },
}

export const LineWithTheStateConflict: Story = {
  args: { lines: [{ ...LINE, state: 'conflict' }] },
  play: async ({ canvas, globals }) => {
    const { curve, endMarker } = getLineStyles(canvas)
    await expect([curve.strokeDasharray, curve.strokeWidth]).toEqual(['none', '2.5px'])
    if (globals.theme === 'dark') {
      await expect([curve.stroke, endMarker.stroke]).toEqual([DARK_COLORS.missing, DARK_COLORS.missing])
    }
  },
}

export const LineWithTheStateNotAiredYetIsDashed: Story = {
  args: { lines: [{ ...LINE, state: 'notAired' }] },
  play: async ({ canvas, globals }) => {
    const { curve } = getLineStyles(canvas)
    await expect([curve.strokeDasharray, curve.strokeWidth]).toEqual(['6px, 3px', '2px'])
    if (globals.theme === 'dark') await expect(curve.stroke).toBe(DARK_COLORS.warning)
  },
}

const PREVIEW_LINE = { from: { x: 40, y: 100 }, to: { x: 440, y: 100 }, isRefused: false }

export const PreviewLineDuringADrag: Story = {
  args: { previewLines: [PREVIEW_LINE] },
  play: async ({ canvas, globals }) => {
    const [line] = getPreviewLinesOnScreen(canvas)
    const layer = getLayerPlace(canvas)
    await expect(getPreviewLinesOnScreen(canvas)).toHaveLength(1)
    await expectAt(line!.start, { x: layer.left + 40, y: layer.top + 100 })
    await expectAt(line!.end, { x: layer.left + 440, y: layer.top + 100 })
    // The line is dotted, and the real line of the link stays as it is.
    const style = getComputedStyle(line!.curve)
    await expect([style.strokeDasharray, style.strokeWidth, style.fill]).toEqual(['2px, 5px', '3px', 'none'])
    if (globals.theme === 'dark') await expect(style.stroke).toBe(DARK_COLORS.accent)
    await expect(getComputedStyle(getLineOnScreen(canvas, FILE_NAME, 'S02E08').curve).strokeWidth).toBe('2.5px')
  },
}

export const RedPreviewLineForARefusedTarget: Story = {
  args: { previewLines: [{ ...PREVIEW_LINE, isRefused: true }] },
  play: async ({ canvas, globals }) => {
    const [line] = getPreviewLinesOnScreen(canvas)
    await expect(line!.isRefused).toBe(true)
    if (globals.theme === 'dark') await expect(getComputedStyle(line!.curve).stroke).toBe(DARK_COLORS.missing)
  },
}

export const TheDraggedLineIsHiddenDuringAMove: Story = {
  args: {
    lines: [LINE, { ...LINE, path: getNumberedPath('09'), code: 'S02E09', from: { x: 40, y: 80 } }],
    hiddenLine: { path: getNumberedPath('08'), code: 'S02E08' },
  },
  play: async ({ canvas }) => {
    await expect(queryLinkLineTitles(canvas)).not.toContain(`${FILE_NAME} to S02E08`)
    await expect(queryLinkLineTitles(canvas)).toContain(`${getNumberedName('09')} to S02E09`)
  },
}

export const OneEndIsScrolledOutOfView: Story = {
  ...createStoryAfter(),
  play: async ({ canvas }) => {
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    const fileList = canvas.getByRole('list').getBoundingClientRect()
    const episodeList = getEpisodeList(canvas).getBoundingClientRect()

    // Both ends of this line are in view.
    const lineInView = getLineOnScreen(canvas, getSeasonOneName(1), 'S01E01')
    await expect(getComputedStyle(lineInView.curve).opacity).toBe('1')
    await expectAt(lineInView.start, getCenter(getFilePort(canvas, getSeasonOneName(1))))

    // The file of S01E12 stands below the visible part of the file list. Its line starts at the edge of that
    // column, 4 px above the end of the list, and it has less contrast.
    const lineFromBelow = getLineOnScreen(canvas, getSeasonOneName(12), 'S01E12')
    await expectAt(lineFromBelow.start, { x: fileList.right, y: fileList.bottom - 4 })
    await expect(getComputedStyle(lineFromBelow.curve).opacity).toBe('0.35')
    await expectAt(lineFromBelow.end, getRingCenter(getEpisodeRow(canvas, 'S01E12')))

    // The file 08 and its episode both stand below the visible parts, so both ends lie at the edges.
    const lineBelow = getLineOnScreen(canvas, FILE_NAME, 'S02E08')
    await expectAt(lineBelow.start, { x: fileList.right, y: fileList.bottom - 4 })
    await expectAt(lineBelow.end, { x: episodeList.left, y: episodeList.bottom - 4 })
    await expect(getComputedStyle(lineBelow.curve).opacity).toBe('0.35')
  },
}

export const PointingAtARowMakesItsLinesStandOut: Story = {
  ...createStoryAfter(),
  play: async ({ canvas }) => {
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    const getLook = (episodeNumber: number) => {
      const { group, curve } = getLineOnScreen(canvas, getSeasonOneName(episodeNumber), `S01E0${episodeNumber}`)
      return [getComputedStyle(curve).strokeWidth, getComputedStyle(group).opacity]
    }
    const normalLook = ['1.5px', '1']
    await expect([getLook(3), getLook(5)]).toEqual([normalLook, normalLook])

    // The line of the row under the pointer is thicker, and the other lines fade.
    await expectWhileHovered(getFileTreeRowByName(canvas, getSeasonOneName(3)), async () => {
      await waitFor(() => expect([getLook(3), getLook(5)]).toEqual([['3px', '1'], ['1.5px', '0.16']]))
    })
    await expectWhileHovered(getEpisodeRow(canvas, 'S01E05'), async () => {
      await waitFor(() => expect([getLook(3), getLook(5)]).toEqual([['1.5px', '0.16'], ['3px', '1']]))
    })
    // A row without a line dims no line.
    await expectWhileHovered(getFileTreeRowByName(canvas, 'Fonts'), async () => {
      await waitFor(() => expect([getLook(3), getLook(5)]).toEqual([normalLook, normalLook]))
    })
    await waitFor(() => expect([getLook(3), getLook(5)]).toEqual([normalLook, normalLook]))
  },
}

export const TheEndMarkerExistsOnlyWhenTheEpisodeEndIsVisible: Story = {
  ...createStoryAfter(),
  play: async ({ canvas }) => {
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    const list = getEpisodeList(canvas)
    const hasEndMarker = (fileName: string, code: string) => getLineOnScreen(canvas, fileName, code).endMarker !== null
    // Season 1 is in view, and season 2 stands below the visible part of the list.
    await expect(hasEndMarker(getSeasonOneName(1), 'S01E01')).toBe(true)
    await expect(hasEndMarker(getSeasonOneName(12), 'S01E12')).toBe(true)
    await expect(hasEndMarker(getNumberedName('01'), 'S02E01')).toBe(false)
    await expect(hasEndMarker(FILE_NAME, 'S02E08')).toBe(false)

    list.scrollTop = list.scrollHeight

    await waitFor(() => expect(hasEndMarker(FILE_NAME, 'S02E08')).toBe(true))
    await expect(hasEndMarker(getSeasonOneName(1), 'S01E01')).toBe(false)
    const line = getLineOnScreen(canvas, FILE_NAME, 'S02E08')
    await expectAt(getCenter(line.endMarker!), getRingCenter(getEpisodeRow(canvas, 'S02E08')))
  },
}

export const AFileInACollapsedFolderStartsAtTheFolderRow: Story = {
  ...createLinesStory(
    applyMapperAction(SEASON_FOLDERS_MAPPER, { kind: 'toggleFolder', folderId: SEASON_ONE_FOLDER }),
    onAction,
  ),
  play: async ({ canvas }) => {
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    // The rows of the 12 files are not drawn, and each of their lines starts at the port of the folder.
    await expect(canvas.queryByText(getSeasonOneName(1))).toBeNull()
    const port = canvas.getByRole('button', { name: 'Map the videos in Season 1' })
    for (const episodeNumber of [1, 7, 12]) {
      const code = `S01E${String(episodeNumber).padStart(2, '0')}`
      const line = getLineOnScreen(canvas, getSeasonOneName(episodeNumber), code)
      await expectAt(line.start, getCenter(port))
      await expectAt(line.end, getRingCenter(getEpisodeRow(canvas, code)))
    }
    // A file outside the folder starts at its own port.
    const lineOfFile01 = getLineOnScreen(canvas, getNumberedName('01'), 'S02E01')
    await expectAt(lineOfFile01.start, getCenter(getFilePort(canvas, getNumberedName('01'))))
  },
}

export const AnEpisodeInACollapsedSeasonEndsAtTheSeasonHeader: Story = {
  ...createStoryAfter({ kind: 'toggleSeason', seasonNumber: 1 }),
  play: async ({ canvas }) => {
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    const header = getSeasonHeader(canvas, 'Season 1')
    await expect(header).toHaveAttribute('aria-expanded', 'false')
    for (const episodeNumber of [1, 6]) {
      const code = `S01E0${episodeNumber}`
      const line = getLineOnScreen(canvas, getSeasonOneName(episodeNumber), code)
      await expectAt(line.end, getRingCenter(header))
      await expectAt(getCenter(line.endMarker!), getRingCenter(header))
    }
    // The rows of the other season still have their own ends.
    const lineOfFile01 = getLineOnScreen(canvas, getNumberedName('01'), 'S02E01')
    await expectAt(lineOfFile01.end, getRingCenter(getEpisodeRow(canvas, 'S02E01')))
  },
}

export const TwoFilesOnOneEpisodeWithTheEndMarkerOfTheSelectedLinkOnTop: Story = {
  // Season 1 is collapsed, so that the row of S02E09 is in view. File 09 is ticked, and its second version is not.
  ...createStoryAfter({ kind: 'toggleSeason', seasonNumber: 1 }),
  play: async ({ canvas }) => {
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    const selectedLine = getLineOnScreen(canvas, getNumberedName('09'), 'S02E09')
    const otherLine = getLineOnScreen(canvas, getNumberedName('09v2'), 'S02E09')
    // Both lines end at the same row, and each has its end marker there.
    const ring = getRingCenter(getEpisodeRow(canvas, 'S02E09'))
    await expectAt(getCenter(selectedLine.endMarker!), ring)
    await expectAt(getCenter(otherLine.endMarker!), ring)
    await expect(getComputedStyle(selectedLine.curve).strokeWidth).toBe('2.5px')
    await expect(getComputedStyle(otherLine.curve).strokeWidth).toBe('1.5px')
    // File 09 stands before its second version in the tree. A layer of lines draws a later element on top of
    // an earlier one, so the selected link is the later one of the two.
    const order = otherLine.endMarker!.compareDocumentPosition(selectedLine.endMarker!)
    await expect(order & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await expect(getEpisodeRow(canvas, 'S02E09')).toHaveAccessibleName(
      'S02E09, #21, Missing, 2 linked files, downloads',
    )
  },
}

export const ALineTakesNoClickThatIsMeantForAPortAnEpisodeRowOrASeasonHeader: Story = {
  // Season 1 is collapsed, so the lines of its 12 episodes end at its header.
  ...createStoryAfter({ kind: 'toggleSeason', seasonNumber: 1 }),
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    const row = getEpisodeRow(canvas, 'S02E03')
    const header = getSeasonHeader(canvas, 'Season 1')
    const line = getLineOnScreen(canvas, getNumberedName('03'), 'S02E03')
    // An end marker lies above the ring of the row, and the row is still the topmost thing for the pointer there.
    const marker = getCenter(line.endMarker!)
    await expectAt(marker, getRingCenter(row))
    await expect(row.contains(document.elementFromPoint(marker.x, marker.y))).toBe(true)

    // The click goes to the place of the end marker, and the row under it gets the click.
    await user.click(row, { position: { x: 8, y: 18 } })
    await expect(onAction).toHaveBeenLastCalledWith({ kind: 'highlightEpisode', code: 'S02E03' })
    await expect(row).toHaveAttribute('aria-pressed', 'true')

    // The same holds for the header, where the end markers of 12 lines lie above the ring.
    const headerMarker = getCenter(getLineOnScreen(canvas, getSeasonOneName(3), 'S01E03').endMarker!)
    await expectAt(headerMarker, getRingCenter(header))
    await user.click(header, { position: { x: 8, y: 22 } })
    await expect(onAction).toHaveBeenLastCalledWith({ kind: 'toggleSeason', seasonNumber: 1 })
    await expect(header).toHaveAttribute('aria-expanded', 'true')

    // The pointer also finds no line in the middle column, where no row lies under the lines.
    const middle = { x: (line.start.x + line.end.x) / 2, y: (line.start.y + line.end.y) / 2 }
    await expect(line.group.contains(document.elementFromPoint(middle.x, middle.y))).toBe(false)

    // The press on the row of S02E03 moved the file list to the file of that episode. The line starts at the
    // middle of the port of the file and runs over the right half of the port. The port is still the topmost
    // thing for the pointer there, and it gets the click.
    const port = getFilePort(canvas, getNumberedName('03'))
    const getLineStart = () => getLineOnScreen(canvas, getNumberedName('03'), 'S02E03').start
    await waitFor(() => expectAt(getLineStart(), getCenter(port)))
    await expect(document.elementFromPoint(getLineStart().x + 3, getLineStart().y)).toBe(port)
    await user.click(port, { position: { x: 19, y: 16 } })
    const armedPort = { kind: 'file', id: getNumberedPath('03') }
    await expect(onAction).toHaveBeenLastCalledWith({ kind: 'togglePort', port: armedPort })
    await expect(port).toHaveAttribute('aria-pressed', 'true')

    // A drop at the place of an end marker goes to the row under it. File 05 is linked to S02E03.
    const portOf05 = getFilePort(canvas, getNumberedName('05'))
    portOf05.scrollIntoView({ block: 'nearest' })
    row.scrollIntoView({ block: 'nearest' })
    scriptPointer.press(portOf05)
    scriptPointer.move(getRingCenter(row))
    await canvas.findByText('Link to S02E03')
    scriptPointer.release(getRingCenter(row))
    const episode = { seasonNumber: 2, episodeNumber: 3 }
    await waitFor(() => {
      expect(onAction).toHaveBeenLastCalledWith({ kind: 'linkFile', path: getNumberedPath('05'), episode })
    })
    // The armed file of the press before stays armed, because the dropped file is another file.
    await expect(row).toHaveAccessibleName('Link to S02E03, #15, In Sonarr, 2 linked files')

    // The same holds for the header, where the end markers of 12 lines lie above the ring. File 06 is mapped by its
    // number to Season 1.
    const portOf06 = getFilePort(canvas, getNumberedName('06'))
    portOf06.scrollIntoView({ block: 'nearest' })
    header.scrollIntoView({ block: 'nearest' })
    scriptPointer.press(portOf06)
    scriptPointer.move(getRingCenter(header))
    await canvas.findByText('Link to S01E06')
    await expect(canvas.queryByText(/^Drop on/)).toBeNull()
    scriptPointer.release(getRingCenter(header))
    const target = { kind: 'season', seasonNumber: 1 }
    await waitFor(() => {
      expect(onAction).toHaveBeenLastCalledWith({
        kind: 'mapFromPort',
        port: { kind: 'file', id: getNumberedPath('06') },
        target,
      })
    })
  },
}

export const TheEpisodeEndOfALineDroppedOnAnotherEpisodeMovesTheLinkThere: Story = {
  // Season 1 is collapsed, so that the rows of season 2 are in view.
  ...createStoryAfter({ kind: 'toggleSeason', seasonNumber: 1 }),
  play: async ({ canvas }) => {
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    const fileName = getNumberedName('03')
    const [rowOfS02E03, rowOfS02E09] = [getEpisodeRow(canvas, 'S02E03'), getEpisodeRow(canvas, 'S02E09')]
    const { codeField } = getRowControls(canvas, fileName)
    // The episode S02E09 has two links, so two end markers lie above its ring. The drop goes to the row.
    const ringOfS02E09 = getRingCenter(rowOfS02E09)
    await expectAt(getCenter(getLineOnScreen(canvas, getNumberedName('09'), 'S02E09').endMarker!), ringOfS02E09)

    scriptPointer.press(rowOfS02E03, getRingCenter(rowOfS02E03))
    scriptPointer.move(ringOfS02E09)
    await canvas.findByText('Move the link to S02E09')
    await expect(queryLinkLineTitles(canvas)).not.toContain(`${fileName} to S02E03`)
    scriptPointer.release(ringOfS02E09)

    // The end is not removed. The file has the link to the episode, and the episode is missing, so it is ticked.
    await waitFor(() => expect(codeField).toHaveValue('S02E09'))
    await expect(onAction).toHaveBeenLastCalledWith({
      kind: 'moveEnd',
      path: getNumberedPath('03'),
      from: { seasonNumber: 2, episodeNumber: 3 },
      to: { seasonNumber: 2, episodeNumber: 9 },
    })
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toContain(`${fileName} to S02E09`))
    await expect(queryLinkLineTitles(canvas)).not.toContain(`${fileName} to S02E03`)
    await expect(getRowControls(canvas, fileName).checkbox).toBeChecked()
  },
}

export const TheEpisodeEndOfALineDroppedOnEmptySpaceRemovesThatEpisodeFromTheLink: Story = {
  ...createLinesStory(createLoadedMapper(SEASON_FOLDERS_PREVIEW), onAction, true),
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    const fileName = getSeasonOneName(2)
    const { codeField } = getRowControls(canvas, fileName)
    const rowOfS01E02 = getEpisodeRow(canvas, 'S01E02')
    const { right } = canvas.getByRole('region', { name: 'Torrent' }).getBoundingClientRect()
    const emptySpace = { x: right + 40, y: getCenter(rowOfS01E02).y }

    scriptPointer.press(rowOfS01E02, getRingCenter(rowOfS01E02))
    scriptPointer.move(emptySpace)
    await canvas.findByText('Drop on empty space to remove the link to S01E02')
    scriptPointer.release(emptySpace)

    const path = `${TOP_FOLDER}/Season 1/${fileName}`
    await waitFor(() => expect(codeField).toHaveValue(''))
    await expect(onAction).toHaveBeenLastCalledWith({
      kind: 'removeEnd',
      path,
      episode: { seasonNumber: 1, episodeNumber: 2 },
    })
    await expect(queryLinkLineTitles(canvas)).not.toContain(`${fileName} to S01E02`)
    // A toast says what went and offers Undo, which brings the link back. The stack stands in the page.
    const stack = await within(document.body).findByRole('status', { name: 'Messages' })
    await within(stack).findByText(`Removed the link of ${fileName} to S01E02.`)
    await user.click(within(stack).getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(codeField).toHaveValue('S01E02'))
  },
}

export const OneFileWithLinksToTwoEpisodesAlsoAcrossASeasonEnd: Story = {
  // The code of file 07 names the last episode of season 1 and the first episode of season 2.
  ...createStoryAfter(
    { kind: 'setCode', path: getNumberedPath('07'), text: 'S01E12-S02E01' },
    { kind: 'toggleSeason', seasonNumber: 1 },
  ),
  play: async ({ canvas }) => {
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(23))
    const fileName = getNumberedName('07')
    const [first, second] = [getLineOnScreen(canvas, fileName, 'S01E12'), getLineOnScreen(canvas, fileName, 'S02E01')]
    // Both lines start at the one row of the file, which stands below the visible part of the file list.
    await expectAt(first.start, second.start)
    // Season 1 is collapsed, so the first line ends at its header, and the second line ends at its episode row.
    await expectAt(first.end, getRingCenter(getSeasonHeader(canvas, 'Season 1')))
    await expectAt(second.end, getRingCenter(getEpisodeRow(canvas, 'S02E01')))
    // Sonarr has both episodes, so both lines are dashed.
    for (const line of [first, second]) await expect(getComputedStyle(line.curve).strokeDasharray).toBe('4px, 4px')
  },
}
