import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import type { ComponentProps } from 'react'
import { expect, fn, waitFor, within } from 'storybook/test'
import { getRealUser, getUser, queryTooltip } from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import { FAILING_POSTER_URL, POSTER_URL } from '../stories/posters'
import {
  FIXTURE_NOW,
  STATE_ANSWER,
  atLocalTime,
  createFollowedSeries,
  createStripEpisode,
} from '../stories/state-fixture'
import { buildTimeline } from '../timeline'
import { Button } from './Button'
import { Timeline } from './Timeline'
import type { TimelineLaneView } from './Timeline'

type TimelineStoryProps = ComponentProps<typeof Timeline> & {
  /** The width of the box around the timeline in px, or nothing for the full width. */
  boxWidth?: number
}

/**
 * A button stands in for a poll: it draws the timeline from new objects, and the download of the fixture has ended.
 * Another button makes the box around the timeline 600 px wide, like a window that gets narrow.
 */
function TimelineStory({ boxWidth: boxWidthAtStart, lanes: lanesAtStart, ...timeline }: TimelineStoryProps) {
  const [lanes, setLanes] = useState(lanesAtStart)
  const [boxWidth, setBoxWidth] = useState(boxWidthAtStart)
  return (
    <div style={{ width: boxWidth }}>
      <Timeline {...timeline} lanes={lanes} />
      <Button
        label="Load new data"
        variant="quiet"
        onClick={() => setLanes(lanes.map(withEndedDownloads))}
      />
      <Button label="Make the box narrow" variant="quiet" onClick={() => setBoxWidth(600)} />
    </div>
  )
}

function withEndedDownloads(lane: TimelineLaneView): TimelineLaneView {
  const eventsByDay = lane.eventsByDay.map((events) =>
    events.map((event) => (event.status === 'downloading' ? { ...event, status: 'have' as const } : { ...event })),
  )
  return { ...lane, eventsByDay }
}

function createArgs(followedSeries: Parameters<typeof buildTimeline>[0], posterUrl = POSTER_URL) {
  const { lanes, ...timeline } = buildTimeline(followedSeries, FIXTURE_NOW)
  return { ...timeline, lanes: lanes.map((lane) => ({ ...lane, posterUrl })) }
}

function createLaneSeries(seriesId: number, title: string, seasonNumber: number, number: number, airTime: string) {
  const strips = [{ seasonNumber, episodes: [createStripEpisode(number, 'have', airTime)] }]
  return createFollowedSeries({ seriesId, title, seasons: [seasonNumber], strips })
}

/** Three episodes of one day, given against the order of their air times. */
const BUSY_DAY = createFollowedSeries({
  strips: [
    {
      seasonNumber: 1,
      episodes: [
        createStripEpisode(1, 'upcoming', atLocalTime(2026, 10, 13, 20, 0)),
        createStripEpisode(2, 'have', atLocalTime(2026, 10, 13, 9, 0)),
        createStripEpisode(3, 'missing', atLocalTime(2026, 10, 13, 15, 0)),
      ],
    },
  ],
})

const meta = {
  title: 'Composites/Timeline',
  component: TimelineStory,
  args: { ...createArgs(STATE_ANSWER.followedSeries), isLoaded: true, onJump: fn() },
  parameters: { layout: 'padded' },
  beforeEach: async () => {
    // The real pointer rests where the story before left it, and a pointer over an event opens its tooltip.
    await (await getRealUser())?.unhover(document.body)
  },
  globals: { viewport: { value: 'width1440', isRotated: false } },
} satisfies Meta<typeof TimelineStory>

export default meta
type Story = StoryObj<typeof meta>

const NARROW_BOX = { boxWidth: 600 }

function getColumnTexts(canvas: StoryCanvas) {
  return canvas.getAllByRole('columnheader').map((header) => header.textContent)
}

function getScrollBox(canvas: StoryCanvas): HTMLElement {
  return canvas.getByRole('group', { name: 'Timeline' })
}

function getDayCells(canvas: StoryCanvas, dayIndex: number): HTMLElement[] {
  const lanes = canvas.getAllByRole('row').filter((row) => within(row).queryByRole('rowheader') !== null)
  return lanes.map((lane) => within(lane).getAllByRole('cell')[dayIndex]!)
}

