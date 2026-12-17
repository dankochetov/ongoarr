import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor, within } from 'storybook/test'
import { openMapper } from '../mapper-state'
import { getRequestErrorText } from '../request-errors'
import {
  expectFileTreeRows,
  getFileTreeRowTexts,
  getFileTreeRows,
  getRowControls,
  getUser,
  pressBehindTheMapper,
} from '../stories/assertions'
import {
  FOLDER,
  LOADING_TEXT,
  LONG_ERROR_TEXT,
  MAPPER_SCREEN_META,
  MapperScreenStory,
  NO_ANSWER_TEXT,
  PASTED_MAGNET_LINK,
  expectFillsTheWindow,
  findMapper,
  getTree,
} from '../stories/mapper-screen'
import {
  MAPPER_LOADING,
  MAPPER_WITH_SERIES_PICKER,
  PREVIEW_ANSWER,
  SEASON_FOLDERS_PREVIEW,
  SEASON_FOLDERS_ROWS,
  createFailedMapper,
  createLoadedMapper,
  getNumberedName,
} from '../stories/preview-fixture'

const meta = {
  ...MAPPER_SCREEN_META,
  title: 'Screens/MapperScreen/Steps',
} satisfies Meta<typeof MapperScreenStory>

export default meta
type Story = StoryObj<typeof meta>

export const SeriesPickerStep: Story = {
  args: { state: MAPPER_WITH_SERIES_PICKER },
  play: async ({ canvas, userEvent, args }) => {
    const mapper = await findMapper(canvas, 'Which series is this?')
    await expect(canvas.getByText('Moonlit Harbor S01.torrent')).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Amber Tide' })).toHaveFocus()
    await expect(canvas.queryByRole('button', { name: 'Change series' })).toBeNull()
    // The head shows no poster, and each of the six series buttons shows one.
    await expect(canvas.getAllByRole('presentation')).toHaveLength(6)
    await expect(
      canvas.getByText('Nothing reaches qBittorrent before you confirm the files and start the download.'),
    ).toBeVisible()

    await (await getUser(userEvent)).click(canvas.getByRole('button', { name: 'Moonlit Harbor' }))

    await expect(args.onPickSeries).toHaveBeenCalledWith(101)
    await expect(await canvas.findByText(LOADING_TEXT)).toBeVisible()
    await expect(mapper).toHaveAccessibleName('Moonlit Harbor')
    // The pressed series button is gone, so the focus goes to Close.
    await expect(canvas.getByRole('button', { name: 'Close' })).toHaveFocus()
  },
}

export const SeriesPickerStepWithoutASeries: Story = {
  args: { state: MAPPER_WITH_SERIES_PICKER, seriesList: [] },
  play: async ({ canvas }) => {
    await findMapper(canvas, 'Which series is this?')
    await expect(canvas.getByText('Sonarr has no series.')).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Close' })).toHaveFocus()
  },
}

export const WideListLoading: Story = {
  args: { state: MAPPER_LOADING },
  play: async ({ canvas }) => {
    const mapper = await findMapper(canvas, 'Moonlit Harbor')
    await expect(canvas.getByText(LOADING_TEXT)).toBeVisible()
    await expect(canvas.getByRole('region', { name: 'Preview' })).toHaveAttribute('aria-busy', 'true')
    // The head has the poster of the series and no preview data, and the footer is empty.
    await expect(canvas.getAllByRole('presentation')).toHaveLength(1)
    await expect(canvas.getAllByRole('button').filter((button) => mapper.contains(button))).toHaveLength(1)
    // The tools bar shows only together with the rows. The body starts directly under the head: 16 px of
    // padding under the poster of the head, its border of 1 px, and 24 px of padding above the text of the body.
    const posterBottom = canvas.getByRole('presentation').getBoundingClientRect().bottom
    const textTop = canvas.getByText(LOADING_TEXT).getBoundingClientRect().top
    await expect(textTop - posterBottom).toBeCloseTo(41, 0)
    await expect(canvas.queryByText(/Nothing reaches qBittorrent/)).toBeNull()
    await expect(canvas.getByRole('button', { name: 'Close' })).toHaveFocus()
  },
}

const PASTED_TOPIC_LINK = 'https://rutracker.example/forum/viewtopic.php?t=7700001'

