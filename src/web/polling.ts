import type { StateAnswer } from './api'
import type { RequestResult } from './request-errors'

const DELAY_MILLISECONDS = 15000
const DELAY_WHILE_DOWNLOADING_MILLISECONDS = 5000

export type PolledState = {
  /** The number of the request whose answer was applied last. Every state request gets a rising number. */
  answerNumber: number
  /** The last state answer. A failed request keeps it. */
  answer: StateAnswer | null
  /** The number of the newest request that ended. The status and the error text come from that request. */
  resultNumber: number
  status: 'loading' | 'loaded' | 'failed'
  errorText: string | null
}

export const NOTHING_LOADED: PolledState = {
  answerNumber: 0,
  answer: null,
  resultNumber: 0,
  status: 'loading',
  errorText: null,
}

/**
 * An answer is applied only when its request is newer than the request of the answer that was applied last.
 * A poll request can still run while the refresh after an action already got its answer.
 * The status follows the newest request that ended, so a late answer of an older request does not hide a failure.
 */
export function applyResult(
  state: PolledState,
  requestNumber: number,
  result: RequestResult<StateAnswer>,
): PolledState {
  const isNewestResult = requestNumber > state.resultNumber
  const hasNewerAnswer = 'answer' in result && requestNumber > state.answerNumber
  if (!isNewestResult && !hasNewerAnswer) return state
  const newest = isNewestResult
    ? {
        resultNumber: requestNumber,
        status: 'answer' in result ? ('loaded' as const) : ('failed' as const),
        errorText: 'answer' in result ? null : result.errorText,
      }
    : { resultNumber: state.resultNumber, status: state.status, errorText: state.errorText }
  return {
    answerNumber: hasNewerAnswer ? requestNumber : state.answerNumber,
    answer: hasNewerAnswer ? result.answer : state.answer,
    ...newest,
  }
}

/**
 * The time from the end of a state request to the start of the next one: 15 seconds, or 5 seconds while
 * the applied answer has a downloading job. After a failed request it is 15 seconds. A hidden tab plans no request.
 */
export function getNextRequestDelay(state: PolledState, isTabVisible: boolean): number | null {
  if (!isTabVisible) return null
  const hasDownloadingJob = state.answer?.jobs.some((job) => job.state === 'downloading') ?? false
  return state.status === 'loaded' && hasDownloadingJob ? DELAY_WHILE_DOWNLOADING_MILLISECONDS : DELAY_MILLISECONDS
}
