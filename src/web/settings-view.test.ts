import { expect, test } from 'bun:test'
import { SETTINGS } from '../shared/settings'
import type { SettingsAnswer } from '../shared/settings'
import { buildSettingsGroups } from './settings-view'

const ANSWER: SettingsAnswer = {
  values: Object.fromEntries(
    SETTINGS.filter((setting) => !['secret', 'readOnly'].includes(setting.kind)).map((setting) => [
      setting.name,
      { value: setting.default, saved: null, fallback: setting.default },
    ]),
  ),
  secrets: {
    SONARR_API_KEY: { isSet: true, isSaved: false },
    RADARR_API_KEY: { isSet: false, isSaved: false },
    QBIT_PASSWORD: { isSet: true, isSaved: false },
    JELLYFIN_API_KEY: { isSet: false, isSaved: false },
    JACKETT_API_KEY: { isSet: true, isSaved: false },
  },
  readOnly: { PORT: '8080', DB_PATH: '/data/ongoarr.db', ALLOWED_HOSTS: '' },
  lastNotificationError: null,
  version: '9.8.7',
  sourceUrl: 'https://example.test/ongoarr/tree/v9.8.7',
}

function getRow(answer: SettingsAnswer, name: string) {
  const row = buildSettingsGroups(answer, { TELEGRAM_ENABLED: 'true' })
    .flatMap((group) => group.rows)
    .find((candidate) => candidate.name === name)
  if (row === undefined) throw new Error(`No row for ${name}.`)
  return row
}

test('the groups follow the services, then the checks, the notifications and the read-only values', () => {
  expect(buildSettingsGroups(ANSWER, {}).map((group) => group.title)).toEqual([
    'Sonarr',
    'Radarr',
    'qBittorrent',
    'Jellyfin',
    'Jackett and providers',
    'Checks',
    'Notifications',
    'Updates',
    'Read-only values',
  ])
})

test('every setting of the table has a row with a plain label', () => {
  const withRadarr = { ...ANSWER, secrets: { ...ANSWER.secrets, RADARR_API_KEY: { isSet: true, isSaved: false } } }
  const rows = buildSettingsGroups(withRadarr, { TELEGRAM_ENABLED: 'true' }).flatMap((group) => group.rows)

  expect(rows.map((row) => row.name)).toEqual(SETTINGS.map((setting) => setting.name))
  expect(getRow(ANSWER, 'SONARR_URL').label).toBe('Address')
  expect(getRow(ANSWER, 'SONARR_API_KEY').label).toBe('API key')
  expect(getRow(ANSWER, 'CHECK_INTERVAL_MINUTES').label).toBe('Check interval in minutes')
})

test('a secret says whether it is saved, set in the environment or not set', () => {
  const saved = { ...ANSWER, secrets: { ...ANSWER.secrets, QBIT_PASSWORD: { isSet: true, isSaved: true } } }

  expect(getRow(saved, 'QBIT_PASSWORD').text).toBe('Saved. Type a new value to replace it.')
  expect(getRow(ANSWER, 'SONARR_API_KEY').text).toBe('Set in the environment. Type a value to replace it.')
  expect(getRow(ANSWER, 'JELLYFIN_API_KEY').text).toBe('Not set')
})

test('only a saved secret can be removed', () => {
  const answer = { ...ANSWER, secrets: { ...ANSWER.secrets, QBIT_PASSWORD: { isSet: true, isSaved: true } } }

  expect(getRow(answer, 'QBIT_PASSWORD').isSaved).toBe(true)
  expect(getRow(answer, 'SONARR_API_KEY').isSaved).toBe(false)
})

test('an empty field shows the fallback as its placeholder', () => {
  const answer = {
    ...ANSWER,
    values: {
      ...ANSWER.values,
      SONARR_URL: { value: 'http://192.168.1.20:8989', saved: null, fallback: 'http://192.168.1.20:8989' },
    },
  }

  expect(getRow(answer, 'SONARR_URL')).toMatchObject({ control: 'text', placeholder: 'http://192.168.1.20:8989' })
  expect(getRow(ANSWER, 'CHECK_INTERVAL_MINUTES').placeholder).toBe('60')
})

test('a root folder or a quality profile is a choice, and the Radarr choices show only with a Radarr key', () => {
  const withKey = { ...ANSWER, secrets: { ...ANSWER.secrets, RADARR_API_KEY: { isSet: true, isSaved: false } } }
  const names = (answer: SettingsAnswer) => buildSettingsGroups(answer, {}).flatMap((group) => group.rows.map((row) => row.name))

  expect(getRow(ANSWER, 'SONARR_ROOT_FOLDER').control).toBe('choice')
  expect(getRow(withKey, 'RADARR_QUALITY_PROFILE').control).toBe('choice')
  expect(names(ANSWER)).not.toContain('RADARR_ROOT_FOLDER')
  expect(names(ANSWER)).not.toContain('RADARR_QUALITY_PROFILE')
  expect(names(withKey)).toContain('RADARR_ROOT_FOLDER')
})

