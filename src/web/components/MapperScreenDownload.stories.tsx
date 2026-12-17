import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, waitFor, within } from 'storybook/test'
import { findTorrentFile } from '../dropped-files'
import {
  expectNotCovered,
  findOpenDialog,
  findStackWithToast,
  finishAnimation,
  finishAnimationsNamed,
  getAnimationNames,
  getFileTreeRowByName,
  getFileTreeRows,
  getFooterFactTexts,
  getRowControls,
  getUser,
  pressBehindTheMapper,
} from '../stories/assertions'
import {
  FOLDER,
  FOLLOW_SWITCH_NAME,
  MAPPER_SCREEN_META,
  MapperScreenStory,
  REFUSAL_TEXT,
  expectFillsTheWindow,
  findMapper,
  getNumberingSelect,
} from '../stories/mapper-screen'
import type { PreviewAnswer } from '../api'
import type { MapperInput } from '../mapper-state'
import {
  MAPPER_LOADING,
  PREVIEW_ANSWER,
  PREVIEW_OF_A_SOURCE,
  PREVIEW_OF_A_SOURCE_WITH_A_REMOVED_LINK,
  SOURCE_INPUT,
  TOP_FOLDER,
  createLoadedMapper,
  getNumberedName,
  getNumberedPath,
  getSeasonOneName,
} from '../stories/preview-fixture'

const meta = {
  ...MAPPER_SCREEN_META,
  title: 'Screens/MapperScreen/Download',
} satisfies Meta<typeof MapperScreenStory>

export default meta
type Story = StoryObj<typeof meta>

/**
 * The number of buttons of the narrow mapper beside the confirm button. The head has 3 buttons and the tools bar
 * has 12, with the 2 of the range control for the one ticked file. The tree has a button for each of its
 * 2 folders and a picker button for each of its 3 videos.
 */
const NARROW_BUTTON_COUNT = 20

/** From 768 px the tools bar also has the 2 buttons of the view switch. */
const WIDE_BUTTON_COUNT = 22

/**
 * Presses the confirm button and asserts the busy mapper: 'Starting', and no control that works.
 * Returns the confirm button and the controls that worked before the press.
 */
async function expectBusyAfterAConfirmPress(
  { canvas, userEvent, args }: Pick<Parameters<NonNullable<Story['play']>>[0], 'canvas' | 'userEvent' | 'args'>,
  mapper: HTMLDialogElement,
  buttonCount: number,
) {
  const user = await getUser(userEvent)
  const confirmButton = canvas.getByRole('button', { name: 'Download 1 episode' })
  const controls = within(mapper)
  const otherButtons = controls.getAllByRole('button').filter((button) => button !== confirmButton)
  await expect(otherButtons).toHaveLength(buttonCount)
  await expect(otherButtons).toContain(controls.getByRole('button', { name: 'Map 1 file' }))
  // The tree has a check box for each of its 2 folders, and a check box and a code field for each of its 3 videos.
  // The numbering select is a combo box like the 3 code fields. The footer has the follow switch.
  const otherControls = [
    ...otherButtons,
    ...controls.getAllByRole('checkbox'),
    ...controls.getAllByRole('combobox'),
    controls.getByRole('switch', { name: FOLLOW_SWITCH_NAME }),
  ]
  await expect(otherControls).toHaveLength(buttonCount + 10)
  // Undo and Redo have no step, and the folder 'Fonts' holds no video for its check box.
  const controlsThatWorked = otherControls.filter((control) => !control.matches(':disabled'))
  await expect(controlsThatWorked).toHaveLength(buttonCount + 7)

  await user.click(confirmButton)

  await expect(confirmButton).toHaveAccessibleName('Starting')
  await expect(confirmButton).toHaveAttribute('aria-busy', 'true')
  await expect(confirmButton).toHaveAttribute('aria-disabled', 'true')
  await expect(confirmButton).toHaveFocus()
  for (const control of otherControls) await expect(control).toBeDisabled()

  await user.keyboard('{Enter}')
  await user.keyboard('{Escape}')
  await expect(args.onDownload).toHaveBeenCalledTimes(1)
  await expect(args.onClose).not.toHaveBeenCalled()
  await expect(mapper.open).toBe(true)
  await expect(mapper.getAnimations()).toHaveLength(0)
  return { confirmButton, controlsThatWorked }
}

