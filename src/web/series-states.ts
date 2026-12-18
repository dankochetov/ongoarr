import { compareTitles } from '../shared/titles'
import type { FollowedSeries, Job } from './api'
import { isFailedJobThatNeedsAttention } from './failed-jobs'
import { getSeriesTitle } from './formats'
import type { PolledState } from './polling'

/** The states of a followed series, in the order of the card list. */
export const SERIES_STATES = ['attention', 'downloading', 'waiting', 'upToDate'] as const

export type SeriesState = (typeof SERIES_STATES)[number]
export type Filter = 'all' | SeriesState

/** The list holds the jobs of every series. The first match wins. */
export function getSeriesState(series: FollowedSeries, jobs: readonly Job[]): SeriesState {
  const seriesJobs = jobs.filter((job) => job.seriesId === series.seriesId)
  const needsAttention =
    series.isAllPaused ||
    series.isStalled ||
    series.failingSourceCount > 0 ||
    series.sources.some((source) => source.needsMappingCheck) ||
    seriesJobs.some(isFailedJobThatNeedsAttention)
  if (needsAttention) return 'attention'
  if (seriesJobs.some((job) => job.state === 'downloading')) return 'downloading'
  return series.missingCodes.length > 0 ? 'waiting' : 'upToDate'
}

export type SeriesWithState = {
  series: FollowedSeries
  state: SeriesState
  /** The jobs of the series that download. The card shows one download bar for each of them. */
  downloadingJobs: Job[]
  /** The failed jobs of the series that need attention. The card shows one banner for each of them. */
  failedJobs: Job[]
}

export function sortByState(followedSeries: readonly FollowedSeries[], jobs: readonly Job[]): SeriesWithState[] {
  return followedSeries
    .map((series) => {
      const seriesJobs = jobs.filter((job) => job.seriesId === series.seriesId)
      return {
        series,
        state: getSeriesState(series, jobs),
        downloadingJobs: seriesJobs.filter((job) => job.state === 'downloading'),
        failedJobs: seriesJobs.filter(isFailedJobThatNeedsAttention),
      }
    })
    .toSorted(
      (first, second) =>
        SERIES_STATES.indexOf(first.state) - SERIES_STATES.indexOf(second.state) ||
        compareTitles(getSeriesTitle(first.series.title), getSeriesTitle(second.series.title)),
    )
}

export function getFilterCounts(list: readonly SeriesWithState[]): Record<Filter, number> {
  const counts = { all: list.length, attention: 0, downloading: 0, waiting: 0, upToDate: 0 }
  for (const { state } of list) counts[state] += 1
  return counts
}

/** Each jump gets a new count, so a second jump to the same card is a new value. */
export type Jump = { seriesId: number; count: number }

/** The same for the card of a followed movie. */
export type MovieJump = { movieId: number; count: number }

export type PageView = { filter: Filter; jump: Jump | null }

/**
 * The view after a jump to the card of a series. A filter that hides the card changes to 'All series'.
 * A series that is not followed changes nothing.
 */
export function applyJump(
  view: PageView,
  followedSeries: readonly FollowedSeries[],
  jobs: readonly Job[],
  seriesId: number,
): PageView {
  const series = followedSeries.find((item) => item.seriesId === seriesId)
  if (series === undefined) return view
  const filter = view.filter === getSeriesState(series, jobs) ? view.filter : 'all'
  return { filter, jump: { seriesId, count: (view.jump?.count ?? 0) + 1 } }
}

/** A jump to a card after the result of the mapper. It waits for the state answer that holds the card. */
export type WaitingJump = { seriesId: number; refreshed: Promise<PolledState> }

export type JumpEvent =
  | { kind: 'mapperClosedByResult'; seriesId: number; refreshed: Promise<PolledState> }
  | { kind: 'mapperOpened' }
  | { kind: 'mapperLeft' }

/**
 * The page takes the focus only after the mapper has left the screen, so the jump waits for that. A mapper that
 * opens in the meantime covers the page again, so it drops the jump. Returns the jump that waits after the event
 * and the jump that must run now.
 */
export function applyJumpEvent(
  waiting: WaitingJump | null,
  event: JumpEvent,
): { waiting: WaitingJump | null; jump: WaitingJump | null } {
  if (event.kind === 'mapperClosedByResult') {
    return { waiting: { seriesId: event.seriesId, refreshed: event.refreshed }, jump: null }
  }
  if (event.kind === 'mapperOpened') return { waiting: null, jump: null }
  return { waiting: null, jump: waiting }
}
