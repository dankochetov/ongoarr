import { expect, test } from 'bun:test'
import type { FollowedSeries } from './api'
import { NOTHING_LOADED } from './polling'
import { applyJump, applyJumpEvent, getFilterCounts, getSeriesState, sortByState } from './series-states'
import type { PageView, WaitingJump } from './series-states'
import { createFollowedSeries, createJob, createSource } from './stories/state-fixture'

const FAILED_CHECK = 'Jackett did not answer.'
const FAILED_JOB = createJob({ state: 'failed', failedStep: 'import', needsAttention: true })
const DOWNLOADING_JOB = createJob({ id: 2, state: 'downloading', progress: 0.4 })

test('a followed series whose sources are all paused needs attention', () => {
  expect(getSeriesState(createFollowedSeries({ isAllPaused: true }), [])).toBe('attention')
})

test('a stalled followed series needs attention', () => {
  expect(getSeriesState(createFollowedSeries({ isStalled: true }), [])).toBe('attention')
})

test('a failed last check of an active source needs attention', () => {
  const series = createFollowedSeries({ sources: [createSource({ error: FAILED_CHECK })], failingSourceCount: 1 })

  expect(getSeriesState(series, [])).toBe('attention')
})

test('a failed last check of a paused source beside an active source gives no Needs attention', () => {
  // The state answer counts only the failed checks of sources that are not paused.
  const sources = [createSource({ id: 1 }), createSource({ id: 2, isPaused: true, error: FAILED_CHECK })]

  expect(getSeriesState(createFollowedSeries({ sources, failingSourceCount: 0 }), [])).toBe('upToDate')
})

test('a source with the mark Mapping needs a check needs attention', () => {
  const series = createFollowedSeries({ sources: [createSource({ needsMappingCheck: true })] })

  expect(getSeriesState(series, [])).toBe('attention')
})

test('a failed job of the series that needs attention gives Needs attention', () => {
  expect(getSeriesState(createFollowedSeries(), [FAILED_JOB])).toBe('attention')
})

test('a failed job that needs no attention, and a job of another series, change nothing', () => {
  const jobs = [
    createJob({ state: 'failed', failedStep: 'import', needsAttention: false }),
    createJob({ id: 2, seriesId: 202, state: 'failed', failedStep: 'import', needsAttention: true }),
    createJob({ id: 3, seriesId: 202, state: 'downloading' }),
  ]

  expect(getSeriesState(createFollowedSeries(), jobs)).toBe('upToDate')
})

test('a job that did not fail gives no Needs attention, also when it carries the flag', () => {
  const job = createJob({ state: 'downloading', needsAttention: true })

  expect(getSeriesState(createFollowedSeries(), [job])).toBe('downloading')
})

test('a series with a downloading job and no reason for attention is Downloading', () => {
  expect(getSeriesState(createFollowedSeries(), [DOWNLOADING_JOB])).toBe('downloading')
})

test('a series with a missing episode and no downloading job is Waiting for a source', () => {
  expect(getSeriesState(createFollowedSeries({ missingCodes: ['S01E07'] }), [])).toBe('waiting')
})

test('every other series is Up to date', () => {
  expect(getSeriesState(createFollowedSeries(), [createJob()])).toBe('upToDate')
})

test('the first match wins', () => {
  const missing = createFollowedSeries({ missingCodes: ['S01E07'] })

  expect(getSeriesState(missing, [FAILED_JOB, DOWNLOADING_JOB])).toBe('attention')
  expect(getSeriesState(missing, [DOWNLOADING_JOB])).toBe('downloading')
})

function createSeries(seriesId: number, title: string | null, fields: Partial<FollowedSeries> = {}): FollowedSeries {
  return createFollowedSeries({ seriesId, title, ...fields })
}

