import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, waitFor, within } from 'storybook/test'
import type { PreviewAnswer, PreviewFile } from '../api'
import type { TreeFile } from '../file-tree'
import {
  expectArmedOutline,
  expectWhileHovered,
  getEpisodeRow,
  getFilePort,
  getFileTreeRowByName,
  getLineOnScreen,
  getRealUser,
  getRowControls,
  getUser,
  queryLinkLineTitles,
} from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import { MapperRowsWithState, createLinesStory } from '../stories/MapperRowsWithState'
import { DARK_COLORS } from '../stories/dark-colors'
import {
  PREVIEW_WITH_UNMAPPED_FILE,
  SEASON_FOLDERS_PREVIEW,
  TOP_FOLDER,
  createLoadedMapper,
  createVideoFile,
  getNumberedName,
  getNumberedPath,
  getSeasonOneName,
  getTreeFile,
} from '../stories/preview-fixture'
import { FileRow } from './FileRow'
import { FolderRow } from './FolderRow'

type PreviewVideo = NonNullable<PreviewFile['video']>

const EPISODE_CODE = /S\d+E\d+/
const STATE_LABELS = [
  'Downloads',
  'Already in Sonarr',
  'Linked, not selected',
  'Conflict',
  'Not aired yet',
  'Not mapped',
  'Extra',
]
const LONG_NAME =
  'Moonlit Harbor - 08 - The Lighthouse Keeper And The Long Night Of The Autumn Storm [WEB-DL 1080p HEVC 10bit].mkv'
const NO_CODE_ERROR = 'This is no episode code. Write a code such as S02E09, S02E09-E10 or S01E20-S02E01.'

/** Episodes of season 2: two are missing, one has not aired and one is not monitored. */
const EPISODES: PreviewAnswer['episodes'] = [
  { seasonNumber: 2, episodeNumber: 8, code: 'S02E08', status: 'missing', absoluteNumber: 20 },
  { seasonNumber: 2, episodeNumber: 9, code: 'S02E09', status: 'missing', absoluteNumber: 21 },
  { seasonNumber: 2, episodeNumber: 10, code: 'S02E10', status: 'upcoming', absoluteNumber: 22 },
  { seasonNumber: 2, episodeNumber: 11, code: 'S02E11', status: 'unmonitored', absoluteNumber: 23 },
]

/** The row of a file with bare numbers that the release name puts into season 2. */
function createRowFile(
  name: string,
  episodeNumbers: number[],
  code: string | null,
  fields: Partial<PreviewVideo> = {},
): TreeFile {
  const file = createVideoFile(`${TOP_FOLDER}/${name}`, 1_400_000_000, {
    bareNumbers: episodeNumbers,
    episodes: code === null ? [] : episodeNumbers.map((episodeNumber) => ({ seasonNumber: 2, episodeNumber })),
    reading: { way: 'bareNumberWithSeason', seasonNumber: 2, seasonOrigin: 'releaseName' },
    isLinkedThroughNumbering: code !== null,
    code,
    ...fields,
  })
  return getTreeFile({ files: [file], episodes: EPISODES }, name)
}

const onAction = fn()

const meta = {
  title: 'Composites/FileRow',
  component: FileRow,
  args: {
    file: getTreeFile(SEASON_FOLDERS_PREVIEW, getNumberedName('08')),
    depth: 1,
    codeOptionsId: 'story-code-options',
    onAction: fn(),
    onOpenPicker: fn(),
  },
  // A story with the whole file tree brings its own list.
  decorators: [
    (Story, { parameters }) =>
      parameters.isWholeTree ? Story() : <ul style={{ width: parameters.listWidth ?? 720 }}>{Story()}</ul>,
  ],
  globals: { viewport: { value: 'width1440', isRotated: false } },
  beforeEach: async () => {
    onAction.mockReset()
    // The real pointer rests where the story before left it, and a row under the pointer has another background.
    await (await getRealUser())?.unhover(document.body)
  },
} satisfies Meta<typeof FileRow>

export default meta
type Story = StoryObj<typeof meta>

function getRow(canvas: StoryCanvas): HTMLElement {
  return canvas.getByRole('listitem')
}

/** The code field of the row holds the code. No other part of the row prints a code. */
async function expectCodeOneTime(row: HTMLElement, code: string) {
  await expect(within(row).getByRole('combobox')).toHaveValue(code)
  await expect(row).not.toHaveTextContent(EPISODE_CODE)
}

function getBackground(row: HTMLElement): string {
  return getComputedStyle(row).backgroundColor
}

const NO_BACKGROUND = 'rgba(0, 0, 0, 0)'

