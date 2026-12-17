import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import type { ComponentProps } from 'react'
import { expect, waitFor, within } from 'storybook/test'
import {
  findOpenDialog,
  getFileTreeRowByName,
  getFileTreeRows,
  getRealUser,
  getRowControls,
  getUser,
  isStoryTest,
  pressBehindTheMapper,
} from '../stories/assertions'
import {
  LONG_ERROR_TEXT,
  MAPPER_SCREEN_META,
  MAPPING_TITLE,
  MapperScreenStory,
  QUESTION,
  expectPickerClosed,
  findMapper,
  getConfirmButton,
  getPickerName,
  typeCode,
} from '../stories/mapper-screen'
import {
  MAPPER_LOADING,
  MAPPER_WITH_SERIES_PICKER,
  createFailedMapper,
  createLoadedMapper,
} from '../stories/preview-fixture'
import {
  LONG_SERIES_TITLE,
  LONG_TITLE_SERIES_LIST,
  changeWindow,
  createManyFilesMapper,
  createManyFilesPreview,
  createMapperWithProblems,
  expectNoProblems,
  expectTheFocusInSight,
  expectTheTopRowStays,
  findHiddenPart,
  findHiddenScrolled,
  findOverlaps,
  findSidewaysProblems,
  getFooterOf,
  getRowsSight,
  getScrollerOf,
  getSightOf,
  readTopRowIndex,
  scrollToTop,
  showTheReleaseNameInFull,
  turnTheWheelOverTheRows,
} from '../stories/small-window'

const meta = {
  ...MAPPER_SCREEN_META,
  title: 'Screens/MapperScreen/SmallWindowSteps',
} satisfies Meta<typeof MapperScreenStory>

export default meta
type Story = StoryObj<typeof meta>
type PlayContext = Parameters<NonNullable<Story['play']>>[0]

const SMALL_FOLDERS = { seasonCount: 2, unmappedCount: 3 }
const PREVIEW_OF_25_FILES = createManyFilesPreview(25, SMALL_FOLDERS)
const MAPPER_WITH_25_FILES = createLoadedMapper(PREVIEW_OF_25_FILES)
const PRIORITY_FIELD_NAME = 'Priority of the new source'

function getScroller(canvas: PlayContext['canvas']): HTMLElement {
  return getScrollerOf(getFileTreeRows(canvas)[0]!)
}

/** Puts the file row of the name at the top of the sight, as a person does who scrolls to it. */
function scrollToFile(canvas: PlayContext['canvas'], name: string): HTMLElement {
  const row = getFileTreeRowByName(canvas, name)
  const scroller = getScroller(canvas)
  scrollToTop(row, scroller, getRowsSight(canvas))
  return row
}

async function expectVisibleAndNotCovered(element: HTMLElement, canvas: PlayContext['canvas']) {
  await expect(findHiddenPart(element, getRowsSight(canvas))).toBeNull()
}

/** The scroll area is at its start. */
async function expectTheStart(canvas: PlayContext['canvas']) {
  await expect(getScroller(canvas).scrollTop).toBe(0)
}

// A row or a control that gets the focus is in the sight.

async function showTheFileOfAProblem({ canvas, userEvent }: PlayContext, problemIndex: number, title = MAPPING_TITLE) {
  const user = await getUser(userEvent)
  const mapper = await findMapper(canvas, title)
  const list = await canvas.findByRole('group', {
    name: '3 problems stop the download',
  })
  const problem = within(list).getAllByRole('listitem')[problemIndex]!
  const name = /^(.+\.mkv) /.exec(problem.textContent)![1]!
  await user.click(within(problem).getByRole('button', { name: 'Show the file' }))
  const { codeField } = getRowControls(canvas, name)
  await expect(codeField).toHaveFocus()
  await expectVisibleAndNotCovered(getFileTreeRowByName(canvas, name), canvas)
  await expectVisibleAndNotCovered(codeField, canvas)
  await expectNoProblems(findHiddenScrolled(mapper))
}

/** The file of the second problem and of the third problem. The first problem names a file that stands high up. */
async function showTheFilesOfTheProblems(context: PlayContext, title?: string) {
  await showTheFileOfAProblem(context, 1, title)
  await showTheFileOfAProblem(context, 2, title)
}

export const ShowTheFileScrollsToTheRowAt375By667: Story = {
  args: { state: createMapperWithProblems(25, SMALL_FOLDERS), sourceCount: 2 },
  globals: { viewport: { value: 'height667', isRotated: false } },
  play: (context) => showTheFilesOfTheProblems(context),
}

export const ShowTheFileScrollsToTheRowAt320By568: Story = {
  args: { state: createMapperWithProblems(25, SMALL_FOLDERS), sourceCount: 2 },
  globals: { viewport: { value: 'height568', isRotated: false } },
  play: (context) => showTheFilesOfTheProblems(context),
}

export const ShowTheFileScrollsToTheRowAt667By375: Story = {
  args: { state: createMapperWithProblems(25, SMALL_FOLDERS), sourceCount: 2 },
  globals: { viewport: { value: 'height375', isRotated: false } },
  play: (context) => showTheFilesOfTheProblems(context),
}

