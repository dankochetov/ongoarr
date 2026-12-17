import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, waitFor, within } from 'storybook/test'
import type { PreviewAnswer } from '../api'
import { applyMapperAction } from '../mapper-actions'
import type { MapperAction } from '../mapper-actions'
import type { MappedPreview } from '../mapper-files'
import {
  expectClosedWithFocusOn,
  findOpenDialog,
  findStackWithToast,
  getFileTreeRowByName,
  getRealUser,
  getRowControls,
  getTimerDuration,
  getUser,
} from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import { MapperRowsWithState } from '../stories/MapperRowsWithState'
import {
  PREVIEW_WITH_UNMAPPED_FOLDER,
  SEASON_FOLDERS_PREVIEW,
  UNMAPPED_FOLDER,
  createLoadedMapper,
  createVideoFile,
  getNumberedName,
  getNumberedPath,
} from '../stories/preview-fixture'
import { RangeControl } from './RangeControl'

type User = Awaited<ReturnType<typeof getUser>>

const STAFF_TALK_NAME = 'Staff talk [1080p].mkv'
const NCOP_NAME = 'Moonlit Harbor - NCOP [1080p].mkv'
const NOT_AIRED_ADVICE = 'Check that the files hold these episodes.'

const onAction = fn()

/** The rows of a preview after the actions, as the mapper state holds them. */
function getMapped(preview: PreviewAnswer, ...actions: MapperAction[]): MappedPreview {
  const { step } = actions.reduce(applyMapperAction, createLoadedMapper(preview))
  if (step.kind !== 'loaded') throw new Error('The mapper shows no rows.')
  return step
}

const meta = {
  title: 'Composites/RangeControl',
  component: RangeControl,
  // The files 08 and 09 of the fixture are ticked, and S02E08 is its first missing episode.
  args: { mapped: getMapped(SEASON_FOLDERS_PREVIEW), onAction },
  globals: { viewport: { value: 'width1440', isRotated: false } },
  beforeEach: async () => {
    onAction.mockReset()
    // The real pointer rests where the story before left it. A button under the pointer has another background,
    // and a toast under the pointer stops its time.
    await (await getRealUser())?.unhover(document.body)
  },
} satisfies Meta<typeof RangeControl>

export default meta
type Story = StoryObj<typeof meta>

/**
 * The tools bar with the range control above the file tree, with the mapper state and the toasts behind them.
 * In the preview Sonarr has season 1, the files 13 to 16 of the folder 'Season 2' are unmapped, and no file is ticked.
 */
function createRowsStory(preview: PreviewAnswer = PREVIEW_WITH_UNMAPPED_FOLDER) {
  return {
    render: () => <MapperRowsWithState state={createLoadedMapper(preview)} hasToasts onAction={onAction} onOpenPicker={fn()} />,
  }
}

function getControl(canvas: StoryCanvas) {
  const control = within(canvas.getByRole('group', { name: 'Map the selected files' }))
  return {
    pickerButton: control.getByRole('button', { name: /^Choose the episode to map from/ }),
    mapButton: control.getByRole('button', { name: /^Map \d+ files?$/ }),
  }
}

/** Opens the picker of the range control and picks the episode whose button has the name. */
async function pickEpisode(canvas: StoryCanvas, user: User, cellName: string) {
  const { pickerButton } = getControl(canvas)
  await user.click(pickerButton)
  const picker = await findOpenDialog(canvas, 'Map from episode')
  await user.click(within(picker).getByRole('button', { name: cellName }))
  await expectClosedWithFocusOn(canvas, pickerButton)
}

async function tick(canvas: StoryCanvas, user: User, checkboxName: string) {
  await user.click(canvas.getByRole('checkbox', { name: checkboxName }))
}

function getCodes(canvas: StoryCanvas, numberTexts: readonly string[]): string[] {
  return numberTexts.map((numberText) => getRowControls(canvas, getNumberedName(numberText)).codeField.value)
}

export const NoVideoIsTicked: Story = {
  args: { mapped: getMapped(PREVIEW_WITH_UNMAPPED_FOLDER) },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole('group')).toBeNull()
    await expect(canvas.queryByRole('button')).toBeNull()
    await expect(canvas.queryByText('Map from')).toBeNull()
  },
}

export const AVideoIsTicked: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.getByText('Map from')).toBeVisible()
    const { pickerButton, mapButton } = getControl(canvas)
    await expect(mapButton).toHaveTextContent(/^Map 2 files$/)
    for (const button of [pickerButton, mapButton]) {
      await expect(button).toBeEnabled()
      const box = button.getBoundingClientRect()
      await expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(24)
    }

    await (await getUser(userEvent)).click(mapButton)

    const target = { seasonNumber: 2, episodeNumber: 8, code: 'S02E08', status: 'missing', absoluteNumber: 20 }
    await expect(args.onAction).toHaveBeenCalledWith({ kind: 'mapSelectedFiles', target })
    await expect(mapButton).toHaveFocus()
  },
}

