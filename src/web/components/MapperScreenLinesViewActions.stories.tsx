import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor, within } from 'storybook/test'
import type { PreviewAnswer } from '../api'
import {
  expectArmedOutline,
  expectFileTreeRows,
  expectNotCovered,
  findStackWithToast,
  getCenter,
  getEpisodeRow,
  getFilePort,
  getFileTreeRowByName,
  getFileTreeRowTexts,
  getRingCenter,
  getRowControls,
  getSeasonHeader,
  getTimerDuration,
  getUser,
  getViewSwitch,
  isStoryTest,
  scriptPointer,
} from '../stories/assertions'
import {
  FOLLOW_SWITCH_NAME,
  LINES_MAPPER,
  MAPPER_SCREEN_META,
  MAPPING_TITLE,
  MapperScreenStory,
  NAME_OF_S01E01,
  QUESTION,
  expectLinesView,
  expectListView,
  findMapper,
  getTree,
} from '../stories/mapper-screen'
import {
  NO_NUMBER,
  SEASON_FOLDERS_PREVIEW,
  TOP_FOLDER,
  createLoadedMapper,
  createSharedFile,
  createVideoFile,
  getNumberedName,
  getSeasonOneName,
} from '../stories/preview-fixture'

const meta = {
  ...MAPPER_SCREEN_META,
  title: 'Screens/MapperScreen/LinesViewActions',
} satisfies Meta<typeof MapperScreenStory>

export default meta
type Story = StoryObj<typeof meta>

export const AFileIsArmedAndLinkedWithTheKeyboardAlone: Story = {
  args: { state: LINES_MAPPER },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapper(canvas, MAPPING_TITLE)
    await expectLinesView(canvas)
    const nameOfS01E12 = getSeasonOneName(12)
    const path = `${TOP_FOLDER}/Season 1/${nameOfS01E12}`
    const port = getFilePort(canvas, nameOfS01E12)
    const { checkbox, codeField } = getRowControls(canvas, nameOfS01E12)
    const [rowOfS02E01, rowOfS02E02] = [getEpisodeRow(canvas, 'S02E01'), getEpisodeRow(canvas, 'S02E02')]

    // The Tab key goes through the head and the tools bar to the file tree, which is one stop for all its rows.
    const firstControlOfTheTree = canvas.getByRole('button', { name: `Collapse ${TOP_FOLDER}` })
    for (let press = 0; document.activeElement !== firstControlOfTheTree && press < 40; press += 1) await user.tab()
    await expect(firstControlOfTheTree).toHaveFocus()
    // The arrow key passes the folders 'Extras', 'Fonts' and 'Season 1' and the first 11 files of 'Season 1'.
    await user.keyboard('{ArrowDown}'.repeat(15))
    await expect(checkbox).toHaveFocus()
    // The controls of the row with the focus are the stops of the Tab key: the code field, and then the port.
    await user.tab()
    await user.tab()
    await expect(port).toHaveFocus()

    await user.keyboard('{Enter}')

    await expect(args.onAction).toHaveBeenLastCalledWith({ kind: 'togglePort', port: { kind: 'file', id: path } })
    await expect(port).toHaveAttribute('aria-pressed', 'true')
    // The next stop of the Tab key is the episodes column. The arrow key goes down its 12 rows of season 1 and
    // over the header of season 2 to the first episode of that season.
    await user.tab()
    await expect(canvas.getByRole('button', { name: 'Link the file to Season 1 by its number' })).toHaveFocus()
    await user.keyboard('{ArrowDown}'.repeat(14))
    await expect(rowOfS02E01).toHaveFocus()
    await expect(rowOfS02E01).toHaveAccessibleName('Link to S02E01, #13, In Sonarr, 1 linked file')

    await user.keyboard('{Shift>}{Enter}{/Shift}')
    const firstOfSeasonTwo = { seasonNumber: 2, episodeNumber: 1 }
    await expect(args.onAction).toHaveBeenLastCalledWith({ kind: 'addEpisode', path, episode: firstOfSeasonTwo })
    await expect(codeField).toHaveValue('S01E12-S02E01')
    await expect(port).toHaveAttribute('aria-pressed', 'true')
    await expect(rowOfS02E01).toHaveFocus()

    await user.keyboard('{ArrowDown}{Enter}')
    const secondOfSeasonTwo = { seasonNumber: 2, episodeNumber: 2 }
    await expect(args.onAction).toHaveBeenLastCalledWith({ kind: 'linkFile', path, episode: secondOfSeasonTwo })
    await expect(codeField).toHaveValue('S02E02')
    await expect(port).toHaveAttribute('aria-pressed', 'false')
    await waitFor(() => expect(port).toHaveFocus())
    await expect(rowOfS02E02).toHaveAccessibleName('S02E02, #14, In Sonarr, 2 linked files')

    // The mapper holds unsaved work now. Escape with an armed port only disarms it, and the mapper asks nothing.
    await user.keyboard('{Enter}')
    await expect(port).toHaveAttribute('aria-pressed', 'true')
    await user.keyboard('{Escape}')
    await expect(port).toHaveAttribute('aria-pressed', 'false')
    await expect(port).toHaveFocus()
    await expect(canvas.queryByRole('alertdialog', { name: QUESTION })).toBeNull()
    await expect(mapper.open).toBe(true)
    await expect(args.onClose).not.toHaveBeenCalled()
  },
}

