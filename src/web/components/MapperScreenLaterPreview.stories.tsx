import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor, within } from 'storybook/test'
import type { PreviewAnswer, PreviewRequest } from '../api'
import { applyPreviewResult, startPreviewOverRows } from '../mapper-state'
import type { MapperState } from '../mapper-state'
import {
  expectNoProblemList,
  findOpenDialog,
  findProblemList,
  getFileTreeRowByName,
  getFileTreeRowTexts,
  getFileTreeRows,
  getRowControls,
  getUser,
  pressBehindTheMapper,
} from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import {
  BUSY_MARK_NAME,
  KEPT_PREVIEW_REQUEST,
  MAPPER_LOADING_AGAIN,
  MAPPER_SCREEN_META,
  MAPPING_TITLE,
  MapperScreenStory,
  NO_ANSWER_TEXT,
  REFUSAL_TEXT,
  SEASON_FOLDERS_MAPPER,
  SEASON_ONE,
  SEASON_ONE_LINE,
  SEASON_TWO_LINE,
  expectFillsTheWindow,
  findMapper,
  getCountingLinks,
  getNumberingControl,
  getNumberingSelect,
  getPickerName,
  getTree,
  typeCode,
} from '../stories/mapper-screen'
import {
  NAME_OF_FILE_13,
  SEASON_FOLDERS_PREVIEW,
  SEASON_ONE_CHOSEN_PREVIEW,
  SEASON_TWO_CHOSEN_PREVIEW,
  createCountingPreview,
  createLoadedMapper,
  getCountingName,
  getNumberedName,
} from '../stories/preview-fixture'

const meta = {
  ...MAPPER_SCREEN_META,
  title: 'Screens/MapperScreen/LaterPreview',
} satisfies Meta<typeof MapperScreenStory>

export default meta
type Story = StoryObj<typeof meta>

const MAPPER_WITH_FAILED_LATER_PREVIEW = applyPreviewResult(
  MAPPER_LOADING_AGAIN,
  MAPPER_LOADING_AGAIN.id,
  MAPPER_LOADING_AGAIN.requestNumber,
  { errorText: NO_ANSWER_TEXT },
)

export const WideListLoadingAgain: Story = {
  args: { state: MAPPER_LOADING_AGAIN, answerPreview: () => SEASON_ONE_CHOSEN_PREVIEW },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, MAPPING_TITLE)
    const busyMark = canvas.getByRole('progressbar', { name: BUSY_MARK_NAME })
    await expect(busyMark).toBeVisible()
    await expect(getNumberingControl(canvas)).toHaveAttribute('aria-busy', 'true')
    await expect(canvas.getByRole('button', { name: 'Ask Sonarr again' })).toHaveAttribute('aria-busy', 'true')
    // The rows are about to change, so the confirm button waits for the answer.
    await expect(canvas.getByRole('button', { name: 'Download 2 episodes' })).toBeDisabled()
    // The control shows the pick of the owner. The rows and the numbering line are those of the preview before.
    await expect(getNumberingSelect(canvas)).toHaveDisplayValue('Season 1')
    await expect(canvas.getByText(SEASON_TWO_LINE)).toBeVisible()
    await expect(getFileTreeRows(canvas)).toHaveLength(30)
    const fileOf08 = getRowControls(canvas, getNumberedName('08'))
    await expect(fileOf08.codeField).toHaveValue('S02E08')
    await expect(fileOf08.checkbox).toBeChecked()
    await expect(canvas.queryByRole('alert')).toBeNull()

    // The rows stay in use during the load, and the load itself adds no history step.
    const undo = canvas.getByRole('button', { name: 'Undo' })
    await expect(undo).toBeDisabled()
    await user.click(fileOf08.checkbox)
    await expect(fileOf08.checkbox).not.toBeChecked()
    await expect(undo).toBeEnabled()

    pressBehindTheMapper(canvas, 'Let the preview load')

    await waitFor(() => expect(canvas.queryByRole('progressbar')).toBeNull())
    await expect(canvas.getByText(SEASON_ONE_LINE)).toBeVisible()
    await expect(fileOf08.codeField).toHaveValue('S01E08')
    await expect(getNumberingControl(canvas)).toHaveAttribute('aria-busy', 'false')
  },
}

