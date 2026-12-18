import { compareTitles } from '../shared/titles'
import type { EpisodeStatus, FollowedMovie, FollowedSeries } from './api'
import { getEventTexts } from './cards'
import { MONTHS, WEEKDAYS, getMovieTitle, getSeriesTitle, getZoneNumbers } from './formats'
import { getReleaseDateText } from './movie-states'

const MILLISECONDS_PER_DAY = 86_400_000
const MINUTES_PER_DAY = 1440

type LaneTimes = { nextMoment: number | undefined; lastMoment: number }

export type TimelineDay = {
  weekday: string
  dayNumber: number
  /** The short month name. */
  monthName: string
}

export type TimelineEventData = {
  code: string
  status: EpisodeStatus
  isWatched?: boolean
  tooltipTitle: string
  tooltipBody: string
  ariaLabel: string
}

export type TimelineLane = {
  /** A series and a movie can have the same id, so the kind belongs to the identity of a lane. */
  kind: 'series' | 'movie'
  id: number
  title: string
  /** One list for each day, sorted by air time. */
  eventsByDay: TimelineEventData[][]
}

export type TimelineView = {
  /** The number of day columns that the box shows. */
  dayCount: number
  /** The shift of the window of days from the start view, in days. The start view has today in the middle column. */
  dayOffset: number
  /** The number of extra days on each side of the window, for the columns that a move brings into view. */
  bufferDayCount?: number
}

export type TimelineData = {
  /** The days of the window, with the buffer days before and after it. */
  days: TimelineDay[]
  /** The place of today in the days. It is outside the days when today is not in the window and not in the buffer. */
  todayIndex: number
  /** The clock time of the time zone as a part of 24 hours, from 0 to 1. */
  nowFraction: number
  /**
   * One lane for each followed series with an episode that has an air time and for each followed movie with a
   * digital release date, for every window. A lane can have no event in the days. The lists of events cover the buffer
   * days too. The lanes with an event today or later come first, the soonest next event first. Then come the lanes
   * with only past events, the latest event first. Equal times are sorted by title. Every known event counts, so the
   * order does not change while the window moves.
   */
  lanes: TimelineLane[]
  /** The offset of the window, held between the limits. */
  dayOffset: number
  /** The earliest window starts at the first known date, and the latest window ends at the last known date. */
  minDayOffset: number
  maxDayOffset: number
}

type Entry = {
  kind: TimelineLane['kind']
  id: number
  title: string
  calendarDay: number
  airMoment: number
  createEvent: () => TimelineEventData
}

/**
 * The number of the calendar day of the moment in the time zone, counted from 1970. The difference of two such
 * numbers is a number of calendar days, also across a change of the clocks, where one day has 23 or 25 hours.
 */
function getCalendarDay(moment: Date, timeZone: string | undefined): number {
  const { year, month, day } = getZoneNumbers(moment, timeZone)
  return Date.UTC(year, month - 1, day) / MILLISECONDS_PER_DAY
}

function getSeriesEntries(followedSeries: readonly FollowedSeries[], now: Date, timeZone: string | undefined): Entry[] {
  return followedSeries.flatMap((series) => {
    const title = getSeriesTitle(series.title)
    return series.strips.flatMap(({ seasonNumber, episodes }) =>
      episodes.flatMap((episode) => {
        const { airTime } = episode
        const airMoment = Date.parse(airTime ?? '')
        if (airTime === null || Number.isNaN(airMoment)) return []
        const createEvent = () => {
          const texts = getEventTexts(title, seasonNumber, { ...episode, airTime }, now, timeZone)
          return { ...texts, status: episode.status, isWatched: episode.isWatched }
        }
        const calendarDay = getCalendarDay(new Date(airMoment), timeZone)
        return [{ kind: 'series' as const, id: series.seriesId, title, calendarDay, airMoment, createEvent }]
      }),
    )
  })
}