test('the cards are sorted by state: needs attention, downloading, waiting for a source, up to date', () => {
  const followedSeries = [
    createSeries(1, 'Amber Tide'),
    createSeries(2, 'Copper Sky', { missingCodes: ['S01E02'] }),
    createSeries(3, 'Tin Lighthouse'),
    createSeries(4, 'Winter Atlas', { isStalled: true }),
  ]
  const jobs = [createJob({ seriesId: 3, state: 'downloading' })]

  expect(sortByState(followedSeries, jobs).map(({ series, state }) => [series.title, state])).toEqual([
    ['Winter Atlas', 'attention'],
    ['Tin Lighthouse', 'downloading'],
    ['Copper Sky', 'waiting'],
    ['Amber Tide', 'upToDate'],
  ])
})

test('the jobs of a card are the downloading jobs of its series, in the order of the state answer', () => {
  const titles = ['Amber Tide', 'Copper Sky', 'Tin Lighthouse']
  const followedSeries = titles.map((title, index) => createSeries(index + 1, title))
  const jobs = [
    createJob({ id: 9, seriesId: 2, state: 'downloading' }),
    createJob({ id: 8, seriesId: 1, state: 'downloading' }),
    createJob({ id: 7, seriesId: 2, state: 'imported' }),
    createJob({ id: 6, seriesId: 2, state: 'failed', failedStep: 'download' }),
    createJob({ id: 5, seriesId: 2, state: 'downloading' }),
  ]

  const cards = sortByState(followedSeries, jobs)

  expect(cards.map((card) => [card.series.title, card.downloadingJobs.map((job) => job.id)])).toEqual([
    ['Amber Tide', [8]],
    ['Copper Sky', [9, 5]],
    ['Tin Lighthouse', []],
  ])
})

test('the failed jobs of a card are the failed jobs of its series that need attention, in the answer order', () => {
  const followedSeries = [createSeries(1, 'Amber Tide'), createSeries(2, 'Copper Sky')]
  const jobs = [
    createJob({ id: 9, seriesId: 2, state: 'failed', failedStep: 'import', needsAttention: true }),
    createJob({ id: 8, seriesId: 1, state: 'failed', failedStep: 'download', needsAttention: true }),
    createJob({ id: 7, seriesId: 2, state: 'failed', failedStep: 'import', needsAttention: false }),
    createJob({ id: 6, seriesId: 2, state: 'downloading' }),
    createJob({ id: 5, seriesId: 2, state: 'failed', failedStep: 'download', needsAttention: true }),
  ]

  const cards = sortByState(followedSeries, jobs)

  expect(cards.map((card) => [card.series.title, card.failedJobs.map((job) => job.id)])).toEqual([
    ['Amber Tide', [8]],
    ['Copper Sky', [9, 5]],
  ])
})

test('inside one state the titles sort by English rules without regard to letter case', () => {
  const followedSeries = [createSeries(1, 'cherry'), createSeries(2, 'Bleach'), createSeries(3, 'apple')]

  expect(sortByState(followedSeries, []).map(({ series }) => series.title)).toEqual(['apple', 'Bleach', 'cherry'])
})

test('two titles that differ only in letter case keep the order of the state answer', () => {
  const lowerFirst = [createSeries(1, 'bleach'), createSeries(2, 'Bleach')]
  const upperFirst = [createSeries(2, 'Bleach'), createSeries(1, 'bleach')]

  expect(sortByState(lowerFirst, []).map(({ series }) => series.seriesId)).toEqual([1, 2])
  expect(sortByState(upperFirst, []).map(({ series }) => series.seriesId)).toEqual([2, 1])
})

test('an accent counts in the order of two titles', () => {
  const plainFirst = [createSeries(1, 'Pokemon'), createSeries(2, 'Pokémon')]
  const accentFirst = [createSeries(2, 'Pokémon'), createSeries(1, 'Pokemon')]

  expect(sortByState(plainFirst, []).map(({ series }) => series.seriesId)).toEqual([1, 2])
  expect(sortByState(accentFirst, []).map(({ series }) => series.seriesId)).toEqual([1, 2])
})