/**
 * In a tall narrow window the head stands above the scroll area. A row that scrolls into view moves only that area, and
 * no box that does not scroll gets a scroll position that nobody can change back.
 */
export const ShowTheFileInATallNarrowWindowMovesOnlyTheScrollArea: Story = {
  args: { state: createMapperWithProblems(25, SMALL_FOLDERS), sourceCount: 2 },
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async (context) => {
    await showTheFileOfAProblem(context, 1)
    const mapper = context.canvas.getByRole('dialog')
    await expect(getScroller(context.canvas).scrollTop).toBeGreaterThan(0)
    await expect(mapper.querySelector('.mapper-head')!.getBoundingClientRect().top).toBe(0)
    await expect(mapper.scrollTop).toBe(0)
  },
}

/**
 * A window that is lower than the mapper needs leaves some of the mapper outside of its dialog. The dialog clips that
 * part, so a focus on a control there moves nothing. A box with a hidden overflow would scroll, and nobody could
 * scroll it back.
 */
export const AFocusOnAControlBelowTheEdgeOfAVeryLowWindowMovesNoBox: Story = {
  args: { state: MAPPER_WITH_25_FILES },
  globals: { viewport: { value: 'height500', isRotated: false } },
  play: async ({ canvas }) => {
    if (!isStoryTest) return
    const mapper = await findMapper(canvas, MAPPING_TITLE)
    await changeWindow(1024, 260)
    await waitFor(() => expect(mapper.scrollHeight).toBeGreaterThan(mapper.clientHeight))
    getConfirmButton(canvas).focus()
    await expect(canvas.getByRole('button', { name: 'Close' })).toBeVisible()
    await expectNoProblems(findHiddenScrolled(mapper))
    // A row control inside the list also moves nothing but the list.
    getRowControls(canvas, 'Staff talk 2.mkv').codeField.focus()
    await expectNoProblems(findHiddenScrolled(mapper))
  },
}

const WRONG_CODE_NAME = 'Moonlit Harbor - S01E21.mkv'

async function showTheFileOfAWrongCode({ canvas, userEvent }: PlayContext, title = MAPPING_TITLE) {
  const user = await getUser(userEvent)
  await findMapper(canvas, title)
  scrollToFile(canvas, WRONG_CODE_NAME)
  await typeCode(canvas, user, WRONG_CODE_NAME, 'S09E99')
  getScroller(canvas).scrollTop = 0
  await user.click(getConfirmButton(canvas))
  const list = await canvas.findByRole('group', {
    name: /stops? the download$/,
  })
  await user.click(within(list).getByRole('button', { name: 'Show the file' }))
  const { codeField } = getRowControls(canvas, WRONG_CODE_NAME)
  await expect(codeField).toHaveFocus()
  await expectVisibleAndNotCovered(codeField, canvas)
  await expectVisibleAndNotCovered(getFileTreeRowByName(canvas, WRONG_CODE_NAME), canvas)
}

export const ShowTheFileOfAWrongCodeAt375By667: Story = {
  args: { state: MAPPER_WITH_25_FILES },
  globals: { viewport: { value: 'height667', isRotated: false } },
  play: showTheFileOfAWrongCode,
}

export const ShowTheFileOfAWrongCodeAt320By568: Story = {
  args: { state: MAPPER_WITH_25_FILES },
  globals: { viewport: { value: 'height568', isRotated: false } },
  play: showTheFileOfAWrongCode,
}

/** The button 'Undo' becomes disabled, so the focus goes to the first changed row, and that row is in the sight. */
async function expectTheChangedRowInSight({ canvas, userEvent }: PlayContext, title = MAPPING_TITLE) {
  const user = await getUser(userEvent)
  await findMapper(canvas, title)
  scrollToFile(canvas, 'Staff talk 2.mkv')
  await user.click(getRowControls(canvas, 'Staff talk 2.mkv').checkbox)
  // The tools bar stands above the rows.
  getScroller(canvas).scrollTop = 0
  await user.click(canvas.getByRole('button', { name: 'Undo' }))
  const focused = document.activeElement as HTMLElement
  await expect(focused.closest('[data-changed]')).not.toBeNull()
  // The focus goes to the check box, and its mark is in the sight. Its target of 44 px can reach into the footer.
  await expectVisibleAndNotCovered(focused, canvas)
}

export const TheFirstChangedRowIsInTheSightAt375By667: Story = {
  args: { state: MAPPER_WITH_25_FILES },
  globals: { viewport: { value: 'height667', isRotated: false } },
  play: expectTheChangedRowInSight,
}

export const TheFirstChangedRowIsInTheSightAt320By568: Story = {
  args: { state: MAPPER_WITH_25_FILES },
  globals: { viewport: { value: 'height568', isRotated: false } },
  play: expectTheChangedRowInSight,
}

/**
 * A control in the scroll area is in the sight. A control of the footer, and of the head above the area, only needs to
 * lie inside the window.
 */