export const LoadingForAPastedLink: Story = {
  args: { state: openMapper(3, { kind: 'link', url: PASTED_TOPIC_LINK, linkLabel: 'rutracker topic' }, 202) },
  play: async ({ canvas }) => {
    await findMapper(canvas, 'Paper Lanterns')
    // The small label of the head names the kind of the link.
    await expect(canvas.getByText('rutracker topic')).toBeVisible()
    await expect(canvas.getByText(LOADING_TEXT)).toBeVisible()
    await expect(canvas.queryByText(PASTED_TOPIC_LINK)).toBeNull()
  },
}

export const LoadingForAMagnetLink: Story = {
  args: { state: openMapper(4, { kind: 'magnet', url: PASTED_MAGNET_LINK }, 202) },
  play: async ({ canvas }) => {
    await findMapper(canvas, 'Paper Lanterns')
    await expect(canvas.getByText('Magnet link')).toBeVisible()
    const loadingText = 'qBittorrent is fetching the file list. This can take up to 90 seconds.'
    await expect(canvas.getByText(loadingText)).toBeVisible()
    await expect(canvas.queryByText(LOADING_TEXT)).toBeNull()
  },
}

export const LoadingForATorrentInQbittorrent: Story = {
  args: { state: openMapper(5, { kind: 'qbittorrent', infoHash: '0123456789abcdef0123456789abcdef01234567' }, 101) },
  play: async ({ canvas }) => {
    await findMapper(canvas, 'Moonlit Harbor')
    await expect(canvas.getByText('Torrent in qBittorrent')).toBeVisible()
    // qBittorrent already has the file list, so the text carries no 90 second note.
    await expect(canvas.getByText(LOADING_TEXT)).toBeVisible()
  },
}

export const WideListFailedPreview: Story = {
  args: { state: createFailedMapper(getRequestErrorText({ status: 502, bodyText: '' })) },
  play: async ({ canvas, userEvent, args }) => {
    await findMapper(canvas, 'Moonlit Harbor')
    const banner = canvas.getByRole('alert')
    await expect(banner).toHaveTextContent('The preview did not load')
    await expect(banner).toHaveTextContent('The service answered with status 502.')
    await expect(canvas.queryByRole('button', { name: 'Change series' })).toBeNull()

    await (await getUser(userEvent)).click(canvas.getByRole('button', { name: 'Try again' }))

    await expect(args.onRetry).toHaveBeenCalledTimes(1)
    await expect(await canvas.findByText(LOADING_TEXT)).toBeVisible()
    await expect(canvas.queryByRole('alert')).toBeNull()
    await expect(canvas.getByRole('button', { name: 'Close' })).toHaveFocus()
  },
}

export const ChooseAnotherSeriesAfterAFailedPreview: Story = {
  args: { state: createFailedMapper(NO_ANSWER_TEXT) },
  play: async ({ canvas, userEvent, args }) => {
    await findMapper(canvas, 'Moonlit Harbor')
    await expect(canvas.getByRole('alert')).toHaveTextContent(NO_ANSWER_TEXT)

    await (await getUser(userEvent)).click(canvas.getByRole('button', { name: 'Choose another series' }))

    await expect(args.onChangeSeries).toHaveBeenCalledTimes(1)
    await expect(await canvas.findByRole('heading', { name: 'Which series is this?' })).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Amber Tide' })).toHaveFocus()
  },
}

export const ALongErrorTextExpands: Story = {
  args: { state: createFailedMapper(LONG_ERROR_TEXT) },
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas, userEvent }) => {
    await findMapper(canvas, 'Moonlit Harbor')
    const text = canvas.getByText(LONG_ERROR_TEXT)
    const cutHeight = text.getBoundingClientRect().height

    await (await getUser(userEvent)).click(canvas.getByRole('button', { name: 'Show the full message' }))

    await expect(canvas.getByRole('button', { name: 'Show less' })).toHaveFocus()
    await expect(text.getBoundingClientRect().height).toBeGreaterThan(cutHeight)
  },
}

