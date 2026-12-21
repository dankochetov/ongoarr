import { afterEach, expect, test } from 'bun:test'
import { OwnerError } from './errors'
import { openTestDatabase } from './db.fixture'
import type { DrawCard } from './notification-card'
import { TelegramRefusal, createNotificationSender, getRequestAddress, loadLastNotificationError, postPhotoToTelegram, postToTelegram } from './notifications'
import type { NotificationData, PostMessage, PostPhoto, TelegramPhoto } from './notifications'

const TOKEN = '123456:invented-bot-token'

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

test('a photo goes to the bot address as a form with the card, the HTML caption and one button', async () => {
  const calls = stubFetch(() => Response.json({ ok: true, result: {} }))
  await postPhotoToTelegram({ token: TOKEN, chatId: '-1001234567890', photo: new Uint8Array([1, 2, 3]), caption: '<b>Hello</b>', buttonUrl: 'https://sync.example.test/library/series/101' })
  expect(calls[0]!.url).toBe(`https://api.telegram.org/bot${TOKEN}/sendPhoto`)
  const form = calls[0]!.init.body as FormData
  expect(form.get('chat_id')).toBe('-1001234567890')
  expect(form.get('caption')).toBe('<b>Hello</b>')
  expect(form.get('parse_mode')).toBe('HTML')
  const photo = form.get('photo') as File
  expect(photo.name).toBe('card.jpg')
  expect([...new Uint8Array(await photo.arrayBuffer())]).toEqual([1, 2, 3])
  expect(JSON.parse(String(form.get('reply_markup')))).toEqual({
    inline_keyboard: [[{ text: 'Open in Ongoarr', url: 'https://sync.example.test/library/series/101' }]],
  })
})

test('a photo without an address has no button, and a refusal gives the description of Telegram without the token', async () => {
  const calls = stubFetch(() => Response.json({ ok: false, description: `Bad Request: bot${TOKEN} cannot send` }, { status: 400 }))
  const message = await getFailure(() => postPhotoToTelegram({ token: TOKEN, chatId: '1', photo: new Uint8Array([1]), caption: 'x', buttonUrl: null }))
  expect((calls[0]!.init.body as FormData).has('reply_markup')).toBe(false)
  expect(message).toStartWith('Telegram refused the message: Bad Request:')
  expect(message).not.toContain(TOKEN)
})

const CONFIG = {
  telegramEnabled: true,
  telegramBotToken: TOKEN,
  telegramChatId: '-1001234567890',
  notifyNewContent: true,
  notifyFailedJobs: true,
  notifyNewCandidates: true,
  notifyStalledSeries: true,
  pageUrl: 'https://sync.example.test',
}

type DeliveryParts = {
  pageUrl?: string
  postPhoto?: PostPhoto
  drawCard?: DrawCard
  post?: PostMessage
  getLargePoster?: () => Promise<Uint8Array<ArrayBuffer> | null>
  getImage?: () => Promise<Uint8Array<ArrayBuffer> | null>
  imageDeadlineMs?: number
}

function createDeliveryCase(parts: DeliveryParts = {}) {
  const db = openTestDatabase()
  const photos: TelegramPhoto[] = []
  const texts: string[] = []
  const warnings: string[] = []
  const drawnWith: { poster: Uint8Array | null; backdrop: Uint8Array | null }[] = []
  const sender = createNotificationSender({
    db,
    getConfig: () => ({ ...CONFIG, pageUrl: parts.pageUrl ?? CONFIG.pageUrl }),
    getClients: () => ({
      sonarr: {
        getSeriesDetails: () => Promise.resolve({ title: 'Moonlit Harbor' } as never),
        getEpisodes: () => Promise.resolve([1, 2, 3].map((episodeNumber) => ({ id: episodeNumber, seasonNumber: 1, episodeNumber }) as never)),
        getLargePoster: parts.getLargePoster ?? (() => Promise.resolve(new Uint8Array([7]))),
        getImage: parts.getImage ?? (() => Promise.reject(new Error('Sonarr is not reachable.'))),
      },
      radarr: null,
    }),
    log: { info: () => {}, warning: (message) => warnings.push(message), error: () => {} },
    secrets: [TOKEN],
    now: () => new Date('2026-12-21T10:00:00Z'),
    post:
      parts.post ??
      ((message) => {
        texts.push(message.text)
        return Promise.resolve()
      }),
    postPhoto:
      parts.postPhoto ??
      ((photo) => {
        photos.push(photo)
        return Promise.resolve()
      }),
    drawCard:
      parts.drawCard ??
      ((_card, images) => {
        drawnWith.push(images)
        return Promise.resolve(new Uint8Array([9, 9]))
      }),
    ...(parts.imageDeadlineMs === undefined ? {} : { imageDeadlineMs: parts.imageDeadlineMs }),
  })
  return { db, sender, photos, texts, warnings, drawnWith }
}

