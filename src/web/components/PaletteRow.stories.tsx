import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, waitFor, within } from 'storybook/test'
import { expectForcedColors, getDrawnLook, getIcon, getRealUser } from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import { FAILING_POSTER_URL, POSTER_URL } from '../stories/posters'
import { PaletteRow } from './PaletteRow'

const meta = {
  title: 'Primitives/PaletteRow',
  component: PaletteRow,
  args: {
    id: 'palette-row',
    label: 'Choose a .torrent file',
    sub: 'Or drop it anywhere on the page',
    icon: 'file',
    isSelected: false,
    isDisabled: false,
    onRun: fn(),
    onSelect: fn(),
  },
  // A row is an option of the list of the palette. The space under the list puts the center of the page under
  // the rows, and the real pointer rests at that center between the stories.
  decorators: [
    (Story) => (
      <ul role="listbox" aria-label="Actions" style={{ width: 640, paddingBottom: 300 }}>
        {Story()}
      </ul>
    ),
  ],
  beforeEach: async () => {
    // The real pointer rests where the story before left it, and a pointer that moves over a row reports it.
    await (await getRealUser())?.unhover(document.body)
  },
} satisfies Meta<typeof PaletteRow>

export default meta
type Story = StoryObj<typeof meta>

/**
 * What the owner sees at a place on the middle line of the row, measured from its left or its right edge.
 * A hidden part is not found, and the row itself is the result.
 */
function getElementAt(row: HTMLElement, edge: 'left' | 'right', distance: number): Element {
  const box = row.getBoundingClientRect()
  const x = edge === 'left' ? box.left + distance : box.right - distance
  return document.elementFromPoint(x, box.top + box.height / 2)!
}

// The row has a padding of 12 px. The icon tile starts after it, and the arrow ends before it.
const getTile = (row: HTMLElement) => getElementAt(row, 'left', 14)
const getArrowPlace = (row: HTMLElement) => getElementAt(row, 'right', 18)

export const NotSelected: Story = {
  play: async ({ canvas, userEvent, args, globals }) => {
    const row = canvas.getByRole('option', { name: 'Choose a .torrent file Or drop it anywhere on the page' })
    await expect(row).toHaveAttribute('aria-selected', 'false')
    if (globals.theme === 'dark') await expect(getComputedStyle(row).backgroundColor).toBe('rgba(0, 0, 0, 0)')
    await expect(row.getBoundingClientRect().height).toBeGreaterThanOrEqual(52)
    await expect(getArrowPlace(row)).toBe(row)

    await userEvent.hover(row)
    await expect(args.onSelect).toHaveBeenCalled()
    await expect(args.onRun).not.toHaveBeenCalled()

    await userEvent.click(row)
    await expect(args.onRun).toHaveBeenCalledTimes(1)
  },
}

export const Selected: Story = {
  args: { isSelected: true },
  play: async ({ canvas, globals }) => {
    const row = canvas.getByRole('option', { selected: true })
    await expect(row).toHaveTextContent('Choose a .torrent file')
    await expect(getArrowPlace(row)).not.toBe(row)
    if (globals.theme === 'dark') {
      await expect(getComputedStyle(row).backgroundColor).toBe(DARK_COLORS.surfaceRaised)
      await expect(getComputedStyle(getTile(row)).backgroundColor).toBe(DARK_COLORS.accent)
    }
  },
}

export const Disabled: Story = {
  args: { label: 'This link is not complete', sub: 'Paste the whole link.', icon: 'alert', isDisabled: true },
  play: async ({ canvas, userEvent, args }) => {
    const row = canvas.getByRole('option', { name: /^This link is not complete/ })
    await expect(row).toHaveAttribute('aria-disabled', 'true')
    await expect(getComputedStyle(row).opacity).toBe('0.5')
    await expect(getComputedStyle(row).cursor).toBe('not-allowed')

    await userEvent.hover(row)
    await userEvent.click(row)

    await expect(args.onSelect).not.toHaveBeenCalled()
    await expect(args.onRun).not.toHaveBeenCalled()
  },
}

export const WithGroupHeading: Story = {
  args: { groupHeading: { id: 'group-heading', text: 'Add' } },
  play: async ({ canvas }) => {
    const heading = canvas.getByText('Add')
    await expect(heading).toBeVisible()
    await expect(getComputedStyle(heading).textTransform).toBe('none')
    const row = canvas.getByRole('option')
    await expect(heading.getBoundingClientRect().bottom).toBeLessThanOrEqual(row.getBoundingClientRect().top)
    // The heading is no option of the list.
    await expect(canvas.getAllByRole('option')).toHaveLength(1)
  },
}