/** A dimmed row has the muted text color of the dark theme, no state and no control. */
async function expectDimmedRow(canvas: StoryCanvas, name: string, theme: unknown) {
  const row = getRow(canvas)
  if (theme === 'dark') await expect(getComputedStyle(within(row).getByText(name)).color).toBe(DARK_COLORS.textMuted)
  for (const label of STATE_LABELS) await expect(within(row).queryByText(label)).toBeNull()
  for (const role of ['button', 'checkbox', 'combobox']) await expect(within(row).queryByRole(role)).toBeNull()
  await expect(row).not.toHaveTextContent(EPISODE_CODE)
}

export const Downloads: Story = {
  play: async ({ canvas, globals }) => {
    const row = getRow(canvas)
    const name = within(row).getByText(getNumberedName('08'))
    await expect(name).toBeVisible()
    await expect(canvas.getByTitle(getNumberedPath('08'))).toBe(name)
    await expect(within(row).getByRole('checkbox', { name: `Select ${getNumberedName('08')}` })).toBeChecked()
    await expect(within(row).getByText('Downloads')).toBeVisible()
    await expect(within(row).getByText('1.4 GB')).toBeVisible()
    // The reading text holds the read number and the absolute number. The code field holds the code.
    await expect(row).toHaveTextContent('08, #20')
    await expectCodeOneTime(row, 'S02E08')
    // The row of a selected file has a tint.
    await expect(getBackground(row)).not.toBe(NO_BACKGROUND)
    if (globals.theme === 'dark') await expect(getComputedStyle(name).color).toBe(DARK_COLORS.text)
  },
}

export const AlreadyInSonarr: Story = {
  args: { file: getTreeFile(SEASON_FOLDERS_PREVIEW, getNumberedName('01')) },
  play: async ({ canvas }) => {
    const row = getRow(canvas)
    await expect(within(row).getByText('Already in Sonarr')).toBeVisible()
    await expect(within(row).getByRole('checkbox')).not.toBeChecked()
    await expect(row).toHaveTextContent('01, #13')
    await expectCodeOneTime(row, 'S02E01')
    await expect(getBackground(row)).toBe(NO_BACKGROUND)
  },
}

export const LinkedNotSelected: Story = {
  // Sonarr does not monitor the episode, so the default selection leaves the file out.
  args: { file: createRowFile('Moonlit Harbor - 11 [1080p].mkv', [11], 'S02E11') },
  play: async ({ canvas }) => {
    const row = getRow(canvas)
    await expect(within(row).getByText('Linked, not selected')).toBeVisible()
    await expect(row).toHaveTextContent('11, #23')
    await expectCodeOneTime(row, 'S02E11')
    await expect(getBackground(row)).toBe(NO_BACKGROUND)
  },
}

export const NotAiredYet: Story = {
  // Episode 9 is missing, and episode 10 has not aired.
  args: { file: createRowFile('Moonlit Harbor - 09-10 [1080p].mkv', [9, 10], 'S02E09-E10', { isSelected: true }) },
  play: async ({ canvas }) => {
    const row = getRow(canvas)
    await expect(within(row).getByText('Not aired yet')).toBeVisible()
    await expectCodeOneTime(row, 'S02E09-E10')
    await expect(row).toHaveTextContent('09-10, #21-#22')
    await expect(getBackground(row)).not.toBe(NO_BACKGROUND)
  },
}

export const UnmappedFileWithItsReason: Story = {
  args: {
    file: createRowFile('Moonlit Harbor - 13 [1080p].mkv', [13], null, {
      reason: { kind: 'noSuchEpisode', seasonNumber: 2, episodeNumber: 13, seasonOrigin: 'releaseName' },
    }),
  },
  play: async ({ canvas }) => {
    const row = getRow(canvas)
    await expect(within(row).getByText('Not mapped')).toBeVisible()
    const reason = within(row).getByText('Season 2 has no episode 13')
    await expect(reason).toBeVisible()
    // The read number stands alone, before the reason.
    const readNumber = within(row).getByText('13')
    await expect(readNumber.getBoundingClientRect().right).toBeLessThanOrEqual(reason.getBoundingClientRect().left)
    await expect(row).not.toHaveTextContent('#')
    // The code field is empty, and the check box works.
    await expectCodeOneTime(row, '')
    await expect(within(row).getByRole('combobox')).toHaveAttribute('placeholder', 'None')
    await expect(within(row).getByRole('checkbox')).toBeEnabled()
  },
}

/** The file tree of a preview with the mapper state behind it, so that an action changes the rows. */
function createRowsStory(preview: PreviewAnswer) {
  return {
    render: () => <MapperRowsWithState state={createLoadedMapper(preview)} onAction={onAction} onOpenPicker={fn()} />,
    parameters: { isWholeTree: true, layout: 'fullscreen' },
  }
}

