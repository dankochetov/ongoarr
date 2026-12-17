import { afterEach, expect, test } from 'bun:test'
import { OwnerError } from './errors'
import { buildNotificationText, getRequestAddress, postToTelegram } from './notifications'
import type { FailedJobNotification, NewCandidatesNotification, StalledSeriesNotification } from './notifications'

const TOKEN = '123456:invented-bot-token'
const LINK = 'https://sync.example.test/library/series/101'

const FAILED_NOTIFICATION: FailedJobNotification = {
  kind: 'failedJobs',
  item: { kind: 'series', id: 101 },
  codes: [],
  failedStep: 'import',
  failureText: 'Sonarr rejected the file.',
  releaseName: 'Series S02 1080p',
}

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

function stubFetch(answer: () => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = []
  globalThis.fetch = ((url: string, init: RequestInit) => {
    calls.push({ url, init })
    return Promise.resolve(answer())
  }) as unknown as typeof fetch
  return calls
}

async function getFailure(send: () => Promise<void>): Promise<string> {
  const error = await send().then(
    () => null,
    (reason: unknown) => reason,
  )
  expect(error).toBeInstanceOf(OwnerError)
  return (error as OwnerError).message
}

test('a message goes to the bot address as JSON with the chat id, the plain text and no link preview', async () => {
  const calls = stubFetch(() => Response.json({ ok: true, result: {} }))

  await postToTelegram({ token: TOKEN, chatId: '-1001234567890', text: 'Hello' })

  expect(calls).toHaveLength(1)
  expect(calls[0]!.url).toBe(`https://api.telegram.org/bot${TOKEN}/sendMessage`)
  expect(calls[0]!.init.method).toBe('POST')
  expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
    chat_id: '-1001234567890',
    text: 'Hello',
    link_preview_options: { is_disabled: true },
  })
  expect(calls[0]!.init.signal).toBeDefined()
})

test.each([
  [401, 'Unauthorized'],
  [400, 'Bad Request: chat not found'],
  [403, 'Forbidden: bot was blocked by the user'],
])('an answer with the status %i gives the description of Telegram', async (status, description) => {
  stubFetch(() => Response.json({ ok: false, error_code: status, description }, { status }))

  const message = await getFailure(() => postToTelegram({ token: TOKEN, chatId: '1', text: 'Hello' }))

  expect(message).toBe(`Telegram refused the message: ${description}. Check the bot token and the chat id.`)
})

test('an answer that is no JSON names the status', async () => {
  stubFetch(() => new Response('<html>Bad gateway</html>', { status: 502 }))

  expect(await getFailure(() => postToTelegram({ token: TOKEN, chatId: '1', text: 'Hello' }))).toContain('status 502')
})

test('no error text holds the token, also when the answer or the fetch error quotes the address', async () => {
  stubFetch(() => Response.json({ ok: false, description: `Not Found: /bot${TOKEN}/sendMessage` }, { status: 404 }))
  const fromAnswer = await getFailure(() => postToTelegram({ token: TOKEN, chatId: '1', text: 'Hello' }))
  globalThis.fetch = (() => Promise.reject(new TypeError(`Unable to connect to https://api.telegram.org/bot${encodeURIComponent(TOKEN)}/sendMessage`))) as unknown as typeof fetch
  const fromFetch = await getFailure(() => postToTelegram({ token: TOKEN, chatId: '1', text: 'Hello' }))

  for (const message of [fromAnswer, fromFetch]) {
    expect(message).not.toContain(TOKEN)
    expect(message).not.toContain(encodeURIComponent(TOKEN))
    expect(message).toContain('[secret]')
  }
})

test('a call that takes too long fails with the limit in seconds', async () => {
  globalThis.fetch = (() => Promise.reject(new DOMException('The operation timed out.', 'TimeoutError'))) as unknown as typeof fetch

  expect(await getFailure(() => postToTelegram({ token: TOKEN, chatId: '1', text: 'Hello' }))).toBe('Telegram did not answer within 15 seconds.')
})

test('a long failure text is cut so that the whole message has at most 4096 characters, and the link stays whole', () => {
  const text = buildNotificationText({ ...FAILED_NOTIFICATION, failureText: 'x'.repeat(10_000) }, { title: 'Moonlit Harbor', codeText: 'S02E03' }, LINK)

  expect(text.length).toBeLessThanOrEqual(4096)
  expect(text.endsWith(`Release: Series S02 1080p\n${LINK}`)).toBe(true)
  expect(text).toContain('The import failed: xxx')
})