export const NarrowListLoading: Story = {
  args: { state: MAPPER_LOADING },
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas }) => {
    const mapper = await findMapper(canvas, 'Moonlit Harbor')
    await expectFillsTheWindow(mapper)
    await expect(canvas.getByText(LOADING_TEXT)).toBeVisible()
    const region = canvas.getByRole('region', { name: 'Preview' })
    await expect(region).toHaveAttribute('aria-busy', 'true')
    // One column of placeholder blocks, with the padding of 16 px at each side.
    await expect(region.getBoundingClientRect().width).toBe(343)
    await expect(region.getAnimations({ subtree: true })).toHaveLength(7)
    await expect(mapper.scrollWidth).toBe(375)
  },
}

export const NarrowListFailedPreview: Story = {
  args: { state: createFailedMapper(NO_ANSWER_TEXT) },
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas }) => {
    const mapper = await findMapper(canvas, 'Moonlit Harbor')
    await expectFillsTheWindow(mapper)
    await expect(canvas.getByRole('alert')).toHaveTextContent(NO_ANSWER_TEXT)
    for (const name of ['Try again', 'Choose another series', 'Close']) {
      const box = canvas.getByRole('button', { name }).getBoundingClientRect()
      await expect(box.left).toBeGreaterThanOrEqual(0)
      await expect(box.right).toBeLessThanOrEqual(375)
    }
    await expect(mapper.scrollWidth).toBe(375)
  },
}

export const WideListLoaded: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, 'Map files to episodes of Moonlit Harbor')
    await expect(canvas.getByText('Moonlit Harbor S01.torrent')).toBeVisible()
    // The first control of the mapper has the focus after the load.
    const releaseName = canvas.getByRole('button', { name: FOLDER })
    await expect(releaseName).toHaveFocus()
    // The facts of the head, and then the facts of the footer: one selected file of 1.5 GB with the two shared files.
    await expect(canvas.getAllByRole('definition').map((value) => value.textContent)).toEqual([
      '4.3 GB',
      '89abcdef01',
      'Open the topic',
      '1',
      '1.5 GB',
    ])
    await expect(canvas.getAllByRole('term').map((caption) => caption.textContent)).toEqual([
      '6 files',
      'Info hash',
      'Topic',
      'file',
      'with subtitles and fonts',
    ])
    await expect(canvas.getByRole('button', { name: 'Download 1 episode' })).toBeEnabled()

    // The one numbering line names the numbering in use and where it came from.
    await expect(
      canvas.getByText('Bare numbers are episodes of season 1. The season comes from the release name.'),
    ).toBeVisible()

    // The folder tree shows the files. The folder 'Fonts' holds no auto-mapped file, so it is collapsed.
    await expect(canvas.getByRole('heading', { name: 'Torrent' })).toBeVisible()
    await expect(canvas.queryByRole('table')).toBeNull()
    await expectFileTreeRows(canvas, [
      [0, FOLDER],
      [1, 'Fonts'],
      [1, 'Moonlit Harbor - S01E05.eng.ass'],
      [1, 'Moonlit Harbor - S01E05.mkv'],
      [1, 'Moonlit Harbor - S01E06.mkv'],
      [1, 'Moonlit Harbor - Trailer.mkv'],
      [1, 'release.nfo'],
    ])
    await expect(getFileTreeRowTexts(canvas, FOLDER)).toEqual([FOLDER, '3 videos', '4.3 GB', '1 selected'])

    // The tools bar has the filters with their counts, the quick buttons and the buttons Undo and Redo.
    const filters = within(canvas.getByRole('group', { name: 'Show files' })).getAllByRole('button')
    await expect(filters.map((button) => button.textContent)).toEqual(['All3', 'Missing1', 'Not mapped0', 'Conflicts0'])
    await expect(filters[0]).toHaveAttribute('aria-pressed', 'true')
    await expect(canvas.getByRole('group', { name: 'Select files to download' })).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Undo' })).toBeDisabled()
    await expect(canvas.getByRole('button', { name: 'Redo' })).toBeDisabled()

    // Each video row shows its name, its state, its size, its absolute number and the picker button.
    // The code stands one time in the row, in the code field.
    await expect(getFileTreeRowTexts(canvas, 'Moonlit Harbor - S01E05.mkv')).toEqual([
      'Moonlit Harbor - S01E05.mkv',
      'Already in Sonarr',
      '1.4 GB',
      '#5',
      'Choose',
    ])
    const rowOfS01E05 = getRowControls(canvas, 'Moonlit Harbor - S01E05.mkv')
    await expect(rowOfS01E05.codeField).toHaveValue('S01E05')
    await expect(rowOfS01E05.checkbox).not.toBeChecked()
    // The file of the default selection downloads.
    await expect(getFileTreeRowTexts(canvas, 'Moonlit Harbor - S01E06.mkv')).toEqual([
      'Moonlit Harbor - S01E06.mkv',
      'Downloads',
      '1.5 GB',
      '#6',
      'Choose',
    ])
    const rowOfS01E06 = getRowControls(canvas, 'Moonlit Harbor - S01E06.mkv')
    await expect(rowOfS01E06.codeField).toHaveValue('S01E06')
    await expect(rowOfS01E06.checkbox).toBeChecked()
    await expect(getFileTreeRowTexts(canvas, 'Moonlit Harbor - Trailer.mkv')).toEqual([
      'Moonlit Harbor - Trailer.mkv',
      'Extra',
      '1.4 GB',
      'word for extras in the name',
      'Choose',
    ])
    await expect(getRowControls(canvas, 'Moonlit Harbor - Trailer.mkv').codeField).toHaveValue('')
    await expect(getFileTreeRowTexts(canvas, 'Moonlit Harbor - S01E05.eng.ass')).toEqual([
      'Moonlit Harbor - S01E05.eng.ass',
      '48 KB',
      'Downloads with Moonlit Harbor - S01E05.mkv',
    ])
    const note = ['release.nfo', '2 KB', 'Downloads with any selection']
    await expect(getFileTreeRowTexts(canvas, 'release.nfo')).toEqual(note)

    // A row that is not a video has no control. The tree has a button for each of its two folders,
    // and a check box, a code field and a picker button for each of its three videos.
    const tree = within(getTree(canvas))
    const fonts = tree.getByRole('button', { name: 'Expand Fonts' })
    await expect(tree.getAllByRole('button', { name: /^(Collapse|Expand) / })).toHaveLength(2)
    await expect(tree.getAllByRole('button', { name: /^Choose the episode for / })).toHaveLength(3)
    await expect(tree.getAllByRole('combobox')).toHaveLength(3)
    await expect(tree.getAllByRole('checkbox', { name: /\.mkv$/ })).toHaveLength(3)
    await user.click(fonts)
    await expect(args.onAction).toHaveBeenCalledWith({ kind: 'toggleFolder', folderId: `${FOLDER}/Fonts` })
    await expect(getFileTreeRowTexts(canvas, 'Harbor Sans.ttf')).toEqual([
      'Harbor Sans.ttf',
      '412 KB',
      'Downloads with any selection',
    ])
    await expect(fonts).toHaveFocus()

    // The footer has no note in this step.
    await expect(canvas.queryByText(/Nothing reaches qBittorrent/)).toBeNull()

    await user.click(releaseName)
    await expect(releaseName).toHaveAttribute('aria-expanded', 'true')
  },
}

