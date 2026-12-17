import { expect, test } from 'bun:test'
import type { MovieState } from './api'
import { getFileFacts, getMovieStatusLine, getReleaseDateText, getSearchLine, sortMoviesByState } from './movie-states'
import { ENGLISH_MOVIE_FILE, FIXTURE_NOW, atLocalTime, createFollowedMovie } from './stories/state-fixture'

test.each([
  ['attention', 'The last download failed'],
  ['downloading', 'Downloading'],
  ['waiting', 'Waiting for a release'],
  ['waitingForRussian', 'Has a file with English subtitles. Waiting for Russian subtitles.'],
  ['subtitlesUnknown', 'Has a file. Subtitles not known yet.'],
  ['hasRussian', 'Has a file with Russian subtitles.'],
] as const)('a movie in the state %s has the status line %p', (state, line) => {
  expect(getMovieStatusLine(state)).toBe(line)
})

test('the cards sort by state, then by title, and Subtitles not known yet sorts with Waiting for Russian subtitles', () => {
  const movies = (
    [
      ['Amber Signal', 'hasRussian'],
      ['Zinc Garden', 'waitingForRussian'],
      ['Copper Bell', 'subtitlesUnknown'],
      ['Moss Lantern', 'waitingForRussian'],
      ['Iron Kite', 'waiting'],
      ['Wool Comet', 'downloading'],
      ['Tin Raven', 'attention'],
    ] satisfies [string, MovieState][]
  ).map(([title, state], index) => createFollowedMovie({ movieId: index + 1, title, state }))

  expect(sortMoviesByState(movies).map((movie) => movie.title)).toEqual([
    'Tin Raven',
    'Wool Comet',
    'Iron Kite',
    'Copper Bell',
    'Moss Lantern',
    'Zinc Garden',
    'Amber Signal',
  ])
})

test('a movie without a title sorts as Unknown movie', () => {
  const movies = [createFollowedMovie({ movieId: 1, title: 'Wool Comet' }), createFollowedMovie({ movieId: 2, title: null })]

  expect(sortMoviesByState(movies).map((movie) => movie.movieId)).toEqual([2, 1])
})

test('an announced movie and a movie to be announced say that searches start in cinemas', () => {
  for (const status of ['tba', 'announced']) {
    expect(getSearchLine(createFollowedMovie({ status }), FIXTURE_NOW)).toBe('Searches start when the movie is in cinemas.')
  }
})

test('a released movie and a movie in cinemas say when the last daily search ran', () => {
  const searchedAt = atLocalTime(2026, 10, 13, 6, 0)

  for (const status of ['inCinemas', 'released']) {
    expect(getSearchLine(createFollowedMovie({ status, searchedAt }), FIXTURE_NOW)).toBe(
      'Searched daily. Last search 2 h ago.',
    )
  }
  expect(getSearchLine(createFollowedMovie({ searchedAt: null }), FIXTURE_NOW)).toBe(
    'Searched daily. No search has run yet.',
  )
})

test('a movie without a Radarr status and a movie that Radarr deleted have no search line', () => {
  expect(getSearchLine(createFollowedMovie({ status: null }), FIXTURE_NOW)).toBeNull()
  expect(getSearchLine(createFollowedMovie({ status: 'deleted' }), FIXTURE_NOW)).toBeNull()
})

test('a movie with a file has no search line', () => {
  expect(getSearchLine(createFollowedMovie({ file: ENGLISH_MOVIE_FILE }), FIXTURE_NOW)).toBeNull()
})

test('the release date line names the digital release date, and a movie without the date has no line', () => {
  expect(getReleaseDateText('2026-09-29T00:00:00Z')).toBe('Digital release on 29 Sep 2026.')
  expect(getReleaseDateText(null)).toBeNull()
})

test('the file row has the resolution and the subtitle level', () => {
  expect(getFileFacts(ENGLISH_MOVIE_FILE)).toEqual(['1080p', 'English subtitles only'])
  expect(getFileFacts({ resolution: null, subtitleLevel: 'unseen' })).toEqual(['Resolution not known', 'Subtitles not known yet'])
})
