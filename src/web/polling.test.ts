import { expect, test } from 'bun:test'
import { NOTHING_LOADED, applyResult, getNextRequestDelay } from './polling'
import { STATE_ANSWER } from './stories/state-fixture'

// The answer of the story data has one downloading job.
const ANSWER_WITHOUT_JOBS = { ...STATE_ANSWER, jobs: [] }

test('the next state request starts 15 seconds after an answer, and 5 seconds when a job downloads', () => {
  const withoutDownload = applyResult(NOTHING_LOADED, 1, { answer: ANSWER_WITHOUT_JOBS })
  const withDownload = applyResult(NOTHING_LOADED, 1, { answer: STATE_ANSWER })

  expect(getNextRequestDelay(withoutDownload, true)).toBe(15000)
  expect(getNextRequestDelay(withDownload, true)).toBe(5000)
})

test('the next state request starts 15 seconds after a failed request, also when a job downloads', () => {
  const failedFirst = applyResult(NOTHING_LOADED, 1, { errorText: 'The service did not answer.' })
  const loaded = applyResult(NOTHING_LOADED, 1, { answer: STATE_ANSWER })
  const failedLater = applyResult(loaded, 2, { errorText: 'The service did not answer.' })

  expect(getNextRequestDelay(failedFirst, true)).toBe(15000)
  expect(getNextRequestDelay(failedLater, true)).toBe(15000)
})

test('no request is planned while the tab is hidden', () => {
  const loaded = applyResult(NOTHING_LOADED, 1, { answer: STATE_ANSWER })

  expect(getNextRequestDelay(loaded, false)).toBeNull()
  expect(getNextRequestDelay(NOTHING_LOADED, false)).toBeNull()
})

test('an answer is applied with its request number', () => {
  expect(applyResult(NOTHING_LOADED, 1, { answer: STATE_ANSWER })).toEqual({
    answerNumber: 1,
    answer: STATE_ANSWER,
    resultNumber: 1,
    status: 'loaded',
    errorText: null,
  })
})

test('an answer of an older request does not replace the data of a newer answer', () => {
  const newer = applyResult(NOTHING_LOADED, 2, { answer: ANSWER_WITHOUT_JOBS })

  const afterOlderAnswer = applyResult(newer, 1, { answer: STATE_ANSWER })

  expect(afterOlderAnswer).toBe(newer)
  expect(afterOlderAnswer.answer).toBe(ANSWER_WITHOUT_JOBS)
})

test('a failed request keeps the last answer and stores its error text', () => {
  const loaded = applyResult(NOTHING_LOADED, 1, { answer: STATE_ANSWER })

  expect(applyResult(loaded, 2, { errorText: 'Sonarr answered 503 to series: ' })).toEqual({
    answerNumber: 1,
    answer: STATE_ANSWER,
    resultNumber: 2,
    status: 'failed',
    errorText: 'Sonarr answered 503 to series: ',
  })
})

test('a failure of an older request changes nothing after a newer answer', () => {
  const newer = applyResult(NOTHING_LOADED, 2, { answer: STATE_ANSWER })

  expect(applyResult(newer, 1, { errorText: 'The service did not answer.' })).toBe(newer)
})

test('an answer of an older request is applied after a newer failure, and the failure stays reported', () => {
  const failed = applyResult(NOTHING_LOADED, 2, { errorText: 'The service did not answer.' })

  expect(applyResult(failed, 1, { answer: STATE_ANSWER })).toEqual({
    answerNumber: 1,
    answer: STATE_ANSWER,
    resultNumber: 2,
    status: 'failed',
    errorText: 'The service did not answer.',
  })
})

test('an answer after a failed request clears the error text', () => {
  const failed = applyResult(NOTHING_LOADED, 1, { errorText: 'The service did not answer.' })

  expect(applyResult(failed, 2, { answer: STATE_ANSWER })).toEqual({
    answerNumber: 2,
    answer: STATE_ANSWER,
    resultNumber: 2,
    status: 'loaded',
    errorText: null,
  })
})