export const WideListDownloadRequestRunning: Story = {
  play: async (context) => {
    const mapper = await findMapper(context.canvas, 'Map files to episodes of Moonlit Harbor')
    await expectBusyAfterAConfirmPress(context, mapper, WIDE_BUTTON_COUNT)
    // The rows and the facts of the footer stay as they were.
    await expect(getFileTreeRows(context.canvas)).toHaveLength(7)
    await expect(context.canvas.queryByRole('alert')).toBeNull()
  },
}

export const NarrowListDownloadRequestRunning: Story = {
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async (context) => {
    const mapper = await findMapper(context.canvas, 'Map files to episodes of Moonlit Harbor')
    await expectFillsTheWindow(mapper)
    const { confirmButton } = await expectBusyAfterAConfirmPress(context, mapper, NARROW_BUTTON_COUNT)
    // The footer has one column, and the confirm button takes its width.
    const box = confirmButton.getBoundingClientRect()
    await expect([box.left, box.width]).toEqual([16, 343])
    await expect(mapper.scrollWidth).toBe(375)
  },
}

export const TheDownloadWasRefused: Story = {
  play: async (context) => {
    const { canvas, userEvent, args } = context
    const mapper = await findMapper(canvas, 'Map files to episodes of Moonlit Harbor')
    const busyMapper = await expectBusyAfterAConfirmPress(context, mapper, WIDE_BUTTON_COUNT)
    const { confirmButton, controlsThatWorked } = busyMapper

    pressBehindTheMapper(canvas, 'Let the download be refused')

    // The error text in the footer names the file, and the mapper stays open with its rows.
    await expect(await canvas.findByRole('alert')).toHaveTextContent(REFUSAL_TEXT)
    await expect(mapper.open).toBe(true)
    await expect(getFileTreeRows(canvas)).toHaveLength(7)
    await expect(args.onClose).not.toHaveBeenCalled()
    // Every control works again, and the focus is still on the confirm button.
    await expect(confirmButton).toHaveAccessibleName('Download 1 episode')
    await expect(confirmButton).not.toHaveAttribute('aria-disabled')
    await expect(confirmButton).toHaveFocus()
    for (const control of controlsThatWorked) await expect(control).toBeEnabled()

    // The next press sends the request again, and the error text of the last request is gone.
    await (await getUser(userEvent)).click(confirmButton)
    await expect(args.onDownload).toHaveBeenCalledTimes(2)
    await expect(canvas.queryByRole('alert')).toBeNull()
  },
}

export const TheMapperClosesAfterTheDownloadStarted: Story = {
  play: async (context) => {
    const { canvas } = context
    const mapper = await findMapper(canvas, 'Map files to episodes of Moonlit Harbor')
    await expectBusyAfterAConfirmPress(context, mapper, WIDE_BUTTON_COUNT)

    pressBehindTheMapper(canvas, 'Let the download start')

    await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull())
  },
}

export const TheResultToastAppearsAfterTheMapperHasLeft: Story = {
  play: async (context) => {
    const { canvas } = context
    const mapper = await findMapper(canvas, 'Map files to episodes of Moonlit Harbor')
    await expectBusyAfterAConfirmPress(context, mapper, WIDE_BUTTON_COUNT)
    const message = 'Moonlit Harbor: the download of S01E06 started.'

    pressBehindTheMapper(canvas, 'Let the download start')

    // The modal mapper makes the page inert until its exit ends, and a toast there cannot be reached. The story
    // holds the exit, so that it can look at the page during the exit.
    const exit = await waitFor(() => {
      const animations = mapper.getAnimations()
      if (animations.length === 0) throw new Error('The exit of the mapper has not started.')
      return animations
    })
    for (const animation of exit) animation.pause()
    await expect(within(document.body).queryByText(message)).toBeNull()
    for (const animation of exit) animation.finish()

    const stack = await findStackWithToast(document.body, message)
    const closeButton = within(stack).getByRole('button', { name: 'Close' })
    closeButton.focus()
    await expect(closeButton).toHaveFocus()
  },
}