export const FifteenDayColumns: Story = {
  play: async ({ canvas }) => {
    await expect(getColumnTexts(canvas)).toEqual([
      'Series',
      'Tue 6',
      'Wed 7',
      'Thu 8',
      'Fri 9',
      'Sat 10',
      'Sun 11',
      'Mon 12',
      'Today 13',
      'Wed 14',
      'Thu 15',
      'Fri 16',
      'Sat 17',
      'Sun 18',
      'Mon 19',
      'Tue 20',
    ])
    const headers = canvas.getAllByRole('columnheader').map((header) => header.getBoundingClientRect().width)
    await expect(headers[0]).toBe(184)
    await expect(Math.max(...headers.slice(1)) - Math.min(...headers.slice(1))).toBeLessThan(1)
  },
}

export const TodaysColumn: Story = {
  play: async ({ canvas }) => {
    const today = canvas.getByRole('columnheader', { name: 'Today 13' })
    const otherDay = canvas.getByRole('columnheader', { name: 'Wed 14' })
    const tint = getComputedStyle(today).backgroundColor
    await expect(tint).not.toBe(getComputedStyle(otherDay).backgroundColor)
    const todayCells = getDayCells(canvas, 7)
    await expect(todayCells).toHaveLength(2)
    for (const cell of todayCells) await expect(getComputedStyle(cell).backgroundColor).toBe(tint)
    for (const cell of getDayCells(canvas, 8)) {
      await expect(getComputedStyle(cell).backgroundColor).toBe(getComputedStyle(otherDay).backgroundColor)
    }
  },
}

export const LineAtTheCurrentTime: Story = {
  play: async ({ canvas, canvasElement, globals }) => {
    // The line is the one part of the timeline that is hidden from assistive technology.
    const hiddenParts = canvasElement.querySelectorAll('[aria-hidden="true"]')
    await expect(hiddenParts).toHaveLength(1)
    const line = hiddenParts[0]!.getBoundingClientRect()
    const today = canvas.getByRole('columnheader', { name: 'Today 13' }).getBoundingClientRect()
    const table = canvas.getByRole('table').getBoundingClientRect()
    // At 08:00 one third of the day has passed, so the line stands at one third of today's column.
    await expect(line.left + line.width / 2).toBeCloseTo(today.left + today.width / 3, 0)
    await expect(line.width).toBe(2)
    // The line starts below the day names, so that it crosses no text of the head.
    await expect([line.top, line.bottom]).toEqual([today.bottom, table.bottom])
    // The dot of 10 px sits on the top end of the line.
    const dot = getComputedStyle(hiddenParts[0]!, '::before')
    await expect([dot.width, dot.height, dot.borderRadius, dot.top]).toEqual(['10px', '10px', '50%', '-5px'])
    if (globals.theme === 'dark') {
      await expect(getComputedStyle(hiddenParts[0]!).backgroundColor).toBe(DARK_COLORS.accent)
    }
  },
}

export const LineAtTheEndOfTheDay: Story = {
  args: { nowFraction: 1 },
  play: async ({ canvas, canvasElement }) => {
    const line = canvasElement.querySelector('[aria-hidden="true"]')!.getBoundingClientRect()
    const today = canvas.getByRole('columnheader', { name: 'Today 13' }).getBoundingClientRect()
    await expect(line.left + line.width / 2).toBeCloseTo(today.right, 0)
  },
}

/** The series stand against the order of their titles. The last one has no episode in the window. */
const LANES_AGAINST_THE_TITLE_ORDER = [
  createLaneSeries(1, 'Winter Atlas', 1, 7, atLocalTime(2026, 10, 9, 17, 30)),
  createLaneSeries(2, 'amber tide', 0, 3, atLocalTime(2026, 10, 14, 12, 0)),
  createLaneSeries(3, 'Copper Sky', 2, 1, atLocalTime(2026, 11, 20, 12, 0)),
]

export const LanesSortedByTitleWithASpecial: Story = {
  args: createArgs(LANES_AGAINST_THE_TITLE_ORDER),
  play: async ({ canvas }) => {
    await expect(canvas.getAllByRole('rowheader').map((label) => label.textContent)).toEqual([
      'amber tide',
      'Winter Atlas',
    ])
    // The special of the strip for season 0 prints its code with season 0.
    const special = canvas.getByRole('button', { name: /^amber tide S00E03/ })
    await expect(special).toHaveTextContent(/^S00E03$/)
    await expect(getDayCells(canvas, 8)[0]).toContainElement(special)
  },
}

