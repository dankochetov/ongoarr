import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor, within } from 'storybook/test'
import { applyMapperAction } from '../mapper-actions'
import {
  expectNoProblemList,
  findAnimation,
  findOpenDialog,
  findProblemList,
  findStackWithToast,
  getEpisodeRow,
  getFilePort,
  getFileTreeRowByName,
  getFileTreeRowTexts,
  getFooterFactTexts,
  getRowControls,
  getUser,
  pressBehindTheMapper,
} from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import {
  FOLLOW_SWITCH_NAME,
  LINES_MAPPER,
  MAPPER_SCREEN_META,
  MAPPER_WITH_UNMAPPED_FILE,
  MAPPING_TITLE,
  MapperScreenStory,
  QUESTION,
  REFUSAL_TEXT,
  REMOVED_LINK_TEXT,
  SEASON_FOLDERS_MAPPER,
  STAFF_TALK_NAME,
  expectLinesView,
  expectPickerClosed,
  findMapper,
  getPickerName,
} from '../stories/mapper-screen'
import { UNMAPPED_PATH, getNumberedName, getNumberedPath } from '../stories/preview-fixture'

const meta = {
  ...MAPPER_SCREEN_META,
  title: 'Screens/MapperScreen/KeysAndProblems',
} satisfies Meta<typeof MapperScreenStory>

export default meta
type Story = StoryObj<typeof meta>

export const CloseWithUnsavedWorkAsksTheDiscardQuestion: Story = {
  args: { state: SEASON_FOLDERS_MAPPER },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapper(canvas, MAPPING_TITLE)
    const { checkbox } = getRowControls(canvas, getNumberedName('05'))
    await user.click(checkbox)

    // The Escape key reaches the mapper, because no picker is open and no code field is changed.
    await user.keyboard('{Escape}')

    const question = await findOpenDialog(canvas, QUESTION, 'alertdialog')
    await expect(args.onClose).not.toHaveBeenCalled()
    await expect(mapper.open).toBe(true)
    await user.click(within(question).getByRole('button', { name: 'Keep editing' }))
    await waitFor(() => expect(question.open).toBe(false))
    await expect(checkbox).toHaveFocus()
    await expect(checkbox).toBeChecked()

    await user.click(canvas.getByRole('button', { name: 'Close' }))
    await findOpenDialog(canvas, QUESTION, 'alertdialog')
    await user.click(within(question).getByRole('button', { name: 'Discard' }))

    await waitFor(() => expect(args.onClose).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull())
  },
}

export const EscapeClosesOnlyWhatIsOnTop: Story = {
  args: { state: SEASON_FOLDERS_MAPPER },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapper(canvas, MAPPING_TITLE)
    const { checkbox, codeField, pickerButton } = getRowControls(canvas, getNumberedName('05'))
    // The tick is unsaved work, so a request to close the mapper would open the question.
    await user.click(checkbox)
    const expectNoQuestion = async () => {
      await expect(canvas.queryByRole('alertdialog', { name: QUESTION })).toBeNull()
      await expect(mapper.open).toBe(true)
      await expect(args.onClose).not.toHaveBeenCalled()
    }

    await user.clear(codeField)
    await user.type(codeField, 's2e11')
    await user.keyboard('{Escape}')
    await expect(codeField).toHaveValue('S02E05')
    await expectNoQuestion()

    await user.click(pickerButton)
    await findOpenDialog(canvas, getPickerName(getNumberedName('05')))
    await user.keyboard('{Escape}')
    await expectPickerClosed(canvas, getNumberedName('05'))
    await expectNoQuestion()
    await expect(pickerButton).toHaveFocus()

    // Nothing is on top of the mapper now, so the key asks the mapper to close, and the mapper asks the owner.
    await user.keyboard('{Escape}')
    const question = await findOpenDialog(canvas, QUESTION, 'alertdialog')

    await user.keyboard('{Escape}')
    await waitFor(() => expect(question.open).toBe(false))
    await expectNoQuestion()
    await expect(mapper.getAnimations()).toHaveLength(0)
    await expect(pickerButton).toHaveFocus()
    await expect(checkbox).toBeChecked()
  },
}

