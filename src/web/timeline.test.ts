import { expect, test } from 'bun:test'
import type { EpisodeStatus, FollowedSeries } from './api'
import { ENGLISH_MOVIE_FILE, createFollowedMovie, createFollowedSeries, createStripEpisode } from './stories/state-fixture'
import { buildTimeline } from './timeline'
import type { TimelineData } from './timeline'

const NOW = new Date('2026-10-13T08:00:00Z')
const START_VIEW = { dayCount: 15, dayOffset: 0 }

type AirTimes = Record<number, string | null>

/** The key of each air time is the episode number. */
function createSeries(title: string | null, seasonNumber: number, airTimes: AirTimes, seriesId = 101): FollowedSeries {
  const episodes = Object.entries(airTimes).map(([number, airTime]) =>
    createStripEpisode(Number(number), 'have', airTime),
  )
  return createFollowedSeries({ seriesId, title, seasons: [seasonNumber], strips: [{ seasonNumber, episodes }] })
}

/** The codes of each day column that has an event, by the index of the column. */
function getCodesByDay(timeline: TimelineData, laneIndex = 0): Record<number, string[]> {
  const lists = timeline.lanes[laneIndex]!.eventsByDay.map((events) => events.map((event) => event.code))
  return Object.fromEntries([...lists.entries()].filter(([, codes]) => codes.length > 0))
}

test('the timeline has 15 day columns from seven days before today to seven days after today', () => {
  const timeline = buildTimeline([], [], NOW, START_VIEW, 'UTC')

  expect(timeline.days.map((day) => `${day.weekday} ${day.dayNumber}`)).toEqual([
    'Tue 6',
    'Wed 7',
    'Thu 8',
    'Fri 9',
    'Sat 10',
    'Sun 11',
    'Mon 12',
    'Tue 13',
    'Wed 14',
    'Thu 15',
    'Fri 16',
    'Sat 17',
    'Sun 18',
    'Mon 19',
    'Tue 20',
  ])
  expect(timeline.todayIndex).toBe(7)
  expect(timeline.lanes).toEqual([])
})

test('the window follows the local calendar day and not the day in UTC', () => {
  // 23:30 in UTC on 13 Oct is 08:30 on 14 Oct in Tokyo.
  const timeline = buildTimeline([], [], new Date('2026-10-13T23:30:00Z'), START_VIEW, 'Asia/Tokyo')

  expect(timeline.days[7]).toEqual({ weekday: 'Wed', dayNumber: 14, monthName: 'Oct' })
})

test('the line at the current time stands at the part of the local day that has passed', () => {
  expect(buildTimeline([], [], new Date('2026-10-13T00:00:00Z'), START_VIEW, 'UTC').nowFraction).toBe(0)
  expect(buildTimeline([], [], new Date('2026-10-13T06:00:00Z'), START_VIEW, 'UTC').nowFraction).toBe(0.25)
  expect(buildTimeline([], [], new Date('2026-10-13T06:00:00Z'), START_VIEW, 'Asia/Tokyo').nowFraction).toBe(0.625)
  expect(buildTimeline([], [], new Date('2026-10-13T18:45:00Z'), START_VIEW, 'UTC').nowFraction).toBe(0.78125)
})

test('a followed series with a strip and an episode that airs in the window has a lane with that event', () => {
  const series = createSeries('Moonlit Harbor', 1, { 7: '2026-10-11T17:30:00Z' })

  const timeline = buildTimeline([series], [], NOW, START_VIEW, 'UTC')

  expect(timeline.lanes.map((lane) => [lane.id, lane.title])).toEqual([[101, 'Moonlit Harbor']])
  expect(getCodesByDay(timeline)).toEqual({ 5: ['S01E07'] })
})

