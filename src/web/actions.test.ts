import { expect, test } from 'bun:test'
import {
  buildCheckNowToast,
  buildRetryToast,
  buildSourceCheckToast,
  createActionRunner,
  findRetryBusyJobId,
} from './actions'
import type { RequestResponse } from './request-errors'
import { createJob } from './stories/state-fixture'

type Response = RequestResponse<unknown>
type Sent = { resolve: (response: Response) => void; reject: () => void }

/** A runner whose effects are recorded, and requests that the test answers by hand. */
function createSetup() {
  const busyChanges: string[][] = []
  const errorTexts: string[] = []
  let endCount = 0
  const sent: Sent[] = []
  const runner = createActionRunner({
    onBusyChange: (busyKeys) => busyChanges.push([...busyKeys]),
    onError: (errorText) => errorTexts.push(errorText),
    onEnd: () => {
      endCount += 1
    },
  })
  const send = () =>
    new Promise<Response>((resolve, reject) => {
      sent.push({ resolve, reject: () => reject(new TypeError('Failed to fetch')) })
    })
  const answer = (index: number, status: number, bodyText = '{"ok":true}') =>
    sent[index]!.resolve({ status, json: async () => JSON.parse(bodyText), text: async () => bodyText })
  return { runner, send, sent, answer, busyChanges, errorTexts, getEndCount: () => endCount }
}

test('an action is busy from the start of its request to a good answer', async () => {
  const { runner, send, answer, busyChanges, errorTexts, getEndCount } = createSetup()

  const run = runner.run('move', 101, send)

  expect(busyChanges).toEqual([['move:101']])
  expect(getEndCount()).toBe(0)
  answer(0, 200, '{"ok":true}')
  expect(await run).toBe(true)
  expect(busyChanges).toEqual([['move:101'], []])
  expect(errorTexts).toEqual([])
})

test('an action is busy until a failed request ended, and its error text is reported one time', async () => {
  const { runner, send, answer, busyChanges, errorTexts } = createSetup()

  const run = runner.run('move', 101, send)
  answer(0, 400, '{"error":"Resume the source first."}')

  expect(await run).toBe(false)
  expect(busyChanges).toEqual([['move:101'], []])
  expect(errorTexts).toEqual(['Resume the source first.'])
})

test('an error answer without a text is reported with its status', async () => {
  const { runner, send, answer, errorTexts } = createSetup()

  const run = runner.run('move', 101, send)
  answer(0, 502, '<html>Bad Gateway</html>')
  await run

  expect(errorTexts).toEqual(['The service answered with status 502.'])
})

test('a request without an answer ends the busy state and is reported', async () => {
  const { runner, send, sent, busyChanges, errorTexts } = createSetup()

  const run = runner.run('pause', 7, send)
  sent[0]!.reject()

  expect(await run).toBe(false)
  expect(busyChanges).toEqual([['pause:7'], []])
  expect(errorTexts).toEqual(['The service did not answer. Check that Ongoarr is running, then try again.'])
})

test.each([
  ['a good answer', 200],
  ['an error answer', 500],
])('the state is requested one time after %s', async (_case, status) => {
  const { runner, send, answer, getEndCount } = createSetup()

  const run = runner.run('move', 101, send)
  answer(0, status)
  await run

  expect(getEndCount()).toBe(1)
})

test('the state is requested after a request without an answer', async () => {
  const { runner, send, sent, getEndCount } = createSetup()

  const run = runner.run('move', 101, send)
  sent[0]!.reject()
  await run

  expect(getEndCount()).toBe(1)
})

test('a second activation during the request sends nothing', async () => {
  const { runner, send, sent, answer, busyChanges, getEndCount } = createSetup()

  const first = runner.run('move', 101, send)
  const second = runner.run('move', 101, send)

  expect(await second).toBe(false)
  expect(sent).toHaveLength(1)
  answer(0, 200)
  await first
  expect(busyChanges).toEqual([['move:101'], []])
  expect(getEndCount()).toBe(1)
})

test('the busy state belongs to one action on one target', async () => {
  const { runner, send, sent, answer, busyChanges } = createSetup()

  const move = runner.run('move', 101, send)
  const moveOfOtherSource = runner.run('move', 202, send)
  const pause = runner.run('pause', 101, send)

  expect(sent).toHaveLength(3)
  expect(busyChanges.at(-1)).toEqual(['move:101', 'move:202', 'pause:101'])
  answer(1, 200)
  await moveOfOtherSource
  expect(busyChanges.at(-1)).toEqual(['move:101', 'pause:101'])
  answer(0, 200)
  answer(2, 200)
  await Promise.all([move, pause])
  expect(busyChanges.at(-1)).toEqual([])
})

