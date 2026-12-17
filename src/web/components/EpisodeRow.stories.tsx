import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, waitFor, within } from 'storybook/test'
import type { EpisodeFacts } from '../episode-rows'
import {
  expectForcedColors,
  expectWhileHovered,
  getDrawnLook,
  getDownloadMark,
  getEpisodeRow,
  getFilePort,
  getLineOnScreen,
  getRealUser,
  getRingCenter,
  getUser,
  isInView,
  queryLinkLineTitles,
  scriptPointer,
} from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import { createLinesStory } from '../stories/MapperRowsWithState'
import { DARK_COLORS } from '../stories/dark-colors'
import { SEASON_FOLDERS_PREVIEW, TOP_FOLDER, createLoadedMapper, getSeasonOneName } from '../stories/preview-fixture'
import { EpisodeRow } from './EpisodeRow'

/** The first episode of season 9, which is missing and has no linked file. */
const EPISODE: EpisodeFacts = {
  seasonNumber: 9,
  episodeNumber: 1,
  code: 'S09E01',
  status: 'missing',
  absoluteNumber: 168,
  linkedFileCount: 0,
  selectedFileCount: 0,
  isConflict: false,
}

const onAction = fn()

const meta = {
  title: 'Composites/EpisodeRow',
  component: EpisodeRow,
  args: { episode: EPISODE, isHighlighted: false, onPress: fn() },
  // A story with the whole lines view brings its own box.
  decorators: [
    (Story, { parameters }) => (parameters.isWholeTree ? Story() : <div style={{ width: 420 }}>{Story()}</div>),
  ],
  globals: { viewport: { value: 'width1440', isRotated: false } },
  beforeEach: async () => {
    onAction.mockReset()
    // The real pointer rests where the story before left it, and a row under the pointer has another background.
    await (await getRealUser())?.unhover(document.body)
  },
} satisfies Meta<typeof EpisodeRow>

export default meta
type Story = StoryObj<typeof meta>

const NO_BACKGROUND = 'rgba(0, 0, 0, 0)'

function getRow(canvas: StoryCanvas): HTMLElement {
  return canvas.getByRole('button')
}

/** The style of the ring at the start of the row, where a link line ends. */
function getRingStyle(row: HTMLElement): CSSStyleDeclaration {
  const box = row.getBoundingClientRect()
  return getComputedStyle(document.elementFromPoint(box.left + 8, box.top + box.height / 2)!)
}

export const NotLinked: Story = {
  play: async ({ canvas, userEvent, args, globals }) => {
    const row = getRow(canvas)
    await expect(row).toHaveAccessibleName('S09E01, #168, Missing')
    await expect(row).toHaveAttribute('aria-pressed', 'false')
    await expect(row.getBoundingClientRect().height).toBe(36)
    const ring = getRingStyle(row)
    await expect([ring.width, ring.height, ring.borderRadius]).toEqual(['10px', '10px', '50%'])
    if (globals.theme === 'dark') await expect(ring.borderColor).toBe(DARK_COLORS.borderStrong)
    // The row has no note without a linked file.
    await expect(row).not.toHaveTextContent(/files|selected/)

    await (await getUser(userEvent)).click(row)

    await expect(args.onPress).toHaveBeenCalledTimes(1)
    await expect(row).toHaveFocus()
  },
}

export const Linked: Story = {
  args: { episode: { ...EPISODE, linkedFileCount: 1 } },
  play: async ({ canvas, globals }) => {
    const row = getRow(canvas)
    await expect(row).toHaveAccessibleName('S09E01, #168, Missing, 1 linked file')
    // One linked file that is not selected gives no note.
    await expect(row).not.toHaveTextContent(/files|selected/)
    if (globals.theme === 'dark') await expect(getRingStyle(row).borderColor).toBe(DARK_COLORS.text)
  },
}