export const WideListALaterPreviewFailed: Story = {
  args: { state: SEASON_FOLDERS_MAPPER, answerPreview: () => SEASON_ONE_CHOSEN_PREVIEW },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, MAPPING_TITLE)
    // The owner links one file by hand, ticks another file and then changes the numbering.
    await typeCode(canvas, user, getNumberedName('07'), 's2e10')
    const fileOf07 = getRowControls(canvas, getNumberedName('07'))
    const fileOf05 = getRowControls(canvas, getNumberedName('05'))
    await user.click(fileOf05.checkbox)
    const select = getNumberingSelect(canvas)
    await userEvent.selectOptions(select, 'Season 1')
    await expect(canvas.getByRole('progressbar', { name: BUSY_MARK_NAME })).toBeVisible()

    pressBehindTheMapper(canvas, 'Let the preview fail')

    // The banner stands under the tools bar and above the rows, and it has 'Try again' alone.
    const banner = await canvas.findByRole('alert')
    await expect(banner).toHaveTextContent('The preview did not load')
    await expect(banner).toHaveTextContent(NO_ANSWER_TEXT)
    await expect(within(banner).getAllByRole('button').map((button) => button.textContent)).toEqual(['Try again'])
    const bannerBox = banner.getBoundingClientRect()
    const lastTool = canvas.getByRole('button', { name: 'Ask Sonarr again' }).getBoundingClientRect()
    await expect(bannerBox.top).toBeGreaterThanOrEqual(lastTool.bottom)
    await expect(bannerBox.bottom).toBeLessThanOrEqual(getTree(canvas).getBoundingClientRect().top)
    await expect(canvas.queryByRole('progressbar')).toBeNull()

    // The old rows stay with the link made by hand, the ticks and the history.
    await expect(fileOf07.codeField).toHaveValue('S02E10')
    await expect(fileOf07.checkbox).toBeChecked()
    await expect(fileOf05.checkbox).toBeChecked()
    await expect(getRowControls(canvas, getNumberedName('06')).codeField).toHaveValue('S02E06')
    const undo = canvas.getByRole('button', { name: 'Undo' })
    await expect(undo).toBeEnabled()
    // The control and the numbering line show the numbering of the old rows again.
    await expect(select).toHaveDisplayValue('Automatic')
    await expect(canvas.getByText(SEASON_TWO_LINE)).toBeVisible()

    // 'Try again' sends the failed request again, with the numbering that the owner had picked.
    const tryAgain = within(banner).getByRole('button', { name: 'Try again' })
    await user.click(tryAgain)
    await expect(args.onLaterPreview).toHaveBeenLastCalledWith({ kind: 'tryAgain' })
    await expect(args.onPreviewRequest).toHaveBeenCalledTimes(2)
    await expect(args.onPreviewRequest).toHaveBeenLastCalledWith({
      ...KEPT_PREVIEW_REQUEST,
      numbering: SEASON_ONE,
      isNumberingChosenByOwner: true,
    })
    await expect(tryAgain).toHaveAttribute('aria-busy', 'true')
    await expect(tryAgain).toHaveFocus()
    await expect(select).toHaveDisplayValue('Season 1')

    pressBehindTheMapper(canvas, 'Let the preview load')

    // The preview that loads removes the banner. The link made by hand and its tick are still there.
    await waitFor(() => expect(canvas.queryByRole('alert')).toBeNull())
    await expect(canvas.getByText(SEASON_ONE_LINE)).toBeVisible()
    await expect(fileOf07.codeField).toHaveValue('S02E10')
    await expect(fileOf07.checkbox).toBeChecked()
    // The owner changed no link of the file 05, so its link and its tick come from the new answer.
    await expect(fileOf05.codeField).toHaveValue('S01E05')
    await expect(fileOf05.checkbox).not.toBeChecked()
    // The button left with the banner. The focus is on the first row that the load changed.
    await expect(fileOf05.checkbox).toHaveFocus()
    // The undo restores the step before the tick of the file 05: the ticks of the files 07, 08 and 09.
    await user.click(undo)
    await expect(fileOf05.checkbox).not.toBeChecked()
    await expect(getRowControls(canvas, getNumberedName('08')).checkbox).toBeChecked()
    await expect(fileOf07.codeField).toHaveValue('S02E10')
    await expect(fileOf07.checkbox).toBeChecked()
  },
}

