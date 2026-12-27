import { expect, spyOn, test } from 'bun:test'
import { createEpisode } from '../shared/episodes.fixture'
import { readConfig } from './config'
import type { Config } from './config'
import { saveFollowing, saveJob } from './db'
import { openTestDatabase } from './db.fixture'
import { OwnerError } from './errors'
import { createLock } from './jobs'
import { createJob } from './jobs.fixture'
import type { Services } from './jobs'
import { createLog } from './log'
import { runLoop } from './loop'
import { createRuntime } from './runtime'
import type { BuildClients, Runtime } from './runtime'
import type { FetchLatestRelease } from './release-check'
import type { Provider } from './providers/provider'
import { createProviderRegistry } from './providers/registry'
import { createServices } from './services.fixture'
import type { GivenServices } from './services.fixture'
import type { StateAnswer } from './state'

class EndOfCase extends Error {}

const REQUIRED = { SONARR_API_KEY: 'invented-sonarr-key-a', QBIT_PASSWORD: 'invented-password-a', JACKETT_API_KEY: 'invented-jackett-a' }

function createConfig(env: Record<string, string> = {}): Config {
  return readConfig({ ...REQUIRED, ...env })
}

const CONFIG_B = {
  SONARR_API_KEY: 'invented-sonarr-key-b',
  QBIT_PASSWORD: 'invented-password-b',
  JACKETT_API_KEY: 'invented-jackett-b',
}

/** Each config is known by its Sonarr key, and its clients are the fakes that the case gave for that key. */
function createCase(
  clientsByKey: Record<string, GivenServices>,
  options: { endAtWait?: number; env?: Record<string, string>; config?: Config; fetchLatestRelease?: FetchLatestRelease } = {},
) {
  const { services: fixtureServices, logEntries } = createServices()
  let time = Date.parse('2026-10-13T08:00:00Z')
  let waitCount = 0
  const waitHooks: (() => void)[] = []
  const buildClients: BuildClients = (config) => {
    const { sonarr, radarr, qbittorrent, jellyfin, providers } = createServices(clientsByKey[config.sonarrApiKey]).services
    return { sonarr, radarr, qbittorrent, jellyfin, providers }
  }
  const secrets: string[] = []
  const db = openTestDatabase()
  const runtime = createRuntime({
    db,
    config: options.config ?? createConfig(options.env),
    environment: {},
    buildClients,
    log: fixtureServices.log,
    secrets,
    fetchLatestRelease: options.fetchLatestRelease,
    shared: {
      getAnimeLists: fixtureServices.getAnimeLists,
      getRussianTitle: fixtureServices.getRussianTitle,
      now: () => new Date(time),
      wait: () => {
        waitCount += 1
        waitHooks[waitCount - 1]?.()
        time += 60_000
        return waitCount === (options.endAtWait ?? 2) ? Promise.reject(new EndOfCase()) : Promise.resolve()
      },
      runLocked: createLock(),
    },
  })
  const runToEnd = async () => {
    const error = await runLoop(db, runtime).catch((reason: unknown) => reason)
    if (!(error instanceof EndOfCase)) throw error
  }
  return { db, runtime, logEntries, runToEnd, onWait: (index: number, hook: () => void) => (waitHooks[index - 1] = hook), moveTime: (ms: number) => (time += ms) }
}

function recordCalls(name: string, calls: string[]): GivenServices {
  return {
    sonarr: { getRecycleBin: () => (calls.push(`${name} sonarr`), Promise.resolve('/data/recycle')), getSeries: () => Promise.resolve([]) },
    qbittorrent: { createMissingCategory: () => (calls.push(`${name} category`), Promise.resolve()) },
  }
}