export const ConflictWithKeepThisOne: Story = {
  ...createRowsStory(SEASON_FOLDERS_PREVIEW),
  play: async ({ canvas, userEvent, globals }) => {
    const user = await getUser(userEvent)
    // The second version shares the episode S02E09 with its ticked first version.
    await user.click(getRowControls(canvas, getNumberedName('09v2')).checkbox)

    const row = getFileTreeRowByName(canvas, getNumberedName('09v2'))
    await expect(within(row).getByText('Conflict')).toBeVisible()
    await expect(within(row).getByText(`Also selected for the same episode: ${getNumberedName('09')}`)).toBeVisible()
    const otherRow = getFileTreeRowByName(canvas, getNumberedName('09'))
    await expect(within(otherRow).getByText('Conflict')).toBeVisible()
    const noteText = `Also selected for the same episode: ${getNumberedName('09v2')}`
    await expect(within(otherRow).getByText(noteText)).toBeVisible()
    // The pointer rests on the clicked row, so the other row of the conflict shows the tint. It is no tint of a
    // selected row, which the row of file 08 has.
    const conflictTint = getBackground(otherRow)
    await expect(conflictTint).not.toBe(NO_BACKGROUND)
    await expect(conflictTint).not.toBe(getBackground(getFileTreeRowByName(canvas, getNumberedName('08'))))
    const note = within(otherRow).getByText(noteText)
    if (globals.theme === 'dark') await expect(getComputedStyle(note).color).toBe(DARK_COLORS.missing)
    const keepButton = within(row).getByRole('button', { name: 'Keep this one' })
    await expect(keepButton.getBoundingClientRect().height).toBeGreaterThanOrEqual(24)

    await user.click(keepButton)

    // One press ends the conflict: this file downloads, and the other file lost its tick.
    await expect(onAction).toHaveBeenLastCalledWith({ kind: 'keepThisOne', path: getNumberedPath('09v2') })
    await expect(within(row).getByText('Downloads')).toBeVisible()
    await expect(within(otherRow).getByText('Linked, not selected')).toBeVisible()
    await expect(getRowControls(canvas, getNumberedName('09')).checkbox).not.toBeChecked()
    await expect(canvas.queryByText(/^Also selected/)).toBeNull()
    await expect(canvas.queryByRole('button', { name: 'Keep this one' })).toBeNull()
    // The button is gone, and the focus stays in the row.
    await expect(getRowControls(canvas, getNumberedName('09v2')).checkbox).toHaveFocus()
  },
}

const STAFF_TALK_NAME = 'Staff talk [1080p].mkv'

export const ATickedUnmappedFile: Story = {
  ...createRowsStory(PREVIEW_WITH_UNMAPPED_FILE),
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const { checkbox, codeField } = getRowControls(canvas, STAFF_TALK_NAME)
    const row = getFileTreeRowByName(canvas, STAFF_TALK_NAME)
    await expect(checkbox).not.toBeChecked()
    await expect(getBackground(row)).toBe(NO_BACKGROUND)

    await user.click(checkbox)

    // The tick stays, and the file is still not mapped.
    await expect(checkbox).toBeChecked()
    await expect(checkbox).toHaveFocus()
    await expect(within(row).getByText('Not mapped')).toBeVisible()
    await expect(within(row).getByText('no episode number in the name')).toBeVisible()
    await expect(codeField).toHaveValue('')
    await expect(getBackground(row)).not.toBe(NO_BACKGROUND)
    await expect(within(getFileTreeRowByName(canvas, TOP_FOLDER)).getByText('3 selected')).toBeVisible()

    // The Space key works two times in a row, because the focus stays on the check box.
    await user.keyboard(' ')
    await expect(checkbox).not.toBeChecked()
    await user.keyboard(' ')
    await expect(checkbox).toBeChecked()
  },
}

export const VideoWhoseLinkTheOwnerRemoved: Story = {
  ...createRowsStory(SEASON_FOLDERS_PREVIEW),
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const { checkbox, codeField } = getRowControls(canvas, getNumberedName('08'))
    await expect(checkbox).toBeChecked()

    await user.clear(codeField)
    await user.keyboard('{Enter}')

    const row = getFileTreeRowByName(canvas, getNumberedName('08'))
    await expect(within(row).getByText('Not mapped')).toBeVisible()
    await expect(within(row).getByText('link removed by hand')).toBeVisible()
    await expect(checkbox).not.toBeChecked()
    await expect(codeField).toHaveValue('')
    // The read number of the name stays, and no absolute number stands beside it.
    await expect(within(row).getByText('08')).toBeVisible()
    await expect(row).not.toHaveTextContent('#')
  },
}

