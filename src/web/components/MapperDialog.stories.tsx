import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fn, waitFor, within } from 'storybook/test'
import { getSeasons } from '../episode-grid'
import {
  clickBackdrop,
  expectArmedOutline,
  expectClosedWithFocusOn,
  findOpenDialog,
  findProblemList,
  getAnimationNames,
  getCenter,
  getEpisodeRow,
  getFilePort,
  getFileTreeRowByName,
  getRealUser,
  getRowControls,
  getUser,
  scriptPointer,
} from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import {
  MAPPER_SCREEN_CALLBACKS,
  createMapperAfter,
  findMapperWithRows,
  getConfirmButton,
  renderMapperScreen,
} from '../stories/mapper-screen'
import {
  PREVIEW_WITH_UNMAPPED_FILE,
  SEASON_FOLDERS_PREVIEW,
  getNumberedName,
  getNumberedPath,
  getSeasonOneName,
} from '../stories/preview-fixture'
import { Button } from './Button'
import { EpisodeCodeInput } from './EpisodeCodeInput'
import { EpisodePicker } from './EpisodePicker'
import { EpisodePickerButton } from './EpisodePickerButton'
import { IconButton } from './IconButton'
import { MapperDialog } from './MapperDialog'

const TITLE = 'Map files to episodes'
const FILE_NAME = getNumberedName('08')
const PICKER_NAME = `Choose the episode for ${FILE_NAME}`

type MapperDialogStoryProps = {
  isOpen: boolean
  hasRows: boolean
  hasTools: boolean
  /** The body holds the code field and the picker button of a video row, and the episode picker opens above it. */
  hasLinkControls: boolean
  isBusy: boolean
  onRequestClose: (isClosedByBrowser: boolean) => void
  onHistoryShortcut: (kind: 'undo' | 'redo') => void
  onCommitCode: (text: string) => void
}

function MapperDialogStory(props: MapperDialogStoryProps) {
  const { hasTools, hasLinkControls } = props
  const [isOpen, setIsOpen] = useState(props.isOpen)
  const [hasRows, setHasRows] = useState(props.hasRows)
  const [isPickerOpen, setIsPickerOpen] = useState(false)
  const linkControls = (
    <div style={{ display: 'grid', justifyItems: 'start', gap: 8 }}>
      <EpisodeCodeInput value="S02E08" fileName={FILE_NAME} optionsId="story-options" onCommit={props.onCommitCode} />
      <EpisodePickerButton episode={null} ariaLabel={PICKER_NAME} onOpen={() => setIsPickerOpen(true)} />
    </div>
  )
  const [isBusy, setIsBusy] = useState(props.isBusy)
  const close = (isClosedByBrowser = false) => {
    props.onRequestClose(isClosedByBrowser)
    setIsOpen(false)
  }
  return (
    // The page is taller than the window, so that it can scroll when nothing prevents it.
    <div style={{ minHeight: 3000 }}>
      <Button label="Open the mapper" onClick={() => setIsOpen(true)} />
      {/* On the page the answer of the preview request brings the rows. */}
      <Button label="Let the preview load" onClick={() => setHasRows(true)} />
      {/* On the page the answer of the download request ends the busy state. */}
      <Button label="Let the download request end" onClick={() => setIsBusy(false)} />
      <MapperDialog
        isOpen={isOpen}
        titleId="mapper-dialog-story-title"
        hasRows={hasRows}
        isBusy={isBusy}
        onRequestClose={close}
        onHistoryShortcut={props.onHistoryShortcut}
        head={
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, height: 72, padding: '0 24px' }}>
            <h2 id="mapper-dialog-story-title" style={{ flex: 1 }}>
              {TITLE}
            </h2>
            {hasRows && <Button label="First control of the head" variant="quiet" onClick={() => {}} />}
            <IconButton icon="close" ariaLabel="Close" isDisabled={isBusy} onClick={() => close()} />
          </div>
        }
        tools={hasTools ? <Button label="Tool of the mapper" size={36} onClick={() => {}} /> : undefined}
        body={hasLinkControls ? linkControls : <p>{hasRows ? 'Rows of the preview' : 'Step before the rows'}</p>}
        footer={<p style={{ padding: 16 }}>Footer of the mapper</p>}
      />
      <EpisodePicker
        isOpen={isPickerOpen}
        title="Choose the episode"
        fileName={FILE_NAME}
        seasons={getSeasons(SEASON_FOLDERS_PREVIEW.episodes)}
        currentCodes={['S02E08']}
        mode="single"
        onPick={() => setIsPickerOpen(false)}
        onClose={() => setIsPickerOpen(false)}
      />
    </div>
  )
}