export const TorrentWithFilesOfEveryKind: Story = {
  args: { state: createLoadedMapper(SEASON_FOLDERS_PREVIEW) },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, 'Map files to episodes of Moonlit Harbor')
    await expect(canvas.getAllByRole('term')[0]).toHaveTextContent(/^28 files$/)
    await expect(
      canvas.getByText('Bare numbers are episodes of season 2. The season comes from the release name.'),
    ).toBeVisible()
    await user.click(canvas.getByRole('button', { name: 'Expand Extras' }))
    await user.click(canvas.getByRole('button', { name: 'Expand Fonts' }))

    // Every file of the torrent is a row at its place: 24 video rows and 4 rows that are not video.
    await expectFileTreeRows(canvas, SEASON_FOLDERS_ROWS)

    // A shared file has a row of its own at its place in the tree.
    const getTexts = (name: string) => getFileTreeRowTexts(canvas, name).slice(1)
    const withFile08 = 'Downloads with Moonlit Harbor - 08 [1080p].mkv'
    await expect(getTexts('Moonlit Harbor - 08 [1080p].eng.ass')).toEqual(['48 KB', withFile08])
    await expect(getTexts('Moonlit Harbor - 08 [1080p].jpn.mka')).toEqual(['96 MB', withFile08])
    await expect(getTexts('Harbor Sans.ttf')).toEqual(['412 KB', 'Downloads with any selection'])
    await expect(getTexts('Moonlit Harbor - Soundtrack.zip')).toEqual(['310 MB', 'Does not download'])
    await expect(canvas.queryByText(/shared files/i)).toBeNull()

    // The extra, the sample and the second version have their rows.
    const getCode = (name: string) => getRowControls(canvas, name).codeField.value
    await expect(getTexts('Moonlit Harbor - NCOP [1080p].mkv')).toEqual([
      'Extra',
      '190 MB',
      'in a folder for extras',
      'Choose',
    ])
    await expect(getTexts('sample.mkv')).toEqual(['Extra', '24 MB', 'word for extras in the name', 'Choose'])
    await expect(getTexts(getNumberedName('09v2'))).toEqual([
      'Linked, not selected',
      'Second version',
      '1.4 GB',
      '09, #21',
      'First version: Moonlit Harbor - 09 [1080p].mkv',
      'Choose',
    ])
    await expect(getCode(getNumberedName('09v2'))).toBe('S02E09')
    // The default selection downloads the files 08 and 09. A running job covers the episodes 6 and 7.
    await expect(getTexts(getNumberedName('08'))).toEqual(['Downloads', '1.4 GB', '08, #20', 'Choose'])
    await expect(getTexts(getNumberedName('09'))).toEqual(['Downloads', '1.4 GB', '09, #21', 'Choose'])
    await expect(getCode(getNumberedName('08'))).toBe('S02E08')
    await expect(getTexts(getNumberedName('06'))).toEqual([
      'Linked, not selected',
      '1.4 GB',
      '06, #18',
      'Choose',
    ])
    await expect(getCode(getNumberedName('06'))).toBe('S02E06')
    await expect(getTexts('Moonlit Harbor S01E12 [1080p].mkv')).toEqual([
      'Already in Sonarr',
      '1.3 GB',
      '#12',
      'Choose',
    ])
    await expect(getCode('Moonlit Harbor S01E12 [1080p].mkv')).toBe('S01E12')

    // The rows scroll in their own column, under the head of the column and above the footer.
    const list = within(getTree(canvas)).getByRole('list')
    await expect(list.scrollHeight).toBeGreaterThan(list.clientHeight)
  },
}

