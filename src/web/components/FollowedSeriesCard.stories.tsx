import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fn, waitFor, within } from 'storybook/test'
import { getBusyKey } from '../actions'
import { getFailedJobKey } from '../cards'
import {
  countRunningAnimations,
  findAnimatedElements,
  findAnimation,
  finishAnimationsNamed,
  getOverlap,
  getRealUser,
  getUser,
} from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import { FAILING_POSTER_URL, POSTER_URL } from '../stories/posters'
import {
  FAILED_IN_DOWNLOAD,
  FAILED_IN_IMPORT,
  FIXTURE_NOW,
  LONG_IMPORT_MESSAGE,
  atLocalTime,
  createCandidate,
  createFollowedSeries,
  createJob,
  createSource,
  createStripEpisode,
} from '../stories/state-fixture'
import { FollowedSeriesCard } from './FollowedSeriesCard'

/** Season 1: five episodes in Sonarr, one missing, and two that air later. */
const SEASON_ONE = {
  seasonNumber: 1,
  episodes: [
    ...[1, 2, 3, 4, 5].map((day) => createStripEpisode(day, 'have', atLocalTime(2026, 10, day, 17, 30))),
    createStripEpisode(6, 'missing', atLocalTime(2026, 10, 9, 17, 30)),
    createStripEpisode(7, 'upcoming', atLocalTime(2026, 10, 16, 17, 30)),
    createStripEpisode(8, 'upcoming', null),
  ],
}
const SPECIALS = { seasonNumber: 0, episodes: [createStripEpisode(1, 'have', atLocalTime(2025, 12, 24, 12, 0))] }
const SEASON_TWO = {
  seasonNumber: 2,
  episodes: [
    createStripEpisode(1, 'upcoming', atLocalTime(2026, 11, 6, 17, 30)),
    createStripEpisode(2, 'upcoming', null),
  ],
}
const SECOND_SOURCE = createSource({ id: 2, siteName: 'rutracker', label: 'rutracker', name: 'Moonlit Harbor 720p' })
const ERROR_TEXT = 'The torrent of the topic could not be downloaded: the tracker answered 503.'

const meta = {
  title: 'Composites/FollowedSeriesCard',
  component: FollowedSeriesCard,
  args: {
    series: createFollowedSeries({ strips: [SEASON_ONE], sources: [createSource(), SECOND_SOURCE] }),
    downloadingJobs: [],
    failedJobs: [],
    jumpCount: null,
    expandedKeys: new Set<string>(),
    busyKeys: new Set<string>(),
    shownSourceIds: null,
    now: FIXTURE_NOW,
    getPosterUrl: () => POSTER_URL,
    onFlashEnd: fn(),
    onLandingEnd: fn(),
    onCheckNow: fn(),
    onAddSource: fn(),
    onFindMissing: fn(),
    onFindRelease: fn(),
    onUnfollow: fn(),
    onToggleDetails: fn(),
    onPauseToggle: fn(),
    onSavePriority: fn(async () => true),
    onSaveNyaaPriority: fn(async () => true),
    onToggleNyaa: fn(),
    onOpenMapper: fn(),
    onCheckSource: fn(),
    onMoveSource: fn(),
    onCopyLink: fn(),
    onRemoveSource: fn(),
    onRetryFailedJob: fn(),
    onOpenDetail: fn(),
    onPreviewCandidate: fn(),
    onDismissCandidate: fn(async () => true),
  },
  decorators: [(Story) => <div style={{ maxWidth: 960 }}>{Story()}</div>],
  globals: { viewport: { value: 'width1440', isRotated: false } },
  beforeEach: async () => {
    // The real pointer rests where the story before left it, and a pointer over a menu item changes its look.
    await (await getRealUser())?.unhover(document.body)
  },
} satisfies Meta<typeof FollowedSeriesCard>

export default meta
type Story = StoryObj<typeof meta>
type StoryCanvas = Parameters<NonNullable<Story['play']>>[0]['canvas']

/** The box of the poster, also when it holds no image. It is the thing at the left of the title. */
function getPosterBox(canvas: StoryCanvas): DOMRect {
  const card = canvas.getByRole('article').getBoundingClientRect()
  const title = canvas.getByRole('heading', { level: 3 }).getBoundingClientRect()
  return document.elementFromPoint((card.left + title.left) / 2 - 12, title.top + 20)!.getBoundingClientRect()
}

export const TheTitleOpensTheDetailPage: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const title = canvas.getByRole('heading', { level: 3, name: 'Moonlit Harbor' })
    const link = within(title).getByRole('link', { name: 'Moonlit Harbor' })
    await expect(link).toHaveAttribute('href', '/library/series/101')
    // The heading stays the place where a jump puts the focus.
    title.focus()
    await expect(title).toHaveFocus()

    await userEvent.click(link)

    await expect(args.onOpenDetail).toHaveBeenCalledWith(101)
  },
}

export const Healthy: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const card = canvas.getByRole('article')
    const title = canvas.getByRole('heading', { level: 3, name: 'Moonlit Harbor' })
    const strip = canvas.getByRole('group', { name: 'Season 1: 5 in Sonarr, 1 missing, 2 not aired yet' })
    const sources = canvas.getByRole('region', { name: 'Sources' })
    // The poster stands at the left. The head, the strips and the sources block stand under each other.
    const poster = getPosterBox(canvas)
    await expect(poster.width).toBe(88)
    await expect(poster.right).toBeLessThan(title.getBoundingClientRect().left)
    await expect(strip.getBoundingClientRect().top).toBeGreaterThan(title.getBoundingClientRect().bottom)
    await expect(sources.getBoundingClientRect().top).toBeGreaterThan(strip.getBoundingClientRect().bottom)
    await expect(strip.getBoundingClientRect().left).toBeGreaterThan(poster.right)
    await expect(card).toContainElement(sources)
    // The poster of a card loads only when the card comes near the view.
    await expect(canvas.getByRole('img', { name: 'Poster of Moonlit Harbor' })).toHaveAttribute('loading', 'lazy')

    await userEvent.click(canvas.getByRole('button', { name: 'Find 1 missing' }))
    await userEvent.click(canvas.getByRole('button', { name: 'Add a source' }))

    await expect(args.onFindMissing).toHaveBeenCalledWith(101, 1)
    await expect(args.onAddSource).toHaveBeenCalledWith(101)
  },
}

const MENU_LABEL = 'More actions for Moonlit Harbor'

