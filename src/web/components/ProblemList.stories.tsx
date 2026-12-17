import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, within } from 'storybook/test'
import { findTorrentFile } from '../dropped-files'
import type { MapperAction } from '../mapper-actions'
import {
  expectFocusRing,
  expectNoProblemList,
  expectNotCovered,
  findAnimation,
  findProblemList,
  finishAnimationsNamed,
  getRealUser,
  getRowControls,
  getUser,
} from '../stories/assertions'
import {
  MAPPER_SCREEN_CALLBACKS,
  createMapperAfter,
  findMapperWithRows,
  getConfirmButton,
  renderMapperScreen,
} from '../stories/mapper-screen'
import {
  NESTED_UNMAPPED_PATH,
  PREVIEW_WITH_NESTED_UNMAPPED_FILE,
  PREVIEW_WITH_UNMAPPED_FILE,
  UNMAPPED_PATH,
  getNumberedName,
  getNumberedPath,
} from '../stories/preview-fixture'
import { ProblemList } from './ProblemList'

const STAFF_TALK_NAME = 'Staff talk [1080p].mkv'
const RECAP_NAME = 'Moonlit Harbor - Recap [1080p].mkv'
const NO_LINK_TEXT = `${STAFF_TALK_NAME} is selected and has no episode. Link it to an episode or clear its tick.`
const CONFLICT_TEXT = 'S02E09 has 2 selected files. Keep one of them.'
const WRONG_CODE_TEXT =
  'Moonlit Harbor - 07 [1080p].mkv: This is no episode code. ' +
  'Write a code such as S02E09, S02E09-E10 or S01E20-S02E01.'

const TICK_ON_UNMAPPED_FILE: MapperAction = { kind: 'toggleFile', path: UNMAPPED_PATH }
// The second version shares the episode S02E09 with its ticked first version.
const TICK_ON_SECOND_VERSION: MapperAction = { kind: 'toggleFile', path: getNumberedPath('09v2') }
const WRONG_CODE: MapperAction = { kind: 'setCode', path: getNumberedPath('07'), text: 'episode 8' }

/** The problem list that a press on the confirm button gives after the actions. */
function getProblemsAfter(...actions: MapperAction[]) {
  const { step } = createMapperAfter(PREVIEW_WITH_UNMAPPED_FILE, ...actions, { kind: 'showProblems' })
  return step.kind === 'loaded' ? step.mapping.problems : []
}

const meta = {
  title: 'Composites/ProblemList',
  component: ProblemList,
  args: { problems: getProblemsAfter(TICK_ON_UNMAPPED_FILE), onShowFile: fn() },
  globals: { viewport: { value: 'width1440', isRotated: false } },
  beforeEach: async () => {
    // The real pointer rests where the story before left it, and a row under the pointer has another background.
    await (await getRealUser())?.unhover(document.body)
  },
} satisfies Meta<typeof ProblemList>

export default meta
type Story = StoryObj<typeof meta>

/** The button 'Show the file' of the line that starts with the name of the file or with the code of the episode. */
function getShowFileButton(list: HTMLElement, nameInLine: string): HTMLElement {
  const line = within(list).getAllByRole('listitem').find((item) => item.textContent.startsWith(nameInLine))!
  return within(line).getByRole('button', { name: 'Show the file' })
}

export const NotRenderedWithoutAProblem: Story = {
  args: { problems: [] },
  play: async ({ canvas, canvasElement }) => {
    await expectNoProblemList(canvas)
    await expect(canvasElement).toBeEmptyDOMElement()
  },
}

export const OneProblem: Story = {
  play: async ({ canvas }) => {
    const list = await findProblemList(canvas)
    await expect(within(list).getAllByRole('listitem')).toHaveLength(1)
  },
}