export const AfterUndoLinksTicksCountsAndProblemListAgree: Story = {
  args: { state: MAPPER_WITH_UNMAPPED_FILE },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, MAPPING_TITLE)
    const filters = within(canvas.getByRole('group', { name: 'Show files' }))
    const getFilterTexts = () => filters.getAllByRole('button').map((button) => button.textContent)
    const getStateText = (name: string) => getFileTreeRowTexts(canvas, name)[1]
    const secondVersion = getRowControls(canvas, getNumberedName('09v2'))
    const staffTalk = getRowControls(canvas, STAFF_TALK_NAME)
    const confirmButton = canvas.getByRole('button', { name: 'Download 2 episodes, 1 not mapped' })
    const undo = canvas.getByRole('button', { name: 'Undo' })

    // A tick on the second version makes a conflict on S02E09.
    await user.click(secondVersion.checkbox)
    await expect(getFilterTexts()).toEqual(['All25', 'Missing2', 'Not mapped1', 'Conflicts1'])
    await expect(getFooterFactTexts(canvas)).toEqual(['3 files', '4.3 GB with subtitles and fonts', '1 conflict'])
    await user.click(confirmButton)
    await expect(await findProblemList(canvas)).toHaveTextContent('S02E09 has 2 selected files. Keep one of them.')

    await user.click(undo)

    await expect(secondVersion.checkbox).not.toBeChecked()
    await expect(getStateText(getNumberedName('09'))).toBe('Downloads')
    await expect(getStateText(getNumberedName('09v2'))).toBe('Linked, not selected')
    await expect(getFilterTexts()).toEqual(['All25', 'Missing2', 'Not mapped1', 'Conflicts0'])
    await expect(getFooterFactTexts(canvas)).toEqual(['2 files', '2.9 GB with subtitles and fonts'])
    await expectNoProblemList(canvas)

    // A link by hand: the unmapped video gets the missing episode S02E09 and its tick, which makes the conflict again.
    await user.type(staffTalk.codeField, 's2e9{Enter}')
    await expect(staffTalk.checkbox).toBeChecked()
    await expect(getFilterTexts()).toEqual(['All25', 'Missing2', 'Not mapped0', 'Conflicts1'])
    await expect(confirmButton).toHaveAccessibleName('Download 2 episodes')
    await user.click(confirmButton)
    await findProblemList(canvas)

    await user.click(undo)

    await expect(staffTalk.codeField).toHaveValue('')
    await expect(staffTalk.checkbox).not.toBeChecked()
    await expect(getStateText(STAFF_TALK_NAME)).toBe('Not mapped')
    await expect(getFilterTexts()).toEqual(['All25', 'Missing2', 'Not mapped1', 'Conflicts0'])
    await expect(getFooterFactTexts(canvas)).toEqual(['2 files', '2.9 GB with subtitles and fonts'])
    await expect(confirmButton).toHaveAccessibleName('Download 2 episodes, 1 not mapped')
    await expectNoProblemList(canvas)
    await expect(args.onDownload).not.toHaveBeenCalled()
  },
}