export const TheEpisodePickerClosesWhenTheDownloadRequestStarts: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await findMapper(canvas, 'Map files to episodes of Moonlit Harbor')
    const fileName = 'Moonlit Harbor - S01E06.mkv'
    await (await getUser(userEvent)).click(getRowControls(canvas, fileName).pickerButton)
    const picker = await findOpenDialog(canvas, `Choose the episode for ${fileName}`)

    // The confirm button is behind the picker, where only a script click reaches it.
    pressBehindTheMapper(canvas, 'Download 1 episode')

    await waitFor(() => expect(picker.open).toBe(false))
    await expect(args.onDownload).toHaveBeenCalledTimes(1)
    await expect(args.onAction).not.toHaveBeenCalled()
    await expect(canvas.getByRole('button', { name: 'Starting' })).toHaveAttribute('aria-busy', 'true')

    // The picker stays closed when the mapper can be used again.
    pressBehindTheMapper(canvas, 'Let the download be refused')
    await waitFor(() => expect(canvas.getByRole('button', { name: 'Download 1 episode' })).toBeEnabled())
    await expect(picker.open).toBe(false)
  },
}

export const TheFocusStaysInABusyMapperAfterAChangedRow: Story = {
  play: async ({ canvas, userEvent }) => {
    const mapper = await findMapper(canvas, 'Map files to episodes of Moonlit Harbor')
    const { checkbox, codeField } = getRowControls(canvas, 'Moonlit Harbor - S01E06.mkv')
    const user = await getUser(userEvent)
    // Two presses leave the file ticked, and its row is the row that the last action changed.
    await user.click(checkbox)
    await user.click(checkbox)
    codeField.focus()

    // A press that does not move the focus, like the press of an assistive tool. The code field gets disabled.
    pressBehindTheMapper(canvas, 'Download 1 episode')

    await canvas.findByRole('button', { name: 'Starting' })
    await waitFor(() => expect(mapper).toContainElement(document.activeElement as HTMLElement))
  },
}

/** The default selection of this preview ticks no file, and its torrent cannot be followed. */
const PREVIEW_WITHOUT_SELECTION = {
  ...PREVIEW_ANSWER,
  topicUrl: null,
  canBeFollowed: false,
  files: PREVIEW_ANSWER.files.map((file) => ({ ...file, video: file.video && { ...file.video, isSelected: false } })),
}

export const NoSelectedFileDisablesTheConfirmButton: Story = {
  args: { state: createLoadedMapper(PREVIEW_WITHOUT_SELECTION) },
  play: async ({ canvas, userEvent, args }) => {
    await findMapper(canvas, 'Map files to episodes of Moonlit Harbor')
    const confirmButton = canvas.getByRole('button', { name: 'Select files to download' })
    await expect(confirmButton).toBeDisabled()
    await expect(getFooterFactTexts(canvas)).toEqual(['0 files', '0 KB with subtitles and fonts'])
    // The torrent has no topic link and no download link, so the follow switch is off and cannot be used.
    const followSwitch = canvas.getByRole('switch', { name: FOLLOW_SWITCH_NAME })
    await expect(followSwitch).not.toBeChecked()
    await expect(followSwitch).toBeDisabled()

    await userEvent.click(confirmButton)

    await expect(args.onDownload).not.toHaveBeenCalled()
  },
}

const FILES_WITHOUT_A_TICK = [5, 6].map((number) => ({
  path: `${FOLDER}/Moonlit Harbor - S01E0${number}.mkv`,
  code: `S01E0${number}`,
  isSelected: false,
  isMadeByHand: false,
}))

export const AConfirmPressWithoutASelectedFileAddsTheTopicAsASource: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, 'Map files to episodes of Moonlit Harbor')
    // The series is followed and continuing, and the topic can be followed, so the switch is on when the preview opens.
    await expect(canvas.getByRole('switch', { name: FOLLOW_SWITCH_NAME })).toBeChecked()
    const confirmButton = canvas.getByRole('button', { name: 'Download 1 episode' })

    await user.click(canvas.getByRole('button', { name: 'Select none' }))
    await expect(confirmButton).toHaveAccessibleName('Add as a source')
    await expect(confirmButton).toBeEnabled()
    await user.click(confirmButton)

    await expect(args.onDownload).toHaveBeenCalledTimes(1)
    await expect(args.onDownload).toHaveBeenCalledWith({
      seriesId: 101,
      infoHash: '89abcdef0123456789abcdef0123456789abcdef',
      numbering: { kind: 'season', seasonNumber: 1, isChosenByOwner: false },
      isFollowOn: true,
      priority: 1,
      isNumberingUsed: false,
      // The source stores the codes of both linked files, so the request lists them without a tick.
      files: FILES_WITHOUT_A_TICK,
    })

    // The mapper closes after the answer, and the page learns when the mapper has left the screen.
    pressBehindTheMapper(canvas, 'Let the download start')
    await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(args.onExitEnd).toHaveBeenCalledTimes(1))
  },
}