function findFocusProblem(canvas: PlayContext['canvas']): string | null {
  const focused = document.activeElement as HTMLElement
  // The mark of a check box is its input. The target of the label around it is larger and can reach past the area.
  const target = focused
  if (!getScroller(canvas).contains(target)) {
    const box = target.getBoundingClientRect()
    const isInWindow = box.top >= 0 && box.bottom <= window.innerHeight
    return isInWindow ? null : `a control outside of the scroll area is at [${box.top}, ${box.bottom}]`
  }
  const sight = getRowsSight(canvas)
  if (target.closest('.segmented-control') !== null) {
    // A button of a bar that scrolls sideways can stay partly outside of its bar after a focus. The check reads the
    // height only.
    const box = target.getBoundingClientRect()
    return box.top >= sight.top - 0.5 && box.bottom <= sight.bottom + 0.5
      ? null
      : `a button of a bar is at [${box.top}, ${box.bottom}]`
  }
  return findHiddenPart(target, sight)
}

/** Presses each key and collects the keys after which the focus is hidden or cut off. */
async function findHiddenFocus(
  canvas: PlayContext['canvas'],
  user: Awaited<ReturnType<typeof getUser>>,
  keys: string[],
) {
  const hidden: string[] = []
  for (const [index, key] of keys.entries()) {
    await user.keyboard(key)
    const part = findFocusProblem(canvas)
    if (part !== null) hidden.push(`${index + 1}. ${key}: ${part}`)
  }
  return hidden
}

const TAB = '{Tab}'
const SHIFT_TAB = '{Shift>}{Tab}{/Shift}'

/** Tab, Shift with Tab and the arrow keys never leave the focus outside of the sight. */
async function expectTheFocusStaysInSight({ canvas, userEvent }: PlayContext, title = MAPPING_TITLE) {
  const user = await getUser(userEvent)
  const mapper = await findMapper(canvas, title)
  const { codeField } = getRowControls(canvas, 'Moonlit Harbor - S01E11.mkv')
  scrollToFile(canvas, 'Moonlit Harbor - S01E11.mkv')
  await user.click(codeField)
  const hidden = await findHiddenFocus(canvas, user, [TAB, TAB, TAB, SHIFT_TAB, SHIFT_TAB, SHIFT_TAB])
  // The arrow keys move between the rows.
  getRowControls(canvas, 'Moonlit Harbor - S01E11.mkv').checkbox.focus()
  const arrows = ['{ArrowDown}', '{ArrowDown}', '{ArrowUp}', '{ArrowUp}', '{ArrowUp}']
  hidden.push(...(await findHiddenFocus(canvas, user, arrows)))
  // From the head down through the tools bar to the rows, and back.
  getScroller(canvas).scrollTop = 0
  within(mapper.querySelector<HTMLElement>('.mapper-head')!).getByRole('button', { name: 'Change series' }).focus()
  const stops = Array.from({ length: 14 }, () => TAB)
  hidden.push(...(await findHiddenFocus(canvas, user, [...stops, ...stops.map(() => SHIFT_TAB)])))
  await expectNoProblems(hidden)
}

export const TheFocusStaysInTheSightAt375By667: Story = {
  args: { state: MAPPER_WITH_25_FILES },
  globals: { viewport: { value: 'height667', isRotated: false } },
  play: (context) => expectTheFocusStaysInSight(context),
}

export const TheFocusStaysInTheSightAt320By568: Story = {
  args: { state: MAPPER_WITH_25_FILES },
  globals: { viewport: { value: 'height568', isRotated: false } },
  play: (context) => expectTheFocusStaysInSight(context),
}

export const TheFocusStaysInTheSightAt390By844: Story = {
  args: { state: MAPPER_WITH_25_FILES },
  globals: { viewport: { value: 'height844', isRotated: false } },
  play: (context) => expectTheFocusStaysInSight(context),
}

// The place in the rows stays after a step and after a change of the window.

const MIDDLE_ROW = 'Moonlit Harbor - S01E11.mkv'

/** A row of the list is at most 100 px high, and a conflict note adds 58 px to it. */
const ONE_ROW = 100

