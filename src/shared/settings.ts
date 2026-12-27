export const PROVIDER_NAMES = ['rutracker', 'kinozal', 'nyaa'] as const

export type SettingGroup = 'sonarr' | 'radarr' | 'qbittorrent' | 'jellyfin' | 'jackett' | 'checks' | 'notifications' | 'updates' | 'readOnly'

/** An empty choice means the only root folder or quality profile that the service has. */
export type SettingKind = 'text' | 'url' | 'secret' | 'choice' | 'list' | 'minutes' | 'switch' | 'readOnly'

type SettingDefinition = {
  name: string
  group: SettingGroup
  label: string
  kind: SettingKind
  /** An empty text means that there is no default. */
  default: string
}

export const SETTING_GROUP_TITLES: Record<SettingGroup, string> = {
  sonarr: 'Sonarr',
  radarr: 'Radarr',
  qbittorrent: 'qBittorrent',
  jellyfin: 'Jellyfin',
  jackett: 'Jackett and providers',
  checks: 'Checks',
  notifications: 'Notifications',
  updates: 'Updates',
  readOnly: 'Read-only values',
}

export const SETTINGS = [
  { name: 'SONARR_URL', group: 'sonarr', label: 'Address', kind: 'url', default: 'http://sonarr:8989' },
  { name: 'SONARR_API_KEY', group: 'sonarr', label: 'API key', kind: 'secret', default: '' },
  { name: 'SONARR_ROOT_FOLDER', group: 'sonarr', label: 'Root folder', kind: 'choice', default: '' },
  { name: 'SONARR_QUALITY_PROFILE', group: 'sonarr', label: 'Quality profile', kind: 'choice', default: '' },
  { name: 'RADARR_URL', group: 'radarr', label: 'Address', kind: 'url', default: 'http://radarr:7878' },
  { name: 'RADARR_API_KEY', group: 'radarr', label: 'API key', kind: 'secret', default: '' },
  { name: 'RADARR_ROOT_FOLDER', group: 'radarr', label: 'Root folder', kind: 'choice', default: '' },
  { name: 'RADARR_QUALITY_PROFILE', group: 'radarr', label: 'Quality profile', kind: 'choice', default: '' },
  { name: 'QBIT_URL', group: 'qbittorrent', label: 'Address', kind: 'url', default: 'http://qbittorrent:8081' },
  { name: 'QBIT_USERNAME', group: 'qbittorrent', label: 'User name', kind: 'text', default: 'admin' },
  { name: 'QBIT_PASSWORD', group: 'qbittorrent', label: 'Password', kind: 'secret', default: '' },
  { name: 'JELLYFIN_URL', group: 'jellyfin', label: 'Address', kind: 'url', default: 'http://jellyfin:8096' },
  { name: 'JELLYFIN_API_KEY', group: 'jellyfin', label: 'API key', kind: 'secret', default: '' },
  { name: 'JACKETT_URL', group: 'jackett', label: 'Address', kind: 'url', default: 'http://jackett:9117' },
  { name: 'JACKETT_API_KEY', group: 'jackett', label: 'API key', kind: 'secret', default: '' },
  { name: 'JACKETT_RUTRACKER_INDEXER', group: 'jackett', label: 'Rutracker indexer', kind: 'text', default: 'rutracker' },
  { name: 'JACKETT_KINOZAL_INDEXER', group: 'jackett', label: 'Kinozal indexer', kind: 'text', default: 'kinozal' },
  { name: 'PROVIDERS', group: 'jackett', label: 'Providers', kind: 'list', default: PROVIDER_NAMES.join(',') },
  { name: 'RUTRACKER_FORUMS', group: 'jackett', label: 'Rutracker forums', kind: 'list', default: '1106' },
  { name: 'CHECK_INTERVAL_MINUTES', group: 'checks', label: 'Check interval in minutes', kind: 'minutes', default: '60' },
  { name: 'TELEGRAM_ENABLED', group: 'notifications', label: 'Send notifications', kind: 'switch', default: 'false' },
  { name: 'TELEGRAM_BOT_TOKEN', group: 'notifications', label: 'Bot token', kind: 'secret', default: '' },
  { name: 'TELEGRAM_CHAT_ID', group: 'notifications', label: 'Chat id', kind: 'text', default: '' },
  { name: 'NOTIFY_NEW_CONTENT', group: 'notifications', label: 'New content', kind: 'switch', default: 'true' },
  { name: 'NOTIFY_FAILED_JOBS', group: 'notifications', label: 'Failed jobs', kind: 'switch', default: 'false' },
  { name: 'NOTIFY_NEW_CANDIDATES', group: 'notifications', label: 'New candidates', kind: 'switch', default: 'false' },
  { name: 'NOTIFY_STALLED_SERIES', group: 'notifications', label: 'Stalled series', kind: 'switch', default: 'false' },
  { name: 'PAGE_URL', group: 'notifications', label: 'Address of this page', kind: 'text', default: '' },
  { name: 'CHECK_FOR_UPDATES', group: 'updates', label: 'Check for updates', kind: 'switch', default: 'true' },
  { name: 'PORT', group: 'readOnly', label: 'Port', kind: 'readOnly', default: '8080' },
  { name: 'DB_PATH', group: 'readOnly', label: 'Database path', kind: 'readOnly', default: '/data/ongoarr.db' },
  { name: 'ALLOWED_HOSTS', group: 'readOnly', label: 'Allowed hosts', kind: 'readOnly', default: '' },
] as const satisfies readonly SettingDefinition[]

export type SettingName = (typeof SETTINGS)[number]['name']

/** The password of qBittorrent can hold spaces at its ends. Every other secret is used without them. */
export function getSecretText(name: string, text: string): string {
  return name === 'QBIT_PASSWORD' ? text : text.trim()
}

/** A required setting that has no value. The label completes the sentence 'The <label> is not set.' */
export type MissingSetting = { name: SettingName; label: string }

export function getDefault(name: SettingName): string {
  return SETTINGS.find((setting) => setting.name === name)!.default
}

/** A secret never has its value here. */
export type SettingsAnswer = {
  values: Record<string, { value: string; saved: string | null; fallback: string }>
  secrets: Record<string, { isSet: boolean; isSaved: boolean }>
  readOnly: Record<string, string>
  /** The last error of a notification that Telegram refused or that did not arrive. A later success clears it. */
  lastNotificationError: { text: string; at: string } | null
  version: string
  /** The page of the source code at the tag of this version. */
  sourceUrl: string
}

export const TESTED_SERVICES = ['sonarr', 'radarr', 'qbittorrent', 'jellyfin', 'jackett'] as const

export type TestedService = (typeof TESTED_SERVICES)[number]

/** The test of the notifications has its own button and its own request. 'Test all' and a save never run it. */
export type TestTarget = TestedService | 'notifications'

export const TEST_TARGETS: readonly TestTarget[] = [...TESTED_SERVICES, 'notifications']

/** The result of one connection test. A passed value of null means that the service is off, so nothing was tested. */
export type ConnectionTestResult = { service: TestTarget; isPassed: boolean | null; message: string }
