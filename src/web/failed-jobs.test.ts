import { expect, test } from 'bun:test'
import {
  getFailedBannerMessage,
  getFailedBannerTitle,
  getFailedStateText,
  getFailedStep,
  getFailedToastText,
  getRetryLabel,
  getRetryToastText,
  isFailedJobThatNeedsAttention,
} from './failed-jobs'
import { createJob } from './stories/state-fixture'

const DOWNLOAD_FAILED = createJob({ state: 'failed', failedStep: 'download', codes: ['S01E05'], message: 'Gone.' })
const IMPORT_FAILED = createJob({ state: 'failed', failedStep: 'import', codes: ['S01E05'], message: 'Gone.' })

test('a failed job has the step that the state answer stores', () => {
  expect(getFailedStep(DOWNLOAD_FAILED)).toBe('download')
  expect(getFailedStep(IMPORT_FAILED)).toBe('import')
})

test('a failed job without a stored step counts as a failed import', () => {
  expect(getFailedStep({ failedStep: null })).toBe('import')
})

test('the state text of a failed job names its step', () => {
  expect(getFailedStateText(DOWNLOAD_FAILED)).toBe('The download failed')
  expect(getFailedStateText(IMPORT_FAILED)).toBe('The import failed')
})

test('the title of a failed job banner names the step and the episode codes', () => {
  expect(getFailedBannerTitle(DOWNLOAD_FAILED)).toBe('The download of S01E05 failed')
  expect(getFailedBannerTitle({ ...IMPORT_FAILED, codes: ['S02E08', 'S02E09-E10'] })).toBe(
    'The import of S02E08, S02E09-E10 failed',
  )
})

test('the title of a failed job banner prints more than six episode codes in the short form', () => {
  const codes = ['S01E01', 'S01E02', 'S01E03', 'S01E04', 'S01E05', 'S01E06', 'S01E07']

  expect(getFailedBannerTitle({ ...IMPORT_FAILED, codes })).toBe('The import of 7 episodes, S01E01 to S01E07 failed')
})

test('the text of a failed job banner is the message of the job', () => {
  expect(getFailedBannerMessage(DOWNLOAD_FAILED)).toBe('Gone.')
  expect(getFailedBannerMessage(IMPORT_FAILED)).toBe('Gone.')
})

test.each([null, ''])('a failed job with the message %p names the service of its step', (message) => {
  expect(getFailedBannerMessage({ ...DOWNLOAD_FAILED, message })).toBe('qBittorrent reported no reason.')
  expect(getFailedBannerMessage({ ...IMPORT_FAILED, message })).toBe('Sonarr reported no reason.')
})

test('the retry button names the step', () => {
  expect(getRetryLabel(DOWNLOAD_FAILED)).toBe('Retry the download')
  expect(getRetryLabel(IMPORT_FAILED)).toBe('Retry the import')
})

test('the retry toast says what runs again', () => {
  expect(getRetryToastText(DOWNLOAD_FAILED)).toBe('The download starts again.')
  expect(getRetryToastText(IMPORT_FAILED)).toBe('The import runs again when the download is complete.')
})

test('the toast of a failed job names the series and the step', () => {
  expect(getFailedToastText(DOWNLOAD_FAILED)).toBe('Moonlit Harbor: the download failed.')
  expect(getFailedToastText({ ...IMPORT_FAILED, seriesTitle: null })).toBe('Unknown series: the import failed.')
})

const MOVIE_IMPORT_FAILED = createJob({
  ...IMPORT_FAILED,
  seriesId: null,
  seriesTitle: null,
  movieId: 707,
  movieTitle: 'Quiet Orbit',
  codes: [],
})

test('the toast of a failed movie job names the movie, and a movie that Radarr no longer has is Unknown movie', () => {
  expect(getFailedToastText(MOVIE_IMPORT_FAILED)).toBe('Quiet Orbit: the import failed.')
  expect(getFailedToastText({ ...MOVIE_IMPORT_FAILED, movieTitle: null })).toBe('Unknown movie: the import failed.')
})

test('a failed movie import without a message names Radarr', () => {
  expect(getFailedBannerMessage({ ...MOVIE_IMPORT_FAILED, message: null })).toBe('Radarr reported no reason.')
})

test.each([
  ['failed', true, true],
  ['failed', false, false],
  ['downloading', true, false],
  ['imported', true, false],
] as const)('a job in the state %s with the flag %p needs attention: %p', (state, needsAttention, expected) => {
  expect(isFailedJobThatNeedsAttention(createJob({ state, needsAttention }))).toBe(expected)
})
