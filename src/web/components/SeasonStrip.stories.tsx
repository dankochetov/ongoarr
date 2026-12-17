import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fn, waitFor, within } from 'storybook/test'
import type { EpisodeStatus } from '../api'
import { getStripView } from '../cards'
import { getRealUser, getUser } from '../stories/assertions'
import { FIXTURE_NOW, atLocalTime, createStripEpisode } from '../stories/state-fixture'
import { SeasonStrip } from './SeasonStrip'

type EpisodeOfDay = [status: EpisodeStatus, dayOfOctober: number | null]

/** A strip of season 2 whose episodes air on days of October 2026 at 17:30. The clock of the stories is 13 October. */
function createStrip(episodes: EpisodeOfDay[], seasonNumber = 2) {
  const stripEpisodes = episodes.map(([status, day], index) =>
    createStripEpisode(index + 1, status, day === null ? null : atLocalTime(2026, 10, day, 17, 30)),
  )
  return getStripView(seasonNumber, stripEpisodes, FIXTURE_NOW)
}

const AIRED: EpisodeOfDay[] = [1, 2, 3, 4, 5, 6, 7].map((day) => ['have', day])
// The episodes 1 to 8 aired, and episode 8 is missing. The episodes 9 to 12 air later.
const LATER: EpisodeOfDay[] = [14, 15, 16, 17].map((day) => ['upcoming', day])
const TWELVE_EPISODES: EpisodeOfDay[] = [...AIRED, ['missing', 8], ...LATER]

const meta = {
  title: 'Composites/SeasonStrip',
  component: SeasonStrip,
  args: { ...createStrip(TWELVE_EPISODES), onFindMissing: fn() },
  decorators: [(Story) => <div style={{ width: 720 }}>{Story()}</div>],
  globals: { viewport: { value: 'width1440', isRotated: false } },
  beforeEach: async () => {
    // The real pointer rests where the story before left it. Over a cell it opens the tooltip of that cell some
    // time after the story is drawn, and that tooltip can replace the one that a key opened.
    await (await getRealUser())?.unhover(document.body)
  },
} satisfies Meta<typeof SeasonStrip>

export default meta
type Story = StoryObj<typeof meta>
type StoryCanvas = Parameters<NonNullable<Story['play']>>[0]['canvas']

function getCells(canvas: StoryCanvas): HTMLElement[] {
  return within(canvas.getByRole('group')).getAllByRole('button')
}

/** The free space between each cell and the next one, in px. */
function getGaps(canvas: StoryCanvas): number[] {
  const boxes = getCells(canvas).map((cell) => cell.getBoundingClientRect())
  return boxes.slice(1).map((box, index) => box.left - boxes[index]!.right)
}

export const LabelOfASeason: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText('S2')).toBeVisible()
  },
}

export const LabelOfTheSpecials: Story = {
  args: createStrip([['have', 1]], 0),
  play: async ({ canvas }) => {
    await expect(canvas.getByText('SP')).toBeVisible()
    await expect(canvas.getByRole('group', { name: 'Specials: 1 in Sonarr' })).toBeVisible()
  },
}

export const CountOfEpisodesInSonarr: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText('7/12')).toBeVisible()
    await expect(getCells(canvas)).toHaveLength(12)
  },
}

export const FindMissingButton: Story = {
  args: createStrip([...AIRED.slice(0, 5), ['missing', 6], ['missing', 7], ['upcoming', 14]]),
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Find 2 missing' }))
    await expect(args.onFindMissing).toHaveBeenCalledTimes(1)
  },
}

export const EveryEpisodeInSonarr: Story = {
  args: createStrip(AIRED),
  play: async ({ canvas }) => {
    await expect(canvas.getByText('7/7')).toBeVisible()
    await expect(canvas.queryByRole('button', { name: /^Find/ })).toBeNull()
  },
}