test('a round after a replace calls the new clients, and the old clients get no further call', async () => {
  const calls: string[] = []
  const testCase = createCase(
    { 'invented-sonarr-key-a': recordCalls('old', calls), 'invented-sonarr-key-b': recordCalls('new', calls) },
    { env: { CHECK_INTERVAL_MINUTES: '1' } },
  )
  testCase.onWait(1, () => testCase.runtime.replace(createConfig({ ...CONFIG_B, CHECK_INTERVAL_MINUTES: '1' })))

  await testCase.runToEnd()

  expect(calls.filter((call) => call.startsWith('old'))).toEqual(['old category', 'old sonarr'])
  expect(calls.filter((call) => call.startsWith('new'))).toEqual(['new category', 'new sonarr'])
  expect(calls.indexOf('new category')).toBeGreaterThan(calls.lastIndexOf('old sonarr'))
})

test('a replace during a round leaves that round on its old clients', async () => {
  const calls: string[] = []
  let replace = () => {}
  const old = recordCalls('old', calls)
  const testCase = createCase(
    {
      'invented-sonarr-key-a': {
        ...old,
        sonarr: {
          ...old.sonarr,
          getRecycleBin: () => {
            replace()
            calls.push('old sonarr')
            return Promise.resolve('/data/recycle')
          },
        },
      },
      'invented-sonarr-key-b': recordCalls('new', calls),
    },
    { endAtWait: 1 },
  )
  replace = () => testCase.runtime.replace(createConfig(CONFIG_B))

  await testCase.runToEnd()

  expect(calls).toEqual(['old category', 'old sonarr'])
})

test('a replace during a job step leaves the next job and the round to the new clients', async () => {
  const calls: string[] = []
  let replace = () => {}
  const createJobClients = (name: string): GivenServices => {
    const given = recordCalls(name, calls)
    return {
      ...given,
      qbittorrent: {
        ...given.qbittorrent,
        getTorrent: (infoHash) => {
          calls.push(`${name} job ${infoHash}`)
          if (name === 'old') replace()
          return Promise.resolve(null)
        },
      },
    }
  }
  const testCase = createCase(
    { 'invented-sonarr-key-a': createJobClients('old'), 'invented-sonarr-key-b': createJobClients('new') },
    { endAtWait: 1 },
  )
  for (const infoHash of ['first', 'second']) {
    const { id: _id, ...job } = createJob({ infoHash, state: 'downloading' })
    saveJob(testCase.db, job)
  }
  replace = () => testCase.runtime.replace(createConfig(CONFIG_B))

  await testCase.runToEnd()

  expect(calls).toHaveLength(5)
  expect(calls.filter((call) => call.startsWith('old job'))).toHaveLength(1)
  expect(calls.filter((call) => call.startsWith('new job'))).toHaveLength(1)
  expect(calls.at(-1)).toBe('new sonarr')
})

test('a request after a replace is answered by the new Sonarr, and a running request finishes with the old one', async () => {
  const series = (title: string) => [{ id: 1, title, seasons: [{ seasonNumber: 1, monitored: true }] }]
  let releaseOldAnswer = () => {}
  let oldCallCount = 0
  const testCase = createCase({
    'invented-sonarr-key-a': {
      sonarr: {
        getSeries: async () => {
          oldCallCount += 1
          if (oldCallCount > 1) await new Promise<void>((resolve) => (releaseOldAnswer = resolve))
          return series('Old Harbor')
        },
      },
    },
    'invented-sonarr-key-b': { sonarr: { getSeries: () => Promise.resolve(series('New Harbor')) } },
  })
  const getTitles = async () => {
    const response = await testCase.runtime.fetch(new Request('http://localhost/api/library'))
    return ((await response.json()) as { series: { title: string }[] }).series.map((tile) => tile.title)
  }
  // The first answer is kept for reuse. The second call of the old Sonarr waits for the release.
  expect(await getTitles()).toEqual(['Old Harbor'])
  testCase.moveTime(60_000)
  const runningRequest = getTitles()
  await Promise.resolve()

  testCase.runtime.replace(createConfig(CONFIG_B))
  const newTitles = await getTitles()
  releaseOldAnswer()

  expect(newTitles).toEqual(['New Harbor'])
  expect(await runningRequest).toEqual(['Old Harbor'])
})

async function getState(runtime: ReturnType<typeof createCase>['runtime']): Promise<StateAnswer> {
  return (await (await runtime.fetch(new Request('http://localhost/api/state'))).json()) as StateAnswer
}