export const MenuInTheHead: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const menuButton = canvas.getByRole('button', { name: MENU_LABEL })
    const title = canvas.getByRole('heading', { level: 3 }).getBoundingClientRect()
    const card = canvas.getByRole('article').getBoundingClientRect()
    // The menu stands in the row of the title, at the right end of the card.
    await expect(menuButton.getBoundingClientRect().top).toBe(title.top)
    await expect(menuButton.getBoundingClientRect().right).toBe(card.right - 25)

    for (const name of ['Add a source', 'Find another release', 'Stop following the series']) {
      await user.click(menuButton)
      await user.click(canvas.getByRole('menuitem', { name }))
    }

    await expect(args.onAddSource).toHaveBeenCalledWith(101)
    await expect(args.onFindRelease).toHaveBeenCalledWith(101)
    await expect(args.onUnfollow).toHaveBeenCalledWith(101)
    await expect(args.onUnfollow).toHaveBeenCalledTimes(1)
  },
}

export const CheckNowEnabled: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const button = canvas.getByRole('button', { name: 'Check now' })
    await expect(button).toBeEnabled()
    await expect(button).not.toHaveAttribute('aria-busy')
    // The button stands in the row of the title, at the left of the menu.
    const menuButton = canvas.getByRole('button', { name: MENU_LABEL }).getBoundingClientRect()
    await expect(button.getBoundingClientRect().right).toBeLessThan(menuButton.left)
    await expect(button.getBoundingClientRect().top).toBeGreaterThanOrEqual(menuButton.top)
    await expect(button.getBoundingClientRect().bottom).toBeLessThanOrEqual(menuButton.bottom)

    await user.click(button)

    await expect(args.onCheckNow).toHaveBeenCalledWith(101)
    await expect(args.onCheckNow).toHaveBeenCalledTimes(1)
    await expect(args.onCheckSource).not.toHaveBeenCalled()
  },
}

const DISABLED_SOURCES = [createSource({ isPaused: true }), { ...SECOND_SOURCE, isPaused: true }]

export const CheckNowDisabledWhenEverySourceIsDisabled: Story = {
  args: { series: createFollowedSeries({ isAllPaused: true, strips: [SEASON_ONE], sources: DISABLED_SOURCES }) },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const button = canvas.getByRole('button', { name: 'Check now' })
    await expect(button).toBeDisabled()
    await expect(canvas.getByText('Every source is disabled')).toBeVisible()

    // The real click skips the wait for an enabled target, like the owner who clicks a dimmed button.
    await user.click(button, { force: true })

    await expect(args.onCheckNow).not.toHaveBeenCalled()
  },
}

export const AnAnimeWithOnlyTheNyaaSource: Story = {
  args: {
    series: createFollowedSeries({
      strips: [SEASON_ONE],
      sources: [],
      nyaa: { priority: 0, isEnabled: true },
    }),
  },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const sources = canvas.getByRole('region', { name: 'Sources' })
    // The nyaa source is no topic source: the card counts 0 topic sources, and its text says that no topic source exists.
    await expect(canvas.getByText('0 topic sources')).toBeVisible()
    await expect(
      within(sources).getByText('The series has no topic source. Add a topic to download new episodes automatically.'),
    ).toBeVisible()
    await expect(within(sources).getAllByRole('listitem')).toHaveLength(1)
    await expect(within(sources).getByText('The nyaa list')).toBeVisible()
    await expect(within(sources).getByRole('button', { name: 'Disable the nyaa source' })).toBeVisible()
    // Nyaa has no check action, so 'Check now' has nothing to check.
    await expect(canvas.getByRole('button', { name: 'Check now' })).toBeDisabled()

    await user.click(within(sources).getByRole('button', { name: 'Disable the nyaa source' }))

    await expect(args.onToggleNyaa).toHaveBeenCalledWith(101, false)
  },
}

export const EveryTopicSourceIsDisabledAndTheNyaaSourceIsEnabled: Story = {
  args: {
    series: createFollowedSeries({
      isAllPaused: true,
      strips: [SEASON_ONE],
      sources: DISABLED_SOURCES,
      nyaa: { priority: 2, isEnabled: true },
    }),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Every topic source is disabled')).toBeVisible()
    await expect(canvas.queryByText('Every source is disabled')).toBeNull()
    await expect(within(canvas.getByRole('region', { name: 'Sources' })).getAllByRole('listitem')).toHaveLength(3)
  },
}

export const CheckNowBusyAndThenEnabledAgain: Story = {
  // The button under the card ends the request of 'Check now', like an answer of the service does.
  // The data of the card stays the same, like after a check that changed nothing.
  render: (args) => {
    const [busyKeys, setBusyKeys] = useState<ReadonlySet<string>>(new Set())
    return (
      <>
        <FollowedSeriesCard
          {...args}
          busyKeys={busyKeys}
          onCheckNow={(seriesId) => {
            args.onCheckNow(seriesId)
            setBusyKeys(new Set([getBusyKey('checkNow', seriesId)]))
          }}
        />
        <button type="button" onClick={() => setBusyKeys(new Set())}>
          End the request
        </button>
      </>
    )
  },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const button = canvas.getByRole('button', { name: 'Check now' })
    const endRequest = () => canvas.getByRole<HTMLButtonElement>('button', { name: 'End the request' }).click()

    await user.click(button)

    await expect(button).toHaveAttribute('aria-busy', 'true')
    await expect(button).toHaveAttribute('aria-disabled', 'true')
    // The one animation that stays is the spinning icon. The hover look of the button ends its transition.
    await waitFor(() => expect(countRunningAnimations(button)).toBe(1))
    await user.keyboard('{Enter}')
    await expect(args.onCheckNow).toHaveBeenCalledTimes(1)

    // A call without a pointer, so that the focus stays on 'Check now'.
    endRequest()

    await waitFor(() => expect(button).not.toHaveAttribute('aria-busy'))
    await expect(button).not.toHaveAttribute('aria-disabled')
    await expect(button).toHaveFocus()

    // A second check right after the first one works like the first.
    await user.keyboard('{Enter}')

    await expect(args.onCheckNow).toHaveBeenCalledTimes(2)
    await expect(button).toHaveAttribute('aria-busy', 'true')
    endRequest()
    await waitFor(() => expect(button).not.toHaveAttribute('aria-busy'))
  },
}

