import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import type { ComponentProps } from 'react'
import { expect, fn, waitFor, within } from 'storybook/test'
import type { FollowedSeries } from '../api'
import { getCenter, getRealUser, getUser, queryTooltip, scriptPointer } from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import { FAILING_POSTER_URL, POSTER_URL } from '../stories/posters'
import {
  ENGLISH_MOVIE_FILE,
  FIXTURE_NOW,
  STATE_ANSWER,
  atLocalTime,
  createFollowedMovie,
  createFollowedSeries,
  createStripEpisode,
} from '../stories/state-fixture'
import { Button } from './Button'
import { Timeline } from './Timeline'

type TimelineStoryProps = ComponentProps<typeof Timeline> & {
  /** The width of the box around the timeline in px, or nothing for the full width. */
  boxWidth?: number
}

/**
 * A button stands in for a poll: it draws the timeline from new objects, and the download of the fixture has ended.
 * Another button makes the box around the timeline 600 px wide, like a window that gets narrow.
 */
function TimelineStory({ boxWidth: boxWidthAtStart, followedSeries: seriesAtStart, ...timeline }: TimelineStoryProps) {
  const [followedSeries, setFollowedSeries] = useState(seriesAtStart)
  const [boxWidth, setBoxWidth] = useState(boxWidthAtStart)
  return (
    <div style={{ width: boxWidth }}>
      <Timeline {...timeline} followedSeries={followedSeries} />
      <Button
        label="Load new data"
        variant="quiet"
        onClick={() => setFollowedSeries(followedSeries.map(withEndedDownloads))}
      />
      <Button label="Make the box narrow" variant="quiet" onClick={() => setBoxWidth(600)} />
    </div>
  )
}

