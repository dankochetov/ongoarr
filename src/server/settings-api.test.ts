import { expect, test } from 'bun:test'
import { SETTINGS } from '../shared/settings'
import type { ConnectionTestResult, SettingsAnswer } from '../shared/settings'
import { readStartConfig } from './config'
import type { Config } from './config'
import { openTestDatabase } from './db.fixture'
import { sql } from 'drizzle-orm'
import { createLock } from './jobs'
import { runLoop } from './loop'
import { OwnerError } from './errors'
import { createRuntime } from './runtime'
import type { BuildClients } from './runtime'
import { loadLastNotificationError } from './notifications'
import type { NotificationData, PostMessage } from './notifications'
import { settings } from './schema'
import { loadSavedSettings } from './settings'
import { createInventedProvider, createServices, failTheCase } from './services.fixture'
import { createProviderRegistry } from './providers/registry'
import type { GivenServices } from './services.fixture'
import type { StateAnswer } from './state'

const SECRET_NAMES = SETTINGS.filter((setting) => setting.kind === 'secret').map((setting) => setting.name)

class EndOfCase extends Error {}

type CaseOptions = {
  saved?: Record<string, string>
  endAtWait?: number
  libraries?: Pick<GivenServices, 'sonarr' | 'radarr'>
  /** The call to Telegram. A photo message reaches it with its caption as the text. A case that gives none fails when it is called. */
  postMessage?: PostMessage
  /** The fakes of one build, chosen by the config of that build. */
  clientsFor?: (config: Config) => Pick<GivenServices, 'sonarr' | 'radarr' | 'qbittorrent' | 'jellyfin' | 'providers'>
}

type SaveBody = { values?: Record<string, string>; secrets?: Record<string, string>; removedSecrets?: string[] }