const SERIES_ROW = { label: 'Moonlit Harbor', sub: 'Show the followed series', icon: undefined }

export const WithAPoster: Story = {
  args: { ...SERIES_ROW, posterUrl: POSTER_URL },
  play: async ({ canvas }) => {
    const row = canvas.getByRole('option', { name: /^Moonlit Harbor/ })
    const image = within(row).getByRole<HTMLImageElement>('presentation')
    await waitFor(() => expect(image.naturalWidth).toBeGreaterThan(0))
    await expect(image.getBoundingClientRect().width).toBe(24)
  },
}

export const APosterThatFailsToLoad: Story = {
  args: { ...SERIES_ROW, posterUrl: FAILING_POSTER_URL },
  render: (args) => (
    <>
      <PaletteRow {...args} />
      <PaletteRow {...args} id="row-for-comparison" posterUrl={undefined} icon="tv" />
    </>
  ),
  play: async ({ canvas }) => {
    const [row, rowWithTvIcon] = canvas.getAllByRole('option')
    await waitFor(() => expect(within(row!).queryByRole('presentation')).toBeNull())
    // The TV icon takes the place and the size of the poster, like the icon of a row without a poster.
    const [icon, otherIcon] = [getIcon(row!, 'tv'), getIcon(rowWithTvIcon!, 'tv')].map((element) =>
      element.getBoundingClientRect(),
    )
    await expect([icon!.left, icon!.width]).toEqual([otherIcon!.left, otherIcon!.width])
  },
}

export const TorrentRow: Story = {
  args: { label: 'Moonlit Harbor S01 1080p WEB-DL', sub: 'ongoarr, 4.3 GB, 42% downloaded', icon: 'layers' },
  play: async ({ canvas }) => {
    const row = canvas.getByRole('option', { name: /^Moonlit Harbor S01 1080p WEB-DL/ })
    await expect(within(row).getByText('ongoarr, 4.3 GB, 42% downloaded')).toBeVisible()
  },
}

export const TorrentRowWithoutACategory: Story = {
  args: {
    // The name has no place where a line can break.
    label: 'MoonlitHarborSeason01Complete1080pWebDownloadDualAudioMultipleSubtitlesInventedGroupWithAVeryLongName',
    sub: 'No category, 734 MB, 100% downloaded',
    icon: 'layers',
  },
  play: async ({ canvas }) => {
    const row = canvas.getByRole('option')
    await expect(within(row).getByText('No category, 734 MB, 100% downloaded')).toBeVisible()
    // A long name is cut to one line and does not make the row wider than the list.
    await expect(row.getBoundingClientRect().width).toBe(640)
    await expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth)
  },
}

export const LoadingRowOfTheTorrentList: Story = {
  args: { label: 'Loading the torrents of qBittorrent', sub: undefined, icon: 'layers', isDisabled: true },
  play: async ({ canvas }) => {
    const row = canvas.getByRole('option', { name: 'Loading the torrents of qBittorrent' })
    await expect(row).toHaveAttribute('aria-disabled', 'true')
  },
}

export const ErrorRowOfTheTorrentList: Story = {
  args: {
    label: 'The torrent list did not load',
    sub: 'qBittorrent cannot be reached (ECONNREFUSED). Select this row to try again.',
    icon: 'alert',
  },
  play: async ({ canvas, userEvent, args }) => {
    const row = canvas.getByRole('option', { name: /^The torrent list did not load/ })
    await expect(within(row).getByText(/^qBittorrent cannot be reached/)).toBeVisible()

    await userEvent.click(row)

    await expect(args.onRun).toHaveBeenCalledTimes(1)
  },
}

export const TheSelectedRowStandsOutInForcedColors: Story = {
  tags: ['forced-colors'],
  render: (args) => (
    <>
      <PaletteRow {...args} id="selected-row" label="Selected row" isSelected />
      <PaletteRow {...args} id="other-row" label="Other row" />
    </>
  ),
  play: async ({ canvas }) => {
    if (!(await expectForcedColors())) return
    const selected = canvas.getByRole('option', { name: /^Selected row/ })
    const other = canvas.getByRole('option', { name: /^Other row/ })
    await expect(getDrawnLook(selected)).not.toBe(getDrawnLook(other))
  },
}