export const OneLaneForEachSeriesWithAnEpisodeInTheWindow: Story = {
  play: async ({ canvas, userEvent, args }) => {
    // The fixture has a third followed series without an episode in the window. It has no lane.
    await expect(canvas.getAllByRole('rowheader').map((label) => label.textContent)).toEqual([
      'Moonlit Harbor',
      'Paper Lanterns',
    ])
    await expect(canvas.getAllByRole('presentation')).toHaveLength(2)
    const events = canvas.getAllByRole('button', { name: /Moonlit Harbor|Paper Lanterns/ })
    await expect(events.map((event) => event.textContent)).toEqual([
      'S01E06',
      'S01E07',
      'S02E03',
      'S02E04',
    ])
    // 9 Oct is the fourth day column, and 'Paper Lanterns' is the second lane.
    const event = canvas.getByRole('button', { name: /Paper Lanterns S02E03/ })
    await expect(getDayCells(canvas, 3)[1]).toContainElement(event)
    await expect(event.getBoundingClientRect().height).toBe(28)

    await (await getUser(userEvent)).click(event)

    await expect(args.onJump).toHaveBeenCalledTimes(1)
    await expect(args.onJump).toHaveBeenCalledWith(202)
  },
}

export const TheTooltipOfAnEvent: Story = {
  play: async ({ canvas, userEvent }) => {
    const event = canvas.getByRole('button', {
      name: 'Paper Lanterns S02E03, Fri 9 Oct, 17:30. Missing',
    })

    await userEvent.hover(event)

    const tooltip = await waitFor(() => queryTooltip('Paper Lanterns S02E03')!)
    await waitFor(() => expect(tooltip).toBeVisible())
    await expect(tooltip).toHaveTextContent('Fri 9 Oct, 17:30. Missing')
  },
}

export const ASecondTapOnAnEventJumps: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const event = canvas.getByRole('button', { name: /Paper Lanterns S02E03/ })
    const otherEvent = canvas.getByRole('button', { name: /Paper Lanterns S02E04/ })

    await userEvent.pointer({ keys: '[TouchA]', target: event })
    await waitFor(() => expect(within(document.body).getByText('Paper Lanterns S02E03')).toBeVisible())
    await userEvent.pointer({ keys: '[TouchA]', target: otherEvent })
    await waitFor(() => expect(within(document.body).getByText('Paper Lanterns S02E04')).toBeVisible())
    await expect(args.onJump).not.toHaveBeenCalled()

    await userEvent.pointer({ keys: '[TouchA]', target: otherEvent })

    await expect(args.onJump).toHaveBeenCalledTimes(1)
    await expect(args.onJump).toHaveBeenCalledWith(202)
  },
}

export const SeveralEventsOfOneDayStack: Story = {
  args: createArgs([BUSY_DAY]),
  play: async ({ canvas }) => {
    const events = within(getDayCells(canvas, 7)[0]!).getAllByRole('button')
    await expect(events.map((event) => event.textContent)).toEqual(['S01E02', 'S01E03', 'S01E01'])
    const boxes = events.map((event) => event.getBoundingClientRect())
    await expect(new Set(boxes.map((box) => box.left)).size).toBe(1)
    await expect([boxes[1]!.top - boxes[0]!.bottom, boxes[2]!.top - boxes[1]!.bottom]).toEqual([4, 4])
  },
}

export const Empty: Story = {
  args: createArgs([]),
  play: async ({ canvas }) => {
    await expect(getColumnTexts(canvas)).toHaveLength(16)
    await expect(canvas.getByText('No followed episode airs in these two weeks.')).toBeVisible()
    await expect(canvas.queryByRole('rowheader')).toBeNull()
    await expect(canvas.getAllByRole('row')).toHaveLength(2)
    // The line of the present time stays out of an empty timeline, so it does not cross the text.
    const text = canvas.getByText('No followed episode airs in these two weeks.').getBoundingClientRect()
    const middle = document.elementFromPoint(text.left + text.width / 2, text.top + text.height / 2)
    await expect(middle).toBe(canvas.getByText('No followed episode airs in these two weeks.'))
  },
}

export const ABoxNarrowerThan960Px: Story = {
  args: NARROW_BOX,
  play: async ({ canvas }) => {
    const box = getScrollBox(canvas)
    await expect(canvas.getByRole('table').getBoundingClientRect().width).toBe(960)
    await expect(box.getBoundingClientRect().width).toBe(600)
    await expect(box.scrollWidth).toBeGreaterThan(box.clientWidth)
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
    await expect(canvas.getAllByRole('columnheader')[0]!.getBoundingClientRect().width).toBe(184)
  },
}