const meta = {
  title: 'Composites/MapperDialog',
  component: MapperDialogStory,
  args: {
    isOpen: true,
    hasRows: false,
    hasTools: false,
    hasLinkControls: false,
    isBusy: false,
    onRequestClose: fn(),
    onHistoryShortcut: fn(),
    onCommitCode: fn(),
  },
  beforeEach: () => {
    window.scrollTo(0, 0)
  },
  globals: { viewport: { value: 'width1440', isRotated: false } },
} satisfies Meta<typeof MapperDialogStory>

export default meta
type Story = StoryObj<typeof meta>

function getOpener(canvas: StoryCanvas) {
  return canvas.getByRole('button', { name: 'Open the mapper' })
}

const findMapper = (canvas: StoryCanvas) => findOpenDialog(canvas, TITLE)

async function openMapper(canvas: StoryCanvas, user: Awaited<ReturnType<typeof getUser>>) {
  await user.click(getOpener(canvas))
  return canvas.findByRole<HTMLDialogElement>('dialog', { name: TITLE })
}

export const Open: Story = {
  args: { isOpen: false },
  play: async ({ canvas, userEvent }) => {
    const mapper = await openMapper(canvas, await getUser(userEvent))
    await expect(getComputedStyle(mapper).animationName).toBe('mapper-scale-in')
    await expect(getComputedStyle(mapper).animationDuration).toBe('0.22s')
    await waitFor(() => expect(mapper.getAnimations()).toHaveLength(0))

    // The window is 1440 by 900 px. The mapper is at most 1360 px wide, and it leaves 24 px above and below.
    const box = mapper.getBoundingClientRect()
    await expect([box.width, box.height]).toEqual([1360, 852])
    await expect([box.left, box.top]).toEqual([40, 24])
    const footer = canvas.getByText('Footer of the mapper').getBoundingClientRect()
    await expect(footer.bottom).toBeLessThanOrEqual(box.bottom)
  },
}

export const AtMost920PxHigh: Story = {
  globals: { viewport: { value: 'height1000', isRotated: false } },
  play: async ({ canvas }) => {
    const box = (await findMapper(canvas)).getBoundingClientRect()
    // The window is 1440 by 1000 px, so the mapper is centered with 40 px above and below.
    await expect([box.width, box.height]).toEqual([1360, 920])
    await expect([box.left, box.top]).toEqual([40, 40])
  },
}

export const Closing: Story = {
  play: async ({ canvas }) => {
    const mapper = await findMapper(canvas)

    // A call without a pointer, so that no time passes before the story stops the exit animation.
    canvas.getByRole<HTMLButtonElement>('button', { name: 'Close' }).click()

    await waitFor(() => expect(getAnimationNames(mapper)).toEqual(['mapper-scale-out']))
    const exit = mapper.getAnimations()[0]!
    exit.pause()
    await expect(exit.effect!.getComputedTiming().duration).toBe(150)
    await expect(mapper.open).toBe(true)
    exit.finish()
    await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull())
  },
}