const NEW_EPISODE: NotificationData = {
  kind: 'newContent',
  item: { kind: 'series', id: 101 },
  episodeIds: [2],
  codes: ['S01E02'],
  isReplacement: false,
}

const LINK = 'https://sync.example.test/library/series/101'
const CAPTION = '📺 <b>New episode: Moonlit Harbor</b>\n\nEpisode 2 of 3 · Season 1'

test('a notification goes out as a photo with the caption and the button, also when the backdrop is missing', async () => {
  const { sender, photos, texts, warnings, db } = createDeliveryCase()
  sender.send(NEW_EPISODE)
  await sender.whenIdle()
  expect(texts).toEqual([])
  expect(photos).toHaveLength(1)
  expect(photos[0]!.caption).toBe(CAPTION)
  expect(photos[0]!.buttonUrl).toBe(LINK)
  expect([...photos[0]!.photo]).toEqual([9, 9])
  expect(warnings.join('\n')).toContain('no backdrop')
  expect(loadLastNotificationError(db)).toBeNull()
})

test('a notification has no button without a page address', async () => {
  const { sender, photos } = createDeliveryCase({ pageUrl: '' })
  sender.send(NEW_EPISODE)
  await sender.whenIdle()
  expect(photos[0]!.buttonUrl).toBeNull()
})

test('the poster and the backdrop load at the same time, and a slow image is left out of the card', async () => {
  const started: string[] = []
  const { sender, drawnWith, warnings, photos } = createDeliveryCase({
    imageDeadlineMs: 20,
    getLargePoster: () => (started.push('poster'), new Promise(() => {})),
    getImage: () => (started.push('backdrop'), Promise.resolve(new Uint8Array([5]))),
  })
  sender.send(NEW_EPISODE)
  await sender.whenIdle()
  expect(started).toEqual(['poster', 'backdrop'])
  expect(drawnWith).toEqual([{ poster: null, backdrop: new Uint8Array([5]) }])
  expect(warnings.join('\n')).toContain('no poster')
  expect(photos).toHaveLength(1)
})

test('a card that cannot be drawn goes out as text, and the last error says so', async () => {
  const { sender, photos, texts, warnings, db } = createDeliveryCase({ drawCard: () => Promise.reject(new Error(`The drawing library did not load for bot${TOKEN}`)) })
  sender.send(NEW_EPISODE)
  await sender.whenIdle()
  expect(photos).toEqual([])
  expect(texts).toEqual([`📺 New episode: Moonlit Harbor\n\nEpisode 2 of 3 · Season 1\n${LINK}`])
  expect(warnings.some((warning) => warning.includes('goes out as text'))).toBe(true)
  const stored = loadLastNotificationError(db)!
  expect(stored.text).toBe('The card could not be drawn: Unexpected error: Error: The drawing library did not load for bot[secret]. The notification was sent as text.')
})

test('a refused photo is sent again without the button and with the link as the last line of the caption', async () => {
  const sent: TelegramPhoto[] = []
  const { sender, texts, db } = createDeliveryCase({
    postPhoto: (photo) => {
      sent.push(photo)
      return photo.buttonUrl === null ? Promise.resolve() : Promise.reject(new TelegramRefusal('Telegram refused the message: Bad Request: wrong HTTP URL.'))
    },
  })
  sender.send(NEW_EPISODE)
  await sender.whenIdle()
  expect(sent.map(({ buttonUrl }) => buttonUrl)).toEqual([LINK, null])
  expect(sent[1]!.caption).toBe(`${CAPTION}\n${LINK}`)
  expect(texts).toEqual([])
  expect(loadLastNotificationError(db)).toBeNull()
})