/** The clients are fakes. Each build records the config that it got, and each round calls the Sonarr of its build. */
function createSettingsCase(environment: Record<string, string>, options: CaseOptions = {}) {
  const db = openTestDatabase()
  const { services: fixtureServices, logEntries } = createServices()
  const hiddenTexts: string[] = []
  const builtConfigs: Config[] = []
  let time = Date.parse('2026-10-13T08:00:00Z')
  let waitCount = 0
  const waitHooks: (() => unknown)[] = []
  const rounds: string[] = []
  const buildClients: BuildClients = (config) => {
    builtConfigs.push(config)
    const given = options.clientsFor?.(config) ?? {}
    const { sonarr, radarr, qbittorrent, jellyfin, providers } = createServices({
      sonarr: {
        getSeries: () => Promise.resolve([]),
        getRecycleBin: () => (rounds.push(`${config.sonarrRootFolder}|${config.qbittorrentUsername}`), Promise.resolve('/data/recycle')),
        ...options.libraries?.sonarr,
        ...given.sonarr,
      },
      radarr: given.radarr ?? options.libraries?.radarr,
      qbittorrent: { createMissingCategory: () => Promise.resolve(), ...given.qbittorrent },
      ...(given.jellyfin === undefined ? {} : { jellyfin: given.jellyfin }),
      ...(given.providers === undefined ? {} : { providers: given.providers }),
    }).services
    return { sonarr, radarr, qbittorrent, jellyfin, providers }
  }
  const buildCount = { value: 0 }
  const countingBuild: BuildClients = (config, log) => (buildCount.value++, buildClients(config, log))
  for (const [name, text] of Object.entries(options.saved ?? {})) {
    db.insert(settings).values({ key: `setting:${name}`, value: text }).run()
  }
  const runtime = createRuntime({
    db,
    config: readStartConfig(environment, loadSavedSettings(db), fixtureServices.log),
    environment,
    buildClients: countingBuild,
    postMessage: options.postMessage ?? failTheCase,
    drawCard: () => Promise.resolve(new Uint8Array([1])),
    postPhoto: ({ token, chatId, caption }) => (options.postMessage ?? failTheCase)({ token, chatId, text: caption }),
    log: fixtureServices.log,
    secrets: hiddenTexts,
    shared: {
      getAnimeLists: fixtureServices.getAnimeLists,
      getRussianTitle: fixtureServices.getRussianTitle,
      now: () => new Date(time),
      wait: async () => {
        waitCount += 1
        await waitHooks[waitCount - 1]?.()
        time += 60_000
        if (waitCount === (options.endAtWait ?? 2)) throw new EndOfCase()
      },
      runLocked: createLock(),
    },
  })
  const send = (path: string, body?: unknown, headers: Record<string, string> = {}) =>
    runtime.fetch(
      new Request(`http://localhost${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { 'Content-Type': 'application/json', Host: 'localhost', ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    )
  return {
    db,
    runtime,
    rounds,
    buildCount,
    send,
    save: (values: Record<string, string>) => send('/api/settings', { values }),
    saveBody: (body: SaveBody) => send('/api/settings', { values: {}, ...body }),
    logEntries,
    hiddenTexts,
    builtConfigs,
    onWait: (index: number, hook: () => unknown) => (waitHooks[index - 1] = hook),
    moveTime: (ms: number) => (time += ms),
    async runToEnd() {
      const error = await runLoop(db, runtime).catch((reason: unknown) => reason)
      if (!(error instanceof EndOfCase)) throw error
    },
  }
}

const REQUIRED = {
  SONARR_API_KEY: 'invented-sonarr-key',
  QBIT_PASSWORD: 'invented-qbit-password',
  JACKETT_API_KEY: 'invented-jackett-key',
}

async function getSettings(environment: Record<string, string>) {
  const response = await createSettingsCase(environment).send('/api/settings')
  return { response, text: await response.clone().text(), answer: (await response.json()) as SettingsAnswer }
}

test('the answer gives the version of the package file and the source code of that version', async () => {
  const { answer } = await getSettings({})
  const { repository, version } = await Bun.file(new URL('../../package.json', import.meta.url)).json()

  expect(answer.version).toBe(version)
  expect(answer.sourceUrl).toBe(`${repository}/tree/v${version}`)
})

test('the answer holds none of the secrets, also not in the fallback of another setting', async () => {
  const environment = Object.fromEntries(SECRET_NAMES.map((name) => [name, `invented-value-of-${name}`]))

  const { response, text } = await getSettings(environment)

  expect(response.status).toBe(200)
  for (const value of Object.values(environment)) expect(text).not.toContain(value)
})

test('a secret shows only whether it is set', async () => {
  const { answer } = await getSettings({ ...REQUIRED, RADARR_API_KEY: 'invented-radarr-key' })

  expect(answer.secrets).toEqual({
    SONARR_API_KEY: { isSet: true, isSaved: false },
    RADARR_API_KEY: { isSet: true, isSaved: false },
    QBIT_PASSWORD: { isSet: true, isSaved: false },
    JELLYFIN_API_KEY: { isSet: false, isSaved: false },
    JACKETT_API_KEY: { isSet: true, isSaved: false },
    TELEGRAM_BOT_TOKEN: { isSet: false, isSaved: false },
  })
})

test('a setting shows the value in use and its fallback, and nothing is saved yet', async () => {
  const { answer } = await getSettings({
    ...REQUIRED,
    SONARR_URL: 'http://192.168.1.20:8989/',
    SONARR_ROOT_FOLDER: ' /media/series ',
    PROVIDERS: 'nyaa, rutracker',
  })

  expect(answer.values.SONARR_URL).toEqual({ value: 'http://192.168.1.20:8989', saved: null, fallback: 'http://192.168.1.20:8989/' })
  expect(answer.values.SONARR_ROOT_FOLDER).toEqual({ value: '/media/series', saved: null, fallback: '/media/series' })
  expect(answer.values.PROVIDERS).toEqual({ value: 'nyaa,rutracker', saved: null, fallback: 'nyaa, rutracker' })
  expect(answer.values.RADARR_URL).toEqual({ value: 'http://radarr:7878', saved: null, fallback: 'http://radarr:7878' })
  expect(answer.values.SONARR_QUALITY_PROFILE).toEqual({ value: '', saved: null, fallback: '' })
  expect(answer.values.CHECK_INTERVAL_MINUTES).toEqual({ value: '60', saved: null, fallback: '60' })
})

test('the port, the path of the database and the allowed hosts are read-only values', async () => {
  const { answer } = await getSettings({ ...REQUIRED, PORT: '9090', DB_PATH: '/tmp/test.db', ALLOWED_HOSTS: 'Localhost, ::1' })

  expect(answer.readOnly).toEqual({ PORT: '9090', DB_PATH: '/tmp/test.db', ALLOWED_HOSTS: 'localhost,[::1]' })
  expect(Object.keys(answer.values)).not.toContain('PORT')
})

type SaveFailure = { error: string; setting?: string }

async function expectRefusal(response: Response, setting: string): Promise<SaveFailure> {
  const body = (await response.json()) as SaveFailure
  expect(response.status).toBe(400)
  expect(body.setting).toBe(setting)
  return body
}

async function readAnswer(response: Response): Promise<SettingsAnswer & { tests: ConnectionTestResult[] }> {
  expect(response.status).toBe(200)
  return (await response.json()) as SettingsAnswer & { tests: ConnectionTestResult[] }
}

test('a save answers with the same data as the read, and the next read shows the saved value', async () => {
  const testCase = createSettingsCase({ ...REQUIRED, SONARR_ROOT_FOLDER: '/media/from-environment' })
  await testCase.send('/api/settings')

  const { tests: _tests, ...saved } = await readAnswer(await testCase.save({ SONARR_ROOT_FOLDER: ' /media/series ', QBIT_USERNAME: 'owner' }))
  const { tests: _readTests, ...read } = await readAnswer(await testCase.send('/api/settings'))

  expect(read).toEqual(saved)
  expect(read.values.SONARR_ROOT_FOLDER).toEqual({ value: '/media/series', saved: '/media/series', fallback: '/media/from-environment' })
  expect(read.values.QBIT_USERNAME).toEqual({ value: 'owner', saved: 'owner', fallback: 'admin' })
})

test('the value in use is the saved value, then the environment variable, then the default', async () => {
  const testCase = createSettingsCase({ ...REQUIRED, QBIT_USERNAME: 'from-environment' })

  await testCase.save({ QBIT_USERNAME: 'saved', JACKETT_KINOZAL_INDEXER: 'kinozal-saved' })
  const first = await readAnswer(await testCase.send('/api/settings'))
  await testCase.save({ QBIT_USERNAME: '' })
  const second = await readAnswer(await testCase.send('/api/settings'))

  expect(first.values.QBIT_USERNAME?.value).toBe('saved')
  expect(first.values.JACKETT_RUTRACKER_INDEXER?.value).toBe('rutracker')
  expect(second.values.QBIT_USERNAME).toEqual({ value: 'from-environment', saved: null, fallback: 'from-environment' })
  expect(second.values.JACKETT_KINOZAL_INDEXER?.value).toBe('kinozal-saved')
})

test('an empty text removes the saved value, and a later start reads the environment again', async () => {
  const testCase = createSettingsCase(REQUIRED, { saved: { QBIT_USERNAME: 'owner' } })

  const answer = await readAnswer(await testCase.save({ QBIT_USERNAME: '  ' }))

  expect(answer.values.QBIT_USERNAME).toEqual({ value: 'admin', saved: null, fallback: 'admin' })
  expect(loadSavedSettings(testCase.db)).toEqual({})
})

test('the next round and the next request use the saved values without a restart', async () => {
  const testCase = createSettingsCase({ ...REQUIRED, CHECK_INTERVAL_MINUTES: '1' })
  testCase.onWait(1, () => testCase.save({ SONARR_ROOT_FOLDER: '/media/series', QBIT_USERNAME: 'owner' }))

  await testCase.runToEnd()

  expect(testCase.rounds).toEqual(['|admin', '/media/series|owner'])
})

test('a changed check interval plans the next round at the time of the save plus the new interval', async () => {
  const testCase = createSettingsCase(REQUIRED, { endAtWait: 1 })
  await testCase.runToEnd()
  const getState = async () => (await (await testCase.send('/api/state')).json()) as StateAnswer
  expect(testCase.runtime.getNextRoundTime()?.toISOString()).toBe('2026-10-13T09:00:00.000Z')

  testCase.moveTime(10 * 60_000)
  await testCase.save({ CHECK_INTERVAL_MINUTES: '15' })

  const state = await getState()
  expect(testCase.runtime.getNextRoundTime()?.toISOString()).toBe('2026-10-13T08:26:00.000Z')
  expect(state.checkIntervalMinutes).toBe(15)
})

test.each([
  ['SONARR_URL', 'sonarr:8989'],
  ['RADARR_URL', 'ftp://radarr'],
  ['CHECK_INTERVAL_MINUTES', '0'],
  ['PROVIDERS', 'rutracker,jackett'],
  ['RUTRACKER_FORUMS', '1106,abc'],
])('a wrong value of %s is refused with the name of the setting', async (name, value) => {
  const testCase = createSettingsCase(REQUIRED)

  const failure = await expectRefusal(await testCase.save({ [name]: value }), name)

  expect(failure.error).toContain(name)
  expect(failure.error).toContain("in 'Settings'")
})

test('a refused save writes nothing and changes no client', async () => {
  const testCase = createSettingsCase(REQUIRED)
  const buildsBefore = testCase.buildCount.value

  await expectRefusal(await testCase.save({ QBIT_USERNAME: 'owner', CHECK_INTERVAL_MINUTES: 'abc' }), 'CHECK_INTERVAL_MINUTES')
  await expectRefusal(await testCase.save({ QBIT_USERNAME: 'owner', NOT_A_SETTING: 'x' }), 'NOT_A_SETTING')

  expect(loadSavedSettings(testCase.db)).toEqual({})
  expect(testCase.buildCount.value).toBe(buildsBefore)
  expect((await readAnswer(await testCase.send('/api/settings'))).values.QBIT_USERNAME?.saved).toBeNull()
})

test('a secret in the values, a read-only value and an unknown name are refused', async () => {
  const testCase = createSettingsCase(REQUIRED)

  await expectRefusal(await testCase.save({ SONARR_API_KEY: 'invented-new-key' }), 'SONARR_API_KEY')
  await expectRefusal(await testCase.save({ PORT: '9090' }), 'PORT')
  await expectRefusal(await testCase.save({ DB_PATH: '/tmp/other.db' }), 'DB_PATH')
  expect(loadSavedSettings(testCase.db)).toEqual({})
})

test('a save that changes nothing does not build the clients again', async () => {
  const testCase = createSettingsCase(REQUIRED, { saved: { QBIT_USERNAME: 'owner' } })
  const buildsBefore = testCase.buildCount.value

  await readAnswer(await testCase.save({ QBIT_USERNAME: 'owner' }))
  await readAnswer(await testCase.save({ JACKETT_KINOZAL_INDEXER: '' }))

  expect(testCase.buildCount.value).toBe(buildsBefore)
  await readAnswer(await testCase.save({ QBIT_USERNAME: 'another' }))
  expect(testCase.buildCount.value).toBeGreaterThan(buildsBefore)
})

test('a changed address of a service with a secret in use is refused, and the message asks for the secret', async () => {
  const testCase = createSettingsCase(REQUIRED)

  const failure = await expectRefusal(await testCase.save({ SONARR_URL: 'http://other-host:8989' }), 'SONARR_API_KEY')

  expect(failure.error).toContain('Type the API key of Sonarr again')
  expect(loadSavedSettings(testCase.db)).toEqual({})
})

test('an address that only differs by a slash at the end is no change, and a service without a secret changes freely', async () => {
  const testCase = createSettingsCase(REQUIRED)

  const answer = await readAnswer(await testCase.save({ SONARR_URL: 'http://sonarr:8989/', RADARR_URL: 'http://other-radarr:7878' }))

  expect(answer.values.RADARR_URL?.value).toBe('http://other-radarr:7878')
  expect(answer.values.SONARR_URL?.value).toBe('http://sonarr:8989')
})

test('saves that arrive together never mix their values', async () => {
  const testCase = createSettingsCase(REQUIRED)

  await Promise.all([
    testCase.save({ QBIT_USERNAME: 'first', CHECK_INTERVAL_MINUTES: '5' }),
    testCase.save({ QBIT_USERNAME: 'second', CHECK_INTERVAL_MINUTES: '7' }),
  ])

  const answer = await readAnswer(await testCase.send('/api/settings'))
  const pair = `${answer.values.QBIT_USERNAME?.value}|${answer.values.CHECK_INTERVAL_MINUTES?.value}`
  expect(['first|5', 'second|7']).toContain(pair)
  expect(`${answer.values.QBIT_USERNAME?.saved}|${answer.values.CHECK_INTERVAL_MINUTES?.saved}`).toBe(pair)
})

test('a row of the table that is no setting is neither shown nor removed by a save', async () => {
  const testCase = createSettingsCase(REQUIRED)
  testCase.db.insert(settings).values({ key: 'migrated_at', value: '2026-01-01T00:00:00+00:00' }).run()

  await readAnswer(await testCase.save({ QBIT_USERNAME: 'owner' }))
  await readAnswer(await testCase.save({ QBIT_USERNAME: '' }))

  expect(testCase.db.select().from(settings).all()).toEqual([{ key: 'migrated_at', value: '2026-01-01T00:00:00+00:00' }])
})

const NEW_KEY = 'invented-new-sonarr-key'

function getSavedRow(testCase: ReturnType<typeof createSettingsCase>, name: string) {
  return testCase.db.select().from(settings).all().find((row) => row.key === `setting:${name}`)
}

test('a new secret is stored as plain text, shows as saved, and the next clients use it', async () => {
  const testCase = createSettingsCase(REQUIRED)

  const answer = await readAnswer(await testCase.saveBody({ secrets: { SONARR_API_KEY: ` ${NEW_KEY} ` } }))

  expect(answer.secrets.SONARR_API_KEY).toEqual({ isSet: true, isSaved: true })
  expect(getSavedRow(testCase, 'SONARR_API_KEY')?.value).toBe(NEW_KEY)
  expect(testCase.builtConfigs.at(-1)?.sonarrApiKey).toBe(NEW_KEY)
})

test('the password of qBittorrent keeps its spaces, and its stored text is the one in use', async () => {
  const testCase = createSettingsCase(REQUIRED)

  await readAnswer(await testCase.saveBody({ secrets: { QBIT_PASSWORD: ' pass word ' } }))

  expect(getSavedRow(testCase, 'QBIT_PASSWORD')?.value).toBe(' pass word ')
  expect(testCase.builtConfigs.at(-1)?.qbittorrentPassword).toBe(' pass word ')
})

test('the log hides a new secret right after its save', async () => {
  const testCase = createSettingsCase(REQUIRED)

  await readAnswer(await testCase.saveBody({ secrets: { SONARR_API_KEY: NEW_KEY } }))

  expect(testCase.hiddenTexts).toContain(NEW_KEY)
})

test('a secret that the request omits stays as it is', async () => {
  const testCase = createSettingsCase(REQUIRED, { saved: { SONARR_API_KEY: NEW_KEY } })

  const answer = await readAnswer(await testCase.saveBody({ values: { QBIT_USERNAME: 'owner' } }))

  expect(answer.secrets.SONARR_API_KEY).toEqual({ isSet: true, isSaved: true })
  expect(getSavedRow(testCase, 'SONARR_API_KEY')?.value).toBe(NEW_KEY)
})

test('removing a saved secret makes the environment variable count again', async () => {
  const testCase = createSettingsCase(REQUIRED, { saved: { SONARR_API_KEY: NEW_KEY } })

  const answer = await readAnswer(await testCase.saveBody({ removedSecrets: ['SONARR_API_KEY'] }))

  expect(answer.secrets.SONARR_API_KEY).toEqual({ isSet: true, isSaved: false })
  expect(getSavedRow(testCase, 'SONARR_API_KEY')).toBeUndefined()
  expect(testCase.builtConfigs.at(-1)?.sonarrApiKey).toBe(REQUIRED.SONARR_API_KEY)
})

test('removing an optional secret without an environment variable turns the service off', async () => {
  const testCase = createSettingsCase(REQUIRED, { saved: { RADARR_API_KEY: 'invented-radarr-key' } })

  const answer = await readAnswer(await testCase.saveBody({ removedSecrets: ['RADARR_API_KEY'] }))

  expect(answer.secrets.RADARR_API_KEY).toEqual({ isSet: false, isSaved: false })
})

test('a required secret can be removed when the environment does not have it', async () => {
  const { SONARR_API_KEY: _omitted, ...environment } = REQUIRED
  const testCase = createSettingsCase(environment, { saved: { SONARR_API_KEY: NEW_KEY } })

  const answer = await readAnswer(await testCase.saveBody({ removedSecrets: ['SONARR_API_KEY'] }))

  expect(answer.secrets.SONARR_API_KEY).toEqual({ isSet: false, isSaved: false })
  expect(getSavedRow(testCase, 'SONARR_API_KEY')).toBeUndefined()
})

test('an empty new secret, a name in both fields, and a name of another kind are refused', async () => {
  const testCase = createSettingsCase(REQUIRED)

  await expectRefusal(await testCase.saveBody({ secrets: { SONARR_API_KEY: '   ' } }), 'SONARR_API_KEY')
  await expectRefusal(await testCase.saveBody({ secrets: { SONARR_API_KEY: NEW_KEY }, removedSecrets: ['SONARR_API_KEY'] }), 'SONARR_API_KEY')
  await expectRefusal(await testCase.saveBody({ secrets: { QBIT_USERNAME: 'owner' } }), 'QBIT_USERNAME')
  await expectRefusal(await testCase.saveBody({ removedSecrets: ['QBIT_USERNAME'] }), 'QBIT_USERNAME')
  await expectRefusal(await testCase.saveBody({ removedSecrets: ['PORT'] }), 'PORT')
  await expectRefusal(await testCase.saveBody({ secrets: { NOT_A_SETTING: 'x' } }), 'NOT_A_SETTING')
  expect(testCase.db.select().from(settings).all()).toEqual([])
})

test('a changed address needs a new secret of that service, and the error names the field of the secret', async () => {
  const testCase = createSettingsCase(REQUIRED, { saved: { RADARR_API_KEY: 'invented-radarr-key' } })

  const failure = await expectRefusal(
    await testCase.saveBody({ values: { RADARR_URL: 'http://other-radarr:7878' }, secrets: { SONARR_API_KEY: NEW_KEY } }),
    'RADARR_API_KEY',
  )
  expect(failure.error).toContain('Type the API key of Radarr again')

  const answer = await readAnswer(
    await testCase.saveBody({ values: { RADARR_URL: 'http://other-radarr:7878' }, secrets: { RADARR_API_KEY: 'invented-other-key' } }),
  )
  expect(answer.values.RADARR_URL?.value).toBe('http://other-radarr:7878')
})

test('removing a saved secret together with a changed address is refused', async () => {
  const testCase = createSettingsCase({ ...REQUIRED, RADARR_API_KEY: 'invented-env-key' }, { saved: { RADARR_API_KEY: 'invented-saved-key' } })

  await expectRefusal(
    await testCase.saveBody({ values: { RADARR_URL: 'http://other-radarr:7878' }, removedSecrets: ['RADARR_API_KEY'] }),
    'RADARR_API_KEY',
  )
  expect(getSavedRow(testCase, 'RADARR_API_KEY')?.value).toBe('invented-saved-key')
})

test('removing a saved address that differs from the environment counts as a changed address', async () => {
  const testCase = createSettingsCase(REQUIRED, { saved: { SONARR_URL: 'http://other-host:8989' } })

  await expectRefusal(await testCase.save({ SONARR_URL: '' }), 'SONARR_API_KEY')
  await readAnswer(await testCase.saveBody({ values: { SONARR_URL: '' }, secrets: { SONARR_API_KEY: NEW_KEY } }))
})

test('no answer and no log line holds a new secret, also when the save is refused', async () => {
  const testCase = createSettingsCase(REQUIRED)
  const secret = 'invented-long-secret-text'
  const refusals = [
    await testCase.saveBody({ values: { CHECK_INTERVAL_MINUTES: secret }, secrets: { SONARR_API_KEY: secret } }),
    await testCase.saveBody({ values: { SONARR_URL: secret }, secrets: { SONARR_API_KEY: secret } }),
    await testCase.saveBody({ secrets: { SONARR_API_KEY: secret }, removedSecrets: [`${secret}`, 'SONARR_API_KEY'] }),
    await testCase.send('/api/settings', { values: {}, secrets: { SONARR_API_KEY: secret, [secret]: 5 } }),
    await testCase.send('/api/settings', { values: [secret], secrets: { SONARR_API_KEY: secret } }),
    await testCase.send('/api/settings', { values: {}, secrets: { SONARR_API_KEY: secret }, removedSecrets: secret }),
  ]
  const good = await testCase.saveBody({ secrets: { SONARR_API_KEY: secret } })

  for (const response of [...refusals, good]) expect(await response.text()).not.toContain(secret)
  expect(JSON.stringify(testCase.logEntries.map((entry) => [entry.message, String(entry.error)]))).not.toContain(secret)
})

test('a refused save leaves no text in the hidden list', async () => {
  const testCase = createSettingsCase(REQUIRED)

  await expectRefusal(await testCase.saveBody({ values: { CHECK_INTERVAL_MINUTES: 'abc' }, secrets: { SONARR_API_KEY: 'ab' } }), 'CHECK_INTERVAL_MINUTES')

  expect(testCase.hiddenTexts).not.toContain('ab')
})

test('an unexpected failure of the database does not show a new secret', async () => {
  const testCase = createSettingsCase(REQUIRED)
  const secret = 'invented-secret-in-failure'
  testCase.db.run(sql`CREATE TRIGGER fail_insert BEFORE INSERT ON settings BEGIN SELECT RAISE(ABORT, 'insert failed'); END`)

  const response = await testCase.saveBody({ secrets: { SONARR_API_KEY: secret } })

  expect(response.status).toBe(500)
  expect(await response.text()).not.toContain(secret)
  expect(JSON.stringify(testCase.logEntries.map((entry) => [entry.message, String(entry.error)]))).not.toContain(secret)
  expect(testCase.logEntries.some((entry) => entry.level === 'error')).toBe(true)
})

test('removing a saved secret does not bring the secret of the environment to another saved address', async () => {
  const testCase = createSettingsCase({ ...REQUIRED, JELLYFIN_API_KEY: 'invented-environment-key' })
  await testCase.saveBody({ values: { JELLYFIN_URL: 'http://other:8096' }, secrets: { JELLYFIN_API_KEY: 'invented-other-key' } })

  const response = await testCase.saveBody({ removedSecrets: ['JELLYFIN_API_KEY'] })

  expect(response.status).toBe(400)
  expect(((await response.json()) as { setting?: string }).setting).toBe('JELLYFIN_API_KEY')
  expect(testCase.builtConfigs.at(-1)).toMatchObject({ jellyfinUrl: 'http://other:8096', jellyfinApiKey: 'invented-other-key' })
})

const SONARR_LISTS = {
  getRootFolders: () => Promise.resolve([{ id: 1, name: '/media/series' }]),
  getQualityProfiles: () => Promise.resolve([{ id: 4, name: 'HD' }, { id: 5, name: 'Any' }]),
}

test('the options route gives the lists of each library, and no Radarr part without Radarr', async () => {
  const withRadarr = createSettingsCase(REQUIRED, {
    libraries: {
      sonarr: SONARR_LISTS,
      radarr: { getRootFolders: () => Promise.resolve([{ id: 2, name: '/media/movies' }]), getQualityProfiles: () => Promise.resolve([]) },
    },
  })
  const withoutRadarr = createSettingsCase(REQUIRED, { libraries: { sonarr: SONARR_LISTS } })

  expect(await (await withRadarr.send('/api/settings/options')).json()).toEqual({
    sonarr: { rootFolders: [{ id: 1, name: '/media/series' }], qualityProfiles: [{ id: 4, name: 'HD' }, { id: 5, name: 'Any' }] },
    radarr: { rootFolders: [{ id: 2, name: '/media/movies' }], qualityProfiles: [] },
  })
  expect(((await (await withoutRadarr.send('/api/settings/options')).json()) as { radarr: unknown }).radarr).toBeNull()
})

test('a library that cannot be reached gives an error text without its key, and the other library still gives its lists', async () => {
  const testCase = createSettingsCase(
    { ...REQUIRED, RADARR_API_KEY: 'invented-radarr-key' },
    {
      libraries: {
        sonarr: {
          getRootFolders: () => Promise.reject(new OwnerError('Sonarr refused the key invented-sonarr-key. Check SONARR_API_KEY.')),
          getQualityProfiles: () => Promise.resolve([]),
        },
        radarr: { getRootFolders: () => Promise.resolve([{ id: 2, name: '/media/movies' }]), getQualityProfiles: () => Promise.resolve([]) },
      },
    },
  )

  const response = await testCase.send('/api/settings/options')
  const text = await response.clone().text()
  const answer = (await response.json()) as { sonarr: { errorText?: string }; radarr: { rootFolders?: unknown } }

  expect(response.status).toBe(200)
  expect(answer.sonarr.errorText).toContain('Check SONARR_API_KEY.')
  expect(text).not.toContain('invented-sonarr-key')
  expect(answer.radarr.rootFolders).toEqual([{ id: 2, name: '/media/movies' }])
})

test('the libraries are asked at the same time', async () => {
  const started: string[] = []
  const slow = (name: string) => () => (started.push(name), new Promise<never[]>(() => {}))
  const testCase = createSettingsCase(REQUIRED, {
    libraries: {
      sonarr: { getRootFolders: slow('sonarr'), getQualityProfiles: slow('sonarr') },
      radarr: { getRootFolders: slow('radarr'), getQualityProfiles: slow('radarr') },
    },
  })

  void testCase.send('/api/settings/options')
  await new Promise((resolve) => setTimeout(resolve, 20))

  expect(new Set(started)).toEqual(new Set(['sonarr', 'radarr']))
})

type TestBody = SaveBody & { service: string }

const testSettings = (testCase: ReturnType<typeof createSettingsCase>, body: TestBody) =>
  testCase.send('/api/settings/test', { values: {}, ...body })

async function readTestResult(response: Response): Promise<ConnectionTestResult> {
  expect(response.status).toBe(200)
  return (await response.json()) as ConnectionTestResult
}

/** The fakes of Sonarr and qBittorrent keep what each build got, so a case can see which key and address a test used. */
function createRecordingClients() {
  const used: { sonarr: string[]; qbittorrent: string[] } = { sonarr: [], qbittorrent: [] }
  const clientsFor = (config: Config) => ({
    sonarr: { getRootFolders: () => (used.sonarr.push(`${config.sonarrUrl}|${config.sonarrApiKey}`), Promise.resolve([])) },
    qbittorrent: {
      checkLogin: () => (used.qbittorrent.push(`${config.qbittorrentUsername}|${config.qbittorrentPassword}`), Promise.resolve()),
    },
  })
  return { used, clientsFor }
}

test('a test of a service that answers passes', async () => {
  const { clientsFor } = createRecordingClients()
  const testCase = createSettingsCase(REQUIRED, { clientsFor })

  const result = await readTestResult(await testSettings(testCase, { service: 'sonarr' }))

  expect(result).toEqual({ service: 'sonarr', isPassed: true, message: 'Sonarr accepted the API key.' })
})

test('a failed test is an answer with its reason, and a wrong user name or password of qBittorrent fails', async () => {
  const testCase = createSettingsCase(REQUIRED, {
    clientsFor: () => ({
      sonarr: { getRootFolders: () => Promise.reject(new OwnerError('Sonarr answered 401 to rootfolder: Unauthorized')) },
      qbittorrent: { checkLogin: () => Promise.reject(new OwnerError("qBittorrent rejected the login. Check QBIT_USERNAME and QBIT_PASSWORD in 'Settings'.")) },
    }),
  })

  expect(await readTestResult(await testSettings(testCase, { service: 'sonarr' }))).toEqual({
    service: 'sonarr',
    isPassed: false,
    message: 'Sonarr answered 401 to rootfolder: Unauthorized',
  })
  expect((await readTestResult(await testSettings(testCase, { service: 'qbittorrent' }))).message).toContain('rejected the login')
})

test('an empty secret field tests with the stored secret, also one of the environment', async () => {
  const { used, clientsFor } = createRecordingClients()
  const fromEnvironment = createSettingsCase(REQUIRED, { clientsFor })
  const saved = createSettingsCase(REQUIRED, { clientsFor, saved: { SONARR_API_KEY: 'invented-saved-key' } })

  await testSettings(fromEnvironment, { service: 'sonarr' })
  await testSettings(saved, { service: 'sonarr', values: { SONARR_URL: 'http://sonarr:8989/' } })

  expect(used.sonarr).toEqual(['http://sonarr:8989|invented-sonarr-key', 'http://sonarr:8989|invented-saved-key'])
})

test('a typed secret and an unsaved address are used for the test, and nothing is saved', async () => {
  const { used, clientsFor } = createRecordingClients()
  const testCase = createSettingsCase(REQUIRED, { clientsFor })
  const current = testCase.runtime.getCurrent()
  const buildsBefore = testCase.buildCount.value

  const result = await readTestResult(
    await testSettings(testCase, {
      service: 'sonarr',
      values: { SONARR_URL: 'http://other-host:8989' },
      secrets: { SONARR_API_KEY: 'invented-typed-key' },
    }),
  )

  expect(result.isPassed).toBe(true)
  expect(used.sonarr).toEqual(['http://other-host:8989|invented-typed-key'])
  expect(loadSavedSettings(testCase.db)).toEqual({})
  expect(testCase.runtime.getCurrent()).toBe(current)
  expect(testCase.buildCount.value).toBe(buildsBefore + 1)
})

test('a test refuses a changed address without a typed secret and calls no service', async () => {
  const { used, clientsFor } = createRecordingClients()
  const fromEnvironment = createSettingsCase(REQUIRED, { clientsFor })
  const saved = createSettingsCase(REQUIRED, { clientsFor, saved: { SONARR_API_KEY: 'invented-saved-key' } })
  const removal = createSettingsCase(REQUIRED, { clientsFor, saved: { SONARR_API_KEY: 'invented-saved-key' } })

  const first = await testSettings(fromEnvironment, { service: 'sonarr', values: { SONARR_URL: 'http://other-host:8989' } })
  const second = await testSettings(saved, { service: 'sonarr', values: { SONARR_URL: 'http://other-host:8989' } })
  const third = await testSettings(removal, {
    service: 'sonarr',
    values: { SONARR_URL: 'http://other-host:8989' },
    removedSecrets: ['SONARR_API_KEY'],
  })

  expect((await expectRefusal(first, 'SONARR_API_KEY')).error).toContain('Type the API key of Sonarr again')
  await expectRefusal(second, 'SONARR_API_KEY')
  await expectRefusal(third, 'SONARR_API_KEY')
  expect(used.sonarr).toEqual([])
})

test('a test refuses a value with a wrong form and names the setting', async () => {
  const testCase = createSettingsCase(REQUIRED)

  await expectRefusal(await testSettings(testCase, { service: 'jackett', values: { PROVIDERS: 'nowhere' } }), 'PROVIDERS')
  await expectRefusal(await testSettings(testCase, { service: 'radarr', values: { RADARR_URL: 'radarr' } }), 'RADARR_URL')
})

test('a wrong saved text of another service does not block the test of this service', async () => {
  const { clientsFor } = createRecordingClients()
  const testCase = createSettingsCase(REQUIRED, { clientsFor, saved: { RADARR_URL: 'not an address', PROVIDERS: 'nowhere' } })

  expect((await readTestResult(await testSettings(testCase, { service: 'sonarr' }))).isPassed).toBe(true)
  expect((await readTestResult(await testSettings(testCase, { service: 'qbittorrent', values: { RADARR_URL: 'also wrong' } }))).isPassed).toBe(true)
})

test('a test never makes the category of qBittorrent and never writes the log of the service', async () => {
  const created: string[] = []
  const testCase = createSettingsCase(REQUIRED, {
    clientsFor: () => ({
      qbittorrent: { checkLogin: () => Promise.resolve(), createMissingCategory: () => (created.push('category'), Promise.resolve()) },
    }),
  })

  await testSettings(testCase, { service: 'qbittorrent', values: { QBIT_USERNAME: 'another' }, secrets: { QBIT_PASSWORD: 'invented-typed-password' } })

  expect(created).toEqual([])
})

test('a service without a key is off when it is optional and fails when it is required', async () => {
  const testCase = createSettingsCase(REQUIRED)

  const radarr = await readTestResult(await testSettings(testCase, { service: 'radarr' }))
  const jellyfin = await readTestResult(await testSettings(testCase, { service: 'jellyfin' }))

  expect(radarr).toMatchObject({ service: 'radarr', isPassed: null })
  expect(radarr.message).toContain('has no API key')
  expect(jellyfin).toMatchObject({ service: 'jellyfin', isPassed: null })
  expect(jellyfin.message).toContain('has no API key')
})

test('a typed key turns the test of an optional service on', async () => {
  const testCase = createSettingsCase(REQUIRED, {
    clientsFor: (config) => ({
      radarr: { getRootFolders: () => (config.radarrApiKey === 'invented-typed-key' ? Promise.resolve([]) : failTheCase()) },
      jellyfin: { checkAccess: () => Promise.reject(new OwnerError('Jellyfin answered 401 to Users: Unauthorized.')) } as never,
    }),
  })

  const radarr = await readTestResult(await testSettings(testCase, { service: 'radarr', secrets: { RADARR_API_KEY: 'invented-typed-key' } }))
  const jellyfin = await readTestResult(await testSettings(testCase, { service: 'jellyfin', secrets: { JELLYFIN_API_KEY: 'invented-jellyfin-typed' } }))

  expect(radarr.isPassed).toBe(true)
  expect(jellyfin).toMatchObject({ isPassed: false, message: 'Jellyfin answered 401 to Users: Unauthorized.' })
})

test('Jackett is tested through the providers that are on, and a missing indexer fails with its name', async () => {
  const provider = (name: 'rutracker' | 'kinozal', checkIndexer: () => Promise<string>) => ({
    ...createInventedProvider(name, failTheCase),
    checkIndexer,
  })
  const missing = () => Promise.reject(new OwnerError('Jackett has no set up indexer "kinozal".'))
  const withMissing = createSettingsCase(REQUIRED, {
    clientsFor: () => ({
      providers: createProviderRegistry([provider('rutracker', () => Promise.resolve('rutracker')), provider('kinozal', missing)], failTheCase),
    }),
  })
  const onlyNyaa = createSettingsCase(REQUIRED, {
    clientsFor: () => ({ providers: createProviderRegistry([createInventedProvider('nyaa', failTheCase)], failTheCase) }),
  })

  const failed = await readTestResult(await testSettings(withMissing, { service: 'jackett' }))
  const neutral = await readTestResult(await testSettings(onlyNyaa, { service: 'jackett' }))

  expect(failed).toEqual({ service: 'jackett', isPassed: false, message: 'Jackett has no set up indexer "kinozal".' })
  expect(neutral.isPassed).toBeNull()
})

test('no test answer holds a secret, also not a typed one or one that the service reports', async () => {
  const typed = 'invented-typed-secret-text'
  const testCase = createSettingsCase(REQUIRED, {
    clientsFor: (config) => ({
      sonarr: {
        getRootFolders: () => Promise.reject(new OwnerError(`Sonarr refused ${config.sonarrApiKey} and ${REQUIRED.SONARR_API_KEY}.`)),
      },
    }),
  })

  const answers = [
    await testSettings(testCase, { service: 'sonarr', values: { SONARR_URL: 'http://other-host:8989' }, secrets: { SONARR_API_KEY: typed } }),
    await testSettings(testCase, { service: 'sonarr', values: { SONARR_URL: `http://${typed}` }, secrets: { SONARR_API_KEY: typed } }),
    await testSettings(testCase, { service: 'sonarr', values: { SONARR_URL: typed }, secrets: { SONARR_API_KEY: typed } }),
  ]

  for (const response of answers) {
    const text = await response.text()
    expect(text).not.toContain(typed)
    expect(text).not.toContain(REQUIRED.SONARR_API_KEY)
  }
})

