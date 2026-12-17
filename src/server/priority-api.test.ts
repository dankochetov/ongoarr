import { expect, test } from 'bun:test'
import { TVDB_IDS, FIXTURE_LISTS } from './anime-lists.fixture'
import { createApp, createServiceReleaseSearches } from './app'
import { loadFollowedSeries, loadSources, saveNyaaSettings } from './db'
import { openTestDatabase } from './db.fixture'
import { createProviderRegistry } from './providers/registry'
import type { Source } from './schema'
import { createInventedProvider, createServices, failTheCase } from './services.fixture'
import type { SonarrSeries } from './sonarr'
import type { StateAnswer } from './state'
import { createSource } from './sources.fixture'

const NYAA = createInventedProvider('nyaa', failTheCase)

type Calls = { series: number; details: number }

function createPriorityApp(options: { sources?: Source[]; followedSeriesIds?: number[]; series?: SonarrSeries[]; hasNyaa?: boolean } = {}) {
  const db = openTestDatabase({ sources: options.sources ?? [], followedSeriesIds: options.followedSeriesIds ?? [101] })
  const calls: Calls = { series: 0, details: 0 }
  const library = options.series ?? [{ id: 101, title: 'Moonlit Harbor', tvdbId: 5, genres: ['Drama'], seasons: [] }]
  const { services } = createServices({
    sonarr: {
      getSeries: () => {
        calls.series += 1
        return Promise.resolve(library)
      },
      getEpisodes: () => Promise.resolve([]),
      getSeriesDetails: () => {
        calls.details += 1
        return failTheCase()
      },
      updateSeries: () => Promise.resolve(),
    },
    providers: createProviderRegistry(options.hasNyaa === false ? [] : [NYAA], failTheCase),
    getAnimeLists: () => FIXTURE_LISTS,
  })
  const app = createApp({
    db,
    services,
    checkIntervalMinutes: 15,
    releaseSearches: createServiceReleaseSearches(db, services),
  })
  const post = (path: string, body: unknown) =>
    app.request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const readState = async () => (await (await app.request('/api/state')).json()) as StateAnswer
  return { db, calls, post, readState }
}

const TOPIC = (id: number) => ({ topicUrl: `https://exampletracker.org/forum/viewtopic.php?t=${id}`, topicKey: `exampletracker:${id}` })

test('the priority of a source is stored, and the state answer gives its sources by priority and then by rank', async () => {
  const sources = [
    createSource({ id: 1, rank: 1, priority: 1, ...TOPIC(1) }),
    createSource({ id: 2, rank: 2, priority: 1, ...TOPIC(2) }),
    createSource({ id: 3, rank: 3, priority: 1, ...TOPIC(3) }),
  ]
  const { db, post, readState } = createPriorityApp({ sources })

  const response = await post('/api/sources/priority', { sourceId: 3, priority: 5 })

  expect(response.status).toBe(200)
  const answer = await readState()
  expect(answer.followedSeries[0]!.sources.map((source) => [source.id, source.priority])).toEqual([
    [3, 5],
    [1, 1],
    [2, 1],
  ])
  // A change of the priority does not change a rank.
  expect(loadSources(db).map((source) => [source.id, source.rank])).toEqual([
    [1, 1],
    [2, 2],
    [3, 3],
  ])
})

test.each([[100], [-1], [1.5], ['3'], [null]])('the priority %p is refused and nothing changes', async (priority) => {
  const { db, post } = createPriorityApp({ sources: [createSource({ id: 1, priority: 1 })] })

  const response = await post('/api/sources/priority', { sourceId: 1, priority })

  expect(response.status).toBe(400)
  expect(loadSources(db)[0]!.priority).toBe(1)
})

test('the priority of an unknown source gets a clear error', async () => {
  const { post } = createPriorityApp()

  const response = await post('/api/sources/priority', { sourceId: 9, priority: 2 })

  expect(response.status).toBe(404)
  expect(await response.json()).toEqual({ error: 'No source has the id 9. Reload the page and try again.' })
})

