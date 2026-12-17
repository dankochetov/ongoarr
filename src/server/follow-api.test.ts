import { expect, test } from 'bun:test'
import type { Episode } from '../shared/episodes'
import { createEpisode } from '../shared/episodes.fixture'
import { createApp, createServiceReleaseSearches } from './app'
import { loadFollowedMovieIds, loadFollowedSeriesIds, loadSources, saveMovieFollowing } from './db'
import { openTestDatabase } from './db.fixture'
import { followedSeries } from './schema'
import { createServices } from './services.fixture'
import type { SeriesChange, SonarrSeries } from './sonarr'
import type { StateAnswer } from './state'
import { createSource } from './sources.fixture'

type Library = { series: SonarrSeries[]; episodes: Episode[] }

function createFollowApp(db = openTestDatabase(), library: Library = { series: [], episodes: [] }) {
  const seriesUpdates: [number, SeriesChange][] = []
  const monitoredFlags: [number, boolean][] = []
  const { services } = createServices({
    sonarr: {
      getSeries: () => Promise.resolve(library.series),
      getEpisodes: () => Promise.resolve(library.episodes),
      updateSeries: (seriesId, change) => {
        seriesUpdates.push([seriesId, change])
        return Promise.resolve()
      },
    },
    radarr: {
      setMonitored: (movieId, isMonitored) => {
        monitoredFlags.push([movieId, isMonitored])
        return Promise.resolve()
      },
      // The answer to the follow starts a new read of the movies for the next state answer.
      getMovies: () => Promise.resolve([]),
    },
  })
  const app = createApp({
    db,
    services,
    checkIntervalMinutes: 15,
    releaseSearches: createServiceReleaseSearches(db, services),
  })
  const sendFollow = (seriesId: number, isFollowed: boolean) =>
    app.request('/api/follow', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ seriesId, isFollowed }),
    })
  const sendMovieFollow = (movieId: number, isFollowed: boolean) =>
    app.request('/api/follow', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ movieId, isFollowed }),
    })
  return { db, seriesUpdates, monitoredFlags, sendFollow, sendMovieFollow }
}

test('following on stores the followed series and sets Sonarr to monitor all new seasons', async () => {
  const { db, seriesUpdates, sendFollow } = createFollowApp()

  const response = await sendFollow(303, true)

  expect(response.status).toBe(200)
  expect(seriesUpdates).toEqual([[303, { monitorNewItems: 'all' }]])
  expect(db.select().from(followedSeries).all()).toEqual([
    { seriesId: 303, startedAt: '2026-10-13T08:00:00+00:00', searchedAt: null, nyaaPriority: 0, isNyaaEnabled: true, wasStalled: null },
  ])
})

test('following a series of the library stops the monitoring of its complete seasons', async () => {
  const series: SonarrSeries = {
    id: 303,
    title: 'Moonlit Harbor Tales',
    seasons: [0, 1, 2, 3, 4, 5].map((seasonNumber) => ({ seasonNumber, monitored: seasonNumber !== 3 })),
  }
  const episodes = [
    createEpisode(0, 1, { hasFile: true }),
    createEpisode(1, 1, { hasFile: true }),
    createEpisode(1, 2, { hasFile: true }),
    createEpisode(2, 1, { hasFile: true }),
    createEpisode(2, 2),
    createEpisode(3, 1, { hasFile: true }),
    createEpisode(4, 1, { hasFile: true }),
    createEpisode(4, 2, { airDateUtc: '2027-01-05T15:00:00Z' }),
  ]
  const { seriesUpdates, sendFollow } = createFollowApp(openTestDatabase(), { series: [series], episodes })

  await sendFollow(303, true)

  expect(seriesUpdates).toEqual([[303, { monitorNewItems: 'all', monitoredSeasons: [2, 4, 5] }]])
})

test('following on for a followed series keeps the monitored seasons in Sonarr', async () => {
  const seasons = [{ seasonNumber: 1, monitored: true }]
  const series: SonarrSeries = { id: 303, title: 'Moonlit Harbor Tales', seasons }
  const episodes = [createEpisode(1, 1, { hasFile: true })]
  const { seriesUpdates, sendFollow } = createFollowApp(openTestDatabase({ followedSeriesIds: [303] }), {
    series: [series],
    episodes,
  })

  await sendFollow(303, true)

  expect(seriesUpdates).toEqual([[303, { monitorNewItems: 'all' }]])
})

