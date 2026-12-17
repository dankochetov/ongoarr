import { describe, expect, test } from 'bun:test'
import type { Episode } from '../shared/episodes'
import { createEpisode } from '../shared/episodes.fixture'
import { createApp, createServiceReleaseSearches } from './app'
import { openTestDatabase } from './db.fixture'
import { createJellyfinClient } from './jellyfin'
import { createInventedJellyfin } from './jellyfin.fixture'
import type { InventedItem, InventedJellyfin, InventedSeries } from './jellyfin.fixture'
import type { SeriesDetailAnswer } from './library'
import { trackPageReads } from './page-watch-states.fixture'
import { createServices } from './services.fixture'
import type { SonarrSeries } from './sonarr'
import type { StateAnswer } from './state'

const MINUTE = 60 * 1000
const FINISHED = { 'user-1': { Played: true } }
const STARTED_TICKS = 600_000_000
const UNWATCHED = { 'user-1': { Played: false } }
const NEVER = new Promise<void>(() => {})

const SERIES: SonarrSeries = {
  id: 101,
  tvdbId: 555,
  title: 'Moonlit Harbor',
  seasons: [{ seasonNumber: 1, monitored: true }],
}

function createItems(userData: InventedItem['userData'][]): InventedItem[] {
  return userData.map((data, index) => ({ season: 1, number: index + 1, userData: data }))
}

/** The item of a user who started it and did not finish it. */
function createStartedItem(number: number, season = 1): InventedItem {
  return { season, number, playbackPositionTicks: STARTED_TICKS, userData: UNWATCHED }
}

/** The episode numbers of season 1 with a file, one for each given item. */
function createFileEpisodes(count: number, hasFile = true): Episode[] {
  return Array.from({ length: count }, (_, index) => createEpisode(1, index + 1, { hasFile }))
}

type Case = {
  jellyfin?: Partial<InventedJellyfin>
  items: InventedItem[]
  episodes?: Episode[]
  series?: SonarrSeries[]
  followed?: number[]
  key?: boolean
}

function createCase(given: Case) {
  const clock = { time: Date.parse('2026-10-13T08:00:00Z') }
  const sonarrSeries = given.series ?? [SERIES]
  const jellyfinSeries: InventedSeries[] = sonarrSeries.map((series, index) => ({
    id: `series-${index}`,
    tvdbId: String(series.tvdbId),
    items: given.items,
  }))
  const jellyfinConfig: InventedJellyfin = { userIds: ['user-1', 'user-2'], series: jellyfinSeries, ...given.jellyfin }
  const invented = createInventedJellyfin(jellyfinConfig)
  const { services, logEntries } = createServices({
    sonarr: {
      getSeries: () => Promise.resolve(sonarrSeries),
      getEpisodes: () => Promise.resolve(given.episodes ?? createFileEpisodes(given.items.length)),
    },
    jellyfin: invented.client,
    now: () => new Date(clock.time),
  })
  const db = openTestDatabase({ followedSeriesIds: given.followed ?? sonarrSeries.map((series) => series.id) })
  const app = createApp({
    db,
    services,
    checkIntervalMinutes: 15,
    releaseSearches: createServiceReleaseSearches(db, services),
  })
  const readState = async () => (await (await app.request('/api/state')).json()) as StateAnswer
  const readDetail = async (seriesId = 101) =>
    (await (await app.request(`/api/library/series/${seriesId}`)).json()) as SeriesDetailAnswer
  const reads = trackPageReads(services)
  const countReads = () => invented.requests.filter((request) => request.url.endsWith('/Users')).length
  // Waits until every read has ended. A read that is held never ends, so a case with a held Jellyfin uses flush.
  const settle = () => reads.settle()
  const flush = () => Bun.sleep(0)
  const advance = (milliseconds: number) => {
    clock.time += milliseconds
  }
  return {
    app,
    services,
    logEntries,
    jellyfinConfig,
    readState,
    readDetail,
    countReads,
    settle,
    flush,
    advance,
    requests: invented.requests,
  }
}

function getWatched(answer: StateAnswer, seriesId = 101) {
  const strips = answer.followedSeries.find((series) => series.seriesId === seriesId)!.strips
  return strips.flatMap((strip) => strip.episodes.map((episode) => episode.isWatched === true))
}

