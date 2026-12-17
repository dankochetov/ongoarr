import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import type { ComponentProps } from 'react'
import { expect, fn, waitFor, within } from 'storybook/test'
import { getSeasons } from '../episode-grid'
import { createMappingWork } from '../mapper-files'
import {
  expectClosedWithFocusOn,
  findOpenDialog,
  getFooterFactTexts,
  getRealUser,
  getRowControls,
  getUser,
  getViewSwitch,
} from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import { MapperRowsWithState } from '../stories/MapperRowsWithState'
import { DARK_COLORS } from '../stories/dark-colors'
import { createMapperAfter, findMapperWithRows, renderMapperScreen } from '../stories/mapper-screen'
import { SEASON_FOLDERS_PREVIEW, createLoadedMapper, getNumberedName } from '../stories/preview-fixture'
import { Button } from './Button'
import { MapperToolsBar } from './MapperToolsBar'
import { NumberingControl } from './NumberingControl'
import { NumberingLine } from './NumberingLine'
import { RangeControl } from './RangeControl'

const NUMBERING_TEXT = 'Bare numbers are episodes of season 2. The season comes from the release name.'

const onAction = fn()

const meta = {
  title: 'Composites/MapperToolsBar',
  component: MapperToolsBar,
  args: {
    filter: 'all',
    counts: { all: 24, missing: 2, notMapped: 1, conflicts: 0 },
    canUndo: true,
    canRedo: true,
    isNarrow: false,
    numberingControl: (
      <NumberingControl
        seasons={getSeasons(SEASON_FOLDERS_PREVIEW.episodes)}
        value={{ kind: 'automatic' }}
        isLoading={false}
        onChange={() => {}}
        onStartEpisodeChange={() => {}}
      />
    ),
    numberingLine: <NumberingLine numbering="automatic" origin="releaseName" season={2} />,
    isLoadingAgain: false,
    rangeControl: null,
    onAction: fn(),
    onAskSonarrAgain: fn(),
  },
  globals: { viewport: { value: 'width1440', isRotated: false } },
  beforeEach: async () => {
    onAction.mockReset()
    // The real pointer rests where the story before left it, and a button under the pointer has another background.
    await (await getRealUser())?.unhover(document.body)
  },
} satisfies Meta<typeof MapperToolsBar>

export default meta
type Story = StoryObj<typeof meta>

/** The tools bar above the file tree of the fixture, with the mapper state behind both. */
const ROWS_STORY = {
  render: () => (
    <MapperRowsWithState state={createLoadedMapper(SEASON_FOLDERS_PREVIEW)} onAction={onAction} onOpenPicker={fn()} />
  ),
}

function getFilters(canvas: StoryCanvas) {
  return within(canvas.getByRole('group', { name: 'Show files' }))
}

function getQuickButtons(canvas: StoryCanvas) {
  return within(canvas.getByRole('group', { name: 'Select files to download' }))
}

/** The names of the ticked video rows, from top to bottom. */
function getTickedNames(canvas: StoryCanvas): string[] {
  const ticked = canvas.getAllByRole<HTMLInputElement>('checkbox').filter((checkbox) => checkbox.checked)
  return ticked.map((checkbox) => checkbox.getAttribute('aria-label')!).filter((name) => name.endsWith('.mkv'))
}

/** The parts of the bar in the order of the wide bar. */
function getPartBoxes(canvas: StoryCanvas): DOMRect[] {
  const parts = [
    canvas.getByRole('group', { name: 'Show files' }),
    canvas.getByRole('group', { name: 'Select files to download' }),
    canvas.getByRole('group', { name: 'Numbering of the bare numbers' }),
    canvas.getByText(NUMBERING_TEXT),
    canvas.getByRole('button', { name: 'Undo' }),
    canvas.getByRole('button', { name: 'Redo' }),
    canvas.getByRole('button', { name: 'Ask Sonarr again' }),
  ]
  return parts.map((part) => part.getBoundingClientRect())
}