export const TheLabelColumnStaysInPlace: Story = {
  args: NARROW_BOX,
  play: async ({ canvas, canvasElement }) => {
    const box = getScrollBox(canvas)
    const label = canvas.getByRole('rowheader', { name: 'Moonlit Harbor' })
    const header = canvas.getByRole('columnheader', { name: 'Series' })
    const boxLeft = box.getBoundingClientRect().left + box.clientLeft

    box.scrollLeft = 0
    await expect(label.getBoundingClientRect().left).toBe(boxLeft)
    box.scrollLeft = box.scrollWidth

    await expect(box.scrollLeft).toBeGreaterThan(0)
    await expect(label.getBoundingClientRect().left).toBe(boxLeft)
    await expect(header.getBoundingClientRect().left).toBe(boxLeft)
    // The label covers what scrolls under it: it is on top, above the layer of the line, and has the box background.
    const point = label.getBoundingClientRect()
    await expect(label).toContainElement(document.elementFromPoint(point.left + 20, point.top + 20) as HTMLElement)
    const line = canvasElement.querySelector('[aria-hidden="true"]')!
    await expect(Number(getComputedStyle(label).zIndex)).toBeGreaterThan(Number(getComputedStyle(line).zIndex))
    await expect(getComputedStyle(label).backgroundColor).toBe(getComputedStyle(box).backgroundColor)
  },
}

export const TheScrollStartsWithTodaysColumnInView: Story = {
  args: NARROW_BOX,
  play: async ({ canvas }) => {
    const box = getScrollBox(canvas).getBoundingClientRect()
    const label = canvas.getByRole('columnheader', { name: 'Series' }).getBoundingClientRect()
    const today = canvas.getByRole('columnheader', { name: 'Today 13' }).getBoundingClientRect()
    // Today's column stands in the middle of the days that the box shows.
    await expect(getScrollBox(canvas).scrollLeft).toBeGreaterThan(0)
    await expect(today.left).toBeGreaterThanOrEqual(label.right)
    await expect(today.right).toBeLessThanOrEqual(box.right)
    await expect(today.left - label.right).toBeCloseTo(box.right - today.right, -1)
  },
}

export const AFocusedEventStandsBesideTheLabelColumn: Story = {
  args: NARROW_BOX,
  play: async ({ canvas, userEvent }) => {
    const label = canvas.getByRole('columnheader', { name: 'Series' })
    const event = canvas.getByRole('button', { name: /^Moonlit Harbor S01E06/ })
    // At the end of the scroll this event stands under the label column.
    getScrollBox(canvas).scrollLeft = getScrollBox(canvas).scrollWidth
    await expect(event.getBoundingClientRect().right).toBeLessThan(label.getBoundingClientRect().right)

    await (await getUser(userEvent)).tab()

    await expect(event).toHaveFocus()
    await waitFor(() =>
      expect(event.getBoundingClientRect().left).toBeGreaterThanOrEqual(label.getBoundingClientRect().right),
    )
    // At the narrowest timeline the code still fits into its button.
    await expect(event.scrollWidth).toBeLessThanOrEqual(event.clientWidth)
  },
}

export const TheFocusRingOfAnEventInTheFirstOrLastColumnStaysInView: Story = {
  args: createArgs([
    createLaneSeries(1, 'Winter Atlas', 1, 1, atLocalTime(2026, 10, 6, 12, 0)),
    createLaneSeries(2, 'Copper Sky', 1, 2, atLocalTime(2026, 10, 20, 12, 0)),
  ]),
  play: async ({ canvas }) => {
    const label = canvas.getByRole('columnheader', { name: 'Series' }).getBoundingClientRect()
    // The box clips its content inside its border of 1 px.
    const visibleRight = getScrollBox(canvas).getBoundingClientRect().right - 1
    const first = canvas.getByRole('button', { name: /^Winter Atlas S01E01/ }).getBoundingClientRect()
    const last = canvas.getByRole('button', { name: /^Copper Sky S01E02/ }).getBoundingClientRect()
    // The focus ring is 2 px wide and stands 2 px away from the event, so it reaches 4 px beyond the event.
    // It must not stand under the label column or outside the box.
    await expect(first.left - 4).toBeGreaterThanOrEqual(label.right)
    await expect(last.right + 4).toBeLessThanOrEqual(visibleRight)
  },
}

