import { expect, test } from 'bun:test'
import { HTTPException } from 'hono/http-exception'
import { OwnerError, getErrorText, toErrorAnswer } from './errors'
import { toCallError } from './http'
import { formatLogLine } from './log'

const jackettApiKey = 'k9x2m4q8w1z7r5t3v6y0b8n4c2j1h5g3'
const secrets = ['3f9a1c0de5b84c7a9d2e6f1b0a4c8e77', 'correct horse & battery', jackettApiKey]

test('the stored text, the answer for the page and the log line of one error contain no secret value', () => {
  const error = new OwnerError(
    `The download of http://jackett:9117/dl/exampletracker/?jackett_apikey=${jackettApiKey}&path=aW52ZW50ZWQ failed: the tracker answered 404.`,
  )
  const cleanedText =
    'The download of http://jackett:9117/dl/exampletracker/?jackett_apikey=[secret]&path=aW52ZW50ZWQ failed: the tracker answered 404.'

  const storedText = getErrorText(error, secrets)
  const answer = toErrorAnswer(error, secrets)
  const logLine = formatLogLine(new Date('2026-03-01T18:30:00Z'), 'ERROR', 'The check of a source failed.', secrets, error)

  expect(storedText).toBe(cleanedText)
  expect(answer.body.error).toBe(cleanedText)
  expect(logLine).toStartWith(`2026-03-01T18:30:00+00:00 ERROR The check of a source failed.\nOwnerError: ${cleanedText}`)
  expect(logLine).not.toContain(jackettApiKey)
})

test('the log line of an error names the cause of the error', () => {
  // Drizzle 0.45 reports a failed statement in this form, with the SQLite error as the cause.
  const error = new Error("Failed to run the query 'INSERT INTO `sources`'", {
    cause: new Error('no such table: sources'),
  })

  const logLine = formatLogLine(new Date('2026-03-01T18:30:00Z'), 'ERROR', 'The migration failed.', secrets, error)

  expect(logLine).toStartWith(
    "2026-03-01T18:30:00+00:00 ERROR The migration failed.\nError: Failed to run the query 'INSERT INTO `sources`'",
  )
  expect(logLine).toContain('\nCaused by: Error: no such table: sources')
})

test('the text of an unexpected error contains no secret value', () => {
  const error = new TypeError(`Cannot read the answer of http://jackett:9117/api?apikey=${jackettApiKey}`)

  expect(toErrorAnswer(error, secrets).body.error).toBe(
    'Unexpected error: TypeError: Cannot read the answer of http://jackett:9117/api?apikey=[secret]',
  )
})

test('an error that is meant for the owner gives status 400 with one error text', () => {
  const answer = toErrorAnswer(new OwnerError('qBittorrent has no file list for this torrent. Preview it again.'), secrets)

  expect(answer).toEqual({
    status: 400,
    body: { error: 'qBittorrent has no file list for this torrent. Preview it again.' },
  })
})

test('a refused connection of an outgoing call gives status 400 with a text that names the service', () => {
  // Bun 1.4.3 reports a refused connection as a TypeError with this message, like a code defect.
  const refused = new TypeError('ECONNREFUSED: Unable to connect. Is the computer able to access the url?')

  const answer = toErrorAnswer(toCallError('Sonarr', refused, 300), secrets)

  expect(answer).toEqual({
    status: 400,
    body: {
      error:
        'Sonarr cannot be reached (ECONNREFUSED: Unable to connect. Is the computer able to access the url?). Check that Sonarr is running and that its address is correct.',
    },
  })
})

test('a timeout of an outgoing call gives status 400 with a text that names the service and the limit', () => {
  // Bun reports the end of AbortSignal.timeout as a DOMException with this name.
  const timeout = new DOMException('The operation timed out.', 'TimeoutError')

  const answer = toErrorAnswer(toCallError('qBittorrent', timeout, 60), secrets)

  expect(answer).toEqual({
    status: 400,
    body: {
      error: 'qBittorrent did not answer within 60 seconds. Check that qBittorrent is running, then try again.',
    },
  })
})

test('an error that reports an unknown id gives status 404 with its text', () => {
  const answer = toErrorAnswer(new OwnerError('The source 41 does not exist.', 404), secrets)

  expect(answer).toEqual({ status: 404, body: { error: 'The source 41 does not exist.' } })
})

test('a request body that is no valid JSON gives status 400', () => {
  // Hono's JSON validator throws this exception for a body that it cannot parse. No test calls a route.
  const malformedBody = new HTTPException(400, { message: 'Malformed JSON in request body' })

  const answer = toErrorAnswer(malformedBody, secrets)

  expect(answer).toEqual({ status: 400, body: { error: 'The request body is not valid JSON. Send a JSON object.' } })
})

test('a code defect gives status 500 with a text that starts with "Unexpected error"', () => {
  const answer = toErrorAnswer(new TypeError('undefined is not an object'), secrets)

  expect(answer).toEqual({ status: 500, body: { error: 'Unexpected error: TypeError: undefined is not an object' } })
})

test('a thrown value that is no error gives status 500', () => {
  const answer = toErrorAnswer('boom', secrets)

  expect(answer).toEqual({ status: 500, body: { error: 'Unexpected error: boom' } })
})
