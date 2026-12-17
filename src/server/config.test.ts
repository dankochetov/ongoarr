import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { getMissingSettings, getNotificationProblem, getSecrets, readConfig, readStartConfig } from './config'
import { SettingError } from './errors'

const requiredVariables = {
  SONARR_API_KEY: '3f9a1c0de5b84c7a9d2e6f1b0a4c8e77',
  QBIT_PASSWORD: 'correct horse & battery',
  JACKETT_API_KEY: 'k9x2m4q8w1z7r5t3v6y0b8n4c2j1h5g3',
}

test('only the three secrets are required, and every other variable has its default', () => {
  expect(readConfig(requiredVariables)).toEqual({
    sonarrUrl: 'http://sonarr:8989',
    sonarrApiKey: '3f9a1c0de5b84c7a9d2e6f1b0a4c8e77',
    sonarrRootFolder: '',
    sonarrQualityProfile: '',
    radarrUrl: 'http://radarr:7878',
    radarrApiKey: '',
    radarrRootFolder: '',
    radarrQualityProfile: '',
    qbittorrentUrl: 'http://qbittorrent:8081',
    qbittorrentUsername: 'admin',
    qbittorrentPassword: 'correct horse & battery',
    jackettUrl: 'http://jackett:9117',
    jackettApiKey: 'k9x2m4q8w1z7r5t3v6y0b8n4c2j1h5g3',
    jellyfinUrl: 'http://jellyfin:8096',
    jellyfinApiKey: '',
    jackettRutrackerIndexer: 'rutracker',
    jackettKinozalIndexer: 'kinozal',
    providers: ['rutracker', 'kinozal', 'nyaa'],
    rutrackerForums: [1106],
    checkIntervalMinutes: 60,
    telegramEnabled: false,
    telegramBotToken: '',
    telegramChatId: '',
    notifyNewContent: true,
    notifyFailedJobs: false,
    notifyNewCandidates: false,
    notifyCandidateNames: false,
    notifyStalledSeries: false,
    pageUrl: '',
    dbPath: '/data/ongoarr.db',
    port: 8080,
    allowedHosts: [],
  })
})

