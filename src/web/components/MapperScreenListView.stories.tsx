import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor, within } from 'storybook/test'
import { applyMapperAction } from '../mapper-actions'
import {
  expectFileTreeRows,
  expectNotCovered,
  findAnimation,
  findOpenDialog,
  findStackWithToast,
  getFileTreeRowByName,
  getRowControls,
  getTimerDuration,
  getUser,
  pressBehindTheMapper,
} from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import {
  LOADING_TEXT,
  MAPPER_SCREEN_META,
  MAPPER_WITH_UNMAPPED_FILE,
  MAPPER_WITH_UNMAPPED_FOLDER,
  MAPPING_TITLE,
  MapperScreenStory,
  RANGE_CONTROL_NAME,
  REMOVED_LINK_TEXT,
  SEASON_FOLDERS_MAPPER,
  SEASON_TWO_LINE,
  STAFF_TALK_NAME,
  expectFillsTheWindow,
  expectPickerClosed,
  findMapper,
  getCountingLinks,
  getNumberingControl,
  getNumberingSelect,
  getPickerName,
  getTree,
} from '../stories/mapper-screen'
import {
  TOP_FOLDER,
  createCountingPreview,
  createLoadedMapper,
  getCountingName,
  getNumberedName,
  getNumberedPath,
} from '../stories/preview-fixture'

const meta = {
  ...MAPPER_SCREEN_META,
  title: 'Screens/MapperScreen/ListView',
} satisfies Meta<typeof MapperScreenStory>

export default meta
type Story = StoryObj<typeof meta>

export const NarrowListLoaded: Story = {
  args: { state: SEASON_FOLDERS_MAPPER },
  globals: { viewport: { value: 'width767', isRotated: false } },
  play: async ({ canvas }) => {
    const mapper = await findMapper(canvas, MAPPING_TITLE)
    // The mapper covers exactly the visible area, and the page behind it does not scroll.
    await expectFillsTheWindow(mapper)
    await expect(mapper.scrollWidth).toBe(767)
    await expect(getComputedStyle(document.documentElement).overflowY).toBe('hidden')

    // The list is the only view: the mapper has no switch between views and no episodes column.
    await expect(canvas.getByRole('group', { name: 'Show files' })).toBeVisible()
    await expect(canvas.queryByRole('button', { name: /^(Lines|List)$/ })).toBeNull()
    const columnHeads = canvas.getAllByRole('heading', { level: 3 })
    await expect(columnHeads.map((heading) => heading.textContent)).toEqual(['Torrent'])
    const list = within(getTree(canvas)).getByRole('list')
    await expect(list.scrollWidth).toBe(list.clientWidth)

    // The numbering control is the first row of the tools bar, at the full width between the paddings of 16 px.
    const numberingControl = getNumberingControl(canvas).getBoundingClientRect()
    await expect([numberingControl.left, numberingControl.width]).toEqual([16, 735])
    const numberingLine = canvas.getByText(SEASON_TWO_LINE).getBoundingClientRect()
    await expect(numberingControl.bottom).toBeLessThanOrEqual(numberingLine.top)
    const filters = canvas.getByRole('group', { name: 'Show files' }).getBoundingClientRect()
    await expect(numberingLine.bottom).toBeLessThanOrEqual(filters.top)
    await expect(getNumberingSelect(canvas)).toHaveDisplayValue('Automatic')

    // Each video row keeps the check box, the code field and the picker button.
    const controls = getRowControls(canvas, getNumberedName('08'))
    for (const control of Object.values(controls)) {
      await expect(control).toBeVisible()
      await expect(control.getBoundingClientRect().right).toBeLessThanOrEqual(767)
    }
    await expect(within(getTree(canvas)).getAllByRole('combobox')).toHaveLength(23)
    await expect(canvas.getAllByRole('button', { name: /^Choose the episode for / })).toHaveLength(23)
    // The code stands one time in the row, in the code field.
    await expect(controls.codeField).toHaveValue('S02E08')
    await expect(getFileTreeRowByName(canvas, getNumberedName('08'))).not.toHaveTextContent(/S\d+E\d+/)
    // A file is indented deeper than its folder.
    const getLeft = (name: string) => within(getTree(canvas)).getByText(name).getBoundingClientRect().left
    await expect(getLeft(getNumberedName('08')) - getLeft(TOP_FOLDER)).toBe(12)
  },
}

