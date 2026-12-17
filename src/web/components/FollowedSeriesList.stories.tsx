import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fn, waitFor, within } from 'storybook/test'
import { getAnswerWithoutHiddenItems } from '../removals'
import { getRealUser, getUser } from '../stories/assertions'
import { POSTER_URL } from '../stories/posters'
import { sortByState } from '../series-states'
import { FIXTURE_NOW, STATE_ANSWER, atLocalTime, createFollowedSeries, createJob } from '../stories/state-fixture'
import { FollowedSeriesList } from './FollowedSeriesList'

const meta = {
  title: 'Composites/FollowedSeriesList',
  component: FollowedSeriesList,
  args: {
    cards: [],
    filter: 'all',
    isLoaded: true,
    jump: null,
    checkIntervalMinutes: 60,
    now: FIXTURE_NOW,
    expandedKeys: new Set<string>(),
    busyKeys: new Set<string>(),
    shownSourceIds: null,
    getPosterUrl: () => POSTER_URL,
    onOpenAdd: fn(),
    onSelectAllSeries: fn(),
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
  decorators: [
    (Story) => (
      <section aria-label="List place" style={{ width: 640 }}>
        {Story()}
      </section>
    ),
  ],
  beforeEach: async () => {
    // The real pointer rests where the story before left it, and a pointer over a menu item changes its look.
    await (await getRealUser())?.unhover(document.body)
  },
} satisfies Meta<typeof FollowedSeriesList>

export default meta
type Story = StoryObj<typeof meta>

export const NoFollowedSeries: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.getByRole('heading', { level: 3, name: 'No followed series yet' })).toBeVisible()
    await expect(
      canvas.getByText(
        'Add a series to follow its new episodes. The service checks every source every hour.',
      ),
    ).toBeVisible()

    await userEvent.click(canvas.getByRole('button', { name: 'Add a series' }))

    await expect(args.onOpenAdd).toHaveBeenCalledTimes(1)
  },
}

export const OneCard: Story = {
  args: { cards: sortByState([STATE_ANSWER.followedSeries[0]!], STATE_ANSWER.jobs) },
  decorators: [(Story) => <div style={{ width: 960 }}>{Story()}</div>],
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.getAllByRole('article')).toHaveLength(1)
    const card = canvas.getByRole('article', { name: 'Moonlit Harbor' })

    await userEvent.click(within(card).getByRole('button', { name: 'Moonlit Harbor S01 1080p WEB-DL' }))
    await userEvent.click(within(card).getByRole('button', { name: 'Find 1 missing' }))

    await expect(args.onToggleDetails).toHaveBeenCalledWith('source-1')
    await expect(args.onFindMissing).toHaveBeenCalledWith(101, 1)
  },
}

export const BeforeTheFirstStateAnswer: Story = {
  args: { isLoaded: false },
  play: async ({ canvas }) => {
    // Three placeholder blocks of 168 px with two gaps of 12 px. They hold no text and no control.
    const place = canvas.getByRole('region', { name: 'List place' })
    await expect(place.getBoundingClientRect().height).toBe(528)
    await expect(place).toHaveTextContent('')
    await expect(canvas.queryByRole('button')).toBeNull()
  },
}

const STALLED_SINCE = atLocalTime(2026, 10, 8, 19, 5)

/** Six followed series in the four states, given against the order of the cards. */
const FOUR_STATES = sortByState(
  [
    createFollowedSeries({ seriesId: 1, title: 'Amber Tide' }),
    createFollowedSeries({ seriesId: 2, title: 'cherry', isStalled: true, stalledSince: STALLED_SINCE }),
    createFollowedSeries({ seriesId: 3, title: 'Copper Sky', missingCodes: ['S01E02'] }),
    createFollowedSeries({ seriesId: 4, title: 'Tin Lighthouse' }),
    createFollowedSeries({ seriesId: 5, title: 'Bleach', isAllPaused: true }),
    createFollowedSeries({ seriesId: 6, title: 'apple', isStalled: true, stalledSince: STALLED_SINCE }),
  ],
  [createJob({ seriesId: 4, state: 'downloading', progress: 0.2 })],
)

function getCardTitles(canvas: Parameters<NonNullable<Story['play']>>[0]['canvas']) {
  return canvas.getAllByRole('article').map((card) => within(card).getByRole('heading', { level: 3 }).textContent)
}

export const CardsSortedByStateAndThenByTitle: Story = {
  args: { cards: FOUR_STATES },
  decorators: [(Story) => <div style={{ width: 960 }}>{Story()}</div>],
  play: async ({ canvas }) => {
    // Needs attention first, by title without regard to letter case. Then downloading, waiting and up to date.
    const titles = ['apple', 'Bleach', 'cherry', 'Tin Lighthouse', 'Copper Sky', 'Amber Tide']
    await expect(getCardTitles(canvas)).toEqual(titles)
  },
}

