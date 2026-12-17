import type { SubtitleLevel } from '../shared/release-facts'
import { compareTitles } from '../shared/titles'
import type { FollowedMovie, MovieFileFacts, MovieState } from './api'
import { formatRelativeTime, formatReleaseDate, getMovieTitle } from './formats'

const STATUS_LINES: Record<MovieState, string> = {
  attention: 'The last download failed',
  downloading: 'Downloading',
  waiting: 'Waiting for a release',
  waitingForRussian: 'Has a file with English subtitles. Waiting for Russian subtitles.',
  subtitlesUnknown: 'Has a file. Subtitles not known yet.',
  hasRussian: 'Has a file with Russian subtitles.',
}

/** The place of each state in the card list. A file whose subtitles are not known sorts with an English file. */
const STATE_PLACES: Record<MovieState, number> = {
  attention: 0,
  downloading: 1,
  waiting: 2,
  waitingForRussian: 3,
  subtitlesUnknown: 3,
  hasRussian: 4,
}

const SUBTITLE_TEXTS: Record<SubtitleLevel, string> = {
  knownRussian: 'Russian subtitles',
  englishOnly: 'English subtitles only',
  unseen: 'Subtitles not known yet',
  none: 'No subtitles',
}

/** Radarr searches no release for a movie before it is in cinemas. */
const SEARCHED_STATUSES = new Set(['inCinemas', 'released'])
const UPCOMING_STATUSES = new Set(['tba', 'announced'])

export function getMovieStatusLine(state: MovieState): string {
  return STATUS_LINES[state]
}

/**
 * The line about the daily search. A movie with a file has no line. A movie without a Radarr status, or with a
 * status other than tba, announced, inCinemas and released, has no line too.
 */
export function getSearchLine(movie: Pick<FollowedMovie, 'status' | 'searchedAt' | 'file'>, now: Date): string | null {
  if (movie.file !== null || movie.status === null) return null
  if (UPCOMING_STATUSES.has(movie.status)) return 'Searches start when the movie is in cinemas.'
  if (!SEARCHED_STATUSES.has(movie.status)) return null
  if (movie.searchedAt === null) return 'Searched daily. No search has run yet.'
  return `Searched daily. Last search ${formatRelativeTime(movie.searchedAt, now)}.`
}

export function getReleaseDateText(digitalRelease: string | null): string | null {
  return digitalRelease === null ? null : `Digital release on ${formatReleaseDate(digitalRelease)}.`
}

/** The facts of the file row: the resolution and the subtitle level. */
export function getFileFacts(file: Pick<MovieFileFacts, 'resolution' | 'subtitleLevel'>): string[] {
  const resolution = file.resolution === null ? 'Resolution not known' : `${file.resolution}p`
  return [resolution, SUBTITLE_TEXTS[file.subtitleLevel]]
}

export function sortMoviesByState(movies: readonly FollowedMovie[]): FollowedMovie[] {
  return movies.toSorted(
    (first, second) =>
      STATE_PLACES[first.state] - STATE_PLACES[second.state] ||
      compareTitles(getMovieTitle(first.title), getMovieTitle(second.title)),
  )
}
