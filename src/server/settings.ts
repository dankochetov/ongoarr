import { eq, like } from 'drizzle-orm'
import { isDeepStrictEqual } from 'node:util'
import { SETTINGS, TESTED_SERVICES, getDefault, getSecretText } from '../shared/settings'
import type { ConnectionTestResult, SettingName, SettingsAnswer, TestTarget, TestedService } from '../shared/settings'
import { getNotificationProblem, readConfig, readConfigDroppingSavedErrors } from './config'
import type { Config, Environment, SavedSettings } from './config'
import type { Db } from './db'
import { SettingError } from './errors'
import { loadLastNotificationError, loadPageAddress } from './notifications'
import { settings } from './schema'
import { repository, version } from '../../package.json'

export type SettingsRuntime = {
  environment: Environment
  getConfig: () => Config
  replaceConfig: (config: Config) => void
  testService: (service: TestedService, config: Config) => Promise<ConnectionTestResult>
  testNotifications: (config: Config) => Promise<ConnectionTestResult>
}

const KEY_PREFIX = 'setting:'

const CONFIG_KEYS: Record<SettingName, keyof Config> = {
  SONARR_URL: 'sonarrUrl',
  SONARR_API_KEY: 'sonarrApiKey',
  SONARR_ROOT_FOLDER: 'sonarrRootFolder',
  SONARR_QUALITY_PROFILE: 'sonarrQualityProfile',
  RADARR_URL: 'radarrUrl',
  RADARR_API_KEY: 'radarrApiKey',
  RADARR_ROOT_FOLDER: 'radarrRootFolder',
  RADARR_QUALITY_PROFILE: 'radarrQualityProfile',
  QBIT_URL: 'qbittorrentUrl',
  QBIT_USERNAME: 'qbittorrentUsername',
  QBIT_PASSWORD: 'qbittorrentPassword',
  JELLYFIN_URL: 'jellyfinUrl',
  JELLYFIN_API_KEY: 'jellyfinApiKey',
  JACKETT_URL: 'jackettUrl',
  JACKETT_API_KEY: 'jackettApiKey',
  JACKETT_RUTRACKER_INDEXER: 'jackettRutrackerIndexer',
  JACKETT_KINOZAL_INDEXER: 'jackettKinozalIndexer',
  PROVIDERS: 'providers',
  RUTRACKER_FORUMS: 'rutrackerForums',
  CHECK_INTERVAL_MINUTES: 'checkIntervalMinutes',
  TELEGRAM_ENABLED: 'telegramEnabled',
  TELEGRAM_BOT_TOKEN: 'telegramBotToken',
  TELEGRAM_CHAT_ID: 'telegramChatId',
  NOTIFY_NEW_CONTENT: 'notifyNewContent',
  NOTIFY_FAILED_JOBS: 'notifyFailedJobs',
  NOTIFY_NEW_CANDIDATES: 'notifyNewCandidates',
  NOTIFY_CANDIDATE_NAMES: 'notifyCandidateNames',
  NOTIFY_STALLED_SERIES: 'notifyStalledSeries',
  PAGE_URL: 'pageUrl',
  PORT: 'port',
  DB_PATH: 'dbPath',
  ALLOWED_HOSTS: 'allowedHosts',
}

function getValueInUse(config: Config, name: SettingName): string {
  const value = config[CONFIG_KEYS[name]]
  return Array.isArray(value) ? value.join(',') : String(value)
}

const SAVABLE_NAMES: ReadonlySet<string> = new Set(SETTINGS.filter((setting) => setting.kind !== 'readOnly').map((setting) => setting.name))

export function loadSavedSettings(db: Pick<Db, 'select'>): SavedSettings {
  const saved: SavedSettings = {}
  for (const row of db.select().from(settings).where(like(settings.key, `${KEY_PREFIX}%`)).all()) {
    const name = row.key.slice(KEY_PREFIX.length)
    if (SAVABLE_NAMES.has(name) && row.value) saved[name] = row.value
  }
  return saved
}

