import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, within } from 'storybook/test'
import type { PreviewAnswer, PreviewFile } from '../api'
import { applyMapperAction } from '../mapper-actions'
import type { MapperAction } from '../mapper-actions'
import type { MapperFilter } from '../mapper-files'
import {
  expectFileTreeRows,
  getFileTreeRowTexts,
  getFileTreeRows,
  getRealUser,
  getRowControls,
  getUser,
} from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import { MapperRowsWithState } from '../stories/MapperRowsWithState'
import {
  EXTRA,
  LINK_TO_S01E01,
  NO_NUMBER,
  PREVIEW_WITH_UNMAPPED_FILE,
  SEASON_FOLDERS_PREVIEW,
  SEASON_FOLDERS_ROWS,
  TOP_FOLDER,
  createLoadedMapper,
  createSharedFile,
  createVideoFile,
  getNumberedName,
  getNumberedPath,
} from '../stories/preview-fixture'

type FileTreeStoryProps = {
  preview: PreviewAnswer
  filter: MapperFilter
  onAction: (action: MapperAction) => void
  onOpenPicker: (path: string) => void
}

/** The file tree of a preview under a filter, with the default expansion and the links of the preview. */
function FileTreeStory({ preview, filter, ...callbacks }: FileTreeStoryProps) {
  const state = applyMapperAction(createLoadedMapper(preview), { kind: 'setFilter', filter })
  return (
    <div style={{ display: 'grid', width: 720, height: 480 }}>
      <MapperRowsWithState state={state} hasTools={false} {...callbacks} />
    </div>
  )
}

const S01E01_IN_SONARR: PreviewAnswer['episodes'] = [
  { seasonNumber: 1, episodeNumber: 1, code: 'S01E01', status: 'have', absoluteNumber: 1 },
]

function createPreview(files: PreviewFile[], episodes: PreviewAnswer['episodes'] = []): PreviewAnswer {
  return { ...SEASON_FOLDERS_PREVIEW, files, episodes }
}

const meta = {
  title: 'Composites/FileTree',
  component: FileTreeStory,
  args: {
    preview: SEASON_FOLDERS_PREVIEW,
    filter: 'all',
    onAction: fn(),
    onOpenPicker: fn(),
  },
  globals: { viewport: { value: 'width1440', isRotated: false } },
  beforeEach: async () => {
    // The real pointer rests where the story before left it, and a row under the pointer has another background.
    await (await getRealUser())?.unhover(document.body)
  },
} satisfies Meta<typeof FileTreeStory>

export default meta
type Story = StoryObj<typeof meta>

/** The tree has a button for each of these folders and for no other. The button of an expanded folder collapses it. */
async function expectFolderButtons(canvas: StoryCanvas, names: string[]) {
  await expect(canvas.getAllByRole('button', { name: /^(Collapse|Expand) / })).toHaveLength(names.length)
  for (const name of names) await expect(canvas.getByRole('button', { name })).toBeVisible()
}

export const TorrentWithOneTopFolder: Story = {
  play: async ({ canvas }) => {
    // The top folder and all its rows are in the tree. The folders 'Extras' and 'Fonts' are collapsed.
    const filesOfCollapsedFolders = ['Moonlit Harbor - NCOP [1080p].mkv', 'Harbor Sans.ttf']
    await expectFileTreeRows(
      canvas,
      SEASON_FOLDERS_ROWS.filter(([, name]) => !filesOfCollapsedFolders.includes(name)),
    )
    const [topFolder] = getFileTreeRows(canvas)
    // The folder counts the video files directly in it and below it, with their size.
    await expect(within(topFolder!).getByText('24 videos')).toBeVisible()
    await expect(within(topFolder!).getByText('29.8 GB')).toBeVisible()
  },
}

export const FilesOutsideEveryFolder: Story = {
  args: {
    preview: createPreview([
      createVideoFile('Moonlit Harbor - Trailer.mkv', 700_000_000, EXTRA),
      createVideoFile('Pack/Moonlit Harbor S01E01.mkv', 1_300_000_000, LINK_TO_S01E01),
      createSharedFile('readme.txt'),
    ]),
  },
  play: async ({ canvas }) => {
    await expectFileTreeRows(canvas, [
      [0, 'Pack'],
      [1, 'Moonlit Harbor S01E01.mkv'],
      [0, 'Moonlit Harbor - Trailer.mkv'],
      [0, 'readme.txt'],
    ])
  },
}

