import { eq } from 'drizzle-orm'
import { getMovieDetailPath, getSeriesDetailPath } from '../shared/detail-paths'
import type { ConnectionTestResult } from '../shared/settings'
import type { DrawCard } from './notification-card'
import { buildCaptionHtml, buildNotificationContent, buildPlainText, escapeHtml } from './notification-content'
import type { NotificationFacts } from './notification-content'
import { getNotificationProblem } from './config'
import type { Config } from './config'
import type { Db } from './db'
import { OwnerError, getErrorText } from './errors'
import type { Log } from './log'
import type { RadarrClient } from './radarr'
import { settings } from './schema'
import type { Job } from './schema'
import { removeSecrets } from './secrets'
import type { SonarrClient } from './sonarr'
import { toStoredTime } from './time'

const TELEGRAM_DEADLINE_SECONDS = 15
const IMAGE_DEADLINE_SECONDS = 10
const LAST_ERROR_KEY = 'last_notification_error'
const PAGE_ADDRESS_KEY = 'last_page_address'

export type NotifiedItem = { kind: 'series'; id: number } | { kind: 'movie'; id: number }

export type NewContentNotification = {
  kind: 'newContent'
  item: NotifiedItem
  episodeIds: number[]
  /** The codes of the files of the job. They stand in when the episodes cannot be read. */
  codes: string[]
  isReplacement: boolean
}

export type FailedJobNotification = {
  kind: 'failedJobs'
  item: NotifiedItem
  codes: string[]
  failedStep: NonNullable<Job['failedStep']>
  failureText: string
}

export type NewCandidatesNotification = {
  kind: 'newCandidates'
  item: NotifiedItem
  count: number
}

export type StalledSeriesNotification = {
  kind: 'stalledSeries'
  item: NotifiedItem
  codes: string[]
  hasSources: boolean
}

export type NotificationData = NewContentNotification | FailedJobNotification | NewCandidatesNotification | StalledSeriesNotification

export type TelegramMessage = { token: string; chatId: string; text: string }

/** The card as JPEG bytes and the HTML caption. The button opens the page of the item, and it is left out without an address. */
export type TelegramPhoto = { token: string; chatId: string; photo: Uint8Array; caption: string; buttonUrl: string | null }

/** Telegram answered and refused the message. After a timeout or a network failure it is unknown whether the message arrived. */
export class TelegramRefusal extends OwnerError {}

/** Sends one message. It throws an OwnerError without the token when the message does not arrive. A refusal is a TelegramRefusal. */
export type PostMessage = (message: TelegramMessage) => Promise<void>

/** Sends one photo message. It throws like PostMessage. */
export type PostPhoto = (photo: TelegramPhoto) => Promise<void>

function parseAnswer(body: string): { ok?: unknown; description?: unknown } | null {
  try {
    return JSON.parse(body) as { ok?: unknown; description?: unknown } | null
  } catch {
    return null
  }
}

async function callTelegram(token: string, method: string, init: RequestInit): Promise<void> {
  const url = `https://api.telegram.org/bot${token}/${method}`
  let status: number
  let body: string
  try {
    const response = await fetch(url, { ...init, method: 'POST', signal: AbortSignal.timeout(TELEGRAM_DEADLINE_SECONDS * 1000) })
    status = response.status
    body = await response.text()
  } catch (error) {
    // The address holds the token, and an error can quote the address.
    const reason =
      error instanceof DOMException && error.name === 'TimeoutError'
        ? `Telegram did not answer within ${TELEGRAM_DEADLINE_SECONDS} seconds.`
        : `Telegram cannot be reached (${error instanceof Error ? error.message : String(error)}). Check the network of the server.`
    throw new OwnerError(removeSecrets(reason, [token]))
  }
  const answer = parseAnswer(body)
  if (answer?.ok === true) return
  const reason = typeof answer?.description === 'string' ? answer.description : `status ${status}`
  const text = removeSecrets(`Telegram refused the message: ${reason}. Check the bot token and the chat id.`, [token])
  throw answer?.ok === false ? new TelegramRefusal(text) : new OwnerError(text)
}

export function postToTelegram({ token, chatId, text }: TelegramMessage): Promise<void> {
  return callTelegram(token, 'sendMessage', {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text, link_preview_options: { is_disabled: true } }),
  })
}

export function postPhotoToTelegram({ token, chatId, photo, caption, buttonUrl }: TelegramPhoto): Promise<void> {
  const form = new FormData()
  form.append('chat_id', chatId)
  form.append('photo', new Blob([photo as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }), 'card.jpg')
  form.append('caption', caption)
  form.append('parse_mode', 'HTML')
  if (buttonUrl !== null) form.append('reply_markup', JSON.stringify({ inline_keyboard: [[{ text: 'Open in Ongoarr', url: buttonUrl }]] }))
  return callTelegram(token, 'sendPhoto', { body: form })
}

function getItemPath(item: NotifiedItem): string {
  return item.kind === 'series' ? getSeriesDetailPath(item.id) : getMovieDetailPath(item.id)
}