export const AddingASourceToAFollowedSeries: Story = {
  args: { sourceCount: 2 },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, 'Map files to episodes of Moonlit Harbor')
    const followSwitch = canvas.getByRole('switch', { name: 'Add as a source for Moonlit Harbor' })
    await expect(followSwitch).toBeChecked()
    await expect(followSwitch).toHaveAccessibleDescription(
      'Moonlit Harbor has 2 sources. Each new episode downloads from the source that has it first. ' +
        'A tie goes to the source with the higher priority, and then to the source with the higher rank.',
    )
    // A ticked file with an episode gives the label of a download, also for a followed series.
    const confirmButton = canvas.getByRole('button', { name: 'Download 1 episode' })

    await user.click(canvas.getByRole('button', { name: 'Select none' }))
    await expect(confirmButton).toHaveAccessibleName('Add as a source')
    await user.click(confirmButton)

    await expect(args.onDownload).toHaveBeenCalledTimes(1)
    await expect(args.onDownload).toHaveBeenCalledWith(
      expect.objectContaining({ seriesId: 101, isFollowOn: true, files: FILES_WITHOUT_A_TICK }),
    )
  },
}

const ALREADY_A_SOURCE_TEXT =
  'This topic is already a source of Paper Lanterns. Turn off "Add as a source" to download from it.'

export const ATopicThatIsASourceOfAnotherFollowedSeries: Story = {
  args: { refusalText: ALREADY_A_SOURCE_TEXT },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapper(canvas, 'Map files to episodes of Moonlit Harbor')
    // Only the server knows the sources of the other series, so the switch is on and can be used.
    const followSwitch = canvas.getByRole('switch', { name: FOLLOW_SWITCH_NAME })
    await expect(followSwitch).toBeChecked()
    await expect(followSwitch).toBeEnabled()
    const confirmButton = canvas.getByRole('button', { name: 'Download 1 episode' })
    await user.click(confirmButton)
    await expect(args.onDownload).toHaveBeenLastCalledWith(expect.objectContaining({ isFollowOn: true }))

    pressBehindTheMapper(canvas, 'Let the download be refused')

    // The error text in the footer names the series that has the topic, and the mapper stays open.
    await expect(await canvas.findByRole('alert')).toHaveTextContent(ALREADY_A_SOURCE_TEXT)
    await expect(mapper.open).toBe(true)
    await expect(followSwitch).toBeEnabled()
    await expect(followSwitch).toBeChecked()

    // With the switch off the same request downloads the file without a new source.
    await user.click(followSwitch)
    await expect(followSwitch).not.toBeChecked()
    await user.click(confirmButton)
    await expect(args.onDownload).toHaveBeenCalledTimes(2)
    await expect(args.onDownload).toHaveBeenLastCalledWith(expect.objectContaining({ isFollowOn: false }))
    await expect(canvas.queryByRole('alert')).toBeNull()
  },
}

const SEASON_ONE_FILES_WITHOUT_A_TICK = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((number) => ({
  path: `${TOP_FOLDER}/Season 1/${getSeasonOneName(number)}`,
  code: `S01E${String(number).padStart(2, '0')}`,
  isSelected: false,
  isMadeByHand: false,
}))

export const MapperOfAnExistingSource: Story = {
  args: { state: createLoadedMapper(PREVIEW_OF_A_SOURCE, SOURCE_INPUT), sourceCount: 2 },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, 'Map files to episodes of Moonlit Harbor')
    await expect(canvas.getByText('Preview')).toBeVisible()
    await expect(canvas.queryByRole('switch')).toBeNull()
    await expect(getNumberingSelect(canvas)).toHaveDisplayValue('Season 2')
    await expect(
      canvas.getByText('Bare numbers are episodes of season 2. This numbering comes from the source.'),
    ).toBeVisible()
    // No file is ticked, so the button saves the mapping. The torrent also holds unmapped videos, and the label
    // names no count of them.
    await expect(getFooterFactTexts(canvas)).toEqual(['0 files', '0 KB with subtitles and fonts'])
    const confirmButton = canvas.getByRole('button', { name: 'Save the mapping' })
    await expect(confirmButton).toBeEnabled()

    await user.click(confirmButton)

    await expect(args.onDownload).toHaveBeenCalledTimes(1)
    await expect(args.onDownload).toHaveBeenCalledWith({
      seriesId: 101,
      infoHash: '89abcdef0123456789abcdef0123456789abcdef',
      numbering: { kind: 'season', seasonNumber: 2, isChosenByOwner: false },
      isFollowOn: false,
      isNumberingUsed: false,
      files: SEASON_ONE_FILES_WITHOUT_A_TICK,
    })
  },
}