test('every variable is read under its name', () => {
  const config = readConfig({
    ...requiredVariables,
    SONARR_URL: 'http://192.168.1.20:8989',
    SONARR_ROOT_FOLDER: ' /media/series ',
    SONARR_QUALITY_PROFILE: 'HD-1080p',
    RADARR_URL: 'http://192.168.1.20:7878/',
    RADARR_API_KEY: 'r7d1a2c3e4f5a6b7c8d9e0f1a2b3c4d5',
    RADARR_ROOT_FOLDER: ' /media/movies ',
    RADARR_QUALITY_PROFILE: '4',
    QBIT_URL: 'http://192.168.1.20:8081',
    QBIT_USERNAME: 'owner',
    JACKETT_URL: 'http://192.168.1.20:9117',
    JELLYFIN_URL: 'http://192.168.1.20:8096/',
    JELLYFIN_API_KEY: ' j3k5m7q9s1u3w5y7a9c1e3g5i7k9m1o3 ',
    JACKETT_RUTRACKER_INDEXER: 'rutracker-patched',
    JACKETT_KINOZAL_INDEXER: 'kinozal-tv',
    PROVIDERS: 'kinozal, rutracker',
    RUTRACKER_FORUMS: '1106,2491',
    CHECK_INTERVAL_MINUTES: '15',
    TELEGRAM_ENABLED: 'true',
    TELEGRAM_BOT_TOKEN: ' 123456:invented-bot-token ',
    TELEGRAM_CHAT_ID: ' -1001234567890 ',
    NOTIFY_NEW_CONTENT: 'false',
    NOTIFY_FAILED_JOBS: 'true',
    NOTIFY_NEW_CANDIDATES: 'true',
    NOTIFY_CANDIDATE_NAMES: 'true',
    NOTIFY_STALLED_SERIES: 'true',
    PAGE_URL: 'https://sync.example.test/',
    DB_PATH: '/tmp/test.db',
    PORT: '8097',
    ALLOWED_HOSTS: ' Ongoarr.Example.test ',
  })

  expect(config).toEqual({
    sonarrUrl: 'http://192.168.1.20:8989',
    sonarrApiKey: '3f9a1c0de5b84c7a9d2e6f1b0a4c8e77',
    sonarrRootFolder: '/media/series',
    sonarrQualityProfile: 'HD-1080p',
    radarrUrl: 'http://192.168.1.20:7878',
    radarrApiKey: 'r7d1a2c3e4f5a6b7c8d9e0f1a2b3c4d5',
    radarrRootFolder: '/media/movies',
    radarrQualityProfile: '4',
    qbittorrentUrl: 'http://192.168.1.20:8081',
    qbittorrentUsername: 'owner',
    qbittorrentPassword: 'correct horse & battery',
    jackettUrl: 'http://192.168.1.20:9117',
    jackettApiKey: 'k9x2m4q8w1z7r5t3v6y0b8n4c2j1h5g3',
    jellyfinUrl: 'http://192.168.1.20:8096',
    jellyfinApiKey: 'j3k5m7q9s1u3w5y7a9c1e3g5i7k9m1o3',
    jackettRutrackerIndexer: 'rutracker-patched',
    jackettKinozalIndexer: 'kinozal-tv',
    providers: ['kinozal', 'rutracker'],
    rutrackerForums: [1106, 2491],
    checkIntervalMinutes: 15,
    telegramEnabled: true,
    telegramBotToken: '123456:invented-bot-token',
    telegramChatId: '-1001234567890',
    notifyNewContent: false,
    notifyFailedJobs: true,
    notifyNewCandidates: true,
    notifyCandidateNames: true,
    notifyStalledSeries: true,
    pageUrl: 'https://sync.example.test',
    dbPath: '/tmp/test.db',
    port: 8097,
    allowedHosts: ['ongoarr.example.test'],
  })
})

test('the base addresses of Sonarr, qBittorrent and Jackett lose their trailing slashes', () => {
  const config = readConfig({
    ...requiredVariables,
    SONARR_URL: 'http://sonarr:8989/',
    QBIT_URL: 'http://qbittorrent:8081//',
    JACKETT_URL: 'http://jackett:9117/jackett/',
  })

  expect(config.sonarrUrl).toBe('http://sonarr:8989')
  expect(config.qbittorrentUrl).toBe('http://qbittorrent:8081')
  expect(config.jackettUrl).toBe('http://jackett:9117/jackett')
})

test.each(['', '0', '-5', '1.5', '1e3', 'abc'])('the check interval "%s" stops the start', (value) => {
  expect(() => readConfig({ ...requiredVariables, CHECK_INTERVAL_MINUTES: value })).toThrow(
    `CHECK_INTERVAL_MINUTES must be a positive whole number of minutes, but it is "${value}". Change it in 'Settings' or in the .env file next to compose.yml.`,
  )
})

test.each(['', '0', '65536', '80.5', '1e3', 'abc'])('the port "%s" stops the start', (value) => {
  expect(() => readConfig({ ...requiredVariables, PORT: value })).toThrow(
    `PORT must be a whole number from 1 to 65535, but it is "${value}". Correct it in the .env file next to compose.yml.`,
  )
})

test.each([
  ['SONARR_API_KEY', 'API key of Sonarr'],
  ['QBIT_PASSWORD', 'password of qBittorrent'],
  ['JACKETT_API_KEY', 'API key of Jackett'],
] as const)('a missing, empty or blank %s gives a config that lists it as missing', (name, label) => {
  for (const value of [undefined, '', '   ']) {
    const config = readConfig({ ...requiredVariables, [name]: value })

    expect(getMissingSettings(config)).toEqual([{ name, label }])
  }
})