export const TheToolsBarIsHiddenWhenItIsEmpty: Story = {
  play: async ({ canvas }) => {
    await findMapper(canvas)
    const headBottom = canvas.getByRole('heading', { name: TITLE }).parentElement!.getBoundingClientRect().bottom
    // The body starts directly under the head, with its padding of 24 px.
    await expect(canvas.getByText('Step before the rows').getBoundingClientRect().top).toBe(headBottom + 24)
  },
}

export const WithTools: Story = {
  args: { hasTools: true },
  play: async ({ canvas }) => {
    await findMapper(canvas)
    const headBottom = canvas.getByRole('heading', { name: TITLE }).parentElement!.getBoundingClientRect().bottom
    const tool = canvas.getByRole('button', { name: 'Tool of the mapper' }).getBoundingClientRect()
    // The tools bar stands between the head and the body.
    await expect(tool.top).toBeGreaterThan(headBottom)
    await expect(canvas.getByText('Step before the rows').getBoundingClientRect().top).toBeGreaterThan(tool.bottom)
  },
}

export const AClickOutsideDoesNotCloseIt: Story = {
  args: { isOpen: false },
  play: async ({ canvas, userEvent, args }) => {
    const mapper = await openMapper(canvas, await getUser(userEvent))
    // The button that opened the mapper is behind the backdrop, in the top left corner.
    await clickBackdrop(mapper, getOpener(canvas), userEvent)
    await expect(args.onRequestClose).not.toHaveBeenCalled()
    await waitFor(() => expect(mapper.getAnimations()).toHaveLength(0))
    await expect(mapper).toBeVisible()
  },
}

export const EscapeClosesItImmediately: Story = {
  args: { isOpen: false },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await openMapper(canvas, user)
    await user.keyboard('{Escape}')
    await expectClosedWithFocusOn(canvas, getOpener(canvas))
    await expect(args.onRequestClose).toHaveBeenCalledTimes(1)
    await expect(args.onRequestClose).toHaveBeenCalledWith(false)
  },
}

export const TheCloseButtonClosesItImmediately: Story = {
  args: { isOpen: false },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await openMapper(canvas, user)
    await user.click(canvas.getByRole('button', { name: 'Close' }))
    await expectClosedWithFocusOn(canvas, getOpener(canvas))
    await expect(args.onRequestClose).toHaveBeenCalledTimes(1)
  },
}

export const BusyMapperDoesNotClose: Story = {
  args: { isBusy: true },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapper(canvas)

    await user.keyboard('{Escape}')

    await expect(args.onRequestClose).not.toHaveBeenCalled()
    // No exit animation started, and the mapper is open.
    await expect(mapper.getAnimations()).toHaveLength(0)
    await expect(mapper.open).toBe(true)

    // The button is behind the mapper, where only a script click reaches it.
    canvas.getByRole<HTMLButtonElement>('button', { name: 'Let the download request end' }).click()
    // The story enables its Close button again when its busy state ended.
    await waitFor(() => expect(canvas.getByRole('button', { name: 'Close' })).toBeEnabled())
    await user.keyboard('{Escape}')

    await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull())
    await expect(args.onRequestClose).toHaveBeenCalledTimes(1)
  },
}

export const AClosingByTheBrowserOfABusyMapperReachesTheOwner: Story = {
  args: { isBusy: true },
  play: async ({ canvas, args }) => {
    const mapper = await findMapper(canvas)
    // The browser can close a dialog although the request was refused. A direct call stands in for the browser.
    mapper.close()
    await waitFor(() => expect(args.onRequestClose).toHaveBeenCalledTimes(1))
    await expect(args.onRequestClose).toHaveBeenCalledWith(true)
    await expect(canvas.queryByRole('dialog')).toBeNull()
  },
}

