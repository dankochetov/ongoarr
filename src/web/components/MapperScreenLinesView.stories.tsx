import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor, within } from 'storybook/test'
import { applyMapperAction } from '../mapper-actions'
import type { MapperAction } from '../mapper-actions'
import { openMapper } from '../mapper-state'
import type { MapperState } from '../mapper-state'
import {
  expectFileTreeRows,
  expectNotCovered,
  findProblemList,
  getCenter,
  getEpisodeList,
  getEpisodeRow,
  getFilePort,
  getFileTreeRowByName,
  getFileTreeRowTexts,
  getFileTreeRows,
  getLineOnScreen,
  getRealUser,
  getRowControls,
  getSeasonHeader,
  getUser,
  getViewSwitch,
  isInView,
  isStoryTest,
  pressBehindTheMapper,
  queryLinkLineTitles,
  queryPills,
} from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import {
  BUSY_MARK_NAME,
  FOLDER,
  KEPT_PREVIEW_REQUEST,
  LINES_MAPPER,
  LOADING_TEXT,
  MAPPER_LOADING_AGAIN,
  MAPPER_SCREEN_META,
  MAPPER_WITH_UNMAPPED_FOLDER,
  MAPPING_TITLE,
  MapperScreenStory,
  NAME_OF_S01E01,
  NO_ANSWER_TEXT,
  PASTED_MAGNET_LINK,
  RANGE_CONTROL_NAME,
  REFUSAL_TEXT,
  SEASON_ONE,
  SEASON_ONE_LINE,
  SEASON_TWO_LINE,
  expectFillsTheWindow,
  expectLinesView,
  expectListView,
  findMapper,
  getNumberingControl,
  getNumberingSelect,
  getTree,
  typeCode,
} from '../stories/mapper-screen'
import {
  SEASON_ONE_CHOSEN_PREVIEW,
  TOP_FOLDER,
  TORRENT_FILE_INPUT,
  createFailedMapper,
  getNumberedName,
  getNumberedPath,
  showLinesView,
} from '../stories/preview-fixture'
import { expectTheTopRowStays, readTopRowIndex } from '../stories/small-window'

const meta = {
  ...MAPPER_SCREEN_META,
  title: 'Screens/MapperScreen/LinesView',
} satisfies Meta<typeof MapperScreenStory>

export default meta
type Story = StoryObj<typeof meta>

const MAGNET_TEXT = 'qBittorrent is fetching the file list. This can take up to 90 seconds.'

function applyActions(state: MapperState, ...actions: MapperAction[]): MapperState {
  return actions.reduce(applyMapperAction, state)
}

/** The skeleton of a loading preview has seven blocks at the left, seven at the right and a column between them. */
async function expectSkeletonWithThreeColumns(canvas: StoryCanvas) {
  const region = canvas.getByRole('region', { name: 'Preview' })
  await expect(region).toHaveAttribute('aria-busy', 'true')
  await expect(region.getAnimations({ subtree: true })).toHaveLength(14)
  // The tools bar and the columns show only together with the rows.
  await expect(canvas.queryByRole('group', { name: 'View' })).toBeNull()
  await expect(canvas.queryByRole('region', { name: 'Sonarr' })).toBeNull()
}

export const LinesViewLoadingForAMagnetLink: Story = {
  // A mapper of the page opens in the lines view.
  args: { state: openMapper(4, { kind: 'magnet', url: PASTED_MAGNET_LINK }, 202) },
  play: async ({ canvas }) => {
    await findMapper(canvas, 'Paper Lanterns')
    await expect(canvas.getByText(MAGNET_TEXT)).toBeVisible()
    await expectSkeletonWithThreeColumns(canvas)
  },
}

export const LinesViewLoadingForEveryOtherInput: Story = {
  args: { state: openMapper(1, TORRENT_FILE_INPUT, 101) },
  play: async ({ canvas }) => {
    await findMapper(canvas, 'Moonlit Harbor')
    await expect(canvas.getByText(LOADING_TEXT)).toBeVisible()
    await expect(canvas.queryByText(MAGNET_TEXT)).toBeNull()
    await expectSkeletonWithThreeColumns(canvas)

    pressBehindTheMapper(canvas, 'Let the preview load')

    // The rows arrive in the lines view, and the focus is on the first control of the mapper.
    await canvas.findByRole('region', { name: 'Sonarr' })
    await expectLinesView(canvas)
    await expect(canvas.getByRole('button', { name: FOLDER })).toHaveFocus()
  },
}