/** Each step runs in the middle of the list. */
async function expectTheScrollPositionStaysAfterEveryStep({ canvas, userEvent }: PlayContext) {
  const user = await getUser(userEvent)
  const mapper = await findMapper(canvas, MAPPING_TITLE)
  const scroller = getScroller(canvas)
  await expectTheStart(canvas)
  scrollToFile(canvas, MIDDLE_ROW)
  await expect(scroller.scrollTop).toBeGreaterThan(300)
  // A step can change the height of a row above, and the browser then moves the offset to keep the row in view.
  // So the story reads the place of the row. It moves by less than a row, and the offset never goes back to the top.
  const getPlace = () => getFileTreeRowByName(canvas, MIDDLE_ROW).getBoundingClientRect().top
  const place = getPlace()
  const expectPlace = async (step: string) => {
    await waitFor(() => expect([step, Math.abs(getPlace() - place) < ONE_ROW]).toEqual([step, true]))
    await expect(scroller.scrollTop).toBeGreaterThan(300)
  }

  const { checkbox, codeField } = getRowControls(canvas, MIDDLE_ROW)
  await user.click(checkbox)
  await expectPlace('a toggled check box')
  await user.keyboard('{Control>}z{/Control}')
  await expectPlace('undo')
  await user.keyboard('{Control>}{Shift>}z{/Shift}{/Control}')
  await expectPlace('redo')
  // An empty text removes the link. A code of another file would add a conflict note to a row above this one, and the
  // content above the row would then change its height.
  await user.clear(codeField)
  await user.keyboard('{Enter}')
  await expectPlace('a changed code')

  // The picker is a dialog above the mapper. It opens and closes without a move of the rows.
  await user.click(getRowControls(canvas, MIDDLE_ROW).pickerButton)
  await findOpenDialog(canvas, getPickerName(MIDDLE_ROW))
  await expectPlace('an open picker')
  await user.keyboard('{Escape}')
  await expectPickerClosed(canvas, MIDDLE_ROW)
  await expectPlace('a closed picker')

  // The discard question opens above the mapper and closes again.
  await user.keyboard('{Escape}')
  await findOpenDialog(canvas, QUESTION, 'alertdialog')
  await expectPlace('an open question')
  await user.click(canvas.getByRole('button', { name: 'Keep editing' }))
  await waitFor(() => expect(canvas.queryByRole('alertdialog')).toBeNull())
  await expectPlace('an answered question')

  // A later preview starts at the tools bar. A script click does not scroll the list.
  canvas.getByRole<HTMLButtonElement>('button', { name: /^Ask Sonarr again/ }).click()
  await expectPlace('a later preview that loads')
  pressBehindTheMapper(canvas, 'Let the preview load')
  await waitFor(() => expect(canvas.queryByRole('progressbar')).toBeNull())
  await expectPlace('a later preview that ended')

  canvas
    .getByRole<HTMLButtonElement>('button', {
      name: 'Give the next state answer',
    })
    .click()
  await waitFor(() =>
    expect(canvas.getByRole('switch', { name: /Add as a source/ })).toHaveAccessibleDescription(/has 3 sources/),
  )
  await expectPlace('a new state answer')
  await expectNoProblems(findHiddenScrolled(mapper))
}

function renderWithTheStateAnswerButton(args: ComponentProps<typeof MapperScreenStory>) {
  const [sourceCount, setSourceCount] = useState(args.sourceCount)
  return (
    <>
      <MapperScreenStory {...args} sourceCount={sourceCount} />
      <button type="button" onClick={() => setSourceCount(3)}>
        Give the next state answer
      </button>
    </>
  )
}

/** The scroll position stays the same after each of these steps. */
export const TheScrollPositionStaysAfterEveryStepAt375By667: Story = {
  args: {
    state: MAPPER_WITH_25_FILES,
    sourceCount: 2,
    answerPreview: () => PREVIEW_OF_25_FILES,
  },
  globals: { viewport: { value: 'height667', isRotated: false } },
  render: renderWithTheStateAnswerButton,
  play: expectTheScrollPositionStaysAfterEveryStep,
}

export const TheScrollPositionStaysAfterEveryStepAt390By844: Story = {
  args: {
    state: MAPPER_WITH_25_FILES,
    sourceCount: 2,
    answerPreview: () => PREVIEW_OF_25_FILES,
  },
  globals: { viewport: { value: 'height844', isRotated: false } },
  render: renderWithTheStateAnswerButton,
  play: expectTheScrollPositionStaysAfterEveryStep,
}

export const TheScrollPositionStartsAtTheTopForANewMapperAt375By667: Story = {
  args: { state: MAPPER_WITH_25_FILES },
  globals: { viewport: { value: 'height667', isRotated: false } },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapper(canvas, MAPPING_TITLE)
    scrollToFile(canvas, MIDDLE_ROW)
    await expect(getScroller(canvas).scrollTop).toBeGreaterThan(300)
    await user.click(within(mapper).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull())

    pressBehindTheMapper(canvas, 'Drop another file')
    const next = await findMapper(canvas, 'Which series is this?')
    await expect(getScrollerOf(next.querySelector('.mapper-body')!).scrollTop).toBe(0)
    await user.click(within(next).getAllByRole('button', { name: /Moonlit Harbor/ })[0]!)
    pressBehindTheMapper(canvas, 'Let the preview load')
    await canvas.findByRole('region', { name: 'Torrent' })
    await expectTheStart(canvas)
  },
}