export const CloseOrEscapeWithUnsavedWorkOpensTheDiscardQuestion: Story = {
  // The tick on the file 05 is the unsaved work. The mapper screen decides that the question opens.
  render: renderMapperScreen(
    createMapperAfter(SEASON_FOLDERS_PREVIEW, { kind: 'toggleFile', path: getNumberedPath('05') }),
  ),
  parameters: { layout: 'fullscreen' },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapperWithRows(canvas)
    const closeButton = canvas.getByRole('button', { name: 'Close' })
    closeButton.focus()

    await user.keyboard('{Escape}')

    const question = await findOpenDialog(canvas, 'Discard the mapping?', 'alertdialog')
    await expect(mapper.open).toBe(true)
    await expect(mapper.getAnimations()).toHaveLength(0)
    await expect(MAPPER_SCREEN_CALLBACKS.onClose).not.toHaveBeenCalled()
    await user.click(within(question).getByRole('button', { name: 'Keep editing' }))
    await waitFor(() => expect(question.open).toBe(false))
    await expect(closeButton).toHaveFocus()
    await expect(mapper.open).toBe(true)

    await user.click(closeButton)
    await findOpenDialog(canvas, 'Discard the mapping?', 'alertdialog')
    await user.click(within(question).getByRole('button', { name: 'Discard' }))
    await waitFor(() => expect(MAPPER_SCREEN_CALLBACKS.onClose).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull())
  },
}

export const CtrlOrCmdWithZIsReportedOutsideATextField: Story = {
  args: { hasLinkControls: true },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapper(canvas)
    const pickerButton = canvas.getByRole('button', { name: PICKER_NAME })
    pickerButton.focus()

    await user.keyboard('{Control>}z{/Control}')
    await expect(args.onHistoryShortcut).toHaveBeenLastCalledWith('undo')
    await user.keyboard('{Meta>}z{/Meta}')
    await expect(args.onHistoryShortcut).toHaveBeenCalledTimes(2)
    await expect(args.onHistoryShortcut).toHaveBeenLastCalledWith('undo')
    await user.keyboard('{Control>}{Shift>}z{/Shift}{/Control}')
    await expect(args.onHistoryShortcut).toHaveBeenLastCalledWith('redo')
    await user.keyboard('{Meta>}{Shift>}z{/Shift}{/Meta}')
    await expect(args.onHistoryShortcut).toHaveBeenCalledTimes(4)
    await expect(args.onHistoryShortcut).toHaveBeenLastCalledWith('redo')
    await expect(pickerButton).toHaveFocus()

    // In the code field the keys belong to the typed text.
    const codeField = within(mapper).getByRole('combobox', { name: `Episode code for ${FILE_NAME}` })
    await user.clear(codeField)
    await user.type(codeField, 's2e11')
    await user.keyboard('{Control>}z{/Control}')
    await user.keyboard('{Control>}{Shift>}z{/Shift}{/Control}')
    await expect(args.onHistoryShortcut).toHaveBeenCalledTimes(4)
    await expect(args.onCommitCode).not.toHaveBeenCalled()
    await expect(codeField).toHaveFocus()
  },
}

const STAFF_TALK_NAME = 'Staff talk [1080p].mkv'

