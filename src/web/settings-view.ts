import { SETTINGS, SETTING_GROUP_TITLES } from '../shared/settings'
import type { SettingGroup, SettingsAnswer } from '../shared/settings'
import { getShownSwitch } from './settings-form'
import type { Edits } from './settings-form'

export type SettingRow = {
  name: string
  label: string
  control: 'text' | 'secret' | 'providers' | 'choice' | 'switch' | 'static'
  text: string
  /** What an empty field stands for: the value of the environment or the default. */
  placeholder: string
  isSaved: boolean
  help: string
}

export type SettingsGroup = {
  group: SettingGroup
  title: string
  rows: SettingRow[]
  /** A sentence under the title of the group. */
  hint: string | null
  /** The last error of a notification. Only the group of the notifications has it. */
  lastError: { text: string; at: string } | null
}

const SWITCH_HELP: Record<string, string> = {
  TELEGRAM_ENABLED: 'Turns all notifications on or off. It needs a bot token and a chat id.',
  NOTIFY_NEW_CONTENT: 'Sends a message when a job imports a file.',
  NOTIFY_FAILED_JOBS: 'Sends a message when a job fails.',
  NOTIFY_NEW_CANDIDATES: 'Sends one message for a series or a movie when a round finds new candidates for it.',
  NOTIFY_STALLED_SERIES: 'Sends a message when a followed series becomes stalled.',
  NOTIFY_CANDIDATE_NAMES: "Belongs to 'New candidates'. Adds the names of the first three candidates to its message.",
}

const NOT_SET_TEXT = 'Not set'
const SAVED_SECRET_TEXT = 'Saved. Type a new value to replace it.'
const ENVIRONMENT_SECRET_TEXT = 'Set in the environment. Type a value to replace it.'
const EVERY_HOST_TEXT = 'Every host'

const READ_ONLY_NAMES = SETTINGS.filter((setting) => setting.kind === 'readOnly').map((setting) => setting.name)
const READ_ONLY_HINT = `Only the environment variables ${READ_ONLY_NAMES.slice(0, -1).join(', ')} and ${READ_ONLY_NAMES.at(-1)} change these values.`

function getRow(answer: SettingsAnswer, setting: (typeof SETTINGS)[number]): SettingRow {
  const { name, label, kind } = setting
  const row = { name, label, text: '', placeholder: '', isSaved: false, help: '' }
  if (kind === 'secret') {
    const { isSet = false, isSaved = false } = answer.secrets[name] ?? {}
    const text = !isSet ? NOT_SET_TEXT : isSaved ? SAVED_SECRET_TEXT : ENVIRONMENT_SECRET_TEXT
    return { ...row, control: 'secret', text, isSaved }
  }
  if (kind === 'readOnly') {
    const text = answer.readOnly[name] || (name === 'ALLOWED_HOSTS' ? EVERY_HOST_TEXT : '')
    return { ...row, control: 'static', text }
  }
  if (kind === 'switch') return { ...row, control: 'switch', help: SWITCH_HELP[name] ?? '' }
  if (name === 'PROVIDERS') return { ...row, control: 'providers' }
  if (kind === 'choice') return { ...row, control: 'choice' }
  return { ...row, control: 'text', placeholder: answer.values[name]?.fallback ?? '' }
}

/** While the main switch of the form is off, the group of the notifications holds only that switch. */
export function buildSettingsGroups(answer: SettingsAnswer, edits: Edits): SettingsGroup[] {
  const areNotificationsOn = getShownSwitch(answer, edits, 'TELEGRAM_ENABLED')
  const groups: SettingsGroup[] = []
  for (const setting of SETTINGS) {
    const isRadarrChoice = setting.group === 'radarr' && setting.kind === 'choice'
    if (isRadarrChoice && !answer.secrets.RADARR_API_KEY?.isSet) continue
    if (setting.group === 'notifications' && setting.name !== 'TELEGRAM_ENABLED' && !areNotificationsOn) continue
    let group = groups.find((candidate) => candidate.group === setting.group)
    if (group === undefined) {
      const lastError = setting.group === 'notifications' && areNotificationsOn ? answer.lastNotificationError : null
      const hint = setting.group === 'readOnly' ? READ_ONLY_HINT : null
      group = { group: setting.group, title: SETTING_GROUP_TITLES[setting.group], rows: [], hint, lastError }
      groups.push(group)
    }
    group.rows.push(getRow(answer, setting))
  }
  return groups
}

/** True when the refusal belongs to a field that the groups show. Any other refusal shows in the foot. */
export function hasFieldFailure(groups: readonly SettingsGroup[], failure: { setting: string | null } | null): boolean {
  return failure !== null && groups.some((group) => group.rows.some((row) => row.name === failure.setting && row.control !== 'static'))
}
