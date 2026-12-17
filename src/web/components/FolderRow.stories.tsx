import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, waitFor, within } from 'storybook/test'
import { applyMapperAction } from '../mapper-actions'
import {
  expectArmedOutline,
  getEpisodeRow,
  getFileTreeRowByName,
  getRowControls,
  getUser,
  isChevronTurned,
  queryLinkLineTitles,
} from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import { MapperRowsWithState, createLinesStory } from '../stories/MapperRowsWithState'
import { DARK_COLORS } from '../stories/dark-colors'
import {
  PREVIEW_WITH_NESTED_UNMAPPED_FILE,
  SEASON_FOLDERS_PREVIEW,
  TOP_FOLDER,
  createLoadedMapper,
  getNumberedName,
  getSeasonOneName,
} from '../stories/preview-fixture'
import { FolderRow } from './FolderRow'

const FOLDER_ID = 'Moonlit Harbor [TV-2]/Season 1'
const CHECKBOX_NAME = 'Select the videos in Season 1'

const meta = {
  title: 'Composites/FolderRow',
  component: FolderRow,
  args: {
    folder: { id: FOLDER_ID, name: 'Season 1' },
    depth: 0,
    videoCount: 12,
    sizeText: '15.6 GB',
    selectedCount: 0,
    check: 'unchecked',
    isExpanded: true,
    onToggle: fn(),
    onAction: fn(),
  },
  // A story with the whole file tree brings its own list.
  decorators: [
    (Story, { parameters }) =>
      parameters.isWholeTree ? Story() : <ul style={{ width: parameters.listWidth ?? 560 }}>{Story()}</ul>,
  ],
  globals: { viewport: { value: 'width1440', isRotated: false } },
} satisfies Meta<typeof FolderRow>

export default meta
type Story = StoryObj<typeof meta>

export const Expanded: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const row = canvas.getByRole('listitem')
    await expect(within(row).getByText('Season 1')).toBeVisible()
    await expect(within(row).getByText('12 videos')).toBeVisible()
    await expect(within(row).getByText('15.6 GB')).toBeVisible()
    // No video of the folder is selected, so the row prints no number of selected files.
    await expect(within(row).queryByText(/selected/)).toBeNull()
    await expect(canvas.getByRole('checkbox', { name: CHECKBOX_NAME })).not.toBeChecked()
    const toggle = canvas.getByRole('button', { name: 'Collapse Season 1', expanded: true })
    await expect(isChevronTurned(toggle)).toBe(false)

    await (await getUser(userEvent)).click(toggle)

    await expect(args.onToggle).toHaveBeenCalledTimes(1)
    await expect(args.onAction).not.toHaveBeenCalled()
    await expect(toggle).toHaveFocus()
  },
}

export const Collapsed: Story = {
  args: {
    folder: { id: 'Moonlit Harbor [TV-2]/Extras', name: 'Extras' },
    videoCount: 1,
    sizeText: '190 MB',
    isExpanded: false,
  },
  play: async ({ canvas }) => {
    const toggle = canvas.getByRole('button', { name: 'Expand Extras', expanded: false })
    // The chevron points to the side.
    await expect(isChevronTurned(toggle)).toBe(true)
    await expect(canvas.getByText('1 video')).toBeVisible()
  },
}

export const OneVideoHasTheSingularText: Story = {
  args: { videoCount: 1, sizeText: '190 MB', selectedCount: 1, check: 'checked' },
  play: async ({ canvas }) => {
    const row = canvas.getByRole('listitem')
    await expect(row.innerText.split('\n').filter((text) => text !== '')).toEqual([
      'Season 1',
      '1 video',
      '190 MB',
      '1 selected',
    ])
  },
}