test('a test that takes too long fails with a reason', async () => {
  const { runConnectionTest } = await import('./connection-test')
  const config = readStartConfig(REQUIRED, {}, { error: () => {} })
  const { services } = createServices()
  const buildClients: BuildClients = () => ({
    ...services,
    sonarr: { ...services.sonarr, getRootFolders: () => new Promise<never>(() => {}) },
  })

  const result = await runConnectionTest('sonarr', config, buildClients, services.log, [], 20)

  expect(result).toMatchObject({ service: 'sonarr', isPassed: false })
  expect(result.message).toContain('did not answer within')
})

test('a save answers with the test of each service that changed, and a failed test does not undo the save', async () => {
  const testCase = createSettingsCase(REQUIRED, {
    clientsFor: (config) => ({
      sonarr: { getRootFolders: () => Promise.reject(new OwnerError(`Sonarr cannot be reached at ${config.sonarrUrl}.`)) },
      qbittorrent: { checkLogin: () => Promise.resolve() },
    }),
  })

  const answer = await readAnswer(
    await testCase.saveBody({
      values: { SONARR_URL: 'http://other-host:8989', QBIT_USERNAME: 'owner', CHECK_INTERVAL_MINUTES: '5' },
      secrets: { SONARR_API_KEY: NEW_KEY },
    }),
  )

  expect(answer.tests).toEqual([
    { service: 'sonarr', isPassed: false, message: 'Sonarr cannot be reached at http://other-host:8989.' },
    { service: 'qbittorrent', isPassed: true, message: 'qBittorrent accepted the user name and the password.' },
  ])
  expect(answer.values.SONARR_URL?.value).toBe('http://other-host:8989')
  expect(loadSavedSettings(testCase.db).SONARR_URL).toBe('http://other-host:8989')
})