export const LinesViewFailedPreview: Story = {
  args: { state: showLinesView(createFailedMapper(NO_ANSWER_TEXT)) },
  play: async ({ canvas, userEvent, args }) => {
    await findMapper(canvas, 'Moonlit Harbor')
    // The banner stands in place of the rows, so the mapper has no column and no tools bar.
    await expect(canvas.getByRole('alert')).toHaveTextContent(NO_ANSWER_TEXT)
    await expect(canvas.queryByRole('heading', { level: 3 })).toBeNull()
    await expect(canvas.queryByRole('group', { name: 'View' })).toBeNull()

    await (await getUser(userEvent)).click(canvas.getByRole('button', { name: 'Try again' }))
    await expect(args.onRetry).toHaveBeenCalledTimes(1)
    await expectSkeletonWithThreeColumns(canvas)
    pressBehindTheMapper(canvas, 'Let the preview load')

    await canvas.findByRole('region', { name: 'Sonarr' })
    await expectLinesView(canvas)
  },
}

export const LinesViewLoaded: Story = {
  args: { state: LINES_MAPPER },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, MAPPING_TITLE)
    await expectLinesView(canvas)
    await expect(canvas.getByRole('button', { name: TOP_FOLDER })).toHaveFocus()

    // The file tree has a port in each of its 23 video rows, and the code fields hold the codes of the preview.
    await expect(canvas.getAllByRole('button', { name: /^Link .+ to an episode$/ })).toHaveLength(23)
    await expect(canvas.getAllByRole('combobox', { name: /^Episode code for / })).toHaveLength(23)
    await expect(getRowControls(canvas, getNumberedName('08')).codeField).toHaveValue('S02E08')
    // The default selection is ticked: the files 08 and 09, whose episodes are missing.
    const ticked = canvas.getAllByRole<HTMLInputElement>('checkbox').filter((checkbox) => checkbox.checked)
    await expect(ticked.map((checkbox) => checkbox.getAttribute('aria-label'))).toEqual([
      `Select ${getNumberedName('08')}`,
      `Select ${getNumberedName('09')}`,
    ])
    // Two videos are ticked, so the tools bar has the range control, above the columns.
    const rangeControl = canvas.getByRole('group', { name: RANGE_CONTROL_NAME })
    await expect(within(rangeControl).getByRole('button', { name: 'Map 2 files' })).toBeVisible()
    await expect(rangeControl.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      getTree(canvas).getBoundingClientRect().top,
    )

    // The episodes column shows the seasons of Sonarr with the facts of the links.
    const getRowName = (code: string) => getEpisodeRow(canvas, code).getAttribute('aria-label')
    await expect(getSeasonHeader(canvas, 'Season 1')).toHaveAccessibleName('Season 1 12 episodes')
    await expect(getSeasonHeader(canvas, 'Season 2')).toHaveAccessibleName(
      'Season 2 12 episodes, 2 of 2 missing covered',
    )
    await expect(getRowName('S02E08')).toBe('S02E08, #20, Missing, 1 linked file, downloads')
    await expect(getRowName('S02E09')).toBe('S02E09, #21, Missing, 2 linked files, downloads')
    await expect(getRowName('S02E07')).toBe('S02E07, #19, Downloading, 1 linked file')
    await expect(getRowName('S02E10')).toBe('S02E10, #22, Not aired yet')
    // The column is one stop of the Tab key.
    const columnButtons = within(getEpisodeList(canvas)).getAllByRole('button')
    await expect(columnButtons).toHaveLength(26)
    await expect(columnButtons.filter((button) => button.tabIndex === 0)).toEqual([getSeasonHeader(canvas, 'Season 1')])

    // Each of the 22 links has its line. The line of a file that Sonarr has is dashed.
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    const getLineLook = (fileName: string, code: string) => {
      const style = getComputedStyle(getLineOnScreen(canvas, fileName, code).curve)
      return [style.strokeDasharray, style.strokeWidth]
    }
    await expect(getLineLook(NAME_OF_S01E01, 'S01E01')).toEqual(['4px, 4px', '1.5px'])
    await expect(getLineLook(getNumberedName('08'), 'S02E08')).toEqual(['none', '2.5px'])

    // The check boxes and the code fields change the mapping here too, and the lines follow.
    // Both lists keep their scroll positions when the mapper draws the rows again.
    const fileList = within(getTree(canvas)).getByRole('list')
    fileList.scrollTop = 40
    getEpisodeList(canvas).scrollTop = 60
    const fileOfS01E01 = getRowControls(canvas, NAME_OF_S01E01)
    await user.click(fileOfS01E01.checkbox)
    await expect(fileOfS01E01.checkbox).toBeChecked()
    await expect([fileList.scrollTop, getEpisodeList(canvas).scrollTop]).toEqual([40, 60])
    // The pointer leaves the row, because the line of a row under the pointer is thicker.
    await ((await getRealUser()) ?? userEvent).unhover(document.body)
    const path = `${TOP_FOLDER}/Season 1/${NAME_OF_S01E01}`
    await expect(args.onAction).toHaveBeenLastCalledWith({ kind: 'toggleFile', path })
    await waitFor(() => expect(getLineLook(NAME_OF_S01E01, 'S01E01')).toEqual(['none', '2.5px']))
    await expect(getRowName('S01E01')).toBe('S01E01, #1, In Sonarr, 1 linked file, downloads')
    await user.clear(fileOfS01E01.codeField)
    await user.type(fileOfS01E01.codeField, 's1e2{Enter}')
    await expect(fileOfS01E01.codeField).toHaveValue('S01E02')
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toContain(`${NAME_OF_S01E01} to S01E02`))
    await expect(queryLinkLineTitles(canvas)).not.toContain(`${NAME_OF_S01E01} to S01E01`)
    await expect(getRowName('S01E02')).toBe('S01E02, #2, In Sonarr, 2 linked files')
    await expect(getRowName('S01E01')).toBe('S01E01, #1, In Sonarr')
  },
}