export const AfterEveryActionTheFocusIsOnAControlInsideTheMapper: Story = {
  render: renderMapperScreen(createMapperAfter(PREVIEW_WITH_UNMAPPED_FILE)),
  parameters: { layout: 'fullscreen' },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapperWithRows(canvas)
    const expectFocusOn = async (control: HTMLElement) => {
      await waitFor(() => expect(control).toHaveFocus())
      await expect(mapper).toContainElement(control)
    }
    const staffTalk = getRowControls(canvas, STAFF_TALK_NAME)

    await user.click(staffTalk.checkbox)
    await expectFocusOn(staffTalk.checkbox)

    await user.click(getConfirmButton(canvas))
    await expectFocusOn(await findProblemList(canvas))

    await user.click(canvas.getByRole('button', { name: 'Show the file' }))
    await expectFocusOn(staffTalk.codeField)

    // The picker button is still there after the undo, so it keeps the focus.
    await user.tab()
    await expectFocusOn(staffTalk.pickerButton)
    await user.keyboard('{Control>}z{/Control}')
    await expect(staffTalk.checkbox).not.toBeChecked()
    await expectFocusOn(staffTalk.pickerButton)

    // The undo removes the problem list, which has the focus.
    await user.click(staffTalk.checkbox)
    await user.click(getConfirmButton(canvas))
    await expectFocusOn(await findProblemList(canvas))
    await user.keyboard('{Control>}z{/Control}')
    await expect(staffTalk.checkbox).not.toBeChecked()
    await expectFocusOn(staffTalk.checkbox)

    const selectNone = canvas.getByRole('button', { name: 'Select none' })
    await user.click(selectNone)
    await expectFocusOn(selectNone)
    const undo = canvas.getByRole('button', { name: 'Undo' })
    await user.click(undo)
    await expect(undo).toBeDisabled()
    await expectFocusOn(getRowControls(canvas, getNumberedName('08')).checkbox)

    await user.click(staffTalk.pickerButton)
    const picker = await findOpenDialog(canvas, `Choose the episode for ${STAFF_TALK_NAME}`)
    await user.click(within(picker).getByRole('button', { name: 'S01E03, #3, In Sonarr' }))
    await expect(staffTalk.codeField).toHaveValue('S01E03')
    await expectFocusOn(staffTalk.pickerButton)

    // The button 'Keep this one' leaves with its conflict.
    await user.click(getRowControls(canvas, getNumberedName('09v2')).checkbox)
    const rowOf09 = getRowControls(canvas, getNumberedName('09'))
    const keepThisOne = { name: 'Keep this one' }
    await user.click(within(getFileTreeRowByName(canvas, getNumberedName('09'))).getByRole('button', keepThisOne))
    await expectFocusOn(rowOf09.checkbox)

    await user.keyboard('{Escape}')
    const question = await findOpenDialog(canvas, 'Discard the mapping?', 'alertdialog')
    await user.click(within(question).getByRole('button', { name: 'Keep editing' }))
    await expectFocusOn(rowOf09.checkbox)
  },
}

export const TheFocusIsOnTheFirstControlAfterAPreviewLoads: Story = {
  play: async ({ canvas }) => {
    await findMapper(canvas)
    // Before the load the Close button is the only control of the mapper.
    await expect(canvas.getByRole('button', { name: 'Close' })).toHaveFocus()

    // The button is behind the mapper, where only a script click reaches it.
    canvas.getByRole<HTMLButtonElement>('button', { name: 'Let the preview load' }).click()

    await expect(await canvas.findByText('Rows of the preview')).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'First control of the head' })).toHaveFocus()
  },
}

export const TheFocusIsOnTheFirstControlOfAMapperThatOpensWithRows: Story = {
  args: { isOpen: false, hasRows: true },
  play: async ({ canvas, userEvent }) => {
    await openMapper(canvas, await getUser(userEvent))
    await expect(canvas.getByRole('button', { name: 'First control of the head' })).toHaveFocus()
  },
}