export const MapperOfAnExistingSourceWithALinkThatTheOwnerRemovedEarlier: Story = {
  args: { state: createLoadedMapper(PREVIEW_OF_A_SOURCE_WITH_A_REMOVED_LINK, SOURCE_INPUT) },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, 'Map files to episodes of Moonlit Harbor')
    const fileOf08 = getRowControls(canvas, getNumberedName('08'))
    await expect(fileOf08.codeField).toHaveValue('')
    await expect(fileOf08.checkbox).not.toBeChecked()
    const row = within(getFileTreeRowByName(canvas, getNumberedName('08')))
    await expect(row.getByText('Not mapped')).toBeVisible()
    await expect(row.getByText('link removed by hand')).toBeVisible()
    const fileOf09 = getRowControls(canvas, getNumberedName('09'))
    await expect(fileOf09.codeField).toHaveValue('S02E09')
    await expect(fileOf09.checkbox).toBeChecked()
    await expect(canvas.getByRole('button', { name: 'Undo' })).toBeDisabled()
    await expect(canvas.queryByRole('switch')).toBeNull()

    // The removed link is an unmapped video, and only this label names the count of them.
    await user.click(canvas.getByRole('button', { name: 'Download 1 episode, 1 not mapped' }))

    const removedLink = { path: getNumberedPath('08'), code: '', isSelected: false, isMadeByHand: true }
    await expect(args.onDownload).toHaveBeenCalledTimes(1)
    await expect(args.onDownload).toHaveBeenCalledWith(
      expect.objectContaining({ isFollowOn: false, files: expect.arrayContaining([removedLink]) }),
    )
  },
}

export const AToastIsVisibleAboveTheMapper: Story = {
  args: {
    toasts: [{ id: 3, ...findTorrentFile(['Moonlit Harbor S01.torrent', 'notes.txt'])!.toast! }],
  },
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapper(canvas, 'Map files to episodes of Moonlit Harbor')
    await expectFillsTheWindow(mapper)
    // The stack moves into the mapper after its entry, and is drawn above its content.
    const stack = await within(mapper).findByRole('status', { name: 'Messages' })
    const message = within(stack).getByText(
      'Previewing Moonlit Harbor S01.torrent. These files were ignored: notes.txt.',
    )
    finishAnimationsNamed('toast-enter')
    await expectNotCovered(message)

    await user.click(within(stack).getByRole('button', { name: 'Close' }))
    await finishAnimation(stack, 'toast-leave')

    await waitFor(() => expect(args.onDismissToast).toHaveBeenCalledWith(3))
  },
}

export const AClosedMapperKeepsItsContentDuringTheExit: Story = {
  args: { state: MAPPER_LOADING },
  play: async ({ canvas, args }) => {
    const mapper = await findMapper(canvas, 'Moonlit Harbor')
    pressBehindTheMapper(canvas, 'Let the preview load')
    await canvas.findByRole('region', { name: 'Torrent' })

    // A call without a pointer, so that no time passes before the story stops the exit animation.
    canvas.getByRole<HTMLButtonElement>('button', { name: 'Close' }).click()

    await waitFor(() => expect(getAnimationNames(mapper)).toEqual(['mapper-scale-out']))
    const exit = mapper.getAnimations()[0]!
    exit.pause()
    await expect(args.onClose).toHaveBeenCalledTimes(1)
    await expect(canvas.getByRole('heading', { name: 'Map files to episodes of Moonlit Harbor' })).toBeInTheDocument()
    await expect(getFileTreeRows(canvas)).toHaveLength(7)
    exit.finish()
    await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull())
  },
}