export const CheckBoxChecked: Story = {
  args: { check: 'checked', selectedCount: 12 },
  play: async ({ canvas, userEvent, args }) => {
    const checkbox = canvas.getByRole('checkbox', { name: CHECKBOX_NAME })
    await expect(checkbox).toBeChecked()
    await expect(checkbox).not.toBePartiallyChecked()

    await (await getUser(userEvent)).click(checkbox)

    await expect(args.onAction).toHaveBeenCalledWith({ kind: 'toggleFolderFiles', folderId: FOLDER_ID })
    await expect(args.onToggle).not.toHaveBeenCalled()
    await expect(checkbox).toHaveFocus()
  },
}

export const CheckBoxMixed: Story = {
  args: { check: 'mixed', selectedCount: 5 },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('checkbox', { name: CHECKBOX_NAME })).toBePartiallyChecked()
  },
}

export const CheckBoxDisabled: Story = {
  args: { check: 'disabled' },
  play: async ({ canvas, userEvent, args }) => {
    const checkbox = canvas.getByRole('checkbox', { name: CHECKBOX_NAME })
    await expect(checkbox).toBeDisabled()
    await expect(checkbox).not.toBeChecked()
    await userEvent.click(checkbox)
    await expect(args.onAction).not.toHaveBeenCalled()
  },
}

export const DisabledInABusyMapper: Story = {
  args: { check: 'checked', selectedCount: 12, isDisabled: true },
  play: async ({ canvas, userEvent, args }) => {
    const controls = [
      canvas.getByRole('button', { name: 'Collapse Season 1' }),
      canvas.getByRole('checkbox', { name: CHECKBOX_NAME }),
    ]
    for (const control of controls) {
      await expect(control).toBeDisabled()
      await userEvent.click(control)
    }
    await expect(args.onToggle).not.toHaveBeenCalled()
    await expect(args.onAction).not.toHaveBeenCalled()
    // The row still shows the state of its check box.
    await expect(canvas.getByRole('checkbox', { name: CHECKBOX_NAME })).toBeChecked()
  },
}

export const SelectedCountInTheMetaLine: Story = {
  args: { check: 'mixed', selectedCount: 3 },
  play: async ({ canvas }) => {
    const row = canvas.getByRole('listitem')
    // The number of selected files stands after the number of videos and their size.
    await expect(row.innerText.split('\n').filter((text) => text !== '')).toEqual([
      'Season 1',
      '12 videos',
      '15.6 GB',
      '3 selected',
    ])
  },
}

const RECAP_NAME = 'Moonlit Harbor - Recap [1080p].mkv'
const STAFF_TALK_NAME = 'Staff talk [1080p].mkv'
const TOP_CHECKBOX_NAME = `Select the videos in ${TOP_FOLDER}`

/**
 * The file tree under the filter 'Not mapped'. The torrent has one unmapped video in the top folder and one in
 * the folder 'Recaps' inside 'Season 1'. The files 08 and 09 are ticked, and the filter hides them.
 */
const NOT_MAPPED_STORY = {
  render: () => (
    <MapperRowsWithState
      state={applyMapperAction(createLoadedMapper(PREVIEW_WITH_NESTED_UNMAPPED_FILE), {
        kind: 'setFilter',
        filter: 'notMapped',
      })}
      onAction={fn()}
      onOpenPicker={fn()}
    />
  ),
  parameters: { isWholeTree: true, layout: 'fullscreen' },
}

function getSelectedText(canvas: StoryCanvas, folderName: string): string | undefined {
  return within(getFileTreeRowByName(canvas, folderName)).queryByText(/selected$/)?.textContent
}

export const ATickTicksEveryShownVideoBelowTheFolder: Story = {
  ...NOT_MAPPED_STORY,
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await user.click(canvas.getByRole('button', { name: 'Expand Recaps' }))
    const topCheckbox = canvas.getByRole('checkbox', { name: TOP_CHECKBOX_NAME })
    await expect(topCheckbox).not.toBeChecked()

    await user.click(topCheckbox)

    // The unmapped file of the top folder and the unmapped file two folders below it are ticked.
    await expect(getRowControls(canvas, STAFF_TALK_NAME).checkbox).toBeChecked()
    await expect(getRowControls(canvas, RECAP_NAME).checkbox).toBeChecked()
    await expect(topCheckbox).toBeChecked()
    await expect(canvas.getByRole('checkbox', { name: 'Select the videos in Season 1' })).toBeChecked()
    await expect(canvas.getByRole('checkbox', { name: 'Select the videos in Recaps' })).toBeChecked()
    await expect(topCheckbox).toHaveFocus()

    // A tick on one file below makes the check box of the folder mixed.
    await user.click(getRowControls(canvas, RECAP_NAME).checkbox)
    await expect(topCheckbox).toBePartiallyChecked()
    await expect(canvas.getByRole('checkbox', { name: 'Select the videos in Recaps' })).not.toBeChecked()
  },
}