function getNextRound(runtime: ReturnType<typeof createCase>['runtime']): string | undefined {
  return runtime.getNextRoundTime()?.toISOString()
}

const READABLE = {
  sonarr: { getSeries: () => Promise.resolve([]), getRecycleBin: () => Promise.resolve('/x') },
  qbittorrent: { createMissingCategory: () => Promise.resolve() },
}

test('a changed check interval moves the next round to the time of the replace plus the new interval', async () => {
  const testCase = createCase({ 'invented-sonarr-key-a': READABLE, 'invented-sonarr-key-b': READABLE }, { endAtWait: 1 })
  await testCase.runToEnd()
  expect(getNextRound(testCase.runtime)).toBe('2026-10-13T09:00:00.000Z')

  testCase.moveTime(10 * 60_000)
  testCase.runtime.replace(createConfig({ ...CONFIG_B, CHECK_INTERVAL_MINUTES: '15' }))

  const state = await getState(testCase.runtime)
  expect(getNextRound(testCase.runtime)).toBe('2026-10-13T08:26:00.000Z')
  expect(state.checkIntervalMinutes).toBe(15)
})

test('an unchanged check interval leaves the next round where it was', async () => {
  const testCase = createCase({ 'invented-sonarr-key-a': READABLE, 'invented-sonarr-key-b': READABLE }, { endAtWait: 1 })
  await testCase.runToEnd()

  testCase.moveTime(10 * 60_000)
  testCase.runtime.replace(createConfig(CONFIG_B))

  expect(getNextRound(testCase.runtime)).toBe('2026-10-13T09:00:00.000Z')
})

test('the log hides the secrets of the old config and of the new config after a replace', () => {
  const lines: string[] = []
  // The log writes its lines to console.error, and the case reads them to see that the secrets are hidden.
  const spy = spyOn(console, 'error').mockImplementation((line: string) => void lines.push(line))
  const secrets: string[] = []
  const log = createLog(secrets)
  const { services } = createServices()
  const runtime = createRuntime({
    db: openTestDatabase(),
    config: createConfig(),
    environment: {},
    buildClients: () => services,
    log,
    secrets,
    shared: services,
  })

  runtime.replace(createConfig(CONFIG_B))
  log.info('Sonarr said invented-sonarr-key-a and invented-sonarr-key-b.')

  expect(lines.at(-1)).toContain('Sonarr said [secret] and [secret].')
  expect(runtime.getCurrent().services.secrets).toContain('invented-sonarr-key-a')
  spy.mockRestore()
})

const NO_SECRETS = readConfig({})

test('while a required secret is missing the loop calls no service and logs one line, and a round runs after the save', async () => {
  const calls: string[] = []
  const testCase = createCase(
    { '': recordCalls('empty', calls), 'invented-sonarr-key-b': recordCalls('new', calls) },
    { config: NO_SECRETS, endAtWait: 4 },
  )
  testCase.onWait(3, () => testCase.runtime.replace(createConfig(CONFIG_B)))

  await testCase.runToEnd()

  expect(calls).toEqual(['new category', 'new sonarr'])
  const lines = testCase.logEntries.filter((entry) => entry.message.includes("in 'Settings'"))
  expect(lines).toHaveLength(1)
  expect(lines[0]!.message).toContain('API key of Sonarr')
})

test('a secret that is removed later stops the loop again, and the state still names the missing setting', async () => {
  const calls: string[] = []
  const testCase = createCase({ 'invented-sonarr-key-a': recordCalls('old', calls), '': recordCalls('empty', calls) }, { endAtWait: 3 })
  testCase.onWait(1, () => testCase.runtime.replace(readConfig({ QBIT_PASSWORD: 'invented-password-a', JACKETT_API_KEY: 'invented-jackett-a' })))

  await testCase.runToEnd()

  expect(calls).toEqual(['old category', 'old sonarr'])
  expect(testCase.logEntries.filter((entry) => entry.message.includes("in 'Settings'"))).toHaveLength(1)
  expect((await getState(testCase.runtime)).missingSettings).toEqual([{ name: 'SONARR_API_KEY', label: 'API key of Sonarr' }])
})