export const WideWithTheNumberingControlTheNumberingLineAndAskSonarrAgain: Story = {
  play: async ({ canvas, userEvent, args }) => {
    // Each part stands to the right of the part before it, or on a later row.
    const boxes = getPartBoxes(canvas)
    for (const [index, box] of boxes.entries()) {
      const previous = boxes[index - 1]
      if (previous === undefined) continue
      await expect(box.left >= previous.right || box.top >= previous.bottom).toBe(true)
    }
    await expect(canvas.getByRole('combobox', { name: 'Numbering' })).toHaveDisplayValue('Automatic')
    await expect(canvas.queryByRole('button', { name: /^(Lines|List)$/ })).toBeNull()

    // The parts of one row share their middle line, also the select with its label beside it.
    const getMiddle = (box: DOMRect) => (box.top + box.bottom) / 2
    const selectBox = canvas.getByRole('combobox', { name: 'Numbering' }).getBoundingClientRect()
    const rowParts = boxes.filter((box) => box.top < selectBox.bottom && box.bottom > selectBox.top)
    await expect(rowParts.length).toBeGreaterThan(1)
    for (const box of rowParts) await expect(Math.abs(getMiddle(box) - getMiddle(selectBox))).toBeLessThanOrEqual(1)

    const askSonarrAgain = canvas.getByRole('button', { name: 'Ask Sonarr again' })
    await (await getUser(userEvent)).click(askSonarrAgain)

    await expect(args.onAskSonarrAgain).toHaveBeenCalledTimes(1)
    await expect(args.onAction).not.toHaveBeenCalled()
    await expect(askSonarrAgain).toHaveFocus()
  },
}

export const AskSonarrAgainIsBusyWhileThePreviewLoadsAgain: Story = {
  args: { isLoadingAgain: true },
  play: async ({ canvas, userEvent, args }) => {
    const askSonarrAgain = canvas.getByRole('button', { name: 'Ask Sonarr again' })
    await expect(askSonarrAgain).toHaveAttribute('aria-busy', 'true')

    await (await getUser(userEvent)).click(askSonarrAgain, { force: true })

    await expect(args.onAskSonarrAgain).not.toHaveBeenCalled()
    // The other controls stay in use during the load.
    await expect(canvas.getByRole('button', { name: 'Undo' })).toBeEnabled()
    await expect(canvas.getByRole('button', { name: 'Missing 2' })).toBeEnabled()
  },
}

export const Below768PxTheNumberingControlIsTheFirstRowAtTheFullWidth: Story = {
  args: { isNarrow: true },
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'width767', isRotated: false } },
  play: async ({ canvas, userEvent }) => {
    const [filters, , control, numberingLine] = getPartBoxes(canvas)
    await expect([control!.left, control!.width]).toEqual([0, 767])
    // The numbering line wraps under the control, and the filters follow under the line.
    await expect(numberingLine!.top).toBeGreaterThanOrEqual(control!.bottom)
    await expect(filters!.top).toBeGreaterThanOrEqual(numberingLine!.bottom)
    await expect(canvas.queryByRole('button', { name: /^(Lines|List)$/ })).toBeNull()
    await expect(document.documentElement.scrollWidth).toBe(767)

    // The Tab key reaches the controls in the order of the rows.
    const user = await getUser(userEvent)
    await user.tab()
    await expect(canvas.getByRole('combobox', { name: 'Numbering' })).toHaveFocus()
    await user.tab()
    await expect(canvas.getByRole('button', { name: 'All 24' })).toHaveFocus()
  },
}

/**
 * The tools bar with a button that stands in for a window whose width crosses 768 px. Like the mapper, it builds
 * the numbering control again on each render.
 */
function BarWithAWidthChange(props: ComponentProps<typeof MapperToolsBar>) {
  const [isNarrow, setIsNarrow] = useState(props.isNarrow)
  const numberingControl = (
    <NumberingControl
      seasons={getSeasons(SEASON_FOLDERS_PREVIEW.episodes)}
      value={{ kind: 'absolute', startEpisode: { seasonNumber: 2, episodeNumber: 8 } }}
      isLoading={false}
      onChange={() => {}}
      onStartEpisodeChange={() => {}}
    />
  )
  return (
    <>
      <MapperToolsBar {...props} isNarrow={isNarrow} numberingControl={numberingControl} />
      <Button label="Cross 768 px" onClick={() => setIsNarrow((current) => !current)} />
    </>
  )
}