function getDetailWatched(answer: SeriesDetailAnswer) {
  return answer.strips.flatMap((strip) => strip.episodes.map((episode) => episode.isWatched === true))
}

const MIXED_ITEMS = createItems([FINISHED, UNWATCHED, UNWATCHED, {}]).map((item, index) => (index === 1 ? createStartedItem(2) : item))

describe('the checkmarks of the state answer', () => {
  test('the first answer has no checkmark, and the next answer has it for watched episodes only', async () => {
    const given = createCase({ items: MIXED_ITEMS })

    expect(getWatched(await given.readState())).toEqual([false, false, false, false])
    await given.settle()

    expect(getWatched(await given.readState())).toEqual([true, false, false, false])
  })

  test('the detail page of a series gets the same checkmarks', async () => {
    const given = createCase({ items: MIXED_ITEMS, followed: [] })

    expect(getDetailWatched(await given.readDetail())).toEqual([false, false, false, false])
    await given.settle()

    expect(getDetailWatched(await given.readDetail())).toEqual([true, false, false, false])
  })

  test('one user who finished an episode is enough, and a user who is not known has no state that makes it watched', async () => {
    const given = createCase({
      items: createItems([
        { 'user-1': { Played: false }, 'user-2': { Played: true } },
        { 'user-1': { Played: false } },
        { 'user-1': { Played: true } },
        { 'user-1': { Played: false }, 'user-2': { Played: false } },
      ]).map((item) => ({ ...item, playbackPositionTicks: STARTED_TICKS })),
    })
    await given.readState()
    await given.settle()

    expect(getWatched(await given.readState())).toEqual([true, false, true, false])
  })

  test('an episode without a file shows no checkmark, also when Jellyfin has the item as watched', async () => {
    const given = createCase({
      items: createItems([FINISHED, FINISHED]),
      episodes: [createEpisode(1, 1, { hasFile: true }), createEpisode(1, 2, { hasFile: false })],
    })
    await given.readState()
    await given.settle()

    expect(getWatched(await given.readState())).toEqual([true, false])
  })

  test('a library file with several episodes gives each of them its checkmark, and a special of season 0 has its own', async () => {
    const given = createCase({
      items: [
        { season: 1, number: 1, numberEnd: 2, userData: FINISHED },
        createStartedItem(1, 0),
      ],
      series: [{ ...SERIES, seasons: [{ seasonNumber: 0, monitored: true }, { seasonNumber: 1, monitored: true }] }],
      episodes: [createEpisode(0, 1, { hasFile: true }), createEpisode(1, 1, { hasFile: true }), createEpisode(1, 2, { hasFile: true })],
    })
    await given.readState()
    await given.settle()

    expect(getWatched(await given.readState())).toEqual([false, true, true])
  })

  test('an episode that Jellyfin does not have shows no checkmark', async () => {
    const given = createCase({ items: createItems([FINISHED]), episodes: createFileEpisodes(2) })
    await given.readState()
    await given.settle()

    expect(getWatched(await given.readState())).toEqual([true, false])
  })

  test('a series without a TVDB id gets no read and no checkmark', async () => {
    const given = createCase({ items: MIXED_ITEMS, series: [{ ...SERIES, tvdbId: 0 }] })

    await given.readState()
    await given.settle()

    expect(given.requests).toEqual([])
    expect(getWatched(await given.readState())).toEqual([false, false, false, false])
  })

  test('a series without any file gets no read', async () => {
    const given = createCase({ items: MIXED_ITEMS, episodes: createFileEpisodes(4, false) })

    await given.readState()
    await given.readDetail()
    await given.settle()

    expect(given.requests).toEqual([])
  })
})