function withEndedDownloads(series: FollowedSeries): FollowedSeries {
  const strips = series.strips.map((strip) => ({
    ...strip,
    episodes: strip.episodes.map((episode) =>
      episode.status === 'downloading' ? { ...episode, status: 'have' as const } : { ...episode },
    ),
  }))
  return { ...series, strips }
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

/** One episode today, one 23 days before the start view ends and one 31 days after it. */
const WIDE_SERIES = createFollowedSeries({
  seriesId: 101,
  title: 'Moonlit Harbor',
  strips: [
    {
      seasonNumber: 1,
      episodes: [
        createStripEpisode(1, 'have', atLocalTime(2026, 9, 20, 12, 0)),
        createStripEpisode(2, 'have', atLocalTime(2026, 10, 13, 12, 0)),
        createStripEpisode(3, 'upcoming', atLocalTime(2026, 11, 20, 12, 0)),
      ],
    },
  ],
})

const meta = {
  title: 'Composites/Timeline',
  component: TimelineStory,
  args: {
    followedSeries: STATE_ANSWER.followedSeries,
    followedMovies: [],
    now: FIXTURE_NOW,
    isLoaded: true,
    getPosterUrl: () => POSTER_URL,
    getMoviePosterUrl: () => POSTER_URL,
    onJumpToSeries: fn(),
    onJumpToMovie: fn(),
  },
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
const WIDE_DATA = { followedSeries: [WIDE_SERIES] }

function getColumnTexts(canvas: StoryCanvas) {
  return canvas.getAllByRole('columnheader').map((header) => header.textContent)
}

function getDayTexts(canvas: StoryCanvas) {
  return getColumnTexts(canvas).slice(1)
}

function getBox(canvas: StoryCanvas): HTMLElement {
  return canvas.getByRole('group', { name: 'Release calendar' })
}

function getDayCells(canvas: StoryCanvas, dayIndex: number): HTMLElement[] {
  const lanes = canvas.getAllByRole('row').filter((row) => within(row).queryByRole('rowheader') !== null)
  return lanes.map((lane) => within(lane).getAllByRole('cell')[dayIndex]!)
}

/** An arrow button takes no tap while it is hidden, so the pointer goes over the calendar first. */
async function pressArrow(canvas: StoryCanvas, userEvent: Parameters<typeof getUser>[0], name: string) {
  await (await getRealUser())?.hover(getBox(canvas))
  await (await getUser(userEvent)).click(canvas.getByRole('button', { name }))
}

function getColumnWidth(canvas: StoryCanvas): number {
  return canvas.getAllByRole('columnheader')[2]!.getBoundingClientRect().width
}

export const FifteenDayColumns: Story = {
  play: async ({ canvas }) => {
    await expect(getColumnTexts(canvas)).toEqual([
      'Title',
      'Tue Oct 6',
      'Wed Oct 7',
      'Thu Oct 8',
      'Fri Oct 9',
      'Sat Oct 10',
      'Sun Oct 11',
      'Mon Oct 12',
      'Today Oct 13',
      'Wed Oct 14',
      'Thu Oct 15',
      'Fri Oct 16',
      'Sat Oct 17',
      'Sun Oct 18',
      'Mon Oct 19',
      'Tue Oct 20',
    ])
    const headers = canvas.getAllByRole('columnheader').map((header) => header.getBoundingClientRect().width)
    await expect(headers[0]).toBe(184)
    await expect(Math.max(...headers.slice(1)) - Math.min(...headers.slice(1))).toBeLessThan(1)
    // The day columns fill the box, and the box has no sideways scroll to reach more days.
    const box = getBox(canvas)
    const last = canvas.getByRole('columnheader', { name: 'Tue Oct 20' }).getBoundingClientRect()
    await expect(last.right).toBeCloseTo(box.getBoundingClientRect().right - 1, 0)
    await expect(getComputedStyle(box).overflowX).toBe('hidden')
    await expect(getComputedStyle(box).touchAction).toBe('pan-y')
  },
}

export const TodaysColumn: Story = {
  play: async ({ canvas }) => {
    const today = canvas.getByRole('columnheader', { name: 'Today Oct 13' })
    const otherDay = canvas.getByRole('columnheader', { name: 'Wed Oct 14' })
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
    const line = canvasElement.querySelector('.timeline-now')!
    const lineBox = line.getBoundingClientRect()
    const today = canvas.getByRole('columnheader', { name: 'Today Oct 13' }).getBoundingClientRect()
    const table = canvas.getByRole('table').getBoundingClientRect()
    // At 08:00 one third of the day has passed, so the line stands at one third of today's column.
    await expect(lineBox.left + lineBox.width / 2).toBeCloseTo(today.left + today.width / 3, 0)
    await expect(lineBox.width).toBe(2)
    // The line starts below the day names, so that it crosses no text of the head.
    await expect([lineBox.top, lineBox.bottom]).toEqual([today.bottom, table.bottom])
    // The dot of 10 px sits on the top end of the line.
    const dot = getComputedStyle(line, '::before')
    await expect([dot.width, dot.height, dot.borderRadius, dot.top]).toEqual(['10px', '10px', '50%', '-5px'])
    if (globals.theme === 'dark') {
      await expect(getComputedStyle(line).backgroundColor).toBe(DARK_COLORS.accent)
    }
  },
}

export const LineAtTheEndOfTheDay: Story = {
  args: { now: new Date(2026, 9, 13, 23, 59, 59, 999) },
  play: async ({ canvas, canvasElement }) => {
    const line = canvasElement.querySelector('.timeline-now')!.getBoundingClientRect()
    const today = canvas.getByRole('columnheader', { name: 'Today Oct 13' }).getBoundingClientRect()
    await expect(line.left + line.width / 2).toBeCloseTo(today.right, 0)
  },
}

/** The series stand against the order of their next events. 'Copper Sky' has its only episode after the window. */
const LANES_AGAINST_THE_TITLE_ORDER = [
  createLaneSeries(1, 'Winter Atlas', 1, 7, atLocalTime(2026, 10, 9, 17, 30)),
  createLaneSeries(2, 'amber tide', 0, 3, atLocalTime(2026, 10, 14, 12, 0)),
  createLaneSeries(3, 'Copper Sky', 2, 1, atLocalTime(2026, 11, 20, 12, 0)),
]

export const LanesSortedByTheNextEventWithASpecial: Story = {
  args: { followedSeries: LANES_AGAINST_THE_TITLE_ORDER },
  play: async ({ canvas }) => {
    await expect(canvas.getAllByRole('rowheader').map((label) => label.textContent)).toEqual([
      'amber tide',
      'Copper Sky',
      'Winter Atlas',
    ])
    // The special of the strip for season 0 prints its code with season 0.
    const special = canvas.getByRole('button', { name: /^amber tide S00E03/ })
    await expect(special).toHaveTextContent(/^S00E03$/)
    await expect(getDayCells(canvas, 8)[0]).toContainElement(special)
  },
}

export const OneLaneForEachSeriesWithAnAirTime: Story = {
  play: async ({ canvas, userEvent, args }) => {
    // The fixture has a third followed series. Its strip has no episode, so it has no lane.
    // The lane with the soonest next event stands first.
    await expect(canvas.getAllByRole('rowheader').map((label) => label.textContent)).toEqual([
      'Paper Lanterns',
      'Moonlit Harbor',
    ])
    await expect(canvas.getAllByRole('presentation')).toHaveLength(2)
    const events = canvas.getAllByRole('button', { name: /Moonlit Harbor|Paper Lanterns/ })
    await expect(events.map((event) => event.textContent)).toEqual(['S02E03', 'S02E04', 'S01E06', 'S01E07'])
    // 9 Oct is the fourth day column, and 'Paper Lanterns' is the first lane.
    const event = canvas.getByRole('button', { name: /Paper Lanterns S02E03/ })
    await expect(getDayCells(canvas, 3)[0]).toContainElement(event)
    await expect(event.getBoundingClientRect().height).toBe(28)

    await (await getUser(userEvent)).click(event)

    await expect(args.onJumpToSeries).toHaveBeenCalledTimes(1)
    await expect(args.onJumpToSeries).toHaveBeenCalledWith(202)
    await expect(args.onJumpToMovie).not.toHaveBeenCalled()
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
    await expect(args.onJumpToSeries).not.toHaveBeenCalled()

    await userEvent.pointer({ keys: '[TouchA]', target: otherEvent })

    await expect(args.onJumpToSeries).toHaveBeenCalledTimes(1)
    await expect(args.onJumpToSeries).toHaveBeenCalledWith(202)
  },
}

export const SeveralEventsOfOneDayStack: Story = {
  args: { followedSeries: [BUSY_DAY] },
  play: async ({ canvas }) => {
    const events = within(getDayCells(canvas, 7)[0]!).getAllByRole('button')
    await expect(events.map((event) => event.textContent)).toEqual(['S01E02', 'S01E03', 'S01E01'])
    const boxes = events.map((event) => event.getBoundingClientRect())
    await expect(new Set(boxes.map((box) => box.left)).size).toBe(1)
    await expect([boxes[1]!.top - boxes[0]!.bottom, boxes[2]!.top - boxes[1]!.bottom]).toEqual([4, 4])
  },
}

const EMPTY_TEXT = 'No followed episode or movie has a known date.'

export const Empty: Story = {
  args: { followedSeries: [] },
  play: async ({ canvas, canvasElement }) => {
    await expect(getColumnTexts(canvas)).toHaveLength(16)
    await expect(canvas.getByText(EMPTY_TEXT)).toBeVisible()
    await expect(canvas.queryByRole('rowheader')).toBeNull()
    await expect(canvas.getAllByRole('row')).toHaveLength(2)
    // The line of the present time stays out of an empty timeline, so it does not cross the text.
    await expect(canvasElement.querySelector('.timeline-now')).toBeNull()
    const text = canvas.getByText(EMPTY_TEXT).getBoundingClientRect()
    const box = getBox(canvas).getBoundingClientRect()
    await expect([text.left >= box.left, text.right <= box.right]).toEqual([true, true])
  },
}

export const AnEmptyBoxOnAPhoneKeepsItsTextInView: Story = {
  args: { followedSeries: [] },
  globals: { viewport: { value: 'height667', isRotated: false } },
  play: async ({ canvas }) => {
    const text = canvas.getByText(EMPTY_TEXT).getBoundingClientRect()
    const box = getBox(canvas).getBoundingClientRect()
    await expect([text.left >= box.left, text.right <= box.right]).toEqual([true, true])
  },
}

export const ANarrowBoxShowsFewerDayColumns: Story = {
  args: NARROW_BOX,
  play: async ({ canvas }) => {
    // (598 px of the box - 184 px of the title column) / 52 px is 7 columns, with today in the middle.
    await expect(getDayTexts(canvas)).toEqual(['Sat Oct 10', 'Sun Oct 11', 'Mon Oct 12', 'Today Oct 13', 'Wed Oct 14', 'Thu Oct 15', 'Fri Oct 16'])
    await expect(getColumnWidth(canvas)).toBeGreaterThanOrEqual(52)
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
    await expect(canvas.getAllByRole('columnheader')[0]!.getBoundingClientRect().width).toBe(184)
  },
}

export const ABoxOfTheMinimumWidthShowsOneDayColumn: Story = {
  args: { boxWidth: 200 },
  play: async ({ canvas }) => {
    await expect(getDayTexts(canvas)).toEqual(['Today Oct 13'])
  },
}

export const ANarrowerBoxShowsFewerDayColumnsAgain: Story = {
  play: async ({ canvas, userEvent }) => {
    await expect(getDayTexts(canvas)).toHaveLength(15)

    await userEvent.click(canvas.getByRole('button', { name: 'Make the box narrow' }))

    await waitFor(() => expect(getDayTexts(canvas)).toHaveLength(7))
    await expect(canvas.getByRole('columnheader', { name: 'Today Oct 13' })).toBeVisible()
  },
}

export const TheTitleColumnStaysInPlaceWhileADragMovesTheColumns: Story = {
  args: { ...NARROW_BOX, ...WIDE_DATA },
  play: async ({ canvas }) => {
    const box = getBox(canvas)
    const label = canvas.getByRole('rowheader', { name: 'Moonlit Harbor' })
    const header = canvas.getByRole('columnheader', { name: 'Title' })
    const day = canvas.getByRole('columnheader', { name: 'Today Oct 13' })
    const boxLeft = box.getBoundingClientRect().left + box.clientLeft
    const dayLeft = day.getBoundingClientRect().left
    const columnWidth = getColumnWidth(canvas)
    const start = getCenter(box)

    scriptPointer.press(box, start)
    scriptPointer.move({ x: start.x - 2.5 * columnWidth, y: start.y })

    // The columns follow the pointer by the whole distance, and the title column stays.
    await expect(Math.abs(day.getBoundingClientRect().left - (dayLeft - 2.5 * columnWidth))).toBeLessThanOrEqual(1)
    await expect(label.getBoundingClientRect().left).toBe(boxLeft)
    await expect(header.getBoundingClientRect().left).toBe(boxLeft)
    // The title column covers what moves under it: it is on top, and it has the background of the box.
    const point = label.getBoundingClientRect()
    await expect(label).toContainElement(document.elementFromPoint(point.left + 20, point.top + 20) as HTMLElement)
    await expect(getComputedStyle(label).backgroundColor).toBe(getComputedStyle(box).backgroundColor)

    scriptPointer.release({ x: start.x - 2.5 * columnWidth, y: start.y })
  },
}

export const ADragSnapsToWholeDaysOnRelease: Story = {
  args: { ...NARROW_BOX, ...WIDE_DATA },
  play: async ({ canvas }) => {
    const box = getBox(canvas)
    const start = getCenter(box)

    scriptPointer.press(box, start)
    scriptPointer.move({ x: start.x - 2.4 * getColumnWidth(canvas), y: start.y })
    scriptPointer.release({ x: start.x - 2.4 * getColumnWidth(canvas), y: start.y })

    // The window is two days later: its first column is 12 Oct and stands at the title column again.
    await waitFor(() => expect(getDayTexts(canvas)[0]).toBe('Mon Oct 12'))
    await waitFor(() => {
      const [title, first] = canvas.getAllByRole('columnheader').map((header) => header.getBoundingClientRect())
      expect(Math.abs(first!.left - title!.right)).toBeLessThanOrEqual(1)
    })
    await expect(canvas.getByRole('button', { name: 'Today' })).toBeVisible()
  },
}

export const ADragToTheRightShowsEarlierDays: Story = {
  args: { ...NARROW_BOX, ...WIDE_DATA },
  play: async ({ canvas }) => {
    const box = getBox(canvas)
    const start = getCenter(box)
    const end = { x: start.x + 1.6 * getColumnWidth(canvas), y: start.y }

    scriptPointer.press(box, start)
    scriptPointer.move(end)
    scriptPointer.release(end)

    await waitFor(() => expect(getDayTexts(canvas)[0]).toBe('Thu Oct 8'))
  },
}

export const AShortMovementIsNoDrag: Story = {
  args: WIDE_DATA,
  play: async ({ canvas, args }) => {
    const event = canvas.getByRole('button', { name: /^Moonlit Harbor S01E02/ })
    const start = getCenter(event)

    scriptPointer.press(event, start)
    scriptPointer.move({ x: start.x + 4, y: start.y })
    scriptPointer.release({ x: start.x + 4, y: start.y })
    event.click()

    await expect(getDayTexts(canvas)[0]).toBe('Tue Oct 6')
    await expect(args.onJumpToSeries).toHaveBeenCalledWith(101)
  },
}

export const TheClickThatEndsADragJumpsNowhere: Story = {
  args: WIDE_DATA,
  play: async ({ canvas, args }) => {
    const event = canvas.getByRole('button', { name: /^Moonlit Harbor S01E02/ })
    const start = getCenter(event)
    const end = { x: start.x - 1.2 * getColumnWidth(canvas), y: start.y }

    scriptPointer.press(event, start)
    scriptPointer.move(end)
    scriptPointer.release(end)
    event.click()

    await waitFor(() => expect(getDayTexts(canvas)[0]).toBe('Wed Oct 7'))
    await expect(args.onJumpToSeries).not.toHaveBeenCalled()

    // The next click is a plain click again.
    canvas.getByRole('button', { name: /^Moonlit Harbor S01E02/ }).click()
    await expect(args.onJumpToSeries).toHaveBeenCalledTimes(1)
  },
}

const MOVIES = [
  createFollowedMovie({ movieId: 101, title: 'Quiet Orbit', digitalRelease: '2026-10-14T00:00:00Z' }),
  createFollowedMovie({ movieId: 102, title: 'Amber Door', digitalRelease: '2026-10-09T00:00:00Z' }),
  createFollowedMovie({ movieId: 103, title: 'Green Mile', digitalRelease: '2026-10-09T00:00:00Z', file: ENGLISH_MOVIE_FILE }),
  createFollowedMovie({ movieId: 104, title: 'No Date', digitalRelease: null }),
]

/** The day columns stand at the title column, so the first column starts where the title column ends. */
async function expectWindowAtRest(canvas: StoryCanvas) {
  await waitFor(() => {
    const [title, first] = canvas.getAllByRole('columnheader').map((header) => header.getBoundingClientRect())
    // Before the first layout every column is 0 px wide.
    expect(first!.width).toBeGreaterThan(0)
    expect(Math.abs(first!.left - title!.right)).toBeLessThanOrEqual(1)
  })
}

export const EveryDayHeadHasAMonthNameAtTheSameSize: Story = {
  // The box is 446 px wide, so its day columns are 52 px wide, the minimum.
  args: { boxWidth: 446, now: new Date(2026, 11, 28, 8, 0), followedSeries: [] },
  play: async ({ canvas, canvasElement }) => {
    await expect(getDayTexts(canvas)).toEqual(['Sat Dec 26', 'Sun Dec 27', 'Today Dec 28', 'Tue Dec 29', 'Wed Dec 30'])
    await expect(getColumnWidth(canvas)).toBeCloseTo(52, 0)
    const numbers = [...canvasElement.querySelectorAll<HTMLElement>('thead .timeline-date')].filter(
      (element) => element.closest('[inert]') === null,
    )
    await expect(new Set(numbers.map((element) => getComputedStyle(element).fontSize)).size).toBe(1)
    for (const element of numbers) await expect(element.scrollWidth).toBeLessThanOrEqual(element.clientWidth)
  },
}

export const TheDayAreaShowsAGrabCursor: Story = {
  args: WIDE_DATA,
  play: async ({ canvas }) => {
    const box = getBox(canvas)
    const event = canvas.getByRole('button', { name: /^Moonlit Harbor S01E02/ })
    await expect(getComputedStyle(box).cursor).toBe('grab')
    await expect(getComputedStyle(canvas.getByRole('columnheader', { name: 'Wed Oct 7' })).cursor).toBe('grab')
    await expect(getComputedStyle(event).cursor).toBe('pointer')

    const start = getCenter(box)
    scriptPointer.press(box, start)
    scriptPointer.move({ x: start.x - 40, y: start.y })

    await waitFor(() => expect(getComputedStyle(box).cursor).toBe('grabbing'))
    await expect(getComputedStyle(event).cursor).toBe('grabbing')

    scriptPointer.release({ x: start.x - 40, y: start.y })

    await waitFor(() => expect(getComputedStyle(event).cursor).toBe('pointer'))
  },
}

/** A series whose only episode stands in the days before the window, and one in the window. */
const BUFFER_DATA = {
  followedSeries: [WIDE_SERIES, createLaneSeries(202, 'Paper Lanterns', 1, 1, atLocalTime(2026, 10, 3, 12, 0))],
}

export const TheLanesStayWhileTheDaysMove: Story = {
  args: { ...NARROW_BOX, ...BUFFER_DATA },
  play: async ({ canvas, canvasElement, userEvent }) => {
    const box = getBox(canvas)
    const start = getCenter(box)
    const getLaneTitles = () => canvas.getAllByRole('rowheader').map((label) => label.textContent)
    // The lane of 'Paper Lanterns' has its only episode before the shown days.
    await expect(getLaneTitles()).toEqual(['Moonlit Harbor', 'Paper Lanterns'])
    await expect(canvas.queryByRole('button', { name: /^Paper Lanterns/ })).toBeNull()

    scriptPointer.press(box, start)
    scriptPointer.move({ x: start.x + 30, y: start.y })

    // The mark waits in the buffer days, out of reach until it is shown.
    await waitFor(() => expect(canvasElement.querySelector('[aria-label^="Paper Lanterns"]')).not.toBeNull())
    await expect(canvasElement.querySelector('[aria-label^="Paper Lanterns"]')!.closest('[inert]')).not.toBeNull()
    await expect(getLaneTitles()).toEqual(['Moonlit Harbor', 'Paper Lanterns'])

    scriptPointer.release({ x: start.x + 30, y: start.y })
    await expectWindowAtRest(canvas)
    await expect(getLaneTitles()).toEqual(['Moonlit Harbor', 'Paper Lanterns'])

    for (let count = 0; count < 3; count += 1) await pressArrow(canvas, userEvent, 'Show later days')
    await expectWindowAtRest(canvas)
    await expect(getLaneTitles()).toEqual(['Moonlit Harbor', 'Paper Lanterns'])
  },
}

export const TheArrowButtonsLieOverTheBoxAndShowOnHover: Story = {
  args: WIDE_DATA,
  play: async ({ canvas }) => {
    const box = getBox(canvas)
    const earlier = canvas.getByRole('button', { name: 'Show earlier days' })
    const later = canvas.getByRole('button', { name: 'Show later days' })
    await expect(getComputedStyle(later).opacity).toBe('0')

    await (await getRealUser())?.hover(box)

    await waitFor(() => expect([getComputedStyle(earlier).opacity, getComputedStyle(later).opacity]).toEqual(['1', '1']))
    const [boxRect, title, earlierRect, laterRect] = [box, canvas.getByRole('columnheader', { name: 'Title' }), earlier, later].map(
      (element) => element.getBoundingClientRect(),
    )
    await expect(earlierRect!.left - title!.right).toBe(8)
    await expect(boxRect!.right - laterRect!.right).toBe(8)
    // The buttons stand in the middle of the lane area, below the day heads, so they cover no date.
    const headBottom = canvas.getByRole('columnheader', { name: 'Title' }).getBoundingClientRect().bottom
    const laneAreaMiddle = (headBottom + boxRect!.bottom) / 2
    await expect(Math.abs(earlierRect!.top + earlierRect!.height / 2 - laneAreaMiddle)).toBeLessThanOrEqual(1.5)
    await expect(earlierRect!.top).toBeGreaterThanOrEqual(headBottom)
    await expect(getComputedStyle(later).borderRadius).toBe('50%')
    // The button is above the marks, the now line and the title column.
    await expect(later).toContainElement(document.elementFromPoint(laterRect!.left + 22, laterRect!.top + 22) as HTMLElement)
    await expect(earlier).toContainElement(document.elementFromPoint(earlierRect!.left + 22, earlierRect!.top + 22) as HTMLElement)
  },
}

export const TheArrowButtonsShowWhileTheFocusIsInside: Story = {
  args: WIDE_DATA,
  play: async ({ canvas }) => {
    const later = canvas.getByRole('button', { name: 'Show later days' })
    await expect(getComputedStyle(later).opacity).toBe('0')

    canvas.getByRole('button', { name: /^Moonlit Harbor S01E02/ }).focus()

    await waitFor(() => expect(getComputedStyle(later).opacity).toBe('1'))
  },
}

export const AnArrowButtonAtItsLimitIsHidden: Story = {
  args: { followedSeries: [] },
  play: async ({ canvas }) => {
    await (await getRealUser())?.hover(getBox(canvas))
    const earlier = canvas.getByRole('button', { name: 'Show earlier days' })

    await expect(earlier).toBeDisabled()
    await expect(getComputedStyle(earlier).opacity).toBe('0')
  },
}

export const APressOnAnArrowButtonStartsNoDrag: Story = {
  args: WIDE_DATA,
  play: async ({ canvas }) => {
    const later = canvas.getByRole('button', { name: 'Show later days' })
    const start = getCenter(later)

    scriptPointer.press(later, start)
    scriptPointer.move({ x: start.x - 3 * getColumnWidth(canvas), y: start.y })
    scriptPointer.release({ x: start.x - 3 * getColumnWidth(canvas), y: start.y })

    await expect(getDayTexts(canvas)[0]).toBe('Tue Oct 6')
  },
}

export const AMoveByAButtonSlidesToTheNewWindow: Story = {
  tags: ['both-motion-settings'],
  args: WIDE_DATA,
  play: async ({ canvas, userEvent }) => {
    const box = getBox(canvas)
    const isMotionReduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    await expectWindowAtRest(canvas)
    const restScrollLeft = 15 * getColumnWidth(canvas)

    await pressArrow(canvas, userEvent, 'Show later days')

    // The new days are drawn at once, and the columns slide from the old place.
    await expect(getDayTexts(canvas)[0]).toBe('Today Oct 13')
    if (!isMotionReduced) await expect(box.scrollLeft).not.toBe(restScrollLeft)
    await expectWindowAtRest(canvas)
    await expect(box.scrollLeft).toBeCloseTo(restScrollLeft, 0)
  },
}

export const TwoMovesDuringASlideLoseNoStep: Story = {
  tags: ['both-motion-settings'],
  args: WIDE_DATA,
  play: async ({ canvas, userEvent }) => {
    const later = canvas.getByRole('button', { name: 'Show later days' })

    await pressArrow(canvas, userEvent, 'Show later days')
    await pressArrow(canvas, userEvent, 'Show later days')

    await expect(getDayTexts(canvas)[0]).toBe('Tue Oct 20')
    await expectWindowAtRest(canvas)
    await userEvent.click(canvas.getByRole('button', { name: 'Today' }))
    await expect(getDayTexts(canvas)[0]).toBe('Tue Oct 6')
    await expectWindowAtRest(canvas)
  },
}

export const AMovieWithASoonerEventStandsBeforeASeriesWithALaterOne: Story = {
  args: {
    followedSeries: [createLaneSeries(1, 'Amber Tide', 1, 1, atLocalTime(2026, 10, 19, 12, 0))],
    followedMovies: [MOVIES[0]!],
  },
  play: async ({ canvas }) => {
    await expect(canvas.getAllByRole('rowheader').map((label) => label.textContent)).toEqual([
      'Quiet Orbit',
      'Amber Tide',
    ])
  },
}

export const AMoveWithoutAPressedButtonDragsNothing: Story = {
  args: WIDE_DATA,
  play: async ({ canvas }) => {
    const box = getBox(canvas)
    const start = getCenter(box)
    const scrollLeft = box.scrollLeft
    const released = { buttons: 0 }

    // The button went up outside the box, so the box got no pointerup. The mouse then comes back.
    scriptPointer.press(box, start)
    scriptPointer.move({ x: start.x + 2, y: start.y }, released)
    scriptPointer.move({ x: start.x - 3 * getColumnWidth(canvas), y: start.y }, released)

    await expect(box.scrollLeft).toBe(scrollLeft)
  },
}

/** A drag of less than half a day snaps back, so the event stays in its cell and keeps its state. */
async function dragFromAnEventWithoutAClick(canvas: StoryCanvas, pointerType: 'mouse' | 'touch') {
  const event = canvas.getByRole('button', { name: /^Moonlit Harbor S01E02/ })
  const start = getCenter(event)
  const end = { x: start.x - 0.3 * getColumnWidth(canvas), y: start.y }
  scriptPointer.press(event, start, { pointerType })
  scriptPointer.move(end, { pointerType })
  // A touch drag sends no click after its release.
  scriptPointer.release(end, { pointerType })
  await new Promise((resolve) => setTimeout(resolve, 50))
}

export const TheKeyboardJumpsAfterADragThatSentNoClick: Story = {
  args: WIDE_DATA,
  play: async ({ canvas, userEvent, args }) => {
    await dragFromAnEventWithoutAClick(canvas, 'mouse')
    canvas.getByRole('button', { name: /^Moonlit Harbor S01E02/ }).focus()

    await (await getUser(userEvent)).keyboard('{Enter}')

    await expect(args.onJumpToSeries).toHaveBeenCalledWith(101)
  },
}

export const TheKeyboardJumpsAfterATouchDragOnAnEvent: Story = {
  args: WIDE_DATA,
  play: async ({ canvas, userEvent, args }) => {
    await dragFromAnEventWithoutAClick(canvas, 'touch')
    canvas.getByRole('button', { name: /^Moonlit Harbor S01E02/ }).focus()

    await (await getUser(userEvent)).keyboard('{Enter}')

    await expect(args.onJumpToSeries).toHaveBeenCalledWith(101)
  },
}

export const ATrackpadMovesTheWindowByWholeDays: Story = {
  args: WIDE_DATA,
  play: async ({ canvas }) => {
    const box = getBox(canvas)
    const columnWidth = getColumnWidth(canvas)

    const sideways = new WheelEvent('wheel', { deltaX: 2.5 * columnWidth, deltaY: 3, bubbles: true, cancelable: true })
    box.dispatchEvent(sideways)
    const upwards = new WheelEvent('wheel', { deltaX: 5 * columnWidth, deltaY: 6 * columnWidth, bubbles: true, cancelable: true })
    box.dispatchEvent(upwards)

    await waitFor(() => expect(getDayTexts(canvas)[0]).toBe('Thu Oct 8'))
    // A mostly vertical wheel scrolls the page and does not move the window.
    await expect([sideways.defaultPrevented, upwards.defaultPrevented]).toEqual([true, false])
  },
}

export const TheArrowButtonsMoveTheWindowBySevenDays: Story = {
  args: WIDE_DATA,
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.queryByRole('button', { name: 'Today' })).toBeNull()
    const box = canvas.getByRole('group', { name: 'Release calendar' })
    const boxTopAtRest = box.getBoundingClientRect().top

    await pressArrow(canvas, userEvent, 'Show later days')

    await expect(getDayTexts(canvas)[0]).toBe('Today Oct 13')
    await expect(canvas.queryByRole('columnheader', { name: 'Mon Oct 12' })).toBeNull()
    await expect(canvas.getByRole('button', { name: 'Today' })).toBeVisible()
    await expect(box.getBoundingClientRect().top).toBe(boxTopAtRest)

    await pressArrow(canvas, userEvent, 'Show earlier days')
    await pressArrow(canvas, userEvent, 'Show earlier days')

    await expect(getDayTexts(canvas)[0]).toBe('Tue Sep 29')
    await expect(canvas.getByRole('button', { name: 'Today' })).toBeVisible()

    await userEvent.click(canvas.getByRole('button', { name: 'Today' }))

    await expect(getDayTexts(canvas)[0]).toBe('Tue Oct 6')
    await expect(canvas.queryByRole('button', { name: 'Today' })).toBeNull()
  },
}