export const MarkBeforeTheFirstEpisodeThatHasNotAired: Story = {
  play: async ({ canvas }) => {
    // A gap between two cells is 4 px. The mark of 2 px with its margins makes the gap before cell 9 wider.
    await expect(getGaps(canvas)).toEqual([4, 4, 4, 4, 4, 4, 4, 14, 4, 4, 4])
    // The mark is taller than the cells and does not move them: the cells start at the top of the strip.
    const label = canvas.getByText('S2').getBoundingClientRect()
    await expect(getCells(canvas)[0]!.getBoundingClientRect().top).toBe(label.top)
  },
}

export const NoMarkWhenTheFirstCellHasNotAired: Story = {
  args: createStrip([['upcoming', 14], ['upcoming', 15], ['upcoming', 16]]),
  play: async ({ canvas }) => {
    await expect(getGaps(canvas)).toEqual([4, 4])
  },
}

export const NoMarkWhenEveryEpisodeAired: Story = {
  args: createStrip(AIRED),
  play: async ({ canvas }) => {
    await expect(getGaps(canvas)).toEqual([4, 4, 4, 4, 4, 4])
  },
}

export const EpisodeWithoutAnAirDateCountsAsNotAired: Story = {
  args: createStrip([['have', 1], ['have', 2], ['upcoming', null], ['upcoming', null]]),
  play: async ({ canvas }) => {
    await expect(getGaps(canvas)).toEqual([4, 14, 4])
    await expect(canvas.getByRole('button', { name: 'S02E03, No air date yet. Not aired yet' })).toBeVisible()
  },
}

export const LongSeasonWraps: Story = {
  args: createStrip(Array.from({ length: 26 }, (_, index): EpisodeOfDay => ['have', (index % 12) + 1])),
  decorators: [(Story) => <div style={{ width: 400 }}>{Story()}</div>],
  play: async ({ canvas }) => {
    const cells = getCells(canvas)
    const [first, last] = [cells[0]!.getBoundingClientRect(), cells[25]!.getBoundingClientRect()]
    await expect(last.top).toBeGreaterThan(first.bottom)
    await expect(canvas.getByText('26/26')).toBeVisible()
  },
}

export const GroupWithTheSummaryAsLabel: Story = {
  args: createStrip([...AIRED, ['have', 8], ['missing', 9], ['upcoming', 14], ['upcoming', 15], ['upcoming', 16]]),
  play: async ({ canvas }) => {
    const group = canvas.getByRole('group', { name: 'Season 2: 8 in Sonarr, 1 missing, 3 not aired yet' })
    await expect(within(group).getAllByRole('button')).toHaveLength(12)
  },
}

export const OneStopInTheTabOrder: Story = {
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const cells = getCells(canvas)

    await user.tab()
    await expect(cells[0]).toHaveFocus()
    // The next stop is the button of the strip and not the second cell.
    await user.tab()
    await expect(canvas.getByRole('button', { name: 'Find 1 missing' })).toHaveFocus()

    // The Tab key comes back to the cell that had the focus last.
    await user.tab({ shift: true })
    await user.keyboard('{ArrowRight}{ArrowRight}')
    await expect(cells[2]).toHaveFocus()
    await user.tab()
    await user.tab({ shift: true })
    await expect(cells[2]).toHaveFocus()
  },
}

export const ArrowKeysMoveTheFocus: Story = {
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const cells = getCells(canvas)
    await user.tab()

    await user.keyboard('{ArrowRight}')
    await expect(cells[1]).toHaveFocus()
    // The tooltip follows the focus of the keyboard.
    await waitFor(() => expect(within(document.body).getByText('S02E02')).toBeVisible())
    await user.keyboard('{ArrowRight}{ArrowLeft}{ArrowLeft}')
    await expect(cells[0]).toHaveFocus()
    // The focus stays on the first cell at the start of the strip.
    await user.keyboard('{ArrowLeft}')
    await expect(cells[0]).toHaveFocus()
    // An arrow key with the Alt key belongs to the browser and moves nothing in the strip.
    await userEvent.keyboard('{Alt>}{ArrowRight}{/Alt}')
    await expect(cells[0]).toHaveFocus()
  },
}

