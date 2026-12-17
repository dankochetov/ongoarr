import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, within } from 'storybook/test'
import {
  expectClosedWithFocusOn,
  expectFileTreeRows,
  expectNoProblemList,
  expectNotCovered,
  findOpenDialog,
  findProblemList,
  getFileTreeRowByName,
  getFileTreeRows,
  getRealUser,
  getRowControls,
  getUser,
} from '../stories/assertions'
import { MapperRowsWithState } from '../stories/MapperRowsWithState'
import {
  createMapperAfter,
  findMapperWithRows,
  getConfirmButton,
  renderMapperScreen,
} from '../stories/mapper-screen'
import {
  PREVIEW_WITH_UNMAPPED_FILE,
  PREVIEW_WITH_UNMAPPED_FOLDER,
  SEASON_FOLDERS_PREVIEW,
  TOP_FOLDER,
  UNMAPPED_PATH,
  createLoadedMapper,
  getNumberedName,
} from '../stories/preview-fixture'
import { MapperListView } from './MapperListView'

const meta = {
  title: 'Composites/MapperListView',
  component: MapperListView,
  args: {
    // The file tree of the fixture with the mapper state behind it, so that an action changes the rows.
    fileTree: (
      <MapperRowsWithState
        state={createLoadedMapper(SEASON_FOLDERS_PREVIEW)}
        hasTools={false}
        onAction={fn()}
        onOpenPicker={fn()}
      />
    ),
  },
  decorators: [(Story) => <div style={{ height: 600 }}>{Story()}</div>],
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'width1440', isRotated: false } },
  beforeEach: async () => {
    // The real pointer rests where the story before left it, and a row under the pointer has another background.
    await (await getRealUser())?.unhover(document.body)
  },
} satisfies Meta<typeof MapperListView>

export default meta
type Story = StoryObj<typeof meta>

export const WideScreenWithACodeFieldAndAPickerButtonInEachVideoRow: Story = {
  play: async ({ canvas }) => {
    const tree = canvas.getByRole('region', { name: 'Torrent' })
    // The file tree is the one column of the view, and it takes the whole width and the whole height.
    await expect(canvas.getAllByRole('region')).toEqual([tree])
    const box = tree.getBoundingClientRect()
    await expect([box.left, box.width, box.height]).toEqual([0, 1440, 600])
    await expect(getFileTreeRows(canvas)).toHaveLength(30)

    // The 23 video rows outside the collapsed folder 'Extras' each have a code field and a picker button.
    await expect(canvas.getAllByRole('combobox')).toHaveLength(23)
    await expect(canvas.getAllByRole('button', { name: /^Choose the episode for / })).toHaveLength(23)
    const { codeField, pickerButton } = getRowControls(canvas, getNumberedName('08'))
    await expect(codeField).toHaveValue('S02E08')
    await expect(pickerButton).toHaveTextContent(/^Choose$/)
    // The code stands one time in the row, in the code field.
    await expect(getFileTreeRowByName(canvas, getNumberedName('08'))).not.toHaveTextContent(/S\d+E\d+/)

    // The rows scroll inside the view.
    const list = canvas.getByRole('list')
    await expect(list.scrollHeight).toBeGreaterThan(list.clientHeight)
    await expect(document.documentElement.scrollHeight).toBe(window.innerHeight)
  },
}

export const NoPortsNoMiddleColumnNoEpisodesColumnAndNoPills: Story = {
  play: async ({ canvas }) => {
    // The head of the file column is the only head, so the view has no episodes column and no middle column.
    await expect(canvas.getAllByRole('heading').map((heading) => heading.textContent)).toEqual(['Torrent'])
    await expect(canvas.queryByText('Sonarr')).toBeNull()
    // A button collapses or expands a folder, or it opens the episode picker of a file. No button is a port.
    for (const button of canvas.getAllByRole('button')) {
      await expect(button).toHaveAccessibleName(/^(Collapse |Expand |Choose the episode for )/)
    }
    await expect(canvas.getAllByRole('button', { name: /^(Collapse|Expand) / })).toHaveLength(4)
    await expect(canvas.queryByRole('button', { name: /linked/ })).toBeNull()
  },
}