export const EscapeWithAnArmedPort: Story = {
  // The mapper shows the lines view. The tick on the file 05 is unsaved work, so a request to close the mapper
  // would open the question.
  render: renderMapperScreen(
    createMapperAfter(
      SEASON_FOLDERS_PREVIEW,
      { kind: 'setView', view: 'lines' },
      { kind: 'toggleFile', path: getNumberedPath('05') },
    ),
  ),
  parameters: { layout: 'fullscreen' },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapperWithRows(canvas)
    const port = getFilePort(canvas, getSeasonOneName(1))
    const row = getFileTreeRowByName(canvas, getSeasonOneName(1))
    const episodeRow = getEpisodeRow(canvas, 'S01E03')
    const expectOnlyThePortDisarmed = async () => {
      await expect(port).toHaveAttribute('aria-pressed', 'false')
      await expectArmedOutline(row, false)
      await expect(canvas.queryByRole('alertdialog', { name: 'Discard the mapping?' })).toBeNull()
      await expect(mapper.open).toBe(true)
      await expect(mapper.getAnimations()).toHaveLength(0)
      await expect(MAPPER_SCREEN_CALLBACKS.onClose).not.toHaveBeenCalled()
    }

    await user.click(port)
    await expectArmedOutline(row, true)
    episodeRow.focus()
    await user.keyboard('{Escape}')

    await expectOnlyThePortDisarmed()
    await expect(episodeRow).toHaveFocus()

    // The focus is in a code field with a typed text, which is an owner of the Escape key too.
    await user.click(port)
    await expect(port).toHaveAttribute('aria-pressed', 'true')
    const { codeField } = getRowControls(canvas, getSeasonOneName(2))
    await user.clear(codeField)
    await user.type(codeField, 's1e9')
    await user.keyboard('{Escape}')

    await expectOnlyThePortDisarmed()
    await expect(codeField).toHaveValue('s1e9')
    await expect(codeField).toHaveFocus()

    await user.keyboard('{Escape}')
    await expect(codeField).toHaveValue('S01E02')
    await expectOnlyThePortDisarmed()
    await user.keyboard('{Escape}')
    await findOpenDialog(canvas, 'Discard the mapping?', 'alertdialog')
    await expect(mapper.open).toBe(true)
  },
}

export const EscapeDuringADragCancelsOnlyTheDrag: Story = {
  // The mapper shows the lines view. The tick on the file 05 is unsaved work, so a request to close the mapper
  // would open the question.
  render: renderMapperScreen(
    createMapperAfter(
      SEASON_FOLDERS_PREVIEW,
      { kind: 'setView', view: 'lines' },
      { kind: 'toggleFile', path: getNumberedPath('05') },
    ),
  ),
  parameters: { layout: 'fullscreen' },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapperWithRows(canvas)
    const armedPort = getFilePort(canvas, getSeasonOneName(1))
    const draggedPort = getFilePort(canvas, getSeasonOneName(2))
    const armedRow = getFileTreeRowByName(canvas, getSeasonOneName(1))
    const { codeField } = getRowControls(canvas, getSeasonOneName(2))
    const rowOfS01E05 = getEpisodeRow(canvas, 'S01E05')
    await user.click(armedPort)
    await expectArmedOutline(armedRow, true)
    const callsBefore = MAPPER_SCREEN_CALLBACKS.onAction.mock.calls.length

    // A drag runs while a port is armed. Its label stands beside the pointer.
    scriptPointer.press(draggedPort)
    scriptPointer.move(getCenter(rowOfS01E05))
    await canvas.findByText('Link to S01E05')

    await user.keyboard('{Escape}')

    await waitFor(() => expect(canvas.queryByText('Link to S01E05')).toBeNull())
    await expect(armedPort).toHaveAttribute('aria-pressed', 'true')
    await expectArmedOutline(armedRow, true)
    await expect(canvas.queryByRole('alertdialog', { name: 'Discard the mapping?' })).toBeNull()
    await expect(mapper.open).toBe(true)
    await expect(MAPPER_SCREEN_CALLBACKS.onClose).not.toHaveBeenCalled()
    scriptPointer.release(getCenter(rowOfS01E05))
    await expect(codeField).toHaveValue('S01E02')
    await expect(MAPPER_SCREEN_CALLBACKS.onAction.mock.calls).toHaveLength(callsBefore)

    await user.keyboard('{Escape}')
    await expect(armedPort).toHaveAttribute('aria-pressed', 'false')
    await expect(mapper.open).toBe(true)
    await user.keyboard('{Escape}')
    await findOpenDialog(canvas, 'Discard the mapping?', 'alertdialog')
  },
}