export const CtrlZOrCmdZUndoesWhileACheckBoxHasTheFocus: Story = {
  args: { state: SEASON_FOLDERS_MAPPER },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapper(canvas, MAPPING_TITLE)
    const { checkbox } = getRowControls(canvas, getNumberedName('05'))
    const undo = canvas.getByRole('button', { name: 'Undo' })
    await user.click(checkbox)
    await user.keyboard(' ')
    await expect(checkbox).not.toBeChecked()
    await user.keyboard(' ')
    await expect(checkbox).toBeChecked()

    // Three steps are in the history.
    await user.keyboard('{Control>}z{/Control}')
    await expect(checkbox).not.toBeChecked()
    await expect(checkbox).toHaveFocus()
    await user.keyboard('{Control>}z{/Control}')
    await expect(checkbox).toBeChecked()
    await expect(checkbox).toHaveFocus()
    await expect(args.onAction).toHaveBeenLastCalledWith({ kind: 'undo' })

    await user.keyboard('{Control>}{Shift>}z{/Shift}{/Control}')
    await expect(checkbox).not.toBeChecked()
    await user.keyboard('{Control>}{Shift>}z{/Shift}{/Control}')
    await expect(checkbox).toBeChecked()
    await expect(args.onAction).toHaveBeenLastCalledWith({ kind: 'redo' })
    await expect(canvas.getByRole('button', { name: 'Redo' })).toBeDisabled()

    await user.keyboard('{Meta>}z{/Meta}')
    await user.keyboard('{Meta>}z{/Meta}')
    await user.keyboard('{Meta>}z{/Meta}')
    await expect(checkbox).not.toBeChecked()
    await expect(undo).toBeDisabled()
    await expect(checkbox).toHaveFocus()
    await user.keyboard('{Meta>}{Shift>}z{/Shift}{/Meta}')
    await expect(checkbox).toBeChecked()
    await expect(mapper).toContainElement(document.activeElement as HTMLElement)

    // Inside a code field the keys act on the text only, so the tick of the file 05 stays.
    const { codeField } = getRowControls(canvas, getNumberedName('06'))
    await user.clear(codeField)
    await user.type(codeField, 's2e7')
    await user.keyboard('{Control>}z{/Control}')
    await user.keyboard('{Meta>}z{/Meta}')
    await expect(checkbox).toBeChecked()
    await expect(undo).toBeEnabled()
    await expect(codeField).toHaveFocus()
  },
}

export const CtrlZOrCmdZUndoesWhileTheFollowSwitchHasTheFocus: Story = {
  args: { state: SEASON_FOLDERS_MAPPER },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, MAPPING_TITLE)
    const { checkbox } = getRowControls(canvas, getNumberedName('05'))
    const followSwitch = canvas.getByRole('switch', { name: FOLLOW_SWITCH_NAME })
    await user.click(checkbox)
    await expect(checkbox).toBeChecked()
    await user.click(followSwitch)
    await expect(followSwitch).not.toBeChecked()
    await expect(followSwitch).toHaveFocus()

    // The tick of the file 05 is the one step of the history. The switch is no step, so it stays off.
    await user.keyboard('{Control>}z{/Control}')
    await expect(checkbox).not.toBeChecked()
    await expect(args.onAction).toHaveBeenLastCalledWith({ kind: 'undo' })
    await expect(followSwitch).not.toBeChecked()
    await expect(followSwitch).toHaveFocus()
    await expect(canvas.getByRole('button', { name: 'Undo' })).toBeDisabled()

    await user.keyboard('{Control>}{Shift>}z{/Shift}{/Control}')
    await expect(checkbox).toBeChecked()
    await expect(args.onAction).toHaveBeenLastCalledWith({ kind: 'redo' })

    await user.keyboard('{Meta>}z{/Meta}')
    await expect(checkbox).not.toBeChecked()
    await user.keyboard('{Meta>}{Shift>}z{/Shift}{/Meta}')
    await expect(checkbox).toBeChecked()
    await expect(followSwitch).not.toBeChecked()

    // The focus never left the switch, so the Space key still toggles it.
    await expect(followSwitch).toHaveFocus()
    await user.keyboard(' ')
    await expect(followSwitch).toBeChecked()
  },
}

export const CtrlZUndoesWhileNoControlOfTheRowsHasTheFocus: Story = {
  args: { state: SEASON_FOLDERS_MAPPER },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapper(canvas, MAPPING_TITLE)
    const fileOf05 = getRowControls(canvas, getNumberedName('05'))
    await user.click(fileOf05.checkbox)
    await expect(fileOf05.checkbox).toBeChecked()

    // The name of a file is no control, so a click on it takes the focus from the check box.
    await user.click(canvas.getByText(getNumberedName('05')))
    await expect(fileOf05.checkbox).not.toHaveFocus()
    await user.keyboard('{Control>}z{/Control}')
    await expect(fileOf05.checkbox).not.toBeChecked()
    await user.keyboard('{Control>}{Shift>}z{/Shift}{/Control}')
    await expect(fileOf05.checkbox).toBeChecked()

    // A toast is drawn beside the content of the mapper, and the keys work with the focus on its button too.
    const fileOf08 = getRowControls(canvas, getNumberedName('08'))
    await user.clear(fileOf08.codeField)
    await user.keyboard('{Enter}')
    const stack = await findStackWithToast(mapper, REMOVED_LINK_TEXT)
    // The story must not depend on the time of the toast.
    findAnimation(stack, 'toast-timer')!.pause()
    canvas.getByRole('button', { name: /^Download \d+ episodes?/ }).focus()
    await user.tab()
    await expect(within(stack).getByRole('button', { name: 'Undo' })).toHaveFocus()
    await user.keyboard('{Control>}z{/Control}')
    await expect(fileOf08.codeField).toHaveValue('S02E08')
    await expect(fileOf05.checkbox).toBeChecked()
  },
}