export const NestedFoldersWithAnIndent: Story = {
  args: {
    preview: createPreview([
      createVideoFile('Pack/Season 1/Part 1/Moonlit Harbor S01E01.mkv', 1_300_000_000, LINK_TO_S01E01),
    ]),
  },
  play: async ({ canvas }) => {
    await expectFileTreeRows(canvas, [
      [0, 'Pack'],
      [1, 'Season 1'],
      [2, 'Part 1'],
      [3, 'Moonlit Harbor S01E01.mkv'],
    ])
    const getLeft = (name: string) => canvas.getByText(name).getBoundingClientRect().left
    // Each depth adds 16 px, and the file stands deeper than its folder.
    await expect(getLeft('Season 1') - getLeft('Pack')).toBe(16)
    await expect(getLeft('Part 1') - getLeft('Season 1')).toBe(16)
    await expect(getLeft('Moonlit Harbor S01E01.mkv') - getLeft('Part 1')).toBe(16)
  },
}

export const EveryFileOfTheTorrentIsARow: Story = {
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await user.click(canvas.getByRole('button', { name: 'Expand Extras' }))
    await user.click(canvas.getByRole('button', { name: 'Expand Fonts' }))

    await expectFileTreeRows(canvas, SEASON_FOLDERS_ROWS)
    // The 4 folders hold 28 files: 24 video files and 4 files that are not video.
    await expect(getFileTreeRows(canvas)).toHaveLength(32)
    await expect(canvas.getByText('Downloads with any selection')).toBeVisible()
    await expect(canvas.getAllByText('Downloads with Moonlit Harbor - 08 [1080p].mkv')).toHaveLength(2)
    await expect(canvas.getByText('Does not download')).toBeVisible()
  },
}

export const DefaultExpansionWithAutoMappedFiles: Story = {
  play: async ({ canvas, userEvent, args }) => {
    // Only the top folder and 'Season 1' hold a file that the mapping rules linked.
    await expectFolderButtons(canvas, [
      `Collapse ${TOP_FOLDER}`,
      'Expand Extras',
      'Expand Fonts',
      'Collapse Season 1',
    ])
    await expect(canvas.queryByText('Moonlit Harbor - NCOP [1080p].mkv')).toBeNull()

    const extras = canvas.getByRole('button', { name: 'Expand Extras' })
    await (await getUser(userEvent)).click(extras)

    await expect(args.onAction).toHaveBeenCalledWith({ kind: 'toggleFolder', folderId: `${TOP_FOLDER}/Extras` })
    await expect(canvas.getByText('Moonlit Harbor - NCOP [1080p].mkv')).toBeVisible()
    await expect(extras).toHaveAccessibleName('Collapse Extras')
    await expect(extras).toHaveFocus()
  },
}

export const DefaultExpansionWithoutAnAutoMappedFile: Story = {
  args: {
    preview: createPreview([
      createVideoFile('Pack/Extras/Moonlit Harbor - Trailer.mkv', 700_000_000, EXTRA),
      createSharedFile('Pack/Fonts/Harbor Sans.ttf'),
      createVideoFile('Pack/Season 1/Moonlit Harbor.mkv', 1_300_000_000, NO_NUMBER),
    ]),
  },
  play: async ({ canvas }) => {
    await expectFolderButtons(canvas, ['Collapse Pack', 'Collapse Extras', 'Collapse Fonts', 'Collapse Season 1'])
    await expect(getFileTreeRows(canvas)).toHaveLength(7)
    await expect(canvas.getByText('no episode number in the name')).toBeVisible()
  },
}

export const FolderWhoseAutoMappedFilesAreAllInSonarr: Story = {
  args: {
    preview: createPreview(
      [
        createVideoFile('Pack/Extras/Moonlit Harbor - Trailer.mkv', 700_000_000, EXTRA),
        createVideoFile('Pack/Season 1/Moonlit Harbor S01E01.mkv', 1_300_000_000, LINK_TO_S01E01),
      ],
      S01E01_IN_SONARR,
    ),
  },
  play: async ({ canvas }) => {
    await expectFolderButtons(canvas, ['Collapse Pack', 'Expand Extras', 'Collapse Season 1'])
    await expect(canvas.getByText('Already in Sonarr')).toBeVisible()
  },
}

export const AnotherFilterThanAll: Story = {
  args: { filter: 'missing' },
  play: async ({ canvas, userEvent, args }) => {
    // The missing set alone. The folders 'Extras', 'Fonts' and 'Season 1' hold no row of it and are left out.
    await expectFileTreeRows(canvas, [
      [0, TOP_FOLDER],
      [1, 'Moonlit Harbor - 08 [1080p].mkv'],
      [1, 'Moonlit Harbor - 09 [1080p].mkv'],
    ])
    // No dimmed row shows, also not the sidecar files of file 08.
    await expect(canvas.queryByText(/^Downloads with/)).toBeNull()
    await expect(canvas.queryByText('Does not download')).toBeNull()
    // The folder still counts every video below it.
    await expect(getFileTreeRowTexts(canvas, TOP_FOLDER)).toEqual([TOP_FOLDER, '24 videos', '29.8 GB', '2 selected'])
    const folderCheckbox = canvas.getByRole('checkbox', { name: `Select the videos in ${TOP_FOLDER}` })
    await expect(folderCheckbox).toBeChecked()

    await (await getUser(userEvent)).click(getRowControls(canvas, getNumberedName('09')).checkbox)

    // The episode is still missing, so the row stays, and the check box of the folder is mixed.
    await expect(args.onAction).toHaveBeenCalledWith({ kind: 'toggleFile', path: getNumberedPath('09') })
    await expect(getFileTreeRows(canvas)).toHaveLength(3)
    await expect(folderCheckbox).toBePartiallyChecked()
  },
}

