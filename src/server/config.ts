import { isIPv6 } from 'node:net'
import { PROVIDER_NAMES, getDefault } from '../shared/settings'
import type { MissingSetting, SettingName } from '../shared/settings'
import { OwnerError, SettingError } from './errors'
import type { Log } from './log'
import type { ProviderName } from './providers/provider'

export type Config = {
  sonarrUrl: string
  sonarrApiKey: string
  /** The path of a Sonarr root folder, or an empty text when Sonarr has one root folder. */
  sonarrRootFolder: string
  /** The name or the id of a Sonarr quality profile, or an empty text when Sonarr has one profile. */
  sonarrQualityProfile: string
  radarrUrl: string
  /** An empty key turns movies off. */
  radarrApiKey: string
  /** The path of a Radarr root folder, or an empty text when Radarr has one root folder. */
  radarrRootFolder: string
  /** The name or the id of a Radarr quality profile, or an empty text when Radarr has one profile. */
  radarrQualityProfile: string
  qbittorrentUrl: string
  qbittorrentUsername: string
  qbittorrentPassword: string
  jellyfinUrl: string
  /** An empty key means that every watch state is not known, so the service replaces no file on its own. */
  jellyfinApiKey: string
  jackettUrl: string
  jackettApiKey: string
  jackettRutrackerIndexer: string
  jackettKinozalIndexer: string
  providers: ProviderName[]
  rutrackerForums: number[]
  checkIntervalMinutes: number
  telegramEnabled: boolean
  telegramBotToken: string
  /** A whole number, also a negative one, or a name that starts with @. */
  telegramChatId: string
  notifyNewContent: boolean
  notifyFailedJobs: boolean
  notifyNewCandidates: boolean
  notifyCandidateNames: boolean
  notifyStalledSeries: boolean
  pageUrl: string
  dbPath: string
  port: number
  /** Lower case host names, IPv4 addresses and IPv6 addresses in square brackets. An empty list accepts every host. */
  allowedHosts: string[]
}

export type Environment = Record<string, string | undefined>

/** The saved values by the name of the setting. A saved value is never empty. */
export type SavedSettings = Record<string, string>

type ConfigInput = { env: Environment; saved: SavedSettings }

type RequiredConfig = Pick<Config, 'sonarrApiKey' | 'qbittorrentPassword' | 'jackettApiKey'>

/** The secrets that the service cannot run without. The service starts without them, but it does no work. */
const REQUIRED_SECRETS: readonly { name: MissingSetting['name']; label: string; getValue: (config: RequiredConfig) => string }[] = [
  { name: 'SONARR_API_KEY', label: 'API key of Sonarr', getValue: (config) => config.sonarrApiKey },
  { name: 'QBIT_PASSWORD', label: 'password of qBittorrent', getValue: (config) => config.qbittorrentPassword },
  { name: 'JACKETT_API_KEY', label: 'API key of Jackett', getValue: (config) => config.jackettApiKey },
]

export function getMissingSettings(config: RequiredConfig): MissingSetting[] {
  return REQUIRED_SECRETS.filter(({ getValue }) => getValue(config) === '').map(({ name, label }) => ({ name, label }))
}

export function getMissingSettingError(name: MissingSetting['name']): OwnerError {
  const { label } = REQUIRED_SECRETS.find((secret) => secret.name === name)!
  return new OwnerError(`The ${label} is not set. Enter it in 'Settings'.`)
}

const ENV_FILE = 'the .env file next to compose.yml'

function read(input: ConfigInput, name: SettingName): string | undefined {
  return input.saved[name] ?? input.env[name]
}

function getChangeHint(input: ConfigInput, name: SettingName): string {
  if (name === 'PORT' || name === 'DB_PATH' || name === 'ALLOWED_HOSTS') return `Correct it in ${ENV_FILE}.`
  if (input.saved[name] !== undefined) return "Change it in 'Settings'."
  return `Change it in 'Settings' or in ${ENV_FILE}.`
}

/** A secret that is not set reads as an empty text. A value of the environment that holds only spaces is not set. */
function readSecret(input: ConfigInput, name: SettingName): string {
  const value = read(input, name) ?? ''
  return input.saved[name] === undefined && value.trim() === '' ? '' : value
}

/** A saved address and PAGE_URL need the form of a web address. An address of the environment is used as it is. */
function readBaseUrl(input: ConfigInput, name: SettingName): string {
  const value = read(input, name)?.trim() || getDefault(name)
  const isChecked = input.saved[name] !== undefined || name === 'PAGE_URL'
  if (isChecked && !isWebAddress(value)) {
    throw new SettingError(
      `${name} must be an address that starts with http:// or https://, but it is "${value}". ${getChangeHint(input, name)}`,
      name,
    )
  }
  return value.replace(/\/+$/, '')
}

function isWebAddress(value: string): boolean {
  if (!/^https?:\/\/./i.test(value)) return false
  try {
    new URL(value)
    return true
  } catch {
    return false
  }
}