export const TheToastsOfALinkThroughAnArmedPortAppearInsideTheMapper: Story = {
  args: { state: LINES_MAPPER },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapper(canvas, MAPPING_TITLE)
    const nameOf09 = getNumberedName('09')
    const port = getFilePort(canvas, nameOf09)
    const { checkbox, codeField } = getRowControls(canvas, nameOf09)
    const [rowOfS02E08, rowOfS02E10, rowOfS02E11] = ['S02E08', 'S02E10', 'S02E11'].map((code) =>
      getEpisodeRow(canvas, code),
    )
    const undo = canvas.getByRole('button', { name: 'Undo' })
    await user.click(port)
    await expect(port).toHaveAttribute('aria-pressed', 'true')

    // S02E11 does not follow S02E09, so the press with Shift changes no link, and a toast in the bad tone says why.
    await user.keyboard('{Shift>}')
    await user.click(rowOfS02E11!)
    await user.keyboard('{/Shift}')

    const refusal =
      'S02E11 was not added, because the episodes of one file must follow each other. ' +
      'Pick an episode next to S02E09.'
    const stack = await findStackWithToast(mapper, refusal)
    await expectNotCovered(within(stack).getByText(refusal))
    await expect(getTimerDuration(stack)).toBe(8000)
    await expect(codeField).toHaveValue('S02E09')
    await expect(undo).toBeDisabled()
    await expect(port).toHaveAttribute('aria-pressed', 'true')
    await expectArmedOutline(getFileTreeRowByName(canvas, nameOf09), true)

    const closeButton = within(stack).getByRole('button', { name: 'Close' })
    await expectNotCovered(closeButton)
    await user.click(closeButton)
    await waitFor(() => expect(within(stack).queryByText(refusal)).toBeNull())
    await expect(port).toHaveAttribute('aria-pressed', 'true')

    // The next press links the file. The episode has not aired, so the file keeps its tick, and a toast warns.
    await user.click(rowOfS02E10!)
    await expect(codeField).toHaveValue('S02E10')
    await expect(checkbox).toBeChecked()
    await expect(port).toHaveAttribute('aria-pressed', 'false')
    await waitFor(() => expect(port).toHaveFocus())
    const warning = 'S02E10 has not aired yet. Check that the file holds this episode.'
    await expectNotCovered(within(await findStackWithToast(mapper, warning)).getByText(warning))
    await expect(getTimerDuration(stack)).toBe(8000)

    await user.click(getFilePort(canvas, getNumberedName('07')))
    await user.click(rowOfS02E08!)
    const conflict =
      'S02E08 has 2 selected files: Moonlit Harbor - 07 [1080p].mkv, Moonlit Harbor - 08 [1080p].mkv. ' +
      'Keep one file for each episode.'
    await expectNotCovered(within(await findStackWithToast(mapper, conflict)).getByText(conflict))
    await expect(getRowControls(canvas, getNumberedName('07')).checkbox).toBeChecked()

    // Each link is one undo step: two presses on Undo restore both links, and the refused press added no step.
    await user.click(undo)
    await user.click(undo)
    await expect(getRowControls(canvas, getNumberedName('07')).codeField).toHaveValue('S02E07')
    await expect(codeField).toHaveValue('S02E09')
    await expect(undo).toBeDisabled()
  },
}