export const NarrowListLoadingAgain: Story = {
  args: { state: MAPPER_LOADING_AGAIN },
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas }) => {
    const mapper = await findMapper(canvas, MAPPING_TITLE)
    await expectFillsTheWindow(mapper)
    const busyMark = canvas.getByRole('progressbar', { name: BUSY_MARK_NAME })
    await expect(busyMark).toBeVisible()
    const busyBox = busyMark.getBoundingClientRect()
    await expect([busyBox.left, busyBox.width]).toEqual([0, 375])
    // The mark lies on the top edge of the old rows.
    await expect(busyBox.top).toBe(getTree(canvas).getBoundingClientRect().top)
    await expect(getNumberingControl(canvas)).toHaveAttribute('aria-busy', 'true')
    await expect(getNumberingSelect(canvas)).toHaveDisplayValue('Season 1')
    await expect(getFileTreeRows(canvas)).toHaveLength(30)
    await expect(getRowControls(canvas, getNumberedName('08')).codeField).toHaveValue('S02E08')
    await expect(mapper.scrollWidth).toBe(375)
  },
}

export const NarrowListALaterPreviewFailed: Story = {
  args: { state: MAPPER_WITH_FAILED_LATER_PREVIEW },
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas }) => {
    const mapper = await findMapper(canvas, MAPPING_TITLE)
    await expectFillsTheWindow(mapper)
    const banner = canvas.getByRole('alert')
    await expect(banner).toHaveTextContent('The preview did not load')
    await expect(banner).toHaveTextContent(NO_ANSWER_TEXT)
    await expect(within(banner).getAllByRole('button').map((button) => button.textContent)).toEqual(['Try again'])
    const bannerBox = banner.getBoundingClientRect()
    await expect(bannerBox.left).toBeGreaterThanOrEqual(0)
    await expect(bannerBox.right).toBeLessThanOrEqual(375)
    // The banner stands under the whole tools bar and above the rows.
    const lastTool = canvas.getByRole('button', { name: 'Ask Sonarr again' }).getBoundingClientRect()
    await expect(bannerBox.top).toBeGreaterThanOrEqual(lastTool.bottom)
    await expect(bannerBox.bottom).toBeLessThanOrEqual(getTree(canvas).getBoundingClientRect().top)

    await expect(canvas.queryByRole('progressbar')).toBeNull()
    await expect(getNumberingSelect(canvas)).toHaveDisplayValue('Automatic')
    await expect(canvas.getByText(SEASON_TWO_LINE)).toBeVisible()
    const fileOf08 = getRowControls(canvas, getNumberedName('08'))
    await expect(fileOf08.codeField).toHaveValue('S02E08')
    await expect(fileOf08.checkbox).toBeChecked()
    await expect(mapper.scrollWidth).toBe(375)
  },
}

export const TheConfirmButtonWaitsWhileThePreviewLoadsAgain: Story = {
  args: { state: SEASON_FOLDERS_MAPPER, answerPreview: () => SEASON_FOLDERS_PREVIEW },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, MAPPING_TITLE)
    const confirmButton = canvas.getByRole<HTMLButtonElement>('button', { name: 'Download 2 episodes' })
    await expect(confirmButton).toBeEnabled()

    await user.click(canvas.getByRole('button', { name: 'Ask Sonarr again' }))

    await expect(canvas.getByRole('progressbar', { name: BUSY_MARK_NAME })).toBeVisible()
    await expect(confirmButton).toBeDisabled()
    // A press that needs no pointer, like the press of an assistive tool, sends no download request.
    confirmButton.click()
    await expect(args.onDownload).not.toHaveBeenCalled()
    await expect(confirmButton).toHaveAccessibleName('Download 2 episodes')

    pressBehindTheMapper(canvas, 'Let the preview load')

    await waitFor(() => expect(confirmButton).toBeEnabled())
    await user.click(confirmButton)
    await expect(args.onDownload).toHaveBeenCalledTimes(1)
  },
}