export const FilterNotMapped: Story = {
  args: { preview: PREVIEW_WITH_UNMAPPED_FILE, filter: 'notMapped' },
  play: async ({ canvas }) => {
    // The one unmapped video. The extra in 'Extras' and the sample have no link and are no unmapped files.
    await expectFileTreeRows(canvas, [
      [0, TOP_FOLDER],
      [1, 'Staff talk [1080p].mkv'],
    ])
    await expect(canvas.queryByText('Extra')).toBeNull()
    await expect(getFileTreeRowTexts(canvas, 'Staff talk [1080p].mkv')).toEqual([
      'Staff talk [1080p].mkv',
      'Not mapped',
      '700 MB',
      'no episode number in the name',
      'Choose',
    ])
  },
}

export const TheFilterMatchesNothing: Story = {
  args: { filter: 'conflicts' },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('No file matches this filter.')).toBeVisible()
    await expect(canvas.queryByRole('listitem')).toBeNull()
    await expect(canvas.getByRole('heading', { name: 'Torrent' })).toBeVisible()
  },
}

export const ColumnHeadTorrent: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('heading', { name: 'Torrent' })).toBeVisible()
    await expect(canvas.getByRole('region', { name: 'Torrent' })).toBeVisible()
  },
}

export const TheScrollPositionStaysAfterARedraw: Story = {
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const list = canvas.getByRole('list')
    // The head stays in place, and the rows scroll under it.
    await expect(list.scrollHeight).toBeGreaterThan(list.clientHeight)
    list.scrollTop = 80

    await user.click(canvas.getByRole('button', { name: 'Expand Fonts' }))
    await expect(canvas.getByText('Harbor Sans.ttf')).toBeVisible()
    await expect(list.scrollTop).toBe(80)

    await user.click(canvas.getByRole('button', { name: 'Collapse Fonts' }))
    await expect(canvas.queryByText('Harbor Sans.ttf')).toBeNull()
    await expect(list.scrollTop).toBe(80)
  },
}

export const TheArrowKeysMoveTheFocusBetweenTheRows: Story = {
  // The Tab key needs a control after the tree to leave it.
  decorators: [
    (Story) => (
      <>
        {Story()}
        <button type="button">Control after the tree</button>
      </>
    ),
  ],
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const controlAfterTheTree = canvas.getByRole('button', { name: 'Control after the tree' })
    // The tree shows 23 video rows with three controls each and 4 folder rows.
    await expect(canvas.getAllByRole('combobox')).toHaveLength(23)

    await user.tab()
    await expect(canvas.getByRole('button', { name: `Collapse ${TOP_FOLDER}` })).toHaveFocus()
    await user.tab()
    await expect(canvas.getByRole('checkbox', { name: `Select the videos in ${TOP_FOLDER}` })).toHaveFocus()
    await user.tab()
    await expect(controlAfterTheTree).toHaveFocus()

    const rowOf07 = getRowControls(canvas, getNumberedName('07'))
    const rowOf08 = getRowControls(canvas, getNumberedName('08'))
    const rowOf09 = getRowControls(canvas, getNumberedName('09'))
    await user.click(rowOf07.codeField)
    await user.tab({ shift: true })
    await expect(rowOf07.checkbox).toHaveFocus()
    // The two rows between the files 07 and 08 are no videos and have no control.
    await user.keyboard('{ArrowDown}')
    await expect(rowOf08.checkbox).toHaveFocus()
    await user.keyboard('{ArrowDown}')
    await expect(rowOf09.checkbox).toHaveFocus()
    await user.keyboard('{ArrowUp}')
    await expect(rowOf08.checkbox).toHaveFocus()
    await expect(rowOf08.checkbox).toBeChecked()

    await user.tab()
    await expect(rowOf08.codeField).toHaveFocus()
    // In a code field the arrow keys belong to the list of suggestions.
    await user.keyboard('{ArrowUp}')
    await expect(rowOf08.codeField).toHaveFocus()
    await user.tab()
    await expect(rowOf08.pickerButton).toHaveFocus()
    await user.keyboard('{ArrowDown}')
    await expect(rowOf09.pickerButton).toHaveFocus()
    await user.keyboard('{ArrowUp}{ArrowUp}')
    await expect(rowOf07.pickerButton).toHaveFocus()

    await user.tab()
    await expect(controlAfterTheTree).toHaveFocus()
    await user.tab({ shift: true })
    await expect(rowOf07.pickerButton).toHaveFocus()
  },
}
