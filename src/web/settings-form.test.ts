import { expect, test } from 'bun:test'
import { SETTINGS } from '../shared/settings'
import type { SettingsAnswer, SettingsOptionsAnswer } from './api'
import { buildSettingsRequest, changesLibraryAccess, getChoiceView, getChangedValues, getFieldText, getSecretHint, getShownProviders, getShownSwitch, getTypedSecrets, hasFormChanges, setEdit, toggleProvider, toggleSwitch } from './settings-form'

function createAnswer(saved: Record<string, string> = {}, fallbacks: Record<string, string> = {}): SettingsAnswer {
  return {
    values: Object.fromEntries(
      SETTINGS.filter((setting) => !['secret', 'readOnly'].includes(setting.kind)).map((setting) => [
        setting.name,
        { value: saved[setting.name] ?? setting.default, saved: saved[setting.name] ?? null, fallback: fallbacks[setting.name] ?? setting.default },
      ]),
    ),
    secrets: {},
    readOnly: {},
    lastNotificationError: null,
    version: '9.8.7',
    sourceUrl: 'https://example.test/ongoarr/tree/v9.8.7',
  }
}

test('a field holds the saved value until the owner types, and an empty field holds nothing', () => {
  const answer = createAnswer({ QBIT_USERNAME: 'owner' })

  expect(getFieldText(answer, {}, 'QBIT_USERNAME')).toBe('owner')
  expect(getFieldText(answer, {}, 'SONARR_URL')).toBe('')
  expect(getFieldText(answer, { QBIT_USERNAME: 'other' }, 'QBIT_USERNAME')).toBe('other')
})

test('only a text that differs from the saved value counts as a change, and the request holds it trimmed', () => {
  const answer = createAnswer({ QBIT_USERNAME: 'owner' })

  expect(getChangedValues(answer, {})).toEqual({})
  expect(getChangedValues(answer, { QBIT_USERNAME: ' owner ' })).toEqual({})
  expect(getChangedValues(answer, { QBIT_USERNAME: ' other ', SONARR_ROOT_FOLDER: '/media' })).toEqual({
    QBIT_USERNAME: 'other',
    SONARR_ROOT_FOLDER: '/media',
  })
  expect(getChangedValues(answer, { QBIT_USERNAME: '' })).toEqual({ QBIT_USERNAME: '' })
  expect(getChangedValues(answer, { SONARR_ROOT_FOLDER: '  ' })).toEqual({})
})

test('typing the saved text again removes the edit, and a space at the end stays while the owner types', () => {
  const answer = createAnswer({ QBIT_USERNAME: 'owner' })

  expect(setEdit(answer, { QBIT_USERNAME: 'owne' }, 'QBIT_USERNAME', 'owner')).toEqual({})
  expect(setEdit(answer, {}, 'QBIT_USERNAME', 'owner ')).toEqual({ QBIT_USERNAME: 'owner ' })
})

test('providers without a saved value show the fallback', () => {
  const answer = createAnswer({}, { PROVIDERS: 'nyaa, rutracker' })

  expect([...getShownProviders(answer, {})]).toEqual(['rutracker', 'nyaa'])
})

test('a saved list of providers shows instead of the fallback', () => {
  const answer = createAnswer({ PROVIDERS: 'kinozal' })

  expect([...getShownProviders(answer, {})]).toEqual(['kinozal'])
})

test('a choice that equals the fallback gives an empty text, so the way back to the fallback is one click', () => {
  const answer = createAnswer({ PROVIDERS: 'kinozal' })

  const turnedOff = toggleProvider(createAnswer(), {}, 'nyaa', false)
  expect(turnedOff).toBe('rutracker,kinozal')
  expect(toggleProvider(answer, {}, 'rutracker', true)).toBe('rutracker,kinozal')
  expect(toggleProvider(createAnswer(), { PROVIDERS: turnedOff }, 'nyaa', true)).toBe('')
})

test('the last provider cannot be turned off', () => {
  const answer = createAnswer({ PROVIDERS: 'kinozal' })

  expect(toggleProvider(answer, {}, 'kinozal', false)).toBe('kinozal')
})

function createAnswerWithSecrets(): SettingsAnswer {
  return {
    ...createAnswer(),
    secrets: {
      SONARR_API_KEY: { isSet: true, isSaved: false },
      RADARR_API_KEY: { isSet: false, isSaved: false },
      QBIT_PASSWORD: { isSet: true, isSaved: true },
    },
  }
}

test('a typed secret is a change of its own and never goes into the values', () => {
  const answer = createAnswerWithSecrets()
  const edits = { SONARR_API_KEY: ' invented-key ', QBIT_PASSWORD: ' pass word ', JELLYFIN_API_KEY: '  ' }

  expect(getChangedValues(answer, edits)).toEqual({})
  expect(getTypedSecrets(edits)).toEqual({ SONARR_API_KEY: 'invented-key', QBIT_PASSWORD: ' pass word ' })
  expect(hasFormChanges(answer, {}, [])).toBe(false)
  expect(hasFormChanges(answer, { JELLYFIN_API_KEY: '  ' }, [])).toBe(false)
  expect(hasFormChanges(answer, edits, [])).toBe(true)
  expect(hasFormChanges(answer, {}, ['QBIT_PASSWORD'])).toBe(true)
})