export const NarrowListWithAnOpenEpisodePicker: Story = {
  args: { state: SEASON_FOLDERS_MAPPER },
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapper(canvas, MAPPING_TITLE)
    const { checkbox, codeField, pickerButton } = getRowControls(canvas, getNumberedName('07'))

    await user.click(pickerButton)

    const picker = await findOpenDialog(canvas, getPickerName(getNumberedName('07')))
    const box = picker.getBoundingClientRect()
    await expect([box.left, box.width]).toEqual([16, 343])
    // The focus starts on the current episode of the file.
    await expect(within(picker).getByRole('button', { name: 'S02E07, #19, Downloading' })).toHaveFocus()

    // Escape closes only the picker, and the focus is back on the button that opened it.
    await user.keyboard('{Escape}')
    await expectPickerClosed(canvas, getNumberedName('07'))
    await expect(args.onClose).not.toHaveBeenCalled()
    await expect(mapper.open).toBe(true)
    await expect(pickerButton).toHaveFocus()

    // The picker works with the keyboard alone.
    await user.keyboard('{Enter}')
    await findOpenDialog(canvas, getPickerName(getNumberedName('07')))
    await user.keyboard('{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}')
    await expect(within(picker).getByRole('button', { name: 'S02E11, #23, Not aired yet' })).toHaveFocus()
    await user.keyboard('{Enter}')

    // The pick closes the picker and links the file.
    await expectPickerClosed(canvas, getNumberedName('07'))
    const episode = { seasonNumber: 2, episodeNumber: 11, code: 'S02E11', status: 'upcoming', absoluteNumber: 23 }
    await expect(args.onAction).toHaveBeenLastCalledWith({ kind: 'linkFile', path: getNumberedPath('07'), episode })
    await expect(codeField).toHaveValue('S02E11')
    await expect(checkbox).toBeChecked()
    await expect(within(getFileTreeRowByName(canvas, getNumberedName('07'))).getByText('Not aired yet')).toBeVisible()
    await expect(pickerButton).toHaveFocus()
    // The warning names the episode that has not aired, and it has the time of a toast in the bad tone.
    const warning = 'S02E11 has not aired yet. Check that the file holds this episode.'
    await expect(getTimerDuration(await findStackWithToast(mapper, warning))).toBe(8000)
  },
}

export const NarrowListWithTickedUnmappedFilesAndTheRangeControl: Story = {
  args: { state: MAPPER_WITH_UNMAPPED_FOLDER },
  globals: { viewport: { value: 'width767', isRotated: false } },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapper(canvas, MAPPING_TITLE)
    await expectFillsTheWindow(mapper)
    // No file is ticked, so the tools bar has no range control. Sonarr has every linked episode.
    await expect(canvas.queryByRole('group', { name: RANGE_CONTROL_NAME })).toBeNull()
    await expect(canvas.getByRole('note')).toBeVisible()

    // The filter comes first, so that the tick on the folder takes only its four unmapped files.
    await user.click(canvas.getByRole('button', { name: 'Not mapped 5' }))
    await user.click(canvas.getByRole('checkbox', { name: 'Select the videos in Season 2' }))
    const control = within(canvas.getByRole('group', { name: RANGE_CONTROL_NAME }))
    const pickerButton = control.getByRole('button', { name: 'Choose the episode to map from, now S02E08' })
    const mapButton = control.getByRole('button', { name: 'Map 4 files' })
    for (const button of [pickerButton, mapButton]) {
      await expectNotCovered(button)
      await expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(767)
    }

    // Escape closes only the picker, and the focus is back on the button that opened it.
    const expectPickerClosed = () =>
      waitFor(() => expect(canvas.queryByRole('dialog', { name: 'Map from episode' })).toBeNull())
    await user.click(pickerButton)
    await findOpenDialog(canvas, 'Map from episode')
    await user.keyboard('{Escape}')
    await expectPickerClosed()
    await expect(args.onClose).not.toHaveBeenCalled()
    await expect(mapper.open).toBe(true)
    await expect(pickerButton).toHaveFocus()

    await user.click(pickerButton)
    const picker = await findOpenDialog(canvas, 'Map from episode')
    await user.click(within(picker).getByRole('button', { name: 'S02E09, #21, Missing' }))
    await expectPickerClosed()
    await expect(pickerButton).toHaveFocus()
    await expect(pickerButton).toHaveTextContent(/^S02E09#21$/)
    await user.click(mapButton)

    const target = { seasonNumber: 2, episodeNumber: 9, code: 'S02E09', status: 'missing', absoluteNumber: 21 }
    await expect(args.onAction).toHaveBeenLastCalledWith({ kind: 'mapSelectedFiles', target })
    // The four files have links now, so the filter shows them no longer. The button keeps the focus.
    await expect(canvas.getByRole('button', { name: 'Not mapped 1' })).toBeVisible()
    await expect(mapButton).toHaveFocus()
    const stack = await findStackWithToast(
      mapper,
      'Mapped 4 files by number. The first is 13 on S02E09, and the last is 16 on S02E12. ' +
        'S02E10, S02E11, S02E12 have not aired yet. Check that the files hold these episodes.',
    )
    await expectNotCovered(within(stack).getByRole('button', { name: 'Map in name order' }))
    await expect(getTimerDuration(stack)).toBe(5000)
    // S02E09 is missing, so the mapping now holds an episode that Sonarr is missing.
    await expect(canvas.queryByRole('note')).toBeNull()

    await user.click(canvas.getByRole('button', { name: 'All 18' }))
    await user.click(canvas.getByRole('button', { name: 'Expand Season 2' }))
    for (const [numberText, code] of [
      ['13', 'S02E09'],
      ['14', 'S02E10'],
      ['15', 'S02E11'],
      ['16', 'S02E12'],
    ] as const) {
      const { checkbox, codeField } = getRowControls(canvas, getNumberedName(numberText))
      await expect(codeField).toHaveValue(code)
      await expect(checkbox).toBeChecked()
    }
  },
}