export const HomeAndEndKeys: Story = {
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const cells = getCells(canvas)
    await user.tab()

    await user.keyboard('{End}')
    await expect(cells[11]).toHaveFocus()
    await user.keyboard('{ArrowRight}')
    await expect(cells[11]).toHaveFocus()
    await user.keyboard('{Home}')
    await expect(cells[0]).toHaveFocus()
  },
}

export const ATooltipDoesNotReturnWithItsEpisode: Story = {
  // The two buttons under the strip give it new data without the last episode, and then with it again.
  render: (args) => {
    const [episodeCount, setEpisodeCount] = useState(args.episodes.length)
    return (
      <>
        <SeasonStrip {...args} episodes={args.episodes.slice(0, episodeCount)} />
        <button type="button" onClick={() => setEpisodeCount(args.episodes.length - 1)}>
          Remove the last episode
        </button>
        <button type="button" onClick={() => setEpisodeCount(args.episodes.length)}>
          Add the last episode again
        </button>
      </>
    )
  },
  play: async ({ canvas, userEvent }) => {
    const page = within(document.body)
    await userEvent.hover(getCells(canvas)[11]!)
    await waitFor(() => expect(page.getByText('S02E12')).toBeVisible())

    // Calls without a pointer, so that no pointer event closes or opens a tooltip.
    canvas.getByRole<HTMLButtonElement>('button', { name: 'Remove the last episode' }).click()
    await waitFor(() => expect(getCells(canvas)).toHaveLength(11))
    await waitFor(() => expect(page.queryByText('S02E12')).toBeNull())
    canvas.getByRole<HTMLButtonElement>('button', { name: 'Add the last episode again' }).click()

    // The tooltip closed with its cell. The cell that comes back opens none.
    await waitFor(() => expect(getCells(canvas)).toHaveLength(12))
    await expect(page.queryByText('S02E12')).toBeNull()
  },
}

export const Below768: Story = {
  decorators: [(Story) => <div style={{ width: 343 }}>{Story()}</div>],
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas }) => {
    const cells = getCells(canvas)
    const lastCell = cells.at(-1)!.getBoundingClientRect()
    const count = canvas.getByText('7/12').getBoundingClientRect()
    const button = canvas.getByRole('button', { name: 'Find 1 missing' }).getBoundingClientRect()
    // The count and the button stand under the cells, in the column of the cells.
    await expect(count.top).toBeGreaterThanOrEqual(lastCell.bottom)
    await expect(button.top).toBeGreaterThanOrEqual(lastCell.bottom)
    await expect(count.left).toBe(cells[0]!.getBoundingClientRect().left)
    // The row of cells reaches the right edge of the strip, which is 343 px wide.
    const label = canvas.getByText('S2').getBoundingClientRect()
    await expect(canvas.getByRole('group').getBoundingClientRect().right - label.left).toBe(343)
    await expect(button.height).toBeGreaterThanOrEqual(24)
  },
}

export const Below768WithoutAMissingEpisode: Story = {
  args: createStrip([['have', 1]], 0),
  decorators: [(Story) => <div style={{ width: 343 }}>{Story()}</div>],
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas }) => {
    // Without a button the count stays in the row of the cells and takes no row of its own.
    const cell = getCells(canvas)[0]!.getBoundingClientRect()
    const count = canvas.getByText('1/1').getBoundingClientRect()
    await expect(count.top).toBeLessThan(cell.bottom)
    await expect(count.left).toBeGreaterThan(cell.right)
  },
}