test('a config without any required secret lists all three, and a full config lists none', () => {
  expect(getMissingSettings(readConfig({})).map(({ name }) => name)).toEqual(['SONARR_API_KEY', 'QBIT_PASSWORD', 'JACKETT_API_KEY'])
  expect(getMissingSettings(readConfig(requiredVariables))).toEqual([])
})

test('a saved secret fills the setting that the environment leaves empty', () => {
  const config = readConfig({ ...requiredVariables, SONARR_API_KEY: '' }, { SONARR_API_KEY: 'invented-saved-key' })

  expect(getMissingSettings(config)).toEqual([])
  expect(config.sonarrApiKey).toBe('invented-saved-key')
})

test('the secrets of a configuration are the API keys and the qBittorrent password', () => {
  const secrets = getSecrets(readConfig({ ...requiredVariables, JELLYFIN_API_KEY: 'j3k5m7q9s1u3w5y7a9c1e3g5i7k9m1o3' }))

  // The Radarr API key is empty here, because the required variables do not set it.
  expect(secrets.toSorted()).toEqual([
    '',
    '',
    '3f9a1c0de5b84c7a9d2e6f1b0a4c8e77',
    'correct horse & battery',
    'j3k5m7q9s1u3w5y7a9c1e3g5i7k9m1o3',
    'k9x2m4q8w1z7r5t3v6y0b8n4c2j1h5g3',
  ])
})

test('a Radarr API key of only spaces counts as no key, so movies are off', () => {
  const config = readConfig({ ...requiredVariables, RADARR_API_KEY: ' ' })

  expect(config.radarrApiKey).toBe('')
})

test('the Radarr API key is a secret', () => {
  const config = readConfig({ ...requiredVariables, RADARR_API_KEY: 'r7d1a2c3e4f5a6b7c8d9e0f1a2b3c4d5' })

  expect(getSecrets(config)).toContain('r7d1a2c3e4f5a6b7c8d9e0f1a2b3c4d5')
})

test('an empty value of a list or an indexer counts like a missing value', () => {
  const config = readConfig({
    ...requiredVariables,
    PROVIDERS: '',
    RUTRACKER_FORUMS: ' , ',
    JACKETT_RUTRACKER_INDEXER: '',
    JACKETT_KINOZAL_INDEXER: ' ',
  })

  expect(config.providers).toEqual(['rutracker', 'kinozal', 'nyaa'])
  expect(config.rutrackerForums).toEqual([1106])
  expect(config.jackettRutrackerIndexer).toBe('rutracker')
  expect(config.jackettKinozalIndexer).toBe('kinozal')
})

test('a name in PROVIDERS that is no provider stops the start with a message that names the variable', () => {
  expect(() => readConfig({ ...requiredVariables, PROVIDERS: 'rutracker,jackett' })).toThrow(
    'PROVIDERS holds "jackett", which is no provider. Use a list of rutracker, kinozal, nyaa, separated by commas. Change it in \'Settings\' or in the .env file next to compose.yml.',
  )
})

test.each(['0', '1106a', '-1'])('the forum "%s" in RUTRACKER_FORUMS stops the start', (value) => {
  expect(() => readConfig({ ...requiredVariables, RUTRACKER_FORUMS: `1106,${value}` })).toThrow(
    `RUTRACKER_FORUMS holds "${value}", which is no forum id. Use forum ids, separated by commas. Change it in 'Settings' or in the .env file next to compose.yml.`,
  )
})

test('a saved value is used before the environment variable, and the environment variable before the default', () => {
  const environment = { ...requiredVariables, SONARR_URL: 'http://from-environment:8989', QBIT_URL: 'http://qbit-environment:8081' }

  const config = readConfig(environment, { SONARR_URL: 'http://saved:8989/', CHECK_INTERVAL_MINUTES: '5' })

  expect(config.sonarrUrl).toBe('http://saved:8989')
  expect(config.qbittorrentUrl).toBe('http://qbit-environment:8081')
  expect(config.jackettUrl).toBe('http://jackett:9117')
  expect(config.checkIntervalMinutes).toBe(5)
})