export const TheRemovalOfOneOfSeveralSources: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    // The entry of a row starts with no opacity.
    finishAnimationsNamed('source-row-enter')

    await user.click(canvas.getByRole('button', { name: 'More actions for the rutracker source' }))
    await user.click(canvas.getByRole('menuitem', { name: 'Delete this source' }))

    await expect(args.onRemoveSource).toHaveBeenCalledWith(2)
    await expect(args.onUnfollow).not.toHaveBeenCalled()
    const sources = within(canvas.getByRole('region', { name: 'Sources' }))
    await expect(sources.getByRole('button', { name: 'Add a source' })).toHaveFocus()
  },
}

/** The next state answer of the page after the removal: the series has no sources and is stalled for 4 days. */
const STALLED_WITHOUT_SOURCES = { sources: [], isStalled: true, stalledSince: atLocalTime(2026, 10, 9, 8, 0) }

export const TheRemovalOfTheLastSourceKeepsTheCard: Story = {
  args: { series: createFollowedSeries({ strips: [SEASON_ONE] }) },
  render: (args) => {
    const [series, setSeries] = useState(args.series)
    return (
      <FollowedSeriesCard
        {...args}
        series={series}
        onRemoveSource={(sourceId) => {
          args.onRemoveSource(sourceId)
          setSeries({ ...series, ...STALLED_WITHOUT_SOURCES })
        }}
      />
    )
  },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    // The entry of a row starts with no opacity.
    finishAnimationsNamed('source-row-enter')

    await user.click(canvas.getByRole('button', { name: 'More actions for the exampletracker source' }))
    await user.click(canvas.getByRole('menuitem', { name: 'Delete this source' }))

    await expect(args.onRemoveSource).toHaveBeenCalledWith(1)
    await expect(args.onUnfollow).not.toHaveBeenCalled()
    await expect(canvas.getByRole('article', { name: 'Moonlit Harbor' })).toBeVisible()
    const banner = canvas.getByRole('note')
    await expect(within(banner).getByText('Stalled for 4 days')).toBeVisible()
    await expect(within(banner).getByText('Aired episodes are missing, and the series has no topic source.')).toBeVisible()
    await expect(canvas.getByRole('group', { name: /^Season 1:/ })).toBeVisible()
    const sources = within(canvas.getByRole('region', { name: 'Sources' }))
    await expect(sources.queryAllByRole('listitem')).toEqual([])
    await expect(
      sources.getByText('The series has no topic source. Add a topic to download new episodes automatically.'),
    ).toBeVisible()
    await expect(sources.getByRole('button', { name: 'Add a source' })).toHaveFocus()
    await expect(canvas.getByRole('button', { name: 'Check now' })).toBeDisabled()
  },
}

export const NoSourcesAndNoMonitoredSeason: Story = {
  args: { series: createFollowedSeries({ seasons: [], strips: [], sources: [] }) },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('The series has no monitored seasons in Sonarr.')).toBeVisible()
    await expect(canvas.queryByRole('note')).toBeNull()
    await expect(canvas.getByRole('region', { name: 'Sources' })).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Check now' })).toBeDisabled()
  },
}

export const PosterFailsToLoad: Story = {
  args: { getPosterUrl: () => FAILING_POSTER_URL },
  play: async ({ canvas, globals }) => {
    await waitFor(() => expect(canvas.queryByRole('img')).toBeNull())
    // An empty tinted box keeps the size of the poster: 88 px wide with the ratio of 250 by 390.
    const box = getPosterBox(canvas)
    await expect(box.width).toBe(88)
    await expect(box.height).toBeCloseTo(137.28, 1)
    const posterBox = document.elementFromPoint(box.left + 10, box.top + 10)!
    if (globals.theme === 'dark') await expect(getComputedStyle(posterBox).backgroundColor).toBe(DARK_COLORS.surfaceRaised)
  },
}

export const MetaLine: Story = {
  args: {
    series: createFollowedSeries({
      seasons: [0, 1],
      strips: [SPECIALS, SEASON_ONE],
      sources: [createSource(), SECOND_SOURCE, createSource({ id: 3, siteName: 'files', label: 'files' })],
    }),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Specials, Season 1')).toBeVisible()
    await expect(canvas.getByText('3 topic sources')).toBeVisible()
    // The newest check of any source was 30 minutes ago.
    const head = canvas.getByRole('heading', { level: 3 }).parentElement!
    await expect(within(head).getByText('Checked 30 min ago')).toBeVisible()
  },
}

export const MetaLineWithOneSource: Story = {
  args: { series: createFollowedSeries({ strips: [SEASON_ONE] }) },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('1 topic source')).toBeVisible()
    await expect(canvas.getByText('Season 1')).toBeVisible()
  },
}

export const NeverChecked: Story = {
  args: {
    series: createFollowedSeries({
      strips: [SEASON_ONE],
      checkedAt: null,
      sources: [createSource({ checkedAt: null })],
    }),
  },
  play: async ({ canvas }) => {
    // The meta line of the card and the row of the source both say it.
    await expect(canvas.getAllByText('Not checked yet')).toHaveLength(2)
    await expect(canvas.queryByText(/^Checked/)).toBeNull()
  },
}

export const UnknownSeries: Story = {
  args: { series: createFollowedSeries({ title: null, strips: [SEASON_ONE] }), getPosterUrl: fn(() => POSTER_URL) },
  play: async ({ canvas, args }) => {
    await expect(canvas.getByRole('article', { name: 'Unknown series' })).toBeVisible()
    await expect(canvas.getByRole('heading', { level: 3, name: 'Unknown series' })).toBeVisible()
    // Sonarr has no poster for this series, so the card asks for none and shows the empty box.
    await expect(args.getPosterUrl).not.toHaveBeenCalled()
    await expect(canvas.queryByRole('img')).toBeNull()
    await expect(getPosterBox(canvas).width).toBe(88)
  },
}

