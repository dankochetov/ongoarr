import { expect, test } from 'bun:test'
import { SETTINGS } from '../shared/settings'
import type { SettingsAnswer, SettingsOptionsAnswer } from './api'
import {
  SETUP_STEPS,
  getFirstStep,
  getMainLabel,
  getNextStep,
  getPartStatus,
  getPreviousStep,
  getSaveOutcome,
  getStepGroup,
  getStepNames,
  getStepNumber,
  needsPick,
} from './setup'

function createAnswer(options: { saved?: Record<string, string>; fallbacks?: Record<string, string>; secretsSet?: string[] } = {}): SettingsAnswer {
  const { saved = {}, fallbacks = {}, secretsSet = [] } = options
  return {
    values: Object.fromEntries(
      SETTINGS.filter((setting) => !['secret', 'readOnly'].includes(setting.kind)).map((setting) => {
        const fallback = fallbacks[setting.name] ?? setting.default
        return [setting.name, { value: saved[setting.name] ?? fallback, saved: saved[setting.name] ?? null, fallback }]
      }),
    ),
    secrets: Object.fromEntries(SETTINGS.filter((setting) => setting.kind === 'secret').map((setting) => [setting.name, { isSet: secretsSet.includes(setting.name), isSaved: false }])),
    readOnly: {},
    lastNotificationError: null,
    version: '9.8.7',
    sourceUrl: 'https://example.test/ongoarr/tree/v9.8.7',
  }
}

const TWO = [
  { id: 1, name: 'one' },
  { id: 2, name: 'two' },
]
const ONE = [{ id: 1, name: 'one' }]

test('the steps come in the order of the setup and end with the summary', () => {
  expect(SETUP_STEPS.map((step) => step.id)).toEqual(['sonarr', 'qbittorrent', 'jackett', 'radarr', 'jellyfin', 'notifications', 'end'])
  expect(SETUP_STEPS.filter((step) => step.isRequired).map((step) => step.id)).toEqual(['sonarr', 'qbittorrent', 'jackett'])
})

test('the setup starts at the first required step whose secret is missing', () => {
  expect(getFirstStep(['SONARR_API_KEY', 'QBIT_PASSWORD', 'JACKETT_API_KEY'])).toBe('sonarr')
  expect(getFirstStep(['JACKETT_API_KEY', 'QBIT_PASSWORD'])).toBe('qbittorrent')
  expect(getFirstStep(['JACKETT_API_KEY'])).toBe('jackett')
  expect(getFirstStep([])).toBe('sonarr')
})

test('next and back walk the steps and stop at the ends', () => {
  expect(getNextStep('sonarr')).toBe('qbittorrent')
  expect(getNextStep('notifications')).toBe('end')
  expect(getNextStep('end')).toBeNull()
  expect(getPreviousStep('sonarr')).toBeNull()
  expect(getPreviousStep('end')).toBe('notifications')
  expect(getStepNumber('radarr')).toBe(4)
})

test('a step owns the settings of its group', () => {
  expect(getStepNames('sonarr')).toEqual(['SONARR_URL', 'SONARR_API_KEY', 'SONARR_ROOT_FOLDER', 'SONARR_QUALITY_PROFILE'])
  expect(getStepNames('end')).toEqual([])
})

test('the main button says what it does', () => {
  expect(getMainLabel({ hasChanges: true, isTestFailed: false })).toBe('Save and continue')
  expect(getMainLabel({ hasChanges: false, isTestFailed: false })).toBe('Continue')
  expect(getMainLabel({ hasChanges: false, isTestFailed: true })).toBe('Continue anyway')
  expect(getMainLabel({ hasChanges: true, isTestFailed: true })).toBe('Save and continue')
})

test('a save keeps the step only when the test of its service failed', () => {
  expect(getSaveOutcome('sonarr', [{ service: 'sonarr', isPassed: true, message: 'ok' }])).toBe('continue')
  expect(getSaveOutcome('sonarr', [{ service: 'sonarr', isPassed: false, message: 'no' }])).toBe('stay')
  expect(getSaveOutcome('sonarr', [{ service: 'sonarr', isPassed: null, message: 'off' }])).toBe('continue')
  expect(getSaveOutcome('sonarr', [{ service: 'qbittorrent', isPassed: false, message: 'no' }])).toBe('continue')
  expect(getSaveOutcome('notifications', [])).toBe('continue')
})