export const TheWindowStopsAtTheFirstAndTheLastKnownDate: Story = {
  args: WIDE_DATA,
  play: async ({ canvas, userEvent }) => {
    const earlier = canvas.getByRole('button', { name: 'Show earlier days' })
    const later = canvas.getByRole('button', { name: 'Show later days' })

    for (let count = 0; count < 3; count += 1) await pressArrow(canvas, userEvent, 'Show earlier days')

    // The first known date is 20 Sep, which stands in the first column. The window has moved 16 days.
    await expect(getDayTexts(canvas)[0]).toBe('Sun Sep 20')
    await expect(earlier).toBeDisabled()
    await expect(later).toBeEnabled()

    for (let count = 0; count < 7; count += 1) await pressArrow(canvas, userEvent, 'Show later days')

    // The last known date is 20 Nov, which stands in the last column.
    await expect(getDayTexts(canvas).at(-1)).toBe('Fri Nov 20')
    await expect(later).toBeDisabled()
    await expect(earlier).toBeEnabled()
  },
}

export const TheArrowKeysMoveTheWindowWhileTheFocusIsInside: Story = {
  args: WIDE_DATA,
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    canvas.getByRole('button', { name: /^Moonlit Harbor S01E02/ }).focus()

    await user.keyboard('{ArrowRight}')

    await expect(getDayTexts(canvas)[0]).toBe('Today Oct 13')
    await user.keyboard('{ArrowLeft}{ArrowLeft}')
    await expect(getDayTexts(canvas)[0]).toBe('Tue Sep 29')
    // The focus stays inside the calendar when the focused event leaves the window.
    await expect(getBox(canvas)).toContainElement(document.activeElement as HTMLElement)
  },
}