test('an event carries the status of its episode, the tooltip texts and the accessible name', () => {
  const statuses: EpisodeStatus[] = ['have', 'downloading', 'missing', 'upcoming', 'unmonitored']
  const episodes = statuses.map((status, index) => createStripEpisode(index + 1, status, '2026-10-11T17:30:00Z'))
  const series = createFollowedSeries({ strips: [{ seasonNumber: 2, episodes }] })

  const events = buildTimeline([series], [], NOW, START_VIEW, 'UTC').lanes[0]!.eventsByDay[5]!

  expect(events.map((event) => event.status)).toEqual(statuses)
  expect(events[2]).toEqual({
    code: 'S02E03',
    status: 'missing',
    tooltipTitle: 'Moonlit Harbor S02E03',
    tooltipBody: 'Sun 11 Oct, 17:30. Missing',
    ariaLabel: 'Moonlit Harbor S02E03, Sun 11 Oct, 17:30. Missing',
  })
})

test('a followed series without a strip has no lane', () => {
  const series = createFollowedSeries({ seasons: [1], strips: [] })

  expect(buildTimeline([series], [], NOW, START_VIEW, 'UTC').lanes).toEqual([])
})

test('a special of a series with a strip for season 0 gives an event with season 0 in its code', () => {
  const specials = createSeries('Moonlit Harbor', 0, { 3: '2026-10-14T17:30:00Z' })

  expect(getCodesByDay(buildTimeline([specials], [], NOW, START_VIEW, 'UTC'))).toEqual({ 8: ['S00E03'] })
})

test('a followed series with episodes only outside the window has a lane without a mark', () => {
  const series = createSeries('Moonlit Harbor', 1, { 1: '2026-09-01T17:30:00Z', 2: '2026-11-01T17:30:00Z' })

  const { lanes } = buildTimeline([series], [], NOW, START_VIEW, 'UTC')

  expect(lanes.map((lane) => lane.title)).toEqual(['Moonlit Harbor'])
  expect(lanes[0]!.eventsByDay.flat()).toEqual([])
})

test('a followed series whose episodes air on the days around the window has a lane without a mark', () => {
  const before = createSeries('Moonlit Harbor', 1, { 1: '2026-10-05T23:59:00Z' })
  const after = createSeries('Paper Lanterns', 1, { 1: '2026-10-21T00:00:00Z' }, 202)

  const { lanes } = buildTimeline([before, after], [], NOW, START_VIEW, 'UTC')

  expect(lanes.map((lane) => lane.title)).toEqual(['Paper Lanterns', 'Moonlit Harbor'])
  expect(lanes.flatMap((lane) => lane.eventsByDay.flat())).toEqual([])
})

test('a followed series without any episode that has an air time has no lane', () => {
  const series = createSeries('Moonlit Harbor', 1, { 1: null, 2: 'no date' })

  expect(buildTimeline([series], [], NOW, START_VIEW, 'UTC').lanes).toEqual([])
})

test('an episode without an air date has no event', () => {
  const series = createSeries('Moonlit Harbor', 1, { 7: '2026-10-11T17:30:00Z', 8: null, 9: 'no date' })

  expect(getCodesByDay(buildTimeline([series], [], NOW, START_VIEW, 'UTC'))).toEqual({ 5: ['S01E07'] })
})

test('the first and the last moment of the window are inside it, and the moments around it are outside', () => {
  const series = createSeries('Moonlit Harbor', 1, {
    1: '2026-10-05T23:59:00Z',
    2: '2026-10-06T00:00:00Z',
    3: '2026-10-20T23:59:00Z',
    4: '2026-10-21T00:00:00Z',
  })

  expect(getCodesByDay(buildTimeline([series], [], NOW, START_VIEW, 'UTC'))).toEqual({ 0: ['S01E02'], 14: ['S01E03'] })
})

test('several events of one day stack in the order of their air times', () => {
  const series = createSeries('Moonlit Harbor', 1, {
    1: '2026-10-13T20:00:00Z',
    2: '2026-10-13T09:00:00Z',
    3: '2026-10-13T15:00:00Z',
  })

  expect(getCodesByDay(buildTimeline([series], [], NOW, START_VIEW, 'UTC'))).toEqual({ 7: ['S01E02', 'S01E03', 'S01E01'] })
})

