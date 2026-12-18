export { formatCodeList } from '../shared/episodes'

const MINUTE = 60000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** Each value is rounded down. A time after the clock of the page is printed like a time of this moment. */
export function formatRelativeTime(time: string, now: Date): string {
  const age = now.getTime() - Date.parse(time)
  if (age < MINUTE) return 'just now'
  if (age < HOUR) return `${Math.floor(age / MINUTE)} min ago`
  if (age < DAY) return `${Math.floor(age / HOUR)} h ago`
  return `${Math.floor(age / DAY)} d ago`
}

/** The number of whole days from the time to the clock of the page. A time after the clock counts 0 days. */
export function countWholeDays(time: string, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - Date.parse(time)) / DAY))
}

export function formatDayCount(count: number): string {
  return count === 1 ? '1 day' : `${count} days`
}

/** A size in GB with one decimal from 1 GB, in whole MB from 1 MB, and in whole KB below. */
export function formatSize(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`
  return `${Math.round(bytes / 1e3)} KB`
}

export function formatFileCount(count: number): string {
  return count === 1 ? '1 file' : `${count} files`
}

export function formatVideoCount(count: number): string {
  return count === 1 ? '1 video' : `${count} videos`
}

export function formatEpisodeCount(count: number): string {
  return count === 1 ? '1 episode' : `${count} episodes`
}

/** The status of a series as Sonarr names it, for example 'Continuing'. */
export function formatSeriesStatus(status: string): string {
  return status.charAt(0).toUpperCase() + status.slice(1)
}

const MOVIE_STATUS_TEXTS: Record<string, string> = {
  tba: 'To be announced',
  announced: 'Announced',
  inCinemas: 'In cinemas',
  released: 'Released',
}

/** The Radarr status of a movie, such as 'In cinemas' for 'inCinemas'. */
export function formatMovieStatus(status: string): string {
  return MOVIE_STATUS_TEXTS[status] ?? formatSeriesStatus(status)
}

export function formatSeasonName(seasonNumber: number): string {
  return seasonNumber === 0 ? 'Specials' : `Season ${seasonNumber}`
}

/** The label of an episode inside its season: E01, or SP01 for a special. */
export function formatEpisodeLabel(episode: { seasonNumber: number; episodeNumber: number }): string {
  return `${episode.seasonNumber === 0 ? 'SP' : 'E'}${String(episode.episodeNumber).padStart(2, '0')}`
}

/** The state answer carries no title for a series that Sonarr no longer has. */
export function getSeriesTitle(title: string | null): string {
  return title ?? 'Unknown series'
}

/** The state answer carries no title for a movie that Radarr no longer has. */
export function getMovieTitle(title: string | null): string {
  return title ?? 'Unknown movie'
}

/** The title of the series or of the movie of a job. */
export function getJobTitle(job: { movieId: number | null; movieTitle: string | null; seriesTitle: string | null }): string {
  return job.movieId === null ? getSeriesTitle(job.seriesTitle) : getMovieTitle(job.movieTitle)
}

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const zoneFormats = new Map<string | undefined, Intl.DateTimeFormat>()

/** The numbers of a moment on the calendar and on the clock of a time zone. */
export function getZoneNumbers(moment: Date, timeZone: string | undefined) {
  let format = zoneFormats.get(timeZone)
  if (format === undefined) {
    const numeric = { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' } as const
    format = new Intl.DateTimeFormat('en-US', { ...numeric, hourCycle: 'h23', timeZone })
    zoneFormats.set(timeZone, format)
  }
  const numbers = Object.fromEntries(format.formatToParts(moment).map((part) => [part.type, Number(part.value)]))
  return numbers as Record<'year' | 'month' | 'day' | 'hour' | 'minute', number>
}

/**
 * A date with its time in a fixed English form: 'Sun 18 Oct, 15:47'. The names come from the tables above,
 * so the form does not depend on the language of the browser. A date outside the current year prints its year.
 * Without a time zone the page uses the time zone of the browser.
 */
export function formatDateTime(time: string, now: Date, timeZone?: string): string {
  const { year, month, day, hour, minute } = getZoneNumbers(new Date(time), timeZone)
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]
  const yearText = year === getZoneNumbers(now, timeZone).year ? '' : ` ${year}`
  const clock = [hour, minute].map((part) => String(part).padStart(2, '0')).join(':')
  return `${weekday} ${day} ${MONTHS[month - 1]}${yearText}, ${clock}`
}

/** A date without its time in a fixed English form: '1 Dec 2026'. Radarr gives a release date as midnight in UTC. */
export function formatReleaseDate(time: string): string {
  const { year, month, day } = getZoneNumbers(new Date(time), 'UTC')
  return `${day} ${MONTHS[month - 1]} ${year}`
}

/** The short label of a season strip. */
export function formatSeasonLabel(seasonNumber: number): string {
  return seasonNumber === 0 ? 'SP' : `S${seasonNumber}`
}