export const TheLineStaysWhileTheDaysSlideAwayFromToday: Story = {
  args: WIDE_DATA,
  play: async ({ canvas, canvasElement, userEvent }) => {
    const later = canvas.getByRole('button', { name: 'Show later days' })
    await expect(canvasElement.querySelector('.timeline-now')).not.toBeNull()

    await pressArrow(canvas, userEvent, 'Show later days')
    await pressArrow(canvas, userEvent, 'Show later days')

    // Today is in the buffer days now, and the line stands there, so it slides out with the day.
    await expect(canvasElement.querySelector('.timeline-now')).not.toBeNull()
  },
}

export const AResizeDuringASlideLeavesTheWindowAtRest: Story = {
  args: WIDE_DATA,
  play: async ({ canvas, userEvent }) => {
    await pressArrow(canvas, userEvent, 'Show later days')
    await userEvent.click(canvas.getByRole('button', { name: 'Make the box narrow' }))

    await expectWindowAtRest(canvas)
    await expect(getDayTexts(canvas)).toHaveLength(7)
  },
}

export const AMoveWithNoButtonPressedEndsAnActiveDrag: Story = {
  args: WIDE_DATA,
  play: async ({ canvas }) => {
    const box = getBox(canvas)
    const start = getCenter(box)

    scriptPointer.press(box, start)
    scriptPointer.move({ x: start.x - 1.4 * getColumnWidth(canvas), y: start.y })
    await waitFor(() => expect(getComputedStyle(box).cursor).toBe('grabbing'))

    // The button went up outside the box, so the box got no pointerup.
    scriptPointer.move({ x: start.x - 1.4 * getColumnWidth(canvas), y: start.y }, { buttons: 0 })

    await waitFor(() => expect(getComputedStyle(box).cursor).toBe('grab'))
    await expect(getDayTexts(canvas)[0]).toBe('Wed Oct 7')
    await expectWindowAtRest(canvas)
  },
}