function readCheckIntervalMinutes(input: ConfigInput): number {
  const value = read(input, 'CHECK_INTERVAL_MINUTES')
  if (value === undefined) return Number(getDefault('CHECK_INTERVAL_MINUTES'))
  // Number('') is 0 and Number('1e3') is 1000, so the text is tested before it is converted.
  const minutes = /^\d+$/.test(value) ? Number(value) : 0
  if (minutes < 1 || !Number.isSafeInteger(minutes)) {
    throw new SettingError(
      `CHECK_INTERVAL_MINUTES must be a positive whole number of minutes, but it is "${value}". ${getChangeHint(input, 'CHECK_INTERVAL_MINUTES')}`,
      'CHECK_INTERVAL_MINUTES',
    )
  }
  return minutes
}

/** An empty value counts like a missing one. Only the texts true and false are switches. */
function readSwitch(input: ConfigInput, name: SettingName): boolean {
  const value = read(input, name)?.trim() || getDefault(name)
  if (value !== 'true' && value !== 'false') {
    throw new SettingError(`${name} must be true or false, but it is "${value}". ${getChangeHint(input, name)}`, name)
  }
  return value === 'true'
}

function readChatId(input: ConfigInput): string {
  const value = read(input, 'TELEGRAM_CHAT_ID')?.trim() ?? ''
  if (value !== '' && !/^-?\d+$/.test(value) && !/^@\w+$/.test(value)) {
    throw new SettingError(
      `TELEGRAM_CHAT_ID must be a whole number or a name that starts with @, but it is "${value}". ${getChangeHint(input, 'TELEGRAM_CHAT_ID')}`,
      'TELEGRAM_CHAT_ID',
    )
  }
  return value
}

/** An empty address is allowed: the links then use the address of the last browser that opened 'Settings'. */
function readPageUrl(input: ConfigInput): string {
  return read(input, 'PAGE_URL')?.trim() ? readBaseUrl(input, 'PAGE_URL') : ''
}

function readPort(env: Environment): number {
  const value = env.PORT
  if (value === undefined) return Number(getDefault('PORT'))
  const port = /^\d+$/.test(value) ? Number(value) : 0
  if (port < 1 || port > 65535) {
    throw new SettingError(
      `PORT must be a whole number from 1 to 65535, but it is "${value}". Correct it in ${ENV_FILE}.`,
      'PORT',
    )
  }
  return port
}

/** An IPv6 address gets its short form and its square brackets, as in the Host header. Returns null for an entry that is no bare host. */
function normalizeAllowedHost(entry: string): string | null {
  const host = entry.toLowerCase()
  const address = /^\[(.+)\]$/.exec(host)?.[1] ?? host
  if (isIPv6(address)) return new URL(`http://[${address}]`).hostname
  return /^[a-z0-9_]([a-z0-9_.-]*[a-z0-9_])?$/.test(host) ? host : null
}

function readAllowedHosts(env: Environment): string[] {
  const entries = (env.ALLOWED_HOSTS ?? '').split(',').map((entry) => entry.trim()).filter((entry) => entry !== '')
  const hosts = entries.map((entry) => {
    const host = normalizeAllowedHost(entry)
    if (host === null) {
      throw new SettingError(
        `ALLOWED_HOSTS holds "${entry}", which is no host. Use host names or IP addresses without a scheme, a port, a path or a wildcard, separated by commas, for example "ongoarr.example.com,192.168.1.20,[::1]". Correct it in ${ENV_FILE}.`,
        'ALLOWED_HOSTS',
      )
    }
    return host
  })
  return [...new Set(hosts)]
}

/** The two settings that the service needs before the database opens. Only the environment gives them. */
export function readStartSettings(env: Environment): { port: number; dbPath: string } {
  return { port: readPort(env), dbPath: env.DB_PATH ?? getDefault('DB_PATH') }
}

/** An empty value counts like a missing one. */
function readList(input: ConfigInput, name: SettingName): string[] {
  const split = (text: string) => text.split(',').map((item) => item.trim()).filter((item) => item !== '')
  const items = split(read(input, name) ?? '')
  return items.length === 0 ? split(getDefault(name)) : items
}

function readProviders(input: ConfigInput): ProviderName[] {
  const names = readList(input, 'PROVIDERS')
  const unknownName = names.find((name) => !(PROVIDER_NAMES as readonly string[]).includes(name))
  if (unknownName !== undefined) {
    throw new SettingError(
      `PROVIDERS holds "${unknownName}", which is no provider. Use a list of ${PROVIDER_NAMES.join(', ')}, separated by commas. ${getChangeHint(input, 'PROVIDERS')}`,
      'PROVIDERS',
    )
  }
  return [...new Set(names as ProviderName[])]
}

function readRutrackerForums(input: ConfigInput): number[] {
  const forums = readList(input, 'RUTRACKER_FORUMS')
  const wrongForum = forums.find((forum) => !/^[1-9]\d*$/.test(forum))
  if (wrongForum !== undefined) {
    throw new SettingError(
      `RUTRACKER_FORUMS holds "${wrongForum}", which is no forum id. Use forum ids, separated by commas. ${getChangeHint(input, 'RUTRACKER_FORUMS')}`,
      'RUTRACKER_FORUMS',
    )
  }
  return [...new Set(forums.map(Number))]
}