export const ExtraThatTheOwnerLinkedByHand: Story = {
  ...createRowsStory(SEASON_FOLDERS_PREVIEW),
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const row = getFileTreeRowByName(canvas, 'sample.mkv')
    await expect(within(row).getByText('Extra')).toBeVisible()
    await expect(within(row).getByText('word for extras in the name')).toBeVisible()
    const { checkbox, codeField } = getRowControls(canvas, 'sample.mkv')
    // The check box of an extra works, and the tick does not link the file.
    await user.click(checkbox)
    await expect(checkbox).toBeChecked()
    await expect(within(row).getByText('Extra')).toBeVisible()
    await user.click(checkbox)
    await expect(checkbox).not.toBeChecked()

    await user.type(codeField, 's2e10{Enter}')

    // An ordinary linked row. The episode has not aired, so the rule for a changed link ticks the file.
    await expect(within(row).queryByText('Extra')).toBeNull()
    await expect(within(row).queryByText('word for extras in the name')).toBeNull()
    await expect(within(row).getByText('Not aired yet')).toBeVisible()
    await expect(within(row).getByText('#22')).toBeVisible()
    await expect(codeField).toHaveValue('S02E10')
    await expect(checkbox).toBeChecked()
  },
}

export const ATickedFileThatMovesToAnEpisodeThatSonarrHas: Story = {
  ...createRowsStory(SEASON_FOLDERS_PREVIEW),
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const { checkbox, codeField } = getRowControls(canvas, getNumberedName('08'))
    const row = getFileTreeRowByName(canvas, getNumberedName('08'))
    await expect(checkbox).toBeChecked()
    await expect(within(row).getByText('Downloads')).toBeVisible()

    await user.clear(codeField)
    await user.type(codeField, 's1e1{Enter}')

    // Sonarr has the file of S01E01, so the tick goes away.
    await expect(codeField).toHaveValue('S01E01')
    await expect(checkbox).not.toBeChecked()
    await expect(within(row).getByText('Already in Sonarr')).toBeVisible()
    await expect(getBackground(row)).toBe(NO_BACKGROUND)
    // The reading text keeps the read number of the name and prints the absolute number of the new episode.
    await expect(row).toHaveTextContent('08, #1')
  },
}

export const WrongCode: Story = {
  args: { wrongCode: { text: 'episode 8', cause: 'notACode' } },
  play: async ({ canvas }) => {
    const row = getRow(canvas)
    const codeField = within(row).getByRole('combobox')
    await expect(codeField).toHaveValue('episode 8')
    await expect(codeField).toBeInvalid()
    await expect(codeField).toHaveAccessibleDescription(NO_CODE_ERROR)
    // The error stands under the file name and under the state, and it starts where the name starts.
    const error = within(row).getByText(NO_CODE_ERROR).getBoundingClientRect()
    const name = within(row).getByText(getNumberedName('08')).getBoundingClientRect()
    await expect(error.top).toBeGreaterThanOrEqual(within(row).getByText('Downloads').getBoundingClientRect().bottom)
    await expect(error.left).toBe(name.left)
    // The link did not change.
    await expect(within(row).getByText('Downloads')).toBeVisible()
    await expect(row).toHaveTextContent('08, #20')
  },
}

export const Extra: Story = {
  args: { file: getTreeFile(SEASON_FOLDERS_PREVIEW, 'Moonlit Harbor - NCOP [1080p].mkv'), depth: 2 },
  play: async ({ canvas }) => {
    const row = getRow(canvas)
    await expect(within(row).getByText('Extra')).toBeVisible()
    await expect(within(row).getByText('190 MB')).toBeVisible()
    await expect(within(row).getByText('in a folder for extras')).toBeVisible()
    await expectCodeOneTime(row, '')
    await expect(within(row).getByRole('checkbox')).not.toBeChecked()
    await expect(getBackground(row)).toBe(NO_BACKGROUND)
  },
}

export const Sample: Story = {
  args: { file: getTreeFile(SEASON_FOLDERS_PREVIEW, 'sample.mkv') },
  play: async ({ canvas }) => {
    const row = getRow(canvas)
    // A sample has the row of every other extra.
    await expect(within(row).getByText('Extra')).toBeVisible()
    await expect(within(row).getByText('word for extras in the name')).toBeVisible()
    await expect(within(row).queryByText('Sample')).toBeNull()
  },
}