export function buildSettingsAnswer(db: Db, { environment, getConfig }: SettingsRuntime): SettingsAnswer {
  const config = getConfig()
  const saved = loadSavedSettings(db)
  const answer: SettingsAnswer = { values: {}, secrets: {}, readOnly: {}, lastNotificationError: loadLastNotificationError(db), version, sourceUrl: `${repository}/tree/v${version}` }
  for (const { name, kind } of SETTINGS) {
    const value = getValueInUse(config, name)
    if (kind === 'secret') answer.secrets[name] = { isSet: value !== '', isSaved: saved[name] !== undefined }
    else if (kind === 'readOnly') answer.readOnly[name] = value
    else {
      const fromEnvironment = environment[name]?.trim()
      const lastPageAddress = name === 'PAGE_URL' ? loadPageAddress(db) : null
      answer.values[name] = { value, saved: saved[name] ?? null, fallback: fromEnvironment || lastPageAddress || getDefault(name) }
    }
  }
  return answer
}

const SERVICES_WITH_SECRET = [
  { id: 'sonarr', service: 'Sonarr', address: 'SONARR_URL', secret: 'SONARR_API_KEY', secretLabel: 'API key' },
  { id: 'radarr', service: 'Radarr', address: 'RADARR_URL', secret: 'RADARR_API_KEY', secretLabel: 'API key' },
  { id: 'qbittorrent', service: 'qBittorrent', address: 'QBIT_URL', secret: 'QBIT_PASSWORD', secretLabel: 'password' },
  { id: 'jellyfin', service: 'Jellyfin', address: 'JELLYFIN_URL', secret: 'JELLYFIN_API_KEY', secretLabel: 'API key' },
  { id: 'jackett', service: 'Jackett', address: 'JACKETT_URL', secret: 'JACKETT_API_KEY', secretLabel: 'API key' },
] as const

type ServiceWithSecret = (typeof SERVICES_WITH_SECRET)[number]

/**
 * A changed address needs a new secret in the same request, so that the old secret never goes to an address that the
 * owner did not trust with it. Removing the secret is no new secret. A service without a secret needs none.
 */
function checkChangedAddresses(
  before: Config,
  after: Config,
  newSecretNames: ReadonlySet<string>,
  services: readonly ServiceWithSecret[] = SERVICES_WITH_SECRET,
) {
  for (const { service, address, secret, secretLabel } of services) {
    if (getValueInUse(before, address) === getValueInUse(after, address)) continue
    if (getValueInUse(before, secret) === '' || newSecretNames.has(secret)) continue
    throw new SettingError(`The address of ${service} changed. Type the ${secretLabel} of ${service} again, then save.`, secret)
  }
}

/**
 * Removing a saved secret brings the secret of the environment back into use. That secret belongs to the address of the
 * environment, so it must not go to another address that the page saved.
 */
function checkRemovedSecrets(
  after: Config,
  environment: Environment,
  removedSecrets: readonly string[],
  services: readonly ServiceWithSecret[] = SERVICES_WITH_SECRET,
) {
  for (const { service, address, secret, secretLabel } of services) {
    if (!removedSecrets.includes(secret) || getValueInUse(after, secret) === '') continue
    const environmentAddress = (environment[address]?.trim() || getDefault(address)).replace(/\/+$/, '')
    if (getValueInUse(after, address) === environmentAddress) continue
    throw new SettingError(
      `The ${secretLabel} of ${service} cannot be removed, because the saved address differs from the address of the environment. Type a new ${secretLabel} instead.`,
      secret,
    )
  }
}

/** A save must not leave notifications on without a token or a chat id. The owner can type them or turn the switch off. */
function checkNotifications(config: Config) {
  const problem = getNotificationProblem(config)
  if (problem !== null) throw new SettingError(problem.message, problem.setting)
}

type SaveRequest = {
  values: Record<string, string>
  secrets: Record<string, string>
  removedSecrets: string[]
}

type FieldKind = 'value' | 'secret'

function checkName(name: string, field: FieldKind) {
  const setting = SETTINGS.find((candidate) => candidate.name === name)
  if (setting === undefined) throw new SettingError(`${name} is not a setting. Reload the page, then try again.`, name)
  if (setting.kind === 'readOnly') {
    throw new SettingError(`${name} is read-only. Change it in the .env file next to compose.yml.`, name)
  }
  if (field === 'value' && setting.kind === 'secret') {
    throw new SettingError(`${name} is a secret. Send it as a secret, not as a value.`, name)
  }
  if (field === 'secret' && setting.kind !== 'secret') {
    throw new SettingError(`${name} is no secret. Send it as a value.`, name)
  }
}