export const TheToastsOfADragActionAppearInsideTheMapper: Story = {
  args: { state: LINES_MAPPER },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapper(canvas, MAPPING_TITLE)
    const nameOfS01E02 = getSeasonOneName(2)
    const { codeField } = getRowControls(canvas, nameOfS01E02)
    const rowOfS01E02 = getEpisodeRow(canvas, 'S01E02')
    const ring = getRingCenter(rowOfS01E02)
    const { right } = canvas.getByRole('region', { name: 'Torrent' }).getBoundingClientRect()

    // The end of the line of S01E02 is dropped on empty space, between the two columns.
    scriptPointer.press(rowOfS01E02, ring)
    scriptPointer.move({ x: right + 40, y: ring.y })
    await canvas.findByText('Drop on empty space to remove the link to S01E02')
    scriptPointer.release({ x: right + 40, y: ring.y })

    const removal = `Removed the link of ${nameOfS01E02} to S01E02.`
    const stack = await findStackWithToast(mapper, removal)
    await expectNotCovered(within(stack).getByText(removal))
    await expect(getTimerDuration(stack)).toBe(6000)
    await expect(codeField).toHaveValue('')
    const undo = within(stack).getByRole('button', { name: 'Undo' })
    await expectNotCovered(undo)

    await user.click(undo)

    await expect(codeField).toHaveValue('S01E02')
    // The focus is on a control of the mapper and never on the page body.
    await expect(mapper).toContainElement(document.activeElement as HTMLElement)

    // A folder dropped on an episode gives the toast of a range action, and its button can be pressed too.
    const folderPort = canvas.getByRole('button', { name: `Map the videos in ${TOP_FOLDER}` })
    const rowOfS01E03 = getEpisodeRow(canvas, 'S01E03')
    scriptPointer.press(folderPort)
    scriptPointer.move(getCenter(rowOfS01E03))
    await canvas.findByText('Map 10 files from S01E03 by number')
    scriptPointer.release(getCenter(rowOfS01E03))

    const result = 'Mapped 10 files by number. The first is 01 on S01E03, and the last is 09 on S01E11.'
    await expectNotCovered(within(await findStackWithToast(mapper, result)).getByText(result))
    const otherMethod = within(stack).getByRole('button', { name: 'Map in name order' })
    await expectNotCovered(otherMethod)

    await user.click(otherMethod)

    const inNameOrder = 'Mapped 10 files in name order. The first is 01 on S01E03, and the last is 09 on S01E11.'
    await within(stack).findByText(inNameOrder)
    await expect(getRowControls(canvas, getNumberedName('01')).codeField).toHaveValue('S01E03')
    await expect(mapper).toContainElement(document.activeElement as HTMLElement)

    // A drop that is refused changes nothing and gives its toast inside the mapper too.
    const withShift = { shiftKey: true }
    const rowOfS01E07 = getEpisodeRow(canvas, 'S01E07')
    scriptPointer.press(getFilePort(canvas, nameOfS01E02))
    scriptPointer.move(getCenter(rowOfS01E07), withShift)
    await canvas.findByText('Not possible: the episodes do not follow each other')
    scriptPointer.release(getCenter(rowOfS01E07), withShift)

    const refusal = 'S01E07 was not added, because the episodes of one file must follow each other.'
    const refusalToast = await within(stack).findByText(`${refusal} Pick an episode next to S01E02.`)
    await expectNotCovered(refusalToast)
    await expect(codeField).toHaveValue('S01E02')
  },
}

