import { expect, test } from 'bun:test'
import { getRequestErrorSetting, getRequestErrorText } from './request-errors'

function readErrorText(status: number, bodyText: string): string {
  return getRequestErrorText({ status, bodyText })
}

test('a request without an answer gives the text that the service did not answer', () => {
  expect(getRequestErrorText(null)).toBe(
    'The service did not answer. Check that Ongoarr is running, then try again.',
  )
})

test('the error text of the service is printed unchanged', () => {
  expect(readErrorText(400, '{"error":"The field \\"text\\" of the request body is wrong."}')).toBe(
    'The field "text" of the request body is wrong.',
  )
})

test('an answer that is no JSON gives a text with the status', () => {
  expect(readErrorText(502, '<html><body>Bad Gateway</body></html>')).toBe('The service answered with status 502.')
})

test('an empty body gives a text with the status', () => {
  expect(readErrorText(500, '')).toBe('The service answered with status 500.')
})

test.each(['null', '[]', '{}', '{"error":null}', '{"error":""}', '{"error":["a","b"]}', '"error"'])(
  'the JSON body %s without an error text gives a text with the status',
  (bodyText) => {
    expect(readErrorText(404, bodyText)).toBe('The service answered with status 404.')
  },
)

test('an error body names the setting that the service refused', () => {
  expect(getRequestErrorSetting('{"error":"A wrong value.","setting":"SONARR_URL"}')).toBe('SONARR_URL')
})

test.each(['', '<html>', '{"error":"x"}', '{"setting":4}', 'null'])('the body "%s" names no setting', (bodyText) => {
  expect(getRequestErrorSetting(bodyText)).toBeNull()
})