export const LinesViewWithAConflict: Story = {
  // The second version '09v2' is ticked beside its first version. The filter shows these two files, and
  // season 1 is collapsed, so that their episode stands near the top of the column.
  args: {
    state: applyActions(
      LINES_MAPPER,
      { kind: 'toggleFile', path: getNumberedPath('09v2') },
      { kind: 'setFilter', filter: 'conflicts' },
      { kind: 'toggleSeason', seasonNumber: 1 },
    ),
  },
  play: async ({ canvas, userEvent, args, globals }) => {
    await findMapper(canvas, MAPPING_TITLE)
    await expectLinesView(canvas)
    await expectFileTreeRows(canvas, [
      [0, TOP_FOLDER],
      [1, getNumberedName('09')],
      [1, getNumberedName('09v2')],
    ])
    // The two files are one conflict, because conflicts are counted in episodes.
    await expect(canvas.getByRole('button', { name: 'Conflicts 1', pressed: true })).toBeVisible()
    const episodeRow = getEpisodeRow(canvas, 'S02E09')
    episodeRow.scrollIntoView({ block: 'center' })
    await expect(episodeRow).toHaveAccessibleName(
      'S02E09, #21, Missing, 2 linked files, conflict of 2 selected files, downloads',
    )
    await expect(within(episodeRow).getByText('2 selected')).toBeVisible()
    await expect(getEpisodeRow(canvas, 'S02E08')).toHaveAccessibleName('S02E08, #20, Missing, 1 linked file, downloads')

    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(2))
    const tints = new Set([getComputedStyle(episodeRow).backgroundColor])
    for (const name of [getNumberedName('09'), getNumberedName('09v2')]) {
      const row = getFileTreeRowByName(canvas, name)
      await expect(within(row).getByText('Conflict')).toBeVisible()
      tints.add(getComputedStyle(row).backgroundColor)
      // The lines follow the scroll of the list, and then they end at the row.
      await waitFor(() => {
        const { endMarker } = getLineOnScreen(canvas, name, 'S02E09')
        expect(endMarker).not.toBeNull()
        expect(getCenter(endMarker!).y).toBeCloseTo(getCenter(episodeRow).y, 0)
      })
      const style = getComputedStyle(getLineOnScreen(canvas, name, 'S02E09').curve)
      await expect([style.strokeDasharray, style.strokeWidth]).toEqual(['none', '2.5px'])
      if (globals.theme === 'dark') await expect(style.stroke).toBe(DARK_COLORS.missing)
    }
    // Both file rows and the episode row have the one tint of a conflict.
    await expect([...tints]).toHaveLength(1)
    await expect([...tints]).not.toEqual(['rgba(0, 0, 0, 0)'])

    const user = await getUser(userEvent)
    await user.click(canvas.getByRole('button', { name: 'Download 2 episodes' }))

    const problemList = await findProblemList(canvas)
    await expect(problemList).toHaveTextContent('S02E09 has 2 selected files. Keep one of them.')
    await expect(problemList).toHaveFocus()
    await expect(args.onDownload).not.toHaveBeenCalled()

    await user.click(within(problemList).getByRole('button', { name: 'Show the file' }))

    // The filter 'All' shows 30 rows, and the row of the file stands far below the top of the list.
    await expect(canvas.getByRole('button', { name: 'All 24', pressed: true })).toBeVisible()
    await expectLinesView(canvas)
    const { codeField } = getRowControls(canvas, getNumberedName('09'))
    await expect(codeField).toHaveFocus()
    await expect(isInView(codeField, within(getTree(canvas)).getByRole('list'))).toBe(true)
  },
}