test('a save tests nothing for a changed check interval, and Jackett for a changed indexer name', async () => {
  const testCase = createSettingsCase(REQUIRED, {
    clientsFor: () => ({ providers: createProviderRegistry([{ ...createInventedProvider('kinozal', failTheCase), checkIndexer: () => Promise.resolve('kinozal-saved') }], failTheCase) }),
  })

  const interval = await readAnswer(await testCase.save({ CHECK_INTERVAL_MINUTES: '5' }))
  const indexer = await readAnswer(await testCase.save({ JACKETT_KINOZAL_INDEXER: 'kinozal-saved' }))

  expect(interval.tests).toEqual([])
  expect(indexer.tests).toMatchObject([{ service: 'jackett', isPassed: true }])
})

test('the test results of a save follow its own values, also when two saves come one after the other', async () => {
  const testCase = createSettingsCase(REQUIRED, {
    clientsFor: (config) => ({
      qbittorrent: { checkLogin: () => Promise.resolve(), createMissingCategory: () => Promise.resolve() },
      sonarr: { getRootFolders: () => Promise.reject(new OwnerError(`Seen address ${config.sonarrUrl}`)) },
    }),
  })

  const first = await readAnswer(await testCase.saveBody({ values: { SONARR_URL: 'http://first:8989' }, secrets: { SONARR_API_KEY: NEW_KEY } }))
  const second = await readAnswer(await testCase.saveBody({ values: { SONARR_URL: 'http://second:8989' }, secrets: { SONARR_API_KEY: NEW_KEY } }))

  expect(first.tests[0]?.message).toBe('Seen address http://first:8989')
  expect(second.tests[0]?.message).toBe('Seen address http://second:8989')
})

