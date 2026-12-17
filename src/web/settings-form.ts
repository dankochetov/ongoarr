import { PROVIDER_NAMES, SETTINGS, getSecretText } from '../shared/settings'
import type { SaveSettingsRequest, SettingsAnswer, SettingsOptionsAnswer } from './api'

export type Edits = Record<string, string>

export type SaveFailure = { errorText: string; setting: string | null }

type Provider = (typeof PROVIDER_NAMES)[number]

function getSavedText(answer: SettingsAnswer, name: string): string {
  return answer.values[name]?.saved ?? ''
}

export function getFieldText(answer: SettingsAnswer, edits: Edits, name: string): string {
  return edits[name] ?? getSavedText(answer, name)
}

export function setEdit(answer: SettingsAnswer, edits: Edits, name: string, text: string): Edits {
  const { [name]: _removed, ...others } = edits
  return text === getSavedText(answer, name) ? others : { ...others, [name]: text }
}

const SECRET_NAMES: ReadonlySet<string> = new Set(SETTINGS.filter((setting) => setting.kind === 'secret').map((setting) => setting.name))

export function getChangedValues(answer: SettingsAnswer, edits: Edits): Record<string, string> {
  const changed: Record<string, string> = {}
  for (const [name, text] of Object.entries(edits)) {
    if (SECRET_NAMES.has(name)) continue
    if (text.trim() !== getSavedText(answer, name)) changed[name] = text.trim()
  }
  return changed
}

export function getTypedSecrets(edits: Edits): Record<string, string> {
  const typed: Record<string, string> = {}
  for (const [name, text] of Object.entries(edits)) {
    const secret = getSecretText(name, text)
    if (SECRET_NAMES.has(name) && secret !== '') typed[name] = secret
  }
  return typed
}

export function buildSettingsRequest(answer: SettingsAnswer, edits: Edits, removedSecrets: readonly string[]): SaveSettingsRequest {
  return { values: getChangedValues(answer, edits), secrets: getTypedSecrets(edits), removedSecrets: [...removedSecrets] }
}

export function hasFormChanges(answer: SettingsAnswer, edits: Edits, removedSecrets: readonly string[]): boolean {
  return (
    Object.keys(getChangedValues(answer, edits)).length > 0 ||
    Object.keys(getTypedSecrets(edits)).length > 0 ||
    removedSecrets.length > 0
  )
}

/** A short text at a secret that is in use, when the address of its service changes and the secret is not typed again. */
export function getSecretHint(answer: SettingsAnswer, edits: Edits, name: string): string | null {
  const secret = SETTINGS.find((setting) => setting.name === name)
  const address = SETTINGS.find((setting) => setting.kind === 'url' && setting.group === secret?.group)
  if (address === undefined || !answer.secrets[name]?.isSet || name in getTypedSecrets(edits)) return null
  if (!(address.name in getChangedValues(answer, edits))) return null
  return 'The address changed. Type this secret again before you save.'
}

function parseProviders(text: string): Set<Provider> {
  const names = text.split(',').map((name) => name.trim())
  return new Set(PROVIDER_NAMES.filter((provider) => names.includes(provider)))
}

export function getShownProviders(answer: SettingsAnswer, edits: Edits): ReadonlySet<Provider> {
  const text = getFieldText(answer, edits, 'PROVIDERS')
  return parseProviders(text.trim() === '' ? (answer.values.PROVIDERS?.fallback ?? '') : text)
}

/**
 * The text of the field after the owner turns one provider on or off. A choice that equals the saved list gives the
 * saved text, and a choice that equals the fallback gives an empty text. At least one provider stays on, because an empty list would silently mean the fallback.
 */