/** The status is a swatch of 12 by 14 px. Its label is in the name of the row, and the row does not print it. */
async function expectStatus(canvas: StoryCanvas, label: string) {
  const row = getRow(canvas)
  const box = within(row).getByRole('img', { name: label }).getBoundingClientRect()
  await expect([box.width, box.height]).toEqual([12, 14])
  await expect(row).toHaveTextContent(/^E01#168$/)
  await expect(row).toHaveAccessibleName(`S09E01, #168, ${label}`)
}

export const WatchedInJellyfin: Story = {
  args: { episode: { ...EPISODE, status: 'have', watchState: 'watched' } },
  play: async ({ canvas }) => {
    const row = getRow(canvas)
    await expect(row).toHaveAccessibleName('S09E01, #168, In Sonarr, Watched')
    await expect(within(row).getByText('Watched')).toBeVisible()
  },
}

export const WatchStateNotKnown: Story = {
  args: { episode: { ...EPISODE, status: 'have', watchState: 'unknown' } },
  play: async ({ canvas }) => {
    const row = getRow(canvas)
    await expect(row).toHaveAccessibleName('S09E01, #168, In Sonarr, Watch status is not known')
    await expect(within(row).getByText('Watch status is not known')).toBeVisible()
  },
}

export const UnwatchedInJellyfin: Story = {
  args: { episode: { ...EPISODE, status: 'have', watchState: 'unwatched' } },
  play: async ({ canvas }) => {
    const row = getRow(canvas)
    await expect(row).toHaveAccessibleName('S09E01, #168, In Sonarr')
    await expect(row).not.toHaveTextContent(/Watch/)
  },
}

export const InSonarr: Story = {
  args: { episode: { ...EPISODE, status: 'have' } },
  play: ({ canvas }) => expectStatus(canvas, 'In Sonarr'),
}

export const Downloading: Story = {
  args: { episode: { ...EPISODE, status: 'downloading' } },
  play: ({ canvas }) => expectStatus(canvas, 'Downloading'),
}

export const Missing: Story = {
  play: ({ canvas }) => expectStatus(canvas, 'Missing'),
}

export const NotAiredYet: Story = {
  args: { episode: { ...EPISODE, status: 'upcoming' } },
  play: ({ canvas }) => expectStatus(canvas, 'Not aired yet'),
}

export const NotMonitored: Story = {
  args: { episode: { ...EPISODE, status: 'unmonitored' } },
  play: ({ canvas }) => expectStatus(canvas, 'Not monitored'),
}

export const AbsoluteNumberAfterTheLabel: Story = {
  play: async ({ canvas }) => {
    const row = getRow(canvas)
    const label = within(row).getByText('E01').getBoundingClientRect()
    const absoluteNumber = within(row).getByText('#168').getBoundingClientRect()
    await expect(absoluteNumber.left).toBeGreaterThan(label.left)
    await expect(absoluteNumber.left - label.right).toBeLessThan(8)
    // The label holds no season. The season header above the row names it.
    await expect(row).not.toHaveTextContent('S09')
  },
}

export const SpecialWithoutAnAbsoluteNumber: Story = {
  args: { episode: { ...EPISODE, seasonNumber: 0, code: 'S00E01', status: 'have', absoluteNumber: null } },
  play: async ({ canvas }) => {
    const row = getRow(canvas)
    await expect(within(row).getByText('SP01')).toBeVisible()
    await expect(row).not.toHaveTextContent('#')
    await expect(row).toHaveAccessibleName('S00E01, In Sonarr')
  },
}

export const NoteNFilesWhenMoreThanOneFileIsLinked: Story = {
  args: { episode: { ...EPISODE, linkedFileCount: 3 } },
  play: async ({ canvas }) => {
    const row = getRow(canvas)
    await expect(within(row).getByText('3 files')).toBeVisible()
    await expect(row).toHaveAccessibleName('S09E01, #168, Missing, 3 linked files')
    // No file is selected, so the row has no download mark and no conflict note.
    await expect(row).not.toHaveTextContent(/selected|Downloads/)
  },
}

export const NoteNSelectedOnAConflict: Story = {
  args: { episode: { ...EPISODE, linkedFileCount: 3, selectedFileCount: 2, isConflict: true } },
  play: async ({ canvas, globals }) => {
    const row = getRow(canvas)
    const note = within(row).getByText('2 selected')
    await expect(note).toBeVisible()
    await expect(within(row).getByText('3 files')).toBeVisible()
    await expect(row).toHaveAccessibleName(
      'S09E01, #168, Missing, 3 linked files, conflict of 2 selected files, downloads',
    )
    // The row has the tint of a conflict.
    await expect(getComputedStyle(row).backgroundColor).not.toBe(NO_BACKGROUND)
    if (globals.theme === 'dark') await expect(getComputedStyle(note).color).toBe(DARK_COLORS.missing)
    // Selected files are linked, so the download mark stands beside the conflict note, at the end of the row.
    const mark = getDownloadMark(row).getBoundingClientRect()
    await expect(mark.width).toBeGreaterThan(12)
    await expect(mark.left).toBeGreaterThanOrEqual(note.getBoundingClientRect().right)
    await expect(row.getBoundingClientRect().right - mark.right).toBe(12)
  },
}

export const DownloadMarkWhenASelectedFileIsLinked: Story = {
  args: { episode: { ...EPISODE, linkedFileCount: 1, selectedFileCount: 1 } },
  play: async ({ canvas, globals }) => {
    const row = getRow(canvas)
    await expect(row).toHaveAccessibleName('S09E01, #168, Missing, 1 linked file, downloads')
    const mark = getDownloadMark(row)
    await expect(mark.getBoundingClientRect().width).toBeGreaterThan(12)
    // The mark stands at the end of the row.
    await expect(row.getBoundingClientRect().right - mark.getBoundingClientRect().right).toBe(12)
    if (globals.theme === 'dark') await expect(getComputedStyle(mark).color).toBe(DARK_COLORS.accent)
    await expect(getComputedStyle(row).backgroundColor).toBe(NO_BACKGROUND)
  },
}

export const HighlightedAfterAPress: Story = {
  ...createLinesStory(createLoadedMapper(SEASON_FOLDERS_PREVIEW), onAction),
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const movePointerAway = async () => ((await getRealUser()) ?? userEvent).unhover(document.body)
    const row = getEpisodeRow(canvas, 'S01E12')
    // The file of the episode stands below the visible part of the file list.
    const port = getFilePort(canvas, getSeasonOneName(12))
    const fileList = canvas.getByRole('list')
    await expect(isInView(port, fileList)).toBe(false)
    await expect(row).toHaveAttribute('aria-pressed', 'false')

    await user.click(row)
    // The pointer leaves the row, so that only the highlight makes the lines stand out.
    await movePointerAway()

    await expect(onAction).toHaveBeenLastCalledWith({ kind: 'highlightEpisode', code: 'S01E12' })
    await expect(row).toHaveAttribute('aria-pressed', 'true')
    // The mark of the row is 2 px wide, and the focus stays on the row.
    await expect(getComputedStyle(row).boxShadow).toMatch(/0px 0px 0px 2px inset$/)
    await expect(row).toHaveFocus()
    // The first linked file of the episode is in view now, and its line stands out from the other lines.
    await waitFor(() => expect(isInView(port, fileList)).toBe(true))
    const line = getLineOnScreen(canvas, getSeasonOneName(12), 'S01E12')
    const otherLine = getLineOnScreen(canvas, getSeasonOneName(6), 'S01E06')
    await waitFor(() => expect(getComputedStyle(line.curve).strokeWidth).toBe('3px'))
    await waitFor(() => expect(getComputedStyle(otherLine.group).opacity).toBe('0.16'))
    await expect(getComputedStyle(line.group).opacity).toBe('1')

    // A second press ends the highlight.
    await user.click(row)
    await movePointerAway()
    await expect(row).toHaveAttribute('aria-pressed', 'false')
    await expect(getComputedStyle(row).boxShadow).toBe('none')
    await waitFor(() => expect(getComputedStyle(otherLine.group).opacity).toBe('1'))
    await expect(getComputedStyle(line.curve).strokeWidth).toBe('1.5px')
  },
}

