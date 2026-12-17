import { afterEach, expect, mock, spyOn, test } from 'bun:test'
import { FIXTURE_LISTS, TVDB_IDS } from './anime-lists.fixture'
import { createRussianTitleReader } from './anime-titles'
import { createEpisode } from '../shared/episodes.fixture'
import { getSearchQueries } from './providers/provider'
import { buildSeriesSearchItem, buildWithRussianTitle } from './release-search'
import type { LogEntry } from './services.fixture'

/** A cut of the Shikimori answer for the second season of DAN DA DAN. */
const shikimoriFixture: { answer: { id: number; russian: string } } = await Bun.file(
  new URL('./anime-titles.fixture.json', import.meta.url),
).json()
const MAL_ID = shikimoriFixture.answer.id
const DAY_MILLISECONDS = 24 * 60 * 60 * 1000

/**
 * The reader calls the global fetch, and a test must make no network call. The spy keeps each request and answers
 * with the response of the case.
 */
function answerFetch(getResponse: () => Response) {
  const requests: Request[] = []
  const answer = (input: string | URL | Request, init?: RequestInit) => {
    requests.push(new Request(input instanceof Request ? input.url : input.toString(), init))
    return Promise.resolve(getResponse())
  }
  spyOn(globalThis, 'fetch').mockImplementation(answer as typeof fetch)
  return requests
}

function createCase(getResponse: () => Response = () => Response.json(shikimoriFixture.answer)) {
  let time = new Date('2026-11-15T08:00:00Z').getTime()
  const logEntries: LogEntry[] = []
  const log = { warning: (message: string) => logEntries.push({ level: 'warning', message }) }
  const requests = answerFetch(getResponse)
  const read = createRussianTitleReader(() => new Date(time), log)
  return { read, requests, logEntries, wait: (milliseconds: number) => (time += milliseconds) }
}

afterEach(() => mock.restore())

test('the read asks shikimori.io for the MAL id with the User-Agent ongoarr and gives the Russian title', async () => {
  const { read, requests } = createCase()

  expect(await read(MAL_ID)).toBe('Дандадан 2')
  expect(requests.map((request) => request.url)).toEqual([`https://shikimori.io/api/animes/${MAL_ID}`])
  expect(requests[0]!.headers.get('User-Agent')).toBe('ongoarr')
  expect(requests[0]!.headers.has('Authorization')).toBe(false)
})

test('two reads of the same MAL id within one day make one request', async () => {
  const { read, requests, wait } = createCase()

  await read(MAL_ID)
  wait(DAY_MILLISECONDS - 1000)
  expect(await read(MAL_ID)).toBe('Дандадан 2')
  expect(requests).toHaveLength(1)

  wait(1000)
  await read(MAL_ID)
  expect(requests).toHaveLength(2)
})

test('a failed read gives no title for 10 minutes, logs a warning and is asked again after that time', async () => {
  const { read, requests, logEntries, wait } = createCase(() => new Response('Too many requests', { status: 429 }))

  expect(await read(MAL_ID)).toBeNull()
  wait(10 * 60 * 1000 - 1000)
  expect(await read(MAL_ID)).toBeNull()
  expect(requests).toHaveLength(1)

  wait(1000)
  expect(await read(MAL_ID)).toBeNull()
  expect(requests).toHaveLength(2)
  expect(logEntries[0]?.message).toContain(`The Russian title of the MAL id ${MAL_ID} could not be read.`)
})

test('an answer that is no anime gives no title', async () => {
  const { read } = createCase(() => new Response('<html></html>', { status: 200 }))

  expect(await read(MAL_ID)).toBeNull()
})

test('a failed read gives the queries of an anime without a Russian title and no error', async () => {
  const { read } = createCase(() => new Response('Bad gateway', { status: 502 }))
  const input = {
    seriesId: 101,
    seasonNumber: 2,
    details: { title: 'Dan Da Dan', alternateTitles: ['Dandadan'], genres: [], year: 2024, tvdbId: TVDB_IDS.danDaDan },
    episodes: [createEpisode(2, 1)],
    episodeFiles: [],
    jobs: [],
    now: new Date('2026-11-15T08:00:00Z'),
    animeLists: FIXTURE_LISTS,
    ownerTitles: [],
  }

  const item = await buildWithRussianTitle((russianTitle) => buildSeriesSearchItem({ ...input, russianTitle }), read)

  expect(getSearchQueries(item.searchTitles)).toEqual(['Dan Da Dan', 'Dandadan'])
})
