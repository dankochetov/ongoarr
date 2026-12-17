import { expect, test } from 'bun:test'
import type { Episode } from '../shared/episodes'
import { createEpisode } from '../shared/episodes.fixture'
import { getEpisodeStatus } from './episode-status'

const NOW = new Date('2026-03-01T18:30:00Z')

/** The status at the fixed time. A running job covers the episode when the flag is set. */
function getStatus(episode: Episode, isCoveredByJob = false) {
  return getEpisodeStatus(episode, NOW, new Set(isCoveredByJob ? [episode.id] : []))
}

test('an episode with a file is have', () => {
  expect(getStatus(createEpisode(1, 1, { hasFile: true }))).toBe('have')
})

test('an episode without a file that a running job covers is downloading', () => {
  expect(getStatus(createEpisode(1, 1), true)).toBe('downloading')
})

test('an episode that a job for another episode covers is not downloading', () => {
  expect(getEpisodeStatus(createEpisode(1, 1), NOW, new Set([createEpisode(1, 2).id]))).toBe('missing')
})

test('an episode with an air date in the future is upcoming', () => {
  expect(getStatus(createEpisode(1, 1, { airDateUtc: '2026-03-01T18:30:01Z' }))).toBe('upcoming')
})

test.each([
  ['null', { airDateUtc: null }],
  ['an omitted key', { airDateUtc: undefined }],
  ['an empty text', { airDateUtc: '' }],
  ['a text that is no date', { airDateUtc: 'soon' }],
])('an episode whose air date is %s is upcoming', (_description, details) => {
  expect(getStatus(createEpisode(1, 1, details))).toBe('upcoming')
})

test('a monitored episode that has aired and has no file is missing', () => {
  expect(getStatus(createEpisode(1, 1, { airDateUtc: '2026-03-01T18:30:00Z' }))).toBe('missing')
  expect(getStatus(createEpisode(1, 1))).toBe('missing')
})

test('an episode that has aired, has no file and is not monitored is unmonitored', () => {
  expect(getStatus(createEpisode(1, 1, { monitored: false }))).toBe('unmonitored')
})

test('an episode with a file is have, also when a running job covers it', () => {
  expect(getStatus(createEpisode(1, 1, { hasFile: true }), true)).toBe('have')
})

test('an episode that a running job covers is downloading, also without an air date', () => {
  expect(getStatus(createEpisode(1, 1, { airDateUtc: null }), true)).toBe('downloading')
})

test('a monitored episode without an air date is upcoming and never missing', () => {
  expect(getStatus(createEpisode(1, 1, { airDateUtc: null, monitored: true }))).toBe('upcoming')
})

test('an episode that is not monitored and has not aired is upcoming', () => {
  expect(getStatus(createEpisode(1, 1, { airDateUtc: '2026-04-01T00:00:00Z', monitored: false }))).toBe('upcoming')
})
