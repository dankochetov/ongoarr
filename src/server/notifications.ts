import { eq } from 'drizzle-orm'
import { getMovieDetailPath, getSeriesDetailPath } from '../shared/detail-paths'
import { formatCodeList, formatEpisodeCode } from '../shared/episodes'
import type { ConnectionTestResult } from '../shared/settings'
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
const MAX_TEXT_LENGTH = 4096
const MAX_SHOWN_NAMES = 3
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
  releaseName: string | null
}

export type FailedJobNotification = {
  kind: 'failedJobs'
  item: NotifiedItem
  codes: string[]
  failedStep: NonNullable<Job['failedStep']>
  failureText: string
  releaseName: string | null
}

/** The names are the full release names, the best first. */
export type NewCandidatesNotification = {
  kind: 'newCandidates'
  item: NotifiedItem
  count: number
  names: string[]
}

export type StalledSeriesNotification = {
  kind: 'stalledSeries'
  item: NotifiedItem
  codes: string[]
  hasSources: boolean
}

export type NotificationData = NewContentNotification | FailedJobNotification | NewCandidatesNotification | StalledSeriesNotification

export type TelegramMessage = { token: string; chatId: string; text: string }

/** Sends one message. It throws an OwnerError without the token when the message does not arrive. */
export type PostMessage = (message: TelegramMessage) => Promise<void>

function parseAnswer(body: string): { ok?: unknown; description?: unknown } | null {
  try {
    return JSON.parse(body) as { ok?: unknown; description?: unknown } | null
  } catch {
    return null
  }
}

export async function postToTelegram({ token, chatId, text }: TelegramMessage): Promise<void> {
  const url = `https://api.telegram.org/bot${token}/sendMessage`
  let status: number
  let body: string
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, link_preview_options: { is_disabled: true } }),
      signal: AbortSignal.timeout(TELEGRAM_DEADLINE_SECONDS * 1000),
    })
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
  throw new OwnerError(removeSecrets(`Telegram refused the message: ${reason}. Check the bot token and the chat id.`, [token]))
}

type Details = { title: string | null; codeText: string | null }

type TextFields = { title: string | null; reason: string | null; release: string | null; names: (string | null)[] }

function cutText(text: string, excess: number): string | null {
  if (text.length <= excess + 1) return null
  let cut = text.slice(0, text.length - excess - 1)
  // A cut inside a surrogate pair would leave half of a character.
  if (/[\ud800-\udbff]$/.test(cut)) cut = cut.slice(0, -1)
  return `${cut}…`
}

/**
 * The plain text of a message. A text above the limit of Telegram loses the end of the failure text first, then
 * of the release name, then of the candidate names from the last one, then of the title. The link is never cut.
 */