export const OneTickedVideoHasTheSingularText: Story = {
  args: { mapped: getMapped(SEASON_FOLDERS_PREVIEW, { kind: 'toggleFile', path: getNumberedPath('09') }) },
  play: async ({ canvas }) => {
    await expect(getControl(canvas).mapButton).toHaveTextContent(/^Map 1 file$/)
  },
}

export const ThePickerStartsAtTheFirstMissingEpisode: Story = {
  play: async ({ canvas, userEvent }) => {
    const { pickerButton } = getControl(canvas)
    // The button prints the episode code and the absolute number of the episode.
    await expect(within(pickerButton).getByText('S02E08')).toBeVisible()
    await expect(within(pickerButton).getByText('#20')).toBeVisible()
    await expect(pickerButton).toHaveAccessibleName('Choose the episode to map from, now S02E08')

    await (await getUser(userEvent)).click(pickerButton)

    const picker = await findOpenDialog(canvas, 'Map from episode')
    const cell = within(picker).getByRole('button', { name: 'S02E08, #20, Missing' })
    await expect(cell).toHaveFocus()
    await expect(cell).toHaveAttribute('aria-pressed', 'true')
  },
}

const PREVIEW_WITH_NOTHING_MISSING: PreviewAnswer = {
  ...SEASON_FOLDERS_PREVIEW,
  episodes: SEASON_FOLDERS_PREVIEW.episodes.map((episode) =>
    episode.status === 'missing' ? { ...episode, status: 'have' } : episode,
  ),
}

export const NothingIsMissingThePickerStartsAtTheFirstEpisode: Story = {
  args: { mapped: getMapped(PREVIEW_WITH_NOTHING_MISSING) },
  play: async ({ canvas }) => {
    const { pickerButton } = getControl(canvas)
    await expect(within(pickerButton).getByText('S01E01')).toBeVisible()
    await expect(within(pickerButton).getByText('#1')).toBeVisible()
  },
}

const SPECIAL = { seasonNumber: 0, episodeNumber: 1, code: 'S00E01', status: 'have', absoluteNumber: null } as const
const PREVIEW_WITH_A_SPECIAL = { ...SEASON_FOLDERS_PREVIEW, episodes: [SPECIAL, ...SEASON_FOLDERS_PREVIEW.episodes] }

export const AnotherEpisodePicked: Story = {
  args: { mapped: getMapped(PREVIEW_WITH_A_SPECIAL) },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const { pickerButton, mapButton } = getControl(canvas)
    await user.click(pickerButton)
    const picker = await findOpenDialog(canvas, 'Map from episode')
    // The picker lists every season, also the specials. It has no hint for the Shift key and no button for a link.
    const seasonNames = within(picker).getAllByRole('heading', { level: 3 })
    await expect(seasonNames.map((heading) => heading.textContent)).toEqual(['Season 1', 'Season 2', 'Specials'])
    await expect(within(picker).queryByText(/Shift/)).toBeNull()
    await expect(within(picker).queryByRole('button', { name: 'Remove the link' })).toBeNull()

    await user.click(within(picker).getByRole('button', { name: 'S02E09, #21, Missing' }))

    await expectClosedWithFocusOn(canvas, pickerButton)
    await expect(pickerButton).toHaveTextContent(/^S02E09#21$/)
    await expect(args.onAction).not.toHaveBeenCalled()
    await user.click(mapButton)
    const target = { seasonNumber: 2, episodeNumber: 9, code: 'S02E09', status: 'missing', absoluteNumber: 21 }
    await expect(args.onAction).toHaveBeenCalledWith({ kind: 'mapSelectedFiles', target })
  },
}

export const ByNumberTheLowestFileNumberLandsOnThePickedEpisode: Story = {
  ...createRowsStory(),
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await tick(canvas, user, 'Select the videos in Season 2')
    await expect(getControl(canvas).mapButton).toHaveTextContent(/^Map 4 files$/)
    await pickEpisode(canvas, user, 'S02E09, #21, Missing')

    await user.click(getControl(canvas).mapButton)

    await user.click(canvas.getByRole('button', { name: 'Expand Season 2' }))
    await expect(getCodes(canvas, ['13', '14', '15', '16'])).toEqual(['S02E09', 'S02E10', 'S02E11', 'S02E12'])
    // S02E09 is missing and the other three episodes have not aired, so every file keeps its tick.
    await expect(getRowControls(canvas, getNumberedName('13')).checkbox).toBeChecked()
    await expect(getRowControls(canvas, getNumberedName('16')).checkbox).toBeChecked()
    const text =
      'Mapped 4 files by number. The first is 13 on S02E09, and the last is 16 on S02E12. ' +
      `S02E10, S02E11, S02E12 have not aired yet. ${NOT_AIRED_ADVICE}`
    const stack = await findStackWithToast(document.body, text)
    await expect(within(stack).getByRole('button', { name: 'Map in name order' })).toBeVisible()
    // The time of a toast in the good tone.
    await expect(getTimerDuration(stack)).toBe(5000)
  },
}