/** Episodes in Sonarr that aired on 1 to 7 October, with the given watched states, counting from the first number. */
function createWatchedStrip(watchedStates: boolean[], firstNumber = 1) {
  const episodes = watchedStates.map((isWatched, index) => ({
    ...createStripEpisode(firstNumber + index, 'have', atLocalTime(2026, 10, index + 1, 17, 30)),
    isWatched,
  }))
  return getStripView(2, episodes, FIXTURE_NOW)
}

const MIXED_WATCHED_STATES = [true, false, false, true, false, true, false]

export const WatchedEpisodesShowTheCheckmarkAndKeepTheSummary: Story = {
  args: createWatchedStrip(MIXED_WATCHED_STATES),
  play: async ({ canvas }) => {
    // The summary is the one of a strip without watched episodes.
    await expect(canvas.getByRole('group', { name: 'Season 2: 7 in Sonarr' })).toBeVisible()
    await expect(getCells(canvas).filter((cell) => cell.querySelector('.watched-check') !== null)).toHaveLength(3)
    await expect(canvas.getByRole('button', { name: 'S02E01, Aired Thu 1 Oct, 17:30. In Sonarr. Watched' })).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'S02E02, Aired Fri 2 Oct, 17:30. In Sonarr' })).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'S02E03, Aired Sat 3 Oct, 17:30. In Sonarr' })).toBeVisible()
  },
}

export const CheckmarksChangeNeitherCellSizesNorTheRow: Story = {
  args: createWatchedStrip(MIXED_WATCHED_STATES),
  play: async ({ canvas }) => {
    const sizes = getCells(canvas).map((cell) => {
      const box = cell.getBoundingClientRect()
      return [box.width, box.height]
    })
    await expect(sizes).toEqual(MIXED_WATCHED_STATES.map(() => [28, 32]))
    await expect(getGaps(canvas)).toEqual([4, 4, 4, 4, 4, 4])
    const row = canvas.getByRole('group').getBoundingClientRect()
    await expect(row.height).toBe(32)
  },
}

export const WatchedEpisodesInTheLightTheme: Story = {
  ...CheckmarksChangeNeitherCellSizesNorTheRow,
  globals: { theme: 'light', viewport: { value: 'width1440', isRotated: false } },
}

export const WatchedEpisodesWithThreeDigits: Story = {
  args: createWatchedStrip([true, false, true, false], 98),
  play: async ({ canvas }) => {
    await expect(getCells(canvas).map((cell) => cell.textContent)).toEqual(['98', '99', '100', '101'])
    const boxes = getCells(canvas).map((cell) => cell.getBoundingClientRect())
    await expect(boxes.map((box) => [box.width, box.height])).toEqual([[28, 32], [28, 32], [28, 32], [28, 32]])
    await expect(getCells(canvas).filter((cell) => cell.querySelector('.watched-check') !== null)).toHaveLength(2)
  },
}

export const WatchedEpisodeKeepsTheKeyboardFocus: Story = {
  args: createWatchedStrip(MIXED_WATCHED_STATES),
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await user.tab()
    await user.keyboard('{ArrowRight}')
    await expect(getCells(canvas)[1]).toHaveFocus()
    await waitFor(() => expect(within(document.body).getByText(/Aired Fri 2 Oct, 17:30\. In Sonarr/)).toBeVisible())
  },
}

export const EveryLookCanCarryTheCheckmark: Story = {
  args: (() => {
    const looks: EpisodeStatus[] = ['have', 'downloading', 'missing', 'upcoming', 'unmonitored']
    const episodes = looks.map((status, index) => ({
      ...createStripEpisode(index + 1, status, atLocalTime(2026, 10, index + 1, 17, 30)),
      isWatched: true,
    }))
    return getStripView(2, episodes, FIXTURE_NOW)
  })(),
  play: async ({ canvas }) => {
    const cells = getCells(canvas)
    await expect(cells.map((cell) => cell.querySelector('.watched-check') !== null)).toEqual([true, true, true, true, true])
    await expect(cells.map((cell) => cell.getBoundingClientRect().height)).toEqual([32, 32, 32, 32, 32])
  },
}