test('the five tests run at the same time', async () => {
  const started: string[] = []
  const hang = (name: string) => () => (started.push(name), new Promise<never>(() => {}))
  const testCase = createSettingsCase(
    { ...REQUIRED, RADARR_API_KEY: 'invented-radarr-key', JELLYFIN_API_KEY: 'invented-jellyfin-key' },
    {
      clientsFor: () => ({
        sonarr: { getRootFolders: hang('sonarr') },
        radarr: { getRootFolders: hang('radarr') },
        qbittorrent: { checkLogin: hang('qbittorrent') },
        jellyfin: { checkAccess: hang('jellyfin') } as never,
        providers: createProviderRegistry([{ ...createInventedProvider('kinozal', failTheCase), checkIndexer: hang('jackett') }], failTheCase),
      }),
    },
  )

  for (const service of ['sonarr', 'radarr', 'qbittorrent', 'jellyfin', 'jackett']) void testSettings(testCase, { service })
  await new Promise((resolve) => setTimeout(resolve, 20))

  expect(new Set(started)).toEqual(new Set(['sonarr', 'radarr', 'qbittorrent', 'jellyfin', 'jackett']))
})

const CHAT_ID = '-1001234567890'
const TELEGRAM_TOKEN = '123456:invented-bot-token'
const TELEGRAM_ON = { TELEGRAM_ENABLED: 'true', TELEGRAM_BOT_TOKEN: TELEGRAM_TOKEN, TELEGRAM_CHAT_ID: CHAT_ID }
const NEW_CONTENT_NOTIFICATION: NotificationData = {
  kind: 'newContent',
  item: { kind: 'series', id: 101 },
  episodeIds: [2003],
  codes: ['S02E03'],
  isReplacement: false,
}