export const TheHiddenFilesKeepTheirTicks: Story = {
  ...NOT_MAPPED_STORY,
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const topCheckbox = canvas.getByRole('checkbox', { name: TOP_CHECKBOX_NAME })
    // The filter hides the two ticked files, and the folder still counts them.
    await expect(getSelectedText(canvas, TOP_FOLDER)).toBe('2 selected')
    await expect(canvas.queryByText(getNumberedName('08'))).toBeNull()

    await user.click(topCheckbox)
    await expect(getSelectedText(canvas, TOP_FOLDER)).toBe('4 selected')
    await expect(getSelectedText(canvas, 'Season 1')).toBe('1 selected')

    // The second press clears the ticks of the two shown files only.
    await user.click(topCheckbox)
    await expect(getSelectedText(canvas, TOP_FOLDER)).toBe('2 selected')
    await expect(getSelectedText(canvas, 'Season 1')).toBeUndefined()

    await user.click(canvas.getByRole('button', { name: /^All/ }))
    await expect(getRowControls(canvas, getNumberedName('08')).checkbox).toBeChecked()
    await expect(getRowControls(canvas, getNumberedName('09')).checkbox).toBeChecked()
    await expect(getRowControls(canvas, STAFF_TALK_NAME).checkbox).not.toBeChecked()
    // Under 'All' the folder shows ticked and unticked videos.
    await expect(topCheckbox).toBePartiallyChecked()
  },
}

export const ListViewWithoutAPort: Story = {
  play: async ({ canvas }) => {
    // The button that collapses the folder is the only button of the row, and the check box is its only other control.
    const row = within(canvas.getByRole('listitem'))
    await expect(row.getAllByRole('button')).toHaveLength(1)
    await expect(row.getAllByRole('checkbox')).toHaveLength(1)
  },
}

const INDENT_STORY: Story = {
  render: (args) => (
    <>
      <FolderRow {...args} folder={{ id: 'Pack', name: 'Pack' }} depth={0} />
      <FolderRow {...args} folder={{ id: 'Pack/Season 1', name: 'Season 1' }} depth={1} />
      <FolderRow {...args} folder={{ id: 'Pack/Season 1/Part 1', name: 'Part 1' }} depth={2} />
    </>
  ),
}

/** The distances in px between the rows of three nested folders: of their names, and of their check boxes. */
function getIndents(canvas: StoryCanvas): number[] {
  const getLeft = (name: string) => canvas.getByText(name).getBoundingClientRect().left
  const getCheckboxLeft = (name: string) =>
    canvas.getByRole('checkbox', { name: `Select the videos in ${name}` }).getBoundingClientRect().left
  return [
    getLeft('Season 1') - getLeft('Pack'),
    getLeft('Part 1') - getLeft('Season 1'),
    getCheckboxLeft('Part 1') - getCheckboxLeft('Pack'),
  ]
}

export const IndentOf16PxForEachDepth: Story = {
  ...INDENT_STORY,
  play: async ({ canvas }) => {
    await expect(getIndents(canvas)).toEqual([16, 16, 32])
  },
}

export const IndentOf12PxForEachDepthBelow768Px: Story = {
  ...INDENT_STORY,
  parameters: { listWidth: 343 },
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas }) => {
    await expect(getIndents(canvas)).toEqual([12, 12, 24])
  },
}