export const SeveralSeasons: Story = {
  args: { series: createFollowedSeries({ seasons: [0, 1, 2], strips: [SPECIALS, SEASON_ONE, SEASON_TWO] }) },
  play: async ({ canvas, userEvent }) => {
    const groups = canvas.getAllByRole('group').map((group) => group.getAttribute('aria-label'))
    await expect(groups).toEqual([
      'Specials: 1 in Sonarr',
      'Season 1: 5 in Sonarr, 1 missing, 2 not aired yet',
      'Season 2: 2 not aired yet',
    ])
    await expect(canvas.getByText('SP')).toBeVisible()
    // The special aired in another year, so its tooltip text prints the year.
    const special = canvas.getByRole('button', { name: 'S00E01, Aired Wed 24 Dec 2025, 12:00. In Sonarr' })
    await expect(special).toBeVisible()

    // Only one tooltip of the card is open. The keyboard opens the tooltip of the first cell,
    // and the pointer then opens the tooltip of a cell in another strip.
    const page = within(document.body)
    const user = await getUser(userEvent)
    // The first three stops are the title link, 'Check now' and the menu of the card. The fourth stop is the first
    // season strip.
    await user.tab()
    await user.tab()
    await user.tab()
    await user.tab()
    await expect(special).toHaveFocus()
    await waitFor(() => expect(page.getByText('S00E01')).toBeVisible())
    await userEvent.hover(canvas.getByRole('button', { name: /^S02E01/ }))
    await waitFor(() => expect(page.getByText('S02E01')).toBeVisible())
    await expect(page.queryByText('S00E01')).toBeNull()

    // A tap on a cell of a third strip opens the tooltip of that cell and closes the one of the pointer.
    await userEvent.pointer({ keys: '[TouchA]', target: canvas.getByRole('button', { name: /^S01E06/ }) })
    await waitFor(() => expect(page.getByText('S01E06')).toBeVisible())
    await expect(page.queryByText('S02E01')).toBeNull()
  },
}

export const NoSeason: Story = {
  args: { series: createFollowedSeries({ seasons: [], strips: [] }) },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('No episode of the sources could be mapped to the series yet.')).toBeVisible()
    await expect(canvas.queryByRole('group')).toBeNull()
    await expect(canvas.getByRole('region', { name: 'Sources' })).toBeVisible()
  },
}

export const FailedCheckOnARow: Story = {
  args: {
    series: createFollowedSeries({
      strips: [SEASON_ONE],
      failingSourceCount: 1,
      sources: [createSource({ error: ERROR_TEXT }), SECOND_SOURCE],
    }),
  },
  play: async ({ canvas }) => {
    // The entry of a row starts with no opacity.
    finishAnimationsNamed('source-row-enter')
    const rows = within(canvas.getByRole('region', { name: 'Sources' })).getAllByRole('listitem')
    await expect(within(rows[0]!).getByText('The last check failed')).toBeVisible()
    await expect(within(rows[1]!).queryByText('The last check failed')).toBeNull()
    // The card has no banner for a failed check.
    await expect(canvas.queryByRole('note')).toBeNull()
    await expect(canvas.queryByRole('alert')).toBeNull()
  },
}

export const OneSourceHasTheMark: Story = {
  args: {
    series: createFollowedSeries({
      strips: [SEASON_ONE],
      sources: [createSource({ needsMappingCheck: true }), SECOND_SOURCE],
    }),
  },
  play: async ({ canvas, userEvent, args }) => {
    // The entry of a row starts with no opacity.
    finishAnimationsNamed('source-row-enter')
    const rows = within(canvas.getByRole('region', { name: 'Sources' })).getAllByRole('listitem')
    const button = within(rows[0]!).getByRole('button', { name: 'Mapping needs a check' })
    await expect(button).toBeVisible()
    await expect(within(rows[1]!).queryByRole('button', { name: 'Mapping needs a check' })).toBeNull()
    await expect(canvas.queryByRole('note')).toBeNull()
    await expect(canvas.queryByRole('alert')).toBeNull()

    await userEvent.click(button)

    await expect(args.onOpenMapper).toHaveBeenCalledTimes(1)
    await expect(args.onOpenMapper).toHaveBeenCalledWith(1)
  },
}

export const Below768: Story = {
  decorators: [(Story) => <div style={{ width: 343 }}>{Story()}</div>],
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas }) => {
    const card = canvas.getByRole('article').getBoundingClientRect()
    const title = canvas.getByRole('heading', { level: 3 }).getBoundingClientRect()
    const poster = getPosterBox(canvas)
    const strip = canvas.getByText('S1').getBoundingClientRect()
    const sources = canvas.getByRole('region', { name: 'Sources' }).getBoundingClientRect()
    // Only the head sits beside the poster of 56 px. Every other part starts under both, at the left edge.
    await expect(poster.width).toBe(56)
    await expect(title.left).toBeGreaterThan(poster.right)
    await expect(strip.top).toBeGreaterThanOrEqual(poster.bottom)
    await expect(strip.left).toBe(poster.left)
    await expect([sources.left, sources.right]).toEqual([card.left + 17, card.right - 17])
    // The menu takes its own row in the head: under the meta line, above the strip, at the right end.
    const menuButton = canvas.getByRole('button', { name: MENU_LABEL }).getBoundingClientRect()
    await expect(menuButton.top).toBeGreaterThanOrEqual(canvas.getByText('2 topic sources').getBoundingClientRect().bottom)
    await expect(menuButton.bottom).toBeLessThanOrEqual(strip.top)
    await expect(menuButton.right).toBe(card.right - 17)
    // 'Check now' stands in the row of the menu, at its left.
    const checkButton = canvas.getByRole('button', { name: 'Check now' }).getBoundingClientRect()
    await expect(checkButton.right).toBeLessThan(menuButton.left)
    await expect(checkButton.top).toBeGreaterThanOrEqual(menuButton.top)
    await expect(checkButton.bottom).toBeLessThanOrEqual(menuButton.bottom)
    // No interactive target is smaller than 24 by 24 px.
    for (const button of canvas.getAllByRole('button')) {
      const box = button.getBoundingClientRect()
      await expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(24)
    }
  },
}

export const ARefreshKeepsTheFocus: Story = {
  // The last button gives the card new data in new objects, like a refresh of the page does.
  render: (args) => {
    const [series, setSeries] = useState(args.series)
    const episodesInSonarr = SEASON_ONE.episodes.map((episode) => ({ ...episode, status: 'have' as const }))
    const refresh = () =>
      setSeries({
        ...args.series,
        checkedAt: atLocalTime(2026, 10, 13, 7, 59),
        strips: [{ ...SEASON_ONE, episodes: episodesInSonarr }],
        sources: args.series.sources.map((source) => ({ ...source, checkedAt: atLocalTime(2026, 10, 13, 7, 59) })),
      })
    return (
      <>
        <FollowedSeriesCard {...args} series={series} />
        <button type="button" onClick={refresh}>
          Refresh the card
        </button>
      </>
    )
  },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const poster = canvas.getByRole('img', { name: 'Poster of Moonlit Harbor' })
    const nameButton = canvas.getByRole('button', { name: 'Moonlit Harbor 720p' })
    const rows = within(canvas.getByRole('region', { name: 'Sources' })).getAllByRole('listitem')
    finishAnimationsNamed('source-row-enter')
    // The first three stops are the title link, 'Check now' and the menu of the card. The fourth stop is the season
    // strip.
    await user.tab()
    await user.tab()
    await user.tab()
    await user.tab()
    await user.keyboard('{ArrowRight}')
    const cell = canvas.getByRole('button', { name: /^S01E02/ })
    await expect(cell).toHaveFocus()

    // A call without a pointer, so that the focus stays on the cell.
    canvas.getByRole<HTMLButtonElement>('button', { name: 'Refresh the card' }).click()

    await waitFor(() => expect(canvas.getByText('8/8')).toBeVisible())
    await expect(canvas.getAllByText('Checked 1 min ago')).toHaveLength(3)
    // The same elements show the new data: the focus, the poster and the rows stay.
    await expect(cell).toHaveFocus()
    await expect(canvas.getByRole('img', { name: 'Poster of Moonlit Harbor' })).toBe(poster)
    await expect(canvas.getByRole('button', { name: 'Moonlit Harbor 720p' })).toBe(nameButton)
    for (const row of rows) await expect(findAnimation(row, 'source-row-enter')).toBeUndefined()
  },
}