export const SecondVersion: Story = {
  args: { file: getTreeFile(SEASON_FOLDERS_PREVIEW, getNumberedName('09v2')) },
  play: async ({ canvas }) => {
    const row = getRow(canvas)
    await expect(within(row).getByText('Second version')).toBeVisible()
    await expect(within(row).getByText(`First version: ${getNumberedName('09')}`)).toBeVisible()
    // It has the link of its first version, and it is not selected when the preview opens.
    await expect(within(row).getByRole('combobox')).toHaveValue('S02E09')
    await expect(within(row).getByRole('checkbox')).not.toBeChecked()
    await expect(within(row).getByText('Linked, not selected')).toBeVisible()
    await expect(within(row).queryByText('Downloads')).toBeNull()
    await expect(getBackground(row)).toBe(NO_BACKGROUND)
  },
}

export const VersionSuffixWithoutAFirstVersion: Story = {
  args: { file: createRowFile(getNumberedName('09v2'), [9], 'S02E09', { version: 2, isSelected: true }) },
  play: async ({ canvas }) => {
    const row = getRow(canvas)
    // The row is an ordinary row: it downloads, and it has no badge and no note.
    await expect(within(row).getByText('Downloads')).toBeVisible()
    await expect(within(row).queryByText('Second version')).toBeNull()
    await expect(within(row).queryByText(/^First version/)).toBeNull()
  },
}

export const EpisodeThatARunningJobCovers: Story = {
  args: { file: getTreeFile(SEASON_FOLDERS_PREVIEW, getNumberedName('06')) },
  play: async ({ canvas }) => {
    const row = getRow(canvas)
    await expect(within(row).getByText('Linked, not selected')).toBeVisible()
    await expect(within(row).queryByText('Downloads')).toBeNull()
    await expect(within(row).getByRole('checkbox')).not.toBeChecked()
    await expect(getBackground(row)).toBe(NO_BACKGROUND)
  },
}

export const LongNameOnTwoLines: Story = {
  args: { file: createRowFile(LONG_NAME, [8], 'S02E08', { isSelected: true }) },
  parameters: { listWidth: 480 },
  play: async ({ canvas }) => {
    const name = canvas.getByText(LONG_NAME)
    // Two lines of 19.6 px. The name needs more lines, and the hint holds the full path.
    await expect(name.getBoundingClientRect().height).toBeCloseTo(39.2, 1)
    await expect(name.scrollHeight).toBeGreaterThan(40)
    await expect(name).toHaveAttribute('title', `${TOP_FOLDER}/${LONG_NAME}`)
  },
}

export const OneFileWithTwoEpisodes: Story = {
  args: { file: createRowFile('Moonlit Harbor - 08-09 [1080p].mkv', [8, 9], 'S02E08-E09', { isSelected: true }) },
  play: async ({ canvas }) => {
    const row = getRow(canvas)
    await expect(within(row).getByText('Downloads')).toBeVisible()
    await expect(row).toHaveTextContent('08-09, #20-#21')
    await expectCodeOneTime(row, 'S02E08-E09')
    // The field shows the whole code for two episodes.
    const codeField = within(row).getByRole('combobox')
    await expect(codeField.scrollWidth).toBeLessThanOrEqual(codeField.clientWidth)
  },
}

/** The left edge and the right edge of each part of the row, in the order of the reading. */
function getPartBoxes(row: HTMLElement) {
  const parts = [
    within(row).getByRole('checkbox'),
    within(row).getByText(getNumberedName('08')),
    within(row).getByRole('combobox'),
    within(row).getByRole('button', { name: `Choose the episode for ${getNumberedName('08')}` }),
  ]
  return parts.map((part) => part.getBoundingClientRect())
}

export const WideListWithCodeFieldAndPickerButton: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const row = getRow(canvas)
    const [checkbox, name, codeField, pickerButton] = getPartBoxes(row)
    // The check box, the name, the code field and the button stand in one line, from left to right.
    await expect(checkbox!.right).toBeLessThanOrEqual(name!.left)
    await expect(name!.right).toBeLessThanOrEqual(codeField!.left)
    await expect(codeField!.right).toBeLessThanOrEqual(pickerButton!.left)
    await expect(codeField!.width).toBe(112)
    const getMiddle = (box: DOMRect) => box.top + box.height / 2
    await expect(getMiddle(codeField!)).toBe(getMiddle(pickerButton!))
    await expectCodeOneTime(row, 'S02E08')
    const button = within(row).getByRole('button', { name: `Choose the episode for ${getNumberedName('08')}` })
    await expect(button).toHaveTextContent(/^Choose$/)

    await user.click(button)
    await expect(args.onOpenPicker).toHaveBeenCalledTimes(1)

    await user.click(within(row).getByRole('checkbox'))
    await expect(args.onAction).toHaveBeenCalledWith({ kind: 'toggleFile', path: getNumberedPath('08') })

    await user.type(within(row).getByRole('combobox'), '-e09{Enter}')
    await expect(args.onAction).toHaveBeenLastCalledWith({
      kind: 'setCode',
      path: getNumberedPath('08'),
      text: 'S02E08-e09',
    })
  },
}