export const TheWindowCrossesTheWidthOf768PxInBothDirections: Story = {
  args: { state: MAPPER_WITH_25_FILES },
  globals: { viewport: { value: 'height667', isRotated: false } },
  play: async ({ canvas }) => {
    if (!isStoryTest) return
    const mapper = await findMapper(canvas, MAPPING_TITLE)
    scrollToFile(canvas, MIDDLE_ROW)
    getRowControls(canvas, MIDDLE_ROW).codeField.focus()
    const rowIndex = await readTopRowIndex(canvas)
    await expect(getScroller(canvas).scrollTop).toBeGreaterThan(300)

    // From 768 px the file list is the only part that scrolls. The row stays at the top, and the focus stays in view.
    await changeWindow(900, 667)
    await expectTheTopRowStays(canvas, rowIndex)
    await expectTheFocusInSight(canvas)
    await expect(await turnTheWheelOverTheRows(canvas, mapper)).toEqual({ rows: true, tools: false, head: false })
    await expectNoProblems(findHiddenScrolled(mapper))
    scrollToFile(canvas, MIDDLE_ROW)
    const wideRowIndex = await readTopRowIndex(canvas)

    // Below 768 px the tools bar scrolls with the rows, and the head of a window of 640 px in height or more stays.
    await changeWindow(375, 667)
    await expectTheTopRowStays(canvas, wideRowIndex)
    await expectTheFocusInSight(canvas)
    await expect(await turnTheWheelOverTheRows(canvas, mapper)).toEqual({ rows: true, tools: true, head: false })
    await expectNoProblems(findHiddenScrolled(mapper))

    // A lower narrow window scrolls the head with the rows.
    const narrowRowIndex = await readTopRowIndex(canvas)
    await changeWindow(375, 600)
    await expectTheTopRowStays(canvas, narrowRowIndex)
    await expectTheFocusInSight(canvas)
    await expect(await turnTheWheelOverTheRows(canvas, mapper)).toEqual({ rows: true, tools: true, head: true })
    await expectNoProblems(findHiddenScrolled(mapper))
  },
}

/** A rotated phone or a window that gets lower crosses the height of 640 px. The place stays in both directions. */
export const TheWindowCrossesTheHeightOf640PxWithAFocusedCodeField: Story = {
  args: { state: MAPPER_WITH_25_FILES },
  globals: { viewport: { value: 'height667', isRotated: false } },
  play: async ({ canvas, userEvent }) => {
    if (!isStoryTest) return
    const user = await getUser(userEvent)
    await findMapper(canvas, MAPPING_TITLE)
    scrollToFile(canvas, MIDDLE_ROW)
    await user.click(getRowControls(canvas, MIDDLE_ROW).codeField)
    const rowIndex = await readTopRowIndex(canvas)
    await expectTheFocusInSight(canvas)

    await changeWindow(375, 600)
    await expectTheTopRowStays(canvas, rowIndex)
    await expectTheFocusInSight(canvas)
    const lowRowIndex = await readTopRowIndex(canvas)

    await changeWindow(375, 667)
    await expectTheTopRowStays(canvas, lowRowIndex)
    await expectTheFocusInSight(canvas)
  },
}

// The keys and the busy state work in the scrolled mapper.

export const TheKeysAndTheBusyStateWorkInTheScrolledMapperAt375By667: Story = {
  args: { state: MAPPER_WITH_25_FILES },
  globals: { viewport: { value: 'height667', isRotated: false } },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapper(canvas, MAPPING_TITLE)
    const scroller = getScroller(canvas)
    scrollToFile(canvas, MIDDLE_ROW)
    const { checkbox } = getRowControls(canvas, MIDDLE_ROW)
    await user.click(checkbox)
    await user.keyboard('{Control>}z{/Control}')
    await expect(checkbox).toBeChecked()
    await user.keyboard('{Control>}{Shift>}z{/Shift}{/Control}')
    await expect(checkbox).not.toBeChecked()

    // The Escape key with unsaved work asks, and the question answers 'Keep editing'.
    await user.keyboard('{Escape}')
    await findOpenDialog(canvas, QUESTION, 'alertdialog')
    await user.click(canvas.getByRole('button', { name: 'Keep editing' }))
    await waitFor(() => expect(canvas.queryByRole('alertdialog')).toBeNull())
    await expect(mapper.open).toBe(true)
    await expect(args.onClose).not.toHaveBeenCalled()

    // During the download request the mapper does not close, the controls are disabled, and the rows still scroll.
    await user.click(getConfirmButton(canvas))
    await waitFor(() => expect(canvas.getByRole('button', { name: /^Starting/ })).toBeVisible())
    await expect(canvas.getByRole('checkbox', { name: `Select ${MIDDLE_ROW}` })).toBeDisabled()
    await user.keyboard('{Escape}')
    await expect(mapper.open).toBe(true)
    scroller.scrollTop = 0
    await expect(scroller.scrollTop).toBe(0)
    scroller.scrollTop = scroller.scrollHeight
    await expect(scroller.scrollTop).toBeGreaterThan(300)
    await expectNoProblems(findHiddenScrolled(mapper))
  },
}

// The screens without rows fit.

async function expectThePendingMapperFits({ canvas }: PlayContext, title: string) {
  const mapper = await findMapper(canvas, title)
  const footer = getFooterOf(mapper)
  await expectNoProblems(findOverlaps(mapper))
  const body = mapper.querySelector<HTMLElement>('.mapper-body')!
  const scroller = getScrollerOf(body)
  // A long content scrolls in the same area, and the footer keeps its place at the bottom.
  scroller.scrollTop = scroller.scrollHeight
  const box = body.getBoundingClientRect()
  await expect(box.bottom).toBeLessThanOrEqual(getSightOf(scroller, footer).bottom + 0.5)
  const footerBox = footer.getBoundingClientRect()
  await expect([footerBox.left, footerBox.right, footerBox.bottom]).toEqual([0, window.innerWidth, window.innerHeight])
  await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
}