export const TheFocusMovesToTheChangedRowWhenTheRangeControlGoesAway: Story = {
  args: { state: MAPPER_WITH_UNMAPPED_FOLDER },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, MAPPING_TITLE)
    await user.click(canvas.getByRole('button', { name: 'Expand Season 2' }))
    await user.click(canvas.getByRole('checkbox', { name: 'Select the videos in Season 2' }))
    const control = within(canvas.getByRole('group', { name: RANGE_CONTROL_NAME }))
    await user.click(control.getByRole('button', { name: /^Choose the episode to map from/ }))
    const picker = await findOpenDialog(canvas, 'Map from episode')
    await user.click(within(picker).getByRole('button', { name: 'S01E11, #11, In Sonarr' }))
    await waitFor(() => expect(canvas.queryByRole('dialog', { name: 'Map from episode' })).toBeNull())

    await user.click(control.getByRole('button', { name: 'Map 4 files' }))

    // Sonarr has the four episodes, so the files lose their ticks, and the control goes away with its button.
    // The focus goes to the first row that the action changed and not to the page body.
    await expect(canvas.queryByRole('group', { name: RANGE_CONTROL_NAME })).toBeNull()
    const { checkbox, codeField } = getRowControls(canvas, getNumberedName('13'))
    await expect(codeField).toHaveValue('S01E11')
    await expect(checkbox).not.toBeChecked()
    await expect(checkbox).toHaveFocus()
  },
}

export const ThePickerOfTheRangeControlClosesWhenTheDownloadRequestStarts: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const mapper = await findMapper(canvas, MAPPING_TITLE)
    // The file of S01E06 is ticked, so the tools bar has the range control.
    const control = within(canvas.getByRole('group', { name: RANGE_CONTROL_NAME }))
    await (await getUser(userEvent)).click(control.getByRole('button', { name: /^Choose the episode to map from/ }))
    const picker = await findOpenDialog(canvas, 'Map from episode')

    // The confirm button is behind the picker, where only a script click reaches it.
    pressBehindTheMapper(canvas, 'Download 1 episode')

    await waitFor(() => expect(picker.open).toBe(false))
    await expect(args.onDownload).toHaveBeenCalledTimes(1)
    await expect(args.onAction).not.toHaveBeenCalled()
    // The closed picker is a part of the mapper, so the focus must also be outside the picker.
    await waitFor(async () => {
      await expect(mapper).toContainElement(document.activeElement as HTMLElement)
      await expect(picker).not.toContainElement(document.activeElement as HTMLElement)
    })

    // The picker stays closed when the mapper can be used again.
    pressBehindTheMapper(canvas, 'Let the download be refused')
    await waitFor(() => expect(canvas.getByRole('button', { name: 'Download 1 episode' })).toBeEnabled())
    await expect(picker.open).toBe(false)
  },
}

export const EveryLinkedFileMappedAgainByARangeActionReportsNumberingUsedOff: Story = {
  // The three files count from 1 again, and the numbering links them to S01E01, S01E02 and S01E03.
  args: { state: createLoadedMapper(createCountingPreview({ kind: 'automatic' })) },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, MAPPING_TITLE)
    await user.click(canvas.getByRole('button', { name: 'Select all linked' }))
    // The picker of the range control starts at S02E08, which is the first missing episode.
    const control = within(canvas.getByRole('group', { name: RANGE_CONTROL_NAME }))
    await user.click(control.getByRole('button', { name: 'Map 3 files' }))
    await expect(getCountingLinks(canvas)).toEqual([
      ['S02E08', true],
      ['S02E09', true],
      ['S02E10', true],
    ])

    await user.click(canvas.getByRole('button', { name: 'Download 3 episodes' }))

    const folder = 'Moonlit Harbor Second Voyage [WEB-DL 1080p]'
    await expect(args.onDownload).toHaveBeenCalledWith({
      seriesId: 101,
      infoHash: 'c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00',
      // The request names the numbering that 'Automatic' found.
      numbering: { kind: 'absolute', startEpisode: { seasonNumber: 1, episodeNumber: 1 }, isChosenByOwner: false },
      isFollowOn: false,
      // The owner made every link by hand, so no link comes through the numbering.
      isNumberingUsed: false,
      files: [
        { path: `${folder}/${getCountingName(1)}`, code: 'S02E08', isSelected: true, isMadeByHand: true },
        { path: `${folder}/${getCountingName(2)}`, code: 'S02E09', isSelected: true, isMadeByHand: true },
        { path: `${folder}/${getCountingName(3)}`, code: 'S02E10', isSelected: true, isMadeByHand: true },
      ],
    })
  },
}