export const AnImportedCellLandsInACardWithAnOpenMenu: Story = {
  // Each press of the last button gives the card the next state answer. In the first one Sonarr has the episode 6.
  // The second one changes only the time of the last check. The key of the cell stays, like on the page.
  render: (args) => {
    const [answerCount, setAnswerCount] = useState(0)
    const episodes = SEASON_ONE.episodes.map((episode) =>
      answerCount > 0 && episode.number === 6 ? { ...episode, status: 'have' as const } : episode,
    )
    const checkedAt = answerCount > 1 ? atLocalTime(2026, 10, 13, 7, 59) : args.series.checkedAt
    return (
      <>
        <FollowedSeriesCard
          {...args}
          series={{ ...args.series, checkedAt, strips: [{ ...SEASON_ONE, episodes }] }}
          importedCellKeys={new Set(answerCount > 0 ? ['101:S01E06'] : [])}
        />
        <button
          type="button"
          onClick={(event) => {
            // The press must not reach the document. There it would close the open menu like a click outside.
            event.stopPropagation()
            setAnswerCount((count) => count + 1)
          }}
        >
          Apply the next state answer
        </button>
      </>
    )
  },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const cell = canvas.getByRole('button', { name: /^S01E06/ })
    await user.click(canvas.getByRole('button', { name: MENU_LABEL }))
    const menuItem = canvas.getByRole('menuitem', { name: 'Add a source' })
    await expect(menuItem).toHaveFocus()
    const nextAnswerButton = canvas.getByRole<HTMLButtonElement>('button', { name: 'Apply the next state answer' })

    // A call without a pointer, so that the focus stays in the menu.
    nextAnswerButton.click()

    const strip = canvas.getByRole('group', { name: /^Season 1:/ })
    await expect(await findAnimatedElements(strip, 'episode-cell-land')).toEqual([cell])
    const landing = findAnimation(cell, 'episode-cell-land')!
    await expect(landing.effect!.getComputedTiming().iterations).toBe(1)
    // The landing is paused, so that it still runs when the next answer arrives.
    landing.pause()
    await expect(cell).toHaveAccessibleName(/In Sonarr$/)
    await expect(canvas.getByText('6/8')).toBeVisible()
    // The same menu is still open, and its item still has the focus.
    await expect(canvas.getByRole('menuitem', { name: 'Add a source' })).toBe(menuItem)
    await expect(menuItem).toHaveFocus()

    nextAnswerButton.click()

    // An answer that changes no status does not end the landing.
    await waitFor(() => expect(canvas.getByText('Checked 1 min ago')).toBeVisible())
    await expect(findAnimation(strip, 'episode-cell-land')).toBe(landing)
    await expect(args.onLandingEnd).not.toHaveBeenCalled()

    landing.finish()

    // The card reports the end of the landing with the key of the cell.
    await waitFor(() => expect(args.onLandingEnd).toHaveBeenCalledWith('101:S01E06'))
    await expect(args.onLandingEnd).toHaveBeenCalledTimes(1)
    await expect(menuItem).toHaveFocus()
  },
}

export const TheFocusGoesToTheTitleWhenItsControlDisappears: Story = {
  // The last button gives the card new data in which Sonarr has every episode, so the strip has no button.
  render: (args) => {
    const [series, setSeries] = useState(args.series)
    const episodesInSonarr = SEASON_ONE.episodes.map((episode) => ({ ...episode, status: 'have' as const }))
    return (
      <>
        <FollowedSeriesCard {...args} series={series} />
        <button
          type="button"
          onClick={() => setSeries({ ...args.series, strips: [{ ...SEASON_ONE, episodes: episodesInSonarr }] })}
        >
          Refresh the card
        </button>
      </>
    )
  },
  play: async ({ canvas }) => {
    canvas.getByRole('button', { name: 'Find 1 missing' }).focus()

    // A call without a pointer, so that the focus stays on the button of the strip.
    canvas.getByRole<HTMLButtonElement>('button', { name: 'Refresh the card' }).click()

    await waitFor(() => expect(canvas.queryByRole('button', { name: /^Find/ })).toBeNull())
    await expect(canvas.getByRole('heading', { level: 3, name: 'Moonlit Harbor' })).toHaveFocus()
  },
}

export const OneDownloadBar: Story = {
  args: {
    series: createFollowedSeries({ isAllPaused: true, strips: [SEASON_ONE] }),
    downloadingJobs: [createJob({ id: 5, state: 'downloading', codes: ['S01E06'], progress: 0.42 })],
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Downloading S01E06')).toBeVisible()
    await expect(canvas.getByText('42%')).toBeVisible()
    const bar = canvas.getByRole('progressbar', { name: 'Download of S01E06' })
    await expect(bar).toHaveAttribute('aria-valuenow', '42')
    await expect(canvas.getAllByRole('progressbar')).toHaveLength(1)
    // The download bar stands under the banner and above the season strips, inside the card.
    const banner = canvas.getByRole('note').getBoundingClientRect()
    const strip = canvas.getByRole('group', { name: /^Season 1:/ }).getBoundingClientRect()
    await expect(bar.getBoundingClientRect().top).toBeGreaterThan(banner.bottom)
    await expect(bar.getBoundingClientRect().bottom).toBeLessThan(strip.top)
    await expect(canvas.getByRole('article')).toContainElement(bar)
  },
}