export const TheSeriesPickerFitsAt375By667: Story = {
  args: { state: MAPPER_WITH_SERIES_PICKER },
  globals: { viewport: { value: 'height667', isRotated: false } },
  play: (context) => expectThePendingMapperFits(context, 'Which series is this?'),
}

export const TheSeriesPickerFitsAt667By375: Story = {
  args: { state: MAPPER_WITH_SERIES_PICKER },
  globals: { viewport: { value: 'height375', isRotated: false } },
  play: async (context) => {
    await expectThePendingMapperFits(context, 'Which series is this?')
    // Every series can be reached.
    const buttons = within(context.canvas.getByRole('dialog')).getAllByRole('button', { name: /^(?!Close)/ })
    await expect(buttons.length).toBeGreaterThan(5)
  },
}

export const TheFirstLoadFitsAt320By568: Story = {
  args: { state: MAPPER_LOADING },
  globals: { viewport: { value: 'height568', isRotated: false } },
  play: (context) => expectThePendingMapperFits(context, 'Moonlit Harbor'),
}

export const TheFailedPreviewFitsAt375By667: Story = {
  args: { state: createFailedMapper(LONG_ERROR_TEXT) },
  globals: { viewport: { value: 'height667', isRotated: false } },
  play: (context) => expectThePendingMapperFits(context, 'Moonlit Harbor'),
}

export const TheFailedPreviewFitsAt667By375: Story = {
  args: { state: createFailedMapper(LONG_ERROR_TEXT) },
  globals: { viewport: { value: 'height375', isRotated: false } },
  play: (context) => expectThePendingMapperFits(context, 'Moonlit Harbor'),
}

/** The progress bar of a later preview lies over the top edge of the rows and spans the width of the window. */
export const TheProgressBarOfALaterPreviewIsInViewAt375By900: Story = {
  args: { state: MAPPER_WITH_25_FILES },
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas }) => {
    const mapper = await findMapper(canvas, MAPPING_TITLE)
    canvas.getByRole<HTMLButtonElement>('button', { name: /^Ask Sonarr again/ }).click()
    const bar = await canvas.findByRole('progressbar', {
      name: 'Loading the preview again',
    })
    const box = bar.getBoundingClientRect()
    await expect([box.left, box.width]).toEqual([0, 375])
    const viewBox = bar.parentElement!.getBoundingClientRect()
    await expect(box.top).toBeGreaterThanOrEqual(viewBox.top - 1)
    await expect(box.bottom).toBeLessThanOrEqual(viewBox.bottom)
    await expectNoProblems(findOverlaps(mapper))
  },
}

/**
 * In a low window the progress bar can be above the sight, when the rows are scrolled. The load starts at the tools
 * bar, which shows its own busy state, and the rows keep their place.
 */
export const TheToolsBarShowsTheBusyStateOfALaterPreviewAt375By667: Story = {
  args: { state: MAPPER_WITH_25_FILES },
  globals: { viewport: { value: 'height667', isRotated: false } },
  play: async ({ canvas }) => {
    const mapper = await findMapper(canvas, MAPPING_TITLE)
    const askAgain = canvas.getByRole<HTMLButtonElement>('button', {
      name: /^Ask Sonarr again/,
    })
    askAgain.click()
    const bar = await canvas.findByRole('progressbar', {
      name: 'Loading the preview again',
    })
    await expect(askAgain).toHaveAttribute('aria-busy', 'true')
    const barBox = bar.getBoundingClientRect()
    await expect([barBox.left, barBox.width]).toEqual([0, 375])
    await expect(bar.parentElement!.contains(getFileTreeRows(canvas)[0]!)).toBe(true)
    await expectNoProblems(findOverlaps(mapper))
    pressBehindTheMapper(canvas, 'Let the preview load')
    await waitFor(() => expect(canvas.queryByRole('progressbar')).toBeNull())
  },
}

// No motion runs when it is reduced, and every control of a row is reachable at a zoom of 200 %.

export const NoAnimationRunsInTheSmallMapperWhenMotionIsReduced: Story = {
  tags: ['reduced-motion'],
  args: { state: MAPPER_WITH_25_FILES },
  globals: { viewport: { value: 'height667', isRotated: false } },
  play: async ({ canvas }) => {
    const mapper = await findMapper(canvas, MAPPING_TITLE)
    if (isStoryTest) await expect(matchMedia('(prefers-reduced-motion: reduce)').matches).toBe(true)
    const running = mapper.getAnimations({ subtree: true }).filter((animation) => animation.playState === 'running')
    await expect(running).toEqual([])
    scrollToFile(canvas, MIDDLE_ROW)
    const { codeField } = getRowControls(canvas, MIDDLE_ROW)
    await expectVisibleAndNotCovered(codeField, canvas)
  },
}