function checkSecrets({ secrets, removedSecrets }: SaveRequest) {
  for (const name of Object.keys(secrets)) {
    checkName(name, 'secret')
    if (getSecretText(name, secrets[name]!) === '') {
      throw new SettingError(`The new text of ${name} is empty. Type the secret, or use Remove to delete the saved one.`, name)
    }
  }
  for (const name of removedSecrets) {
    checkName(name, 'secret')
    if (name in secrets) {
      throw new SettingError(`${name} is in the new secrets and in the removed secrets. Send it in only one of them.`, name)
    }
  }
}

function getRowChanges({ values, secrets, removedSecrets }: SaveRequest): [string, string][] {
  return [
    ...Object.entries(values).map(([name, text]): [string, string] => [name, text.trim()]),
    ...Object.entries(secrets).map(([name, text]): [string, string] => [name, getSecretText(name, text)]),
    ...removedSecrets.map((name): [string, string] => [name, '']),
  ]
}

export type SaveOutcome = { answer: SettingsAnswer; changedServices: TestedService[]; config: Config }

export function isServiceChanged(service: TestedService, before: Config, after: Config): boolean {
  return SETTINGS.some(
    (setting) => setting.group === service && getValueInUse(before, setting.name) !== getValueInUse(after, setting.name),
  )
}

/** Every check runs inside the transaction, so a refused save writes nothing. An empty value, or a removed secret, deletes the saved row. */
export function saveSettings(db: Db, runtime: SettingsRuntime, request: SaveRequest): SaveOutcome {
  Object.keys(request.values).forEach((name) => checkName(name, 'value'))
  checkSecrets(request)
  const before = runtime.getConfig()
  const after = db.transaction((transaction) => {
    for (const [name, value] of getRowChanges(request)) {
      const key = `${KEY_PREFIX}${name}`
      if (value === '') transaction.delete(settings).where(eq(settings.key, key)).run()
      else transaction.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run()
    }
    const config = readConfig(runtime.environment, loadSavedSettings(transaction))
    checkNotifications(config)
    checkChangedAddresses(before, config, new Set(Object.keys(request.secrets)))
    checkRemovedSecrets(config, runtime.environment, request.removedSecrets)
    return config
  })
  if (!isDeepStrictEqual(before, after)) runtime.replaceConfig(after)
  const changedServices = TESTED_SERVICES.filter((service) => isServiceChanged(service, before, after))
  return { answer: buildSettingsAnswer(db, runtime), changedServices, config: after }
}

/**
 * The config that a save would produce, cut down to the settings of one service. A wrong saved value of another service
 * is left out, so it cannot block the test. Nothing is written.
 */
export function buildTestConfig(db: Db, runtime: SettingsRuntime, service: TestTarget, request: SaveRequest): Config {
  const ownNames = new Set<string>(SETTINGS.filter((setting) => setting.group === service).map((setting) => setting.name))
  const own = (names: string[]) => names.filter((name) => ownNames.has(name))
  const ownRequest: SaveRequest = {
    values: Object.fromEntries(Object.entries(request.values).filter(([name]) => ownNames.has(name))),
    secrets: Object.fromEntries(Object.entries(request.secrets).filter(([name]) => ownNames.has(name))),
    removedSecrets: own(request.removedSecrets),
  }
  Object.keys(ownRequest.values).forEach((name) => checkName(name, 'value'))
  checkSecrets(ownRequest)
  const saved = loadSavedSettings(db)
  for (const [name, value] of getRowChanges(ownRequest)) {
    if (value === '') delete saved[name]
    else saved[name] = value
  }
  const config = readConfigDroppingSavedErrors(runtime.environment, saved, (error) => !ownNames.has(error.setting))
  const services = SERVICES_WITH_SECRET.filter((entry) => entry.id === service)
  checkChangedAddresses(runtime.getConfig(), config, new Set(Object.keys(ownRequest.secrets)), services)
  checkRemovedSecrets(config, runtime.environment, ownRequest.removedSecrets, services)
  return config
}
