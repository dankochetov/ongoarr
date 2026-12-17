import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, waitFor, within } from 'storybook/test'
import type { MapperAction } from '../mapper-actions'
import {
  expectNotCovered,
  findOpenDialog,
  getFileTreeRows,
  getRealUser,
  getRowControls,
  getUser,
  pressBehindTheMapper,
} from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import {
  MAPPER_SCREEN_CALLBACKS,
  createMapperAfter,
  findMapperWithRows,
  getConfirmButton,
  renderMapperScreen,
} from '../stories/mapper-screen'
import { SEASON_FOLDERS_PREVIEW, getNumberedName, getNumberedPath } from '../stories/preview-fixture'
import { DiscardMappingConfirm } from './DiscardMappingConfirm'

const QUESTION = 'Discard the mapping?'
const WARNING = 'Your changes to the links and to the selected files will be lost.'
const TICK_ON_FILE_05: MapperAction = { kind: 'toggleFile', path: getNumberedPath('05') }
/** The history of this mapper holds one step that can be undone. */
const MAPPER_WITH_A_TICK = createMapperAfter(SEASON_FOLDERS_PREVIEW, TICK_ON_FILE_05)

const meta = {
  title: 'Composites/DiscardMappingConfirm',
  component: DiscardMappingConfirm,
  args: { isOpen: true, onAnswer: fn(), onEnd: fn() },
  // Without a render function of its own, a story shows the question above the mapper that asks it.
  render: renderMapperScreen(MAPPER_WITH_A_TICK),
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'width1440', isRotated: false } },
  beforeEach: async () => {
    // The real pointer rests where the story before left it, and a row under the pointer has another background.
    await (await getRealUser())?.unhover(document.body)
  },
} satisfies Meta<typeof DiscardMappingConfirm>

export default meta
type Story = StoryObj<typeof meta>

const findQuestion = (canvas: StoryCanvas) => findOpenDialog(canvas, QUESTION, 'alertdialog')

async function expectNoQuestion(canvas: StoryCanvas) {
  await waitFor(() => expect(canvas.queryByRole('alertdialog', { name: QUESTION })).toBeNull())
}

/**
 * A direct call stands in for the browser, which can close a dialog by itself. The browser sends the close event
 * in a later task, and the page learns of the closing only then. A person cannot press a key before that task.
 */
async function closeLikeTheBrowser(dialog: HTMLDialogElement) {
  const closeEvent = new Promise((resolve) => dialog.addEventListener('close', resolve, { once: true }))
  dialog.close()
  await closeEvent
}

function getButton(question: HTMLElement, name: 'Discard' | 'Keep editing'): HTMLElement {
  return within(question).getByRole('button', { name })
}

export const TheButtonsAndEscapeReportTheAnswer: Story = {
  // The question alone. No mapper holds its state, so it stays open after an answer.
  render: (args) => <DiscardMappingConfirm {...args} />,
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const question = await findQuestion(canvas)

    await user.click(getButton(question, 'Keep editing'))
    await user.keyboard('{Escape}')
    await user.click(getButton(question, 'Discard'))

    await expect(args.onAnswer.mock.calls).toEqual([['keepEditing'], ['keepEditing'], ['discard']])
    await expect(question.open).toBe(true)
    await expect(args.onEnd).not.toHaveBeenCalled()
  },
}

export const NotOpenWhileTheMapperHasNoUnsavedWork: Story = {
  // The one step of the history is undone, so no step is left to undo. A filter is no unsaved work.
  render: renderMapperScreen(
    createMapperAfter(
      SEASON_FOLDERS_PREVIEW,
      TICK_ON_FILE_05,
      { kind: 'undo' },
      { kind: 'setFilter', filter: 'missing' },
    ),
  ),
  play: async ({ canvas, userEvent }) => {
    await findMapperWithRows(canvas)
    await expect(canvas.getByRole('button', { name: 'Redo' })).toBeEnabled()

    await (await getUser(userEvent)).click(canvas.getByRole('button', { name: 'Close' }))

    await expect(MAPPER_SCREEN_CALLBACKS.onClose).toHaveBeenCalledTimes(1)
    await expect(canvas.queryByRole('alertdialog', { name: QUESTION })).toBeNull()
    await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull())
  },
}