export const LinesViewWithASquarePort: Story = {
  args: { view: 'lines', hasPort: true },
  play: async ({ canvas, userEvent, args }) => {
    const row = canvas.getByRole('listitem')
    const port = within(row).getByRole('button', { name: 'Map the videos in Season 1' })
    // The port stands at the end of the row, and its dot is a square.
    await expect(row.getBoundingClientRect().right - port.getBoundingClientRect().right).toBe(8)
    const dot = getComputedStyle(port, '::before')
    await expect([dot.width, dot.height, dot.borderRadius]).toEqual(['14px', '14px', '3px'])
    await expect(within(row).getAllByRole('button')).toHaveLength(2)

    await (await getUser(userEvent)).click(port)
    const armedPort = { kind: 'folder', id: FOLDER_ID }
    await expect(args.onAction).toHaveBeenCalledTimes(1)
    await expect(args.onAction).toHaveBeenLastCalledWith({ kind: 'togglePort', port: armedPort })
    await expect(args.onToggle).not.toHaveBeenCalled()
  },
}

export const Armed: Story = {
  args: { view: 'lines', hasPort: true, isArmed: true },
  play: async ({ canvas, globals }) => {
    const row = canvas.getByRole('listitem')
    await expectArmedOutline(row, true)
    // The outline lies inside the row.
    await expect(getComputedStyle(row).outlineOffset).toBe('-2px')
    if (globals.theme === 'dark') await expect(getComputedStyle(row).outlineColor).toBe(DARK_COLORS.accent)
    const port = within(row).getByRole('button', { name: 'Map the videos in Season 1' })
    await expect(port).toHaveAttribute('aria-pressed', 'true')
  },
}

export const AFolderWithNoVideoFileDirectlyInItHasNoPort: Story = {
  ...createLinesStory(createLoadedMapper(PREVIEW_WITH_NESTED_UNMAPPED_FILE), fn()),
  play: async ({ canvas }) => {
    // The folder 'Fonts' holds a font alone. Every other folder of the torrent holds a video file directly.
    const getButtonNames = (folderName: string) =>
      within(getFileTreeRowByName(canvas, folderName))
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label'))
    await expect(getButtonNames('Fonts')).toEqual(['Expand Fonts'])
    await expect(getButtonNames('Extras')).toEqual(['Expand Extras', 'Map the videos in Extras'])
    await expect(getButtonNames('Season 1')).toEqual(['Collapse Season 1', 'Map the videos in Season 1'])
    await expect(getButtonNames(TOP_FOLDER)).toEqual([`Collapse ${TOP_FOLDER}`, `Map the videos in ${TOP_FOLDER}`])
  },
}

export const AFolderActionCoversTheVideoFilesDirectlyInTheFolderWithoutSubfoldersAndExtras: Story = {
  ...createLinesStory(createLoadedMapper(SEASON_FOLDERS_PREVIEW), fn()),
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    const getCode = (name: string) => (getRowControls(canvas, name).codeField as HTMLInputElement).value
    const rowOfS01E03 = getEpisodeRow(canvas, 'S01E03')
    await expect(getCode(getNumberedName('01'))).toBe('S02E01')
    await expect(getCode('sample.mkv')).toBe('')

    // The top folder holds the files 01 to 09 directly, with the folder 'Season 1' and the folder 'Extras' below.
    await user.click(canvas.getByRole('button', { name: `Map the videos in ${TOP_FOLDER}` }))
    await user.click(rowOfS01E03)

    await waitFor(() => expect(getCode(getNumberedName('01'))).toBe('S01E03'))
    await expect(getCode(getNumberedName('09'))).toBe('S01E11')
    // The files with explicit codes in the folder 'Season 1' keep their links, and the sample stays unlinked.
    for (const episodeNumber of [1, 6, 12]) {
      const code = `S01E${String(episodeNumber).padStart(2, '0')}`
      await expect(getCode(getSeasonOneName(episodeNumber))).toBe(code)
    }
    await expect(getCode('sample.mkv')).toBe('')
    await expect(queryLinkLineTitles(canvas)).toHaveLength(22)
  },
}