function readRow(db: Db, key: string): string | null {
  return db.select().from(settings).where(eq(settings.key, key)).get()?.value ?? null
}

function writeRow(db: Db, key: string, value: string) {
  db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run()
}

export function loadLastNotificationError(db: Db): { text: string; at: string } | null {
  const stored = readRow(db, LAST_ERROR_KEY)
  if (stored === null) return null
  try {
    const { text, at } = JSON.parse(stored) as { text: string; at: string }
    return { text, at }
  } catch {
    return null
  }
}

function clearLastNotificationError(db: Db) {
  db.delete(settings).where(eq(settings.key, LAST_ERROR_KEY)).run()
}

export function loadPageAddress(db: Db): string | null {
  return readRow(db, PAGE_ADDRESS_KEY)
}

export function savePageAddress(db: Db, address: string) {
  if (readRow(db, PAGE_ADDRESS_KEY) !== address) writeRow(db, PAGE_ADDRESS_KEY, address)
}

/** The request of the typed client of the page has no Origin header, so the headers of the proxy and the Host header decide. */
export function getRequestAddress(headers: { get: (name: string) => string | null }, url: string): string | null {
  const first = (value: string | null) => value?.split(',')[0]?.trim() || null
  const protocol = first(headers.get('x-forwarded-proto')) ?? new URL(url).protocol.slice(0, -1)
  const host = first(headers.get('x-forwarded-host')) ?? first(headers.get('host')) ?? new URL(url).host
  if (protocol !== 'http' && protocol !== 'https') return null
  if (!/^[^\s/@?#\\]+$/.test(host)) return null
  try {
    const address = new URL(`${protocol}://${host}`)
    return address.hostname === '' ? null : address.origin
  } catch {
    return null
  }
}

type NotificationConfig = Pick<
  Config,
  | 'telegramEnabled'
  | 'telegramBotToken'
  | 'telegramChatId'
  | 'notifyNewContent'
  | 'notifyFailedJobs'
  | 'notifyNewCandidates'
  | 'notifyStalledSeries'
  | 'pageUrl'
>

type SenderParts = {
  db: Db
  /** Read at each check, so that a save reaches a message that waits. */
  getConfig: () => NotificationConfig
  getClients: () => {
    sonarr: Pick<SonarrClient, 'getSeriesDetails' | 'getEpisodes' | 'getLargePoster' | 'getImage'>
    radarr: Pick<RadarrClient, 'getMovie' | 'getLargePoster' | 'getImage'> | null
  }
  log: Log
  /** No sent text and no stored error may hold one of these texts. The token of every config is one of them. */
  secrets: readonly string[]
  now: () => Date
  post: PostMessage
  postPhoto: PostPhoto
  drawCard: DrawCard
  /** The time that a poster or a backdrop may take. A slower image is left out of the card. */
  imageDeadlineMs?: number
}

function isNotificationOn(config: NotificationConfig, notification: NotificationData): boolean {
  if (!config.telegramEnabled || getNotificationProblem(config) !== null) return false
  if (notification.kind === 'newContent') return config.notifyNewContent
  if (notification.kind === 'failedJobs') return config.notifyFailedJobs
  return notification.kind === 'newCandidates' ? config.notifyNewCandidates : config.notifyStalledSeries
}

/**
 * One queue for the life of the process. The switches are checked when a call arrives and again when the message goes
 * out. A failure goes to the log and is stored as the last error, and the message is lost.
 */
export function createNotificationSender(parts: SenderParts) {
  const { db, getConfig, getClients, log, secrets, now, post, postPhoto, drawCard, imageDeadlineMs = IMAGE_DEADLINE_SECONDS * 1000 } = parts
  let tail: Promise<void> = Promise.resolve()

  async function attempt<Result>(what: string, read: () => Promise<Result>): Promise<Result | null> {
    try {
      return await read()
    } catch (error) {
      log.warning(`The notification has no ${what}: ${getErrorText(error, secrets)}`)
      return null
    }
  }

  async function readFacts(notification: NotificationData): Promise<NotificationFacts> {
    const { item } = notification
    const { sonarr, radarr } = getClients()
    if (item.kind === 'movie') {
      const movie = radarr === null ? null : await attempt('title', () => radarr.getMovie(item.id))
      return { title: movie?.title ?? null, episodes: null }
    }
    const title = (await attempt('title', () => sonarr.getSeriesDetails(item.id)))?.title ?? null
    if (notification.kind !== 'newContent') return { title, episodes: null }
    const all = await attempt('episode list', () => sonarr.getEpisodes(item.id))
    if (all === null) return { title, episodes: null }
    const seasonTotals = new Map<number, number>()
    for (const { seasonNumber } of all) seasonTotals.set(seasonNumber, (seasonTotals.get(seasonNumber) ?? 0) + 1)
    return { title, episodes: { listed: all.filter((episode) => notification.episodeIds.includes(episode.id)), seasonTotals } }
  }

  async function readImage(what: string, read: () => Promise<Uint8Array | null>): Promise<Uint8Array | null> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<null>((resolve) => {
      timer = setTimeout(() => {
        log.warning(`The notification has no ${what}: the library did not answer within ${imageDeadlineMs / 1000} seconds.`)
        resolve(null)
      }, imageDeadlineMs)
    })
    try {
      return await Promise.race([attempt(what, read), late])
    } finally {
      clearTimeout(timer)
    }
  }

  async function readImages(item: NotifiedItem) {
    const { sonarr, radarr } = getClients()
    const library = item.kind === 'series' ? sonarr : radarr
    if (library === null) return { poster: null, backdrop: null }
    const [poster, backdrop] = await Promise.all([
      readImage('poster', () => library.getLargePoster(item.id)),
      readImage('backdrop', () => library.getImage(item.id, 'backdrop')),
    ])
    return { poster, backdrop }
  }

  function storeError(text: string) {
    try {
      writeRow(db, LAST_ERROR_KEY, JSON.stringify({ text, at: toStoredTime(now()) }))
    } catch (storeError) {
      log.error(`The error of the notification was not stored. ${getErrorText(storeError, [getConfig().telegramBotToken, ...secrets])}`)
    }
  }

  async function deliver(notification: NotificationData) {
    try {
      const facts = await readFacts(notification)
      const config = getConfig()
      if (!isNotificationOn(config, notification)) return
      const hidden: NotificationData =
        notification.kind === 'failedJobs' ? { ...notification, failureText: removeSecrets(notification.failureText, secrets) } : notification
      const shownFacts = { ...facts, title: facts.title === null ? null : removeSecrets(facts.title, secrets) }
      const base = config.pageUrl || loadPageAddress(db)
      const link = base === null ? null : `${base}${getItemPath(notification.item)}`
      const content = buildNotificationContent(hidden, shownFacts)
      const target = { token: config.telegramBotToken, chatId: config.telegramChatId }
      const describe = (error: unknown) => {
        const text = getErrorText(error, [target.token, ...secrets])
        return text.endsWith('.') ? text : `${text}.`
      }
      let cardProblem: string | null = null
      let photo: Uint8Array | null = null
      try {
        photo = await drawCard(content.card, await readImages(notification.item))
      } catch (error) {
        cardProblem = `The card could not be drawn: ${describe(error)}`
      }
      let isPhotoSent = false
      if (photo !== null) {
        // Any failure of the photo leads to the text, so a photo that arrived before a timeout can be followed by one text.
        try {
          await postPhoto({ ...target, photo, caption: buildCaptionHtml(content.caption), buttonUrl: link })
          isPhotoSent = true
        } catch (error) {
          cardProblem = `The card could not be sent: ${describe(error)}`
          // A refusal can come from the address of the button. After another failure a second photo could arrive twice.
          if (error instanceof TelegramRefusal && link !== null) {
            try {
              const withLink = buildNotificationContent(hidden, shownFacts, link.length + 1)
              await postPhoto({ ...target, photo, caption: `${buildCaptionHtml(withLink.caption)}\n${escapeHtml(link)}`, buttonUrl: null })
              isPhotoSent = true
            } catch (retryError) {
              cardProblem = `The card could not be sent, also without the button: ${describe(retryError)}`
            }
          }
        }
      }
      if (isPhotoSent) {
        clearLastNotificationError(db)
        return
      }
      log.warning(`The card was not sent, so the notification goes out as text. ${cardProblem}`)
      await post({ ...target, text: buildPlainText(content.caption, link) })
      storeError(`${cardProblem} The notification was sent as text.`)
    } catch (error) {
      const text = getErrorText(error, [getConfig().telegramBotToken, ...secrets])
      log.error(`A notification was not sent. ${text}`)
      storeError(text)
    }
  }

  return {
    send(notification: NotificationData) {
      if (isNotificationOn(getConfig(), notification)) tail = tail.then(() => deliver(notification))
    },
    whenIdle: () => tail,
  }
}

export type NotificationSender = ReturnType<typeof createNotificationSender>

/** Sends the test message also while the main switch is off. A failure is only the answer of the test. */
export async function sendTestMessage(
  config: Pick<Config, 'telegramBotToken' | 'telegramChatId'>,
  parts: Pick<SenderParts, 'db' | 'secrets' | 'post'>,
): Promise<ConnectionTestResult> {
  const failed = (message: string): ConnectionTestResult => ({ service: 'notifications', isPassed: false, message })
  if (config.telegramBotToken === '') return failed('The bot token is not set. Type it, then test again.')
  if (config.telegramChatId === '') return failed('The chat id is not set. Type it, then test again.')
  try {
    await parts.post({ token: config.telegramBotToken, chatId: config.telegramChatId, text: 'This is a test message. The bot token and the chat id work.' })
    clearLastNotificationError(parts.db)
    return { service: 'notifications', isPassed: true, message: 'Telegram accepted the test message. Look for it in the chat.' }
  } catch (error) {
    return failed(getErrorText(error, [config.telegramBotToken, ...parts.secrets]))
  }
}