test('an action can run again after its request ended', async () => {
  const { runner, send, sent, answer } = createSetup()

  const first = runner.run('move', 101, send)
  answer(0, 500)
  await first
  const second = runner.run('move', 101, send)
  answer(1, 200)

  expect(await second).toBe(true)
  expect(sent).toHaveLength(2)
})

test('only the answer of an accepted request is given to the action', async () => {
  const { runner, send, answer } = createSetup()
  const answers: unknown[] = []

  const accepted = runner.run('check', 1, send, (body) => answers.push(body))
  answer(0, 200, '{"results":[]}')
  await accepted
  const refused = runner.run('check', 2, send, (body) => answers.push(body))
  answer(1, 400, '{"error":"The source does not exist."}')
  await refused

  expect(answers).toEqual([{ results: [] }])
})

const ERROR_TEXT = 'Jackett found no release for the topic exampletracker:640001.'

test('the toast of a good check of one source says that the source was checked', () => {
  expect(buildSourceCheckToast({ sourceId: 1, outcome: 'checked' })).toEqual({
    message: 'Checked the source.',
    tone: 'good',
    icon: 'check',
  })
})

test('the toast of a failed check of one source gives the error text in the bad tone', () => {
  expect(buildSourceCheckToast({ sourceId: 1, outcome: 'failed', error: ERROR_TEXT })).toEqual({
    message: `The check failed. ${ERROR_TEXT}`,
    tone: 'bad',
    icon: 'alert',
  })
})

test('the toast of a check of one source that started a job adds a sentence about the download', () => {
  expect(buildSourceCheckToast({ sourceId: 1, outcome: 'startedJob', jobId: 12 })).toEqual({
    message: 'Checked the source. A download started.',
    tone: 'good',
    icon: 'check',
  })
})

test.each([
  [1, 'Moonlit Harbor: checked 1 source.'],
  [2, 'Moonlit Harbor: checked 2 sources.'],
  // A series whose sources were all removed or paused during the request.
  [0, 'Moonlit Harbor: checked 0 sources.'],
])("the toast of 'Check now' with %p good checks says %p in the good tone", (count, message) => {
  const results = Array.from({ length: count }, (_, index) => ({ sourceId: index + 1, outcome: 'checked' as const }))

  expect(buildCheckNowToast('Moonlit Harbor', results)).toEqual({ message, tone: 'good', icon: 'check' })
})

test("the toast of 'Check now' counts the failed checks in the bad tone and reports no success", () => {
  const results = [
    { sourceId: 1, outcome: 'failed' as const, error: ERROR_TEXT },
    { sourceId: 2, outcome: 'checked' as const },
    { sourceId: 3, outcome: 'failed' as const, error: ERROR_TEXT },
  ]

  expect(buildCheckNowToast('Moonlit Harbor', results)).toEqual({
    message: 'Moonlit Harbor: 2 of 3 checks failed.',
    tone: 'bad',
    icon: 'alert',
  })
})

test("the toast of 'Check now' adds the sentence about the download when a check started a job", () => {
  const startedJob = { sourceId: 2, outcome: 'startedJob' as const, jobId: 12 }
  const failed = { sourceId: 1, outcome: 'failed' as const, error: ERROR_TEXT }

  expect(buildCheckNowToast('Moonlit Harbor', [{ sourceId: 1, outcome: 'checked' }, startedJob]).message).toBe(
    'Moonlit Harbor: checked 2 sources. A download started.',
  )
  expect(buildCheckNowToast('Moonlit Harbor', [failed, startedJob])).toEqual({
    message: 'Moonlit Harbor: 1 of 2 checks failed. A download started.',
    tone: 'bad',
    icon: 'alert',
  })
})

test("the toast of 'Check now' for a series without a title names an unknown series", () => {
  expect(buildCheckNowToast(null, [{ sourceId: 1, outcome: 'checked' }]).message).toBe(
    'Unknown series: checked 1 source.',
  )
})

test('the toast of a retry says what runs again, in the neutral tone with the refresh icon', () => {
  const downloadJob = createJob({ state: 'failed', failedStep: 'download' })
  const importJob = createJob({ state: 'failed', failedStep: 'import' })

  expect(buildRetryToast(downloadJob)).toEqual({
    message: 'The download starts again.',
    tone: 'neutral',
    icon: 'refresh',
  })
  expect(buildRetryToast(importJob)).toEqual({
    message: 'The import runs again when the download is complete.',
    tone: 'neutral',
    icon: 'refresh',
  })
})

test('the job whose retry runs is found by the busy key of the retry', () => {
  const jobs = [createJob({ id: 7 }), createJob({ id: 6 }), createJob({ id: 5 })]

  expect(findRetryBusyJobId(jobs, new Set(['retry:6', 'check:7']))).toBe(6)
  expect(findRetryBusyJobId(jobs, new Set(['pause:5', 'retry:99']))).toBeNull()
  expect(findRetryBusyJobId(jobs, new Set())).toBeNull()
})