export const AFileGetsTwoEpisodesThroughTheCodeFieldInTheNarrowList: Story = {
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const { codeField } = getRowControls(canvas, getNumberedName('06'))
    const row = getFileTreeRowByName(canvas, getNumberedName('06'))
    await expect(row).toHaveTextContent('06, #18')
    // The narrow list has no episodes column and no link lines, so the code field is the way to two episodes.
    await expect(canvas.getAllByRole('heading').map((heading) => heading.textContent)).toEqual(['Torrent'])

    await user.clear(codeField)
    await user.type(codeField, 's2e6-e7{Enter}')

    await expect(codeField).toHaveValue('S02E06-E07')
    // The reading text prints the read number of the name and the absolute numbers of both episodes.
    await expect(row).toHaveTextContent('06, #18-#19')
    await expect(within(row).getByText('Linked, not selected')).toBeVisible()
    await expect(codeField).toHaveFocus()
    // The field of 96 px shows the whole code for two episodes.
    await expect(codeField.scrollWidth).toBeLessThanOrEqual(codeField.clientWidth)
  },
}

export const ThePreviewLoadsAgainAndTheOldRowsStayVisibleWithABusyMark: Story = {
  args: { isLoading: true },
  play: async ({ canvas, userEvent }) => {
    const busyMark = canvas.getByRole('progressbar', { name: 'Loading the preview again' })
    await expect(busyMark).toBeVisible()
    // The progress is not known, so the bar carries no value.
    await expect(busyMark).not.toHaveAttribute('aria-valuenow')
    // The mark lies over the top edge of the view, and the file tree keeps its place and its size.
    const tree = canvas.getByRole('region', { name: 'Torrent' }).getBoundingClientRect()
    await expect([tree.top, tree.height]).toEqual([0, 600])
    await expect(busyMark.getBoundingClientRect().top).toBe(0)

    // The old rows stay visible and in use. They are dimmed, because the new answer can change them.
    await expect(getFileTreeRows(canvas)).toHaveLength(30)
    await expect(getComputedStyle(canvas.getByRole('list')).opacity).toBe('0.6')
    const { checkbox, codeField } = getRowControls(canvas, getNumberedName('07'))
    await expect(codeField).toHaveValue('S02E07')
    await (await getUser(userEvent)).click(checkbox)
    await expect(checkbox).toBeChecked()
  },
}

export const AWholeFolderIsMappedThroughTheRangeControl: Story = {
  // The tools bar of the harness stands above the file tree, so that the story has the filters and the range control.
  args: {
    fileTree: (
      <MapperRowsWithState state={createLoadedMapper(PREVIEW_WITH_UNMAPPED_FOLDER)} onAction={fn()} onOpenPicker={fn()} />
    ),
  },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    // The filter comes first. It shows the four unmapped files of the folder and the one file beside the folder.
    await user.click(canvas.getByRole('button', { name: 'Not mapped 5' }))
    await expectFileTreeRows(canvas, [
      [0, TOP_FOLDER],
      [1, 'Season 2'],
      [1, 'Staff talk [1080p].mkv'],
    ])

    // One tick on the folder, one pick and one press.
    await user.click(canvas.getByRole('checkbox', { name: 'Select the videos in Season 2' }))
    const control = within(canvas.getByRole('group', { name: 'Map the selected files' }))
    const pickerButton = control.getByRole('button', { name: /^Choose the episode to map from/ })
    await user.click(pickerButton)
    const picker = await findOpenDialog(canvas, 'Map from episode')
    await user.click(within(picker).getByRole('button', { name: 'S02E09, #21, Missing' }))
    await expectClosedWithFocusOn(canvas, pickerButton)
    await user.click(control.getByRole('button', { name: 'Map 4 files' }))

    // The four files have links now, so the filter shows only the file that was not ticked.
    await expect(canvas.getByRole('button', { name: 'Not mapped 1' })).toHaveAttribute('aria-pressed', 'true')
    await expectFileTreeRows(canvas, [
      [0, TOP_FOLDER],
      [1, 'Staff talk [1080p].mkv'],
    ])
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

export const Below768PxTheOnlyView: Story = {
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas }) => {
    const tree = canvas.getByRole('region', { name: 'Torrent' })
    const box = tree.getBoundingClientRect()
    await expect([box.left, box.width]).toEqual([0, 375])
    // No row is wider than the list, so the list does not scroll sideways.
    const list = canvas.getByRole('list')
    await expect(list.scrollWidth).toBe(list.clientWidth)
    await expect(canvas.queryByRole('button', { name: /^(Lines|List)$/ })).toBeNull()

    // Each video row keeps the check box, the code field and the picker button.
    const { checkbox, codeField, pickerButton } = getRowControls(canvas, getNumberedName('08'))
    for (const control of [checkbox, codeField, pickerButton]) {
      await expect(control).toBeVisible()
      await expect(control.getBoundingClientRect().right).toBeLessThanOrEqual(375)
    }
    await expect(canvas.getAllByRole('combobox')).toHaveLength(23)
    await expect(getFileTreeRowByName(canvas, getNumberedName('08'))).not.toHaveTextContent(/S\d+E\d+/)
    // A file is indented deeper than its folder.
    const getLeft = (name: string) => canvas.getByText(name).getBoundingClientRect().left
    await expect(getLeft(getNumberedName('08')) - getLeft(TOP_FOLDER)).toBe(12)
  },
}