test('a changed address asks for the secret of its service again, until the owner types it', () => {
  const answer = createAnswerWithSecrets()
  const changed = { SONARR_URL: 'http://other-host:8989', RADARR_URL: 'http://other-radarr:7878' }

  expect(getSecretHint(answer, {}, 'SONARR_API_KEY')).toBeNull()
  expect(getSecretHint(answer, changed, 'SONARR_API_KEY')).toContain('Type this secret again')
  expect(getSecretHint(answer, { ...changed, SONARR_API_KEY: 'invented-key' }, 'SONARR_API_KEY')).toBeNull()
  expect(getSecretHint(answer, changed, 'RADARR_API_KEY')).toBeNull()
})

const LISTS = {
  rootFolders: [{ id: 1, name: '/media/series' }, { id: 2, name: '/media/anime' }],
  qualityProfiles: [{ id: 4, name: 'HD' }],
}
const OPTIONS: SettingsOptionsAnswer = { sonarr: LISTS, radarr: { errorText: 'Radarr did not answer. Check RADARR_URL.' } }

test('a choice offers the values of the library and an empty entry, and selects the saved name', () => {
  const view = getChoiceView(createAnswer({ SONARR_ROOT_FOLDER: '/media/anime' }), OPTIONS, {}, 'SONARR_ROOT_FOLDER')

  expect(view).toEqual({
    kind: 'list',
    selected: '/media/anime',
    entries: [
      { value: '', label: 'Not picked' },
      { value: '/media/series', label: '/media/series' },
      { value: '/media/anime', label: '/media/anime' },
    ],
  })
})

test('a library with one value shows that value one time, saved or not', () => {
  const getView = (saved: Record<string, string>) => getChoiceView(createAnswer(saved), OPTIONS, {}, 'SONARR_QUALITY_PROFILE')

  expect(getView({})).toEqual({ kind: 'list', selected: '', entries: [{ value: '', label: 'HD' }] })
  expect(getView({ SONARR_QUALITY_PROFILE: 'HD' })).toEqual({ kind: 'list', selected: 'HD', entries: [{ value: 'HD', label: 'HD' }] })
  expect(getView({ SONARR_QUALITY_PROFILE: 'Old' })).toEqual({
    kind: 'list',
    selected: 'Old',
    entries: [{ value: '', label: 'HD' }, { value: 'Old', label: 'Old (not found)' }],
  })
})

test('an empty choice with a value in the environment names that value', () => {
  const answer = createAnswer({}, { SONARR_QUALITY_PROFILE: 'HD' })

  const view = getChoiceView(answer, OPTIONS, {}, 'SONARR_QUALITY_PROFILE')

  expect(view).toMatchObject({ selected: '' })
  expect(view.kind === 'list' && view.entries[0]).toEqual({ value: '', label: 'HD (value of the environment)' })
})

test('a saved id selects the entry with that id and is no change', () => {
  const answer = createAnswer({ SONARR_QUALITY_PROFILE: '4' })

  const view = getChoiceView(answer, OPTIONS, {}, 'SONARR_QUALITY_PROFILE')

  expect(view).toMatchObject({ kind: 'list', selected: 'HD' })
  expect(hasFormChanges(answer, {}, [])).toBe(false)
})

test('a saved value that the library no longer has stays selected and is marked as not found', () => {
  const view = getChoiceView(createAnswer({ SONARR_ROOT_FOLDER: '/old' }), OPTIONS, {}, 'SONARR_ROOT_FOLDER')

  expect(view).toMatchObject({ kind: 'list', selected: '/old' })
  expect(view.kind === 'list' && view.entries.at(-1)).toEqual({ value: '/old', label: '/old (not found)' })
})

test('while the lists load, the field shows the saved value, or the fallback, as text', () => {
  expect(getChoiceView(createAnswer({ SONARR_ROOT_FOLDER: '/media/anime' }), null, {}, 'SONARR_ROOT_FOLDER')).toEqual({
    kind: 'text',
    text: '/media/anime',
    reason: null,
  })
  expect(getChoiceView(createAnswer(), null, {}, 'SONARR_ROOT_FOLDER')).toEqual({ kind: 'text', text: 'Loading.', reason: null })
})

test('a library that cannot be reached shows the value as text with the reason', () => {
  const view = getChoiceView(createAnswer({ RADARR_ROOT_FOLDER: '/movies' }), OPTIONS, {}, 'RADARR_ROOT_FOLDER')

  expect(view).toEqual({ kind: 'text', text: '/movies', reason: 'The list is not available. Radarr did not answer. Check RADARR_URL.' })
})