export const NarrowListKeepsTheCodeFieldAndThePickerButton: Story = {
  parameters: { listWidth: 343 },
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas }) => {
    const row = getRow(canvas)
    const rowBox = row.getBoundingClientRect()
    const [checkbox, name, codeField, pickerButton] = getPartBoxes(row)
    // The code field and the button stand under the file name, so that the name keeps the width of the row.
    await expect(codeField!.top).toBeGreaterThanOrEqual(name!.bottom)
    await expect(codeField!.left).toBe(name!.left)
    await expect(codeField!.right).toBeLessThanOrEqual(pickerButton!.left)
    // The field draws text of 16 px and is scaled to its column, so its width can miss 96 px by a part of a pixel.
    await expect(codeField!.width).toBeCloseTo(96, 1)
    await expect(checkbox!.right).toBeLessThanOrEqual(name!.left)
    // Every part stays inside the row, and the name is not cut.
    for (const box of [checkbox!, name!, codeField!, pickerButton!]) {
      await expect(box.left).toBeGreaterThanOrEqual(rowBox.left)
      await expect(box.right).toBeLessThanOrEqual(rowBox.right)
      await expect(box.bottom).toBeLessThanOrEqual(rowBox.bottom)
    }
    await expect(name!.width).toBeGreaterThan(200)
    await expectCodeOneTime(row, 'S02E08')
  },
}

export const WrongCodeInTheNarrowList: Story = {
  args: { wrongCode: { text: 'episode 8', cause: 'notACode' } },
  parameters: { listWidth: 343 },
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas }) => {
    const row = getRow(canvas)
    const rowBox = row.getBoundingClientRect()
    const error = within(row).getByText(NO_CODE_ERROR).getBoundingClientRect()
    const [, name, codeField] = getPartBoxes(row)
    // The error stands between the file name with its state and the code field, and it wraps inside the row.
    await expect(error.top).toBeGreaterThanOrEqual(within(row).getByText('Downloads').getBoundingClientRect().bottom)
    await expect(error.bottom).toBeLessThanOrEqual(codeField!.top)
    await expect(error.left).toBe(name!.left)
    await expect(error.right).toBeLessThanOrEqual(rowBox.right)
    await expect(within(row).getByRole('combobox')).toHaveValue('episode 8')
  },
}

export const SidecarFile: Story = {
  args: { file: getTreeFile(SEASON_FOLDERS_PREVIEW, 'Moonlit Harbor - 08 [1080p].eng.ass') },
  play: async ({ canvas, globals }) => {
    await expect(canvas.getByText('48 KB')).toBeVisible()
    await expect(canvas.getByText(`Downloads with ${getNumberedName('08')}`)).toBeVisible()
    await expectDimmedRow(canvas, 'Moonlit Harbor - 08 [1080p].eng.ass', globals.theme)
  },
}

export const SharedFile: Story = {
  args: { file: getTreeFile(SEASON_FOLDERS_PREVIEW, 'Harbor Sans.ttf'), depth: 2 },
  play: async ({ canvas, globals }) => {
    await expect(canvas.getByText('412 KB')).toBeVisible()
    await expect(canvas.getByText('Downloads with any selection')).toBeVisible()
    await expectDimmedRow(canvas, 'Harbor Sans.ttf', globals.theme)
  },
}

export const FileOfTheKindOther: Story = {
  args: { file: getTreeFile(SEASON_FOLDERS_PREVIEW, 'Moonlit Harbor - Soundtrack.zip') },
  play: async ({ canvas, globals }) => {
    await expect(canvas.getByText('310 MB')).toBeVisible()
    await expect(canvas.getByText('Does not download')).toBeVisible()
    await expectDimmedRow(canvas, 'Moonlit Harbor - Soundtrack.zip', globals.theme)
  },
}

const FOLDER_ROW_ARGS = {
  videoCount: 24,
  sizeText: '29.8 GB',
  selectedCount: 2,
  check: 'mixed',
  isExpanded: true,
  onToggle: () => {},
  onAction: () => {},
} as const

/**
 * The distances in px by which the file stands deeper than its folder: of the name, and of the check box.
 * The name of a file that is not a video stands in the column of the names of the videos.
 */