export const SeveralDownloadBars: Story = {
  args: {
    downloadingJobs: [
      createJob({ id: 6, state: 'downloading', codes: ['S01E07', 'S01E08'], progress: null }),
      createJob({ id: 5, state: 'downloading', codes: ['S01E06'], progress: 0.42 }),
    ],
  },
  play: async ({ canvas }) => {
    // One bar for each downloading job, in the order of the jobs.
    const bars = canvas.getAllByRole('progressbar')
    await expect(bars.map((bar) => bar.getAttribute('aria-label'))).toEqual([
      'Download of S01E07, S01E08',
      'Download of S01E06',
    ])
    await expect(canvas.getByText('Downloading S01E07, S01E08')).toBeVisible()
    await expect(canvas.getByText('Waiting for qBittorrent')).toBeVisible()
    await expect(bars[0]).not.toHaveAttribute('aria-valuenow')
    await expect(canvas.getByText('Downloading S01E06')).toBeVisible()
    await expect(canvas.getByText('42%')).toBeVisible()
    await expect(bars[1]!.getBoundingClientRect().top).toBeGreaterThan(bars[0]!.getBoundingClientRect().bottom)
  },
}

export const ArticleWithItsTitleAsLabel: Story = {
  play: async ({ canvas }) => {
    const card = canvas.getByRole('article', { name: 'Moonlit Harbor' })
    await expect(card).toContainElement(canvas.getByRole('heading', { level: 3, name: 'Moonlit Harbor' }))
    await expect(card).toContainElement(canvas.getByRole('heading', { level: 4, name: 'Sources' }))
  },
}

export const FlashingAfterAJump: Story = {
  args: { jumpCount: 1 },
  tags: ['both-motion-settings'],
  // The space above the card makes the page longer than the window, so the jump has to scroll.
  decorators: [(Story) => <div style={{ paddingTop: 1200, paddingBottom: 1200 }}>{Story()}</div>],
  play: async ({ canvas, args, globals }) => {
    const card = canvas.getByRole('article', { name: 'Moonlit Harbor' })
    const isMotionReduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    // Under reduced motion the scroll has no animation, so the card is at its place at once.
    if (isMotionReduced) await expect(card.getBoundingClientRect().top).toBeCloseTo(81, 0)
    const flash = await waitFor(() => {
      const animation = findAnimation(card, isMotionReduced ? 'card-flash-without-fade' : 'card-flash')
      if (animation === undefined) throw new Error('The card does not flash.')
      return animation
    })
    flash.pause()
    await expect(flash.effect!.getComputedTiming().duration).toBe(1600)
    const outlined = (flash.effect as KeyframeEffect).target!
    if (globals.theme === 'dark') {
      await expect(getComputedStyle(outlined).boxShadow).toBe(`${DARK_COLORS.accent} 0px 0px 0px 2px`)
    }
    await expect(canvas.getByRole('heading', { level: 3 })).toHaveFocus()
    await waitFor(() => expect(card.getBoundingClientRect().top).toBeCloseTo(81, 0), { timeout: 4000 })

    flash.finish()

    await waitFor(() => expect(args.onFlashEnd).toHaveBeenCalledTimes(1))
  },
}

export const OneBanner: Story = {
  args: { failedJobs: [FAILED_IN_DOWNLOAD] },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const banner = canvas.getByRole('note')
    await expect(within(banner).getByText('The download of S01E06 failed')).toBeVisible()
    await expect(within(banner).getByText('The torrent was removed from qBittorrent.')).toBeVisible()
    const head = canvas.getByRole('heading', { level: 3 }).getBoundingClientRect()
    const strip = canvas.getByRole('group', { name: /^Season 1:/ }).getBoundingClientRect()
    await expect(banner.getBoundingClientRect().top).toBeGreaterThan(head.bottom)
    await expect(banner.getBoundingClientRect().bottom).toBeLessThan(strip.top)
    await expect(canvas.getByRole('article')).toContainElement(banner)

    await user.click(within(banner).getByRole('button', { name: 'Retry the download' }))

    await expect(args.onRetryFailedJob).toHaveBeenCalledTimes(1)
    await expect(args.onRetryFailedJob).toHaveBeenCalledWith(FAILED_IN_DOWNLOAD)
  },
}

export const TwoBanners: Story = {
  args: { failedJobs: [FAILED_IN_DOWNLOAD, FAILED_IN_IMPORT], busyKeys: new Set([getBusyKey('retry', 4)]) },
  play: async ({ canvas }) => {
    const [newest, older] = canvas.getAllByRole('note')
    await expect(within(newest!).getByText('The download of S01E06 failed')).toBeVisible()
    await expect(within(older!).getByText('The import of S01E04, S01E05 failed')).toBeVisible()
    await expect(older!.getBoundingClientRect().top).toBeGreaterThanOrEqual(newest!.getBoundingClientRect().bottom)
    await expect(within(older!).getByRole('button', { name: 'Retry the import' })).toHaveAttribute('aria-busy', 'true')
    await expect(within(newest!).getByRole('button', { name: 'Retry the download' })).not.toHaveAttribute('aria-busy')
  },
}

export const TheFocusGoesToTheTitleWhenTheBannerOfARetriedJobDisappears: Story = {
  args: { failedJobs: [FAILED_IN_DOWNLOAD] },
  // The last button gives the card new data in which the job runs again, so the card has no banner.
  render: (args) => {
    const [failedJobs, setFailedJobs] = useState(args.failedJobs)
    return (
      <>
        <FollowedSeriesCard {...args} failedJobs={failedJobs} />
        <button type="button" onClick={() => setFailedJobs([])}>
          Refresh the card
        </button>
      </>
    )
  },
  play: async ({ canvas }) => {
    canvas.getByRole('button', { name: 'Retry the download' }).focus()

    // A call without a pointer, so that the focus stays on the retry button.
    canvas.getByRole<HTMLButtonElement>('button', { name: 'Refresh the card' }).click()

    await waitFor(() => expect(canvas.queryByRole('note')).toBeNull())
    await expect(canvas.getByRole('heading', { level: 3, name: 'Moonlit Harbor' })).toHaveFocus()
  },
}