export const SeveralProblems: Story = {
  args: { problems: getProblemsAfter(TICK_ON_UNMAPPED_FILE, TICK_ON_SECOND_VERSION, WRONG_CODE) },
  play: async ({ canvas }) => {
    const list = await findProblemList(canvas, '3 problems stop the download')
    const lines = within(list).getAllByRole('listitem')
    await expect(lines).toHaveLength(3)
    await expect(lines[0]).toHaveTextContent(NO_LINK_TEXT)
    await expect(lines[1]).toHaveTextContent(CONFLICT_TEXT)
    await expect(lines[2]).toHaveTextContent(WRONG_CODE_TEXT)
  },
}

export const ATickedFileWithoutALink: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const list = await findProblemList(canvas)
    await expect(within(list).getByText(NO_LINK_TEXT)).toBeVisible()

    await (await getUser(userEvent)).click(getShowFileButton(list, STAFF_TALK_NAME))

    await expect(args.onShowFile).toHaveBeenCalledWith(UNMAPPED_PATH)
  },
}

export const OneEpisodeWithTwoTickedFilesIsOneProblem: Story = {
  args: { problems: getProblemsAfter(TICK_ON_SECOND_VERSION) },
  play: async ({ canvas, userEvent, args }) => {
    // The two files of the conflict give one line, for their episode.
    const list = await findProblemList(canvas)
    await expect(within(list).getAllByRole('listitem')).toHaveLength(1)
    await expect(within(list).getByText(CONFLICT_TEXT)).toBeVisible()

    await (await getUser(userEvent)).click(getShowFileButton(list, 'S02E09'))

    // In name order the file 09 stands before the file 09v2.
    await expect(args.onShowFile).toHaveBeenCalledTimes(1)
    await expect(args.onShowFile).toHaveBeenCalledWith(getNumberedPath('09'))
  },
}

export const AWrongCodeInAField: Story = {
  args: { problems: getProblemsAfter(WRONG_CODE) },
  play: async ({ canvas, userEvent, args }) => {
    const list = await findProblemList(canvas)
    await expect(within(list).getByText(WRONG_CODE_TEXT)).toBeVisible()

    await (await getUser(userEvent)).click(getShowFileButton(list, getNumberedName('07')))

    await expect(args.onShowFile).toHaveBeenCalledWith(getNumberedPath('07'))
  },
}

export const EachProblemHasTheButtonShowTheFile: Story = {
  args: { problems: getProblemsAfter(TICK_ON_UNMAPPED_FILE, TICK_ON_SECOND_VERSION, WRONG_CODE) },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const list = await findProblemList(canvas, '3 problems stop the download')
    const buttons = within(list).getAllByRole('button', { name: 'Show the file' })
    await expect(buttons).toHaveLength(3)

    for (const button of buttons) {
      const box = button.getBoundingClientRect()
      await expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(24)
      await user.click(button)
    }

    await expect(args.onShowFile).toHaveBeenNthCalledWith(1, UNMAPPED_PATH)
    await expect(args.onShowFile).toHaveBeenNthCalledWith(2, getNumberedPath('09'))
    await expect(args.onShowFile).toHaveBeenNthCalledWith(3, getNumberedPath('07'))
  },
}

export const InABusyMapperTheButtonsAreDisabled: Story = {
  args: { problems: getProblemsAfter(TICK_ON_UNMAPPED_FILE, TICK_ON_SECOND_VERSION), isDisabled: true },
  play: async ({ canvas, userEvent, args }) => {
    const list = await findProblemList(canvas, '2 problems stop the download')
    const buttons = within(list).getAllByRole('button', { name: 'Show the file' })
    await expect(buttons).toHaveLength(2)

    for (const button of buttons) {
      await expect(button).toBeDisabled()
      await userEvent.click(button)
    }

    await expect(args.onShowFile).not.toHaveBeenCalled()
  },
}

const SCREEN = { parameters: { layout: 'fullscreen' } }