test('only a save that touches an address or a key of a library asks for the lists again', () => {
  expect(changesLibraryAccess({ values: { SONARR_URL: 'http://a' }, secrets: {}, removedSecrets: [] })).toBe(true)
  expect(changesLibraryAccess({ values: {}, secrets: { RADARR_API_KEY: 'invented' }, removedSecrets: [] })).toBe(true)
  expect(changesLibraryAccess({ values: {}, secrets: {}, removedSecrets: ['SONARR_API_KEY'] })).toBe(true)
  expect(changesLibraryAccess({ values: { QBIT_USERNAME: 'owner', SONARR_ROOT_FOLDER: '/x' }, secrets: {}, removedSecrets: [] })).toBe(false)
})

test('the request of the form holds the changed values, the typed secrets and the removals', () => {
  const answer = createAnswer({ QBIT_USERNAME: 'owner' })

  expect(buildSettingsRequest(answer, {}, [])).toEqual({ values: {}, secrets: {}, removedSecrets: [] })
  expect(
    buildSettingsRequest(answer, { QBIT_USERNAME: ' other ', SONARR_API_KEY: ' typed ', QBIT_PASSWORD: ' spaced ' }, ['JACKETT_API_KEY']),
  ).toEqual({
    values: { QBIT_USERNAME: 'other' },
    secrets: { SONARR_API_KEY: 'typed', QBIT_PASSWORD: ' spaced ' },
    removedSecrets: ['JACKETT_API_KEY'],
  })
})

test('a switch shows the fallback while its field is empty, and the saved text after that', () => {
  const answer = createAnswer({ NOTIFY_NEW_CONTENT: 'false' })

  expect(getShownSwitch(answer, {}, 'NOTIFY_FAILED_JOBS')).toBe(false)
  expect(getShownSwitch(answer, {}, 'NOTIFY_NEW_CONTENT')).toBe(false)
  expect(getShownSwitch(createAnswer({}, { NOTIFY_FAILED_JOBS: 'true' }), {}, 'NOTIFY_FAILED_JOBS')).toBe(true)
  expect(getShownSwitch(answer, { NOTIFY_NEW_CONTENT: 'true' }, 'NOTIFY_NEW_CONTENT')).toBe(true)
})

test('a switch stores the other value, and moving it back gives an empty text so that the saved row goes away', () => {
  const fallbackOn = createAnswer({}, { NOTIFY_NEW_CONTENT: 'true' })
  const saved = createAnswer({ NOTIFY_NEW_CONTENT: 'false' }, { NOTIFY_NEW_CONTENT: 'true' })

  expect(toggleSwitch(fallbackOn, 'NOTIFY_NEW_CONTENT', false)).toBe('false')
  expect(toggleSwitch(fallbackOn, 'NOTIFY_NEW_CONTENT', true)).toBe('')
  expect(toggleSwitch(saved, 'NOTIFY_NEW_CONTENT', true)).toBe('')
  expect(toggleSwitch(createAnswer({}, { TELEGRAM_ENABLED: 'true' }), 'TELEGRAM_ENABLED', false)).toBe('false')
})

test('a switch that is moved away from its fallback is a change, and moving it back is none', () => {
  const answer = createAnswer({}, { NOTIFY_NEW_CONTENT: 'true' })
  const moved = setEdit(answer, {}, 'NOTIFY_NEW_CONTENT', toggleSwitch(answer, 'NOTIFY_NEW_CONTENT', false))

  expect(getChangedValues(answer, moved)).toEqual({ NOTIFY_NEW_CONTENT: 'false' })
  expect(getChangedValues(answer, setEdit(answer, moved, 'NOTIFY_NEW_CONTENT', toggleSwitch(answer, 'NOTIFY_NEW_CONTENT', true)))).toEqual({})
})

test('a switch whose saved text equals the fallback leaves no edit after it is moved and moved back', () => {
  const answer = createAnswer({ NOTIFY_NEW_CONTENT: 'true' }, { NOTIFY_NEW_CONTENT: 'true' })
  const moved = setEdit(answer, {}, 'NOTIFY_NEW_CONTENT', toggleSwitch(answer, 'NOTIFY_NEW_CONTENT', false))
  const movedBack = setEdit(answer, moved, 'NOTIFY_NEW_CONTENT', toggleSwitch(answer, 'NOTIFY_NEW_CONTENT', true))

  expect(getChangedValues(answer, moved)).toEqual({ NOTIFY_NEW_CONTENT: 'false' })
  expect(movedBack).toEqual({})
  expect(hasFormChanges(answer, movedBack, [])).toBe(false)
})

test('a list of providers whose saved text equals the fallback leaves no edit after a provider is turned off and on', () => {
  const answer = createAnswer({ PROVIDERS: 'rutracker,kinozal,nyaa' })
  const turnedOff = setEdit(answer, {}, 'PROVIDERS', toggleProvider(answer, {}, 'nyaa', false))
  const turnedOn = setEdit(answer, turnedOff, 'PROVIDERS', toggleProvider(answer, turnedOff, 'nyaa', true))

  expect(getChangedValues(answer, turnedOff)).toEqual({ PROVIDERS: 'rutracker,kinozal' })
  expect(turnedOn).toEqual({})
})