export const NotOpenAfterTheBrowserClosedTheMapper: Story = {
  play: async ({ canvas }) => {
    const mapper = await findMapperWithRows(canvas)
    // The browser can close the mapper after a refused request. The mapper is gone from the screen then, so no
    // answer could keep it.
    await closeLikeTheBrowser(mapper)

    await waitFor(() => expect(MAPPER_SCREEN_CALLBACKS.onClose).toHaveBeenCalledTimes(1))
    await expect(canvas.queryByRole('dialog')).toBeNull()
    await expect(canvas.queryByRole('alertdialog')).toBeNull()
  },
}

export const NotOpenForTheNextMapperAfterTheBrowserClosedTheMapperUnderIt: Story = {
  play: async ({ canvas, userEvent }) => {
    const mapper = await findMapperWithRows(canvas)
    await (await getUser(userEvent)).click(canvas.getByRole('button', { name: 'Close' }))
    await findQuestion(canvas)

    await closeLikeTheBrowser(mapper)
    await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull())

    pressBehindTheMapper(canvas, 'Drop another file')
    await findOpenDialog(canvas, 'Which series is this?')
    await expect(canvas.queryByRole('alertdialog', { name: QUESTION })).toBeNull()
  },
}

export const OpenAfterCloseOrEscapeWithUnsavedWork: Story = {
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapperWithRows(canvas)

    await user.click(canvas.getByRole('button', { name: 'Close' }))

    const question = await findQuestion(canvas)
    await expect(within(question).getByRole('heading', { name: QUESTION })).toBeVisible()
    await expect(
      within(question).getByText(WARNING),
    ).toBeVisible()
    await expect(within(question).getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Keep editing',
      'Discard',
    ])
    // An Enter or a Space right after the question opened keeps the mapping.
    await expect(getButton(question, 'Keep editing')).toHaveFocus()
    const box = question.getBoundingClientRect()
    const mapperBox = mapper.getBoundingClientRect()
    await expect(box.width).toBe(420)
    await expect(box.left + box.width / 2).toBe(mapperBox.left + mapperBox.width / 2)
    await expect(box.top).toBeGreaterThan(mapperBox.top)
    await expect(box.bottom).toBeLessThan(mapperBox.bottom)
    await expectNotCovered(getButton(question, 'Discard'))
    await expect(mapper.open).toBe(true)
    await expect(MAPPER_SCREEN_CALLBACKS.onClose).not.toHaveBeenCalled()

    await user.click(getButton(question, 'Keep editing'))
    await expectNoQuestion(canvas)
    await user.keyboard('{Escape}')
    await findQuestion(canvas)
    await expect(mapper.open).toBe(true)
    await expect(MAPPER_SCREEN_CALLBACKS.onClose).not.toHaveBeenCalled()
  },
}

export const TheQuestionIsAnAlertThatReadsItsWarning: Story = {
  play: async ({ canvas, userEvent }) => {
    await findMapperWithRows(canvas)

    await (await getUser(userEvent)).click(canvas.getByRole('button', { name: 'Close' }))

    // A screen reader reads the warning together with the name when the focus lands on 'Keep editing'.
    const question = await canvas.findByRole('alertdialog', { name: QUESTION, description: WARNING })
    await expect(getButton(question, 'Keep editing')).toHaveFocus()
  },
}

export const TheBrowserCanCloseTheQuestionLikeKeepEditing: Story = {
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapperWithRows(canvas)
    await user.click(canvas.getByRole('button', { name: 'Close' }))

    await closeLikeTheBrowser(await findQuestion(canvas))

    await expectNoQuestion(canvas)
    await expect(mapper.open).toBe(true)
    await expect(getRowControls(canvas, getNumberedName('05')).checkbox).toBeChecked()
    // The question can open again for the same mapper.
    await user.click(canvas.getByRole('button', { name: 'Close' }))
    await findQuestion(canvas)
    await expect(MAPPER_SCREEN_CALLBACKS.onClose).not.toHaveBeenCalled()
  },
}

export const AfterTheBrowserClosedTheQuestionTheFocusIsBackOnTheControlThatOpenedIt: Story = {
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await findMapperWithRows(canvas)
    const closeButton = canvas.getByRole('button', { name: 'Close' })
    await user.click(closeButton)

    await closeLikeTheBrowser(await findQuestion(canvas))

    await expectNoQuestion(canvas)
    await expect(closeButton).toHaveFocus()
    await user.keyboard('{Escape}')
    await findQuestion(canvas)
    await expect(MAPPER_SCREEN_CALLBACKS.onClose).not.toHaveBeenCalled()
  },
}