export const ANarrowerBoxShowsTodaysColumnAgain: Story = {
  play: async ({ canvas, userEvent }) => {
    const box = getScrollBox(canvas)
    await expect(box.scrollWidth).toBe(box.clientWidth)

    await userEvent.click(canvas.getByRole('button', { name: 'Make the box narrow' }))

    await waitFor(() => expect(box.scrollLeft).toBeGreaterThan(0))
    const today = canvas.getByRole('columnheader', { name: 'Today 13' }).getBoundingClientRect()
    const label = canvas.getByRole('columnheader', { name: 'Series' }).getBoundingClientRect()
    await expect(today.left).toBeGreaterThanOrEqual(label.right)
    await expect(today.right).toBeLessThanOrEqual(box.getBoundingClientRect().right)
  },
}

export const ALaneWhosePosterFailsToLoad: Story = {
  args: createArgs(STATE_ANSWER.followedSeries, FAILING_POSTER_URL),
  play: async ({ canvas }) => {
    await waitFor(() => expect(canvas.queryByRole('presentation')).toBeNull())
    // The title alone starts at the padding of the label.
    const label = canvas.getByRole('rowheader', { name: 'Moonlit Harbor' })
    const title = within(label).getByText('Moonlit Harbor')
    await expect(title.getBoundingClientRect().left - label.getBoundingClientRect().left).toBe(16)
  },
}

export const BeforeTheFirstStateAnswer: Story = {
  args: { ...createArgs([]), isLoaded: false },
  play: async ({ canvas, canvasElement }) => {
    await expect(canvas.queryByRole('table')).toBeNull()
    await expect(canvas.queryByText('No followed episode airs in these two weeks.')).toBeNull()
    // One placeholder block of 120 px stands in place of the grid.
    await expect(canvasElement.querySelector('[aria-hidden="true"]')!.getBoundingClientRect().height).toBe(120)
  },
}

export const ARefreshKeepsTheFocusOnTheEvent: Story = {
  play: async ({ canvas, userEvent }) => {
    await (await getUser(userEvent)).tab()
    const event = canvas.getByRole('button', { name: /Moonlit Harbor S01E06/ })
    await expect(event).toHaveFocus()
    await expect(getComputedStyle(event).animationName).toBe('status-stripes')

    // A call without a pointer, so that the focus stays where it is.
    canvas.getByRole<HTMLButtonElement>('button', { name: 'Load new data' }).click()

    // The change of the look shows that the new data is drawn.
    await waitFor(() => expect(getComputedStyle(event).animationName).toBe('none'))
    await expect(canvas.getByRole('button', { name: /Moonlit Harbor S01E06/ })).toBe(event)
    await expect(event).toHaveFocus()
  },
}

/** Three episodes of one day. The first one is watched, and the other two are not. */
const WATCHED_DAY = createFollowedSeries({
  strips: [
    {
      seasonNumber: 1,
      episodes: [
        { ...createStripEpisode(1, 'have', atLocalTime(2026, 10, 12, 9, 0)), isWatched: true },
        { ...createStripEpisode(2, 'have', atLocalTime(2026, 10, 12, 12, 0)), isWatched: false },
        createStripEpisode(3, 'have', atLocalTime(2026, 10, 12, 15, 0)),
      ],
    },
  ],
})

async function expectWatchedStateOfTheEvents(canvas: StoryCanvas) {
  const events = within(canvas.getByRole('group', { name: 'Timeline' })).getAllByRole('button')
  await expect(events).toHaveLength(3)
  await expect(events.map((event) => event.querySelector('.watched-check') !== null)).toEqual([true, false, false])
  await expect(events[0]).toHaveAccessibleName(/In Sonarr\. Watched$/)
  await expect(events[1]).toHaveAccessibleName(/In Sonarr$/)
  await expect(events[2]).toHaveAccessibleName(/In Sonarr$/)
  // The checkmarks change no size: each event is as high as an event without a checkmark.
  await expect(events.map((event) => event.getBoundingClientRect().height)).toEqual([28, 28, 28])
}

export const WatchedEventsShowTheCheckmark: Story = {
  args: createArgs([WATCHED_DAY]),
  play: async ({ canvas }) => {
    await expectWatchedStateOfTheEvents(canvas)
  },
}

export const WatchedEventsInTheLightTheme: Story = {
  ...WatchedEventsShowTheCheckmark,
  globals: { theme: 'light', viewport: { value: 'width1440', isRotated: false } },
}

export const WatchedEventsOnAPhone: Story = {
  ...WatchedEventsShowTheCheckmark,
  globals: { viewport: { value: 'height667', isRotated: false } },
}
