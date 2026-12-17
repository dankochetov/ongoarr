import { compareTitles } from '../shared/titles'
import type { EpisodeStatus, FollowedSeries } from './api'
import { getEventTexts } from './cards'
import { WEEKDAYS, getSeriesTitle, getZoneNumbers } from './formats'

const DAYS_BEFORE_TODAY = 7
const DAY_COUNT = 15
const MILLISECONDS_PER_DAY = 86_400_000
const MINUTES_PER_DAY = 1440

export type TimelineDay = { weekday: string; dayNumber: number }

export type TimelineEventData = {
  code: string
  status: EpisodeStatus
  isWatched?: boolean
  tooltipTitle: string
  tooltipBody: string
  ariaLabel: string
}

export type TimelineLane = {
  seriesId: number
  title: string
  /** One list for each day column, sorted by air time. */
  eventsByDay: TimelineEventData[][]
}

export type TimelineData = {
  days: TimelineDay[]
  todayIndex: number
  /** The clock time of the time zone as a part of 24 hours, from 0 to 1. */
  nowFraction: number
  lanes: TimelineLane[]
}

/**
 * The number of the calendar day of the moment in the time zone, counted from 1970. The difference of two such
 * numbers is a number of calendar days, also across a change of the clocks, where one day has 23 or 25 hours.
 */
function getCalendarDay(moment: Date, timeZone: string | undefined): number {
  const { year, month, day } = getZoneNumbers(moment, timeZone)
  return Date.UTC(year, month - 1, day) / MILLISECONDS_PER_DAY
}

/**
 * The timeline of the local calendar days from seven days before today to seven days after today.
 * A followed series has a lane when an episode of its season strips airs inside these days.
 * Without a time zone the page uses the time zone of the browser.
 */
export function buildTimeline(followedSeries: readonly FollowedSeries[], now: Date, timeZone?: string): TimelineData {
  const firstCalendarDay = getCalendarDay(now, timeZone) - DAYS_BEFORE_TODAY
  const days = Array.from({ length: DAY_COUNT }, (_, index) => {
    const date = new Date((firstCalendarDay + index) * MILLISECONDS_PER_DAY)
    return { weekday: WEEKDAYS[date.getUTCDay()]!, dayNumber: date.getUTCDate() }
  })

  const lanes = followedSeries.flatMap((series) => {
    const title = getSeriesTitle(series.title)
    const placedEvents = series.strips.flatMap(({ seasonNumber, episodes }) =>
      episodes.flatMap((episode) => {
        const { airTime } = episode
        const airMoment = Date.parse(airTime ?? '')
        if (airTime === null || Number.isNaN(airMoment)) return []
        const dayIndex = getCalendarDay(new Date(airMoment), timeZone) - firstCalendarDay
        if (dayIndex < 0 || dayIndex >= DAY_COUNT) return []
        const texts = getEventTexts(title, seasonNumber, { ...episode, airTime }, now, timeZone)
        const event: TimelineEventData = { ...texts, status: episode.status, isWatched: episode.isWatched }
        return [{ dayIndex, airMoment, event }]
      }),
    )
    if (placedEvents.length === 0) return []
    const eventsByDay = days.map((_day, index) =>
      placedEvents
        .filter(({ dayIndex }) => dayIndex === index)
        .sort((first, second) => first.airMoment - second.airMoment)
        .map(({ event }) => event),
    )
    return [{ seriesId: series.seriesId, title, eventsByDay }]
  })

  const clock = getZoneNumbers(now, timeZone)
  return {
    days,
    todayIndex: DAYS_BEFORE_TODAY,
    nowFraction: (clock.hour * 60 + clock.minute) / MINUTES_PER_DAY,
    lanes: lanes.sort((first, second) => compareTitles(first.title, second.title)),
  }
}