test('the lanes are sorted by series title, and a series without a title reads Unknown series', () => {
  const airTimes = { 1: '2026-10-13T20:00:00Z' }
  const followedSeries = [
    createSeries('Winter Atlas', 1, airTimes, 1),
    createSeries(null, 1, airTimes, 2),
    createSeries('amber tide', 1, airTimes, 3),
    createSeries('Bleach', 1, airTimes, 4),
  ]

  const titles = buildTimeline(followedSeries, [], NOW, START_VIEW, 'UTC').lanes.map((lane) => lane.title)

  expect(titles).toEqual(['amber tide', 'Bleach', 'Unknown series', 'Winter Atlas'])
})

test('the end of daylight saving time in the window moves no episode to another column', () => {
  // In Berlin the clocks go back one hour on 25 Oct 2026, so that day has 25 hours.
  const now = new Date('2026-10-20T10:00:00Z')
  const series = createSeries('Moonlit Harbor', 1, {
    1: '2026-10-12T21:30:00Z', // 23:30 on 12 Oct, before the window
    2: '2026-10-12T22:30:00Z', // 00:30 on 13 Oct
    3: '2026-10-24T22:30:00Z', // 00:30 on 25 Oct
    4: '2026-10-25T22:30:00Z', // 23:30 on 25 Oct
    5: '2026-10-25T23:30:00Z', // 00:30 on 26 Oct
    6: '2026-10-27T22:30:00Z', // 23:30 on 27 Oct
    7: '2026-10-27T23:30:00Z', // 00:30 on 28 Oct, after the window
  })

  const timeline = buildTimeline([series], [], now, START_VIEW, 'Europe/Berlin')

  const dayNumbers = timeline.days.map((day) => day.dayNumber)
  expect(dayNumbers).toEqual([13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27])
  expect(getCodesByDay(timeline)).toEqual({ 0: ['S01E02'], 12: ['S01E03', 'S01E04'], 13: ['S01E05'], 14: ['S01E06'] })
  expect(timeline.lanes[0]!.eventsByDay[12]![1]!.tooltipBody).toBe('Sun 25 Oct, 23:30. In Sonarr')
})

test('the start of daylight saving time in the window moves no episode to another column', () => {
  // In Berlin the clocks go forward one hour on 29 Mar 2026, so that day has 23 hours.
  const now = new Date('2026-03-25T12:00:00Z')
  const series = createSeries('Moonlit Harbor', 1, {
    1: '2026-03-28T23:30:00Z', // 00:30 on 29 Mar
    2: '2026-03-29T21:30:00Z', // 23:30 on 29 Mar
    3: '2026-03-29T22:30:00Z', // 00:30 on 30 Mar
    4: '2026-04-01T21:30:00Z', // 23:30 on 1 Apr
  })

  const timeline = buildTimeline([series], [], now, START_VIEW, 'Europe/Berlin')

  const dayNumbers = timeline.days.map((day) => day.dayNumber)
  expect(dayNumbers).toEqual([18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 1])
  expect(getCodesByDay(timeline)).toEqual({ 11: ['S01E01', 'S01E02'], 12: ['S01E03'], 14: ['S01E04'] })
})

test('the event of an episode has the source note in its tooltip and in its accessible name', () => {
  const airTime = '2026-10-12T17:30:00+00:00'
  const note = { winnerName: 'rutracker', runnerUpName: 'nyaa', leadHours: 0 }
  const episode = { ...createStripEpisode(5, 'have', airTime), ...note }
  const series = createFollowedSeries({ strips: [{ seasonNumber: 1, episodes: [episode] }] })

  const [event] = buildTimeline([series], [], NOW, START_VIEW, 'UTC').lanes[0]!.eventsByDay[6]!

  const body = 'Mon 12 Oct, 17:30. In Sonarr. From rutracker, same check as nyaa'
  expect(event!.tooltipBody).toBe(body)
  expect(event!.ariaLabel).toBe(`Moonlit Harbor S01E05, ${body}`)
})