export const ShowTheFileShowsTheRowAndPutsTheFocusOnItsCodeField: Story = {
  ...SCREEN,
  // Two unmapped videos are ticked: one is the last row of the tree, and one stands in a collapsed folder.
  // The filter 'Missing' shows neither of them.
  render: renderMapperScreen(
    createMapperAfter(
      PREVIEW_WITH_NESTED_UNMAPPED_FILE,
      TICK_ON_UNMAPPED_FILE,
      { kind: 'toggleFile', path: NESTED_UNMAPPED_PATH },
      { kind: 'setFilter', filter: 'missing' },
    ),
  ),
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await findMapperWithRows(canvas)
    await expect(canvas.getByRole('button', { name: 'Missing 2', pressed: true })).toBeVisible()
    await expect(canvas.queryByText(STAFF_TALK_NAME)).toBeNull()
    await user.click(getConfirmButton(canvas))
    const list = await findProblemList(canvas, '2 problems stop the download')

    await user.click(getShowFileButton(list, STAFF_TALK_NAME))

    await expect(MAPPER_SCREEN_CALLBACKS.onAction).toHaveBeenLastCalledWith({ kind: 'showFile', path: UNMAPPED_PATH })
    // The filter 'All' shows the 24 videos of the fixture and the 2 unmapped videos.
    await expect(canvas.getByRole('button', { name: 'All 26', pressed: true })).toBeVisible()
    const staffTalk = getRowControls(canvas, STAFF_TALK_NAME)
    await expect(staffTalk.codeField).toHaveFocus()
    // The row is the last of 31 rows, and the list has scrolled to it.
    const rows = within(canvas.getByRole('region', { name: 'Torrent' })).getByRole('list')
    await expect(rows.scrollTop).toBeGreaterThan(0)
    await expectNotCovered(staffTalk.codeField)
    await expectNotCovered(staffTalk.checkbox)
    // The list stays until the owner changes a link or a tick.
    await expect(list).toBeVisible()

    // The folder 'Recaps' inside the folder 'Season 1' is collapsed, so the tree has no row for its file.
    await expect(canvas.getByRole('button', { name: 'Expand Recaps' })).toBeInTheDocument()
    await expect(canvas.queryByText(RECAP_NAME)).toBeNull()

    await user.click(getShowFileButton(list, RECAP_NAME))

    await expect(canvas.getByRole('button', { name: 'Collapse Recaps' })).toBeInTheDocument()
    const recap = getRowControls(canvas, RECAP_NAME)
    await expect(recap.codeField).toHaveFocus()
    await expectNotCovered(recap.codeField)
  },
}

export const ItTakesTheFocusAfterABlockedConfirm: Story = {
  ...SCREEN,
  render: renderMapperScreen(createMapperAfter(PREVIEW_WITH_UNMAPPED_FILE, TICK_ON_UNMAPPED_FILE)),
  play: async ({ canvas, userEvent, globals }) => {
    const user = await getUser(userEvent)
    await findMapperWithRows(canvas)
    const confirmButton = getConfirmButton(canvas)
    await expect(confirmButton).toHaveAccessibleName('Download 2 episodes, 1 not mapped')

    await user.click(confirmButton)

    const list = await findProblemList(canvas)
    await expect(list).toHaveFocus()
    await expect(within(list).getByText(NO_LINK_TEXT)).toBeVisible()
    await expect(MAPPER_SCREEN_CALLBACKS.onDownload).not.toHaveBeenCalled()
    await expect(MAPPER_SCREEN_CALLBACKS.onAction).toHaveBeenLastCalledWith({ kind: 'showProblems' })
    await expect(confirmButton).not.toHaveAttribute('aria-busy')

    await user.tab()
    await expect(within(list).getByRole('button', { name: 'Show the file' })).toHaveFocus()
    await user.tab()
    await expect(canvas.getByRole('switch', { name: 'Add as a source for Moonlit Harbor' })).toHaveFocus()
    // The switch is on, so the priority field of the new source stands between the switch and the confirm button.
    await user.tab()
    await expect(canvas.getByRole('spinbutton', { name: 'Priority of the new source' })).toHaveFocus()
    await user.tab()
    await expect(confirmButton).toHaveFocus()

    await user.keyboard('{Enter}')
    await expectFocusRing(list, globals.theme)
    await expect(MAPPER_SCREEN_CALLBACKS.onDownload).not.toHaveBeenCalled()
  },
}