export const AHiddenArrowButtonTakesNoTap: Story = {
  args: WIDE_DATA,
  play: async ({ canvas }) => {
    const later = canvas.getByRole('button', { name: 'Show later days' })
    const point = getCenter(later)

    await expect(getComputedStyle(later).opacity).toBe('0')
    await expect(later.contains(document.elementFromPoint(point.x, point.y))).toBe(false)
  },
}

export const ASidewaysWheelInLinesMovesTheWindow: Story = {
  args: WIDE_DATA,
  play: async ({ canvas }) => {
    // A step of a mouse wheel in Firefox is a few lines, and a line is 16 px, so 6 lines are a little more than a column.
    getBox(canvas).dispatchEvent(new WheelEvent('wheel', { deltaX: 6, deltaMode: 1, bubbles: true, cancelable: true }))

    await waitFor(() => expect(getDayTexts(canvas)[0]).toBe('Wed Oct 7'))
  },
}

export const AMovedWindowWithoutMarksKeepsItsColumnsAndLanes: Story = {
  args: WIDE_DATA,
  play: async ({ canvas, canvasElement, userEvent }) => {
    const later = canvas.getByRole('button', { name: 'Show later days' })

    for (let count = 0; count < 4; count += 1) await pressArrow(canvas, userEvent, 'Show later days')

    // The window is 3 to 17 Nov. Today is not in the shown days or in the buffer days, so the line is not drawn.
    await expect(getDayTexts(canvas)[0]).toBe('Tue Nov 3')
    await expect(getDayTexts(canvas)).toContain('Wed Nov 4')
    await expect(getDayTexts(canvas)).toHaveLength(15)
    await expect(getColumnTexts(canvas).some((text) => text?.startsWith('Today'))).toBe(false)
    await expect(canvasElement.querySelector('.timeline-now')).toBeNull()
    await expect(canvas.queryByText(EMPTY_TEXT)).toBeNull()
    await expect(canvas.getAllByRole('rowheader').map((label) => label.textContent)).toEqual(['Moonlit Harbor'])
    await expect(canvas.queryByRole('button', { name: /^Moonlit Harbor/ })).toBeNull()
  },
}