export const TheUndoKeysChangeNothingInABusyMapper: Story = {
  args: { state: SEASON_FOLDERS_MAPPER },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, MAPPING_TITLE)
    const { checkbox } = getRowControls(canvas, getNumberedName('05'))
    await user.click(checkbox)
    await user.click(canvas.getByRole('button', { name: 'Download 3 episodes' }))
    const confirmButton = await canvas.findByRole('button', { name: 'Starting' })
    await expect(confirmButton).toHaveFocus()

    await user.keyboard('{Control>}z{/Control}')

    await expect(checkbox).toBeChecked()
    await expect(confirmButton).toHaveFocus()

    pressBehindTheMapper(canvas, 'Let the download be refused')
    await canvas.findByText(REFUSAL_TEXT)
    await user.keyboard('{Control>}z{/Control}')
    await expect(checkbox).not.toBeChecked()
  },
}

export const TheArrowKeysMoveInEachColumnOfTheLinesView: Story = {
  args: { state: LINES_MAPPER },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, MAPPING_TITLE)
    await expectLinesView(canvas)
    const [nameOf08, nameOf09] = [getNumberedName('08'), getNumberedName('09')]

    getRowControls(canvas, nameOf08).checkbox.focus()
    await user.keyboard('{ArrowDown}')
    await expect(getRowControls(canvas, nameOf09).checkbox).toHaveFocus()
    getFilePort(canvas, nameOf09).focus()
    await user.keyboard('{ArrowUp}')
    await expect(getFilePort(canvas, nameOf08)).toHaveFocus()

    getEpisodeRow(canvas, 'S02E08').focus()
    await user.keyboard('{ArrowDown}')
    await expect(getEpisodeRow(canvas, 'S02E09')).toHaveFocus()
    await user.keyboard('{ArrowUp}{ArrowUp}')
    await expect(getEpisodeRow(canvas, 'S02E07')).toHaveFocus()
  },
}

export const ATickedUnmappedVideoBlocksTheDownloadUntilItIsLinkedOrUnticked: Story = {
  args: { state: MAPPER_WITH_UNMAPPED_FILE },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, MAPPING_TITLE)
    const { checkbox, codeField } = getRowControls(canvas, STAFF_TALK_NAME)
    const confirmButton = canvas.getByRole('button', { name: 'Download 2 episodes, 1 not mapped' })

    await user.click(checkbox)
    await expect(checkbox).toBeChecked()
    await expect(getFileTreeRowTexts(canvas, STAFF_TALK_NAME)[1]).toBe('Not mapped')
    await expect(getFooterFactTexts(canvas)[0]).toBe('3 files')

    await user.click(confirmButton)

    const list = await findProblemList(canvas)
    await expect(list).toHaveFocus()
    await expect(list).toHaveTextContent(
      `${STAFF_TALK_NAME} is selected and has no episode. Link it to an episode or clear its tick.`,
    )
    await expect(args.onDownload).not.toHaveBeenCalled()
    await expect(confirmButton).not.toHaveAttribute('aria-busy')

    await user.click(checkbox)
    await expectNoProblemList(canvas)

    // The file 08 loses its tick, so no ticked file has the missing episode S02E08.
    await user.click(getRowControls(canvas, getNumberedName('08')).checkbox)
    await user.click(checkbox)
    await user.click(confirmButton)
    await user.click(within(await findProblemList(canvas)).getByRole('button', { name: 'Show the file' }))
    await expect(codeField).toHaveFocus()

    await user.type(codeField, 's2e8{Enter}')
    await expect(codeField).toHaveValue('S02E08')
    await expect(checkbox).toBeChecked()
    await expectNoProblemList(canvas)
    await expect(args.onDownload).not.toHaveBeenCalled()
    await expect(confirmButton).toHaveAccessibleName('Download 2 episodes')

    await user.click(confirmButton)

    await expect(args.onDownload).toHaveBeenCalledTimes(1)
    await expect(args.onDownload).toHaveBeenCalledWith(
      expect.objectContaining({
        files: expect.arrayContaining([
          { path: UNMAPPED_PATH, code: 'S02E08', isSelected: true, isMadeByHand: true },
          { path: getNumberedPath('08'), code: 'S02E08', isSelected: false, isMadeByHand: false },
          { path: getNumberedPath('09'), code: 'S02E09', isSelected: true, isMadeByHand: false },
        ]),
      }),
    )
  },
}