export const EveryLinkedEpisodeAlreadyHasAFile: Story = {
  args: { state: MAPPER_WITH_UNMAPPED_FOLDER },
  play: async ({ canvas }) => {
    await findMapper(canvas, MAPPING_TITLE)
    const notice = canvas.getByRole('note')
    await expect(within(notice).getByText('The mapping holds nothing that Sonarr is missing')).toBeVisible()
    await expect(notice).toHaveTextContent('change the numbering, or select them and map them from another episode.')
    // Nothing is ticked, so the tools bar has no range control.
    for (const checkbox of canvas.getAllByRole('checkbox')) await expect(checkbox).not.toBeChecked()
    await expect(canvas.getByRole('button', { name: 'Missing 0' })).toBeVisible()
    await expect(canvas.queryByRole('group', { name: RANGE_CONTROL_NAME })).toBeNull()

    // The notice stands under the tools bar and above the rows, with 24 px of padding at each side.
    const noticeBox = notice.getBoundingClientRect()
    const treeBox = getTree(canvas).getBoundingClientRect()
    const filtersBox = canvas.getByRole('group', { name: 'Show files' }).getBoundingClientRect()
    await expect(noticeBox.top).toBeGreaterThanOrEqual(filtersBox.bottom)
    await expect(noticeBox.bottom).toBeLessThanOrEqual(treeBox.top)
    await expect([noticeBox.left - treeBox.left, treeBox.right - noticeBox.right]).toEqual([24, 24])
  },
}

export const AToastInsideTheMapperIsVisibleAndItsButtonsWork: Story = {
  args: { state: SEASON_FOLDERS_MAPPER },
  globals: { viewport: { value: 'width767', isRotated: false } },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapper(canvas, MAPPING_TITLE)
    await expectFillsTheWindow(mapper)
    const { checkbox, codeField } = getRowControls(canvas, getNumberedName('08'))

    // An empty code field removes the link and the tick.
    await user.clear(codeField)
    await user.keyboard('{Enter}')
    await expect(checkbox).not.toBeChecked()

    // The toast is drawn inside the layer of the mapper and above its content.
    const stack = await findStackWithToast(mapper, REMOVED_LINK_TEXT)
    await expectNotCovered(within(stack).getByText(REMOVED_LINK_TEXT))
    const undo = within(stack).getByRole('button', { name: 'Undo' })
    await expectNotCovered(undo)
    await expect(getTimerDuration(stack)).toBe(6000)

    await user.click(undo)

    await expect(codeField).toHaveValue('S02E08')
    await expect(checkbox).toBeChecked()
    // The button leaves with the toast, and the focus is back on the control that had it.
    await expect(codeField).toHaveFocus()
    await waitFor(() => expect(within(stack).queryByText(REMOVED_LINK_TEXT)).toBeNull())
  },
}