describe('the series that the answer shows with a file', () => {
  const SEASONS = [
    { seasonNumber: 0, monitored: true },
    { seasonNumber: 1, monitored: true },
    { seasonNumber: 2, monitored: false },
  ]

  test('files only in a season that the state answer does not show start no read', async () => {
    const given = createCase({
      items: MIXED_ITEMS,
      series: [{ ...SERIES, seasons: SEASONS }],
      episodes: [createEpisode(1, 1, { hasFile: false }), createEpisode(2, 1, { hasFile: true })],
    })

    await given.readState()
    await given.settle()

    expect(given.requests).toEqual([])
  })

  test('files only in the specials start no read for the detail page', async () => {
    const given = createCase({
      items: MIXED_ITEMS,
      series: [{ ...SERIES, seasons: SEASONS }],
      followed: [],
      episodes: [createEpisode(0, 1, { hasFile: true }), createEpisode(1, 1, { hasFile: false })],
    })

    await given.readDetail()
    await given.settle()

    expect(given.requests).toEqual([])
  })

  test('a shown episode with a file starts one read, also when other seasons have files that are not shown', async () => {
    const episodes = [createEpisode(0, 1, { hasFile: true }), createEpisode(1, 1, { hasFile: true }), createEpisode(2, 1, { hasFile: true })]
    const state = createCase({ items: MIXED_ITEMS, series: [{ ...SERIES, seasons: SEASONS }], episodes })
    const detail = createCase({ items: MIXED_ITEMS, series: [{ ...SERIES, seasons: SEASONS }], episodes, followed: [] })

    await Promise.all([state.readState(), state.readState(), detail.readDetail(), detail.readDetail()])
    await state.settle()
    await detail.settle()

    expect(state.countReads()).toBe(1)
    expect(detail.countReads()).toBe(1)
  })
})