async function readError(response: Response): Promise<{ status: number; error: string; setting?: string }> {
  return { status: response.status, ...((await response.json()) as { error: string; setting?: string }) }
}

const testNotifications = (testCase: ReturnType<typeof createSettingsCase>, body: SaveBody = {}) =>
  testCase.send('/api/settings/test-notifications', { values: {}, ...body })

test.each([
  ['an empty bot token', { values: { TELEGRAM_ENABLED: 'true', TELEGRAM_CHAT_ID: CHAT_ID } }, 'TELEGRAM_BOT_TOKEN'],
  ['an empty chat id', { values: { TELEGRAM_ENABLED: 'true' }, secrets: { TELEGRAM_BOT_TOKEN: TELEGRAM_TOKEN } }, 'TELEGRAM_CHAT_ID'],
])('a save with notifications on and %s is refused at that field, and nothing is written', async (_name, body, setting) => {
  const testCase = createSettingsCase(REQUIRED)

  const refusal = await readError(await testCase.saveBody(body))

  expect(refusal).toMatchObject({ status: 400, setting })
  expect(refusal.error).toContain('Notifications are on')
  expect(loadSavedSettings(testCase.db)).toEqual({})
})

test('removing the token while notifications are on is refused, and the token stays', async () => {
  const testCase = createSettingsCase(REQUIRED, { saved: TELEGRAM_ON })

  const refusal = await readError(await testCase.saveBody({ removedSecrets: ['TELEGRAM_BOT_TOKEN'] }))

  expect(refusal).toMatchObject({ status: 400, setting: 'TELEGRAM_BOT_TOKEN' })
  expect(loadSavedSettings(testCase.db).TELEGRAM_BOT_TOKEN).toBe(TELEGRAM_TOKEN)
})