export const ItGoesAwayAfterAChangeOfLinksOrSelection: Story = {
  ...SCREEN,
  render: renderMapperScreen(createMapperAfter(PREVIEW_WITH_UNMAPPED_FILE, TICK_ON_UNMAPPED_FILE)),
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await findMapperWithRows(canvas)
    const confirmButton = getConfirmButton(canvas)
    const { checkbox, codeField } = getRowControls(canvas, STAFF_TALK_NAME)
    const showProblem = async () => {
      await user.click(confirmButton)
      await findProblemList(canvas)
    }

    await showProblem()
    await user.click(checkbox)
    await expectNoProblemList(canvas)
    await user.click(checkbox)
    await expect(checkbox).toBeChecked()
    await expectNoProblemList(canvas)

    // A running job covers S02E07, so the linked file gets no tick.
    await showProblem()
    await user.type(codeField, 's2e7{Enter}')
    await expect(codeField).toHaveValue('S02E07')
    await expectNoProblemList(canvas)

    const undo = canvas.getByRole('button', { name: 'Undo' })
    await user.click(undo)
    await expect(codeField).toHaveValue('')
    await expect(checkbox).toBeChecked()
    await showProblem()
    await user.click(undo)
    await expect(checkbox).not.toBeChecked()
    await expectNoProblemList(canvas)

    const redo = canvas.getByRole('button', { name: 'Redo' })
    await user.click(redo)
    await expect(checkbox).toBeChecked()
    await showProblem()
    await user.click(redo)
    await expect(codeField).toHaveValue('S02E07')
    await expectNoProblemList(canvas)
    await expect(MAPPER_SCREEN_CALLBACKS.onDownload).not.toHaveBeenCalled()
  },
}

export const ItStandsAboveTheFooter: Story = {
  ...SCREEN,
  render: renderMapperScreen(
    createMapperAfter(PREVIEW_WITH_UNMAPPED_FILE, TICK_ON_UNMAPPED_FILE, TICK_ON_SECOND_VERSION, WRONG_CODE),
    // On the page a drop of two files opens the mapper with this toast.
    [{ id: 1, ...findTorrentFile(['Moonlit Harbor S01.torrent', 'notes.txt'])!.toast! }],
  ),
  play: async ({ canvas, userEvent }) => {
    const mapper = await findMapperWithRows(canvas)
    const stack = await within(mapper).findByRole('status', { name: 'Messages' })
    // The story must not depend on the time of the toast.
    findAnimation(stack, 'toast-timer')!.pause()
    await (await getUser(userEvent)).click(getConfirmButton(canvas))
    const list = await findProblemList(canvas, '3 problems stop the download')

    const box = list.getBoundingClientRect()
    const rowsBottom = canvas.getByRole('region', { name: 'Torrent' }).getBoundingClientRect().bottom
    const factsTop = canvas.getByText('with subtitles and fonts').getBoundingClientRect().top
    await expect(box.top).toBeGreaterThanOrEqual(rowsBottom)
    await expect(box.bottom).toBeLessThanOrEqual(factsTop)
    const mapperBox = mapper.getBoundingClientRect()
    // The mapper has a border of 1 px, and the list has the side margin of 24 px that the footer has as padding.
    await expect([box.left, box.right]).toEqual([mapperBox.left + 25, mapperBox.right - 25])

    // The toast of the page stands lower than the list, so the whole list can be read while the toast shows.
    finishAnimationsNamed('toast-enter')
    await expect(within(stack).getByText(/^Previewing Moonlit Harbor S01\.torrent\./)).toBeVisible()
    await expect(stack.getBoundingClientRect().top).toBeGreaterThanOrEqual(box.bottom)
    await expectNotCovered(within(list).getByText('3 problems stop the download'))
    for (const button of within(list).getAllByRole('button', { name: 'Show the file' })) await expectNotCovered(button)
  },
}