test('an event carries the watched state of its episode and names it in its texts', () => {
  const airTime = '2026-10-13T06:00:00Z'
  const series = createFollowedSeries({
    seriesId: 101,
    title: 'Moonlit Harbor',
    seasons: [1],
    strips: [
      {
        seasonNumber: 1,
        episodes: [
          { ...createStripEpisode(1, 'have', airTime), isWatched: true },
          { ...createStripEpisode(2, 'have', airTime), isWatched: false },
          createStripEpisode(3, 'have', airTime),
        ],
      },
    ],
  })

  const events = buildTimeline([series], [], NOW, START_VIEW, 'UTC').lanes[0]!.eventsByDay[7]!

  expect(events.map((event) => event.isWatched)).toEqual([true, false, undefined])
  expect(events[0]!.ariaLabel).toContain('Watched')
  expect(events[1]!.ariaLabel).not.toContain('atched')
  expect(events[2]!.ariaLabel).not.toContain('atched')
})

test('a window of seven columns has today in the middle column', () => {
  const timeline = buildTimeline([], [], NOW, { dayCount: 7, dayOffset: 0 }, 'UTC')

  expect(timeline.days.map((day) => day.dayNumber)).toEqual([10, 11, 12, 13, 14, 15, 16])
  expect(timeline.todayIndex).toBe(3)
})

test('the offset moves the window and today leaves the window with it', () => {
  const series = createSeries('Moonlit Harbor', 1, { 1: '2026-10-01T10:00:00Z', 2: '2026-10-30T10:00:00Z' })

  const later = buildTimeline([series], [], NOW, { dayCount: 7, dayOffset: 5 }, 'UTC')

  expect(later.days.map((day) => day.dayNumber)).toEqual([15, 16, 17, 18, 19, 20, 21])
  expect(later.todayIndex).toBe(-2)
  expect(later.dayOffset).toBe(5)
  const earlier = buildTimeline([series], [], NOW, { dayCount: 7, dayOffset: -4 }, 'UTC')
  expect(earlier.todayIndex).toBe(7)
})

test('the earliest window starts at the first known date and the latest window ends at the last known date', () => {
  const series = createSeries('Moonlit Harbor', 1, { 1: '2026-10-01T10:00:00Z', 2: '2026-10-30T10:00:00Z' })
  const view = { dayCount: 7, dayOffset: 0 }

  const timeline = buildTimeline([series], [], NOW, view, 'UTC')

  // The start view is 10 to 16 Oct. The first date is 1 Oct, and the last date is 30 Oct.
  expect([timeline.minDayOffset, timeline.maxDayOffset]).toEqual([-9, 14])
  const first = buildTimeline([series], [], NOW, { ...view, dayOffset: -100 }, 'UTC')
  expect([first.dayOffset, first.days[0]!.dayNumber, getCodesByDay(first)]).toEqual([-9, 1, { 0: ['S01E01'] }])
  const last = buildTimeline([series], [], NOW, { ...view, dayOffset: 100 }, 'UTC')
  expect([last.dayOffset, last.days[6]!.dayNumber, getCodesByDay(last)]).toEqual([14, 30, { 6: ['S01E02'] }])
})

test('without a known date outside the start view the offset stays 0', () => {
  const series = createSeries('Moonlit Harbor', 1, { 1: '2026-10-13T10:00:00Z' })

  const timeline = buildTimeline([series], [], NOW, { dayCount: 7, dayOffset: 3 }, 'UTC')

  expect([timeline.minDayOffset, timeline.dayOffset, timeline.maxDayOffset]).toEqual([0, 0, 0])
})

test('a window without an event keeps its columns and its lanes', () => {
  const series = createSeries('Moonlit Harbor', 1, { 1: '2026-10-13T10:00:00Z', 2: '2026-11-30T10:00:00Z' })

  const timeline = buildTimeline([series], [], NOW, { dayCount: 15, dayOffset: 30 }, 'UTC')

  expect(timeline.days).toHaveLength(15)
  expect(timeline.lanes.map((lane) => lane.title)).toEqual(['Moonlit Harbor'])
  expect(timeline.lanes[0]!.eventsByDay.flat()).toEqual([])
})