export const ACodeThatTheEpisodeListDoesNotContain: Story = {
  args: { state: createLoadedMapper({ ...PREVIEW_ANSWER, episodes: [] }) },
  play: async ({ canvas }) => {
    await findMapper(canvas, 'Map files to episodes of Moonlit Harbor')
    // The code fields hold the codes of the answer, also when the episode list does not hold them.
    await expect(getFileTreeRowTexts(canvas, 'Moonlit Harbor - S01E05.mkv')).toEqual([
      'Moonlit Harbor - S01E05.mkv',
      'Linked, not selected',
      '1.4 GB',
      'Choose',
    ])
    await expect(getRowControls(canvas, 'Moonlit Harbor - S01E05.mkv').codeField).toHaveValue('S01E05')
    await expect(getFileTreeRowTexts(canvas, 'Moonlit Harbor - S01E06.mkv')).toEqual([
      'Moonlit Harbor - S01E06.mkv',
      'Downloads',
      '1.5 GB',
      'Choose',
    ])
    await expect(getRowControls(canvas, 'Moonlit Harbor - S01E06.mkv').codeField).toHaveValue('S01E06')
  },
}

export const TheSeriesPickerGetsTheFocusOnEveryOpening: Story = {
  args: { state: MAPPER_WITH_SERIES_PICKER },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await findMapper(canvas, 'Which series is this?')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull())

    await user.click(canvas.getByRole('button', { name: 'Drop another file' }))

    await findMapper(canvas, 'Which series is this?')
    await expect(canvas.getByRole('button', { name: 'Amber Tide' })).toHaveFocus()
  },
}

export const ChangeSeriesOpensTheSeriesPicker: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await findMapper(canvas, 'Map files to episodes of Moonlit Harbor')

    await (await getUser(userEvent)).click(canvas.getByRole('button', { name: 'Change series' }))

    await expect(args.onChangeSeries).toHaveBeenCalledTimes(1)
    await expect(await canvas.findByRole('heading', { name: 'Which series is this?' })).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Amber Tide' })).toHaveFocus()
    // Nothing of the old preview stays.
    await expect(canvas.queryByRole('region', { name: 'Torrent' })).toBeNull()
    await expect(canvas.queryByText(/^Bare numbers/)).toBeNull()
    await expect(canvas.queryByRole('definition')).toBeNull()
    await expect(canvas.queryByRole('button', { name: FOLDER })).toBeNull()
  },
}