export function buildNotificationText(notification: NotificationData, details: Details, link: string | null): string {
  const fields: TextFields = {
    title: details.title,
    reason: notification.kind === 'failedJobs' ? notification.failureText : null,
    release: notification.kind === 'newContent' || notification.kind === 'failedJobs' ? notification.releaseName : null,
    names: notification.kind === 'newCandidates' ? [...notification.names] : [],
  }
  const render = () => {
    const subject = [fields.title, details.codeText].filter((part) => part !== null && part !== '').join(' - ')
    const lines: string[] = []
    if (notification.kind === 'newContent') {
      lines.push(subject === '' ? 'New content' : `New content: ${subject}`)
      if (notification.isReplacement) lines.push('The file was replaced.')
    } else if (notification.kind === 'failedJobs') {
      lines.push(subject === '' ? 'Failed job' : `Failed job: ${subject}`)
      lines.push(`The ${notification.failedStep} failed${fields.reason === null ? '.' : `: ${fields.reason}`}`)
    } else if (notification.kind === 'stalledSeries') {
      lines.push(subject === '' ? 'Stalled series' : `Stalled series: ${subject}`)
      lines.push(
        `The series is stalled: an episode that aired more than three days ago is missing, and ${
          notification.hasSources ? 'no source changed in that time.' : 'the series has no sources.'
        }`,
      )
      if (notification.codes.length > 0) lines.push(`Missing: ${formatCodeList(notification.codes)}`)
    } else {
      if (subject !== '') lines.push(subject)
      lines.push(`${notification.count === 1 ? 'New candidate' : 'New candidates'}: ${notification.count}`)
      for (const name of fields.names) if (name !== null) lines.push(`- ${name}`)
      const hiddenCount = notification.count - notification.names.length
      if (notification.names.length > 0 && hiddenCount > 0) lines.push(`and ${hiddenCount} more`)
    }
    if (fields.release !== null && fields.release !== '') lines.push(`Release: ${fields.release}`)
    if (link !== null) lines.push(link)
    return lines.join('\n')
  }
  for (const key of ['reason', 'release', 'names', 'title'] as const) {
    if (key === 'names') {
      for (let index = fields.names.length - 1; index >= 0; index -= 1) {
        const excess = render().length - MAX_TEXT_LENGTH
        if (excess <= 0) break
        const name = fields.names[index]
        fields.names[index] = name === null || name === undefined ? null : cutText(name, excess)
      }
      continue
    }
    const value = fields[key]
    const excess = render().length - MAX_TEXT_LENGTH
    if (excess <= 0) break
    if (value !== null) fields[key] = cutText(value, excess)
  }
  return render()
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
  | 'notifyCandidateNames'
  | 'notifyStalledSeries'
  | 'pageUrl'
>

type SenderParts = {
  db: Db
  /** Read at each check, so that a save reaches a message that waits. */
  getConfig: () => NotificationConfig
  getClients: () => { sonarr: Pick<SonarrClient, 'getSeriesDetails' | 'getEpisodes'>; radarr: Pick<RadarrClient, 'getMovie'> | null }
  log: Log
  /** No sent text and no stored error may hold one of these texts. The token of every config is one of them. */
  secrets: readonly string[]
  now: () => Date
  post: PostMessage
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
  const { db, getConfig, getClients, log, secrets, now, post } = parts
  let tail: Promise<void> = Promise.resolve()

  async function attempt<Result>(what: string, read: () => Promise<Result>): Promise<Result | null> {
    try {
      return await read()
    } catch (error) {
      log.warning(`The notification has no ${what}: ${getErrorText(error, secrets)}`)
      return null
    }
  }

  async function readDetails(notification: NotificationData): Promise<Details> {
    const { item } = notification
    const { sonarr, radarr } = getClients()
    if (item.kind === 'movie') {
      const movie = radarr === null ? null : await attempt('title', () => radarr.getMovie(item.id))
      return { title: movie?.title ?? null, codeText: 'movie' }
    }
    const title = (await attempt('title', () => sonarr.getSeriesDetails(item.id)))?.title ?? null
    if (notification.kind === 'newCandidates' || notification.kind === 'stalledSeries') return { title, codeText: null }
    const storedText = notification.codes.length === 0 ? null : formatCodeList(notification.codes)
    if (notification.kind === 'failedJobs') return { title, codeText: storedText }
    const range = await attempt('episode range', async () => {
      const all = await sonarr.getEpisodes(item.id)
      return formatEpisodeCode(all.filter((episode) => notification.episodeIds.includes(episode.id)), all)
    })
    return { title, codeText: range || storedText }
  }

  async function deliver(notification: NotificationData) {
    try {
      const details = await readDetails(notification)
      const config = getConfig()
      if (!isNotificationOn(config, notification)) return
      const hide = (text: string | null) => (text === null ? null : removeSecrets(text, secrets))
      const hidden: NotificationData =
        notification.kind === 'failedJobs'
          ? { ...notification, failureText: removeSecrets(notification.failureText, secrets), releaseName: hide(notification.releaseName) }
          : notification.kind === 'newContent'
            ? { ...notification, releaseName: hide(notification.releaseName) }
            : notification.kind === 'newCandidates'
              ? {
                  ...notification,
                  names: config.notifyCandidateNames
                    ? notification.names.slice(0, MAX_SHOWN_NAMES).map((name) => removeSecrets(name, secrets))
                    : [],
                }
              : notification
      const base = config.pageUrl || loadPageAddress(db)
      const text = buildNotificationText(
        hidden,
        { title: hide(details.title), codeText: details.codeText },
        base === null ? null : `${base}${getItemPath(notification.item)}`,
      )
      await post({ token: config.telegramBotToken, chatId: config.telegramChatId, text })
      clearLastNotificationError(db)
    } catch (error) {
      const text = getErrorText(error, [getConfig().telegramBotToken, ...secrets])
      log.error(`A notification was not sent. ${text}`)
      try {
        writeRow(db, LAST_ERROR_KEY, JSON.stringify({ text, at: toStoredTime(now()) }))
      } catch (storeError) {
        log.error(`The error of the notification was not stored. ${getErrorText(storeError, [getConfig().telegramBotToken, ...secrets])}`)
      }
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