const ASK_SONARR_AGAIN = { kind: 'askSonarrAgain' } as const

/** The owner chose 'Absolute numbers' from S02E08 for the torrent that counts from 1 again, and a later load failed. */
function createCountingMapperWithFailedLaterPreview(): MapperState {
  const loaded = createLoadedMapper(createCountingPreview({ ...startAt(2, 8), isChosenByOwner: true }))
  const loading = startPreviewOverRows(loaded, ASK_SONARR_AGAIN)
  return applyPreviewResult(loading, loading.id, loading.requestNumber, { errorText: NO_ANSWER_TEXT })!
}

export const ABusyMapperDisablesTheNumberingAskSonarrAgainAndTryAgain: Story = {
  args: { state: createCountingMapperWithFailedLaterPreview() },
  play: async ({ canvas, userEvent, args }) => {
    await findMapper(canvas, MAPPING_TITLE)
    const controls = [
      getNumberingSelect(canvas),
      canvas.getByRole('button', { name: 'Number 1 is episode: S02E08' }),
      canvas.getByRole('button', { name: 'Ask Sonarr again' }),
      within(canvas.getByRole('alert')).getByRole('button', { name: 'Try again' }),
    ]
    for (const control of controls) await expect(control).toBeEnabled()

    await (await getUser(userEvent)).click(canvas.getByRole('button', { name: 'Download 2 episodes' }))

    await expect(canvas.getByRole('button', { name: 'Starting' })).toHaveAttribute('aria-busy', 'true')
    for (const control of controls) await expect(control).toBeDisabled()
    // A press that needs no pointer starts no preview.
    for (const control of controls) control.click()
    await expect(args.onLaterPreview).not.toHaveBeenCalled()
    await expect(canvas.queryByRole('dialog', { name: 'Number 1 is episode' })).toBeNull()
    // The banner of the failed preview stays, with its text.
    await expect(canvas.getByRole('alert')).toHaveTextContent(NO_ANSWER_TEXT)

    pressBehindTheMapper(canvas, 'Let the download be refused')

    await canvas.findByText(REFUSAL_TEXT)
    for (const control of controls) await expect(control).toBeEnabled()
  },
}

export const TheStartEpisodePickerClosesWhenTheDownloadRequestStarts: Story = {
  args: { state: createLoadedMapper(createCountingPreview({ ...startAt(2, 8), isChosenByOwner: true })) },
  play: async ({ canvas, userEvent, args }) => {
    await findMapper(canvas, MAPPING_TITLE)
    await (await getUser(userEvent)).click(canvas.getByRole('button', { name: 'Number 1 is episode: S02E08' }))
    const picker = await findOpenDialog(canvas, 'Number 1 is episode')

    // The confirm button is behind the picker, where only a script click reaches it.
    pressBehindTheMapper(canvas, 'Download 2 episodes')

    await waitFor(() => expect(picker.open).toBe(false))
    await expect(args.onDownload).toHaveBeenCalledTimes(1)
    await expect(args.onLaterPreview).not.toHaveBeenCalled()
    // This preview has no topic link, and the closed picker holds no control that can take the focus.
    await waitFor(() => expect(canvas.getByRole('button', { name: 'Starting' })).toHaveFocus())

    // The picker stays closed when the mapper can be used again.
    pressBehindTheMapper(canvas, 'Let the download be refused')
    await waitFor(() => expect(canvas.getByRole('button', { name: 'Download 2 episodes' })).toBeEnabled())
    await expect(picker.open).toBe(false)
  },
}

const COUNTING_PREVIEW_REQUEST = {
  seriesId: 101,
  input: { kind: 'torrentFile', data: 'ZDQ6aW5mb2U=' },
  infoHash: 'c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00',
}

const ABSOLUTE_LINE_START = 'Bare numbers are absolute numbers that count from the start episode'