test('the token can be removed while notifications are off, and a switch can be turned off together with it', async () => {
  const testCase = createSettingsCase(REQUIRED, { saved: TELEGRAM_ON })

  const turnedOff = await testCase.saveBody({ values: { TELEGRAM_ENABLED: 'false' }, removedSecrets: ['TELEGRAM_BOT_TOKEN'] })

  expect(turnedOff.status).toBe(200)
  expect((await readAnswer(turnedOff)).secrets.TELEGRAM_BOT_TOKEN).toEqual({ isSet: false, isSaved: false })
})

test('a wrong combination in the environment does not stop the start and sends nothing', async () => {
  const testCase = createSettingsCase({ ...REQUIRED, TELEGRAM_ENABLED: 'true' })

  expect((await testCase.send('/api/settings')).status).toBe(200)
  testCase.runtime.getCurrent().services.sendNotification(NEW_CONTENT_NOTIFICATION)
  await testCase.runtime.notifications.whenIdle()
  expect(loadLastNotificationError(testCase.db)).toBeNull()
})

test('a save of another setting is refused while notifications are on without a token, and the owner can fix it in the same save', async () => {
  const testCase = createSettingsCase({ ...REQUIRED, TELEGRAM_ENABLED: 'true', TELEGRAM_CHAT_ID: CHAT_ID })

  const refusal = await readError(await testCase.save({ CHECK_INTERVAL_MINUTES: '5' }))
  const turnedOff = await testCase.save({ CHECK_INTERVAL_MINUTES: '5', TELEGRAM_ENABLED: 'false' })

  expect(refusal).toMatchObject({ status: 400, setting: 'TELEGRAM_BOT_TOKEN' })
  expect(turnedOff.status).toBe(200)
  expect((await testCase.saveBody({ values: { TELEGRAM_ENABLED: 'true' }, secrets: { TELEGRAM_BOT_TOKEN: TELEGRAM_TOKEN } })).status).toBe(200)
})

test('an address of the environment without http:// or https:// does not stop the start, and the answer, a save and a test still work', async () => {
  const testCase = createSettingsCase({ ...REQUIRED, SONARR_URL: 'sonarr:8989' }, { clientsFor: () => ({ sonarr: { getRootFolders: () => Promise.resolve([]) } }) })

  const read = await readAnswer(await testCase.send('/api/settings'))
  const saved = await testCase.save({ CHECK_INTERVAL_MINUTES: '5' })
  const tested = await readTestResult(await testSettings(testCase, { service: 'sonarr' }))

  expect(read.values.SONARR_URL).toEqual({ value: 'sonarr:8989', saved: null, fallback: 'sonarr:8989' })
  expect(saved.status).toBe(200)
  expect(tested.service).toBe('sonarr')
})

test.each([
  ['TELEGRAM_ENABLED', 'yes'],
  ['NOTIFY_NEW_CONTENT', 'TRUE'],
  ['NOTIFY_FAILED_JOBS', '1'],
  ['TELEGRAM_CHAT_ID', 'abc'],
  ['PAGE_URL', 'sync.example.test'],
])('a save of %s with the text "%s" is refused and names the setting', async (name, text) => {
  const testCase = createSettingsCase(REQUIRED)

  const refusal = await readError(await testCase.save({ [name]: text }))

  expect(refusal).toMatchObject({ status: 400, setting: name })
  expect(loadSavedSettings(testCase.db)).toEqual({})
})

test('the kinds can be changed while the main switch is off, and an empty page address is allowed', async () => {
  const testCase = createSettingsCase(REQUIRED)

  const answer = await readAnswer(await testCase.save({ NOTIFY_NEW_CONTENT: 'false', NOTIFY_FAILED_JOBS: 'true', PAGE_URL: '' }))

  expect(answer.values.NOTIFY_NEW_CONTENT).toEqual({ value: 'false', saved: 'false', fallback: 'true' })
  expect(answer.values.NOTIFY_FAILED_JOBS).toEqual({ value: 'true', saved: 'true', fallback: 'false' })
  expect(answer.values.TELEGRAM_ENABLED).toEqual({ value: 'false', saved: null, fallback: 'false' })
})

test('a change of only the notification settings builds the services again, and a message that waits still goes out', async () => {
  const delivered: string[] = []
  let finishCall: () => void = () => {}
  const post: PostMessage = ({ text }) =>
    new Promise((resolve) => {
      finishCall = () => {
        delivered.push(text)
        resolve()
      }
    })
  const testCase = createSettingsCase(REQUIRED, { saved: TELEGRAM_ON, postMessage: post })
  const buildsBefore = testCase.buildCount.value

  testCase.runtime.getCurrent().services.sendNotification(NEW_CONTENT_NOTIFICATION)
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect((await testCase.save({ NOTIFY_FAILED_JOBS: 'true' })).status).toBe(200)
  finishCall()
  await testCase.runtime.notifications.whenIdle()

  expect(testCase.buildCount.value).toBe(buildsBefore + 1)
  expect(delivered).toHaveLength(1)
  expect(testCase.runtime.getCurrent().config.notifyFailedJobs).toBe(true)
})

test('a message that waits in the queue is dropped when a save turns the main switch off', async () => {
  const delivered: string[] = []
  const finishCalls: (() => void)[] = []
  const post: PostMessage = ({ text }) =>
    new Promise((resolve) => {
      finishCalls.push(() => {
        delivered.push(text)
        resolve()
      })
    })
  const testCase = createSettingsCase(REQUIRED, { saved: TELEGRAM_ON, postMessage: post })
  const { sendNotification } = testCase.runtime.getCurrent().services

  sendNotification(NEW_CONTENT_NOTIFICATION)
  sendNotification({ ...NEW_CONTENT_NOTIFICATION, episodeIds: [2004], codes: ['S02E04'] })
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect((await testCase.save({ TELEGRAM_ENABLED: 'false' })).status).toBe(200)
  finishCalls[0]!()
  await testCase.runtime.notifications.whenIdle()

  expect(delivered).toHaveLength(1)
  expect(finishCalls).toHaveLength(1)
})

test('messages of two builds go out one after the other, in the order of the calls', async () => {
  const finishCalls: (() => void)[] = []
  const post: PostMessage = () => new Promise((resolve) => finishCalls.push(resolve))
  const testCase = createSettingsCase(REQUIRED, { saved: TELEGRAM_ON, postMessage: post })

  testCase.runtime.getCurrent().services.sendNotification(NEW_CONTENT_NOTIFICATION)
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect((await testCase.save({ NOTIFY_FAILED_JOBS: 'true' })).status).toBe(200)
  testCase.runtime.getCurrent().services.sendNotification(NEW_CONTENT_NOTIFICATION)
  await new Promise((resolve) => setTimeout(resolve, 0))

  expect(finishCalls).toHaveLength(1)
  finishCalls[0]!()
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(finishCalls).toHaveLength(2)
  finishCalls[1]!()
  await testCase.runtime.notifications.whenIdle()
})