function getIndentsBelowFolder(canvas: StoryCanvas): number[] {
  const getLeft = (element: HTMLElement) => element.getBoundingClientRect().left
  const getNameLeft = (name: string) => getLeft(canvas.getByText(name))
  const getCheckboxLeft = (name: string) => getLeft(canvas.getByRole('checkbox', { name }))
  return [
    getNameLeft(getNumberedName('08')) - getNameLeft(TOP_FOLDER),
    getCheckboxLeft(`Select ${getNumberedName('08')}`) - getCheckboxLeft(`Select the videos in ${TOP_FOLDER}`),
    getNameLeft('Moonlit Harbor - Soundtrack.zip') - getNameLeft(getNumberedName('08')),
  ]
}

export const IndentedDeeperThanItsFolder: Story = {
  render: (args) => (
    <>
      <FolderRow {...FOLDER_ROW_ARGS} folder={{ id: TOP_FOLDER, name: TOP_FOLDER }} depth={0} />
      <FileRow {...args} />
      <FileRow {...args} file={getTreeFile(SEASON_FOLDERS_PREVIEW, 'Moonlit Harbor - Soundtrack.zip')} />
    </>
  ),
  play: async ({ canvas }) => {
    await expect(getIndentsBelowFolder(canvas)).toEqual([16, 16, 0])
  },
}

export const IndentedDeeperThanItsFolderBelow768Px: Story = {
  ...IndentedDeeperThanItsFolder,
  parameters: { listWidth: 343 },
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas }) => {
    await expect(getIndentsBelowFolder(canvas)).toEqual([12, 12, 0])
  },
}

/** Two selected files share episode 9, so the row of each file has every control of a video row. */
const FILES_IN_CONFLICT = ['09', '09v2'].map((numberText) =>
  createVideoFile(getNumberedPath(numberText), 1_400_000_000, {
    episodes: [{ seasonNumber: 2, episodeNumber: 9 }],
    code: 'S02E09',
    isSelected: true,
  }),
)

export const DisabledInABusyMapper: Story = {
  args: {
    file: getTreeFile({ files: FILES_IN_CONFLICT, episodes: EPISODES }, getNumberedName('09')),
    isDisabled: true,
  },
  play: async ({ canvas, userEvent, args }) => {
    const row = within(getRow(canvas))
    const controls = [
      row.getByRole('checkbox', { name: `Select ${getNumberedName('09')}` }),
      row.getByRole('combobox', { name: `Episode code for ${getNumberedName('09')}` }),
      row.getByRole('button', { name: `Choose the episode for ${getNumberedName('09')}` }),
      row.getByRole('button', { name: 'Keep this one' }),
    ]
    for (const control of controls) {
      await expect(control).toBeDisabled()
      await userEvent.click(control)
    }
    await expect(args.onAction).not.toHaveBeenCalled()
    await expect(args.onOpenPicker).not.toHaveBeenCalled()
  },
}

export const Hover: Story = {
  args: { file: getTreeFile(SEASON_FOLDERS_PREVIEW, getNumberedName('01')) },
  play: async ({ canvas, globals }) => {
    const row = getRow(canvas)
    await expect(getBackground(row)).toBe(NO_BACKGROUND)
    await expectWhileHovered(row, async () => {
      if (globals.theme === 'dark') await expect(getBackground(row)).toBe(DARK_COLORS.surfaceRaised)
      else await expect(getBackground(row)).not.toBe(NO_BACKGROUND)
    })
  },
}

export const LinesViewWithCodeFieldAndPortAtTheEndOfTheRow: Story = {
  args: { view: 'lines' },
  play: async ({ canvas, userEvent, args, globals }) => {
    const row = getRow(canvas)
    const port = getFilePort(canvas, getNumberedName('08'))
    const parts = [
      within(row).getByRole('checkbox'),
      within(row).getByText(getNumberedName('08')),
      within(row).getByRole('combobox'),
      port,
    ]
    // The check box, the name, the code field and the port stand in one line, from left to right.
    const boxes = parts.map((part) => part.getBoundingClientRect())
    for (const [index, box] of boxes.slice(1).entries()) await expect(boxes[index]!.right).toBeLessThanOrEqual(box.left)
    await expect(boxes[2]!.width).toBe(112)
    await expect(row.getBoundingClientRect().right - boxes[3]!.right).toBe(8)
    await expectCodeOneTime(row, 'S02E08')
    // The row has no button for the episode picker.
    await expect(within(row).getAllByRole('button')).toEqual([port])
    if (globals.theme === 'dark') {
      await expect(getComputedStyle(port, '::before').backgroundColor).toBe(DARK_COLORS.accent)
    }

    await (await getUser(userEvent)).click(port)
    const armedPort = { kind: 'file', id: getNumberedPath('08') }
    await expect(args.onAction).toHaveBeenLastCalledWith({ kind: 'togglePort', port: armedPort })
    await expect(args.onOpenPicker).not.toHaveBeenCalled()
    await (await getUser(userEvent)).click(within(row).getByRole('checkbox'))
    await expect(args.onAction).toHaveBeenLastCalledWith({ kind: 'toggleFile', path: getNumberedPath('08') })
  },
}