export const AMovieHasALaneOnTheDayOfItsDigitalRelease: Story = {
  args: { followedSeries: [], followedMovies: MOVIES },
  play: async ({ canvas, userEvent, args }) => {
    // A movie without a digital release date has no lane. The movie that is not out yet stands first.
    await expect(canvas.getAllByRole('rowheader').map((label) => label.textContent)).toEqual([
      'Quiet Orbit',
      'Amber Door',
      'Green Mile',
    ])
    const upcoming = canvas.getByRole('button', { name: 'Quiet Orbit, release. Digital release on 14 Oct 2026.' })
    const missing = canvas.getByRole('button', { name: /^Amber Door/ })
    const have = canvas.getByRole('button', { name: /^Green Mile/ })
    await expect(getDayCells(canvas, 8)[0]).toContainElement(upcoming)
    await expect(getDayCells(canvas, 3)[1]).toContainElement(missing)
    await expect([upcoming, missing, have].map((mark) => mark.textContent)).toEqual(['Release', 'Release', 'Release'])
    await expect([upcoming, missing, have].map((mark) => mark.dataset.status)).toEqual(['upcoming', 'missing', 'have'])

    await userEvent.hover(upcoming)

    const tooltip = await waitFor(() => document.querySelector<HTMLElement>('.tooltip')!)
    await expect(tooltip).toHaveTextContent('Quiet OrbitDigital release on 14 Oct 2026.')

    await (await getUser(userEvent)).click(upcoming)

    await expect(args.onJumpToMovie).toHaveBeenCalledTimes(1)
    await expect(args.onJumpToMovie).toHaveBeenCalledWith(101)
    await expect(args.onJumpToSeries).not.toHaveBeenCalled()
  },
}