/** The preview of a search for season 1, which has no missing episode. The service selected every file of the season. */
const REPLACEMENT_PREVIEW: PreviewAnswer = {
  ...PREVIEW_ANSWER,
  files: PREVIEW_ANSWER.files.map((file) =>
    file.video === null || file.video.code === null ? file : { ...file, video: { ...file.video, isSelected: true } },
  ),
  episodes: PREVIEW_ANSWER.episodes.map((episode) => ({ ...episode, status: 'have' })),
}
const REPLACEMENT_INPUT: MapperInput = {
  kind: 'searchResult',
  id: 31,
  provider: 'rutracker',
  isMagnet: false,
  seasonNumber: 1,
  isReplacement: true,
}

export const AReplacementSelectsTheWholeSeasonAndTheOwnerDeselectsOneEpisode: Story = {
  args: { state: createLoadedMapper(REPLACEMENT_PREVIEW, REPLACEMENT_INPUT) },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, 'Map files to episodes of Moonlit Harbor')
    const firstName = 'Moonlit Harbor - S01E05.mkv'
    const secondName = 'Moonlit Harbor - S01E06.mkv'
    await expect(canvas.getByRole('checkbox', { name: `Select ${firstName}` })).toBeChecked()
    await expect(canvas.getByRole('checkbox', { name: `Select ${secondName}` })).toBeChecked()
    // The owner replaces the files on purpose, so the notice about episodes that have files does not show.
    await expect(canvas.queryByText('The mapping holds nothing that Sonarr is missing')).toBeNull()

    await user.click(canvas.getByRole('checkbox', { name: `Select ${firstName}` }))
    await expect(canvas.getByRole('checkbox', { name: `Select ${firstName}` })).not.toBeChecked()
    await user.click(canvas.getByRole('button', { name: 'Download 1 episode' }))

    await expect(args.onDownload).toHaveBeenCalledWith(
      expect.objectContaining({
        files: [
          { path: `${FOLDER}/${firstName}`, code: 'S01E05', isSelected: false, isMadeByHand: false },
          { path: `${FOLDER}/${secondName}`, code: 'S01E06', isSelected: true, isMadeByHand: false },
        ],
      }),
    )
  },
}

const PRIORITY_FIELD_NAME = 'Priority of the new source'
const PRIORITY_HELP = 'A higher priority replaces unwatched episodes. Equal priorities do not replace each other.'

export const ThePriorityOfTheNewSourceStartsAtOneAndGoesWithTheRequest: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, 'Map files to episodes of Moonlit Harbor')
    const field = canvas.getByRole('spinbutton', { name: PRIORITY_FIELD_NAME })
    await expect(field).toHaveValue(1)
    await expect(field).toHaveAttribute('min', '0')
    await expect(field).toHaveAttribute('max', '99')
    await expect(canvas.getAllByText(PRIORITY_HELP)).toHaveLength(1)

    await user.clear(field)
    await user.type(field, '23')
    await user.click(canvas.getByRole('button', { name: 'Download 1 episode' }))

    await expect(args.onDownload).toHaveBeenCalledTimes(1)
    await expect(args.onDownload).toHaveBeenCalledWith(expect.objectContaining({ isFollowOn: true, priority: 23 }))
  },
}

export const TheSwitchOffHidesThePriorityAndTheRequestSendsNone: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, 'Map files to episodes of Moonlit Harbor')
    const field = canvas.getByRole('spinbutton', { name: PRIORITY_FIELD_NAME })
    await user.clear(field)
    await user.type(field, '23')

    await user.click(canvas.getByRole('switch', { name: FOLLOW_SWITCH_NAME }))

    await expect(canvas.queryByRole('spinbutton', { name: PRIORITY_FIELD_NAME })).toBeNull()
    await user.click(canvas.getByRole('button', { name: 'Download 1 episode' }))
    await expect(args.onDownload).toHaveBeenLastCalledWith(expect.objectContaining({ isFollowOn: false }))
    await expect(args.onDownload.mock.calls[0]![0]).not.toHaveProperty('priority')
  },
}

export const ThePriorityStaysWhenTheSwitchGoesOffAndOn: Story = {
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, 'Map files to episodes of Moonlit Harbor')
    const field = canvas.getByRole('spinbutton', { name: PRIORITY_FIELD_NAME })
    await user.clear(field)
    await user.type(field, '23')

    await user.click(canvas.getByRole('switch', { name: FOLLOW_SWITCH_NAME }))
    await user.click(canvas.getByRole('switch', { name: FOLLOW_SWITCH_NAME }))

    await expect(canvas.getByRole('spinbutton', { name: PRIORITY_FIELD_NAME })).toHaveValue(23)
  },
}