export const UndoInAToastAfterLaterSteps: Story = {
  args: { state: SEASON_FOLDERS_MAPPER },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapper(canvas, MAPPING_TITLE)
    const fileOf08 = getRowControls(canvas, getNumberedName('08'))
    await user.clear(fileOf08.codeField)
    await user.keyboard('{Enter}')
    const stack = await findStackWithToast(mapper, REMOVED_LINK_TEXT)
    // The later steps of the story take longer than the time of the toast.
    findAnimation(stack, 'toast-timer')!.pause()

    // Two later steps: a tick and a new code.
    const checkboxOf05 = getRowControls(canvas, getNumberedName('05')).checkbox
    await user.click(checkboxOf05)
    const codeFieldOf06 = getRowControls(canvas, getNumberedName('06')).codeField
    await user.clear(codeFieldOf06)
    await user.type(codeFieldOf06, 's2e7{Enter}')
    await expect(codeFieldOf06).toHaveValue('S02E07')
    await expect(checkboxOf05).toBeChecked()

    // The Tab key reaches the toast after the last control of the mapper.
    const lastControl = canvas.getByRole('button', { name: /^Download 2 episodes/ })
    lastControl.focus()
    await user.tab()
    await expect(within(stack).getByRole('button', { name: 'Undo' })).toHaveFocus()
    await user.keyboard('{Enter}')

    // The state before the step of the toast is back: the removed link, and also the two later steps.
    await expect(fileOf08.codeField).toHaveValue('S02E08')
    await expect(fileOf08.checkbox).toBeChecked()
    await expect(codeFieldOf06).toHaveValue('S02E06')
    await expect(checkboxOf05).not.toBeChecked()
    await expect(lastControl).toHaveFocus()
    await waitFor(() => expect(within(stack).queryByText(REMOVED_LINK_TEXT)).toBeNull())
    // The three steps went to the redo steps.
    await expect(canvas.getByRole('button', { name: 'Undo' })).toBeDisabled()
    const redo = canvas.getByRole('button', { name: 'Redo' })
    await user.click(redo)
    await user.click(redo)
    await user.click(redo)
    await expect(fileOf08.codeField).toHaveValue('')
    await expect(codeFieldOf06).toHaveValue('S02E07')
    await expect(checkboxOf05).toBeChecked()
  },
}

export const TheUndoOfAToastChangesNothingInAMapperThatOpenedLater: Story = {
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapper(canvas, MAPPING_TITLE)
    const codeField = getRowControls(canvas, 'Moonlit Harbor - S01E06.mkv').codeField
    await user.clear(codeField)
    await user.keyboard('{Enter}')
    const removedLinkText = 'Removed the link of Moonlit Harbor - S01E06.mkv to S01E06.'
    const stack = await findStackWithToast(mapper, removedLinkText)
    // The steps of the story take longer than the time of the toast.
    findAnimation(stack, 'toast-timer')!.pause()

    // A second mapper opens for another dropped file, and its first step is a tick.
    pressBehindTheMapper(canvas, 'Drop another file')
    // The first mapper holds the removed link, so it asks before it gives way.
    const question = await findOpenDialog(canvas, 'Discard the mapping?', 'alertdialog')
    await user.click(within(question).getByRole('button', { name: 'Discard' }))
    await user.click(await canvas.findByRole('button', { name: 'Moonlit Harbor' }))
    await expect(await canvas.findByText(LOADING_TEXT)).toBeVisible()
    pressBehindTheMapper(canvas, 'Let the preview load')
    await canvas.findByRole('region', { name: 'Torrent' })
    const checkbox = getRowControls(canvas, 'Moonlit Harbor - S01E05.mkv').checkbox
    await user.click(checkbox)
    await expect(checkbox).toBeChecked()

    await user.click(within(stack).getByRole('button', { name: 'Undo' }))

    // The toast belongs to the first mapper, so the step of the second mapper stays.
    await waitFor(() => expect(within(stack).queryByText(removedLinkText)).toBeNull())
    await expect(checkbox).toBeChecked()
    await expect(canvas.getByRole('button', { name: 'Undo' })).toBeEnabled()
  },
}

export const ATypedCodeSetsTheLinkOnEnter: Story = {
  args: { state: SEASON_FOLDERS_MAPPER },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, MAPPING_TITLE)
    const undo = canvas.getByRole('button', { name: 'Undo' })
    // Without a ticked file no new link makes a conflict.
    await user.click(canvas.getByRole('button', { name: 'Select none' }))
    const { codeField } = getRowControls(canvas, getNumberedName('07'))
    const row = getFileTreeRowByName(canvas, getNumberedName('07'))

    // Lower case and numbers without a leading zero, a short second part, and a code across a season end.
    const typedCodes = [
      ['s2e8', 'S02E08', '07, #20'],
      ['s2e9-10', 'S02E09-E10', '07, #21-#22'],
      ['s1e12-s2e1', 'S01E12-S02E01', '07, #12-#13'],
    ]
    for (const [typedText, code, readingText] of typedCodes) {
      await user.clear(codeField)
      await user.type(codeField, `${typedText}{Enter}`)
      await expect(codeField).toHaveValue(code)
      await expect(codeField).toHaveFocus()
      await expect(row).toHaveTextContent(readingText!)
    }

    // Each Enter added one undo step. The press on 'Undo' takes the focus out of the field and adds no step.
    await user.click(undo)
    await expect(codeField).toHaveValue('S02E09-E10')
    await user.click(undo)
    await user.click(undo)
    await expect(codeField).toHaveValue('S02E07')
    // The step of 'Select none' is the last one.
    await expect(getRowControls(canvas, getNumberedName('08')).checkbox).not.toBeChecked()
    await user.click(undo)
    await expect(getRowControls(canvas, getNumberedName('08')).checkbox).toBeChecked()
    await expect(undo).toBeDisabled()
  },
}