export const LinesViewEveryLinkedEpisodeAlreadyHasAFile: Story = {
  args: { state: showLinesView(MAPPER_WITH_UNMAPPED_FOLDER) },
  play: async ({ canvas }) => {
    await findMapper(canvas, MAPPING_TITLE)
    await expectLinesView(canvas)
    const notice = canvas.getByRole('note')
    await expect(within(notice).getByText('The mapping holds nothing that Sonarr is missing')).toBeVisible()
    // Nothing is ticked, so the tools bar has no range control.
    await expect(canvas.queryByRole('group', { name: RANGE_CONTROL_NAME })).toBeNull()

    // The notice stands under the tools bar and above the three columns.
    const noticeBox = notice.getBoundingClientRect()
    const filtersBox = canvas.getByRole('group', { name: 'Show files' }).getBoundingClientRect()
    await expect(noticeBox.top).toBeGreaterThanOrEqual(filtersBox.bottom)
    const columns = [getTree(canvas), canvas.getByRole('region', { name: 'Sonarr' })]
    for (const column of columns) {
      await expect(noticeBox.bottom).toBeLessThanOrEqual(column.getBoundingClientRect().top)
    }
    // The columns shrink by the height of the notice, so they end above the footer.
    const confirmButton = canvas.getByRole('button', { name: 'Add as a source' })
    for (const column of columns) {
      await expect(column.getBoundingClientRect().bottom).toBeLessThanOrEqual(confirmButton.getBoundingClientRect().top)
    }
    await expectNotCovered(confirmButton)
    // Sonarr has the 12 episodes of the linked files, so each of the 12 lines is dashed.
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(12))
    await expect(getComputedStyle(getLineOnScreen(canvas, NAME_OF_S01E01, 'S01E01').curve).strokeDasharray).toBe(
      '4px, 4px',
    )
  },
}

export const LinesViewLoadingAgain: Story = {
  args: { state: showLinesView(MAPPER_LOADING_AGAIN), answerPreview: () => SEASON_ONE_CHOSEN_PREVIEW },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, MAPPING_TITLE)
    await expectLinesView(canvas)
    // The busy mark lies on the top edge of the three columns, over their whole width.
    const busyMark = canvas.getByRole('progressbar', { name: BUSY_MARK_NAME })
    await expect(busyMark).toBeVisible()
    const busyBox = busyMark.getBoundingClientRect()
    const treeBox = getTree(canvas).getBoundingClientRect()
    const columnBox = canvas.getByRole('region', { name: 'Sonarr' }).getBoundingClientRect()
    await expect([busyBox.left, busyBox.top, busyBox.right]).toEqual([treeBox.left, treeBox.top, columnBox.right])
    await expect(getNumberingControl(canvas)).toHaveAttribute('aria-busy', 'true')
    await expect(canvas.getByRole('button', { name: 'Download 2 episodes' })).toBeDisabled()
    // The control shows the pick of the owner. The rows and the lines are those of the preview before.
    await expect(getNumberingSelect(canvas)).toHaveDisplayValue('Season 1')
    await expect(canvas.getByText(SEASON_TWO_LINE)).toBeVisible()
    const fileOf08 = getRowControls(canvas, getNumberedName('08'))
    await expect(fileOf08.codeField).toHaveValue('S02E08')
    await expect(fileOf08.checkbox).toBeChecked()
    await expect(getEpisodeRow(canvas, 'S02E08')).toHaveAccessibleName('S02E08, #20, Missing, 1 linked file, downloads')
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    await expect(queryLinkLineTitles(canvas)).toContain(`${getNumberedName('08')} to S02E08`)
    await expect(canvas.queryByRole('alert')).toBeNull()

    // Both columns stay in use during the load.
    await user.click(getSeasonHeader(canvas, 'Season 2'))
    await user.click(getEpisodeRow(canvas, 'S01E08'))
    await user.click(fileOf08.checkbox)
    await expect(fileOf08.checkbox).not.toBeChecked()

    pressBehindTheMapper(canvas, 'Let the preview load')

    await waitFor(() => expect(canvas.queryByRole('progressbar')).toBeNull())
    await expect(canvas.getByText(SEASON_ONE_LINE)).toBeVisible()
    await expect(fileOf08.codeField).toHaveValue('S01E08')
    // The lines are those of the new rows. The file 08 and the file of the folder 'Season 1' share an episode now.
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toContain(`${getNumberedName('08')} to S01E08`))
    await expect(queryLinkLineTitles(canvas)).not.toContain(`${getNumberedName('08')} to S02E08`)
    // The collapsed season and the highlighted episode stay, like the filter does.
    await expect(getSeasonHeader(canvas, 'Season 2')).toHaveAttribute('aria-expanded', 'false')
    const rowOfS01E08 = getEpisodeRow(canvas, 'S01E08')
    await expect(rowOfS01E08).toHaveAttribute('aria-pressed', 'true')
    await expect(rowOfS01E08).toHaveAccessibleName('S01E08, #8, In Sonarr, 2 linked files')
  },
}