test('the list of lanes is the same for every position of the window', () => {
  const series = createSeries('Moonlit Harbor', 1, { 1: '2026-10-13T10:00:00Z', 2: '2026-11-30T10:00:00Z' })
  const other = createSeries('Paper Lanterns', 1, { 1: '2026-10-01T10:00:00Z' }, 202)
  const movie = createFollowedMovie({ title: 'Quiet Orbit', digitalRelease: '2026-10-20T00:00:00Z' })

  const lists = [-12, 0, 5, 40].map((dayOffset) =>
    buildTimeline([series, other], [movie], NOW, { dayCount: 7, dayOffset, bufferDayCount: 7 }, 'UTC').lanes.map(
      (lane) => `${lane.kind}:${lane.id}`,
    ),
  )

  expect(lists[0]).toHaveLength(3)
  expect(lists.slice(1)).toEqual([lists[0], lists[0], lists[0]])
})

test('the buffer days add columns on both sides', () => {
  const series = createSeries('Moonlit Harbor', 1, { 1: '2026-10-09T10:00:00Z', 2: '2026-10-17T10:00:00Z' })
  const outside = createSeries('Paper Lanterns', 1, { 1: '2026-10-09T10:00:00Z' }, 202)

  const timeline = buildTimeline([series, outside], [], NOW, { dayCount: 7, dayOffset: 0, bufferDayCount: 7 }, 'UTC')

  expect(timeline.days).toHaveLength(21)
  expect(timeline.days[7]!.dayNumber).toBe(10)
  expect(timeline.todayIndex).toBe(10)
  // The event of 9 Oct is in the buffer before the window, and the event of 17 Oct is in the buffer after it.
  expect(getCodesByDay(timeline)).toEqual({ 6: ['S01E01'], 14: ['S01E02'] })
})

test('a lane with an event in the window also holds its events in the buffer days', () => {
  const series = createSeries('Moonlit Harbor', 1, { 1: '2026-10-09T10:00:00Z', 2: '2026-10-13T10:00:00Z' })

  const timeline = buildTimeline([series], [], NOW, { dayCount: 7, dayOffset: 0, bufferDayCount: 7 }, 'UTC')

  expect(getCodesByDay(timeline)).toEqual({ 6: ['S01E01'], 10: ['S01E02'] })
})

test('every day has its short month name', () => {
  const now = new Date('2026-10-30T12:00:00Z')

  const timeline = buildTimeline([], [], now, { dayCount: 5, dayOffset: 0 }, 'UTC')

  expect(timeline.days.map((day) => `${day.monthName} ${day.dayNumber}`)).toEqual([
    'Oct 28',
    'Oct 29',
    'Oct 30',
    'Oct 31',
    'Nov 1',
  ])
})

test('a followed movie with a digital release has a lane and a mark on that day', () => {
  const movie = createFollowedMovie({ movieId: 707, title: 'Quiet Orbit', digitalRelease: '2026-10-14T00:00:00Z' })

  const timeline = buildTimeline([], [movie], NOW, START_VIEW, 'UTC')

  expect(timeline.lanes.map((lane) => [lane.kind, lane.id, lane.title])).toEqual([['movie', 707, 'Quiet Orbit']])
  expect(timeline.lanes[0]!.eventsByDay[8]).toEqual([
    {
      code: 'Release',
      status: 'upcoming',
      tooltipTitle: 'Quiet Orbit',
      tooltipBody: 'Digital release on 14 Oct 2026.',
      ariaLabel: 'Quiet Orbit, release. Digital release on 14 Oct 2026.',
    },
  ])
})

test('the day of a digital release does not move with a time zone west of UTC', () => {
  const movie = createFollowedMovie({ digitalRelease: '2026-10-14T00:00:00Z' })

  const timeline = buildTimeline([], [movie], NOW, START_VIEW, 'America/Los_Angeles')

  expect(getCodesByDay(timeline)).toEqual({ 8: ['Release'] })
  expect(timeline.days[8]).toMatchObject({ weekday: 'Wed', dayNumber: 14 })
})

