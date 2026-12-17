import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, within } from 'storybook/test'
import { getRealUser, getUser } from '../stories/assertions'
import { FIXTURE_NOW, atLocalTime, createStripEpisode } from '../stories/state-fixture'
import { LibrarySeriesCard } from './LibrarySeriesCard'

const meta = {
  title: 'Composites/LibrarySeriesCard',
  component: LibrarySeriesCard,
  args: {
    series: {
      id: 202,
      title: 'Paper Lanterns',
      year: 2021,
      status: 'ended',
      overview: null,
      strips: [
        {
          seasonNumber: 1,
          isMonitored: true,
          episodes: [
            createStripEpisode(1, 'have', atLocalTime(2026, 9, 6, 15)),
            createStripEpisode(2, 'missing', atLocalTime(2026, 9, 13, 15)),
          ],
        },
        { seasonNumber: 2, isMonitored: false, episodes: [createStripEpisode(1, 'unmonitored', atLocalTime(2026, 10, 1))] },
      ],
    },
    now: FIXTURE_NOW,
    isFollowBusy: false,
    isMonitorBusy: false,
    onFindMissing: fn(),
    onFindRelease: fn(),
    onFollow: fn(),
    onMonitorSeason: fn(),
  },
  decorators: [(Story) => <div style={{ maxWidth: 960 }}>{Story()}</div>],
  globals: { viewport: { value: 'width1440', isRotated: false } },
  beforeEach: async () => {
    await (await getRealUser())?.unhover(document.body)
  },
} satisfies Meta<typeof LibrarySeriesCard>

export default meta
type Story = StoryObj<typeof meta>

export const NotFollowed: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    // A series that is not followed has no sources block, no candidates and no hint.
    await expect(canvas.queryByRole('region', { name: 'Sources' })).toBeNull()
    await expect(canvas.queryByText(/candidate/i)).toBeNull()
    await expect(canvas.queryByText(/better than the file/i)).toBeNull()
    await expect(canvas.getByRole('group', { name: 'Season 1: 1 in Sonarr, 1 missing' })).toBeVisible()

    await user.click(canvas.getByRole('button', { name: 'Find 1 missing' }))
    await expect(args.onFindMissing).toHaveBeenCalledWith(1)

    await user.click(canvas.getByRole('button', { name: 'More actions for Paper Lanterns' }))
    await user.click(canvas.getByRole('menuitem', { name: 'Follow' }))
    await expect(args.onFollow).toHaveBeenCalledTimes(1)

    await user.click(canvas.getByRole('button', { name: 'More actions for Paper Lanterns' }))
    await user.click(canvas.getByRole('menuitem', { name: 'Find a release' }))
    await expect(args.onFindRelease).toHaveBeenCalledTimes(1)
  },
}

export const TheSwitchOfASeasonChangesItsMonitoredFlag: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const seasonOne = canvas.getByRole('switch', { name: 'Season 1' })
    const seasonTwo = canvas.getByRole('switch', { name: 'Season 2' })
    await expect(seasonOne).toBeChecked()
    await expect(seasonTwo).not.toBeChecked()
    await expect(seasonTwo).toHaveAccessibleDescription('1 episode')

    await user.click(seasonTwo)
    await user.click(seasonOne)

    await expect(args.onMonitorSeason).toHaveBeenNthCalledWith(1, 2, true)
    await expect(args.onMonitorSeason).toHaveBeenNthCalledWith(2, 1, false)
  },
}

export const WhileAChangeOfTheSeasonsRuns: Story = {
  args: { isMonitorBusy: true },
  play: async ({ canvas }) => {
    for (const seasonSwitch of canvas.getAllByRole('switch')) await expect(seasonSwitch).toBeDisabled()
  },
}

const WATCHED_STRIPS = [
  {
    seasonNumber: 1,
    isMonitored: true,
    episodes: [
      { ...createStripEpisode(1, 'have', atLocalTime(2026, 9, 6, 15)), isWatched: true },
      createStripEpisode(2, 'have', atLocalTime(2026, 9, 13, 15)),
      createStripEpisode(3, 'have', atLocalTime(2026, 9, 20, 15)),
    ],
  },
]

async function expectWatchedDetail(canvas: Parameters<NonNullable<Story['play']>>[0]['canvas']) {
  const cells = within(canvas.getByRole('group', { name: 'Season 1: 3 in Sonarr' })).getAllByRole('button')
  await expect(cells.map((cell) => cell.querySelector('.watched-check') !== null)).toEqual([true, false, false])
  await expect(cells[0]).toHaveAccessibleName(/In Sonarr\. Watched$/)
  await expect(cells[1]).toHaveAccessibleName(/In Sonarr$/)
  await expect(cells[2]).toHaveAccessibleName(/In Sonarr$/)
}

export const DetailPageShowsWatchedEpisodes: Story = {
  args: { series: { ...meta.args.series, strips: WATCHED_STRIPS } },
  play: async ({ canvas }) => {
    await expectWatchedDetail(canvas)
  },
}

export const DetailPageInTheLightTheme: Story = {
  ...DetailPageShowsWatchedEpisodes,
  globals: { theme: 'light', viewport: { value: 'width1440', isRotated: false } },
}

export const DetailPageOnAPhone: Story = {
  ...DetailPageShowsWatchedEpisodes,
  globals: { viewport: { value: 'height667', isRotated: false } },
}