export const LinesViewALaterPreviewFailed: Story = {
  args: { state: LINES_MAPPER, answerPreview: () => SEASON_ONE_CHOSEN_PREVIEW },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, MAPPING_TITLE)
    await expectLinesView(canvas)
    // The owner links one file by hand, ticks another file and then changes the numbering.
    await typeCode(canvas, user, getNumberedName('07'), 's2e10')
    const fileOf07 = getRowControls(canvas, getNumberedName('07'))
    const fileOf05 = getRowControls(canvas, getNumberedName('05'))
    await user.click(fileOf05.checkbox)
    const select = getNumberingSelect(canvas)
    await userEvent.selectOptions(select, 'Season 1')
    await expect(canvas.getByRole('progressbar', { name: BUSY_MARK_NAME })).toBeVisible()

    pressBehindTheMapper(canvas, 'Let the preview fail')

    // The banner stands under the tools bar and above the three columns, and it has 'Try again' alone.
    const banner = await canvas.findByRole('alert')
    await expect(banner).toHaveTextContent('The preview did not load')
    await expect(banner).toHaveTextContent(NO_ANSWER_TEXT)
    await expect(within(banner).getAllByRole('button').map((button) => button.textContent)).toEqual(['Try again'])
    const bannerBox = banner.getBoundingClientRect()
    const lastTool = getViewSwitch(canvas).getByRole('button', { name: 'List' }).getBoundingClientRect()
    await expect(bannerBox.top).toBeGreaterThanOrEqual(lastTool.bottom)
    for (const column of [getTree(canvas), canvas.getByRole('region', { name: 'Sonarr' })]) {
      await expect(bannerBox.bottom).toBeLessThanOrEqual(column.getBoundingClientRect().top)
    }
    await expect(canvas.queryByRole('progressbar')).toBeNull()
    await expectLinesView(canvas)

    // The old rows stay with the link made by hand, the ticks and the history, and the lines are their lines.
    await expect(fileOf07.codeField).toHaveValue('S02E10')
    await expect(fileOf07.checkbox).toBeChecked()
    await expect(fileOf05.checkbox).toBeChecked()
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toContain(`${getNumberedName('07')} to S02E10`))
    await expect(queryLinkLineTitles(canvas)).toContain(`${getNumberedName('06')} to S02E06`)
    await expect(canvas.getByRole('button', { name: 'Undo' })).toBeEnabled()
    // The control and the numbering line show the numbering of the old rows again.
    await expect(select).toHaveDisplayValue('Automatic')
    await expect(canvas.getByText(SEASON_TWO_LINE)).toBeVisible()

    // 'Try again' sends the failed request again, with the numbering that the owner had picked.
    await user.click(within(banner).getByRole('button', { name: 'Try again' }))
    await expect(args.onLaterPreview).toHaveBeenLastCalledWith({ kind: 'tryAgain' })
    await expect(args.onPreviewRequest).toHaveBeenLastCalledWith({
      ...KEPT_PREVIEW_REQUEST,
      numbering: SEASON_ONE,
      isNumberingChosenByOwner: true,
    })

    pressBehindTheMapper(canvas, 'Let the preview load')

    // The preview that loads removes the banner. The link made by hand stays, and the other lines are new.
    await waitFor(() => expect(canvas.queryByRole('alert')).toBeNull())
    await expectLinesView(canvas)
    await expect(fileOf07.codeField).toHaveValue('S02E10')
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toContain(`${getNumberedName('06')} to S01E06`))
    await expect(queryLinkLineTitles(canvas)).toContain(`${getNumberedName('07')} to S02E10`)
  },
}