test('the providers have check boxes, a secret has a field that only writes, and the read-only values have a text', () => {
  expect(getRow(ANSWER, 'PROVIDERS').control).toBe('providers')
  expect(getRow(ANSWER, 'SONARR_API_KEY').control).toBe('secret')
  expect(getRow(ANSWER, 'PORT').control).toBe('static')
  expect(getRow(ANSWER, 'RUTRACKER_FORUMS').control).toBe('text')
})

test('the read-only values show their text, and a missing limit of the hosts reads as every host', () => {
  const limited = { ...ANSWER, readOnly: { ...ANSWER.readOnly, ALLOWED_HOSTS: 'ongoarr.test,[::1]' } }

  expect(getRow(ANSWER, 'PORT')).toMatchObject({ text: '8080', control: 'static' })
  expect(getRow(ANSWER, 'DB_PATH').text).toBe('/data/ongoarr.db')
  expect(getRow(ANSWER, 'ALLOWED_HOSTS')).toMatchObject({ label: 'Allowed hosts', control: 'static', text: 'Every host' })
  expect(getRow(limited, 'ALLOWED_HOSTS').text).toBe('ongoarr.test,[::1]')
})

test('only the group of the read-only values has a hint, and it names the environment variables', () => {
  const groups = buildSettingsGroups(ANSWER, {})

  expect(groups.find(({ group }) => group === 'readOnly')!.hint).toBe(
    'Only the environment variables PORT, DB_PATH and ALLOWED_HOSTS change these values.',
  )
  expect(groups.filter(({ hint }) => hint !== null)).toHaveLength(1)
})

test('the notifications have a main switch, the token as a secret, the chat id, five kinds as switches and the page address', () => {
  const group = buildSettingsGroups(ANSWER, { TELEGRAM_ENABLED: 'true' }).find(({ group }) => group === 'notifications')!

  expect(group.rows.map(({ name, control }) => [name, control])).toEqual([
    ['TELEGRAM_ENABLED', 'switch'],
    ['TELEGRAM_BOT_TOKEN', 'secret'],
    ['TELEGRAM_CHAT_ID', 'text'],
    ['NOTIFY_NEW_CONTENT', 'switch'],
    ['NOTIFY_FAILED_JOBS', 'switch'],
    ['NOTIFY_NEW_CANDIDATES', 'switch'],
    ['NOTIFY_STALLED_SERIES', 'switch'],
    ['PAGE_URL', 'text'],
  ])
  expect(group.rows.find(({ name }) => name === 'PAGE_URL')!.label).toBe('Address of this page')
  expect(getRow(ANSWER, 'NOTIFY_NEW_CONTENT').help).toBe('Sends a message when a job imports a file.')
})

test('the address of the last browser is the placeholder of the page address', () => {
  const answer = { ...ANSWER, values: { ...ANSWER.values, PAGE_URL: { value: '', saved: null, fallback: 'http://ongoarr.example.test' } } }

  expect(getRow(answer, 'PAGE_URL').placeholder).toBe('http://ongoarr.example.test')
})

test('only the group of the notifications carries the last error', () => {
  const lastNotificationError = { text: 'Telegram refused the message: Unauthorized.', at: '2026-10-13T08:00:00+00:00' }
  const groups = buildSettingsGroups({ ...ANSWER, lastNotificationError }, { TELEGRAM_ENABLED: 'true' })

  expect(groups.filter((group) => group.lastError !== null).map((group) => group.group)).toEqual(['notifications'])
  expect(groups.find((group) => group.group === 'notifications')!.lastError).toEqual(lastNotificationError)
})

test('while the main switch is off, the notifications show only that switch and no last error', () => {
  const lastNotificationError = { text: 'Telegram refused the message: Unauthorized.', at: '2026-10-13T08:00:00+00:00' }
  const group = buildSettingsGroups({ ...ANSWER, lastNotificationError }, {}).find(({ group }) => group === 'notifications')!

  expect(group.rows.map((row) => row.name)).toEqual(['TELEGRAM_ENABLED'])
  expect(group.lastError).toBeNull()
})

test('the update check is a switch with a help sentence', () => {
  const row = getRow(ANSWER, 'CHECK_FOR_UPDATES')

  expect(row.control).toBe('switch')
  expect(row.label).toBe('Check for updates')
  expect(row.help).toBe('Asks GitHub one time per day whether a newer version of Ongoarr exists.')
})