/** Whether the numbering select stands before the filters in the document, which is the Tab order. */
function isNumberingFirst(canvas: StoryCanvas): boolean {
  const select = canvas.getByRole('combobox', { name: 'Numbering' })
  const firstFilter = canvas.getByRole('button', { name: 'All 24' })
  return (select.compareDocumentPosition(firstFilter) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
}

/**
 * A press that does not move the focus, like a turn of the device does not move it. An open picker hides the
 * button from assistive technology, and the script press still reaches it.
 */
function crossTheWidth(canvas: StoryCanvas) {
  canvas.getByRole<HTMLButtonElement>('button', { name: 'Cross 768 px', hidden: true }).click()
}

export const TheNumberingSelectKeepsTheFocusWhenTheWidthCrosses768Px: Story = {
  render: (args) => <BarWithAWidthChange {...args} />,
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const select = canvas.getByRole('combobox', { name: 'Numbering' })
    select.focus()
    await expect(isNumberingFirst(canvas)).toBe(false)

    crossTheWidth(canvas)

    // Below 768 px the numbering comes first. The bar keeps the select, and the select keeps the focus.
    await waitFor(() => expect(isNumberingFirst(canvas)).toBe(true))
    await expect(canvas.getByRole('combobox', { name: 'Numbering' })).toBe(select)
    await expect(select).toHaveFocus()
    await user.tab()
    await expect(canvas.getByRole('button', { name: 'Number 1 is episode: S02E08' })).toHaveFocus()
    await user.tab()
    await expect(canvas.getByRole('button', { name: 'All 24' })).toHaveFocus()

    select.focus()
    crossTheWidth(canvas)

    await waitFor(() => expect(isNumberingFirst(canvas)).toBe(false))
    await expect(canvas.getByRole('combobox', { name: 'Numbering' })).toBe(select)
    await expect(select).toHaveFocus()
    await user.tab()
    await user.tab()
    await expect(canvas.getByRole('button', { name: 'Undo' })).toHaveFocus()
  },
}

export const TheStartEpisodePickerIsModalOrClosedAfterTheWidthCrosses768Px: Story = {
  render: (args) => <BarWithAWidthChange {...args} />,
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const startButton = canvas.getByRole('button', { name: 'Number 1 is episode: S02E08' })
    await user.click(startButton)
    const picker = await findOpenDialog(canvas, 'Number 1 is episode')

    crossTheWidth(canvas)

    // The numbering control stays in its place in the document, and its picker stays open over the page.
    await waitFor(() => expect(isNumberingFirst(canvas)).toBe(true))
    await expect(picker.matches(':modal')).toBe(true)

    crossTheWidth(canvas)

    // This time the numbering control moves behind the filters. A dialog that moves in the document loses its
    // place over the page, so the picker closes, and its button opens it again.
    await waitFor(() => expect(isNumberingFirst(canvas)).toBe(false))
    await waitFor(() => expect(picker.open).toBe(false))
    await expect(startButton).toHaveFocus()
    await user.click(startButton)
    await expect((await findOpenDialog(canvas, 'Number 1 is episode')).matches(':modal')).toBe(true)
  },
}

export const FilesFilterWithCounts: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const filters = getFilters(canvas)
    await expect(filters.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'All24',
      'Missing2',
      'Not mapped1',
      'Conflicts0',
    ])
    await expect(filters.getByRole('button', { name: 'All 24', pressed: true })).toBeVisible()
    await expect(filters.getAllByRole('button', { pressed: false })).toHaveLength(3)
    await expect(canvas.getByText(NUMBERING_TEXT)).toBeVisible()

    await (await getUser(userEvent)).click(filters.getByRole('button', { name: 'Missing 2' }))

    await expect(args.onAction).toHaveBeenCalledWith({ kind: 'setFilter', filter: 'missing' })
  },
}

export const TheCountOfConflictsCountsEpisodesAndHasTheWarningColor: Story = {
  ...ROWS_STORY,
  play: async ({ canvas, userEvent, globals }) => {
    const filters = getFilters(canvas)
    const getCountStyle = (name: string, count: string) =>
      getComputedStyle(within(filters.getByRole('button', { name })).getByText(count))
    // A count of 0 has the color of every other count.
    await expect(getCountStyle('Conflicts 0', '0').fontWeight).toBe('500')
    if (globals.theme === 'dark') await expect(getCountStyle('Conflicts 0', '0').color).toBe(DARK_COLORS.textMuted)

    // The second version shares the episode S02E09 with its ticked first version.
    await (await getUser(userEvent)).click(getRowControls(canvas, getNumberedName('09v2')).checkbox)

    // Two files are in the conflict, and it counts as the one episode.
    await expect(getCountStyle('Conflicts 1', '1').fontWeight).toBe('600')
    if (globals.theme === 'dark') {
      await expect(getCountStyle('Conflicts 1', '1').color).toBe(DARK_COLORS.warning)
      await expect(getCountStyle('Missing 2', '2').color).toBe(DARK_COLORS.textMuted)
    }
  },
}