export const AZoomOf200PercentKeepsEveryRowReachableAt375By667: Story = {
  args: { state: MAPPER_WITH_25_FILES, sourceCount: 2 },
  globals: { viewport: { value: 'height667', isRotated: false } },
  play: async ({ canvas }) => {
    if (!isStoryTest) return
    // A zoom of 200 % halves the size of the window in CSS pixels.
    await changeWindow(188, 334)
    const mapper = await findMapper(canvas, MAPPING_TITLE)
    const rows = getFileTreeRows(canvas)
    const scroller = getScrollerOf(rows[0]!)
    scroller.scrollTop = scroller.scrollHeight
    const lastBox = rows.at(-1)!.getBoundingClientRect()
    const sight = getSightOf(scroller, getFooterOf(mapper))
    await expect(sight.height).toBeGreaterThan(40)
    // At this size a row can be higher than the sight, so the end of the row is the part that must be in view.
    await expect(lastBox.bottom).toBeLessThanOrEqual(sight.bottom + 0.5)
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
    const button = getConfirmButton(canvas)
    button.scrollIntoView({ block: 'nearest' })
    await expect(button.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight)
  },
}

const MAPPER_WITH_LONG_NAMES = createManyFilesMapper(25, { ...SMALL_FOLDERS, hasLongNames: true })

async function expectEveryControlOfEveryRowIsReachable({ canvas }: PlayContext) {
  await findMapper(canvas, MAPPING_TITLE)
  await expectNoProblems(findSidewaysProblems(getFileTreeRows(canvas)))
}

/** A window of 188 px is a window of 375 px at a zoom of 200 %. */
export const EveryControlOfARowIsReachableAt188By900: Story = {
  args: { state: MAPPER_WITH_LONG_NAMES, sourceCount: 2 },
  globals: { viewport: { value: 'width188', isRotated: false } },
  play: expectEveryControlOfEveryRowIsReachable,
}

export const EveryControlOfARowIsReachableAt320By568: Story = {
  args: { state: MAPPER_WITH_LONG_NAMES, sourceCount: 2 },
  globals: { viewport: { value: 'height568', isRotated: false } },
  play: expectEveryControlOfEveryRowIsReachable,
}

// The page behind the dialog does not move.

export const AScrollToTheEndDoesNotMoveThePageBehindTheMapperAt375By667: Story = {
  args: { state: MAPPER_WITH_25_FILES },
  globals: { viewport: { value: 'height667', isRotated: false } },
  decorators: [
    (Story) => (
      <>
        <div style={{ height: 3000 }}>The page behind the mapper has a height of 3000 px.</div>
        {Story()}
      </>
    ),
  ],
  play: async ({ canvas }) => {
    await findMapper(canvas, MAPPING_TITLE)
    const scroller = getScroller(canvas)
    scroller.scrollTop = scroller.scrollHeight
    // A turn of the wheel at the end of the scroll area does not hand the scroll to the page behind. Only the story
    // tests have a real wheel.
    await (await getRealUser())?.wheel(getFileTreeRows(canvas).at(-1)!, { delta: { y: 300 } })
    await expect(window.scrollY).toBe(0)
  },
}

// A focused field is in view in a low window.

export const TheFocusedFieldIsInViewInAWindowOf375By350: Story = {
  args: { state: MAPPER_WITH_25_FILES, sourceCount: 2 },
  globals: { viewport: { value: 'height350', isRotated: false } },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapper(canvas, MAPPING_TITLE)
    const footer = getFooterOf(mapper)
    const scroller = getScroller(canvas)

    // A press on a code field far down scrolls it into the sight.
    const { codeField } = getRowControls(canvas, 'Moonlit Harbor - S01E21.mkv')
    await user.click(codeField)
    await expect(codeField).toHaveFocus()
    await expectVisibleAndNotCovered(codeField, canvas)
    await expect(scroller.getBoundingClientRect().height).toBeGreaterThanOrEqual(170)

    // The priority field is in the footer, which scrolls by itself when it is too high for the window.
    const field = canvas.getByRole('spinbutton', { name: PRIORITY_FIELD_NAME })
    await user.click(field)
    await expect(field).toHaveFocus()
    const fieldBox = field.getBoundingClientRect()
    const footerBox = footer.getBoundingClientRect()
    await expect([fieldBox.top >= footerBox.top - 0.5, fieldBox.bottom <= footerBox.bottom + 0.5]).toEqual([true, true])
    await expect(footerBox.bottom).toBeLessThanOrEqual(window.innerHeight)
    await user.clear(field)
    await user.type(field, '7')
    await expect(field).toHaveValue(7)

    // Nothing is stuck: the area and the footer scroll to their ends.
    scroller.scrollTop = scroller.scrollHeight
    await expect(scroller.scrollTop).toBeGreaterThan(0)
    const button = getConfirmButton(canvas)
    button.scrollIntoView({ block: 'nearest' })
    await expect(button.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight)
  },
}