export const ASeriesAndAMovieWithTheSameIdHaveTheirOwnLanes: Story = {
  args: {
    followedSeries: [createLaneSeries(101, 'Moonlit Harbor', 1, 1, atLocalTime(2026, 10, 13, 12, 0))],
    followedMovies: [MOVIES[0]!],
  },
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.getAllByRole('rowheader').map((label) => label.textContent)).toEqual([
      'Moonlit Harbor',
      'Quiet Orbit',
    ])
    const user = await getUser(userEvent)

    await user.click(canvas.getByRole('button', { name: /^Moonlit Harbor/ }))
    await user.click(canvas.getByRole('button', { name: /^Quiet Orbit/ }))

    await expect(args.onJumpToMovie).toHaveBeenCalledWith(101)
    await expect(args.onJumpToSeries).toHaveBeenCalledWith(101)
  },
}

export const TheTitleColumnOnAPhoneShowsOnlyThePoster: Story = {
  globals: { viewport: { value: 'height667', isRotated: false } },
  play: async ({ canvas }) => {
    const header = canvas.getByRole('columnheader', { name: 'Title' })
    const label = canvas.getByRole('rowheader', { name: 'Moonlit Harbor' })
    await expect(header.getBoundingClientRect().width).toBe(60)
    await expect(label.getBoundingClientRect().width).toBe(60)
    await expect(within(label).getByText('Moonlit Harbor').getBoundingClientRect().width).toBe(1)
    await expect(getDayTexts(canvas)).toHaveLength(Math.floor((getBox(canvas).clientWidth - 60) / 52))
    await expect(getColumnWidth(canvas)).toBeGreaterThanOrEqual(52)
  },
}