test('a move swaps only two sources of the same priority, and the ranks stay 1 to n', async () => {
  const sources = [
    createSource({ id: 1, rank: 1, priority: 1, ...TOPIC(1) }),
    createSource({ id: 2, rank: 2, priority: 2, ...TOPIC(2) }),
    createSource({ id: 3, rank: 3, priority: 1, ...TOPIC(3) }),
  ]
  const { db, post, readState } = createPriorityApp({ sources })

  const up = await post('/api/sources/move', { sourceId: 3, direction: 'up' })
  const refused = await post('/api/sources/move', { sourceId: 2, direction: 'up' })
  const refusedDown = await post('/api/sources/move', { sourceId: 2, direction: 'down' })

  expect(up.status).toBe(200)
  expect(refused.status).toBe(400)
  expect(refusedDown.status).toBe(400)
  expect(loadSources(db).map((source) => [source.id, source.rank])).toEqual([
    [1, 3],
    [2, 2],
    [3, 1],
  ])
  expect((await readState()).followedSeries[0]!.sources.map((source) => source.id)).toEqual([2, 3, 1])
})

const ANIME_SERIES: SonarrSeries = { id: 101, title: 'Bleach', tvdbId: TVDB_IDS.bleach, genres: [], seasons: [] }

test('the state answer gives the nyaa source of a followed anime, and no extra call to Sonarr', async () => {
  const { post, readState, calls } = createPriorityApp({ series: [ANIME_SERIES] })

  const answer = await readState()
  await post('/api/nyaa', { seriesId: 101, priority: 4, isEnabled: false })
  const changed = await readState()

  expect(answer.followedSeries[0]!.nyaa).toEqual({ priority: 0, isEnabled: true })
  expect(changed.followedSeries[0]!.nyaa).toEqual({ priority: 4, isEnabled: false })
  expect(calls.details).toBe(0)
})

test('the genre Anime makes a series an anime, and a series that is no anime has no nyaa source', async () => {
  const byGenre = createPriorityApp({ series: [{ ...ANIME_SERIES, tvdbId: 5, genres: ['Anime'] }] })
  const other = createPriorityApp({ series: [{ ...ANIME_SERIES, tvdbId: 5, genres: ['Drama'] }] })

  expect((await byGenre.readState()).followedSeries[0]!.nyaa).toEqual({ priority: 0, isEnabled: true })
  expect((await other.readState()).followedSeries[0]!.nyaa).toBeNull()
})

test('the state answer has no nyaa source while the nyaa provider is off', async () => {
  const { readState } = createPriorityApp({ series: [ANIME_SERIES], hasNyaa: false })

  expect((await readState()).followedSeries[0]!.nyaa).toBeNull()
})

test('the nyaa request stores the priority and the flag, each alone or both', async () => {
  const { db, post } = createPriorityApp()

  await post('/api/nyaa', { seriesId: 101, priority: 3 })
  await post('/api/nyaa', { seriesId: 101, isEnabled: false })

  expect(loadFollowedSeries(db)).toMatchObject([{ seriesId: 101, nyaaPriority: 3, isNyaaEnabled: false }])
})

test.each([
  [{ seriesId: 101, priority: 100 }],
  [{ seriesId: 101, priority: -1 }],
  [{ seriesId: 101, priority: 2.5 }],
  [{ seriesId: 101 }],
  [{ seriesId: 101, isEnabled: 'yes' }],
])('the nyaa request %p is refused and nothing changes', async (body) => {
  const { db, post } = createPriorityApp()

  const response = await post('/api/nyaa', body)

  expect(response.status).toBe(400)
  expect(loadFollowedSeries(db)).toMatchObject([{ nyaaPriority: 0, isNyaaEnabled: true }])
})

test('the nyaa request of a series that is not followed gets a clear error', async () => {
  const { post } = createPriorityApp()

  const response = await post('/api/nyaa', { seriesId: 202, priority: 1 })

  expect(response.status).toBe(404)
  expect(await response.json()).toEqual({ error: 'The series 202 is not followed. Reload the page and try again.' })
})

test('the end of following removes the nyaa values, so the next following starts with the defaults', async () => {
  const { db, post } = createPriorityApp()
  saveNyaaSettings(db, 101, { priority: 8, isEnabled: false })

  await post('/api/follow', { seriesId: 101, isFollowed: false })
  await post('/api/follow', { seriesId: 101, isFollowed: true })

  expect(loadFollowedSeries(db)).toMatchObject([{ seriesId: 101, nyaaPriority: 0, isNyaaEnabled: true }])
})

test('a download request with a priority above 99 is refused', async () => {
  const { post } = createPriorityApp()
  const request = { seriesId: 101, infoHash: 'a'.repeat(40), numbering: { kind: 'season', seasonNumber: 1, isChosenByOwner: false }, isFollowOn: true, isNumberingUsed: false, files: [], priority: 100 }

  const response = await post('/api/download', request)

  expect(response.status).toBe(400)
})