export const AnArmedPortIsDisarmedWhenTheLinesViewGoesAway: Story = {
  args: { state: LINES_MAPPER },
  globals: { viewport: { value: 'width768', isRotated: false } },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, MAPPING_TITLE)
    await expectLinesView(canvas)
    const arm = async () => {
      const port = getFilePort(canvas, NAME_OF_S01E01)
      await user.click(port)
      await expect(port).toHaveAttribute('aria-pressed', 'true')
    }
    const expectNothingArmed = async () => {
      await expect(getFilePort(canvas, NAME_OF_S01E01)).toHaveAttribute('aria-pressed', 'false')
      await expectArmedOutline(getFileTreeRowByName(canvas, NAME_OF_S01E01), false)
      await expect(getEpisodeRow(canvas, 'S01E01')).toHaveAccessibleName('S01E01, #1, In Sonarr, 1 linked file')
    }

    await arm()
    await user.click(getViewSwitch(canvas).getByRole('button', { name: 'List' }))
    await expectListView(canvas)
    await expectArmedOutline(getFileTreeRowByName(canvas, NAME_OF_S01E01), false)
    await user.click(getViewSwitch(canvas).getByRole('button', { name: 'Lines' }))
    await expectLinesView(canvas)
    await expectNothingArmed()

    // Only the story tests can change the width of the window.
    if (!isStoryTest) return
    const { page } = await import('vitest/browser')
    await arm()
    await page.viewport(767, 900)

    await waitFor(() => expect(canvas.queryByRole('region', { name: 'Sonarr' })).toBeNull())
    await expect(args.onAction).toHaveBeenLastCalledWith({ kind: 'disarmPort' })
    await expectArmedOutline(getFileTreeRowByName(canvas, NAME_OF_S01E01), false)

    await page.viewport(768, 900)

    await canvas.findByRole('region', { name: 'Sonarr' })
    await expectLinesView(canvas)
    await expectNothingArmed()
  },
}

export const ARunningDragEndsWithoutAChangeWhenTheLinesViewGoesAway: Story = {
  args: { state: LINES_MAPPER },
  globals: { viewport: { value: 'width768', isRotated: false } },
  play: async ({ canvas, args }) => {
    await findMapper(canvas, MAPPING_TITLE)
    await expectLinesView(canvas)
    // Only the story tests can change the width of the window.
    if (!isStoryTest) return
    const { page } = await import('vitest/browser')
    const { codeField } = getRowControls(canvas, NAME_OF_S01E01)
    const rowOfS01E01 = getEpisodeRow(canvas, 'S01E01')
    const ring = getRingCenter(rowOfS01E01)
    const { right } = getTree(canvas).getBoundingClientRect()

    // The end of the line of S01E01 is dragged to empty space, where a release would remove it.
    scriptPointer.press(rowOfS01E01, ring)
    scriptPointer.move({ x: right + 40, y: ring.y })
    await canvas.findByText('Drop on empty space to remove the link to S01E01')

    await page.viewport(767, 900)

    await waitFor(() => expect(canvas.queryByRole('region', { name: 'Sonarr' })).toBeNull())
    await expect(canvas.queryByText('Drop on empty space to remove the link to S01E01')).toBeNull()
    scriptPointer.release({ x: right + 40, y: ring.y })
    await expect(args.onAction).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'removeEnd' }))
    await expect(codeField).toHaveValue('S01E01')

    await page.viewport(768, 900)
  },
}

export const TheFocusStaysInTheMapperAfterAPressInTheLinesView: Story = {
  args: { state: LINES_MAPPER },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapper(canvas, MAPPING_TITLE)
    const expectFocusOn = async (control: HTMLElement) => {
      await expect(control).toHaveFocus()
      await expect(mapper.contains(control)).toBe(true)
    }

    const seasonOne = getSeasonHeader(canvas, 'Season 1')
    await user.click(seasonOne)
    await expect(seasonOne).toHaveAttribute('aria-expanded', 'false')
    await expectFocusOn(seasonOne)

    const episodeRow = getEpisodeRow(canvas, 'S02E03')
    await user.click(episodeRow)
    await expect(episodeRow).toHaveAttribute('aria-pressed', 'true')
    await expectFocusOn(episodeRow)

    // The press on the row moved the file list to the file 03, and the seven linked files after it stand below
    // the visible part.
    const pill = await canvas.findByRole('button', { name: '7 linked files below' })
    const fileList = within(getTree(canvas)).getByRole('list')
    const scrollTopBeforeThePill = fileList.scrollTop
    await expect(scrollTopBeforeThePill).toBeGreaterThan(0)

    await user.click(pill)

    // The pill shows the next of these files, so the list moves on, and the pill stays with a lower count.
    await waitFor(() => expect(fileList.scrollTop).toBeGreaterThan(scrollTopBeforeThePill))
    await waitFor(() => expect(Number.parseInt(pill.textContent)).toBeLessThan(7))
    await expect(pill).toHaveAccessibleName(/^\d+ linked files below$/)
    await expectFocusOn(pill)

    const listButton = getViewSwitch(canvas).getByRole('button', { name: 'List' })
    await user.click(listButton)
    await expectListView(canvas)
    await expectFocusOn(listButton)
  },
}

