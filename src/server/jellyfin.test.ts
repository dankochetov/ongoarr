import { describe, expect, test } from 'bun:test'
import { createJellyfinClient } from './jellyfin'
import { JELLYFIN_KEY, createInventedJellyfin } from './jellyfin.fixture'
import type { InventedSeries, InventedUserData } from './jellyfin.fixture'

const NO_LOG = { warning: () => {}, info: () => {} }
const EPISODE_9 = { seasonNumber: 3, episodeNumber: 9 }

function createSeries(userData: Record<string, InventedUserData>, tvdbId = '431162') {
  return { id: 'series-1', tvdbId, items: [{ season: 3, number: 9, userData }] }
}

test('an episode that no user watched is unwatched, and the requests carry the key only in the header', async () => {
  const { client, requests } = createInventedJellyfin({
    userIds: ['a', 'b'],
    series: [createSeries({ a: { Played: false }, b: { Played: false } })],
  })

  const states = await client.readEpisodeStates(431162)

  expect(states(EPISODE_9)).toBe('unwatched')
  expect(requests[0]!.url).toBe('http://jellyfin:8096/Users')
  expect(requests.every((request) => request.authorization === `MediaBrowser Token="${JELLYFIN_KEY}"`)).toBe(true)
  expect(requests.some((request) => request.url.includes(JELLYFIN_KEY))).toBe(false)
})

test.each([
  ['a second user played it', { a: { Played: false }, b: { Played: true } }],
])('an episode is watched when %s', async (_name, userData) => {
  const { client } = createInventedJellyfin({ userIds: ['a', 'b'], series: [createSeries(userData)] })

  expect((await client.readEpisodeStates(431162))(EPISODE_9)).toBe('watched')
})

test.each([
  ['a user has no data for it', { a: { Played: false } }],
  ['Jellyfin has no episode with this number', null],
])('an episode is not known when %s', async (_name, userData) => {
  const series = userData === null ? { ...createSeries({}), items: [] } : createSeries(userData)
  const { client } = createInventedJellyfin({ userIds: ['a', 'b'], series: [series] })

  expect((await client.readEpisodeStates(431162))(EPISODE_9)).toBe('unknown')
})

test('a series that has no matching TVDB id, or no id, gives no known state', async () => {
  const { client } = createInventedJellyfin({ userIds: ['a'], series: [createSeries({ a: { Played: false } }, '1')] })

  expect((await client.readEpisodeStates(431162))(EPISODE_9)).toBe('unknown')
  expect((await client.readEpisodeStates(null))(EPISODE_9)).toBe('unknown')
})

test('a file with several episodes gives its state to each of them, and a virtual item gives none', async () => {
  const { client } = createInventedJellyfin({
    userIds: ['a'],
    series: [
      {
        id: 'series-1',
        tvdbId: '1',
        items: [
          { season: 1, number: 1, numberEnd: 2, userData: { a: { Played: true } } },
          { season: 1, number: 3, locationType: 'Virtual', userData: { a: { Played: false } } },
        ],
      },
    ],
  })

  const states = await client.readEpisodeStates(1)

  expect([1, 2, 3].map((episodeNumber) => states({ seasonNumber: 1, episodeNumber }))).toEqual(['watched', 'watched', 'unknown'])
})

test('a user who cannot see the series adds nothing, and the others decide', async () => {
  const { client } = createInventedJellyfin({
    userIds: ['a', 'b'],
    visibleTo: { 'series-1': ['a'] },
    series: [createSeries({ a: { Played: false } })],
  })

  expect((await client.readEpisodeStates(431162))(EPISODE_9)).toBe('unwatched')
})

test('a failed call gives no known state, shows the problem once in the log, and the next good read clears it', async () => {
  const lines: string[] = []
  const log = { warning: (line: string) => lines.push(line), info: (line: string) => lines.push(line) }
  const failing = createInventedJellyfin({ userIds: ['a'], series: [], failingEndpoint: 'Users' }, log)

  await failing.client.readEpisodeStates(1)
  await failing.client.readEpisodeStates(1)

  expect(failing.client.getProblem()).toMatchObject({ kind: 'readFailed' })
  expect(lines).toHaveLength(1)
  expect(lines[0]).not.toContain(JELLYFIN_KEY)
})