export const ANewStateAnswerWithAnotherSourceCountKeepsTheTypedPriority: Story = {
  render: (args) => {
    const [sourceCount, setSourceCount] = useState(args.sourceCount)
    return (
      <>
        <MapperScreenStory {...args} sourceCount={sourceCount} />
        <button type="button" onClick={() => setSourceCount(3)}>
          Give the next state answer
        </button>
      </>
    )
  },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, 'Map files to episodes of Moonlit Harbor')
    const field = canvas.getByRole('spinbutton', { name: PRIORITY_FIELD_NAME })
    await user.clear(field)
    await user.type(field, '23')

    canvas.getByRole<HTMLButtonElement>('button', { name: 'Give the next state answer' }).click()

    await waitFor(() =>
      expect(canvas.getByRole('switch', { name: FOLLOW_SWITCH_NAME })).toHaveAccessibleDescription(/has 3 sources/),
    )
    await expect(canvas.getByRole('spinbutton', { name: PRIORITY_FIELD_NAME })).toHaveValue(23)
    await expect(canvas.getByRole('spinbutton', { name: PRIORITY_FIELD_NAME })).toHaveFocus()
  },
}

export const ThePriorityFieldIsReadOnlyWhileTheDownloadRequestRuns: Story = {
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, 'Map files to episodes of Moonlit Harbor')
    const field = canvas.getByRole('spinbutton', { name: PRIORITY_FIELD_NAME })
    await expect(field).not.toHaveAttribute('readonly')

    await user.click(canvas.getByRole('button', { name: 'Download 1 episode' }))

    await expect(field).toHaveAttribute('readonly')
    await expect(field).toHaveAttribute('aria-busy', 'true')
    await user.type(field, '5')
    await expect(field).toHaveValue(1)
  },
}

export const EachInvalidPriorityStopsTheConfirm: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, 'Map files to episodes of Moonlit Harbor')
    const field = canvas.getByRole('spinbutton', { name: PRIORITY_FIELD_NAME })
    const confirmButton = canvas.getByRole('button', { name: 'Download 1 episode' })

    for (const text of ['', '1.5', '1e1', '-1', '100']) {
      await user.clear(field)
      if (text !== '') await user.type(field, text)
      await expect(field).toHaveAttribute('aria-invalid', 'true')
      await expect(field).toHaveAccessibleDescription(`Enter a whole number from 0 to 99. ${PRIORITY_HELP}`)

      await user.click(confirmButton)

      await expect(args.onDownload).not.toHaveBeenCalled()
      await expect(field).toHaveFocus()
      await expect(confirmButton).not.toHaveAttribute('aria-busy')
    }

    await user.clear(field)
    await user.type(field, '4')
    await user.click(confirmButton)
    await expect(args.onDownload).toHaveBeenCalledWith(expect.objectContaining({ priority: 4 }))
  },
}

export const NoPriorityFieldForAnExistingSource: Story = {
  args: { state: createLoadedMapper(PREVIEW_OF_A_SOURCE, SOURCE_INPUT), sourceCount: 2 },
  play: async ({ canvas }) => {
    await findMapper(canvas, 'Map files to episodes of Moonlit Harbor')

    await expect(canvas.queryByRole('spinbutton', { name: PRIORITY_FIELD_NAME })).toBeNull()
    await expect(canvas.queryByText(PRIORITY_HELP)).toBeNull()
  },
}

export const NoPriorityFieldForATopicThatCannotBeFollowed: Story = {
  args: { state: createLoadedMapper({ ...PREVIEW_ANSWER, canBeFollowed: false }, SOURCE_INPUT), sourceCount: 0 },
  play: async ({ canvas }) => {
    await findMapper(canvas, 'Map files to episodes of Moonlit Harbor')

    await expect(canvas.getByRole('switch', { name: FOLLOW_SWITCH_NAME })).toBeDisabled()
    await expect(canvas.queryByRole('spinbutton', { name: PRIORITY_FIELD_NAME })).toBeNull()
  },
}

export const NoPriorityFieldForASeriesThatIsNotFollowed: Story = {
  args: { state: createLoadedMapper({ ...PREVIEW_ANSWER, isSeriesFollowed: false }, SOURCE_INPUT), sourceCount: 0 },
  play: async ({ canvas }) => {
    await findMapper(canvas, 'Map files to episodes of Moonlit Harbor')

    await expect(canvas.queryByRole('switch', { name: FOLLOW_SWITCH_NAME })).toBeNull()
    await expect(canvas.queryByRole('spinbutton', { name: PRIORITY_FIELD_NAME })).toBeNull()
  },
}