export const TheCountsCountVideoRowsOnly: Story = {
  ...ROWS_STORY,
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const filters = getFilters(canvas)
    // The torrent has 28 files, and 24 of them are videos. No file of the fixture is unmapped.
    await expect(filters.getByRole('button', { name: 'All 24' })).toBeVisible()
    await expect(filters.getByRole('button', { name: 'Not mapped 0' })).toBeVisible()

    await user.click(filters.getByRole('button', { name: 'Missing 2' }))

    // The filter shows as many video rows as its count says.
    await expect(canvas.getAllByRole('combobox')).toHaveLength(2)
    await expect(getTickedNames(canvas)).toEqual([`Select ${getNumberedName('08')}`, `Select ${getNumberedName('09')}`])
  },
}

export const QuickButtons: Story = {
  ...ROWS_STORY,
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const quick = getQuickButtons(canvas)
    const buttons = quick.getAllByRole('button')
    await expect(buttons.map((button) => button.textContent)).toEqual([
      'Select missing',
      'Select all linked',
      'Select none',
    ])

    await user.click(quick.getByRole('button', { name: 'Select none' }))
    await expect(onAction).toHaveBeenLastCalledWith({ kind: 'selectNone' })
    await expect(getTickedNames(canvas)).toEqual([])

    await user.click(quick.getByRole('button', { name: 'Select all linked' }))
    await expect(onAction).toHaveBeenLastCalledWith({ kind: 'selectAllLinked' })
    // One file for each episode: 12 of season 1 and 9 of season 2, without the second version and the extras.
    await expect(getTickedNames(canvas)).toHaveLength(21)
    await expect(getRowControls(canvas, getNumberedName('09v2')).checkbox).not.toBeChecked()
    await expect(getFilters(canvas).getByRole('button', { name: 'Conflicts 0' })).toBeVisible()

    await user.click(quick.getByRole('button', { name: 'Select missing' }))
    await expect(onAction).toHaveBeenLastCalledWith({ kind: 'selectMissing' })
    // The number of ticked files equals the count on 'Missing'.
    await expect(getTickedNames(canvas)).toEqual([`Select ${getNumberedName('08')}`, `Select ${getNumberedName('09')}`])
    await expect(getFilters(canvas).getByRole('button', { name: 'Missing 2' })).toBeVisible()

    // The buttons are action buttons, and none stays pressed.
    for (const button of buttons) await expect(button).not.toHaveAttribute('aria-pressed')
  },
}

const RANGE_CONTROL_NAME = 'Map the selected files'

export const AVideoIsTickedTheRangeControlIsInTheBar: Story = {
  ...ROWS_STORY,
  play: async ({ canvas }) => {
    // The files 08 and 09 of the fixture are ticked, and S02E08 is its first missing episode.
    const control = canvas.getByRole('group', { name: RANGE_CONTROL_NAME })
    await expect(within(control).getByRole('button', { name: 'Map 2 files' })).toBeVisible()
    const pickerButton = within(control).getByRole('button', { name: 'Choose the episode to map from, now S02E08' })
    await expect(pickerButton).toHaveTextContent(/^S02E08#20$/)

    // The control stands in the row of the quick buttons, at their right, and above the rows.
    const controlBox = control.getBoundingClientRect()
    const quickButtonsBox = canvas.getByRole('group', { name: 'Select files to download' }).getBoundingClientRect()
    await expect(controlBox.left).toBeGreaterThanOrEqual(quickButtonsBox.right)
    await expect(controlBox.top).toBeLessThan(quickButtonsBox.bottom)
    const treeTop = canvas.getByRole('region', { name: 'Torrent' }).getBoundingClientRect().top
    await expect(controlBox.bottom).toBeLessThanOrEqual(treeTop)
  },
}

export const NoVideoIsTickedNoRangeControl: Story = {
  ...ROWS_STORY,
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)

    await user.click(getQuickButtons(canvas).getByRole('button', { name: 'Select none' }))

    await expect(canvas.queryByRole('group', { name: RANGE_CONTROL_NAME })).toBeNull()
    await expect(canvas.queryByRole('button', { name: /^Map / })).toBeNull()

    // One tick brings the control back.
    await user.click(getRowControls(canvas, getNumberedName('05')).checkbox)
    const control = canvas.getByRole('group', { name: RANGE_CONTROL_NAME })
    await expect(within(control).getByRole('button', { name: 'Map 1 file' })).toBeVisible()
  },
}