describe('the reads of Jellyfin for the page', () => {
  test('a Jellyfin that hangs does not delay the state answer or the detail answer, and one read runs', async () => {
    const given = createCase({ items: MIXED_ITEMS, jellyfin: { holdAnswers: NEVER } })

    const answers = await Promise.race([
      Promise.all([given.readState(), given.readDetail(), given.readState(), given.readDetail()]),
      Bun.sleep(1000).then(() => 'late'),
    ])

    expect(answers).not.toBe('late')
    await given.flush()
    expect(given.requests.length).toBe(1)
    expect(given.logEntries).toEqual([])
  })

  test('a failed read gives an answer without checkmarks, no banner, and one log line for each text', async () => {
    const given = createCase({ items: MIXED_ITEMS, jellyfin: { failingEndpoint: 'Users' } })

    const first = await given.readState()
    await given.settle()
    given.advance(6 * MINUTE)
    await given.readState()
    await given.settle()
    given.advance(6 * MINUTE)
    const third = await given.readState()
    await given.settle()

    expect(getWatched(first)).toEqual([false, false, false, false])
    expect(third.jellyfinProblem).toBeNull()
    expect(given.countReads()).toBe(3)
    expect(given.logEntries.map((entry) => entry.level)).toEqual(['warning'])
  })

  test('Jellyfin is read at most one time in 5 minutes, after a good read and after a failed read', async () => {
    const good = createCase({ items: MIXED_ITEMS })
    const failing = createCase({ items: MIXED_ITEMS, jellyfin: { failingEndpoint: 'Users' } })

    for (const given of [good, failing]) {
      await given.readState()
      await given.settle()
      given.advance(4 * MINUTE)
      await given.readState()
      await given.readDetail()
      await given.settle()
      expect(given.countReads()).toBe(1)
      given.advance(MINUTE)
      await given.readState()
      await given.settle()
      expect(given.countReads()).toBe(2)
    }
  })

  test('a failed read keeps the last good checkmarks, and they end one hour after the last good read', async () => {
    const given = createCase({ items: MIXED_ITEMS })
    await given.readState()
    await given.settle()
    given.jellyfinConfig.failingEndpoint = 'Users'

    const answers: boolean[][] = []
    for (let minute = 1; minute <= 61; minute += 1) {
      given.advance(MINUTE)
      answers[minute] = getWatched(await given.readState())
      await given.settle()
    }

    expect(answers[5]).toEqual([true, false, false, false])
    expect(answers[59]).toEqual([true, false, false, false])
    expect(answers[60]).toEqual([false, false, false, false])
    expect(given.countReads()).toBe(13)
  })

  test('a good read after a failed read replaces the checkmarks', async () => {
    const given = createCase({ items: MIXED_ITEMS })
    await given.readState()
    await given.settle()
    given.jellyfinConfig.failingEndpoint = 'Users'
    given.advance(5 * MINUTE)
    await given.readState()
    await given.settle()
    given.jellyfinConfig.failingEndpoint = undefined
    given.jellyfinConfig.series[0]!.items = createItems([UNWATCHED, FINISHED, UNWATCHED, UNWATCHED])
    given.advance(5 * MINUTE)
    await given.readState()
    await given.settle()

    expect(getWatched(await given.readState())).toEqual([false, true, false, false])
  })

  test('the main page and the detail page share one read', async () => {
    const given = createCase({ items: MIXED_ITEMS })

    await Promise.all([given.readState(), given.readDetail(), given.readState(), given.readDetail()])
    await given.settle()

    expect(given.countReads()).toBe(1)
    expect(getDetailWatched(await given.readDetail())).toEqual([true, false, false, false])
  })

  test('an empty key starts no read and the answers have no checkmarks', async () => {
    const requests: string[] = []
    const jellyfin = createJellyfinClient(
      { jellyfinUrl: 'http://jellyfin:8096', jellyfinApiKey: '' },
      { warning: () => {}, info: () => {} },
      (_service, url) => {
        requests.push(String(url))
        return Promise.reject(new Error('No request is expected.'))
      },
    )
    const { services } = createServices({
      sonarr: { getSeries: () => Promise.resolve([SERIES]), getEpisodes: () => Promise.resolve(createFileEpisodes(2)) },
      jellyfin,
    })
    const reads = trackPageReads(services)
    const db = openTestDatabase({ followedSeriesIds: [101] })
    const app = createApp({ db, services, checkIntervalMinutes: 15, releaseSearches: createServiceReleaseSearches(db, services) })

    const answer = (await (await app.request('/api/state')).json()) as StateAnswer
    await reads.settle()
    const detail = (await (await app.request('/api/library/series/101')).json()) as SeriesDetailAnswer

    expect(requests).toEqual([])
    expect(getWatched(answer)).toEqual([false, false])
    expect(getDetailWatched(detail)).toEqual([false, false])
    expect(answer.jellyfinProblem).toEqual({ kind: 'keyIsEmpty', keyPageUrl: null })
  })

  test('a page read never changes the banner, also when the last decision read failed', async () => {
    const given = createCase({ items: MIXED_ITEMS })
    await given.services.jellyfin.readEpisodeStates(555)
    expect(given.services.jellyfin.getProblem()).toBeNull()
    given.jellyfinConfig.failingEndpoint = 'Users'
    await given.services.jellyfin.readEpisodeStates(555)
    const problem = given.services.jellyfin.getProblem()
    expect(problem?.kind).toBe('readFailed')
    given.jellyfinConfig.failingEndpoint = undefined

    await given.readState()
    await given.settle()
    const answer = await given.readState()

    expect(answer.jellyfinProblem).toEqual(problem)
  })

  test('several series are read one after the other, and a series that is not shown gets no read', async () => {
    const second: SonarrSeries = { ...SERIES, id: 102, tvdbId: 556, title: 'Paper Lanterns' }
    const third: SonarrSeries = { ...SERIES, id: 103, tvdbId: 557, title: 'Quiet Orchard' }
    const given = createCase({
      items: MIXED_ITEMS,
      series: [SERIES, second, third],
      followed: [101, 102],
      jellyfin: { holdAnswers: NEVER },
    })

    await given.readState()
    await given.flush()

    expect(given.requests.length).toBe(1)
    expect(given.requests.filter((request) => request.url.endsWith('/Users')).length).toBe(1)
  })

  test('only the shown series are read', async () => {
    const second: SonarrSeries = { ...SERIES, id: 102, tvdbId: 556, title: 'Paper Lanterns' }
    const third: SonarrSeries = { ...SERIES, id: 103, tvdbId: 557, title: 'Quiet Orchard' }
    const given = createCase({ items: MIXED_ITEMS, series: [SERIES, second, third], followed: [101, 102] })

    await given.readState()
    await given.settle()

    expect(given.countReads()).toBe(2)
  })

  test('the poster grid of the library makes no request to Jellyfin', async () => {
    const given = createCase({ items: MIXED_ITEMS })

    await given.app.request('/api/library')
    await given.settle()

    expect(given.requests).toEqual([])
  })
})