export const AnExpandedMessageStaysOpenWhenAPollAddsAFailedJob: Story = {
  args: {
    failedJobs: [{ ...FAILED_IN_IMPORT, message: LONG_IMPORT_MESSAGE }],
    expandedKeys: new Set([getFailedJobKey(FAILED_IN_IMPORT.id)]),
  },
  // The last button gives the card the next poll. It brings a newer failed job and new objects for the older one.
  render: (args) => {
    const [failedJobs, setFailedJobs] = useState(args.failedJobs)
    return (
      <>
        <FollowedSeriesCard {...args} failedJobs={failedJobs} />
        <button
          type="button"
          onClick={() => setFailedJobs([FAILED_IN_DOWNLOAD, ...failedJobs.map((job) => ({ ...job }))])}
        >
          Poll
        </button>
      </>
    )
  },
  play: async ({ canvas }) => {
    const collapseButton = canvas.getByRole('button', { name: 'Show less', expanded: true })
    collapseButton.focus()

    // A call without a pointer, so that the focus stays on the button that collapses the message.
    canvas.getByRole<HTMLButtonElement>('button', { name: 'Poll' }).click()

    await waitFor(() => expect(canvas.getAllByRole('note')).toHaveLength(2))
    await expect(canvas.getByRole('button', { name: 'Show less', expanded: true })).toBe(collapseButton)
    await expect(collapseButton).toHaveFocus()
  },
}

const RUSSIAN_CANDIDATE = createCandidate()
const ENGLISH_CANDIDATE = createCandidate({
  id: 32,
  provider: 'nyaa',
  title: '[Tide] Moonlit Harbor - 05 (1080p)',
  topicUrl: null,
  facts: {
    ...RUSSIAN_CANDIDATE.facts,
    subtitleLevel: { value: 'englishOnly', state: 'detected', origin: null },
    hasOriginalAudio: { value: true, state: 'detected', origin: null },
  },
})
const SERIES_WITH_CANDIDATES = createFollowedSeries({
  strips: [SEASON_ONE],
  sources: [createSource()],
  candidates: [RUSSIAN_CANDIDATE, ENGLISH_CANDIDATE],
})

function getCandidateRows(canvas: StoryCanvas): HTMLElement[] {
  return within(canvas.getByRole('region', { name: 'Candidates' })).getAllByRole('listitem')
}

export const CandidatesInTheOrderOfTheAnswer: Story = {
  args: { series: SERIES_WITH_CANDIDATES },
  play: async ({ canvas, userEvent, args }) => {
    const block = canvas.getByRole('region', { name: 'Candidates' })
    const rows = getCandidateRows(canvas)
    await expect(rows).toHaveLength(2)
    await expect(rows[0]).toHaveTextContent(/^rutracker/)
    await expect(rows[1]).toHaveTextContent(/^nyaa/)
    // The candidates stand under the strips and above the sources.
    const strip = canvas.getByRole('group', { name: /^Season 1:/ }).getBoundingClientRect()
    const sources = canvas.getByRole('region', { name: 'Sources' }).getBoundingClientRect()
    await expect(block.getBoundingClientRect().top).toBeGreaterThan(strip.bottom)
    await expect(block.getBoundingClientRect().bottom).toBeLessThan(sources.top)

    // The preview action opens the preview of the candidate in its series.
    await userEvent.click(within(rows[1]!).getByRole('button', { name: 'Preview files' }))

    await expect(args.onPreviewCandidate).toHaveBeenCalledWith(101, ENGLISH_CANDIDATE)
  },
}

export const DismissRemovesTheRow: Story = {
  args: { series: SERIES_WITH_CANDIDATES },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const [first, second] = getCandidateRows(canvas)

    await user.click(within(first!).getByRole('button', { name: 'Dismiss' }))

    await expect(args.onDismissCandidate).toHaveBeenCalledWith(31)
    await expect(first).not.toBeInTheDocument()
    await expect(getCandidateRows(canvas)).toEqual([second])
    // The button left with its row, so the focus is on the title of the card.
    await waitFor(() => expect(canvas.getByRole('heading', { level: 3 })).toHaveFocus())

    // The last candidate takes the block with it.
    await user.click(within(second!).getByRole('button', { name: 'Dismiss' }))

    await expect(args.onDismissCandidate).toHaveBeenCalledWith(32)
    await expect(canvas.queryByRole('region', { name: 'Candidates' })).toBeNull()
  },
}

export const ARefusedDismissBringsTheRowBack: Story = {
  args: { series: SERIES_WITH_CANDIDATES, onDismissCandidate: fn(async () => false) },
  play: async ({ canvas, userEvent, args }) => {
    const [first] = getCandidateRows(canvas)

    await userEvent.click(within(first!).getByRole('button', { name: 'Dismiss' }))

    await expect(args.onDismissCandidate).toHaveBeenCalledWith(31)
    await waitFor(() => expect(getCandidateRows(canvas)).toHaveLength(2))
  },
}

export const NoCandidatesBlockWithoutACandidate: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('region', { name: 'Sources' })).toBeVisible()
    await expect(canvas.queryByRole('region', { name: 'Candidates' })).toBeNull()
    await expect(canvas.queryByRole('button', { name: 'Dismiss' })).toBeNull()
  },
}

const BETTER_CANDIDATE = createCandidate({
  id: 33,
  title: 'Moonlit Harbor / Лунная гавань [S01E01-05 из 08] WEB-DL 1080p Sub (Rus)',
  coveredCodes: [],
  replacements: [
    {
      episode: { seasonNumber: 1, episodeNumber: 4 },
      isBetter: true,
      from: { subtitleLevel: 'englishOnly', resolution: 1080 },
      to: { subtitleLevel: 'knownRussian', resolution: 1080 },
    },
  ],
  isBetterThanFile: true,
})

export const TheHintNamesTheBetterCandidateAndTakesNoAction: Story = {
  args: {
    series: createFollowedSeries({
      strips: [SEASON_ONE],
      sources: [createSource()],
      candidates: [BETTER_CANDIDATE, ENGLISH_CANDIDATE],
    }),
  },
  play: async ({ canvas, userEvent, args }) => {
    const hint = canvas.getByText(/^A candidate is better than a file in the library\./).closest('[role="note"]') as HTMLElement
    await expect(hint).toBeVisible()
    await expect(hint).toHaveTextContent('To replace the files, preview the candidate and confirm the files.')
    await expect(within(hint).queryAllByRole('listitem')).toEqual([])
    await expect(within(hint).queryAllByRole('button')).toEqual([])
    await expect(within(hint).queryAllByRole('link')).toEqual([])

    await userEvent.click(hint)

    await expect(args.onPreviewCandidate).not.toHaveBeenCalled()
    await expect(args.onFindRelease).not.toHaveBeenCalled()
    await expect(args.onDismissCandidate).not.toHaveBeenCalled()
  },
}

export const NoHintWithoutABetterCandidate: Story = {
  args: { series: SERIES_WITH_CANDIDATES },
  play: async ({ canvas }) => {
    await expect(canvas.queryByText(/better than a file in the library/)).toBeNull()
  },
}

