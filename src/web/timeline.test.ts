import { expect, test } from 'bun:test'
import type { EpisodeStatus, FollowedSeries } from './api'
import { createFollowedSeries, createStripEpisode } from './stories/state-fixture'
import { buildTimeline } from './timeline'
import type { TimelineData } from './timeline'

const NOW = new Date('2026-10-13T08:00:00Z')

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
  const timeline = buildTimeline([], NOW, 'UTC')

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
  const timeline = buildTimeline([], new Date('2026-10-13T23:30:00Z'), 'Asia/Tokyo')

  expect(timeline.days[7]).toEqual({ weekday: 'Wed', dayNumber: 14 })
})

test('the line at the current time stands at the part of the local day that has passed', () => {
  expect(buildTimeline([], new Date('2026-10-13T00:00:00Z'), 'UTC').nowFraction).toBe(0)
  expect(buildTimeline([], new Date('2026-10-13T06:00:00Z'), 'UTC').nowFraction).toBe(0.25)
  expect(buildTimeline([], new Date('2026-10-13T06:00:00Z'), 'Asia/Tokyo').nowFraction).toBe(0.625)
  expect(buildTimeline([], new Date('2026-10-13T18:45:00Z'), 'UTC').nowFraction).toBe(0.78125)
})

test('a followed series with a strip and an episode that airs in the window has a lane with that event', () => {
  const series = createSeries('Moonlit Harbor', 1, { 7: '2026-10-11T17:30:00Z' })

  const timeline = buildTimeline([series], NOW, 'UTC')

  expect(timeline.lanes.map((lane) => [lane.seriesId, lane.title])).toEqual([[101, 'Moonlit Harbor']])
  expect(getCodesByDay(timeline)).toEqual({ 5: ['S01E07'] })
})

test('an event carries the status of its episode, the tooltip texts and the accessible name', () => {
  const statuses: EpisodeStatus[] = ['have', 'downloading', 'missing', 'upcoming', 'unmonitored']
  const episodes = statuses.map((status, index) => createStripEpisode(index + 1, status, '2026-10-11T17:30:00Z'))
  const series = createFollowedSeries({ strips: [{ seasonNumber: 2, episodes }] })

  const events = buildTimeline([series], NOW, 'UTC').lanes[0]!.eventsByDay[5]!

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

  expect(buildTimeline([series], NOW, 'UTC').lanes).toEqual([])
})

test('a special of a series with a strip for season 0 gives an event with season 0 in its code', () => {
  const specials = createSeries('Moonlit Harbor', 0, { 3: '2026-10-14T17:30:00Z' })

  expect(getCodesByDay(buildTimeline([specials], NOW, 'UTC'))).toEqual({ 8: ['S00E03'] })
})

test('a followed series without an episode in the window has no lane', () => {
  const series = createSeries('Moonlit Harbor', 1, { 1: '2026-09-01T17:30:00Z', 2: '2026-11-01T17:30:00Z' })

  expect(buildTimeline([series], NOW, 'UTC').lanes).toEqual([])
})

test('a followed series whose episodes air on the days around the window has no lane', () => {
  const before = createSeries('Moonlit Harbor', 1, { 1: '2026-10-05T23:59:00Z' })
  const after = createSeries('Paper Lanterns', 1, { 1: '2026-10-21T00:00:00Z' }, 202)

  expect(buildTimeline([before, after], NOW, 'UTC').lanes).toEqual([])
})

test('an episode without an air date has no event', () => {
  const series = createSeries('Moonlit Harbor', 1, { 7: '2026-10-11T17:30:00Z', 8: null, 9: 'no date' })

  expect(getCodesByDay(buildTimeline([series], NOW, 'UTC'))).toEqual({ 5: ['S01E07'] })
})

test('the first and the last moment of the window are inside it, and the moments around it are outside', () => {
  const series = createSeries('Moonlit Harbor', 1, {
    1: '2026-10-05T23:59:00Z',
    2: '2026-10-06T00:00:00Z',
    3: '2026-10-20T23:59:00Z',
    4: '2026-10-21T00:00:00Z',
  })

  expect(getCodesByDay(buildTimeline([series], NOW, 'UTC'))).toEqual({ 0: ['S01E02'], 14: ['S01E03'] })
})

test('several events of one day stack in the order of their air times', () => {
  const series = createSeries('Moonlit Harbor', 1, {
    1: '2026-10-13T20:00:00Z',
    2: '2026-10-13T09:00:00Z',
    3: '2026-10-13T15:00:00Z',
  })

  expect(getCodesByDay(buildTimeline([series], NOW, 'UTC'))).toEqual({ 7: ['S01E02', 'S01E03', 'S01E01'] })
})

test('the lanes are sorted by series title, and a series without a title reads Unknown series', () => {
  const airTimes = { 1: '2026-10-13T20:00:00Z' }
  const followedSeries = [
    createSeries('Winter Atlas', 1, airTimes, 1),
    createSeries(null, 1, airTimes, 2),
    createSeries('amber tide', 1, airTimes, 3),
    createSeries('Bleach', 1, airTimes, 4),
  ]

  const titles = buildTimeline(followedSeries, NOW, 'UTC').lanes.map((lane) => lane.title)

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

  const timeline = buildTimeline([series], now, 'Europe/Berlin')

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

  const timeline = buildTimeline([series], now, 'Europe/Berlin')

  const dayNumbers = timeline.days.map((day) => day.dayNumber)
  expect(dayNumbers).toEqual([18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 1])
  expect(getCodesByDay(timeline)).toEqual({ 11: ['S01E01', 'S01E02'], 12: ['S01E03'], 14: ['S01E04'] })
})

test('the event of an episode has the source note in its tooltip and in its accessible name', () => {
  const airTime = '2026-10-12T17:30:00+00:00'
  const note = { winnerName: 'rutracker', runnerUpName: 'nyaa', leadHours: 0 }
  const episode = { ...createStripEpisode(5, 'have', airTime), ...note }
  const series = createFollowedSeries({ strips: [{ seasonNumber: 1, episodes: [episode] }] })

  const [event] = buildTimeline([series], NOW, 'UTC').lanes[0]!.eventsByDay[6]!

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

  const events = buildTimeline([series], NOW, 'UTC').lanes[0]!.eventsByDay[7]!

  expect(events.map((event) => event.isWatched)).toEqual([true, false, undefined])
  expect(events[0]!.ariaLabel).toContain('Watched')
  expect(events[1]!.ariaLabel).not.toContain('atched')
  expect(events[2]!.ariaLabel).not.toContain('atched')
})