export const AClickWithShiftInThePickerAddsASecondEpisode: Story = {
  args: { state: SEASON_FOLDERS_MAPPER },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapper(canvas, MAPPING_TITLE)
    const { codeField, pickerButton } = getRowControls(canvas, getNumberedName('06'))
    const pickWithShift = async (cellName: string) => {
      await user.click(pickerButton)
      const picker = await findOpenDialog(canvas, getPickerName(getNumberedName('06')))
      await user.keyboard('{Shift>}')
      await user.click(within(picker).getByRole('button', { name: cellName }))
      await user.keyboard('{/Shift}')
      await expectPickerClosed(canvas, getNumberedName('06'))
      return picker
    }

    await pickWithShift('S02E07, #19, Downloading')

    const episode = { seasonNumber: 2, episodeNumber: 7, code: 'S02E07', status: 'downloading', absoluteNumber: 19 }
    await expect(args.onAction).toHaveBeenLastCalledWith({ kind: 'addEpisode', path: getNumberedPath('06'), episode })
    await expect(codeField).toHaveValue('S02E06-E07')
    await expect(getFileTreeRowByName(canvas, getNumberedName('06'))).toHaveTextContent('06, #18-#19')
    await expect(pickerButton).toHaveFocus()

    // S02E10 does not follow S02E07, so nothing changes, and a toast in the bad tone says why.
    const picker = await pickWithShift('S02E10, #22, Not aired yet')
    await expect(codeField).toHaveValue('S02E06-E07')
    const refusal =
      'S02E10 was not added, because the episodes of one file must follow each other. ' +
      'Pick an episode next to S02E06-E07.'
    await expect(getTimerDuration(await findStackWithToast(mapper, refusal))).toBe(8000)
    // The refused pick added no undo step: one Undo takes the second episode back and empties the history.
    const undo = canvas.getByRole('button', { name: 'Undo' })
    await user.click(undo)
    await expect(codeField).toHaveValue('S02E06')
    await expect(undo).toBeDisabled()

    // The picker shows every episode of the link as pressed.
    await user.click(canvas.getByRole('button', { name: 'Redo' }))
    await user.click(pickerButton)
    await findOpenDialog(canvas, getPickerName(getNumberedName('06')))
    const pressedCells = within(picker).getAllByRole('button', { pressed: true })
    await expect(pressedCells.map((cell) => cell.getAttribute('aria-label'))).toEqual([
      'S02E06, #18, Downloading',
      'S02E07, #19, Downloading',
    ])
  },
}

export const RemoveTheLinkShowsOnlyForAFileWithALink: Story = {
  args: { state: MAPPER_WITH_UNMAPPED_FILE },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapper(canvas, MAPPING_TITLE)

    await user.click(getRowControls(canvas, STAFF_TALK_NAME).pickerButton)
    const pickerOfUnmappedFile = await findOpenDialog(canvas, getPickerName(STAFF_TALK_NAME))
    await expect(within(pickerOfUnmappedFile).queryByRole('button', { name: 'Remove the link' })).toBeNull()
    // The file has no episode, so the focus starts on the first episode.
    await expect(within(pickerOfUnmappedFile).getByRole('button', { name: 'S01E01, #1, In Sonarr' })).toHaveFocus()
    await user.keyboard('{Escape}')
    await expectPickerClosed(canvas, STAFF_TALK_NAME)

    const { checkbox, codeField, pickerButton } = getRowControls(canvas, getNumberedName('08'))
    await user.click(pickerButton)
    const picker = await findOpenDialog(canvas, getPickerName(getNumberedName('08')))
    await expect(within(picker).getByRole('button', { name: 'S02E08, #20, Missing' })).toHaveFocus()
    await user.click(within(picker).getByRole('button', { name: 'Remove the link' }))

    await expectPickerClosed(canvas, getNumberedName('08'))
    await expect(args.onAction).toHaveBeenLastCalledWith({ kind: 'removeLink', path: getNumberedPath('08') })
    await expect(codeField).toHaveValue('')
    await expect(checkbox).not.toBeChecked()
    const row = within(getFileTreeRowByName(canvas, getNumberedName('08')))
    await expect(row.getByText('link removed by hand')).toBeVisible()
    await expect(pickerButton).toHaveFocus()
    const stack = await findStackWithToast(mapper, REMOVED_LINK_TEXT)
    await expect(within(stack).getByRole('button', { name: 'Undo' })).toBeVisible()
  },
}