export function readConfig(env: Environment, saved: SavedSettings = {}): Config {
  // The port, the path of the database and the allowed hosts are read from the environment alone, so no saved value reaches them.
  const input: ConfigInput = { env, saved }
  const text = (name: SettingName) => read(input, name)?.trim() ?? ''
  return {
    sonarrUrl: readBaseUrl(input, 'SONARR_URL'),
    sonarrApiKey: readSecret(input, 'SONARR_API_KEY'),
    sonarrRootFolder: text('SONARR_ROOT_FOLDER'),
    sonarrQualityProfile: text('SONARR_QUALITY_PROFILE'),
    radarrUrl: readBaseUrl(input, 'RADARR_URL'),
    radarrApiKey: text('RADARR_API_KEY'),
    radarrRootFolder: text('RADARR_ROOT_FOLDER'),
    radarrQualityProfile: text('RADARR_QUALITY_PROFILE'),
    qbittorrentUrl: readBaseUrl(input, 'QBIT_URL'),
    qbittorrentUsername: read(input, 'QBIT_USERNAME') ?? getDefault('QBIT_USERNAME'),
    qbittorrentPassword: readSecret(input, 'QBIT_PASSWORD'),
    jellyfinUrl: readBaseUrl(input, 'JELLYFIN_URL'),
    jellyfinApiKey: text('JELLYFIN_API_KEY'),
    jackettUrl: readBaseUrl(input, 'JACKETT_URL'),
    jackettApiKey: readSecret(input, 'JACKETT_API_KEY'),
    jackettRutrackerIndexer: text('JACKETT_RUTRACKER_INDEXER') || getDefault('JACKETT_RUTRACKER_INDEXER'),
    jackettKinozalIndexer: text('JACKETT_KINOZAL_INDEXER') || getDefault('JACKETT_KINOZAL_INDEXER'),
    providers: readProviders(input),
    rutrackerForums: readRutrackerForums(input),
    checkIntervalMinutes: readCheckIntervalMinutes(input),
    telegramEnabled: readSwitch(input, 'TELEGRAM_ENABLED'),
    telegramBotToken: readSecret(input, 'TELEGRAM_BOT_TOKEN').trim(),
    telegramChatId: readChatId(input),
    notifyNewContent: readSwitch(input, 'NOTIFY_NEW_CONTENT'),
    notifyFailedJobs: readSwitch(input, 'NOTIFY_FAILED_JOBS'),
    notifyNewCandidates: readSwitch(input, 'NOTIFY_NEW_CANDIDATES'),
    notifyCandidateNames: readSwitch(input, 'NOTIFY_CANDIDATE_NAMES'),
    notifyStalledSeries: readSwitch(input, 'NOTIFY_STALLED_SERIES'),
    pageUrl: readPageUrl(input),
    dbPath: env.DB_PATH ?? getDefault('DB_PATH'),
    port: readPort(env),
    allowedHosts: readAllowedHosts(env),
  }
}

/** Drops each wrong saved value that canDrop accepts, so that its environment variable or default is used. */
export function readConfigDroppingSavedErrors(
  env: Environment,
  saved: SavedSettings,
  canDrop: (error: SettingError) => boolean,
  onDrop: (error: SettingError) => void = () => {},
): Config {
  const usable = { ...saved }
  for (;;) {
    try {
      return readConfig(env, usable)
    } catch (error) {
      if (!(error instanceof SettingError) || usable[error.setting] === undefined || !canDrop(error)) throw error
      onDrop(error)
      delete usable[error.setting]
    }
  }
}

/** A wrong saved value does not stop the start, because the owner can correct it only on the page. */
export function readStartConfig(env: Environment, saved: SavedSettings, log: Pick<Log, 'error'>): Config {
  return readConfigDroppingSavedErrors(env, saved, () => true, (error) => {
    log.error(`The saved value of ${error.setting} is not used. ${error.message}`)
  })
}

export function getSecrets(config: Config): string[] {
  return [
    config.sonarrApiKey,
    config.radarrApiKey,
    config.qbittorrentPassword,
    config.jackettApiKey,
    config.jellyfinApiKey,
    config.telegramBotToken,
  ]
}

/**
 * Notifications that are on need a token and a chat id. The environment can hold such a wrong combination, and the
 * service then starts and sends nothing. A save refuses it.
 */
export function getNotificationProblem(
  config: Pick<Config, 'telegramEnabled' | 'telegramBotToken' | 'telegramChatId'>,
): { setting: 'TELEGRAM_BOT_TOKEN' | 'TELEGRAM_CHAT_ID'; message: string } | null {
  if (!config.telegramEnabled) return null
  if (config.telegramBotToken === '') {
    return { setting: 'TELEGRAM_BOT_TOKEN', message: 'Notifications are on, but the bot token is empty. Type the token, or turn notifications off.' }
  }
  if (config.telegramChatId === '') {
    return { setting: 'TELEGRAM_CHAT_ID', message: 'Notifications are on, but the chat id is empty. Type the chat id, or turn notifications off.' }
  }
  return null
}