/** Stands in for the server: the answer for the torrent that counts from 1 again, mapped with the request. */
function answerCountingPreview({ numbering }: PreviewRequest): PreviewAnswer {
  const isAbsolute = numbering?.kind === 'absolute'
  return createCountingPreview(isAbsolute ? { ...numbering, isChosenByOwner: true } : { kind: 'automatic' })
}

function startAt(seasonNumber: number, episodeNumber: number) {
  return { kind: 'absolute', startEpisode: { seasonNumber, episodeNumber } } as const
}

async function pickStartEpisode(canvas: StoryCanvas, user: Awaited<ReturnType<typeof getUser>>, cellName: string) {
  await user.click(canvas.getByRole('button', { name: /^Number 1 is episode: / }))
  const picker = await findOpenDialog(canvas, 'Number 1 is episode')
  await user.click(within(picker).getByRole('button', { name: cellName }))
  await waitFor(() => expect(canvas.queryByRole('dialog', { name: 'Number 1 is episode' })).toBeNull())
}

export const AbsoluteNumbersWithAStartEpisode: Story = {
  args: {
    state: createLoadedMapper(createCountingPreview({ kind: 'automatic' })),
    answerPreview: answerCountingPreview,
  },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, MAPPING_TITLE)
    // The torrent counts from 1 again, and no name gives a season. 'Automatic' counts from the first episode.
    await expect(
      canvas.getByText(
        'Bare numbers are absolute numbers that count from the first episode of the series. No season was found.',
      ),
    ).toBeVisible()
    await expect(getCountingLinks(canvas)).toEqual([
      ['S01E01', false],
      ['S01E02', false],
      ['S01E03', false],
    ])
    const select = getNumberingSelect(canvas)

    await userEvent.selectOptions(select, 'Absolute numbers')

    // The start episode is the first episode of the series until the owner picks another one.
    const absoluteNumbers = { kind: 'setNumbering', numbering: { kind: 'absolute' } }
    await expect(args.onLaterPreview).toHaveBeenLastCalledWith(absoluteNumbers)
    await expect(args.onPreviewRequest).toHaveBeenLastCalledWith({
      ...COUNTING_PREVIEW_REQUEST,
      numbering: startAt(1, 1),
      isNumberingChosenByOwner: true,
    })
    pressBehindTheMapper(canvas, 'Let the preview load')
    const startButton = await canvas.findByRole('button', { name: 'Number 1 is episode: S01E01' })
    await expect(canvas.getByText(`${ABSOLUTE_LINE_START} S01E01 #1. This numbering is your choice.`)).toBeVisible()
    await expect(select).toHaveFocus()

    await pickStartEpisode(canvas, user, 'S02E08, #20, Missing')

    await expect(args.onLaterPreview).toHaveBeenLastCalledWith({
      kind: 'setStartEpisode',
      startEpisode: { seasonNumber: 2, episodeNumber: 8 },
    })
    await expect(args.onPreviewRequest).toHaveBeenCalledTimes(2)
    await expect(args.onPreviewRequest).toHaveBeenLastCalledWith({
      ...COUNTING_PREVIEW_REQUEST,
      numbering: startAt(2, 8),
      isNumberingChosenByOwner: true,
    })
    pressBehindTheMapper(canvas, 'Let the preview load')

    // The numbering line names the start episode and its origin, and the control prints the code and the number.
    const line = `${ABSOLUTE_LINE_START} S02E08 #20. This numbering is your choice.`
    await expect(await canvas.findByText(line)).toBeVisible()
    await expect(startButton).toHaveAccessibleName('Number 1 is episode: S02E08')
    await expect(within(startButton).getByText('#20')).toBeVisible()
    await expect(startButton).toHaveFocus()
    // Every file is on its episode. The episodes 8 and 9 are missing, and the episode 10 has not aired.
    await expect(getCountingLinks(canvas)).toEqual([
      ['S02E08', true],
      ['S02E09', true],
      ['S02E10', false],
    ])
    // Each row prints the absolute number of its episode.
    const texts = [1, 2, 3].map((bareNumber) => getFileTreeRowTexts(canvas, getCountingName(bareNumber)).slice(1))
    await expect(texts).toEqual([
      ['Downloads', '1.4 GB', '01, #20', 'Choose'],
      ['Downloads', '1.4 GB', '02, #21', 'Choose'],
      ['Linked, not selected', '1.4 GB', '03, #22', 'Choose'],
    ])
  },
}