/** Radarr gives a digital release as a date at midnight in UTC, so the day does not move with the time zone. */
function getMovieEntries(followedMovies: readonly FollowedMovie[], today: number): Entry[] {
  return followedMovies.flatMap((movie) => {
    const { digitalRelease } = movie
    const airMoment = Date.parse(digitalRelease ?? '')
    if (digitalRelease === null || Number.isNaN(airMoment)) return []
    const title = getMovieTitle(movie.title)
    const calendarDay = Math.floor(airMoment / MILLISECONDS_PER_DAY)
    const status: EpisodeStatus = movie.file !== null ? 'have' : calendarDay >= today ? 'upcoming' : 'missing'
    const tooltipBody = getReleaseDateText(digitalRelease)!
    const createEvent = () => ({
      code: 'Release',
      status,
      tooltipTitle: title,
      tooltipBody,
      ariaLabel: `${title}, release. ${tooltipBody}`,
    })
    return [{ kind: 'movie' as const, id: movie.movieId, title, calendarDay, airMoment, createEvent }]
  })
}

/**
 * The timeline of the local calendar days. The start view has the number of day columns of the view and today in the
 * middle column. Without a time zone the page uses the time zone of the browser.
 */
export function buildTimeline(
  followedSeries: readonly FollowedSeries[],
  followedMovies: readonly FollowedMovie[],
  now: Date,
  view: TimelineView,
  timeZone?: string,
): TimelineData {
  const { dayCount, bufferDayCount = 0 } = view
  const today = getCalendarDay(now, timeZone)
  const startFirstDay = today - Math.floor(dayCount / 2)
  const entries = [...getSeriesEntries(followedSeries, now, timeZone), ...getMovieEntries(followedMovies, today)]

  const knownDays = entries.map((entry) => entry.calendarDay)
  const minDayOffset = Math.min(0, Math.min(...knownDays) - startFirstDay)
  const maxDayOffset = Math.max(0, Math.max(...knownDays) - (startFirstDay + dayCount - 1))
  const dayOffset = Math.min(Math.max(view.dayOffset, minDayOffset), maxDayOffset)

  const firstDay = startFirstDay + dayOffset - bufferDayCount
  const days = Array.from({ length: dayCount + 2 * bufferDayCount }, (_, index) => {
    const date = new Date((firstDay + index) * MILLISECONDS_PER_DAY)
    return { weekday: WEEKDAYS[date.getUTCDay()]!, dayNumber: date.getUTCDate(), monthName: MONTHS[date.getUTCMonth()]! }
  })

  const timesByKey = new Map<string, LaneTimes>()
  for (const entry of entries) {
    const key = `${entry.kind}:${entry.id}`
    const times = timesByKey.get(key) ?? { nextMoment: undefined, lastMoment: -Infinity }
    if (entry.calendarDay >= today && entry.airMoment < (times.nextMoment ?? Infinity)) times.nextMoment = entry.airMoment
    times.lastMoment = Math.max(times.lastMoment, entry.airMoment)
    timesByKey.set(key, times)
  }
  const compareLanes = (first: TimelineLane, second: TimelineLane) => {
    const [firstTimes, secondTimes] = [first, second].map((lane) => timesByKey.get(`${lane.kind}:${lane.id}`)!) as [
      LaneTimes,
      LaneTimes,
    ]
    const isFirstUpcoming = firstTimes.nextMoment !== undefined
    const isSecondUpcoming = secondTimes.nextMoment !== undefined
    const timeOrder =
      isFirstUpcoming && isSecondUpcoming
        ? firstTimes.nextMoment! - secondTimes.nextMoment!
        : isFirstUpcoming || isSecondUpcoming
          ? Number(isSecondUpcoming) - Number(isFirstUpcoming)
          : secondTimes.lastMoment - firstTimes.lastMoment
    return timeOrder || compareTitles(first.title, second.title)
  }

  const lanesByKey = new Map<string, TimelineLane>()
  for (const entry of entries.toSorted((first, second) => first.airMoment - second.airMoment)) {
    const dayIndex = entry.calendarDay - firstDay
    const key = `${entry.kind}:${entry.id}`
    const { kind, id, title } = entry
    const lane = lanesByKey.get(key) ?? { kind, id, title, eventsByDay: days.map(() => []) }
    if (dayIndex >= 0 && dayIndex < days.length) lane.eventsByDay[dayIndex]!.push(entry.createEvent())
    lanesByKey.set(key, lane)
  }

  const clock = getZoneNumbers(now, timeZone)
  return {
    days,
    todayIndex: today - firstDay,
    nowFraction: (clock.hour * 60 + clock.minute) / MINUTES_PER_DAY,
    lanes: [...lanesByKey.values()].sort(compareLanes),
    dayOffset,
    minDayOffset,
    maxDayOffset,
  }
}
