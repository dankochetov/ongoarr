import { expect, test } from 'bun:test'
import { getDownloadingCount, getFailedCount, getJobStateText } from './activity'
import { createJob } from './stories/state-fixture'

test('the downloading count is the number of jobs that download', () => {
  const jobs = [
    createJob({ id: 4, state: 'downloading', progress: 0.4 }),
    createJob({ id: 3, state: 'downloading', progress: null }),
    createJob({ id: 2, state: 'imported' }),
    createJob({ id: 1, state: 'failed', failedStep: 'import', needsAttention: false }),
  ]

  expect(getDownloadingCount(jobs)).toBe(2)
})

test('the downloading count is 0 without a job and without a job that downloads', () => {
  expect(getDownloadingCount([])).toBe(0)
  expect(getDownloadingCount([createJob({ state: 'imported' })])).toBe(0)
})

test('the failed count is the number of failed jobs that need attention and no other job', () => {
  const jobs = [
    createJob({ id: 5, state: 'failed', failedStep: 'download', needsAttention: true }),
    createJob({ id: 4, state: 'failed', failedStep: 'import', needsAttention: true }),
    createJob({ id: 3, state: 'failed', failedStep: 'import', needsAttention: false }),
    createJob({ id: 2, state: 'downloading', progress: 0.4 }),
    createJob({ id: 1, state: 'imported' }),
  ]

  expect(getFailedCount(jobs)).toBe(2)
})

test.each([
  [0.42, 'Downloading · 42%'],
  [0.416, 'Downloading · 42%'],
  [1, 'Downloading · 100%'],
  // A torrent without data has the progress 0, which is a known progress.
  [0, 'Downloading · 0%'],
])('a downloading job with the progress %p reads %p', (progress, text) => {
  expect(getJobStateText(createJob({ state: 'downloading', progress }))).toBe(text)
})

test('a downloading job without a known progress waits for qBittorrent', () => {
  expect(getJobStateText(createJob({ state: 'downloading', progress: null }))).toBe('Waiting for qBittorrent')
})

test('an imported job reads its message', () => {
  expect(getJobStateText(createJob({ state: 'imported', message: 'Imported S01E05.' }))).toBe('Imported S01E05.')
})

test('an imported job without a message, or with an empty one, reads Imported', () => {
  expect(getJobStateText(createJob({ state: 'imported', message: null }))).toBe('Imported')
  expect(getJobStateText(createJob({ state: 'imported', message: '' }))).toBe('Imported')
})

test('a failed job reads the step that failed, also with a message', () => {
  const job = createJob({ state: 'failed', failedStep: 'import', message: 'Sonarr imported nothing.' })

  expect(getJobStateText(job)).toBe('The import failed')
  expect(getJobStateText({ ...job, message: null })).toBe('The import failed')
  expect(getJobStateText({ ...job, failedStep: 'download' })).toBe('The download failed')
})