export const AStartEpisodeThatSonarrDoesNotHave: Story = {
  args: {
    state: createLoadedMapper(createCountingPreview({ ...startAt(9, 1), isChosenByOwner: true })),
    answerPreview: answerCountingPreview,
  },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, MAPPING_TITLE)
    const startButton = canvas.getByRole('button', { name: 'Number 1 is episode: Choose' })
    await expect(startButton).toHaveTextContent(/^Choose$/)
    await expect(canvas.getByText(`${ABSOLUTE_LINE_START} S09E01. This numbering is your choice.`)).toBeVisible()
    // Every absolute bare number is an unmapped file, and its reason names the start episode.
    for (const bareNumber of [1, 2, 3]) {
      const row = within(getFileTreeRowByName(canvas, getCountingName(bareNumber)))
      await expect(row.getByText('Not mapped')).toBeVisible()
      await expect(row.getByText('Sonarr has no start episode S09E01')).toBeVisible()
    }
    await expect(canvas.getByRole('button', { name: 'Not mapped 3' })).toBeVisible()

    // Escape closes only the picker of the start episode, and the mapper stays open.
    await user.click(startButton)
    await findOpenDialog(canvas, 'Number 1 is episode')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(canvas.queryByRole('dialog', { name: 'Number 1 is episode' })).toBeNull())
    await expect(args.onClose).not.toHaveBeenCalled()
    await expect(args.onLaterPreview).not.toHaveBeenCalled()
    await expect(startButton).toHaveFocus()

    await pickStartEpisode(canvas, user, 'S01E01, #1, In Sonarr')

    await expect(args.onPreviewRequest).toHaveBeenLastCalledWith({
      ...COUNTING_PREVIEW_REQUEST,
      numbering: startAt(1, 1),
      isNumberingChosenByOwner: true,
    })
    pressBehindTheMapper(canvas, 'Let the preview load')
    await canvas.findByRole('button', { name: 'Number 1 is episode: S01E01' })
    await expect(getCountingLinks(canvas)).toEqual([
      ['S01E01', false],
      ['S01E02', false],
      ['S01E03', false],
    ])
    await expect(canvas.getByRole('button', { name: 'Not mapped 0' })).toBeVisible()
  },
}

export const SeasonWithABareNumberThatTheSeasonDoesNotHave: Story = {
  args: { state: createLoadedMapper(SEASON_TWO_CHOSEN_PREVIEW) },
  play: async ({ canvas }) => {
    await findMapper(canvas, MAPPING_TITLE)
    await expect(getNumberingSelect(canvas)).toHaveDisplayValue('Season 2')
    const line = 'Bare numbers are episodes of season 2. This numbering is your choice.'
    await expect(canvas.getByText(line)).toBeVisible()
    await expect(canvas.queryByRole('button', { name: /^Number 1 is episode: / })).toBeNull()
    // A bare number that the season has is an episode of the season.
    await expect(getRowControls(canvas, getNumberedName('08')).codeField).toHaveValue('S02E08')

    // Season 2 has 12 episodes. The number 13 is not read as an absolute number, so the file is unmapped.
    const row = within(getFileTreeRowByName(canvas, NAME_OF_FILE_13))
    await expect(row.getByText('Not mapped')).toBeVisible()
    await expect(row.getByText('Season 2 has no episode 13')).toBeVisible()
    const fileOf13 = getRowControls(canvas, NAME_OF_FILE_13)
    await expect(fileOf13.codeField).toHaveValue('')
    await expect(fileOf13.checkbox).not.toBeChecked()
    await expect(canvas.getByRole('button', { name: 'Not mapped 1' })).toBeVisible()
  },
}