test('the pick shows when the library has several values and none is chosen', () => {
  const answer = createAnswer()
  expect(needsPick(answer, { sonarr: { rootFolders: ONE, qualityProfiles: TWO }, radarr: null }, 'sonarr')).toBe(true)
  expect(needsPick(answer, { sonarr: { rootFolders: TWO, qualityProfiles: ONE }, radarr: null }, 'sonarr')).toBe(true)
  expect(needsPick(answer, { sonarr: { rootFolders: ONE, qualityProfiles: ONE }, radarr: null }, 'sonarr')).toBe(false)
})

test('a value from the environment or a saved value counts as a pick', () => {
  const options: SettingsOptionsAnswer = { sonarr: { rootFolders: TWO, qualityProfiles: TWO }, radarr: null }
  expect(needsPick(createAnswer({ fallbacks: { SONARR_ROOT_FOLDER: 'one', SONARR_QUALITY_PROFILE: 'two' } }), options, 'sonarr')).toBe(false)
  expect(needsPick(createAnswer({ saved: { SONARR_ROOT_FOLDER: 'one' } }), options, 'sonarr')).toBe(true)
  expect(needsPick(createAnswer({ saved: { SONARR_ROOT_FOLDER: 'one', SONARR_QUALITY_PROFILE: 'two' } }), options, 'sonarr')).toBe(false)
})

test('a library without lists or without a key shows no pick', () => {
  const answer = createAnswer()
  expect(needsPick(answer, { sonarr: { errorText: 'down' }, radarr: null }, 'sonarr')).toBe(false)
  expect(needsPick(answer, { sonarr: { rootFolders: TWO, qualityProfiles: TWO }, radarr: null }, 'radarr')).toBe(false)
  expect(needsPick(answer, { sonarr: { rootFolders: ONE, qualityProfiles: ONE }, radarr: { rootFolders: TWO, qualityProfiles: ONE } }, 'radarr')).toBe(true)
})

test('a part is set, not set, or failed its last test', () => {
  const answer = createAnswer({ secretsSet: ['SONARR_API_KEY', 'QBIT_PASSWORD'] })
  expect(getPartStatus('sonarr', answer, {})).toBe('set')
  expect(getPartStatus('jackett', answer, {})).toBe('notSet')
  expect(getPartStatus('qbittorrent', answer, { qbittorrent: { kind: 'done', isPassed: false, message: 'no' } })).toBe('failed')
  expect(getPartStatus('qbittorrent', answer, { qbittorrent: { kind: 'done', isPassed: true, message: 'ok' } })).toBe('set')
})

test('notifications are set only when they are on and have a token', () => {
  const withToken = createAnswer({ secretsSet: ['TELEGRAM_BOT_TOKEN'] })
  expect(getPartStatus('notifications', withToken, {})).toBe('notSet')
  expect(getPartStatus('notifications', createAnswer({ saved: { TELEGRAM_ENABLED: 'true' }, secretsSet: ['TELEGRAM_BOT_TOKEN'] }), {})).toBe('set')
  expect(getPartStatus('notifications', createAnswer({ saved: { TELEGRAM_ENABLED: 'true' } }), {})).toBe('notSet')
})

test('a step shows its group without the choices until the owner has to pick', () => {
  const answer = createAnswer({ secretsSet: ['RADARR_API_KEY'] })
  const rowNames = (isPicking: boolean) => getStepGroup(answer, {}, 'radarr', isPicking)!.rows.map((row) => row.name)

  expect(rowNames(false)).toEqual(['RADARR_URL', 'RADARR_API_KEY'])
  expect(rowNames(true)).toEqual(['RADARR_URL', 'RADARR_API_KEY', 'RADARR_ROOT_FOLDER', 'RADARR_QUALITY_PROFILE'])
  expect(getStepGroup(answer, {}, 'radarr', false)!.title).toBe('Connection')
  expect(getStepGroup(answer, {}, 'end', false)).toBeNull()
})

test('the notifications step shows only the main switch while it is off', () => {
  const answer = createAnswer()

  expect(getStepGroup(answer, {}, 'notifications', false)!.rows.map((row) => row.name)).toEqual(['TELEGRAM_ENABLED'])
  expect(getStepGroup(answer, { TELEGRAM_ENABLED: 'true' }, 'notifications', false)!.rows.length).toBeGreaterThan(1)
})