test('an empty key sends no request and gives the problem keyIsEmpty', async () => {
  const requests: string[] = []
  const fetchAnswer = (_service: string, url: string | URL) => {
    requests.push(String(url))
    return Promise.reject(new Error('The case does not expect this call.'))
  }
  const client = createJellyfinClient({ jellyfinUrl: 'http://jellyfin:8096', jellyfinApiKey: '' }, NO_LOG, fetchAnswer)

  expect((await client.readEpisodeStates(1))(EPISODE_9)).toBe('unknown')
  expect(await client.readMovieState(1)).toBe('unknown')
  expect(requests).toEqual([])
  expect(client.getProblem()).toEqual({ kind: 'keyIsEmpty', keyPageUrl: null })
})

test.each([
  ['an address with a port', 'http://192.168.1.20:8096', 'http://192.168.1.20:8096/web/#/dashboard/keys'],
  ['an address with a path', 'https://media.example.test/jellyfin', 'https://media.example.test/jellyfin/web/#/dashboard/keys'],
  ['an address with a slash at its end', 'https://media.example.test/jellyfin/', 'https://media.example.test/jellyfin/web/#/dashboard/keys'],
  ['the default address with a slash at its end', 'http://jellyfin:8096/', null],
])('the problem keyIsEmpty names the key page for %s', (_name, jellyfinUrl, keyPageUrl) => {
  const client = createJellyfinClient({ jellyfinUrl, jellyfinApiKey: '' }, NO_LOG)

  expect(client.getProblem()).toEqual({ kind: 'keyIsEmpty', keyPageUrl })
})

test('a movie is read by its TMDB id', async () => {
  const movie = (userData: Record<string, { Played?: boolean }>) =>
    createInventedJellyfin({
      userIds: ['a', 'b'],
      series: [{ id: 'movie-1', kind: 'Movie', tmdbId: '9001', items: [{ userData }] }],
    }).client

  expect(await movie({ a: { Played: false }, b: { Played: false } }).readMovieState(9001)).toBe('unwatched')
  expect(await movie({ a: { Played: false }, b: { Played: true } }).readMovieState(9001)).toBe('watched')
  expect(await movie({ a: { Played: false } }).readMovieState(9001)).toBe('unknown')
  expect(await movie({ a: { Played: false } }).readMovieState(1)).toBe('unknown')
})

const PLAYED_CASES = [
  [true, 'watched'],
  [false, 'unwatched'],
  [undefined, 'unknown'],
  [null, 'unknown'],
  ['true', 'unknown'],
  [1, 'unknown'],
] as const
const POSITIONS = [undefined, 0, 600_000_000] as const

/** Reads an episode, the same episode for the page, and a movie from Jellyfin answers with the same user data. */
async function readAllStates(
  userData: Record<string, InventedUserData>,
  playbackPositionTicks: number | undefined,
  userIds = Object.keys(userData),
) {
  const episodes = createInventedJellyfin({
    userIds,
    series: [{ id: 'series-1', tvdbId: '431162', items: [{ season: 3, number: 9, playbackPositionTicks, userData }] }],
  }).client
  const movie = createInventedJellyfin({
    userIds,
    series: [{ id: 'movie-1', kind: 'Movie', tmdbId: '9001', items: [{ playbackPositionTicks, userData }] }],
  }).client
  const pageRead = await episodes.readPageStates(431162)
  return {
    episode: (await episodes.readEpisodeStates(431162))(EPISODE_9),
    page: pageRead.kind === 'read' ? pageRead.getState(EPISODE_9) : pageRead.errorText,
    movie: await movie.readMovieState(9001),
  }
}

describe.each(PLAYED_CASES)('Played is %p', (played, expected) => {
  test.each(POSITIONS)('and the position is %p, only Played decides', async (playbackPositionTicks) => {
    expect(await readAllStates({ a: { Played: played } }, playbackPositionTicks)).toEqual({
      episode: expected,
      page: expected,
      movie: expected,
    })
  })
})

test.each([
  ['no user finished it', { a: { Played: false }, b: { Played: false } }, 'unwatched'],
  ['one user finished it and another user did not', { a: { Played: true }, b: { Played: false } }, 'watched'],
  ['one user finished it and another user is not known', { a: { Played: true } }, 'watched'],
  ['one user did not finish it and another user is not known', { a: { Played: false } }, 'unknown'],
] as const)('with a playback position, an item is %s', async (_name, userData, expected) => {
  expect(await readAllStates(userData, 600_000_000, ['a', 'b'])).toEqual({ episode: expected, page: expected, movie: expected })
})