export const AWrongCodeInAFieldIsUnsavedWork: Story = {
  // The history of this mapper is empty.
  render: renderMapperScreen(
    createMapperAfter(SEASON_FOLDERS_PREVIEW, { kind: 'setCode', path: getNumberedPath('07'), text: 'episode 8' }),
  ),
  play: async ({ canvas, userEvent }) => {
    await findMapperWithRows(canvas)
    await expect(canvas.getByRole('button', { name: 'Undo' })).toBeDisabled()

    await (await getUser(userEvent)).click(canvas.getByRole('button', { name: 'Close' }))

    await findQuestion(canvas)
    await expect(MAPPER_SCREEN_CALLBACKS.onClose).not.toHaveBeenCalled()
  },
}

export const KeepEditingClosesTheQuestionAndReturnsTheFocus: Story = {
  render: renderMapperScreen(createMapperAfter(SEASON_FOLDERS_PREVIEW)),
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapperWithRows(canvas)
    // The tick is the unsaved work, and its check box has the focus.
    const { checkbox } = getRowControls(canvas, getNumberedName('05'))
    await user.click(checkbox)
    await user.keyboard('{Escape}')
    const question = await findQuestion(canvas)

    await user.click(getButton(question, 'Keep editing'))

    await expectNoQuestion(canvas)
    await expect(checkbox).toHaveFocus()
    await expect(checkbox).toBeChecked()
    await expect(mapper.open).toBe(true)
    await expect(mapper.getAnimations()).toHaveLength(0)
    await expect(MAPPER_SCREEN_CALLBACKS.onClose).not.toHaveBeenCalled()
  },
}

export const DiscardClosesTheMapperAndDropsTheMapping: Story = {
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await findMapperWithRows(canvas)
    await user.click(canvas.getByRole('button', { name: 'Close' }))
    const question = await findQuestion(canvas)

    await user.click(getButton(question, 'Discard'))

    await waitFor(() => expect(MAPPER_SCREEN_CALLBACKS.onClose).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull())
    // The next mapper starts from the answer of its preview, without the tick on the file 05.
    pressBehindTheMapper(canvas, 'Drop another file')
    await user.click(await canvas.findByRole('button', { name: 'Moonlit Harbor' }))
    pressBehindTheMapper(canvas, 'Let the preview load')
    await canvas.findByRole('region', { name: 'Torrent' })
    await expect(canvas.getByRole('button', { name: 'Undo' })).toBeDisabled()
    await expect(canvas.queryByRole('alertdialog', { name: QUESTION })).toBeNull()
  },
}

export const EscapeClosesOnlyTheQuestion: Story = {
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapperWithRows(canvas)
    const closeButton = canvas.getByRole('button', { name: 'Close' })
    await user.click(closeButton)
    await findQuestion(canvas)

    await user.keyboard('{Escape}')

    await expectNoQuestion(canvas)
    await expect(mapper.open).toBe(true)
    await expect(mapper.getAnimations()).toHaveLength(0)
    await expect(MAPPER_SCREEN_CALLBACKS.onClose).not.toHaveBeenCalled()
    await expect(closeButton).toHaveFocus()
    await expect(getRowControls(canvas, getNumberedName('05')).checkbox).toBeChecked()
  },
}

export const OpenWhenANewPreviewOpensOverAMapperWithUnsavedWork: Story = {
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await findMapperWithRows(canvas)
    // The button stands in for a .torrent file that is dropped on the page.
    const dropAnotherFile = () => pressBehindTheMapper(canvas, 'Drop another file')

    dropAnotherFile()

    const question = await findQuestion(canvas)
    await expect(getFileTreeRows(canvas).length).toBeGreaterThan(0)
    await user.click(getButton(question, 'Keep editing'))
    await expectNoQuestion(canvas)
    await expect(getRowControls(canvas, getNumberedName('05')).checkbox).toBeChecked()
    await expect(canvas.getByRole('button', { name: 'Undo' })).toBeEnabled()

    dropAnotherFile()
    await user.click(getButton(await findQuestion(canvas), 'Discard'))

    await expect(await canvas.findByRole('heading', { name: 'Which series is this?' })).toBeVisible()
    await expectNoQuestion(canvas)
    await expect(canvas.queryByRole('region', { name: 'Torrent' })).toBeNull()
    await waitFor(() => expect(canvas.getByRole('button', { name: 'Amber Tide' })).toHaveFocus())
    await expect(MAPPER_SCREEN_CALLBACKS.onClose).not.toHaveBeenCalled()
  },
}