test('a series without a title sorts as Unknown series', () => {
  const followedSeries = [createSeries(1, 'Winter Atlas'), createSeries(2, null), createSeries(3, 'Tin Lighthouse')]

  expect(sortByState(followedSeries, []).map(({ series }) => series.seriesId)).toEqual([3, 2, 1])
})

test('each state counts its followed series, and the four counts add up to the total', () => {
  const followedSeries = [
    createSeries(1, 'Amber Tide'),
    createSeries(2, 'Copper Sky', { missingCodes: ['S01E02'] }),
    createSeries(3, 'Tin Lighthouse', { missingCodes: ['S01E04'] }),
    createSeries(4, 'Winter Atlas', { isStalled: true }),
  ]

  const counts = getFilterCounts(sortByState(followedSeries, []))

  expect(counts).toEqual({ all: 4, attention: 1, downloading: 0, waiting: 2, upToDate: 1 })
})

const STALLED = createSeries(4, 'Winter Atlas', { isStalled: true })

function jumpTo(view: PageView, seriesId: number): PageView {
  return applyJump(view, [STALLED, createSeries(1, 'Amber Tide')], [], seriesId)
}

test('a jump to a card changes the filter to All series only when the filter hides the card', () => {
  expect(jumpTo({ filter: 'waiting', jump: null }, 4)).toMatchObject({ filter: 'all', jump: { seriesId: 4 } })
  expect(jumpTo({ filter: 'attention', jump: null }, 4)).toMatchObject({ filter: 'attention', jump: { seriesId: 4 } })
  expect(jumpTo({ filter: 'all', jump: null }, 1)).toMatchObject({ filter: 'all', jump: { seriesId: 1 } })
})

test('a second jump to the same card is a new jump', () => {
  const first = jumpTo({ filter: 'all', jump: null }, 4)
  const second = jumpTo(first, 4)

  expect(second.jump).toMatchObject({ seriesId: 4 })
  expect(second.jump).not.toEqual(first.jump)
})

test('a jump to a series that is not followed changes nothing', () => {
  const view: PageView = { filter: 'waiting', jump: null }

  expect(jumpTo(view, 999)).toBe(view)
})

test('without a followed series every count is 0', () => {
  expect(getFilterCounts([])).toEqual({ all: 0, attention: 0, downloading: 0, waiting: 0, upToDate: 0 })
})

const REFRESHED = Promise.resolve(NOTHING_LOADED)
const WAITING: WaitingJump = { seriesId: 101, refreshed: REFRESHED }

test('a mapper that closes after a result makes the jump wait, and the jump does not run yet', () => {
  const result = applyJumpEvent(null, { kind: 'mapperClosedByResult', seriesId: 101, refreshed: REFRESHED })

  expect(result).toEqual({ waiting: WAITING, jump: null })
  expect(result.waiting?.refreshed).toBe(REFRESHED)
})

test('the waiting jump runs one time, when the mapper has left the screen', () => {
  const left = applyJumpEvent(WAITING, { kind: 'mapperLeft' })

  expect(left).toEqual({ waiting: null, jump: WAITING })
  expect(left.jump?.refreshed).toBe(REFRESHED)
  expect(applyJumpEvent(left.waiting, { kind: 'mapperLeft' })).toEqual({ waiting: null, jump: null })
})

test('a mapper that leaves the screen without a result makes no jump', () => {
  expect(applyJumpEvent(null, { kind: 'mapperLeft' })).toEqual({ waiting: null, jump: null })
})

test('a mapper that opens while a jump waits drops the jump, so the next mapper that leaves makes no jump', () => {
  const opened = applyJumpEvent(WAITING, { kind: 'mapperOpened' })

  expect(opened).toEqual({ waiting: null, jump: null })
  expect(applyJumpEvent(opened.waiting, { kind: 'mapperLeft' }).jump).toBeNull()
})