export const AFilterShowsTheCardsOfItsState: Story = {
  args: { cards: FOUR_STATES, filter: 'attention' },
  decorators: [(Story) => <div style={{ width: 960 }}>{Story()}</div>],
  play: async ({ canvas }) => {
    await expect(getCardTitles(canvas)).toEqual(['apple', 'Bleach', 'cherry'])
  },
}

export const TheFilterMatchesNothing: Story = {
  args: { cards: sortByState([STATE_ANSWER.followedSeries[0]!], STATE_ANSWER.jobs), filter: 'waiting' },
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.getByRole('heading', { level: 3, name: 'Nothing here' })).toBeVisible()
    await expect(canvas.getByText('No followed series matches this filter.')).toBeVisible()
    await expect(canvas.queryByRole('article')).toBeNull()
    await expect(canvas.queryByRole('button', { name: 'Add a series' })).toBeNull()

    await userEvent.click(canvas.getByRole('button', { name: 'Show all series' }))

    await expect(args.onSelectAllSeries).toHaveBeenCalledTimes(1)
  },
}

export const AHighlightEndsWhenItsCardIsNotShown: Story = {
  // The filter hides the card of 'Tin Lighthouse', which downloads.
  args: { cards: FOUR_STATES, filter: 'attention', jump: { seriesId: 4, count: 1 } },
  decorators: [(Story) => <div style={{ width: 960 }}>{Story()}</div>],
  play: async ({ canvas, args }) => {
    await expect(canvas.queryByRole('article', { name: 'Tin Lighthouse' })).toBeNull()
    await waitFor(() => expect(args.onFlashEnd).toHaveBeenCalled())
  },
}

export const ALandingEndsWhenItsCardIsNotShown: Story = {
  // The filter hides the card of 'Tin Lighthouse', which holds the cell.
  args: { cards: FOUR_STATES, filter: 'attention', importedCellKeys: new Set(['4:S01E01']) },
  decorators: [(Story) => <div style={{ width: 960 }}>{Story()}</div>],
  play: async ({ canvas, args }) => {
    await expect(canvas.queryByRole('article', { name: 'Tin Lighthouse' })).toBeNull()
    await waitFor(() => expect(args.onLandingEnd).toHaveBeenCalledWith('4:S01E01'))
  },
}

export const AFollowedSeriesThatIsHiddenDuringAnUndoTimeHasNoCard: Story = {
  // The list gets its cards without the series that the owner stopped following, like the page gives them
  // during the Undo time.
  render: (args) => {
    const [hiddenSeriesIds, setHiddenSeriesIds] = useState<number[]>([])
    const hiddenItems = { seriesIds: new Set(hiddenSeriesIds), sourceIds: new Set<number>(), movieIds: new Set<number>() }
    const { followedSeries, jobs } = getAnswerWithoutHiddenItems(STATE_ANSWER, hiddenItems)
    return (
      <FollowedSeriesList
        {...args}
        cards={sortByState(followedSeries, jobs)}
        onUnfollow={(seriesId, hasNextCard) => {
          args.onUnfollow(seriesId, hasNextCard)
          setHiddenSeriesIds((ids) => [...ids, seriesId])
        }}
      />
    )
  },
  decorators: [(Story) => <div style={{ width: 960 }}>{Story()}</div>],
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await expect(getCardTitles(canvas)).toEqual(['Paper Lanterns', 'Moonlit Harbor', 'Unknown series'])

    await user.click(canvas.getByRole('button', { name: 'More actions for Paper Lanterns' }))
    await user.click(canvas.getByRole('menuitem', { name: 'Stop following the series' }))

    await expect(args.onUnfollow).toHaveBeenCalledWith(202, true)
    await waitFor(() => expect(getCardTitles(canvas)).toEqual(['Moonlit Harbor', 'Unknown series']))
    await expect(canvas.queryByRole('article', { name: 'Paper Lanterns' })).toBeNull()
  },
}

export const AnUnfollowMovesTheFocusToTheTitleOfTheNextShownCard: Story = {
  // The filter shows 'apple', 'Bleach' and 'cherry'. The card after 'cherry' in the full order is not shown.
  args: { cards: FOUR_STATES, filter: 'attention' },
  decorators: [(Story) => <div style={{ width: 960 }}>{Story()}</div>],
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)

    await user.click(canvas.getByRole('button', { name: 'More actions for Bleach' }))
    await user.click(canvas.getByRole('menuitem', { name: 'Stop following the series' }))

    await expect(args.onUnfollow).toHaveBeenLastCalledWith(5, true)
    const nextCard = canvas.getByRole('article', { name: 'cherry' })
    await expect(within(nextCard).getByRole('heading', { level: 3 })).toHaveFocus()

    await user.click(canvas.getByRole('button', { name: 'More actions for cherry' }))
    await user.click(canvas.getByRole('menuitem', { name: 'Stop following the series' }))

    // No shown card follows 'cherry', so the list leaves the focus to the page.
    await expect(args.onUnfollow).toHaveBeenLastCalledWith(2, false)
  },
}