export const AfterShowTheFileTheFocusIsOnTheCodeFieldOfTheRow: Story = {
  // The unmapped video is ticked, and the filter 'Missing' does not show it.
  render: renderMapperScreen(
    createMapperAfter(
      PREVIEW_WITH_UNMAPPED_FILE,
      { kind: 'toggleFile', path: UNMAPPED_PATH },
      { kind: 'setFilter', filter: 'missing' },
    ),
  ),
  // The window of a phone leaves the least height for the rows above the problem list.
  globals: { viewport: { value: 'height667', isRotated: false } },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapperWithRows(canvas)
    await user.click(getConfirmButton(canvas))
    const list = await findProblemList(canvas)

    await user.click(within(list).getByRole('button', { name: 'Show the file' }))

    // The narrow list has the code field in every video row, so the focus has the same place as on a wide screen.
    const { codeField } = getRowControls(canvas, 'Staff talk [1080p].mkv')
    await expect(codeField).toHaveFocus()
    await expectNotCovered(codeField)
    // The row is higher than the visible part of the list there, and the whole field is in that part.
    // A scroll position is a whole number of pixels, so the field can stand out by a part of one pixel.
    const visibleRows = within(canvas.getByRole('region', { name: 'Torrent' })).getByRole('list')
    const fieldBox = codeField.getBoundingClientRect()
    await expect(fieldBox.top).toBeGreaterThanOrEqual(visibleRows.getBoundingClientRect().top - 1)
    await expect(fieldBox.bottom).toBeLessThanOrEqual(visibleRows.getBoundingClientRect().bottom + 1)
    await expect(canvas.getByRole('button', { name: 'All 25', pressed: true })).toBeVisible()
    await expect(list).toBeVisible()
    // The scroll to the row moves the rows alone, so the head of the mapper keeps its place.
    await expect(mapper.scrollTop).toBe(0)
    await expectNotCovered(canvas.getByRole('button', { name: 'Close' }))
  },
}

export const InALowWindowTheMapperWithAProblemListStaysInsideItsDialog: Story = {
  render: renderMapperScreen(
    createMapperAfter(
      PREVIEW_WITH_UNMAPPED_FILE,
      { kind: 'toggleFile', path: UNMAPPED_PATH },
      { kind: 'setFilter', filter: 'missing' },
    ),
  ),
  // The window is 500 px high. The head, the tools bar, the problem list and the footer take all of that height.
  globals: { viewport: { value: 'height500', isRotated: false } },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapperWithRows(canvas)
    const confirmButton = getConfirmButton(canvas)
    await user.click(confirmButton)
    const list = await findProblemList(canvas)
    const expectInsideTheDialog = async () => {
      await expect(confirmButton.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        mapper.getBoundingClientRect().bottom,
      )
      await expectNotCovered(confirmButton)
      await expect(mapper.scrollTop).toBe(0)
    }
    await expectInsideTheDialog()

    await user.click(within(list).getByRole('button', { name: 'Show the file' }))

    await expect(getRowControls(canvas, 'Staff talk [1080p].mkv').codeField).toHaveFocus()
    await expectInsideTheDialog()
    await expectNotCovered(canvas.getByRole('button', { name: 'Close' }))

    // The link ends the problem. The rows are lower than their head in this window, and they still start with it.
    await user.keyboard('s2e7{Enter}')
    await expectNoProblemList(canvas)
    await expectNotCovered(canvas.getByRole('heading', { name: 'Torrent' }))
  },
}