// A series title of several lines and a release name in full.

const LONG_MAPPING_TITLE = `Map files to episodes of ${LONG_SERIES_TITLE}`
const LONG_TITLE = { sourceCount: 2, seriesList: LONG_TITLE_SERIES_LIST }
const LONG_TITLE_WITH_PROBLEMS = {
  ...LONG_TITLE,
  state: createMapperWithProblems(25, {
    ...SMALL_FOLDERS,
    hasLongReleaseName: true,
  }),
}
const LONG_TITLE_WITH_FILES = {
  ...LONG_TITLE,
  state: createManyFilesMapper(25, {
    ...SMALL_FOLDERS,
    hasLongReleaseName: true,
  }),
}

/** The story shows the release name in full, so that the head is as high as it gets. */
function withTheReleaseNameInFull(play: (context: PlayContext, title: string) => Promise<void>): Story['play'] {
  return async (context) => {
    const user = await getUser(context.userEvent)
    await showTheReleaseNameInFull(await findMapper(context.canvas, LONG_MAPPING_TITLE), user)
    await play(context, LONG_MAPPING_TITLE)
  }
}

const showTheFilesWithALongTitle = withTheReleaseNameInFull(showTheFilesOfTheProblems)
const showTheWrongCodeWithALongTitle = withTheReleaseNameInFull(showTheFileOfAWrongCode)
const showTheChangedRowWithALongTitle = withTheReleaseNameInFull(expectTheChangedRowInSight)
const keepTheFocusInSightWithALongTitle = withTheReleaseNameInFull(expectTheFocusStaysInSight)

function atWindow(viewport: string, args: Story['args'], play: Story['play']): Story {
  return {
    args,
    globals: { viewport: { value: viewport, isRotated: false } },
    play,
  }
}

export const ShowTheFileWithALongTitleAt320By568 = atWindow(
  'height568',
  LONG_TITLE_WITH_PROBLEMS,
  showTheFilesWithALongTitle,
)
export const ShowTheFileWithALongTitleAt375By667 = atWindow(
  'height667',
  LONG_TITLE_WITH_PROBLEMS,
  showTheFilesWithALongTitle,
)
export const ShowTheFileWithALongTitleAt375By900 = atWindow(
  'width375',
  LONG_TITLE_WITH_PROBLEMS,
  showTheFilesWithALongTitle,
)
export const ShowTheFileWithALongTitleAt430By932 = atWindow(
  'height932',
  LONG_TITLE_WITH_PROBLEMS,
  showTheFilesWithALongTitle,
)

export const ShowTheFileOfAWrongCodeWithALongTitleAt320By568 = atWindow(
  'height568',
  LONG_TITLE_WITH_FILES,
  showTheWrongCodeWithALongTitle,
)
export const ShowTheFileOfAWrongCodeWithALongTitleAt375By667 = atWindow(
  'height667',
  LONG_TITLE_WITH_FILES,
  showTheWrongCodeWithALongTitle,
)
export const ShowTheFileOfAWrongCodeWithALongTitleAt375By900 = atWindow(
  'width375',
  LONG_TITLE_WITH_FILES,
  showTheWrongCodeWithALongTitle,
)
export const ShowTheFileOfAWrongCodeWithALongTitleAt430By932 = atWindow(
  'height932',
  LONG_TITLE_WITH_FILES,
  showTheWrongCodeWithALongTitle,
)

export const TheFirstChangedRowIsInTheSightWithALongTitleAt320By568 = atWindow(
  'height568',
  LONG_TITLE_WITH_FILES,
  showTheChangedRowWithALongTitle,
)
export const TheFirstChangedRowIsInTheSightWithALongTitleAt375By667 = atWindow(
  'height667',
  LONG_TITLE_WITH_FILES,
  showTheChangedRowWithALongTitle,
)
export const TheFirstChangedRowIsInTheSightWithALongTitleAt375By900 = atWindow(
  'width375',
  LONG_TITLE_WITH_FILES,
  showTheChangedRowWithALongTitle,
)
export const TheFirstChangedRowIsInTheSightWithALongTitleAt430By932 = atWindow(
  'height932',
  LONG_TITLE_WITH_FILES,
  showTheChangedRowWithALongTitle,
)

export const TheFocusStaysInTheSightWithALongTitleAt320By568 = atWindow(
  'height568',
  LONG_TITLE_WITH_FILES,
  keepTheFocusInSightWithALongTitle,
)
export const TheFocusStaysInTheSightWithALongTitleAt375By667 = atWindow(
  'height667',
  LONG_TITLE_WITH_FILES,
  keepTheFocusInSightWithALongTitle,
)
export const TheFocusStaysInTheSightWithALongTitleAt375By900 = atWindow(
  'width375',
  LONG_TITLE_WITH_FILES,
  keepTheFocusInSightWithALongTitle,
)
export const TheFocusStaysInTheSightWithALongTitleAt430By932 = atWindow(
  'height932',
  LONG_TITLE_WITH_FILES,
  keepTheFocusInSightWithALongTitle,
)