export const LinesViewDownloadRequestRunning: Story = {
  args: { state: LINES_MAPPER },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapper(canvas, MAPPING_TITLE)
    await expectLinesView(canvas)
    // The pills appear after the lines view measured its rows.
    await waitFor(() => expect(queryPills(canvas)).toHaveLength(2))
    const controls = within(mapper)
    const linesControls = [
      ...getViewSwitch(canvas).getAllByRole('button'),
      ...controls.getAllByRole('button', { name: /^(Link .+ to an episode|Map the videos in .+)$/ }),
      ...controls.getAllByRole('button', { name: /^S\d\dE\d\d,/ }),
      ...controls.getAllByRole('button', { name: /^Season \d+ / }),
      ...controls.getAllByRole('button', { name: /linked (files|episodes) below$/ }),
    ]
    // The 2 buttons of the view switch, 23 file ports and 3 folder ports, 24 episode rows, 2 season headers
    // and 2 pills.
    await expect(linesControls).toHaveLength(56)
    for (const control of linesControls) await expect(control).toBeEnabled()
    const confirmButton = canvas.getByRole('button', { name: 'Download 2 episodes' })

    await user.click(confirmButton)

    await expect(confirmButton).toHaveAccessibleName('Starting')
    await expect(confirmButton).toHaveAttribute('aria-busy', 'true')
    await expect(args.onDownload).toHaveBeenCalledTimes(1)
    const otherControls = [
      ...controls.getAllByRole('button').filter((button) => button !== confirmButton),
      ...controls.getAllByRole('checkbox'),
      ...controls.getAllByRole('combobox'),
    ]
    await expect(otherControls).toEqual(expect.arrayContaining(linesControls))
    await expect(otherControls).toContain(canvas.getByRole('button', { name: 'Close' }))
    for (const control of otherControls) await expect(control).toBeDisabled()

    // A press that needs no pointer, like the press of an assistive tool, changes nothing.
    for (const control of linesControls) control.click()
    await user.keyboard('{Escape}')
    await expect(args.onAction).not.toHaveBeenCalled()
    await expect(args.onClose).not.toHaveBeenCalled()
    await expect(mapper.open).toBe(true)
    await expectLinesView(canvas)
    await expect(getSeasonHeader(canvas, 'Season 1')).toHaveAttribute('aria-expanded', 'true')
    await expect(canvas.queryByRole('button', { pressed: true, name: /^S\d\dE\d\d,/ })).toBeNull()
    await expect(queryLinkLineTitles(canvas)).toHaveLength(22)

    pressBehindTheMapper(canvas, 'Let the download be refused')

    await canvas.findByText(REFUSAL_TEXT)
    for (const control of linesControls) await expect(control).toBeEnabled()
  },
}

export const TheOwnerSwitchesToTheListAndBack: Story = {
  args: { state: LINES_MAPPER },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, MAPPING_TITLE)
    await expectLinesView(canvas)
    // One tick and the filter 'Missing' are the work of the owner.
    await user.click(getRowControls(canvas, getNumberedName('05')).checkbox)
    await user.click(canvas.getByRole('button', { name: 'Missing 2' }))
    const expectWorkOfTheOwner = async () => {
      await expect(canvas.getByRole('button', { name: 'Missing 2', pressed: true })).toBeVisible()
      await expectFileTreeRows(canvas, [
        [0, TOP_FOLDER],
        [1, getNumberedName('08')],
        [1, getNumberedName('09')],
      ])
      await expect(getFileTreeRowTexts(canvas, TOP_FOLDER)).toContain('3 selected')
      await expect(canvas.getByRole('button', { name: 'Undo' })).toBeEnabled()
    }

    const listButton = getViewSwitch(canvas).getByRole('button', { name: 'List' })
    await user.click(listButton)

    await expect(args.onAction).toHaveBeenLastCalledWith({ kind: 'setView', view: 'list' })
    await expect(listButton).toHaveAttribute('aria-pressed', 'true')
    await expect(listButton).toHaveFocus()
    await expectListView(canvas)
    await expect(canvas.getAllByRole('button', { name: /^Choose the episode for / })).toHaveLength(2)
    await expectWorkOfTheOwner()

    const linesButton = getViewSwitch(canvas).getByRole('button', { name: 'Lines' })
    await user.click(linesButton)

    await expect(linesButton).toHaveFocus()
    await expectLinesView(canvas)
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(2))
    await expectWorkOfTheOwner()
    // The undo of the tick still works after both changes of the view.
    await user.click(canvas.getByRole('button', { name: 'Undo' }))
    await expect(getFileTreeRowTexts(canvas, TOP_FOLDER)).toContain('2 selected')
  },
}