test('the caption with the link stays within the limit of 1024 characters', async () => {
  const sent: TelegramPhoto[] = []
  const { sender } = createDeliveryCase({
    postPhoto: (photo) => (sent.push(photo), photo.buttonUrl === null ? Promise.resolve() : Promise.reject(new TelegramRefusal('Telegram refused the message: Bad Request.'))),
  })
  sender.send({ kind: 'failedJobs', item: { kind: 'series', id: 101 }, codes: [], failedStep: 'import', failureText: 'x'.repeat(5000) })
  await sender.whenIdle()
  const parsed = sent[1]!.caption.replace(/<\/?b>/g, '')
  expect(parsed.length).toBeLessThanOrEqual(1024)
  expect(parsed.endsWith(`\n${LINK}`)).toBe(true)
})

test('a photo that is refused with and without the button goes out as text, and the last error says so', async () => {
  const { sender, photos, texts, db } = createDeliveryCase({
    postPhoto: () => Promise.reject(new TelegramRefusal('Telegram refused the message: Bad Request: PHOTO_INVALID_DIMENSIONS. Check the bot token and the chat id.')),
  })
  sender.send(NEW_EPISODE)
  await sender.whenIdle()
  expect(photos).toEqual([])
  expect(texts).toHaveLength(1)
  expect(loadLastNotificationError(db)!.text).toBe(
    'The card could not be sent, also without the button: Telegram refused the message: Bad Request: PHOTO_INVALID_DIMENSIONS. Check the bot token and the chat id. The notification was sent as text.',
  )
})

test('a text after a card problem does not clear an error, and a later photo clears it', async () => {
  let isDrawing = false
  const { sender, db } = createDeliveryCase({ drawCard: () => (isDrawing ? Promise.resolve(new Uint8Array([1])) : Promise.reject(new Error('No card.'))) })
  sender.send(NEW_EPISODE)
  await sender.whenIdle()
  expect(loadLastNotificationError(db)).not.toBeNull()
  isDrawing = true
  sender.send(NEW_EPISODE)
  await sender.whenIdle()
  expect(loadLastNotificationError(db)).toBeNull()
})

test.each([
  ['a timeout', new OwnerError('Telegram did not answer within 15 seconds.')],
  ['a network failure', new OwnerError('Telegram cannot be reached (fetch failed). Check the network of the server.')],
  ['an answer that is no JSON', new OwnerError('Telegram refused the message: status 502. Check the bot token and the chat id.')],
])('%s of the photo leads to the text and is not repeated as a photo', async (_name, failure) => {
  const attempts: (string | null)[] = []
  const { sender, texts, db } = createDeliveryCase({ postPhoto: (photo) => (attempts.push(photo.buttonUrl), Promise.reject(failure)) })
  sender.send(NEW_EPISODE)
  await sender.whenIdle()
  expect(attempts).toEqual([LINK])
  expect(texts).toEqual([`📺 New episode: Moonlit Harbor\n\nEpisode 2 of 3 · Season 1\n${LINK}`])
  expect(loadLastNotificationError(db)!.text).toBe(`The card could not be sent: ${failure.message} The notification was sent as text.`)
})

test('a real timeout of the photo call leads to the text', async () => {
  globalThis.fetch = (() => Promise.reject(new DOMException('The operation timed out.', 'TimeoutError'))) as unknown as typeof fetch
  const { sender, texts, db } = createDeliveryCase({ postPhoto: postPhotoToTelegram })
  sender.send(NEW_EPISODE)
  await sender.whenIdle()
  expect(texts).toHaveLength(1)
  expect(loadLastNotificationError(db)!.text).toBe('The card could not be sent: Telegram did not answer within 15 seconds. The notification was sent as text.')
})

test('a notification that fails as photo and as text stores the last error without the token', async () => {
  const { sender, db } = createDeliveryCase({
    drawCard: () => Promise.reject(new Error(`no card for bot${TOKEN}`)),
    post: ({ token }) => Promise.reject(new Error(`fetch failed for https://api.telegram.org/bot${token}/sendMessage`)),
  })
  sender.send(NEW_EPISODE)
  await sender.whenIdle()
  const stored = loadLastNotificationError(db)!
  expect(stored.text).toContain('[secret]')
  expect(JSON.stringify(stored)).not.toContain(TOKEN)
})

test('a failure text with a secret never reaches the caption', async () => {
  const { sender, photos } = createDeliveryCase()
  sender.send({ kind: 'failedJobs', item: { kind: 'series', id: 101 }, codes: ['S01E02'], failedStep: 'import', failureText: `Sonarr said no to ${TOKEN}` })
  await sender.whenIdle()
  expect(photos[0]!.caption).toContain('The import failed: Sonarr said no to [secret]')
  expect(photos[0]!.caption).not.toContain(TOKEN)
})