export const Below768PxWithATickedVideoTheRangeControlIsInTheBar: Story = {
  ...ROWS_STORY,
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas }) => {
    const control = canvas.getByRole('group', { name: RANGE_CONTROL_NAME })
    const buttons = within(control).getAllByRole('button')
    await expect(buttons.map((button) => button.textContent)).toEqual(['S02E08#20', 'Map 2 files'])
    // The picker button and the button stand on one row, inside the window and above the rows.
    const boxes = buttons.map((button) => button.getBoundingClientRect())
    await expect(boxes[0]!.top).toBe(boxes[1]!.top)
    for (const box of boxes) {
      await expect(box.left).toBeGreaterThanOrEqual(0)
      await expect(box.right).toBeLessThanOrEqual(375)
    }
    const treeTop = canvas.getByRole('region', { name: 'Torrent' }).getBoundingClientRect().top
    await expect(control.getBoundingClientRect().bottom).toBeLessThanOrEqual(treeTop)
    await expect(document.documentElement.scrollWidth).toBe(375)
  },
}

export const TheRangeControlKeepsItsEpisodeAndTheFocusWhenTheWidthCrosses768Px: Story = {
  args: {
    // The files 08 and 09 of the fixture are ticked.
    rangeControl: (
      <RangeControl
        mapped={{ preview: SEASON_FOLDERS_PREVIEW, mapping: createMappingWork(SEASON_FOLDERS_PREVIEW, 1) }}
        onAction={fn()}
      />
    ),
  },
  render: (args) => <BarWithAWidthChange {...args} />,
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const control = within(canvas.getByRole('group', { name: RANGE_CONTROL_NAME }))
    const pickerButton = control.getByRole('button', { name: /^Choose the episode to map from/ })
    await user.click(pickerButton)
    const picker = await findOpenDialog(canvas, 'Map from episode')
    await user.click(within(picker).getByRole('button', { name: 'S02E09, #21, Missing' }))
    await expectClosedWithFocusOn(canvas, pickerButton)

    crossTheWidth(canvas)

    // Below 768 px the numbering comes first, so the part of the bar with the range control moves in the document.
    await waitFor(() => expect(isNumberingFirst(canvas)).toBe(true))
    await expect(control.getByRole('button', { name: /^Choose the episode to map from/ })).toBe(pickerButton)
    await expect(pickerButton).toHaveTextContent(/^S02E09#21$/)
    await expect(pickerButton).toHaveFocus()
    await user.tab()
    await expect(control.getByRole('button', { name: 'Map 2 files' })).toHaveFocus()

    pickerButton.focus()
    crossTheWidth(canvas)

    await waitFor(() => expect(isNumberingFirst(canvas)).toBe(false))
    await expect(pickerButton).toHaveTextContent(/^S02E09#21$/)
    await expect(pickerButton).toHaveFocus()
  },
}

export const UndoDisabledWithAnEmptyHistory: Story = {
  args: { canUndo: false },
  play: async ({ canvas, userEvent, args }) => {
    const undo = canvas.getByRole('button', { name: 'Undo' })
    await expect(undo).toBeDisabled()
    await expect(getComputedStyle(undo).opacity).toBe('0.5')
    await expect(canvas.getByRole('button', { name: 'Redo' })).toBeEnabled()

    await userEvent.click(undo)
    await expect(args.onAction).not.toHaveBeenCalled()
    await (await getUser(userEvent)).click(canvas.getByRole('button', { name: 'Redo' }))
    await expect(args.onAction).toHaveBeenCalledWith({ kind: 'redo' })
  },
}

export const RedoDisabledWithNothingToRedo: Story = {
  args: { canRedo: false },
  play: async ({ canvas, userEvent, args }) => {
    const redo = canvas.getByRole('button', { name: 'Redo' })
    await expect(redo).toBeDisabled()
    await expect(getComputedStyle(redo).opacity).toBe('0.5')
    await expect(canvas.getByRole('button', { name: 'Undo' })).toBeEnabled()

    await userEvent.click(redo)
    await expect(args.onAction).not.toHaveBeenCalled()
    await (await getUser(userEvent)).click(canvas.getByRole('button', { name: 'Undo' }))
    await expect(args.onAction).toHaveBeenCalledWith({ kind: 'undo' })
  },
}

export const SmallWidthTheBarWraps: Story = {
  args: { isNarrow: true },
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas }) => {
    const [filters, quickButtons, control, numberingLine, undo, , askSonarrAgain] = getPartBoxes(canvas)
    // The numbering comes first. Each group stands on a row of its own, and no part leaves the window.
    await expect(numberingLine!.top).toBeGreaterThanOrEqual(control!.bottom)
    await expect(filters!.top).toBeGreaterThanOrEqual(numberingLine!.bottom)
    await expect(quickButtons!.top).toBeGreaterThanOrEqual(filters!.bottom)
    await expect(undo!.top).toBeGreaterThanOrEqual(quickButtons!.bottom)
    for (const box of [filters!, quickButtons!, control!, undo!, askSonarrAgain!]) {
      await expect(box.left).toBeGreaterThanOrEqual(0)
      await expect(box.right).toBeLessThanOrEqual(375)
    }
    await expect(document.documentElement.scrollWidth).toBe(375)
  },
}