export const ATickedFileWithoutANumberMapsInNameOrder: Story = {
  ...createRowsStory(),
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await tick(canvas, user, 'Select the videos in Season 2')
    await tick(canvas, user, `Select ${STAFF_TALK_NAME}`)
    await user.click(canvas.getByRole('button', { name: 'Expand Season 2' }))

    await user.click(getControl(canvas).mapButton)

    // In name order the file without a number stands after the four files of the folder.
    await expect(getCodes(canvas, ['13', '14', '15', '16'])).toEqual(['S02E08', 'S02E09', 'S02E10', 'S02E11'])
    const staffTalk = getRowControls(canvas, STAFF_TALK_NAME)
    await expect(staffTalk.codeField).toHaveValue('S02E12')
    const text =
      `Mapped 5 files in name order. The first is 13 on S02E08, and the last is ${STAFF_TALK_NAME} on S02E12. ` +
      `S02E10, S02E11, S02E12 have not aired yet. ${NOT_AIRED_ADVICE}`
    const stack = await findStackWithToast(document.body, text)

    await user.click(within(stack).getByRole('button', { name: 'Map by number' }))

    // The file without a number has no link again and keeps its tick, and the toast counts it.
    await expect(staffTalk.codeField).toHaveValue('')
    await expect(staffTalk.checkbox).toBeChecked()
    await expect(getCodes(canvas, ['13', '14', '15', '16'])).toEqual(['S02E08', 'S02E09', 'S02E10', 'S02E11'])
    const textByNumber =
      'Mapped 4 files by number. The first is 13 on S02E08, and the last is 16 on S02E11. ' +
      '1 file was skipped, because its name has no episode number. ' +
      `S02E10, S02E11 have not aired yet. ${NOT_AIRED_ADVICE}`
    await findStackWithToast(document.body, textByNumber)
    await expect(within(stack).getByRole('button', { name: 'Map in name order' })).toBeVisible()
  },
}

const NAME_OF_TWO_EPISODES = getNumberedName('17-18')
const PREVIEW_WITH_A_FILE_OF_TWO_EPISODES: PreviewAnswer = {
  ...PREVIEW_WITH_UNMAPPED_FOLDER,
  files: [
    ...PREVIEW_WITH_UNMAPPED_FOLDER.files.slice(0, -1),
    createVideoFile(`${UNMAPPED_FOLDER}/${NAME_OF_TWO_EPISODES}`, 2_800_000_000, {
      bareNumbers: [17, 18],
      reading: { way: 'bareNumberWithSeason', seasonNumber: 2, seasonOrigin: 'folder' },
      nameSeason: 2,
      reason: { kind: 'noSuchEpisode', seasonNumber: 2, episodeNumber: 17, seasonOrigin: 'folder' },
    }),
    PREVIEW_WITH_UNMAPPED_FOLDER.files.at(-1)!,
  ],
}

export const NothingCouldBeMapped: Story = {
  ...createRowsStory(PREVIEW_WITH_A_FILE_OF_TWO_EPISODES),
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await user.click(canvas.getByRole('button', { name: 'Expand Season 2' }))
    const { checkbox, codeField } = getRowControls(canvas, NAME_OF_TWO_EPISODES)
    await user.click(checkbox)
    // The file holds two episodes, and S02E12 is the last episode of the series.
    await pickEpisode(canvas, user, 'S02E12, #24, Not aired yet')

    await user.click(getControl(canvas).mapButton)

    const text =
      'No file was mapped by number, so nothing changed. ' +
      '1 file was skipped, because its position is past the last episode. Pick an earlier episode.'
    const stack = await findStackWithToast(document.body, text)
    // The time of a toast in the bad tone. The toast offers no other method.
    await expect(getTimerDuration(stack)).toBe(8000)
    await expect(within(stack).queryByRole('button', { name: /^Map / })).toBeNull()
    await expect(codeField).toHaveValue('')
    await expect(checkbox).toBeChecked()
    await expect(within(getFileTreeRowByName(canvas, NAME_OF_TWO_EPISODES)).getByText('Not mapped')).toBeVisible()
    // The tick is the only step of the history, so one Undo empties it.
    const undo = canvas.getByRole('button', { name: 'Undo' })
    await user.click(undo)
    await expect(undo).toBeDisabled()
  },
}