test('the release name is cut after the failure text, and the link stays whole', () => {
  const text = buildNotificationText(
    { ...FAILED_NOTIFICATION, failureText: 'x'.repeat(10_000), releaseName: 'r'.repeat(10_000) },
    { title: 'Moonlit Harbor', codeText: 'S02E03' },
    LINK,
  )

  expect(text.length).toBeLessThanOrEqual(4096)
  expect(text.endsWith(`\n${LINK}`)).toBe(true)
  expect(text).toContain('Failed job: Moonlit Harbor - S02E03')
})

test('a cut never leaves half of a character', () => {
  const text = buildNotificationText({ ...FAILED_NOTIFICATION, failureText: '😀'.repeat(5000) }, { title: null, codeText: null }, null)

  expect(text.length).toBeLessThanOrEqual(4096)
  expect(text).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/)
})

test.each([
  ['a plain host', {}, 'http://localhost:8080/api/settings', 'http://localhost:8080'],
  ['the host header', { host: 'ongoarr.example.test' }, 'http://localhost/api/settings', 'http://ongoarr.example.test'],
  [
    'the headers of the proxy before the host header',
    { host: 'ongoarr:8080', 'x-forwarded-proto': 'https', 'x-forwarded-host': 'sync.example.test' },
    'http://ongoarr:8080/api/settings',
    'https://sync.example.test',
  ],
  ['the first value of a list', { 'x-forwarded-proto': 'https, http', 'x-forwarded-host': 'sync.example.test, internal' }, 'http://x/', 'https://sync.example.test'],
] as const)('the address of a request comes from %s', (_name, headers, url, expected) => {
  expect(getRequestAddress(new Headers(headers), url)).toBe(expected)
})

test.each([
  ['a protocol that is no web protocol', { 'x-forwarded-proto': 'javascript', 'x-forwarded-host': 'a.test' }],
  ['a host with a path', { 'x-forwarded-host': 'evil.test/path' }],
  ['a host with user data', { 'x-forwarded-host': 'user@evil.test' }],
  ['a host with a space', { 'x-forwarded-host': 'evil test' }],
])('the address of a request is ignored for %s', (_name, headers) => {
  expect(getRequestAddress(new Headers(headers), 'http://localhost/api/settings')).toBeNull()
})

const CANDIDATES_NOTIFICATION: NewCandidatesNotification = { kind: 'newCandidates', item: { kind: 'series', id: 101 }, count: 1, names: [] }

test.each([
  [1, 'New candidate: 1'],
  [5, 'New candidates: 5'],
])('a message for %i new candidates says how many there are', (count, line) => {
  const text = buildNotificationText({ ...CANDIDATES_NOTIFICATION, count }, { title: 'Moonlit Harbor', codeText: null }, LINK)

  expect(text).toBe(`Moonlit Harbor\n${line}\n${LINK}`)
})

test('names that are cut keep the link whole and the count of the rest', () => {
  const names = ['a', 'b', 'c'].map((letter) => letter.repeat(3000))

  const text = buildNotificationText({ ...CANDIDATES_NOTIFICATION, count: 5, names }, { title: 'Moonlit Harbor', codeText: null }, LINK)

  expect(text.length).toBeLessThanOrEqual(4096)
  expect(text.endsWith(`and 2 more\n${LINK}`)).toBe(true)
  expect(text).toContain('- aaa')
  expect(text).toContain('Moonlit Harbor\nNew candidates: 5')
})

const STALLED_NOTIFICATION: StalledSeriesNotification = { kind: 'stalledSeries', item: { kind: 'series', id: 101 }, codes: ['S02E05', 'S02E06'], hasSources: true }

test('a stalled series with sources says that no source changed, and a series without sources says so', () => {
  const details = { title: 'Moonlit Harbor', codeText: null }

  expect(buildNotificationText(STALLED_NOTIFICATION, details, LINK)).toBe(
    `Stalled series: Moonlit Harbor\nThe series is stalled: an episode that aired more than three days ago is missing, and no source changed in that time.\nMissing: S02E05, S02E06\n${LINK}`,
  )
  expect(buildNotificationText({ ...STALLED_NOTIFICATION, codes: [], hasSources: false }, details, null)).toBe(
    'Stalled series: Moonlit Harbor\nThe series is stalled: an episode that aired more than three days ago is missing, and the series has no sources.',
  )
})