export const AfterAChangeOfTheNumberingTheRowsKeepTheChangesMadeByHand: Story = {
  args: { state: SEASON_FOLDERS_MAPPER, answerPreview: () => SEASON_ONE_CHOSEN_PREVIEW },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, MAPPING_TITLE)
    // The toast of a removed link has a button with the same name.
    const undo = canvas.getByRole('button', { name: 'Undo' })
    // The owner sets the link of the file 07 and removes the link of the file 08.
    await typeCode(canvas, user, getNumberedName('07'), 's2e10')
    await typeCode(canvas, user, getNumberedName('08'), '')
    const fileOf07 = getRowControls(canvas, getNumberedName('07'))
    const fileOf08 = getRowControls(canvas, getNumberedName('08'))
    const fileOf09 = getRowControls(canvas, getNumberedName('09'))
    const select = getNumberingSelect(canvas)

    await userEvent.selectOptions(select, 'Season 1')

    // One request goes out: the first input, the series, the info hash of the kept preview and the choice.
    await expect(args.onLaterPreview).toHaveBeenCalledWith({ kind: 'setNumbering', numbering: SEASON_ONE })
    await expect(args.onPreviewRequest).toHaveBeenCalledTimes(1)
    await expect(args.onPreviewRequest).toHaveBeenCalledWith({
      ...KEPT_PREVIEW_REQUEST,
      numbering: SEASON_ONE,
      isNumberingChosenByOwner: true,
    })
    // The page maps no file by itself: the rows are the old ones until the answer arrives.
    await expect(canvas.getByRole('progressbar', { name: BUSY_MARK_NAME })).toBeVisible()
    await expect(fileOf09.codeField).toHaveValue('S02E09')

    pressBehindTheMapper(canvas, 'Let the preview load')

    await waitFor(() => expect(canvas.queryByRole('progressbar')).toBeNull())
    await expect(canvas.getByText(SEASON_ONE_LINE)).toBeVisible()
    await expect(select).toHaveDisplayValue('Season 1')
    // The focus stays on the control that the owner changed.
    await expect(select).toHaveFocus()
    // The changes made by hand stay by file path, with their ticks.
    await expect(fileOf07.codeField).toHaveValue('S02E10')
    await expect(fileOf07.checkbox).toBeChecked()
    await expect(fileOf08.codeField).toHaveValue('')
    await expect(fileOf08.checkbox).not.toBeChecked()
    const rowOf08 = within(getFileTreeRowByName(canvas, getNumberedName('08')))
    await expect(rowOf08.getByText('link removed by hand')).toBeVisible()
    // Every other file takes its link and its tick from the new answer.
    await expect(fileOf09.codeField).toHaveValue('S01E09')
    await expect(fileOf09.checkbox).not.toBeChecked()

    // The history has the two steps of the owner and no step of the load.
    await user.click(undo)
    await expect(fileOf08.codeField).toHaveValue('S01E08')
    await expect(fileOf07.codeField).toHaveValue('S02E10')
    await user.click(undo)
    await expect(fileOf07.codeField).toHaveValue('S01E07')
    await expect(undo).toBeDisabled()
  },
}

export const AfterAskSonarrAgainTheChangesMadeByHandStay: Story = {
  args: { state: SEASON_FOLDERS_MAPPER, answerPreview: () => SEASON_FOLDERS_PREVIEW },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, MAPPING_TITLE)
    await typeCode(canvas, user, getNumberedName('07'), 's2e10')
    const fileOf07 = getRowControls(canvas, getNumberedName('07'))
    const askSonarrAgain = canvas.getByRole('button', { name: 'Ask Sonarr again' })

    await user.click(askSonarrAgain)

    // The mapper asks nothing: the request goes out at once, and no question opens above the mapper.
    await expect(args.onLaterPreview).toHaveBeenCalledWith({ kind: 'askSonarrAgain' })
    await expect(args.onPreviewRequest).toHaveBeenCalledWith(KEPT_PREVIEW_REQUEST)
    await expect(canvas.getAllByRole('dialog')).toHaveLength(1)
    await expect(askSonarrAgain).toHaveAttribute('aria-busy', 'true')
    await expect(canvas.getByRole('progressbar', { name: BUSY_MARK_NAME })).toBeVisible()

    pressBehindTheMapper(canvas, 'Let the preview load')

    await waitFor(() => expect(askSonarrAgain).not.toHaveAttribute('aria-busy'))
    await expect(askSonarrAgain).toHaveFocus()
    await expect(canvas.getByText(SEASON_TWO_LINE)).toBeVisible()
    await expect(fileOf07.codeField).toHaveValue('S02E10')
    await expect(fileOf07.checkbox).toBeChecked()
    // The history is the one before the load: one undo takes the link of the owner back and empties it.
    const undo = canvas.getByRole('button', { name: 'Undo' })
    await user.click(undo)
    await expect(fileOf07.codeField).toHaveValue('S02E07')
    await expect(undo).toBeDisabled()
  },
}