export const TheFilesContinueOverASeasonEnd: Story = {
  ...createRowsStory(),
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await tick(canvas, user, 'Select the videos in Season 2')
    await user.click(canvas.getByRole('button', { name: 'Expand Season 2' }))
    await pickEpisode(canvas, user, 'S01E11, #11, In Sonarr')

    await user.click(getControl(canvas).mapButton)

    // Season 1 has 12 episodes.
    await expect(getCodes(canvas, ['13', '14', '15', '16'])).toEqual(['S01E11', 'S01E12', 'S02E01', 'S02E02'])
    const text = 'Mapped 4 files by number. The first is 13 on S01E11, and the last is 16 on S02E02.'
    await findStackWithToast(document.body, text)
    // Sonarr has the four episodes, so the files lose their ticks, and the control goes away with the last tick.
    await expect(getRowControls(canvas, getNumberedName('13')).checkbox).not.toBeChecked()
    const rowOf16 = within(getFileTreeRowByName(canvas, getNumberedName('16')))
    await expect(rowOf16.getByText('Already in Sonarr')).toBeVisible()
    await expect(canvas.queryByRole('group', { name: 'Map the selected files' })).toBeNull()
  },
}

export const GapsBetweenTheFileNumbersStayGaps: Story = {
  ...createRowsStory(),
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await user.click(canvas.getByRole('button', { name: 'Expand Season 2' }))
    for (const numberText of ['13', '14', '16']) await tick(canvas, user, `Select ${getNumberedName(numberText)}`)

    await user.click(getControl(canvas).mapButton)

    // No file gets S02E10, and file 15 was not ticked.
    await expect(getCodes(canvas, ['13', '14', '15', '16'])).toEqual(['S02E08', 'S02E09', '', 'S02E11'])
    await findStackWithToast(
      document.body,
      'Mapped 3 files by number. The first is 13 on S02E08, and the last is 16 on S02E11. ' +
        'S02E11 has not aired yet. Check that the file holds this episode.',
    )
  },
}

export const ATickedUnmappedFileTakesPart: Story = {
  ...createRowsStory(),
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const row = within(getFileTreeRowByName(canvas, STAFF_TALK_NAME))
    await expect(row.getByText('Not mapped')).toBeVisible()
    await expect(row.getByText('no episode number in the name')).toBeVisible()
    const { checkbox, codeField } = getRowControls(canvas, STAFF_TALK_NAME)
    await user.click(checkbox)
    await expect(getControl(canvas).mapButton).toHaveTextContent(/^Map 1 file$/)

    await user.click(getControl(canvas).mapButton)

    await expect(codeField).toHaveValue('S02E08')
    await expect(checkbox).toBeChecked()
    await expect(row.getByText('Downloads')).toBeVisible()
    const text = `Mapped 1 file in name order: ${STAFF_TALK_NAME} on S02E08.`
    const stack = await findStackWithToast(document.body, text)
    await expect(within(stack).getByRole('button', { name: 'Map by number' })).toBeVisible()
  },
}

export const ATickedExtraTakesPart: Story = {
  ...createRowsStory(),
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await user.click(canvas.getByRole('button', { name: 'Expand Extras' }))
    const row = within(getFileTreeRowByName(canvas, NCOP_NAME))
    await expect(row.getByText('Extra')).toBeVisible()
    const { checkbox, codeField } = getRowControls(canvas, NCOP_NAME)
    await user.click(checkbox)

    await user.click(getControl(canvas).mapButton)

    // With a link the extra is an ordinary linked file.
    await expect(codeField).toHaveValue('S02E08')
    await expect(checkbox).toBeChecked()
    await expect(row.getByText('Downloads')).toBeVisible()
    await expect(row.queryByText('Extra')).toBeNull()
    await findStackWithToast(document.body, `Mapped 1 file in name order: ${NCOP_NAME} on S02E08.`)
  },
}

export const DisabledInABusyMapper: Story = {
  args: { isDisabled: true },
  play: async ({ canvas, userEvent, args }) => {
    const { pickerButton, mapButton } = getControl(canvas)
    await expect(pickerButton).toBeDisabled()
    await expect(mapButton).toBeDisabled()

    await userEvent.click(mapButton)
    await userEvent.click(pickerButton)

    await expect(args.onAction).not.toHaveBeenCalled()
    await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull())
  },
}