test('the state answer arrives with no service that has a secret asked, names the missing settings and writes no warning', async () => {
  const calls: string[] = []
  const testCase = createCase({ '': recordCalls('empty', calls) }, { config: NO_SECRETS })

  const response = await testCase.runtime.fetch(new Request('http://localhost/api/state'))
  const state = (await response.json()) as StateAnswer

  expect(response.status).toBe(200)
  expect(calls).toEqual([])
  expect(state.missingSettings.map(({ name }) => name)).toEqual(['SONARR_API_KEY', 'QBIT_PASSWORD', 'JACKETT_API_KEY'])
  expect(state.followedSeries).toEqual([])
  expect(testCase.logEntries.filter((entry) => entry.level !== 'info')).toEqual([])
})

test('the state answer holds the followed series of the database while Sonarr has no key', async () => {
  const testCase = createCase({ '': recordCalls('empty', []) }, { config: NO_SECRETS })
  saveFollowing(testCase.db, 7, '2026-10-13T08:00:00+00:00')

  const state = await getState(testCase.runtime)

  expect(state.followedSeries.map((series) => series.seriesId)).toEqual([7])
})

test.each([
  ['/api/library', 'GET'],
  ['/api/check', 'POST'],
  ['/api/jobs/retry', 'POST'],
])('%s is refused with a message that names the setting and "Settings" while a secret is missing', async (path, method) => {
  const testCase = createCase({ '': recordCalls('empty', []) }, { config: NO_SECRETS })

  const response = await testCase.runtime.fetch(
    new Request(`http://localhost${path}`, { method, headers: { 'content-type': 'application/json' }, body: method === 'POST' ? '{"seriesId":1,"jobId":1}' : undefined }),
  )

  expect(response.status).toBe(400)
  expect(((await response.json()) as { error: string }).error).toContain("The API key of Sonarr is not set. Enter it in 'Settings'.")
})

test('a request that starts a check is refused while one required secret is missing, also when the service it needs has a secret', async () => {
  const calls: string[] = []
  const testCase = createCase(
    { 'invented-sonarr-key-a': recordCalls('old', calls) },
    { config: readConfig({ SONARR_API_KEY: 'invented-sonarr-key-a', QBIT_PASSWORD: 'invented-password-a' }) },
  )

  const response = await testCase.runtime.fetch(
    new Request('http://localhost/api/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"seriesId":1}' }),
  )

  expect(response.status).toBe(400)
  expect(((await response.json()) as { error: string }).error).toContain('API key of Jackett')
  expect(calls).toEqual([])
})

const SEARCH_EPISODES = [createEpisode(1, 1), createEpisode(1, 2)]
const SEARCH_SONARR: GivenServices['sonarr'] = {
  getSeriesDetails: () => Promise.resolve({ title: 'Moonlit Harbor', alternateTitles: [], genres: [], year: 2020, tvdbId: null }),
  getEpisodes: () => Promise.resolve(SEARCH_EPISODES),
  getEpisodeFiles: () => Promise.resolve([]),
  getTitlesAndStatus: () => Promise.resolve({ titles: ['Moonlit Harbor'], status: 'continuing', tvdbId: null }),
  parse: () => Promise.resolve(null),
}
const SEARCH_PROVIDER: Provider = { name: 'rutracker', capabilities: ['titleSearch'], searchTitle: () => new Promise(() => {}), getTorrent: () => Promise.reject(new Error('No download.')) }

function createSearchCase() {
  return createCase({
    'invented-sonarr-key-a': { sonarr: SEARCH_SONARR, providers: createProviderRegistry([SEARCH_PROVIDER], () => Promise.reject(new Error('No download.'))) },
  })
}