export const APickInTheEpisodePickerEndsAWrongCode: Story = {
  args: { state: SEASON_FOLDERS_MAPPER },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, MAPPING_TITLE)
    const { codeField, pickerButton } = getRowControls(canvas, getNumberedName('06'))
    await user.clear(codeField)
    await user.type(codeField, 'episode 6{Enter}')
    await expect(codeField).toBeInvalid()
    await expect(canvas.getByText(/^This is no episode code\./)).toBeVisible()

    await user.click(pickerButton)
    const picker = await findOpenDialog(canvas, getPickerName(getNumberedName('06')))
    await user.click(within(picker).getByRole('button', { name: 'S02E07, #19, Downloading' }))

    // The file got its link in another way, so the typed text and its error are gone.
    await expectPickerClosed(canvas, getNumberedName('06'))
    await expect(codeField).toHaveValue('S02E07')
    await expect(codeField).toBeValid()
    await expect(canvas.queryByText(/^This is no episode code\./)).toBeNull()
  },
}

export const APickOfAnEpisodeThatTheFileAlreadyHasAddsNoUndoStep: Story = {
  args: { state: SEASON_FOLDERS_MAPPER },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, MAPPING_TITLE)
    const { checkbox, codeField, pickerButton } = getRowControls(canvas, getNumberedName('08'))
    const undo = canvas.getByRole('button', { name: 'Undo' })
    await user.click(pickerButton)
    const picker = await findOpenDialog(canvas, getPickerName(getNumberedName('08')))

    // The focus starts on the current episode of the file, and Enter picks it.
    await user.keyboard('{Enter}')

    await expectPickerClosed(canvas, getNumberedName('08'))
    const episode = { seasonNumber: 2, episodeNumber: 8, code: 'S02E08', status: 'missing', absoluteNumber: 20 }
    await expect(args.onAction).toHaveBeenLastCalledWith({ kind: 'linkFile', path: getNumberedPath('08'), episode })
    await expect(codeField).toHaveValue('S02E08')
    await expect(checkbox).toBeChecked()
    await expect(undo).toBeDisabled()
    await expect(pickerButton).toHaveFocus()

    // A click with Shift adds the episode that the file already has, and that changes nothing too.
    await user.click(pickerButton)
    await findOpenDialog(canvas, getPickerName(getNumberedName('08')))
    await user.keyboard('{Shift>}')
    await user.click(within(picker).getByRole('button', { name: 'S02E08, #20, Missing' }))
    await user.keyboard('{/Shift}')
    await expectPickerClosed(canvas, getNumberedName('08'))
    await expect(args.onAction).toHaveBeenLastCalledWith({ kind: 'addEpisode', path: getNumberedPath('08'), episode })
    await expect(codeField).toHaveValue('S02E08')
    await expect(undo).toBeDisabled()
  },
}

export const EscapeInAFieldWithAWrongCodeKeepsTheMapperOpen: Story = {
  args: { state: SEASON_FOLDERS_MAPPER },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapper(canvas, MAPPING_TITLE)
    const { codeField } = getRowControls(canvas, getNumberedName('06'))
    await user.clear(codeField)
    await user.type(codeField, 'episode 6{Enter}')
    await expect(codeField).toBeInvalid()
    // The owner types the code of the current link over the wrong code.
    await user.clear(codeField)
    await user.type(codeField, 'S02E06')

    await user.keyboard('{Escape}')

    // The key ends the wrong code and does not reach the mapper.
    await expect(codeField).toHaveValue('S02E06')
    await expect(codeField).toBeValid()
    await expect(codeField).toHaveFocus()
    await expect(args.onClose).not.toHaveBeenCalled()
    await expect(mapper.open).toBe(true)
  },
}