export const AFocusedEventStandsBesideTheTitleColumn: Story = {
  args: NARROW_BOX,
  play: async ({ canvas, userEvent }) => {
    const label = canvas.getByRole('columnheader', { name: 'Title' })
    const event = canvas.getByRole('button', { name: /^Moonlit Harbor S01E06/ })
    const scrollLeft = getBox(canvas).scrollLeft

    event.focus()

    await expect(event).toHaveFocus()
    await expect(getBox(canvas).scrollLeft).toBe(scrollLeft)
    await expect(event.getBoundingClientRect().left).toBeGreaterThanOrEqual(label.getBoundingClientRect().right)
    // At the narrowest column the code still fits into its button.
    await expect(event.scrollWidth).toBeLessThanOrEqual(event.clientWidth)
    await (await getUser(userEvent)).tab()
  },
}

export const TheFocusRingOfAnEventInTheFirstOrLastColumnStaysInView: Story = {
  args: {
    followedSeries: [
      createLaneSeries(1, 'Winter Atlas', 1, 1, atLocalTime(2026, 10, 6, 12, 0)),
      createLaneSeries(2, 'Copper Sky', 1, 2, atLocalTime(2026, 10, 20, 12, 0)),
    ],
  },
  play: async ({ canvas }) => {
    const label = canvas.getByRole('columnheader', { name: 'Title' }).getBoundingClientRect()
    // The box clips its content inside its border of 1 px.
    const visibleRight = getBox(canvas).getBoundingClientRect().right - 1
    const first = canvas.getByRole('button', { name: /^Winter Atlas S01E01/ }).getBoundingClientRect()
    const last = canvas.getByRole('button', { name: /^Copper Sky S01E02/ }).getBoundingClientRect()
    // The focus ring is 2 px wide and stands 2 px away from the event, so it reaches 4 px beyond the event.
    // It must not stand under the title column or outside the box.
    await expect(first.left - 4).toBeGreaterThanOrEqual(label.right)
    await expect(last.right + 4).toBeLessThanOrEqual(visibleRight)
  },
}

export const ALaneWhosePosterFailsToLoad: Story = {
  args: { getPosterUrl: () => FAILING_POSTER_URL },
  play: async ({ canvas }) => {
    await waitFor(() => expect(canvas.queryByRole('presentation')).toBeNull())
    // The title alone starts at the padding of the label.
    const label = canvas.getByRole('rowheader', { name: 'Moonlit Harbor' })
    const title = within(label).getByText('Moonlit Harbor')
    await expect(title.getBoundingClientRect().left - label.getBoundingClientRect().left).toBe(16)
  },
}

export const BeforeTheFirstStateAnswer: Story = {
  args: { followedSeries: [], isLoaded: false },
  play: async ({ canvas, canvasElement }) => {
    await expect(canvas.queryByRole('table')).toBeNull()
    await expect(canvas.queryByText(EMPTY_TEXT)).toBeNull()
    // One placeholder block of 120 px stands in place of the grid.
    await expect(canvasElement.querySelector('.placeholder-block')!.getBoundingClientRect().height).toBe(120)
    await expect(canvas.queryByRole('button', { name: 'Show earlier days' })).toBeNull()
  },
}

export const ARefreshKeepsTheFocusOnTheEvent: Story = {
  play: async ({ canvas }) => {
    const event = canvas.getByRole('button', { name: /Moonlit Harbor S01E06/ })
    event.focus()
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
  const events = within(getBox(canvas)).getAllByRole('button')
  await expect(events).toHaveLength(3)
  await expect(events.map((event) => event.querySelector('.watched-check') !== null)).toEqual([true, false, false])
  await expect(events[0]).toHaveAccessibleName(/In Sonarr\. Watched$/)
  await expect(events[1]).toHaveAccessibleName(/In Sonarr$/)
  await expect(events[2]).toHaveAccessibleName(/In Sonarr$/)
  // The checkmarks change no size: each event is as high as an event without a checkmark.
  await expect(events.map((event) => event.getBoundingClientRect().height)).toEqual([28, 28, 28])
}

export const WatchedEventsShowTheCheckmark: Story = {
  args: { followedSeries: [WATCHED_DAY] },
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