export const TheWaitingPreviewOpensWhenTheMapperUnderTheQuestionCloses: Story = {
  play: async ({ canvas }) => {
    const firstMapper = await findMapperWithRows(canvas)
    // The next mapper has this button too, and a closing question returns the focus to the control that had it.
    canvas.getByRole('button', { name: 'Close' }).focus()
    pressBehindTheMapper(canvas, 'Drop another file')
    await findQuestion(canvas)

    await closeLikeTheBrowser(firstMapper)

    // The first mapper is gone, so no unsaved work is left that the question could keep.
    const mapper = await findOpenDialog(canvas, 'Which series is this?')
    await expectNoQuestion(canvas)
    await expect(canvas.queryByRole('region', { name: 'Torrent' })).toBeNull()
    await expect(within(mapper).getByRole('button', { name: 'Amber Tide' })).toHaveFocus()
  },
}

export const OverABusyMapperTheNewPreviewAsksOnlyAfterARefusedRequest: Story = {
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await findMapperWithRows(canvas)
    await user.click(getConfirmButton(canvas))

    pressBehindTheMapper(canvas, 'Drop another file')

    // A question would open with the next draw of the page.
    await new Promise(requestAnimationFrame)
    await expect(canvas.queryByRole('alertdialog', { name: QUESTION })).toBeNull()
    await expect(canvas.getByRole('button', { name: 'Starting' })).toBeVisible()

    // The refused request leaves the tick on the file 05 in the mapper, and the dropped file still waits.
    pressBehindTheMapper(canvas, 'Let the download be refused')
    const question = await findQuestion(canvas)
    await user.click(getButton(question, 'Discard'))
    await expect(await canvas.findByRole('heading', { name: 'Which series is this?' })).toBeVisible()
    await waitFor(() => expect(canvas.getByRole('button', { name: 'Amber Tide' })).toHaveFocus())
  },
}

export const OverABusyMapperTheNewPreviewOpensWhenTheDownloadStarts: Story = {
  play: async ({ canvas, userEvent }) => {
    await findMapperWithRows(canvas)
    await (await getUser(userEvent)).click(getConfirmButton(canvas))
    pressBehindTheMapper(canvas, 'Drop another file')
    // The page draws one time, so the download starts over a mapper that already holds the dropped file.
    await new Promise(requestAnimationFrame)

    pressBehindTheMapper(canvas, 'Let the download start')

    const mapper = await findOpenDialog(canvas, 'Which series is this?')
    await expect(canvas.queryByRole('alertdialog', { name: QUESTION })).toBeNull()
    await expect(canvas.queryByRole('region', { name: 'Torrent' })).toBeNull()
    await waitFor(() => expect(within(mapper).getByRole('button', { name: 'Amber Tide' })).toHaveFocus())
  },
}

export const OpenForChangeSeriesWithUnsavedWork: Story = {
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await findMapperWithRows(canvas)
    const changeSeries = canvas.getByRole('button', { name: 'Change series' })

    await user.click(changeSeries)

    const question = await findQuestion(canvas)
    await expect(MAPPER_SCREEN_CALLBACKS.onChangeSeries).not.toHaveBeenCalled()
    await user.click(getButton(question, 'Keep editing'))
    await expectNoQuestion(canvas)
    await expect(changeSeries).toHaveFocus()
    await expect(canvas.getByRole('region', { name: 'Torrent' })).toBeVisible()

    await user.click(changeSeries)
    await user.click(getButton(await findQuestion(canvas), 'Discard'))

    // The series picker opens after the question has closed, so its first button can take the focus.
    await waitFor(() => expect(MAPPER_SCREEN_CALLBACKS.onChangeSeries).toHaveBeenCalledTimes(1))
    await expect(await canvas.findByRole('heading', { name: 'Which series is this?' })).toBeVisible()
    await expectNoQuestion(canvas)
    await waitFor(() => expect(canvas.getByRole('button', { name: 'Amber Tide' })).toHaveFocus())
    await expect(MAPPER_SCREEN_CALLBACKS.onClose).not.toHaveBeenCalled()
  },
}