export const TheFocusStaysOnTheClickedButton: Story = {
  ...ROWS_STORY,
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const missing = getFilters(canvas).getByRole('button', { name: 'Missing 2' })
    await user.click(missing)
    await expect(missing).toHaveFocus()
    await expect(missing).toHaveAttribute('aria-pressed', 'true')

    const selectNone = getQuickButtons(canvas).getByRole('button', { name: 'Select none' })
    await user.click(selectNone)
    await expect(selectNone).toHaveFocus()
    // The filter 'Missing' still shows the two files, because their episodes are still missing.
    await expect(canvas.getAllByRole('combobox')).toHaveLength(2)

    await user.click(getQuickButtons(canvas).getByRole('button', { name: 'Select all linked' }))
    await user.click(getQuickButtons(canvas).getByRole('button', { name: 'Select missing' }))
    const undo = canvas.getByRole('button', { name: 'Undo' })
    await user.click(undo)
    await user.click(undo)
    // One of the three steps is left, so the button stays enabled and keeps the focus.
    await expect(undo).toHaveFocus()
    await expect(undo).toBeEnabled()
    const redo = canvas.getByRole('button', { name: 'Redo' })
    await user.click(redo)
    // One of the two undone steps is left to redo.
    await expect(redo).toHaveFocus()
    await expect(redo).toBeEnabled()
  },
}

export const AnActionThatChangesNothingAddsNoUndoStep: Story = {
  ...ROWS_STORY,
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const undo = canvas.getByRole('button', { name: 'Undo' })
    await expect(undo).toBeDisabled()

    // The preview opens with the missing set ticked, so the button changes no tick.
    await user.click(getQuickButtons(canvas).getByRole('button', { name: 'Select missing' }))
    await expect(onAction).toHaveBeenCalledWith({ kind: 'selectMissing' })
    await expect(undo).toBeDisabled()

    // A filter is no change of links or ticks.
    await user.click(getFilters(canvas).getByRole('button', { name: 'Missing 2' }))
    await expect(undo).toBeDisabled()

    await user.click(getQuickButtons(canvas).getByRole('button', { name: 'Select none' }))
    await expect(undo).toBeEnabled()
    await user.click(getQuickButtons(canvas).getByRole('button', { name: 'Select none' }))
    await user.click(undo)
    // The second press on 'Select none' added no step, so one Undo empties the history.
    await expect(getTickedNames(canvas)).toEqual([`Select ${getNumberedName('08')}`, `Select ${getNumberedName('09')}`])
    await expect(undo).toBeDisabled()
  },
}