export function toggleProvider(answer: SettingsAnswer, edits: Edits, provider: Provider, isOn: boolean): string {
  const shown = new Set(getShownProviders(answer, edits))
  if (isOn) shown.add(provider)
  else shown.delete(provider)
  if (shown.size === 0) return getFieldText(answer, edits, 'PROVIDERS')
  const isSame = (other: ReadonlySet<Provider>) => shown.size === other.size && [...shown].every((name) => other.has(name))
  const saved = getSavedText(answer, 'PROVIDERS')
  if (saved !== '' && isSame(parseProviders(saved))) return saved
  if (isSame(parseProviders(answer.values.PROVIDERS?.fallback ?? ''))) return ''
  return PROVIDER_NAMES.filter((name) => shown.has(name)).join(',')
}

export function getShownSwitch(answer: SettingsAnswer, edits: Edits, name: string): boolean {
  const text = getFieldText(answer, edits, name).trim()
  return (text === '' ? answer.values[name]?.fallback : text) === 'true'
}

/** The text of the field after the owner moves a switch. The saved state gives the saved text, and the fallback an empty text. */
export function toggleSwitch(answer: SettingsAnswer, name: string, isOn: boolean): string {
  const text = isOn ? 'true' : 'false'
  if (text === getSavedText(answer, name)) return text
  return text === answer.values[name]?.fallback ? '' : text
}

const CHOICE_LISTS = {
  SONARR_ROOT_FOLDER: { library: 'sonarr', list: 'rootFolders' },
  SONARR_QUALITY_PROFILE: { library: 'sonarr', list: 'qualityProfiles' },
  RADARR_ROOT_FOLDER: { library: 'radarr', list: 'rootFolders' },
  RADARR_QUALITY_PROFILE: { library: 'radarr', list: 'qualityProfiles' },
} as const

export type ChoiceView =
  | { kind: 'list'; selected: string; entries: { value: string; label: string }[] }
  | { kind: 'text'; text: string; reason: string | null }

/**
 * How a root folder or a quality profile shows. A list shows only when the library gave it. Until then, or when the
 * library cannot be reached, the field shows its text, and the form keeps the text as it is. The service uses the one
 * value of a library that has no other, so the empty entry shows that value.
 */
export function getChoiceView(answer: SettingsAnswer, options: SettingsOptionsAnswer | null, edits: Edits, name: string): ChoiceView {
  const current = getFieldText(answer, edits, name)
  const fallback = answer.values[name]?.fallback ?? ''
  const environmentLabel = fallback === '' ? null : `${fallback} (value of the environment)`
  const source = CHOICE_LISTS[name as keyof typeof CHOICE_LISTS]
  const part = options?.[source.library] ?? null
  if (part === null) return { kind: 'text', text: current || environmentLabel || 'Loading.', reason: null }
  if ('errorText' in part) {
    return { kind: 'text', text: current || environmentLabel || 'Not picked', reason: `The list is not available. ${part.errorText}` }
  }
  const list = part[source.list]
  const found = list.find((option) => option.name === current || String(option.id) === current)
  const selected = found?.name ?? current
  const isOnlyValue = list.length === 1 && environmentLabel === null
  const entries = isOnlyValue
    ? [{ value: found === undefined ? '' : found.name, label: list[0]!.name }]
    : [{ value: '', label: environmentLabel ?? 'Not picked' }, ...list.map((option) => ({ value: option.name, label: option.name }))]
  if (current !== '' && found === undefined) entries.push({ value: current, label: `${current} (not found)` })
  return { kind: 'list', selected, entries }
}

const LIBRARY_ACCESS_NAMES: ReadonlySet<string> = new Set(['SONARR_URL', 'SONARR_API_KEY', 'RADARR_URL', 'RADARR_API_KEY'])

/** The lists of a library belong to its saved address and key, so a save of one of them makes the lists old. */
export function changesLibraryAccess(request: SaveSettingsRequest): boolean {
  return [...Object.keys(request.values ?? {}), ...Object.keys(request.secrets ?? {}), ...(request.removedSecrets ?? [])].some((name) => LIBRARY_ACCESS_NAMES.has(name))
}