export const TheReleaseAfterEscapeOnThePortWhereTheDragBeganPressesNothing: Story = {
  render: renderMapperScreen(createMapperAfter(SEASON_FOLDERS_PREVIEW, { kind: 'setView', view: 'lines' })),
  parameters: { layout: 'fullscreen' },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await findMapperWithRows(canvas)
    const port = getFilePort(canvas, getSeasonOneName(2))
    const { x, y } = getCenter(port)
    const callsBefore = MAPPER_SCREEN_CALLBACKS.onAction.mock.calls.length

    scriptPointer.press(port)
    scriptPointer.move({ x: x + 6, y })
    await canvas.findByText('Drop on an episode or a season')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(canvas.queryByText('Drop on an episode or a season')).toBeNull())

    // The button is released on the port where it was pressed. The browser sends a click then.
    scriptPointer.release({ x: x + 6, y })
    port.click()

    await expect(MAPPER_SCREEN_CALLBACKS.onAction.mock.calls).toHaveLength(callsBefore)
    await expect(port).toHaveAttribute('aria-pressed', 'false')

    await user.click(port)
    await expect(port).toHaveAttribute('aria-pressed', 'true')
  },
}

export const EscapeWithAnOpenEpisodePicker: Story = {
  args: { hasLinkControls: true },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapper(canvas)
    const pickerButton = canvas.getByRole('button', { name: PICKER_NAME })
    await user.click(pickerButton)
    await findOpenDialog(canvas, PICKER_NAME)

    await user.keyboard('{Escape}')

    // Only the picker closes.
    await waitFor(() => expect(canvas.queryByRole('dialog', { name: PICKER_NAME })).toBeNull())
    await expect(args.onRequestClose).not.toHaveBeenCalled()
    await expect(mapper.open).toBe(true)
    await expect(mapper).toBeVisible()
    await expect(pickerButton).toHaveFocus()

    // With nothing above the mapper, the key asks the mapper to close.
    await user.keyboard('{Escape}')
    await waitFor(() => expect(args.onRequestClose).toHaveBeenCalledTimes(1))
  },
}

export const EscapeInAChangedCodeField: Story = {
  args: { hasLinkControls: true },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapper(canvas)
    const codeField = within(mapper).getByRole('combobox', { name: `Episode code for ${FILE_NAME}` })
    await user.clear(codeField)
    await user.type(codeField, 's2e11')

    await user.keyboard('{Escape}')

    // Only the text is restored. The typed code was not set, and the mapper stays open.
    await expect(codeField).toHaveValue('S02E08')
    await expect(codeField).toHaveFocus()
    await expect(args.onCommitCode).not.toHaveBeenCalled()
    await expect(args.onRequestClose).not.toHaveBeenCalled()
    await expect(mapper.open).toBe(true)
    await expect(mapper.getAnimations()).toHaveLength(0)

    // The field holds the text of the link again, so the key now asks the mapper to close.
    await user.keyboard('{Escape}')
    await waitFor(() => expect(args.onRequestClose).toHaveBeenCalledTimes(1))
  },
}

export const Below768PxFullScreen: Story = {
  globals: { viewport: { value: 'width767', isRotated: false } },
  play: async ({ canvas }) => {
    const mapper = await findMapper(canvas)
    // The mapper covers exactly the visible area, without a border and without round corners.
    const box = mapper.getBoundingClientRect()
    await expect([box.left, box.top, box.width, box.height]).toEqual([0, 0, window.innerWidth, window.innerHeight])
    await expect(window.innerWidth).toBe(767)
    await expect(getComputedStyle(mapper).borderRadius).toBe('0px')
    const footer = canvas.getByText('Footer of the mapper').getBoundingClientRect()
    await expect(footer.bottom).toBeLessThanOrEqual(box.bottom)
    // The page behind the mapper is taller than the window, and it does not scroll.
    await expect(document.documentElement.scrollHeight).toBeGreaterThan(window.innerHeight)
    await expect(getComputedStyle(document.documentElement).overflowY).toBe('hidden')
    const realUser = await getRealUser()
    if (realUser === undefined) return
    await realUser.keyboard('{End}')
    await realUser.keyboard('{PageDown}')
    await expect(window.scrollY).toBe(0)
  },
}