export const APortIsArmedAndTheNameStartsWithTheAction: Story = {
  render: (args) => (
    <>
      <EpisodeRow {...args} armedKind="file" />
      <EpisodeRow {...args} episode={{ ...EPISODE, linkedFileCount: 1, selectedFileCount: 1 }} armedKind="folder" />
    </>
  ),
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const [rowForFile, rowForFolder] = canvas.getAllByRole('button')
    await expect(rowForFile).toHaveAccessibleName('Link to S09E01, #168, Missing')
    await expect(rowForFolder).toHaveAccessibleName(
      'Map the videos of the folder from S09E01, #168, Missing, 1 linked file, downloads',
    )

    await user.click(rowForFile!)
    await expect(args.onPress).toHaveBeenLastCalledWith(false)
    await user.keyboard('{Shift>}')
    await user.click(rowForFile!)
    await user.keyboard('{/Shift}')
    await expect(args.onPress).toHaveBeenLastCalledWith(true)
    await user.keyboard('{Enter}')
    await expect(args.onPress).toHaveBeenLastCalledWith(false)
    await user.keyboard('{Shift>}{Enter}{/Shift}')
    await expect(args.onPress).toHaveBeenLastCalledWith(true)
    await expect(args.onPress).toHaveBeenCalledTimes(4)
    await expect(rowForFile).toHaveFocus()
  },
}