export const ThePriorityFieldOnANarrowScreen: Story = {
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, 'Map files to episodes of Moonlit Harbor')
    const field = canvas.getByRole('spinbutton', { name: PRIORITY_FIELD_NAME })
    await user.clear(field)

    const footer = canvas.getByRole('dialog').querySelector('.mapper-footer')!
    await expect(footer.scrollWidth).toBeLessThanOrEqual(footer.clientWidth)
    await expect(canvas.getByText('Enter a whole number from 0 to 99.').getBoundingClientRect().right).toBeLessThanOrEqual(
      footer.getBoundingClientRect().right,
    )
    await expect(field.getBoundingClientRect().height).toBeGreaterThanOrEqual(40)
  },
}

/**
 * The footer of a followed series with 2 sources has the longest help text of the switch and the priority field.
 * On a narrow window the priority field sits in the row of the facts, and the confirm button is inside the window.
 */
async function expectTheFooterFitsTheWindow(
  { canvas, userEvent }: Pick<Parameters<NonNullable<Story['play']>>[0], 'canvas' | 'userEvent'>,
  maxFooterHeight: number,
) {
  const user = await getUser(userEvent)
  await findMapper(canvas, 'Map files to episodes of Moonlit Harbor')
  const footer = canvas.getByRole('dialog').querySelector('.mapper-footer')!
  const confirmButton = canvas.getByRole('button', { name: 'Download 1 episode' })
  const field = canvas.getByRole('spinbutton', { name: PRIORITY_FIELD_NAME })

  const box = confirmButton.getBoundingClientRect()
  await expect([box.left >= 0, box.top >= 0, box.right <= window.innerWidth, box.bottom <= window.innerHeight]).toEqual([
    true,
    true,
    true,
    true,
  ])
  await expect(footer.getBoundingClientRect().height).toBeLessThanOrEqual(maxFooterHeight)
  // The help text is for assistive technology only, and the field links to it.
  await expect(canvas.getByText(PRIORITY_HELP).getBoundingClientRect().width).toBeLessThanOrEqual(1)
  await expect(field).toHaveAccessibleDescription(PRIORITY_HELP)
  // The field stands in the row of the facts.
  const factsBox = footer.querySelector('.fact-list')!.getBoundingClientRect()
  await expect(Math.abs(field.getBoundingClientRect().top - factsBox.top)).toBeLessThanOrEqual(factsBox.height)
  await expect(field.getBoundingClientRect().height).toBeGreaterThanOrEqual(40)

  await user.clear(field)
  const error = canvas.getByText('Enter a whole number from 0 to 99.')
  const footerBox = footer.getBoundingClientRect()
  const errorBox = error.getBoundingClientRect()
  await expect(errorBox.top).toBeGreaterThanOrEqual(field.getBoundingClientRect().bottom)
  await expect([errorBox.top >= footerBox.top, errorBox.bottom <= footerBox.bottom]).toEqual([true, true])
  await expect(errorBox.right).toBeLessThanOrEqual(footerBox.right)

  // A window that is too low for the footer scrolls the footer, so the button stays reachable.
  confirmButton.scrollIntoView({ block: 'nearest' })
  const buttonBox = confirmButton.getBoundingClientRect()
  await expect(error.getBoundingClientRect().bottom).toBeLessThanOrEqual(buttonBox.top)
  await expect([buttonBox.top >= footerBox.top, buttonBox.bottom <= footerBox.bottom]).toEqual([true, true])
  await expect(buttonBox.bottom).toBeLessThanOrEqual(window.innerHeight)
}

export const TheFooterFitsAWindowOf375By667: Story = {
  args: { sourceCount: 2 },
  globals: { viewport: { value: 'height667', isRotated: false } },
  // The footer is at most 208 px high.
  play: (context) => expectTheFooterFitsTheWindow(context, 208),
}

export const TheFooterFitsAWindowOf360By640: Story = {
  args: { sourceCount: 2 },
  globals: { viewport: { value: 'height640', isRotated: false } },
  // The footer is at most 226 px high.
  play: (context) => expectTheFooterFitsTheWindow(context, 226),
}