export const TheFocusIsOnTheFirstControlAfterThePreviewLoads: Story = {
  args: { state: MAPPER_WITH_SERIES_PICKER },
  play: async ({ canvas, userEvent }) => {
    await findMapper(canvas, 'Which series is this?')
    await (await getUser(userEvent)).click(canvas.getByRole('button', { name: 'Moonlit Harbor' }))
    await expect(await canvas.findByText(LOADING_TEXT)).toBeVisible()

    pressBehindTheMapper(canvas, 'Let the preview load')

    await expect(await canvas.findByRole('heading', { name: 'Map files to episodes of Moonlit Harbor' })).toBeVisible()
    await expect(canvas.getByRole('button', { name: FOLDER })).toHaveFocus()
    await expect(getFileTreeRows(canvas)).toHaveLength(7)
  },
}

export const APreviewThatFails: Story = {
  args: { state: MAPPER_LOADING },
  play: async ({ canvas }) => {
    await findMapper(canvas, 'Moonlit Harbor')

    pressBehindTheMapper(canvas, 'Let the preview fail')

    await expect(await canvas.findByRole('alert')).toHaveTextContent(NO_ANSWER_TEXT)
    await expect(canvas.queryByText(LOADING_TEXT)).toBeNull()
    await expect(canvas.queryByRole('region', { name: 'Preview' })).toBeNull()
  },
}

export const AConfirmPressReportsTheDownloadRequest: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await findMapper(canvas, 'Map files to episodes of Moonlit Harbor')

    await (await getUser(userEvent)).click(canvas.getByRole('button', { name: 'Download 1 episode' }))

    await expect(args.onDownload).toHaveBeenCalledTimes(1)
    await expect(args.onDownload).toHaveBeenCalledWith({
      seriesId: 101,
      infoHash: '89abcdef0123456789abcdef0123456789abcdef',
      // The preview ran under 'Automatic', and the request names the numbering that 'Automatic' found.
      numbering: { kind: 'season', seasonNumber: 1, isChosenByOwner: false },
      // The topic can be followed, so the follow switch is on.
      isFollowOn: true,
      // The new source starts at the priority 1.
      priority: 1,
      isNumberingUsed: false,
      // The list holds the two linked videos. The trailer has no link, and the other files are no videos.
      files: [
        { path: `${FOLDER}/Moonlit Harbor - S01E05.mkv`, code: 'S01E05', isSelected: false, isMadeByHand: false },
        { path: `${FOLDER}/Moonlit Harbor - S01E06.mkv`, code: 'S01E06', isSelected: true, isMadeByHand: false },
      ],
    })
  },
}

const PROPOSED_NUMBERING_PREVIEW = {
  ...SEASON_FOLDERS_PREVIEW,
  numbering: { kind: 'season', seasonNumber: 2, isChosenByOwner: false },
  numberingOrigin: 'proposed',
  automatic: null,
} as const

export const ACandidateWithAProposedNumbering: Story = {
  args: {
    state: createLoadedMapper(PROPOSED_NUMBERING_PREVIEW, {
      kind: 'candidate',
      id: 12,
      provider: 'rutracker',
      isMagnet: false,
      isReplacement: false,
    }),
  },
  play: async ({ canvas, userEvent, args }) => {
    await findMapper(canvas, 'Map files to episodes of Moonlit Harbor')
    await expect(canvas.getByText('rutracker candidate')).toBeVisible()
    // The confirm step names the proposed numbering and says that the owner confirms it.
    await expect(
      canvas.getByText(
        'Bare numbers are episodes of season 2. The service proposes this numbering because the anime id lists ' +
          'do not know this season. Nothing downloads until you confirm it.',
      ),
    ).toBeVisible()

    await (await getUser(userEvent)).click(canvas.getByRole('button', { name: /^Download / }))

    // The download confirms the proposed numbering.
    await expect(args.onDownload).toHaveBeenCalledWith(
      expect.objectContaining({ numbering: { kind: 'season', seasonNumber: 2, isChosenByOwner: false } }),
    )
  },
}