test('no host limit is set without ALLOWED_HOSTS', () => {
  expect(readConfig(requiredVariables).allowedHosts).toEqual([])
  expect(readConfig({ ...requiredVariables, ALLOWED_HOSTS: ' , ' }).allowedHosts).toEqual([])
})

test('the allowed hosts are trimmed, lower case and without repeats, and an IPv6 address gets its brackets', () => {
  const config = readConfig({ ...requiredVariables, ALLOWED_HOSTS: ' Ongoarr.Example.test, localhost,,192.168.1.20,::1,[2001:DB8:0:0::5],ongoarr.example.test' })

  expect(config.allowedHosts).toEqual(['ongoarr.example.test', 'localhost', '192.168.1.20', '[::1]', '[2001:db8::5]'])
})

test.each(['https://ongoarr.example.test', 'ongoarr.example.test:8080', 'ongoarr.example.test/path', '*.example.test', 'two words', '[::1]:8080', 'user@host', 'a:b:c', '.', '[localhost]'])(
  'the entry "%s" of ALLOWED_HOSTS is refused with its name and an example',
  (entry) => {
    const attempt = () => readConfig({ ...requiredVariables, ALLOWED_HOSTS: `localhost,${entry}` })

    expect(attempt).toThrow(`ALLOWED_HOSTS holds "${entry}", which is no host.`)
    expect(attempt).toThrow('for example "ongoarr.example.com,192.168.1.20,[::1]"')
  },
)

test('the port and the path of the database ignore a saved value', () => {
  const config = readConfig({ ...requiredVariables, PORT: '9000' }, { PORT: '9100', DB_PATH: '/tmp/other.db' })

  expect(config.port).toBe(9000)
  expect(config.dbPath).toBe('/data/ongoarr.db')
})

test.each(['sonarr:8989', 'ftp://sonarr', 'http://', 'https:// bad host'])('the address "%s" is refused with the name of the setting', (value) => {
  const attempt = () => readConfig(requiredVariables, { SONARR_URL: value })

  expect(attempt).toThrow(`SONARR_URL must be an address that starts with http:// or https://, but it is "${value}". Change it in 'Settings'.`)
  expect(() => readConfig(requiredVariables, { QBIT_URL: value })).toThrow(SettingError)
})

test.each(['sonarr:8989', 'ftp://sonarr'])('the address "%s" of the environment is used as it is, so a start that worked before still works', (value) => {
  const config = readConfig({ ...requiredVariables, SONARR_URL: value, QBIT_URL: `${value}/` })

  expect(config.sonarrUrl).toBe(value)
  expect(config.qbittorrentUrl).toBe(value)
})

test('an empty address in the environment means the default', () => {
  expect(readConfig({ ...requiredVariables, SONARR_URL: '', JACKETT_URL: ' ' }).sonarrUrl).toBe('http://sonarr:8989')
})

test('a wrong saved value does not stop the start, and the environment or the default is used for that setting', () => {
  const lines: string[] = []

  const config = readStartConfig(
    { ...requiredVariables, PROVIDERS: 'nyaa' },
    { PROVIDERS: 'jackett', CHECK_INTERVAL_MINUTES: '5' },
    { error: (message) => lines.push(message) },
  )

  expect(config.providers).toEqual(['nyaa'])
  expect(config.checkIntervalMinutes).toBe(5)
  expect(lines).toHaveLength(1)
  expect(lines[0]).toContain('PROVIDERS')
})

test('a wrong value of the environment still stops the start', () => {
  expect(() => readStartConfig({ ...requiredVariables, PROVIDERS: 'jackett' }, {}, { error: () => {} })).toThrow('PROVIDERS')
})