export const Hover: Story = {
  play: async ({ canvas, globals }) => {
    const row = getRow(canvas)
    await expect(getComputedStyle(row).backgroundColor).toBe(NO_BACKGROUND)
    await expectWhileHovered(row, async () => {
      if (globals.theme === 'dark') await expect(getComputedStyle(row).backgroundColor).toBe(DARK_COLORS.surfaceRaised)
      else await expect(getComputedStyle(row).backgroundColor).not.toBe(NO_BACKGROUND)
    })
  },
}

export const DropTarget: Story = {
  render: (args) => (
    <>
      <EpisodeRow {...args} />
      <EpisodeRow {...args} isDropTarget />
    </>
  ),
  play: async ({ canvas, globals }) => {
    const [rowAtRest, row] = canvas.getAllByRole('button')
    await expect(getComputedStyle(rowAtRest!).outlineStyle).toBe('none')
    // The outline lies inside the row, so the row keeps its size.
    const style = getComputedStyle(row!)
    await expect([style.outlineStyle, style.outlineWidth, style.outlineOffset]).toEqual(['dashed', '2px', '-2px'])
    await expect(row!.getBoundingClientRect().height).toBe(rowAtRest!.getBoundingClientRect().height)
    await expect(row!.getBoundingClientRect().width).toBe(rowAtRest!.getBoundingClientRect().width)
    if (globals.theme === 'dark') await expect(style.outlineColor).toBe(DARK_COLORS.accent)
    await expect(style.backgroundColor).not.toBe(NO_BACKGROUND)
  },
}

export const ADropOnThePortOfAnEpisodeThatAlreadyHasALinkMakesTheLink: Story = {
  ...createLinesStory(createLoadedMapper(SEASON_FOLDERS_PREVIEW), onAction),
  parameters: { isWholeTree: true, layout: 'fullscreen' },
  play: async ({ canvas }) => {
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    const nameOfS01E02 = getSeasonOneName(2)
    const port = getFilePort(canvas, nameOfS01E02)
    const row = getEpisodeRow(canvas, 'S01E05')
    // The row of S01E05 has a link, and the drop goes to the ring of the row, where its end marker lies.
    await expect(row).toHaveAccessibleName('S01E05, #5, In Sonarr, 1 linked file')
    const ring = getRingCenter(row)

    scriptPointer.press(port)
    scriptPointer.move(ring)
    await canvas.findByText('Link to S01E05')
    scriptPointer.release(ring)

    const path = `${TOP_FOLDER}/Season 1/${nameOfS01E02}`
    const episode = { seasonNumber: 1, episodeNumber: 5 }
    await waitFor(() => expect(onAction).toHaveBeenLastCalledWith({ kind: 'linkFile', path, episode }))
    await waitFor(() => expect(row).toHaveAccessibleName('S01E05, #5, In Sonarr, 2 linked files'))
    await expect(queryLinkLineTitles(canvas)).toHaveLength(22)
  },
}

export const TheHighlightedRowStandsOutInForcedColors: Story = {
  tags: ['forced-colors'],
  render: (args) => (
    <>
      <EpisodeRow {...args} isHighlighted />
      <EpisodeRow {...args} episode={{ ...EPISODE, episodeNumber: 2, code: 'S09E02', absoluteNumber: 169 }} />
    </>
  ),
  play: async ({ canvas }) => {
    if (!(await expectForcedColors())) return
    const highlighted = getEpisodeRow(canvas, 'S09E01')
    await expect(highlighted).toHaveAttribute('aria-pressed', 'true')
    await expect(getDrawnLook(highlighted)).not.toBe(getDrawnLook(getEpisodeRow(canvas, 'S09E02')))
  },
}