export const TheWidthCrosses768PxWithAnOpenMapper: Story = {
  args: { state: LINES_MAPPER },
  globals: { viewport: { value: 'width768', isRotated: false } },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const mapper = await findMapper(canvas, MAPPING_TITLE)
    // At 768 px the mapper still shows the lines view.
    await expectLinesView(canvas)
    await user.click(canvas.getByRole('button', { name: 'Missing 2' }))
    await user.click(getRowControls(canvas, getNumberedName('08')).checkbox)
    const expectWorkOfTheOwner = async () => {
      await expect(canvas.getByRole('button', { name: 'Missing 2', pressed: true })).toBeVisible()
      const { checkbox, codeField } = getRowControls(canvas, getNumberedName('08'))
      await expect(checkbox).not.toBeChecked()
      await expect(codeField).toHaveValue('S02E08')
      await expect(canvas.getByRole('button', { name: 'Undo' })).toBeEnabled()
      // The focus is on a control of the mapper and not on the page body.
      await expect(mapper.contains(document.activeElement)).toBe(true)
    }
    await expectWorkOfTheOwner()

    // Only the story tests can change the width of the window.
    if (!isStoryTest) return
    const { page } = await import('vitest/browser')
    await page.viewport(767, 900)

    // Below 768 px the mapper covers the window and shows the list alone, without a view switch.
    await waitFor(() => expect(canvas.queryByRole('region', { name: 'Sonarr' })).toBeNull())
    await expectListView(canvas)
    await expect(canvas.queryByRole('group', { name: 'View' })).toBeNull()
    await expectFillsTheWindow(mapper)
    await waitFor(expectWorkOfTheOwner)

    await page.viewport(768, 900)

    await canvas.findByRole('region', { name: 'Sonarr' })
    await expectLinesView(canvas)
    await waitFor(expectWorkOfTheOwner)
    // The view switch is the last control of the tools bar again.
    const expectSwitchAtTheEndOfTheBar = async () => {
      const lastOtherTool = canvas.getByRole('button', { name: 'Ask Sonarr again' })
      const [firstOfSwitch, lastOfSwitch] = getViewSwitch(canvas).getAllByRole('button')
      await expect(lastOtherTool.compareDocumentPosition(firstOfSwitch!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
      await expect(lastOfSwitch!.compareDocumentPosition(getTree(canvas))).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    }
    await expectSwitchAtTheEndOfTheBar()

    // The switch has the focus when the width goes below 768 px. The switch leaves the bar, and the focus goes
    // to another control of the mapper.
    const linesButton = getViewSwitch(canvas).getByRole('button', { name: 'Lines' })
    await user.click(linesButton)
    await expect(linesButton).toHaveFocus()
    await page.viewport(767, 900)

    await waitFor(() => expect(canvas.queryByRole('group', { name: 'View' })).toBeNull())
    await waitFor(expectWorkOfTheOwner)

    await page.viewport(768, 900)

    await canvas.findByRole('region', { name: 'Sonarr' })
    await expectLinesView(canvas)
    await expectSwitchAtTheEndOfTheBar()
  },
}

export const TheFileListKeepsItsScrollPositionWhenTheViewChanges: Story = {
  // An episode is highlighted, and the row of its file stands far below the first rows of the file list.
  // Only the press on an episode moves the list to that file, and a change of the view does not.
  args: { state: applyActions(LINES_MAPPER, { kind: 'highlightEpisode', code: 'S02E08' }) },
  globals: { viewport: { value: 'width768', isRotated: false } },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, MAPPING_TITLE)
    await expectLinesView(canvas)
    // Each view draws a file list of its own, so the story asks for the list again after each change.
    const getFileList = () => within(getTree(canvas)).getByRole('list')
    getFileList().scrollTop = 200

    await user.click(getViewSwitch(canvas).getByRole('button', { name: 'List' }))

    await expectListView(canvas)
    await expect(getFileList().scrollTop).toBe(200)
    getFileList().scrollTop = 120

    await user.click(getViewSwitch(canvas).getByRole('button', { name: 'Lines' }))

    await expectLinesView(canvas)
    await expect(getFileList().scrollTop).toBe(120)
    // The lines start at the rows where the list shows them now. The row of the first file of season 1 is in view.
    const port = getFilePort(canvas, NAME_OF_S01E01)
    await expect(isInView(port, getFileList())).toBe(true)
    await waitFor(() =>
      expect(getLineOnScreen(canvas, NAME_OF_S01E01, 'S01E01').start.y).toBeCloseTo(getCenter(port).y, 0),
    )

    // Only the story tests can change the width of the window.
    if (!isStoryTest) return
    const { page } = await import('vitest/browser')
    // A focused control stays in view when the window changes, so the list is read with no focus on a control.
    ;(document.activeElement as HTMLElement).blur()
    getFileList().scrollTop = 300
    const rowIndex = await readTopRowIndex(canvas)
    await expect(rowIndex).toBeGreaterThan(2)
    await page.viewport(767, 900)

    // Below 768 px the tools and the list scroll together. The row at the top of the list stays at the top.
    await waitFor(() => expect(canvas.queryByRole('region', { name: 'Sonarr' })).toBeNull())
    await expectTheTopRowStays(canvas, rowIndex)

    await page.viewport(768, 900)

    await canvas.findByRole('region', { name: 'Sonarr' })
    await expectTheTopRowStays(canvas, rowIndex)
  },
}