/**
 * The second version of the file 09 is ticked, so the episode S02E09 has two ticked files. The filter is set
 * after the tick, so the mapper opens without the toast of the tick.
 */
const MAPPER_WITH_A_CONFLICT = [
  { kind: 'toggleFile', path: getNumberedPath('09v2') } as const,
  { kind: 'setFilter', filter: 'all' } as const,
].reduce(applyMapperAction, SEASON_FOLDERS_MAPPER)

export const AConflictStopsTheDownloadAsOneProblemForItsEpisode: Story = {
  args: { state: MAPPER_WITH_A_CONFLICT },
  play: async ({ canvas, userEvent, args, globals }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, MAPPING_TITLE)

    for (const name of [getNumberedName('09'), getNumberedName('09v2')]) {
      await expect(getFileTreeRowTexts(canvas, name)[1]).toBe('Conflict')
    }
    await expect(canvas.getByRole('button', { name: 'Conflicts 1' })).toBeVisible()
    await expect(getFooterFactTexts(canvas)).toEqual(['3 files', '4.3 GB with subtitles and fonts', '1 conflict'])
    const conflictCount = canvas.getAllByRole('definition').at(-1)!
    if (globals.theme === 'dark') await expect(getComputedStyle(conflictCount).color).toBe(DARK_COLORS.missing)

    await user.click(canvas.getByRole('button', { name: 'Download 2 episodes' }))

    const list = await findProblemList(canvas)
    await expect(within(list).getAllByRole('listitem')).toHaveLength(1)
    await expect(list).toHaveTextContent('S02E09 has 2 selected files. Keep one of them.')
    await expect(args.onDownload).not.toHaveBeenCalled()

    // 'Show the file' shows the first file of the conflict in name order.
    await user.click(within(list).getByRole('button', { name: 'Show the file' }))
    const rowOf09 = getRowControls(canvas, getNumberedName('09'))
    await expect(rowOf09.codeField).toHaveFocus()

    const row = within(getFileTreeRowByName(canvas, getNumberedName('09')))
    await user.click(row.getByRole('button', { name: 'Keep this one' }))
    await expectNoProblemList(canvas)
    await user.click(canvas.getByRole('button', { name: 'Download 2 episodes' }))
    await expect(args.onDownload).toHaveBeenCalledTimes(1)
  },
}

export const AWrongCodeStopsTheDownload: Story = {
  args: { state: SEASON_FOLDERS_MAPPER },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, MAPPING_TITLE)
    const { codeField } = getRowControls(canvas, getNumberedName('06'))
    await user.clear(codeField)
    await user.type(codeField, 'episode 6{Enter}')
    await expect(codeField).toBeInvalid()
    const confirmButton = canvas.getByRole('button', { name: 'Download 2 episodes' })

    await user.click(confirmButton)

    const list = await findProblemList(canvas)
    await expect(list).toHaveTextContent(
      `${getNumberedName('06')}: This is no episode code. Write a code such as S02E09, S02E09-E10 or S01E20-S02E01.`,
    )
    await expect(args.onDownload).not.toHaveBeenCalled()

    await user.click(within(list).getByRole('button', { name: 'Show the file' }))
    await expect(codeField).toHaveFocus()
    await user.keyboard('{Escape}')
    await expect(codeField).toHaveValue('S02E06')
    await expectNoProblemList(canvas)
    await expect(args.onClose).not.toHaveBeenCalled()

    await user.click(confirmButton)
    await expect(args.onDownload).toHaveBeenCalledTimes(1)
  },
}