const PREVIEW_WITHOUT_S02E10: PreviewAnswer = {
  ...SEASON_FOLDERS_PREVIEW,
  episodes: SEASON_FOLDERS_PREVIEW.episodes.filter((episode) => episode.code !== 'S02E10'),
}

export const ALinkMadeByHandToAnEpisodeThatSonarrLostStopsTheDownload: Story = {
  args: { state: SEASON_FOLDERS_MAPPER, answerPreview: () => PREVIEW_WITHOUT_S02E10 },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, MAPPING_TITLE)
    // The owner links the file 07 to S02E10 and clears its tick. Sonarr then no longer has S02E10.
    await typeCode(canvas, user, getNumberedName('07'), 's2e10')
    const fileOf07 = getRowControls(canvas, getNumberedName('07'))
    await user.click(fileOf07.checkbox)
    await user.click(canvas.getByRole('button', { name: 'Ask Sonarr again' }))
    pressBehindTheMapper(canvas, 'Let the preview load')
    await waitFor(() => expect(canvas.queryByRole('progressbar')).toBeNull())

    // The row keeps the link made by hand as not mapped, with the reason.
    const row = within(getFileTreeRowByName(canvas, getNumberedName('07')))
    await expect(row.getByText('Not mapped')).toBeVisible()
    await expect(row.getByText('Sonarr has no episode S02E10')).toBeVisible()
    await expect(row.queryByText('link removed by hand')).toBeNull()
    await expect(fileOf07.codeField).toHaveValue('')
    await expect(fileOf07.checkbox).not.toBeChecked()

    await user.click(canvas.getByRole('button', { name: 'Download 2 episodes, 1 not mapped' }))

    const list = await findProblemList(canvas)
    await expect(list).toHaveTextContent(
      `${getNumberedName('07')} has a link made by hand, and Sonarr has no episode S02E10. ` +
        'Link it to another episode or remove the link.',
    )
    await expect(args.onDownload).not.toHaveBeenCalled()

    // The picker can remove the link made by hand, and the problem ends with it.
    await user.click(fileOf07.pickerButton)
    const picker = await findOpenDialog(canvas, getPickerName(getNumberedName('07')))
    await user.click(within(picker).getByRole('button', { name: 'Remove the link' }))
    await expect(row.getByText('link removed by hand')).toBeVisible()
    await expectNoProblemList(canvas)
    await canvas.findByText(`Removed the link of ${getNumberedName('07')} to S02E10.`)
  },
}

export const TheSourcePriorityStaysOverALaterPreview: Story = {
  args: { state: SEASON_FOLDERS_MAPPER, answerPreview: () => SEASON_ONE_CHOSEN_PREVIEW, sourceCount: 1 },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, MAPPING_TITLE)
    const field = canvas.getByRole('spinbutton', { name: 'Priority of the new source' })
    await user.clear(field)
    await user.type(field, '23')

    await userEvent.selectOptions(getNumberingSelect(canvas), 'Season 1')
    pressBehindTheMapper(canvas, 'Let the preview load')

    await waitFor(() => expect(canvas.queryByRole('progressbar')).toBeNull())
    await expect(canvas.getByRole('spinbutton', { name: 'Priority of the new source' })).toHaveValue(23)
  },
}