/** The four videos of this preview have no link: three names hold no number, and season 2 has no episode 13. */
const PREVIEW_WITHOUT_AUTO_MAPPED_FILE: PreviewAnswer = {
  ...SEASON_FOLDERS_PREVIEW,
  // Each video has 1 400 000 000 bytes, and the font has 2 000 bytes.
  totalSize: 5_600_002_000,
  fileCount: 5,
  files: [
    createSharedFile(`${TOP_FOLDER}/Fonts/Harbor Sans.ttf`),
    createVideoFile(`${TOP_FOLDER}/Moonlit Harbor - Finale.mkv`, 1_400_000_000, NO_NUMBER),
    createVideoFile(`${TOP_FOLDER}/Part 1/Moonlit Harbor - Opening night.mkv`, 1_400_000_000, NO_NUMBER),
    createVideoFile(`${TOP_FOLDER}/Part 1/Moonlit Harbor - The long tide.mkv`, 1_400_000_000, NO_NUMBER),
    createVideoFile(`${TOP_FOLDER}/Part 2/Moonlit Harbor - 13.mkv`, 1_400_000_000, {
      bareNumbers: [13],
      reading: { way: 'bareNumberWithSeason', seasonNumber: 2, seasonOrigin: 'releaseName' },
      reason: { kind: 'noSuchEpisode', seasonNumber: 2, episodeNumber: 13, seasonOrigin: 'releaseName' },
    }),
  ],
}

export const NothingIsAutoMapped: Story = {
  args: { state: createLoadedMapper(PREVIEW_WITHOUT_AUTO_MAPPED_FILE) },
  play: async ({ canvas, userEvent, args }) => {
    await findMapper(canvas, MAPPING_TITLE)
    // Every folder is expanded, also the folder 'Fonts', which holds no video.
    await expectFileTreeRows(canvas, [
      [0, TOP_FOLDER],
      [1, 'Fonts'],
      [2, 'Harbor Sans.ttf'],
      [1, 'Part 1'],
      [2, 'Moonlit Harbor - Opening night.mkv'],
      [2, 'Moonlit Harbor - The long tide.mkv'],
      [1, 'Part 2'],
      [2, 'Moonlit Harbor - 13.mkv'],
      [1, 'Moonlit Harbor - Finale.mkv'],
    ])
    await expect(canvas.getAllByRole('button', { name: /^Collapse / })).toHaveLength(4)
    await expect(canvas.queryByRole('button', { name: /^Expand / })).toBeNull()

    const noNumber = ['Not mapped', '1.4 GB', 'no episode number in the name', 'Choose']
    for (const name of ['Opening night', 'The long tide', 'Finale']) {
      await expect(getFileTreeRowTexts(canvas, `Moonlit Harbor - ${name}.mkv`).slice(1)).toEqual(noNumber)
    }
    await expect(getFileTreeRowTexts(canvas, 'Moonlit Harbor - 13.mkv').slice(1)).toEqual([
      'Not mapped',
      '1.4 GB',
      '13',
      'Season 2 has no episode 13',
      'Choose',
    ])
    const tree = within(getTree(canvas))
    for (const codeField of tree.getAllByRole('combobox')) await expect(codeField).toHaveValue('')
    for (const checkbox of tree.getAllByRole('checkbox')) await expect(checkbox).not.toBeChecked()

    const filters = within(canvas.getByRole('group', { name: 'Show files' })).getAllByRole('button')
    await expect(filters.map((button) => button.textContent)).toEqual(['All4', 'Missing0', 'Not mapped4', 'Conflicts0'])

    // No file is ticked. With the follow switch on, the button adds the topic as a source without a download.
    const confirmButton = canvas.getByRole('button', { name: 'Add as a source' })
    await expect(confirmButton).toBeEnabled()
    // With the switch off nothing is selected and no source is added, so nothing can be sent.
    await (await getUser(userEvent)).click(canvas.getByRole('switch', { name: FOLLOW_SWITCH_NAME }))
    await expect(confirmButton).toHaveAccessibleName('Select files to download')
    await expect(confirmButton).toBeDisabled()
    await userEvent.click(confirmButton)
    await expect(args.onDownload).not.toHaveBeenCalled()
  },
}