export const OneFileAndOneEpisodeAreSingular: Story = {
  play: async ({ canvas, userEvent }) => {
    await findMapper(canvas, MAPPING_TITLE)
    await expect(getFooterFactTexts(canvas)).toEqual(['1 file', '1.5 GB with subtitles and fonts'])
    await expect(canvas.getByRole('button', { name: 'Download 1 episode' })).toBeVisible()

    await (await getUser(userEvent)).click(getRowControls(canvas, 'Moonlit Harbor - S01E05.mkv').checkbox)

    // The second file brings its subtitle file with it.
    await expect(getFooterFactTexts(canvas)).toEqual(['2 files', '2.9 GB with subtitles and fonts'])
    await expect(canvas.getByRole('button', { name: 'Download 2 episodes' })).toBeVisible()
  },
}

/**
 * A mapper that shows every kind of control of the list view: a conflict with 'Keep this one', a wrong code,
 * a ticked unmapped video and the problem list for the three of them.
 */
const MAPPER_WITH_EVERY_CONTROL = [
  { kind: 'toggleFile', path: UNMAPPED_PATH } as const,
  { kind: 'toggleFile', path: getNumberedPath('09v2') } as const,
  { kind: 'setCode', path: getNumberedPath('07'), text: 'episode 8' } as const,
  { kind: 'showProblems' } as const,
].reduce(applyMapperAction, MAPPER_WITH_UNMAPPED_FILE)

type PlayContext = Parameters<NonNullable<Story['play']>>[0]

/** No control inside the dialog is a target of less than 24 by 24 px. The target of a check box is its label. */
async function expectNoSmallTarget(dialog: HTMLElement, leastCount: number) {
  const controls = within(dialog)
  const targets = [
    ...controls.getAllByRole('button'),
    ...controls.queryAllByRole('link'),
    ...controls.queryAllByRole('combobox'),
    ...controls.queryAllByRole<HTMLInputElement>('checkbox').map((checkbox) => checkbox.labels![0]!),
  ]
  const smallTargets = targets.filter((target) => {
    const box = target.getBoundingClientRect()
    return box.width < 24 || box.height < 24
  })
  await expect(targets.length).toBeGreaterThanOrEqual(leastCount)
  await expect(smallTargets.map((target) => target.getAttribute('aria-label') ?? target.textContent)).toEqual([])
}

async function expectNoSmallTargetInTheListView({ canvas, userEvent }: Pick<PlayContext, 'canvas' | 'userEvent'>) {
  const user = await getUser(userEvent)
  const mapper = await findMapper(canvas, MAPPING_TITLE)
  await user.click(canvas.getByRole('button', { name: 'Expand Extras' }))
  await user.click(canvas.getByRole('button', { name: 'Expand Fonts' }))
  const list = await findProblemList(canvas, '3 problems stop the download')
  await expect(within(list).getAllByRole('button', { name: 'Show the file' })).toHaveLength(3)
  await expect(canvas.getAllByRole('button', { name: 'Keep this one' })).toHaveLength(2)
  // The tree alone has a check box, a code field and a picker button for each of its 25 videos.
  await expectNoSmallTarget(mapper, 75)

  await user.keyboard('{Escape}')
  await expectNoSmallTarget(await findOpenDialog(canvas, QUESTION, 'alertdialog'), 2)
}

export const NoSmallTargetInTheListViewWithEveryControl: Story = {
  args: { state: MAPPER_WITH_EVERY_CONTROL },
  play: expectNoSmallTargetInTheListView,
}

export const NoSmallTargetInTheNarrowList: Story = {
  args: { state: MAPPER_WITH_EVERY_CONTROL },
  globals: { viewport: { value: 'width320', isRotated: false } },
  play: expectNoSmallTargetInTheListView,
}