export const ViewSwitchWithLinesPressed: Story = {
  args: { view: 'lines' },
  play: async ({ canvas, userEvent, args }) => {
    const viewSwitch = getViewSwitch(canvas)
    await expect(viewSwitch.getAllByRole('button').map((button) => button.textContent)).toEqual(['Lines', 'List'])
    await expect(viewSwitch.getByRole('button', { name: 'Lines', pressed: true })).toBeVisible()
    const list = viewSwitch.getByRole('button', { name: 'List', pressed: false })
    // The switch is the last control of the bar.
    await expect(list.getBoundingClientRect().left).toBeGreaterThan(
      canvas.getByRole('button', { name: 'Redo' }).getBoundingClientRect().right,
    )

    await (await getUser(userEvent)).click(list)

    await expect(args.onAction).toHaveBeenCalledWith({ kind: 'setView', view: 'list' })
    await expect(list).toHaveFocus()
  },
}

export const ViewSwitchWithListPressed: Story = {
  args: { view: 'list' },
  play: async ({ canvas, userEvent, args }) => {
    const viewSwitch = getViewSwitch(canvas)
    await expect(viewSwitch.getByRole('button', { name: 'List', pressed: true })).toBeVisible()
    const lines = viewSwitch.getByRole('button', { name: 'Lines', pressed: false })

    await (await getUser(userEvent)).click(lines)

    await expect(args.onAction).toHaveBeenCalledWith({ kind: 'setView', view: 'lines' })
    await expect(lines).toHaveFocus()
  },
}

export const WithoutAViewTheBarHasNoViewSwitch: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole('group', { name: 'View' })).toBeNull()
    await expect(canvas.queryByRole('button', { name: /^(Lines|List)$/ })).toBeNull()
  },
}

export const AfterSelectMissingTheFooterCountsTheFilesOfTheFilterMissing: Story = {
  // 'Select all linked' has ticked one file for each of the 21 linked episodes.
  render: renderMapperScreen(createMapperAfter(SEASON_FOLDERS_PREVIEW, { kind: 'selectAllLinked' })),
  parameters: { layout: 'fullscreen' },
  play: async ({ canvas, userEvent }) => {
    await findMapperWithRows(canvas)
    await expect(getFooterFactTexts(canvas)[0]).toBe('21 files')

    await (await getUser(userEvent)).click(getQuickButtons(canvas).getByRole('button', { name: 'Select missing' }))

    // The second version of the file 09 is in neither number.
    await expect(getFilters(canvas).getByRole('button', { name: 'Missing 2' })).toBeVisible()
    await expect(getFooterFactTexts(canvas)[0]).toBe('2 files')
    await expect(getTickedNames(canvas)).toEqual([`Select ${getNumberedName('08')}`, `Select ${getNumberedName('09')}`])
  },
}

export const BusyMapperEveryControlIsDisabled: Story = {
  // The mapper disables the controls that it hands to the bar, so the story hands over disabled ones too.
  args: {
    isDisabled: true,
    view: 'lines',
    numberingControl: (
      <NumberingControl
        seasons={getSeasons(SEASON_FOLDERS_PREVIEW.episodes)}
        value={{ kind: 'absolute', startEpisode: { seasonNumber: 2, episodeNumber: 8 } }}
        isLoading={false}
        isDisabled
        onChange={() => {}}
        onStartEpisodeChange={() => {}}
      />
    ),
    // The files 08 and 09 of the fixture are ticked.
    rangeControl: (
      <RangeControl
        mapped={{ preview: SEASON_FOLDERS_PREVIEW, mapping: createMappingWork(SEASON_FOLDERS_PREVIEW, 1) }}
        isDisabled
        onAction={fn()}
      />
    ),
  },
  play: async ({ canvas, userEvent, args }) => {
    // The four filters, the three quick buttons, the two buttons of the range control, the start episode, Undo,
    // Redo, 'Ask Sonarr again' and the two buttons of the view switch. The history has steps for Undo and Redo.
    const buttons = canvas.getAllByRole('button')
    await expect(buttons).toHaveLength(15)
    for (const button of buttons) await expect(button).toBeDisabled()
    await expect(canvas.getByRole('combobox', { name: 'Numbering' })).toBeDisabled()

    for (const button of buttons) await userEvent.click(button)

    await expect(args.onAction).not.toHaveBeenCalled()
    await expect(args.onAskSonarrAgain).not.toHaveBeenCalled()
    await expect(getFilters(canvas).getByRole('button', { name: 'All 24', pressed: true })).toBeVisible()
  },
}