test('following on for a followed series keeps the time when its following started', async () => {
  const { db, sendFollow } = createFollowApp(openTestDatabase({ followedSeriesIds: [303] }))

  await sendFollow(303, true)

  expect(db.select().from(followedSeries).all()).toEqual([
    { seriesId: 303, startedAt: '2026-01-10T12:00:00+00:00', searchedAt: null, nyaaPriority: 0, isNyaaEnabled: true, wasStalled: null },
  ])
})

test('following off removes the followed series and its sources and does not change Sonarr', async () => {
  const sources = [
    createSource({ id: 1, seriesId: 101, rank: 1 }),
    createSource({ id: 2, seriesId: 101, rank: 2, topicKey: 'exampletracker:640002' }),
    createSource({ id: 3, seriesId: 202, rank: 1, topicKey: 'exampletracker:640003' }),
  ]
  const { db, seriesUpdates, sendFollow } = createFollowApp(openTestDatabase({ sources }))

  const response = await sendFollow(101, false)

  expect(response.status).toBe(200)
  expect(loadFollowedSeriesIds(db)).toEqual([202])
  expect(loadSources(db).map((source) => source.id)).toEqual([3])
  expect(seriesUpdates).toEqual([])
})

test('following off for a series that is not followed answers with success', async () => {
  const { sendFollow } = createFollowApp()

  expect((await sendFollow(404, false)).status).toBe(200)
})

test('following a movie on and off writes the Radarr monitored flag true and false and stores the followed movie', async () => {
  const { db, monitoredFlags, sendMovieFollow } = createFollowApp()

  const onResponse = await sendMovieFollow(707, true)
  const followedAfterOn = loadFollowedMovieIds(db)
  const offResponse = await sendMovieFollow(707, false)

  expect([onResponse.status, offResponse.status]).toEqual([200, 200])
  expect(monitoredFlags).toEqual([
    [707, true],
    [707, false],
  ])
  expect(followedAfterOn).toEqual([707])
  expect(loadFollowedMovieIds(db)).toEqual([])
})

test('following a movie fails with advice and stores nothing when movies are off', async () => {
  const db = openTestDatabase()
  const { services } = createServices()
  const app = createApp({
    db,
    services,
    checkIntervalMinutes: 15,
    releaseSearches: createServiceReleaseSearches(db, services),
  })

  const response = await app.request('/api/follow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ movieId: 707, isFollowed: true }),
  })

  expect(response.status).toBe(400)
  expect(await response.json()).toEqual({
    error: "Movies are off, because the API key of Radarr is not set. Enter it in 'Settings'.",
  })
  expect(loadFollowedMovieIds(db)).toEqual([])
})

test('the state answer keeps the followed series and the followed movies when Radarr cannot be read', async () => {
  const db = openTestDatabase({ followedSeriesIds: [303] })
  saveMovieFollowing(db, 707, '2026-10-13T08:00:00+00:00')
  const { services, logEntries } = createServices({
    sonarr: {
      getSeries: () => Promise.resolve([{ id: 303, tvdbId: 81189, title: 'Moonlit Harbor' }]),
      getEpisodes: () => Promise.resolve([]),
    },
    radarr: { getMovies: () => Promise.reject(new Error('Radarr is down')) },
  })
  const app = createApp({
    db,
    services,
    checkIntervalMinutes: 15,
    releaseSearches: createServiceReleaseSearches(db, services),
  })

  const response = await app.request('/api/state')
  const answer = (await response.json()) as StateAnswer

  expect(response.status).toBe(200)
  expect(answer.followedSeries.map((series) => series.seriesId)).toEqual([303])
  expect(answer.followedMovies?.map((movie) => [movie.movieId, movie.title])).toEqual([[707, null]])
  expect(logEntries.map((entry) => entry.level)).toEqual(['warning'])
})
