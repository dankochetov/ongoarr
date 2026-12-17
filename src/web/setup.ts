import { SETTINGS } from '../shared/settings'
import type { ConnectionTestResult, SettingGroup, SettingName } from '../shared/settings'
import type { SettingsAnswer, SettingsOptionsAnswer } from './api'
import type { TestStates } from './connection-tests'
import type { Edits } from './settings-form'
import { buildSettingsGroups } from './settings-view'
import type { SettingsGroup } from './settings-view'

export type SetupStepId = 'sonarr' | 'qbittorrent' | 'jackett' | 'radarr' | 'jellyfin' | 'notifications' | 'end'

export type SetupStep = {
  id: SetupStepId
  /** The group of settings that the step shows. The end step shows none. */
  group: SettingGroup | null
  isRequired: boolean
  /** The secret that makes the part count as set. */
  secret: SettingName | null
  /** What the owner types in the secret field, for the message that it is required. */
  secretName: string
  title: string
  /** The title of the group inside the step, because the step title already names the service. */
  groupTitle: string
  /** What the service is used for, where the key is, and for an optional step what is missing without it. */
  intro: string
}

export const SETUP_STEPS: readonly SetupStep[] = [
  {
    id: 'sonarr',
    group: 'sonarr',
    isRequired: true,
    secret: 'SONARR_API_KEY',
    secretName: 'API key',
    title: 'Sonarr',
    groupTitle: 'Connection',
    intro: 'The service reads your series from Sonarr and asks it to import files. Find the key in Sonarr: Settings, General, API Key.',
  },
  {
    id: 'qbittorrent',
    group: 'qbittorrent',
    isRequired: true,
    secret: 'QBIT_PASSWORD',
    secretName: 'password',
    title: 'qBittorrent',
    groupTitle: 'Connection',
    intro: 'The service sends its downloads to qBittorrent. Use the user name and the password of the web interface of qBittorrent.',
  },
  {
    id: 'jackett',
    group: 'jackett',
    isRequired: true,
    secret: 'JACKETT_API_KEY',
    secretName: 'API key',
    title: 'Jackett and providers',
    groupTitle: 'Connection and providers',
    intro: 'The service searches the trackers through Jackett. Find the key at the top right of the Jackett dashboard.',
  },
  {
    id: 'radarr',
    group: 'radarr',
    isRequired: false,
    secret: 'RADARR_API_KEY',
    secretName: 'API key',
    title: 'Radarr',
    groupTitle: 'Connection',
    intro: 'Radarr is optional. Without it there are no movies. Find the key in Radarr: Settings, General, API Key.',
  },
  {
    id: 'jellyfin',
    group: 'jellyfin',
    isRequired: false,
    secret: 'JELLYFIN_API_KEY',
    secretName: 'API key',
    title: 'Jellyfin',
    groupTitle: 'Connection',
    intro:
      'Jellyfin is optional. Without it Ongoarr does not replace files with better versions, because it cannot ask what you watched. Find the key in Jellyfin: Dashboard, API Keys.',
  },
  {
    id: 'notifications',
    group: 'notifications',
    isRequired: false,
    secret: 'TELEGRAM_BOT_TOKEN',
    secretName: 'bot token',
    title: 'Notifications',
    groupTitle: 'Telegram',
    intro: 'Notifications are optional. Without them the service sends no message. Telegram gives you the bot token: ask @BotFather.',
  },
  { id: 'end', group: null, isRequired: false, secret: null, secretName: '', title: 'Summary', groupTitle: '', intro: '' },
]

/** The steps that have fields. The end step has no number. */
export const SERVICE_STEP_COUNT = SETUP_STEPS.length - 1

export function getStep(id: SetupStepId): SetupStep {
  return SETUP_STEPS.find((step) => step.id === id)!
}

/** The first required step whose secret is missing, or the first step when nothing is missing. */
export function getFirstStep(missingNames: readonly string[]): SetupStepId {
  return SETUP_STEPS.find((step) => step.isRequired && step.secret !== null && missingNames.includes(step.secret))?.id ?? 'sonarr'
}

export function getNextStep(id: SetupStepId): SetupStepId | null {
  return SETUP_STEPS[SETUP_STEPS.findIndex((step) => step.id === id) + 1]?.id ?? null
}

export function getPreviousStep(id: SetupStepId): SetupStepId | null {
  return SETUP_STEPS[SETUP_STEPS.findIndex((step) => step.id === id) - 1]?.id ?? null
}

export function getStepNumber(id: SetupStepId): number {
  return SETUP_STEPS.findIndex((step) => step.id === id) + 1
}

export function getStepNames(id: SetupStepId): string[] {
  const { group } = getStep(id)
  return group === null ? [] : SETTINGS.filter((setting) => setting.group === group).map((setting) => setting.name)
}

export function getMainLabel({ hasChanges, isTestFailed }: { hasChanges: boolean; isTestFailed: boolean }): string {
  if (hasChanges) return 'Save and continue'
  return isTestFailed ? 'Continue anyway' : 'Continue'
}

/** A save keeps the step only when the test of its own service failed. A step without a result, as the notifications, continues. */
export function getSaveOutcome(id: SetupStepId, results: readonly ConnectionTestResult[]): 'continue' | 'stay' {
  const { group } = getStep(id)
  return results.some((result) => result.service === group && result.isPassed === false) ? 'stay' : 'continue'
}

const PICKS = {
  sonarr: { root: 'SONARR_ROOT_FOLDER', profile: 'SONARR_QUALITY_PROFILE' },
  radarr: { root: 'RADARR_ROOT_FOLDER', profile: 'RADARR_QUALITY_PROFILE' },
} as const

/** True when the library has more than one root folder or quality profile and no value is chosen, also not in the environment. */
export function needsPick(answer: SettingsAnswer, options: SettingsOptionsAnswer, library: 'sonarr' | 'radarr'): boolean {
  const part = options[library]
  if (part === null || 'errorText' in part) return false
  const names = PICKS[library]
  const isOpen = (name: string, list: readonly unknown[]) => list.length > 1 && (answer.values[name]?.value ?? '') === ''
  return isOpen(names.root, part.rootFolders) || isOpen(names.profile, part.qualityProfiles)
}

export type PartStatus = 'set' | 'notSet' | 'failed'

export function getPartStatus(id: SetupStepId, answer: SettingsAnswer, tests: TestStates): PartStatus {
  const { group, secret } = getStep(id)
  if (group === null || secret === null || !(answer.secrets[secret]?.isSet ?? false)) return 'notSet'
  if (id === 'notifications' && answer.values.TELEGRAM_ENABLED?.value !== 'true') return 'notSet'
  const test = tests[group as keyof TestStates]
  return test?.kind === 'done' && test.isPassed === false ? 'failed' : 'set'
}

/**
 * The group of a service step, as the setup shows it: the title of the step stands above it, and the root folder and
 * the quality profile show only when the owner has to pick. Null for the end step.
 */
export function getStepGroup(answer: SettingsAnswer, edits: Edits, id: SetupStepId, isPicking: boolean): SettingsGroup | null {
  const { group, groupTitle } = getStep(id)
  const found = buildSettingsGroups(answer, edits).find((candidate) => candidate.group === group)
  if (found === undefined) return null
  return { ...found, title: groupTitle, rows: found.rows.filter((row) => isPicking || row.control !== 'choice') }
}