async function postJson(runtime: Runtime, path: string, body: unknown): Promise<Response> {
  return runtime.fetch(
    new Request(`http://localhost${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  )
}

async function startSearch(runtime: Runtime): Promise<number> {
  const response = await postJson(runtime, '/api/search', { seriesId: 101, seasonNumber: 1, isFresh: false })
  return ((await response.json()) as { searchNumber: number }).searchNumber
}

test('a save that changes no Jackett setting keeps the running release searches', async () => {
  const testCase = createSearchCase()
  const searchNumber = await startSearch(testCase.runtime)

  testCase.runtime.replace(createConfig({ NOTIFY_FAILED_JOBS: 'true' }))

  const response = await testCase.runtime.fetch(new Request(`http://localhost/api/search/${searchNumber}`))
  expect(response.status).toBe(200)
})

test('a save that changes a Jackett setting ends the running release searches', async () => {
  const testCase = createSearchCase()
  const searchNumber = await startSearch(testCase.runtime)

  testCase.runtime.replace(createConfig({ JACKETT_RUTRACKER_INDEXER: 'other-indexer' }))

  const response = await testCase.runtime.fetch(new Request(`http://localhost/api/search/${searchNumber}`))
  expect(response.status).toBe(404)
})

test('a kept preview survives a save, also when the save changes a Jackett setting', async () => {
  const testCase = createSearchCase()
  const torrent = new TextEncoder().encode(`d4:infod6:lengthi42e4:name18:Moonlit.S01E01.mkv12:piece lengthi16384e6:pieces20:${'a'.repeat(20)}ee`)
  const preview = await postJson(testCase.runtime, '/api/preview', {
    seriesId: 101,
    input: { kind: 'torrentFile', data: Buffer.from(torrent).toString('base64') },
  })
  expect(preview.status).toBe(200)
  const { infoHash } = (await preview.json()) as { infoHash: string }

  testCase.runtime.replace(createConfig({ JACKETT_RUTRACKER_INDEXER: 'other-indexer' }))
  const download = await postJson(testCase.runtime, '/api/download', {
    seriesId: 101,
    infoHash,
    numbering: { kind: 'season', seasonNumber: 1, isChosenByOwner: false },
    isFollowOn: false,
    isNumberingUsed: false,
    files: [{ path: 'Moonlit.S01E01.mkv', code: 'S01E01', isSelected: true, isMadeByHand: false }],
  })

  expect(await download.text()).not.toContain('no longer holds the preview')
})

test('the state answer names the missing settings also when Sonarr cannot be reached', async () => {
  const testCase = createCase(
    { 'invented-sonarr-key-a': { sonarr: { getSeries: () => Promise.reject(new OwnerError('Sonarr cannot be reached.')) } } },
    { env: { QBIT_PASSWORD: '' } },
  )

  const state = await getState(testCase.runtime)

  expect(state.missingSettings.map(({ name }) => name)).toEqual(['QBIT_PASSWORD'])
})

test('a replace that turns the update check on asks GitHub at once, and a replace that turns it off hides the release', async () => {
  let requestCount = 0
  const testCase = createCase(
    { 'invented-sonarr-key-a': { sonarr: { getSeries: () => Promise.resolve([]) } } },
    {
      env: { CHECK_FOR_UPDATES: 'false' },
      fetchLatestRelease: async () => {
        requestCount += 1
        return { tag: 'v99.0.0', url: 'https://github.com/dankochetov/ongoarr/releases/tag/v99.0.0' }
      },
    },
  )
  const readNewerRelease = async () => ((await (await testCase.runtime.fetch(new Request('http://localhost/api/state'))).json()) as StateAnswer & { newerRelease: unknown }).newerRelease

  expect(await readNewerRelease()).toBeNull()
  expect(requestCount).toBe(0)

  testCase.runtime.replace(createConfig({ CHECK_FOR_UPDATES: 'true' }))
  await Bun.sleep(0)
  expect(requestCount).toBe(1)
  expect(await readNewerRelease()).toEqual({ version: '99.0.0', url: 'https://github.com/dankochetov/ongoarr/releases/tag/v99.0.0' })

  testCase.runtime.replace(createConfig({ CHECK_FOR_UPDATES: 'false' }))
  expect(await readNewerRelease()).toBeNull()
  expect(requestCount).toBe(1)
})