test('season 0 and episode 0 are valid episode numbers', async () => {
  const { client } = createInventedJellyfin({
    userIds: ['a'],
    series: [
      {
        id: 'series-1',
        tvdbId: '1',
        items: [
          { season: 0, number: 1, userData: { a: { Played: true } } },
          { season: 1, number: 0, userData: { a: { Played: false } } },
        ],
      },
    ],
  })

  const states = await client.readEpisodeStates(1)

  expect(states({ seasonNumber: 0, episodeNumber: 1 })).toBe('watched')
  expect(states({ seasonNumber: 1, episodeNumber: 0 })).toBe('unwatched')
})

const SERIES_WITH_TWO_USERS = createSeries({ a: { Played: false }, b: { Played: true } })
const MOVIE_WITH_TWO_USERS: InventedSeries = {
  id: 'movie-1',
  kind: 'Movie',
  tmdbId: '9001',
  items: [{ userData: { a: { Played: false }, b: { Played: true } } }],
}

describe.each([
  ['withoutItems', 'an answer without its list'],
  ['cutShort', 'an answer with fewer items than its count'],
] as const)('%s', (kind, description) => {
  test.each([
    ['series list', 'Items'],
    ['episode list', 'Shows'],
  ] as const)(`%s: ${description} fails the read, and the watched episode of the other user is not lost`, async (_name, endpoint) => {
    const { client } = createInventedJellyfin({
      userIds: ['a', 'b'],
      series: [SERIES_WITH_TWO_USERS],
      incompleteAnswer: { userId: 'b', endpoint, kind },
    })

    expect((await client.readEpisodeStates(431162))(EPISODE_9)).toBe('unknown')
    expect(client.getProblem()).toMatchObject({ kind: 'readFailed' })
  })

  test(`movie list: ${description} fails the read`, async () => {
    const { client } = createInventedJellyfin({
      userIds: ['a', 'b'],
      series: [MOVIE_WITH_TWO_USERS],
      incompleteAnswer: { userId: 'b', endpoint: 'Items', kind },
    })

    expect(await client.readMovieState(9001)).toBe('unknown')
    expect(client.getProblem()).toMatchObject({ kind: 'readFailed' })
  })
})

test('a user list that is no list fails the read', async () => {
  const { client } = createInventedJellyfin({ userIds: ['a'], series: [createSeries({ a: { Played: true } })], hasUsersWithoutList: true })

  expect((await client.readEpisodeStates(431162))(EPISODE_9)).toBe('unknown')
  expect(client.getProblem()).toMatchObject({ kind: 'readFailed' })
})

test('a complete empty list of series or movies is a valid answer, and the read has no problem', async () => {
  const { client } = createInventedJellyfin({ userIds: ['a'], series: [] })

  expect((await client.readEpisodeStates(431162))(EPISODE_9)).toBe('unknown')
  expect(await client.readMovieState(9001)).toBe('unknown')
  expect(client.getProblem()).toBeNull()
})

describe('the states for the page', () => {
  test('a failed read gives its error text without the key, and it does not change the problem of the banner', async () => {
    const { client } = createInventedJellyfin({ userIds: ['a'], series: [], failingEndpoint: 'Users' })

    const read = await client.readPageStates(431162)

    expect(read.kind).toBe('failed')
    expect(JSON.stringify(read)).not.toContain(JELLYFIN_KEY)
    expect(client.getProblem()).toBeNull()
  })
})

describe('the access check', () => {
  test('a good key and address pass, and the check asks only for the list of users with the key in the header', async () => {
    const { client, requests } = createInventedJellyfin({ userIds: ['a'], series: [] })

    await client.checkAccess()

    expect(requests.map((request) => request.url)).toEqual(['http://jellyfin:8096/Users'])
    expect(requests[0]!.authorization).toBe(`MediaBrowser Token="${JELLYFIN_KEY}"`)
  })

  test('a failed call throws its error, and the client keeps no problem and logs nothing', async () => {
    const lines: string[] = []
    const log = { warning: (line: string) => void lines.push(line), info: (line: string) => void lines.push(line) }
    const { client } = createInventedJellyfin({ userIds: ['a'], series: [], failingEndpoint: 'Users' }, log)

    await expect(client.checkAccess()).rejects.toThrow('Jellyfin answered 500 to Users')

    expect(client.getProblem()).toBeNull()
    expect(lines).toEqual([])
  })

  test('an answer that is no list of users fails the check', async () => {
    const { client } = createInventedJellyfin({ userIds: ['a'], series: [], hasUsersWithoutList: true })

    await expect(client.checkAccess()).rejects.toThrow('Jellyfin gave no list of users')
  })
})