test.each(['yes', 'TRUE', '1', 'on'])('the switch value "%s" stops the start and names the variable', (value) => {
  for (const name of ['TELEGRAM_ENABLED', 'NOTIFY_NEW_CONTENT', 'NOTIFY_FAILED_JOBS', 'NOTIFY_NEW_CANDIDATES', 'NOTIFY_CANDIDATE_NAMES', 'NOTIFY_STALLED_SERIES']) {
    expect(() => readConfig({ ...requiredVariables, [name]: value })).toThrow(`${name} must be true or false, but it is "${value}".`)
  }
})

test('an empty switch in the environment means its default', () => {
  const config = readConfig({ ...requiredVariables, TELEGRAM_ENABLED: '', NOTIFY_NEW_CONTENT: '  ', NOTIFY_FAILED_JOBS: '' })

  expect([config.telegramEnabled, config.notifyNewContent, config.notifyFailedJobs, config.notifyNewCandidates, config.notifyCandidateNames, config.notifyStalledSeries]).toEqual([
    false,
    true,
    false,
    false,
    false,
    false,
  ])
})

test.each(['12345', '-1001234567890', '@family_channel'])('the chat id "%s" is accepted', (value) => {
  expect(readConfig({ ...requiredVariables, TELEGRAM_CHAT_ID: value }).telegramChatId).toBe(value)
})

test.each(['abc', '12.5', '- 12', '@', '@two words', 't.me/channel'])('the chat id "%s" is refused with the name of the setting', (value) => {
  expect(() => readConfig({ ...requiredVariables, TELEGRAM_CHAT_ID: value })).toThrow(SettingError)
  expect(() => readConfig({ ...requiredVariables, TELEGRAM_CHAT_ID: value })).toThrow('TELEGRAM_CHAT_ID must be a whole number')
})

test('the page address is checked like the other addresses, and an empty one is allowed', () => {
  expect(readConfig({ ...requiredVariables, PAGE_URL: '' }).pageUrl).toBe('')
  expect(() => readConfig({ ...requiredVariables, PAGE_URL: 'sync.example.test' })).toThrow('PAGE_URL must be an address that starts with http:// or https://')
})

test('the bot token is a secret that the log hides', () => {
  expect(getSecrets(readConfig({ ...requiredVariables, TELEGRAM_BOT_TOKEN: '123456:invented-bot-token' }))).toContain('123456:invented-bot-token')
})

test('notifications that are on with an empty token or chat id are a problem that does not stop the start', () => {
  const on = readConfig({ ...requiredVariables, TELEGRAM_ENABLED: 'true' })
  expect(getNotificationProblem(on)?.setting).toBe('TELEGRAM_BOT_TOKEN')
  const withoutChat = readConfig({ ...requiredVariables, TELEGRAM_ENABLED: 'true', TELEGRAM_BOT_TOKEN: '123456:invented-bot-token' })
  expect(getNotificationProblem(withoutChat)?.setting).toBe('TELEGRAM_CHAT_ID')
  expect(getNotificationProblem(readConfig(requiredVariables))).toBeNull()
})

test('the example file of the environment names each variable that the configuration reads, and no other', () => {
  const readNames = new Set<string>()
  const environment = new Proxy(requiredVariables as Record<string, string | undefined>, {
    get: (variables, name: string) => {
      readNames.add(name)
      return variables[name]
    },
  })
  readConfig(environment)
  // Only the names are read, so the test shows no value of the file.
  const exampleText = readFileSync(join(import.meta.dir, '../../.env.example'), 'utf8')
  const exampleNames = [...exampleText.matchAll(/^#? ?([A-Z][A-Z0-9_]*)=/gm)].map((match) => match[1])

  expect(exampleNames.toSorted()).toEqual([...readNames].toSorted())
})