test('the day of a digital release does not move with a time zone east of UTC', () => {
  const movie = createFollowedMovie({ digitalRelease: '2026-10-14T00:00:00Z' })

  expect(getCodesByDay(buildTimeline([], [movie], NOW, START_VIEW, 'Pacific/Auckland'))).toEqual({ 8: ['Release'] })
})

test('a followed movie without a digital release date has no lane', () => {
  const movie = createFollowedMovie({ digitalRelease: null })

  expect(buildTimeline([], [movie], NOW, START_VIEW, 'UTC').lanes).toEqual([])
})

test('a digital release outside the window has a lane without a mark, and its date sets a limit of the offset', () => {
  const movie = createFollowedMovie({ digitalRelease: '2026-09-29T00:00:00Z' })

  const timeline = buildTimeline([], [movie], NOW, START_VIEW, 'UTC')

  expect(timeline.lanes.map((lane) => lane.title)).toEqual(['Quiet Orbit'])
  expect(timeline.lanes[0]!.eventsByDay.flat()).toEqual([])
  expect(timeline.minDayOffset).toBe(-7)
})

test('a movie mark looks like an upcoming episode before the date and like a missing one after it', () => {
  const movies = [
    createFollowedMovie({ movieId: 1, title: 'Before', digitalRelease: '2026-10-14T00:00:00Z' }),
    createFollowedMovie({ movieId: 2, title: 'Same day', digitalRelease: '2026-10-13T00:00:00Z' }),
    createFollowedMovie({ movieId: 3, title: 'After', digitalRelease: '2026-10-12T00:00:00Z' }),
  ]

  const statuses = buildTimeline([], movies, NOW, START_VIEW, 'UTC').lanes.map((lane) => [lane.title, lane.eventsByDay.flat()[0]!.status])

  expect(statuses).toEqual([
    ['Same day', 'upcoming'],
    ['Before', 'upcoming'],
    ['After', 'missing'],
  ])
})

test('a movie mark with a file looks like a downloaded episode, before and after the date', () => {
  const movies = [
    createFollowedMovie({ movieId: 1, title: 'Before', digitalRelease: '2026-10-14T00:00:00Z', file: ENGLISH_MOVIE_FILE }),
    createFollowedMovie({ movieId: 2, title: 'After', digitalRelease: '2026-10-12T00:00:00Z', file: ENGLISH_MOVIE_FILE }),
  ]

  const statuses = buildTimeline([], movies, NOW, START_VIEW, 'UTC').lanes.map((lane) => lane.eventsByDay.flat()[0]!.status)

  expect(statuses).toEqual(['have', 'have'])
})

test('a series and a movie with the same id have two lanes', () => {
  const series = createSeries('Moonlit Harbor', 1, { 1: '2026-10-13T20:00:00Z' }, 5)
  const otherSeries = createSeries('Zebra Coast', 1, { 1: '2026-10-13T20:00:00Z' }, 6)
  const movie = createFollowedMovie({ movieId: 5, title: 'Amber Door', digitalRelease: '2026-10-13T00:00:00Z' })

  const timeline = buildTimeline([otherSeries, series], [movie], NOW, START_VIEW, 'UTC')

  // The movie came out earlier today, the series airs at 20:00 and the other series airs at the same time.
  expect(timeline.lanes.map((lane) => [lane.kind, lane.id, lane.title])).toEqual([
    ['movie', 5, 'Amber Door'],
    ['series', 5, 'Moonlit Harbor'],
    ['series', 6, 'Zebra Coast'],
  ])
})

test('a movie without a title reads Unknown movie', () => {
  const movie = createFollowedMovie({ title: null, digitalRelease: '2026-10-13T00:00:00Z' })

  expect(buildTimeline([], [movie], NOW, START_VIEW, 'UTC').lanes[0]!.title).toBe('Unknown movie')
})