/** The info hash start, the caption with the size and the caption of the info hash, in the head of the mapper. */
const HEAD_FACT_TEXTS = ['89abcdef01', '28 files', 'Info hash']

/** The number of file rows that the file list shows from their top to their bottom. */
function countWholeFileRows(canvas: StoryCanvas): number {
  const list = within(getTree(canvas)).getByRole('list').getBoundingClientRect()
  return getFileTreeRows(canvas).filter((row) => {
    const box = row.getBoundingClientRect()
    return box.top >= list.top && box.bottom <= list.bottom
  }).length
}

export const AShortWindowHidesTheFactsOfTheHead: Story = {
  args: { state: LINES_MAPPER },
  globals: { viewport: { value: 'height600', isRotated: false } },
  play: async ({ canvas }) => {
    await findMapper(canvas, MAPPING_TITLE)
    await expect([window.innerWidth, window.innerHeight]).toEqual([1024, 600])
    for (const text of HEAD_FACT_TEXTS) await expect(canvas.getByText(text)).not.toBeVisible()
    await expect(canvas.queryByRole('link', { name: 'Open the topic' })).toBeNull()
    // The titles and the buttons of the head stay.
    await expect(canvas.getByRole('heading', { name: MAPPING_TITLE })).toBeVisible()
    await expect(canvas.getByText('Moonlit Harbor S01.torrent')).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Change series' })).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Close' })).toBeVisible()
    // Without the facts the title of the head fits on one line, so the first file row shows in full.
    // The tools bar and the footer still take most of the height.
    await expect(countWholeFileRows(canvas)).toBeGreaterThanOrEqual(1)
  },
}

export const ATallWindowShowsTheFactsOfTheHead: Story = {
  args: { state: LINES_MAPPER },
  globals: { viewport: { value: 'width1024', isRotated: false } },
  play: async ({ canvas }) => {
    await findMapper(canvas, MAPPING_TITLE)
    await expect([window.innerWidth, window.innerHeight]).toEqual([1024, 900])
    for (const text of HEAD_FACT_TEXTS) await expect(canvas.getByText(text)).toBeVisible()
    await expect(canvas.getByRole('link', { name: 'Open the topic' })).toBeVisible()
  },
}

export const NoInteractiveTargetIsSmallerThan24By24Px: Story = {
  args: { state: LINES_MAPPER },
  play: async ({ canvas, userEvent }) => {
    const mapper = within(await findMapper(canvas, MAPPING_TITLE))
    // The pills are targets too, and they appear after the lines view measured its rows.
    await waitFor(() => expect(queryPills(canvas)).toHaveLength(2))
    const targets = [
      ...mapper.getAllByRole('button'),
      ...mapper.getAllByRole('link'),
      ...mapper.getAllByRole('combobox'),
      // The label around a check box is the target of the pointer.
      ...mapper.getAllByRole('checkbox').map((checkbox) => checkbox.parentElement!),
    ]
    const groups = [
      mapper.getAllByRole('button', { name: /^(Link .+ to an episode|Map the videos in .+)$/ }),
      mapper.getAllByRole('button', { name: /^S\d\dE\d\d,/ }),
      mapper.getAllByRole('button', { name: /^Season \d+ / }),
      mapper.getAllByRole('button', { name: /linked (files|episodes) below$/ }),
    ]
    // 23 file ports and 3 folder ports, 24 episode rows, 2 season headers and 2 pills.
    await expect(groups.map((group) => group.length)).toEqual([26, 24, 2, 2])
    for (const group of groups) await expect(targets).toEqual(expect.arrayContaining(group))
    const getSmallTargetNames = () => {
      const smallTargets = targets.filter((target) => {
        const box = target.getBoundingClientRect()
        return box.width < 24 || box.height < 24
      })
      return smallTargets.map((target) => target.getAttribute('aria-label') ?? target.textContent)
    }
    await expect(getSmallTargetNames()).toEqual([])

    // The dot of an armed port grows inside its target, so every target keeps its size.
    const port = getFilePort(canvas, NAME_OF_S01E01)
    await (await getUser(userEvent)).click(port)
    await expect(port).toHaveAttribute('aria-pressed', 'true')
    await expect(getSmallTargetNames()).toEqual([])
  },
}