export const TheFiltersShowTheRowsAndTheCountsOfTheMapperState: Story = {
  args: { state: MAPPER_WITH_UNMAPPED_FILE },
  play: async ({ canvas, userEvent, globals }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapper(canvas, MAPPING_TITLE)
    const filters = within(canvas.getByRole('group', { name: 'Show files' }))
    const getFilterTexts = () => filters.getAllByRole('button').map((button) => button.textContent)
    // The torrent has 29 files, and 25 of them are videos.
    await expect(getFilterTexts()).toEqual(['All25', 'Missing2', 'Not mapped1', 'Conflicts0'])
    const sidecarName = 'Moonlit Harbor - 08 [1080p].eng.ass'
    await expect(canvas.getByText(sidecarName)).toBeInTheDocument()

    await user.click(filters.getByRole('button', { name: 'Not mapped 1' }))
    await expectFileTreeRows(canvas, [
      [0, TOP_FOLDER],
      [1, STAFF_TALK_NAME],
    ])

    // A row that is not a video shows only under 'All'.
    await user.click(filters.getByRole('button', { name: 'Missing 2' }))
    await expectFileTreeRows(canvas, [
      [0, TOP_FOLDER],
      [1, getNumberedName('08')],
      [1, getNumberedName('09')],
    ])
    await expect(canvas.queryByText(sidecarName)).toBeNull()

    await user.click(filters.getByRole('button', { name: 'Conflicts 0' }))
    await expect(canvas.getByText('No file matches this filter.')).toBeVisible()
    await expect(within(getTree(canvas)).queryByRole('listitem')).toBeNull()

    // A tick on the second version makes a conflict with its first version. The toast names the episode and the files.
    await user.click(filters.getByRole('button', { name: 'All 25' }))
    await user.click(getRowControls(canvas, getNumberedName('09v2')).checkbox)
    await findStackWithToast(
      mapper,
      'S02E09 has 2 selected files: Moonlit Harbor - 09 [1080p].mkv, Moonlit Harbor - 09v2 [1080p].mkv. ' +
        'Keep one file for each episode.',
    )
    // The two files are one conflict, because conflicts are counted in episodes.
    const conflicts = filters.getByRole('button', { name: 'Conflicts 1' })
    if (globals.theme === 'dark') {
      await expect(getComputedStyle(within(conflicts).getByText('1')).color).toBe(DARK_COLORS.warning)
    }
    await user.click(conflicts)
    await expectFileTreeRows(canvas, [
      [0, TOP_FOLDER],
      [1, getNumberedName('09')],
      [1, getNumberedName('09v2')],
    ])

    // One press on 'Keep this one' ends the conflict, so the filter shows no row.
    const rowOf09 = within(getFileTreeRowByName(canvas, getNumberedName('09')))
    await user.click(rowOf09.getByRole('button', { name: 'Keep this one' }))
    await expect(getFilterTexts()).toEqual(['All25', 'Missing2', 'Not mapped1', 'Conflicts0'])
    await expect(canvas.getByText('No file matches this filter.')).toBeVisible()
    // The button is gone with its row. The focus is on the first control of the mapper and not on the page body.
    await expect(canvas.getByRole('button', { name: TOP_FOLDER })).toHaveFocus()
  },
}

export const APickUnderTheFilterNotMappedKeepsTheFocusInTheMapper: Story = {
  args: { state: applyMapperAction(MAPPER_WITH_UNMAPPED_FILE, { kind: 'setFilter', filter: 'notMapped' }) },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, MAPPING_TITLE)
    await user.click(getRowControls(canvas, STAFF_TALK_NAME).pickerButton)
    const picker = await findOpenDialog(canvas, getPickerName(STAFF_TALK_NAME))

    await user.click(within(picker).getByRole('button', { name: 'S01E03, #3, In Sonarr' }))

    // The file has a link now, so the filter shows no row, and the button that opened the picker is gone.
    await expectPickerClosed(canvas, STAFF_TALK_NAME)
    await expect(canvas.getByText('No file matches this filter.')).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Not mapped 0' })).toHaveAttribute('aria-pressed', 'true')
    // The focus is on the first control of the mapper and not on the page body.
    await waitFor(() => expect(canvas.getByRole('button', { name: TOP_FOLDER })).toHaveFocus())
  },
}

export const TheFocusMovesToTheChangedRowWhenUndoGetsDisabled: Story = {
  args: { state: SEASON_FOLDERS_MAPPER },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, MAPPING_TITLE)
    // The step clears the ticks of the files 08 and 09, which stand below the visible part of the list.
    await user.click(canvas.getByRole('button', { name: 'Select none' }))
    const undo = canvas.getByRole('button', { name: 'Undo' })
    const checkboxOf08 = getRowControls(canvas, getNumberedName('08')).checkbox

    await user.click(undo)

    // The history is empty again, and a disabled button cannot hold the focus.
    // The focus goes to the first row that the step changed, and the list shows that row.
    await expect(undo).toBeDisabled()
    await expect(checkboxOf08).toBeChecked()
    await expect(checkboxOf08).toHaveFocus()
    await expectNotCovered(checkboxOf08)

    // The same holds for 'Redo' after its last step.
    const redo = canvas.getByRole('button', { name: 'Redo' })
    await user.click(redo)
    await expect(redo).toBeDisabled()
    await expect(checkboxOf08).not.toBeChecked()
    await expect(checkboxOf08).toHaveFocus()

    // Under a filter that shows no changed row, the focus goes to the first control of the mapper.
    await user.click(canvas.getByRole('button', { name: 'Conflicts 0' }))
    await user.click(undo)
    await expect(undo).toBeDisabled()
    await expect(canvas.getByRole('button', { name: TOP_FOLDER })).toHaveFocus()
  },
}