export const Armed: Story = {
  args: { view: 'lines', isArmed: true },
  play: async ({ canvas, globals }) => {
    const row = getRow(canvas)
    await expectArmedOutline(row, true)
    // The outline lies inside the row.
    await expect(getComputedStyle(row).outlineOffset).toBe('-2px')
    if (globals.theme === 'dark') await expect(getComputedStyle(row).outlineColor).toBe(DARK_COLORS.accent)
    await expect(getFilePort(canvas, getNumberedName('08'))).toHaveAttribute('aria-pressed', 'true')
    await expect(getBackground(row)).not.toBe(NO_BACKGROUND)
    await expect(within(row).getByRole('checkbox')).toBeChecked()
    await expectCodeOneTime(row, 'S02E08')
  },
}

const NAME_OF_S01E02 = getSeasonOneName(2)

export const TheOutlineGoesAwayWhenTheFileIsDisarmed: Story = {
  ...createLinesStory(createLoadedMapper(SEASON_FOLDERS_PREVIEW), onAction),
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const row = getFileTreeRowByName(canvas, NAME_OF_S01E02)
    const port = getFilePort(canvas, NAME_OF_S01E02)
    await expectArmedOutline(row, false)

    await user.click(port)
    await expectArmedOutline(row, true)
    await expect(port).toHaveAttribute('aria-pressed', 'true')

    await user.click(port)
    await expect(onAction).toHaveBeenCalledTimes(2)
    await expectArmedOutline(row, false)
    await expect(port).toHaveAttribute('aria-pressed', 'false')
    await expect(port).toHaveFocus()

    await user.click(port)
    await user.click(getFilePort(canvas, getSeasonOneName(4)))
    await expectArmedOutline(row, false)
    await expectArmedOutline(getFileTreeRowByName(canvas, getSeasonOneName(4)), true)
  },
}

export const AfterARefusedLinkTheRowStaysArmedAndKeepsTheOutline: Story = {
  ...createLinesStory(createLoadedMapper(SEASON_FOLDERS_PREVIEW), onAction),
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const row = getFileTreeRowByName(canvas, NAME_OF_S01E02)
    const port = getFilePort(canvas, NAME_OF_S01E02)
    const { codeField } = getRowControls(canvas, NAME_OF_S01E02)
    const rowOfS01E07 = getEpisodeRow(canvas, 'S01E07')
    await user.click(port)

    // The episodes S01E02 and S01E07 do not follow each other, so the press with Shift changes no link.
    await user.keyboard('{Shift>}')
    await user.click(rowOfS01E07)
    await user.keyboard('{/Shift}')

    const path = `${TOP_FOLDER}/Season 1/${NAME_OF_S01E02}`
    const episode = { seasonNumber: 1, episodeNumber: 7 }
    await expect(onAction).toHaveBeenLastCalledWith({ kind: 'addEpisode', path, episode })
    await expect(codeField).toHaveValue('S01E02')
    await expectArmedOutline(row, true)
    await expect(port).toHaveAttribute('aria-pressed', 'true')
    await expect(rowOfS01E07).toHaveAccessibleName('Link to S01E07, #7, In Sonarr, 1 linked file')

    await user.click(rowOfS01E07)
    await expect(onAction).toHaveBeenLastCalledWith({ kind: 'linkFile', path, episode })
    await expect(codeField).toHaveValue('S01E07')
    await expectArmedOutline(row, false)
    await expect(port).toHaveAttribute('aria-pressed', 'false')
  },
}

export const PointingAtTheRowMakesItsLinesStandOutAndDimsTheOtherLines: Story = {
  ...createLinesStory(createLoadedMapper(SEASON_FOLDERS_PREVIEW), onAction),
  play: async ({ canvas }) => {
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    const name = getSeasonOneName(2)
    const line = getLineOnScreen(canvas, name, 'S01E02')
    const otherLine = getLineOnScreen(canvas, getSeasonOneName(4), 'S01E04')
    const getLooks = () => [
      getComputedStyle(line.curve).strokeWidth,
      getComputedStyle(line.group).opacity,
      getComputedStyle(otherLine.group).opacity,
    ]
    await expect(getLooks()).toEqual(['1.5px', '1', '1'])

    await expectWhileHovered(getFileTreeRowByName(canvas, name), async () => {
      await waitFor(() => expect(getLooks()).toEqual(['3px', '1', '0.16']))
    })

    // The lines have their own looks again after the pointer left the row.
    await waitFor(() => expect(getLooks()).toEqual(['1.5px', '1', '1']))
  },
}