function getLaneTitles(followedSeries: FollowedSeries[], followedMovies = [] as Parameters<typeof buildTimeline>[1], dayOffset = 0) {
  const view = { dayCount: 15, dayOffset }
  return buildTimeline(followedSeries, followedMovies, NOW, view, 'UTC').lanes.map((lane) => lane.title)
}

test('a lane with a sooner next event stands before a lane with a later one', () => {
  const later = createSeries('Alpha', 1, { 1: '2026-10-18T10:00:00Z' }, 1)
  const sooner = createSeries('Zed', 1, { 1: '2026-10-14T10:00:00Z' }, 2)

  expect(getLaneTitles([later, sooner])).toEqual(['Zed', 'Alpha'])
})

test('a lane with an event earlier today still counts as a lane with an upcoming event', () => {
  const earlierToday = createSeries('Zed', 1, { 1: '2026-10-13T01:00:00Z' }, 1)
  const past = createSeries('Alpha', 1, { 1: '2026-10-12T23:00:00Z' }, 2)

  expect(getLaneTitles([past, earlierToday])).toEqual(['Zed', 'Alpha'])
})

test('lanes with only past events stand after the lanes with upcoming events, the latest event first', () => {
  const upcoming = createSeries('Zed', 1, { 1: '2026-10-19T10:00:00Z' }, 1)
  const olderPast = createSeries('Alpha', 1, { 1: '2026-10-07T10:00:00Z' }, 2)
  const newerPast = createSeries('Bravo', 1, { 1: '2026-10-11T10:00:00Z' }, 3)

  expect(getLaneTitles([olderPast, newerPast, upcoming])).toEqual(['Zed', 'Bravo', 'Alpha'])
})

test('lanes with the same time are sorted by title', () => {
  const airTimes = { 1: '2026-10-15T10:00:00Z' }
  const lanes = [createSeries('Winter Atlas', 1, airTimes, 1), createSeries('amber tide', 1, airTimes, 2)]

  expect(getLaneTitles(lanes)).toEqual(['amber tide', 'Winter Atlas'])
})

test('a movie with a sooner event stands before a series with a later one', () => {
  const series = createSeries('Amber Tide', 1, { 1: '2026-10-19T10:00:00Z' })
  const movie = createFollowedMovie({ title: 'Winter Door', digitalRelease: '2026-10-14T00:00:00Z' })

  expect(getLaneTitles([series], [movie])).toEqual(['Winter Door', 'Amber Tide'])
})

test('movie lanes follow the same rule of next and past events', () => {
  const movies = [
    createFollowedMovie({ movieId: 1, title: 'Past', digitalRelease: '2026-10-10T00:00:00Z' }),
    createFollowedMovie({ movieId: 2, title: 'Later', digitalRelease: '2026-10-18T00:00:00Z' }),
    createFollowedMovie({ movieId: 3, title: 'Soon', digitalRelease: '2026-10-14T00:00:00Z' }),
  ]

  expect(getLaneTitles([], movies)).toEqual(['Soon', 'Later', 'Past'])
})

test('the order of the lanes counts events outside the window and stays when the window moves', () => {
  // The next event of 'Hidden next' is on 30 Nov, far outside the window, so the lane has a next event.
  // The lane 'Only past' has one past event. It stands after 'Hidden next', whose shown event is a past one too.
  const hiddenNext = createSeries('Hidden next', 1, { 1: '2026-10-12T10:00:00Z', 2: '2026-11-30T10:00:00Z' }, 1)
  const onlyPast = createSeries('Only past', 1, { 1: '2026-10-11T10:00:00Z' }, 2)
  const soon = createSeries('Soon', 1, { 1: '2026-10-15T10:00:00Z' }, 3)

  const orders = [0, 3].map((dayOffset) => getLaneTitles([onlyPast, hiddenNext, soon], [], dayOffset))

  expect(orders[0]).toEqual(['Soon', 'Hidden next', 'Only past'])
  expect(orders[1]).toEqual(orders[0])
})