/** Five candidates that each add one missing episode, in the series sort. */
const FIVE_CANDIDATES = [1, 2, 3, 4, 5].map((number) =>
  createCandidate({ id: 40 + number, title: `Moonlit Harbor - 0${number} [1080p]`, coveredCodes: [`S02E0${number}`] }),
)

export const TheCardShowsTheFirstThreeCandidatesUntilTheOwnerShowsAll: Story = {
  args: { series: createFollowedSeries({ strips: [SEASON_ONE], sources: [createSource()], candidates: FIVE_CANDIDATES }) },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const rows = getCandidateRows(canvas)
    await expect(rows).toHaveLength(3)
    await expect(rows.map((row) => within(row).getByText(/^Adds /).textContent)).toEqual(['Adds S02E01.', 'Adds S02E02.', 'Adds S02E03.'])

    await user.click(canvas.getByRole('button', { name: 'Show all 5 candidates', expanded: false }))

    const allRows = getCandidateRows(canvas)
    await expect(allRows).toHaveLength(5)
    await expect(within(allRows[4]!).getByText('Adds S02E05.')).toBeVisible()

    await user.click(canvas.getByRole('button', { name: 'Show fewer', expanded: true }))

    await expect(getCandidateRows(canvas)).toHaveLength(3)
  },
}

export const ADismissInAFoldedListBringsTheNextCandidateIn: Story = {
  args: {
    series: createFollowedSeries({ strips: [SEASON_ONE], sources: [createSource()], candidates: FIVE_CANDIDATES.slice(0, 4) }),
  },
  play: async ({ canvas, userEvent, args }) => {
    const [first] = getCandidateRows(canvas)
    await expect(canvas.getByRole('button', { name: 'Show all 4 candidates' })).toBeVisible()

    await userEvent.click(within(first!).getByRole('button', { name: 'Dismiss' }))

    await expect(args.onDismissCandidate).toHaveBeenCalledWith(41)
    const rows = getCandidateRows(canvas)
    await expect(rows).toHaveLength(3)
    await expect(rows[2]).toHaveTextContent('Adds S02E04.')
    await expect(canvas.queryByRole('button', { name: /^Show all/ })).toBeNull()
  },
}

export const ThreeCandidatesShowNoButton: Story = {
  args: {
    series: createFollowedSeries({ strips: [SEASON_ONE], sources: [createSource()], candidates: FIVE_CANDIDATES.slice(0, 3) }),
  },
  play: async ({ canvas }) => {
    const rows = getCandidateRows(canvas)
    await expect(rows).toHaveLength(3)
    for (const row of rows) await expect(within(row).getByText(/^Adds S02E0\d\.$/)).toBeVisible()
    await expect(canvas.queryByRole('button', { name: /^Show all/ })).toBeNull()
    await expect(canvas.queryByRole('button', { name: 'Show fewer' })).toBeNull()
  },
}

const LONG_RELEASE_NAME =
  'Moonlit Harbor Season 1 Complete Collection 1080p WEB-DL x265 HEVC 10bit Dual Audio Multi Subs Batch'

export const TheSourceRowsKeepTheirTextsAt768: Story = {
  args: {
    series: createFollowedSeries({
      strips: [SEASON_ONE],
      sources: [createSource({ name: LONG_RELEASE_NAME }), { ...SECOND_SOURCE, isPaused: true }],
      nyaa: { priority: 2, isEnabled: false },
    }),
  },
  globals: { viewport: { value: 'width768', isRotated: false } },
  play: async ({ canvas }) => {
    finishAnimationsNamed('source-row-enter')
    const rows = within(canvas.getByRole('region', { name: 'Sources' })).getAllByRole('listitem')
    await expect(rows).toHaveLength(3)
    for (const row of rows) {
      const name = row.querySelector<HTMLElement>('.source-row-name, .source-row-label')!
      // A name is at least 150 px wide, or it shows its full text.
      await expect(name.clientWidth >= 150 || name.scrollWidth <= name.clientWidth).toBe(true)
      const parts = [
        ...row.querySelectorAll('.tag, .source-row-name, .source-row-label, .source-row-meta > *, .fact-list > div'),
        ...row.querySelectorAll('.priority-field-control, .source-row-actions button'),
      ]
      for (const [index, part] of parts.entries()) {
        for (const other of parts.slice(index + 1)) {
          if (!part.contains(other) && !other.contains(part)) await expect(getOverlap(part, other)).toBe(0)
        }
      }
    }
    await expect(canvas.getByText('Disabled. New episodes from this topic are skipped.')).toBeVisible()
    await expect(canvas.getByText(/^Disabled. The service reads no releases/)).toBeVisible()
  },
}

/** The season 1 of the card. The first and the fourth episode are watched. */
const WATCHED_SEASON = {
  ...SEASON_ONE,
  episodes: SEASON_ONE.episodes.map((episode, index) => {
    return index === 0 || index === 3 ? { ...episode, isWatched: true } : episode
  }),
}

async function expectWatchedStrip(canvas: StoryCanvas) {
  const cells = within(canvas.getByRole('group', { name: /^Season 1/ })).getAllByRole('button')
  await expect(cells.map((cell) => cell.querySelector('.watched-check') !== null)).toEqual([
    true,
    false,
    false,
    true,
    false,
    false,
    false,
    false,
  ])
  await expect(cells[0]).toHaveAccessibleName(/In Sonarr\. Watched$/)
  await expect(cells[1]).toHaveAccessibleName(/In Sonarr$/)
  await expect(cells.map((cell) => cell.getBoundingClientRect().height)).toEqual(cells.map(() => 32))
  // The summary of the strip is the one of a card without watched episodes.
  await expect(canvas.getByRole('group', { name: 'Season 1: 5 in Sonarr, 1 missing, 2 not aired yet' })).toBeVisible()
}

export const WatchedEpisodesShowTheCheckmarkInTheStrip: Story = {
  args: { series: createFollowedSeries({ strips: [WATCHED_SEASON], sources: [createSource(), SECOND_SOURCE] }) },
  play: async ({ canvas }) => {
    await expectWatchedStrip(canvas)
  },
}

export const WatchedEpisodesInTheLightTheme: Story = {
  ...WatchedEpisodesShowTheCheckmarkInTheStrip,
  globals: { theme: 'light', viewport: { value: 'width1440', isRotated: false } },
}

export const WatchedEpisodesOnAPhone: Story = {
  ...WatchedEpisodesShowTheCheckmarkInTheStrip,
  globals: { viewport: { value: 'height667', isRotated: false } },
}