test('the test sends one message with the token and the chat id of the request, also while the main switch is off', async () => {
  const messages: { token: string; chatId: string }[] = []
  const post: PostMessage = ({ token, chatId }) => (messages.push({ token, chatId }), Promise.resolve())
  const testCase = createSettingsCase(REQUIRED, { postMessage: post })

  const result = await readTestResult(await testNotifications(testCase, { values: { TELEGRAM_CHAT_ID: '@family_channel' }, secrets: { TELEGRAM_BOT_TOKEN: TELEGRAM_TOKEN } }))

  expect(result).toEqual({ service: 'notifications', isPassed: true, message: 'Telegram accepted the test message. Look for it in the chat.' })
  expect(messages).toEqual([{ token: TELEGRAM_TOKEN, chatId: '@family_channel' }])
  expect(loadSavedSettings(testCase.db)).toEqual({})
})

test('an omitted token means the token in use, saved or from the environment', async () => {
  const tokens: string[] = []
  const post: PostMessage = ({ token }) => (tokens.push(token), Promise.resolve())
  const saved = createSettingsCase(REQUIRED, { saved: { TELEGRAM_BOT_TOKEN: 'saved:invented-token', TELEGRAM_CHAT_ID: CHAT_ID }, postMessage: post })
  const fromEnvironment = createSettingsCase({ ...REQUIRED, TELEGRAM_BOT_TOKEN: 'environment:invented-token' }, { postMessage: post })

  await testNotifications(saved)
  await testNotifications(fromEnvironment, { values: { TELEGRAM_CHAT_ID: CHAT_ID } })

  expect(tokens).toEqual(['saved:invented-token', 'environment:invented-token'])
})

test('a test without a token or a chat id fails with a reason and calls nothing', async () => {
  const testCase = createSettingsCase(REQUIRED)

  const withoutToken = await readTestResult(await testNotifications(testCase, { values: { TELEGRAM_CHAT_ID: CHAT_ID } }))
  const withoutChat = await readTestResult(await testNotifications(testCase, { secrets: { TELEGRAM_BOT_TOKEN: TELEGRAM_TOKEN } }))

  expect(withoutToken).toMatchObject({ isPassed: false, message: 'The bot token is not set. Type it, then test again.' })
  expect(withoutChat).toMatchObject({ isPassed: false, message: 'The chat id is not set. Type it, then test again.' })
})

test('a failed test is only an answer, stores no error and shows no token, and a good test clears the stored error', async () => {
  let isFailing = true
  const post: PostMessage = ({ token }) =>
    isFailing ? Promise.reject(new OwnerError(`Telegram refused the message: Unauthorized. ${token}`)) : Promise.resolve()
  const testCase = createSettingsCase(REQUIRED, { saved: TELEGRAM_ON, postMessage: post })

  const failed = await readTestResult(await testNotifications(testCase))
  expect(loadLastNotificationError(testCase.db)).toBeNull()
  expect(failed.isPassed).toBe(false)
  expect(JSON.stringify(failed)).not.toContain(TELEGRAM_TOKEN)

  testCase.runtime.getCurrent().services.sendNotification(NEW_CONTENT_NOTIFICATION)
  await testCase.runtime.notifications.whenIdle()
  expect(loadLastNotificationError(testCase.db)).not.toBeNull()
  isFailing = false
  await testNotifications(testCase)
  expect(loadLastNotificationError(testCase.db)).toBeNull()
})

test('a test refuses a wrong chat id and names the setting', async () => {
  const testCase = createSettingsCase(REQUIRED)

  const refusal = await readError(await testNotifications(testCase, { values: { TELEGRAM_CHAT_ID: 'abc' }, secrets: { TELEGRAM_BOT_TOKEN: TELEGRAM_TOKEN } }))

  expect(refusal).toMatchObject({ status: 400, setting: 'TELEGRAM_CHAT_ID' })
  expect(refusal.error).not.toContain(TELEGRAM_TOKEN)
})

test('a save and the test of a service never send a message to Telegram, and the test of a service cannot name the notifications', async () => {
  const testCase = createSettingsCase(REQUIRED, { saved: TELEGRAM_ON, clientsFor: () => ({ sonarr: { getRootFolders: () => Promise.resolve([]) } }) })

  const saved = await readAnswer(await testCase.save({ NOTIFY_FAILED_JOBS: 'true', SONARR_ROOT_FOLDER: '/media/series' }))
  const serviceTest = await testSettings(testCase, { service: 'sonarr' })
  const notificationsAsService = await testSettings(testCase, { service: 'notifications' })

  expect(saved.tests.map(({ service }) => service)).not.toContain('notifications')
  expect(serviceTest.status).toBe(200)
  expect(notificationsAsService.status).toBe(400)
})

test('the page address of the last browser is stored when it opens the settings, and it is the fallback of the page address', async () => {
  const testCase = createSettingsCase(REQUIRED)

  const first = await readAnswer(await testCase.send('/api/settings', undefined, { Host: 'ongoarr.example.test' }))
  const second = await readAnswer(await testCase.send('/api/settings', undefined, { Host: 'other.example.test:8080' }))

  expect(first.values.PAGE_URL).toEqual({ value: '', saved: null, fallback: 'http://ongoarr.example.test' })
  expect(second.values.PAGE_URL?.fallback).toBe('http://other.example.test:8080')
  expect(loadSavedSettings(testCase.db)).toEqual({})
})

test('the headers of the proxy give the address, and an address that is no origin is not stored', async () => {
  const testCase = createSettingsCase(REQUIRED)

  const proxied = await readAnswer(await testCase.send('/api/settings', undefined, { 'X-Forwarded-Proto': 'https', 'X-Forwarded-Host': 'sync.example.test' }))
  const invalid = await readAnswer(await testCase.send('/api/settings', undefined, { 'X-Forwarded-Host': 'evil.test/path' }))

  expect(proxied.values.PAGE_URL?.fallback).toBe('https://sync.example.test')
  expect(invalid.values.PAGE_URL?.fallback).toBe('https://sync.example.test')
})

test('the page address of the environment is the fallback before the address of the browser, and a saved address is the value in use', async () => {
  const testCase = createSettingsCase({ ...REQUIRED, PAGE_URL: 'https://from-environment.test' })

  const read = await readAnswer(await testCase.send('/api/settings', undefined, { Host: 'ongoarr.example.test' }))
  const saved = await readAnswer(await testCase.save({ PAGE_URL: 'https://saved.test/' }))

  expect(read.values.PAGE_URL).toEqual({ value: 'https://from-environment.test', saved: null, fallback: 'https://from-environment.test' })
  expect(saved.values.PAGE_URL).toEqual({ value: 'https://saved.test', saved: 'https://saved.test/', fallback: 'https://from-environment.test' })
})

test('the last error of a message shows in the answer with its time, and no answer holds the token', async () => {
  const post: PostMessage = ({ token }) => Promise.reject(new Error(`fetch failed for https://api.telegram.org/bot${token}/sendMessage`))
  const testCase = createSettingsCase(REQUIRED, { saved: TELEGRAM_ON, postMessage: post })

  testCase.runtime.getCurrent().services.sendNotification(NEW_CONTENT_NOTIFICATION)
  await testCase.runtime.notifications.whenIdle()
  const read = await testCase.send('/api/settings')
  const saved = await testCase.save({ NOTIFY_FAILED_JOBS: 'true' })
  const tested = await testNotifications(testCase)

  const answer = (await read.clone().json()) as SettingsAnswer
  expect(answer.lastNotificationError).toEqual({
    text: 'Unexpected error: Error: fetch failed for https://api.telegram.org/bot[secret]/sendMessage',
    at: '2026-10-13T08:00:00+00:00',
  })
  expect(answer.secrets.TELEGRAM_BOT_TOKEN).toEqual({ isSet: true, isSaved: true })
  for (const response of [read, saved, tested]) expect(await response.text()).not.toContain(TELEGRAM_TOKEN)
  expect(JSON.stringify(testCase.logEntries)).not.toContain(TELEGRAM_TOKEN)
})
