import { expect, test } from 'bun:test'
import type { Episode } from '../shared/episodes'
import { createEpisode } from '../shared/episodes.fixture'
import { parseJob } from './jobs'
import { createJob } from './jobs.fixture'
import type { Candidate, Job, Source, StoredCode } from './schema'
import type { Movie } from './radarr'
import type { EpisodeFile, SonarrSeries } from './sonarr'
import { createSource } from './sources.fixture'
import { buildStateAnswer, getSeriesIdsToRead } from './state'
import type { FollowedMovieAnswer, FollowedSeriesAnswer, NyaaSourceAnswer, StateInput } from './state'

const NOW = new Date('2026-10-13T08:00:00Z')
const JACKETT_KEY = 'k9x2m4q8w1z7r5t3v6y0b8n4c2j1h5g3'
const JACKETT_LINK = `http://jackett:9117/dl/exampletracker/?jackett_apikey=${JACKETT_KEY}&path=aW52ZW50ZWQ`

const FIVE_DAYS_AGO = '2026-10-08T08:00:00+00:00'
const TWO_DAYS_AGO = '2026-10-11T08:00:00+00:00'
const YESTERDAY = '2026-10-12T08:00:00+00:00'
const AIRED_FIVE_DAYS_AGO = { airDateUtc: '2026-10-08T08:00:00Z' }

function createCode(
  sourceId: number,
  seasonNumber: number,
  episodeNumber: number,
  fields: Partial<StoredCode> = {},
): StoredCode {
  return {
    sourceId,
    seasonNumber,
    episodeNumber,
    firstSeenAt: '2026-10-09T10:00:00+00:00',
    isSeenWhenStored: false,
    isFailed: false,
    ...fields,
  }
}

type Setup = {
  /** The default is the series ids of the sources. */
  followedSeriesIds?: number[]
  sources?: Source[]
  jobs?: Job[]
  storedCodes?: StoredCode[]
  series?: SonarrSeries[]
  episodes?: Record<number, Episode[]>
  /** The progress that qBittorrent reports, by info hash. */
  progress?: Record<string, number>
  /** The default is no movies, as when movies are off. */
  movies?: Movie[] | null
  followedMovieIds?: number[]
  movieSearchTimes?: Record<number, string>
  candidates?: Candidate[]
  movieCandidates?: Candidate[]
  episodeFiles?: Record<number, EpisodeFile[]>
  nyaaBySeriesId?: ReadonlyMap<number, NyaaSourceAnswer>
}

function createInput(setup: Setup): StateInput {
  const { sources = [], jobs = [], series = [{ id: 101, title: 'Moonlit Harbor' }], episodes = {} } = setup
  return {
    checkIntervalMinutes: 60,
    followedSeriesIds: setup.followedSeriesIds ?? [...new Set(sources.map((source) => source.seriesId))],
    nyaaBySeriesId: setup.nyaaBySeriesId ?? new Map(),
    sources,
    storedCodes: setup.storedCodes ?? [],
    jobs: jobs.map(parseJob),
    series,
    movies: setup.movies ?? null,
    followedMovieIds: setup.followedMovieIds ?? [],
    movieSearchTimes: new Map(Object.entries(setup.movieSearchTimes ?? {}).map(([id, time]) => [Number(id), time])),
    episodesBySeriesId: new Map(Object.entries(episodes).map(([id, list]) => [Number(id), list])),
    progressByInfoHash: new Map(Object.entries(setup.progress ?? {})),
    candidates: setup.candidates ?? [],
    movieCandidates: setup.movieCandidates ?? [],
    episodeFilesBySeriesId: new Map(Object.entries(setup.episodeFiles ?? {}).map(([id, files]) => [Number(id), files])),
    now: NOW,
    failedReads: [],
    librariesWithoutRecycleBin: [],
    jellyfinProblem: null,
  }
}

test('the state answer holds the check interval, the followed series, the jobs, the series and the failed reads', () => {
  const failedRead = { provider: 'nyaa', readName: 'list by AniDB id', errorText: 'feed.animetosho.net answered with the status 503.' } as const
  const input = {
    ...createInput({}),
    checkIntervalMinutes: 45,
    failedReads: [failedRead],
  }

  const answer = buildStateAnswer(input)

  expect(answer).toEqual({
    checkIntervalMinutes: 45,
    followedSeries: [],
    jobs: [],
    series: [{ id: 101, title: 'Moonlit Harbor' }],
    failedReads: [failedRead],
    librariesWithoutRecycleBin: [],
    jellyfinProblem: null,
    missingSettings: [],
  })
})

test('the series are sorted by title without regard to letter case', () => {
  const series = [
    { id: 3, title: 'Zenith' },
    { id: 1, title: 'Bleach' },
    { id: 2, title: 'apple' },
  ]

  const titles = buildStateAnswer(createInput({ series })).series.map((item) => item.title)

  expect(titles).toEqual(['apple', 'Bleach', 'Zenith'])
})

test('a followed series has every field', () => {
  const source = createSource({
    id: 7,
    seriesId: 101,
    rank: 1,
    seasons: [2],
    checkedAt: '2026-10-13T07:00:00+00:00',
    changedAt: '2026-10-12T07:00:00+00:00',
  })
  const episodes = { 101: [createEpisode(2, 1, { hasFile: true }), createEpisode(2, 2)] }

  expect(buildStateAnswer(createInput({ sources: [source], episodes })).followedSeries).toEqual([
    {
      seriesId: 101,
      title: 'Moonlit Harbor',
      seasons: [2],
      strips: [
        {
          seasonNumber: 2,
          episodes: [
            {
              number: 1,
              status: 'have',
              airTime: '2020-01-05T15:00:00Z',
              winnerName: null,
              leadHours: null,
              runnerUpName: null,
              sourcesWith: 0,
              sourcesTotal: 1,
            },
            {
              number: 2,
              status: 'missing',
              airTime: '2020-01-05T15:00:00Z',
              winnerName: null,
              leadHours: null,
              runnerUpName: null,
              sourcesWith: 0,
              sourcesTotal: 1,
            },
          ],
        },
      ],
      missingCodes: ['S02E02'],
      isStalled: false,
      stalledSince: null,
      isAllPaused: false,
      failingSourceCount: 0,
      candidates: [],
      nyaa: null,
      checkedAt: '2026-10-13T07:00:00+00:00',
      sources: [
        {
          id: 7,
          siteName: 'exampletracker',
          label: 'exampletracker',
          name: 'Moonlit Harbor S01 1080p',
          topicUrl: 'https://exampletracker.org/forum/viewtopic.php?t=640001',
          infoHash: '0123456789abcdef0123456789abcdef01234567',
          isPaused: false,
          priority: 1,
          error: null,
          needsMappingCheck: false,
          isStalled: false,
          checkedAt: '2026-10-13T07:00:00+00:00',
          changedAt: '2026-10-12T07:00:00+00:00',
          newestEpisode: null,
          winCount: 0,
          addedReason: null,
        },
      ],
    },
  ])
})

test('a followed series that Sonarr no longer has stays in the answer without a title', () => {
  const sources = [createSource({ id: 1, seriesId: 101 }), createSource({ id: 2, seriesId: 909, seasons: [1] })]

  const answer = buildStateAnswer(createInput({ sources }))

  expect(answer.followedSeries.map((series) => [series.seriesId, series.title, series.seasons])).toEqual([
    [101, 'Moonlit Harbor', [1]],
    [909, null, [1]],
  ])
  expect(answer.followedSeries[1]!.strips).toEqual([{ seasonNumber: 1, episodes: [] }])
})

test('the strips cover the seasons of all sources, also paused ones and season 0, with the episodes by number', () => {
  const sources = [
    createSource({ id: 1, rank: 1, seasons: [2] }),
    createSource({ id: 2, rank: 2, seasons: [0, 2], isPaused: true }),
  ]
  const episodes = {
    101: [createEpisode(2, 10), createEpisode(2, 9), createEpisode(1, 1), createEpisode(0, 1), createEpisode(2, 1)],
  }

  const [series] = buildStateAnswer(createInput({ sources, episodes })).followedSeries

  expect(series!.seasons).toEqual([0, 2])
  expect(series!.strips.map((strip) => [strip.seasonNumber, strip.episodes.map((episode) => episode.number)])).toEqual([
    [0, [1]],
    [2, [1, 9, 10]],
  ])
})

test('an episode without an air date has the status upcoming and an empty air time', () => {
  const sources = [createSource({ seasons: [2] })]
  const episodes = { 101: [createEpisode(2, 1, { airDateUtc: null }), createEpisode(2, 2, { airDateUtc: undefined })] }

  const [series] = buildStateAnswer(createInput({ sources, episodes })).followedSeries

  expect(series!.strips[0]!.episodes.map((episode) => [episode.status, episode.airTime])).toEqual([
    ['upcoming', null],
    ['upcoming', null],
  ])
})

test('the missing episodes are the episodes with the status missing in the seasons that have a strip', () => {
  const sources = [createSource({ seasons: [0, 2] })]
  const episodes = {
    101: [
      createEpisode(0, 1),
      createEpisode(1, 1),
      createEpisode(2, 9, { hasFile: true }),
      createEpisode(2, 10),
      createEpisode(2, 11, { monitored: false }),
      createEpisode(2, 12, { airDateUtc: '2099-01-01T00:00:00Z' }),
      createEpisode(2, 13),
    ],
  }
  const jobs = [createJob({ state: 'downloading', episodeIds: [2013] })]

  const [series] = buildStateAnswer(createInput({ sources, jobs, episodes })).followedSeries

  // Season 1 has no strip. Episode 13 downloads, so it is not missing.
  expect(series!.missingCodes).toEqual(['S00E01', 'S02E10'])
  expect(series!.strips[1]!.episodes.map((episode) => episode.status)).toEqual([
    'have',
    'missing',
    'unmonitored',
    'upcoming',
    'downloading',
  ])
})

test('the sources are sorted by rank, and two sources of one site carry their ranks in the labels', () => {
  const sources = [
    createSource({ id: 3, rank: 3, topicKey: 'nyaa:1900100' }),
    createSource({ id: 2, rank: 2, topicKey: 'rutracker:6900000' }),
    createSource({ id: 1, rank: 1, topicKey: 'rutracker:6877836' }),
  ]

  const [series] = buildStateAnswer(createInput({ sources })).followedSeries

  expect(series!.sources.map((source) => [source.id, source.siteName, source.label])).toEqual([
    [1, 'rutracker', 'rutracker #1'],
    [2, 'rutracker', 'rutracker #2'],
    [3, 'nyaa', 'nyaa'],
  ])
})

test('the sources are sorted by priority and then by rank, and the labels number the places and not the stored ranks', () => {
  const sources = [
    createSource({ id: 1, rank: 1, priority: 0, topicKey: 'rutracker:6877836' }),
    createSource({ id: 2, rank: 2, priority: 5, topicKey: 'rutracker:6900000' }),
    createSource({ id: 3, rank: 3, priority: 5, topicKey: 'rutracker:6900001' }),
  ]

  const [series] = buildStateAnswer(createInput({ sources })).followedSeries

  expect(series!.sources.map((source) => [source.id, source.label])).toEqual([
    [2, 'rutracker #1'],
    [3, 'rutracker #2'],
    [1, 'rutracker #3'],
  ])
})

test('the count of failing sources counts the active sources with an error text', () => {
  const sources = [
    createSource({ id: 1, rank: 1, error: 'The torrent could not be fetched.' }),
    createSource({ id: 2, rank: 2, error: 'The torrent could not be fetched.', isPaused: true }),
    createSource({ id: 3, rank: 3 }),
  ]

  const [series] = buildStateAnswer(createInput({ sources })).followedSeries

  expect(series!.failingSourceCount).toBe(1)
  expect(series!.isAllPaused).toBe(false)
})

test('the flag all paused is true when no source is active', () => {
  const sources = [createSource({ id: 1, rank: 1, isPaused: true }), createSource({ id: 2, rank: 2, isPaused: true })]

  expect(buildStateAnswer(createInput({ sources })).followedSeries[0]!.isAllPaused).toBe(true)
})

test('the check time of a followed series is the newest check time of its sources, or nothing', () => {
  const checked = [
    createSource({ id: 1, rank: 1, checkedAt: '2026-10-13T06:00:00+00:00' }),
    createSource({ id: 2, rank: 2, checkedAt: '2026-10-13T07:00:00+00:00' }),
    createSource({ id: 3, rank: 3, checkedAt: null }),
  ]
  const neverChecked = [createSource({ id: 4, seriesId: 202, checkedAt: null })]

  const answer = buildStateAnswer(createInput({ sources: [...checked, ...neverChecked] }))

  expect(answer.followedSeries.map((series) => series.checkedAt)).toEqual(['2026-10-13T07:00:00+00:00', null])
  expect(answer.followedSeries[0]!.sources.map((source) => source.checkedAt)).toEqual([
    '2026-10-13T06:00:00+00:00',
    '2026-10-13T07:00:00+00:00',
    null,
  ])
})

test('the last change of a source whose torrent never changed is the time when it was added', () => {
  const sources = [createSource({ changedAt: null, createdAt: '2026-01-10T12:00:00+00:00' })]

  const [series] = buildStateAnswer(createInput({ sources })).followedSeries

  expect(series!.sources[0]!.changedAt).toBe('2026-01-10T12:00:00+00:00')
})

test('a followed series is stalled from the change time of its quiet source for season 1', () => {
  const sources = [
    createSource({ id: 1, rank: 1, seasons: [1], changedAt: FIVE_DAYS_AGO }),
    createSource({ id: 2, rank: 2, seasons: [2], changedAt: YESTERDAY, topicKey: 'nyaa:1900100' }),
  ]
  const episodes = { 101: [createEpisode(1, 3, AIRED_FIVE_DAYS_AGO)] }

  const [series] = buildStateAnswer(createInput({ sources, episodes })).followedSeries

  expect(series!.isStalled).toBe(true)
  expect(series!.stalledSince).toBe(FIVE_DAYS_AGO)
  expect(series!.sources.map((source) => [source.id, source.isStalled])).toEqual([
    [1, true],
    [2, false],
  ])
})

test('a followed series is not stalled when its source changed two days ago', () => {
  const sources = [createSource({ seasons: [1], changedAt: TWO_DAYS_AGO })]
  const episodes = { 101: [createEpisode(1, 3, AIRED_FIVE_DAYS_AGO)] }

  const [series] = buildStateAnswer(createInput({ sources, episodes })).followedSeries

  expect(series!.isStalled).toBe(false)
  expect(series!.stalledSince).toBeNull()
  expect(series!.sources[0]!.isStalled).toBe(false)
})

test('a followed series whose sources are all paused is stalled from the air time, but a paused source is not', () => {
  const sources = [createSource({ seasons: [1], changedAt: FIVE_DAYS_AGO, isPaused: true })]
  const episodes = { 101: [createEpisode(1, 3, AIRED_FIVE_DAYS_AGO)] }

  const [series] = buildStateAnswer(createInput({ sources, episodes })).followedSeries

  expect(series!.isAllPaused).toBe(true)
  expect(series!.isStalled).toBe(true)
  expect(series!.stalledSince).toBe(AIRED_FIVE_DAYS_AGO.airDateUtc)
  expect(series!.sources[0]!.isStalled).toBe(false)
})

test('the sources with and the sources total of an episode count the active sources that cover its season', () => {
  const sources = [
    createSource({ id: 1, rank: 1, seasons: [1] }),
    createSource({ id: 2, rank: 2, seasons: [2], topicKey: 'nyaa:1900100' }),
    createSource({ id: 3, rank: 3, seasons: [2], topicKey: 'rutracker:6900000', isPaused: true }),
  ]
  const episodes = { 101: [createEpisode(1, 1), createEpisode(2, 1)] }
  const storedCodes = [createCode(2, 2, 1), createCode(3, 2, 1)]

  const [series] = buildStateAnswer(createInput({ sources, episodes, storedCodes })).followedSeries

  const episodesOfStrips = series!.strips.flatMap((strip) => strip.episodes)
  expect(episodesOfStrips.map((episode) => [episode.sourcesWith, episode.sourcesTotal])).toEqual([
    [0, 1],
    [1, 1],
  ])
})

test('an episode with a file names the source of its job and the runner-up, and the source gets a win', () => {
  const sources = [
    createSource({ id: 1, rank: 1, topicKey: 'rutracker:6877836' }),
    createSource({ id: 2, rank: 2, topicKey: 'rutracker:6900000' }),
  ]
  const episodes = { 101: [createEpisode(1, 1, { hasFile: true }), createEpisode(1, 2, { hasFile: true })] }
  const jobs = [createJob({ id: 1, sourceId: 1, siteName: 'rutracker', episodeIds: [1001] })]
  const storedCodes = [
    createCode(1, 1, 1, { firstSeenAt: '2026-10-09T10:00:00+00:00' }),
    createCode(2, 1, 1, { firstSeenAt: '2026-10-09T13:00:00+00:00' }),
    createCode(2, 1, 2),
  ]

  const [series] = buildStateAnswer(createInput({ sources, jobs, episodes, storedCodes })).followedSeries

  expect(series!.strips[0]!.episodes[0]).toMatchObject({
    winnerName: 'rutracker #1',
    runnerUpName: 'rutracker #2',
    leadHours: 3,
    sourcesWith: 2,
    sourcesTotal: 2,
  })
  expect(series!.strips[0]!.episodes[1]).toMatchObject({ winnerName: null, runnerUpName: null, leadHours: null })
  expect(series!.sources.map((source) => [source.id, source.winCount, source.newestEpisode])).toEqual([
    [1, 1, { seasonNumber: 1, episodeNumber: 1 }],
    [2, 0, { seasonNumber: 1, episodeNumber: 2 }],
  ])
})

test('the winner of a job whose source was removed is named by the stored site name', () => {
  const sources = [createSource({ id: 2 })]
  const episodes = { 101: [createEpisode(1, 1, { hasFile: true })] }
  const jobs = [createJob({ id: 1, sourceId: null, siteName: 'nyaa', episodeIds: [1001] })]

  const [series] = buildStateAnswer(createInput({ sources, jobs, episodes })).followedSeries

  expect(series!.strips[0]!.episodes[0]!.winnerName).toBe('nyaa')
  expect(series!.sources[0]!.winCount).toBe(0)
})

test('a job from before the migration without a source gives no winner', () => {
  const sources = [createSource({ id: 2 })]
  const episodes = { 101: [createEpisode(1, 1, { hasFile: true })] }
  const jobs = [createJob({ id: 1, sourceId: null, siteName: null, episodeIds: [1001] })]

  const [series] = buildStateAnswer(createInput({ sources, jobs, episodes })).followedSeries

  expect(series!.strips[0]!.episodes[0]!.winnerName).toBeNull()
})

test('a job has every field, an explicit empty progress and its codes sorted as numbers', () => {
  const jobs = [
    createJob({
      id: 4,
      seriesId: 101,
      state: 'failed',
      failedStep: 'import',
      message: 'Sonarr imported nothing.',
      files:
        '[{"name": "a.mkv", "code": "S02E100", "episode_ids": [2100]}, {"name": "b.mkv", "code": "S02E20", "episode_ids": [2020]}, {"name": "c.mkv", "code": "S02E09", "episode_ids": [2009]}]',
    }),
  ]

  const answer = buildStateAnswer(createInput({ jobs }))

  expect(answer.jobs).toEqual([
    {
      id: 4,
      seriesId: 101,
      seriesTitle: 'Moonlit Harbor',
      movieId: null,
      movieTitle: null,
      name: 'Series S02 1080p',
      // A sort of the texts would put S02E100 before S02E20.
      codes: ['S02E09', 'S02E20', 'S02E100'],
      state: 'failed',
      failedStep: 'import',
      message: 'Sonarr imported nothing.',
      progress: null,
      createdAt: '2026-10-10T08:00:00+00:00',
      updatedAt: '2026-10-10T08:30:00+00:00',
      needsAttention: false,
    },
  ])
})

test('a downloading job has the progress of its torrent, or an explicit empty value without a report', () => {
  const reportedHash = 'c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00'
  const jobs = [
    createJob({ id: 1, state: 'downloading', infoHash: reportedHash }),
    createJob({ id: 2, state: 'downloading', infoHash: '89abcdef0123456789abcdef0123456789abcdef' }),
    // A torrent without data has the progress 0, which is a known progress.
    createJob({ id: 3, state: 'downloading', infoHash: '5555555555555555555555555555555555555555' }),
    // An earlier job of the same torrent does not download, so it has no progress.
    createJob({ id: 4, state: 'imported', infoHash: reportedHash }),
  ]
  const progress = { [reportedHash]: 0.42, '5555555555555555555555555555555555555555': 0 }

  const answer = buildStateAnswer(createInput({ jobs, progress }))

  expect(answer.jobs.map((job) => [job.id, job.progress])).toEqual([
    [4, null],
    [3, 0],
    [2, null],
    [1, 0.42],
  ])
  expect(answer.jobs.every((job) => 'progress' in job)).toBe(true)
})

test('a job of a series that Sonarr no longer has carries no title', () => {
  const answer = buildStateAnswer(createInput({ jobs: [createJob({ seriesId: 909 })] }))

  expect(answer.jobs[0]!.seriesTitle).toBeNull()
})

test('a failed job needs attention while it is the newest job of an episode that is still missing', () => {
  const episodes = { 101: [createEpisode(2, 3), createEpisode(2, 4, { hasFile: true })] }
  const jobs = [
    createJob({ id: 1, state: 'failed', episodeIds: [2003] }),
    createJob({ id: 2, state: 'failed', episodeIds: [2004] }),
  ]

  const answer = buildStateAnswer(createInput({ jobs, episodes }))

  // The newest job comes first.
  expect(answer.jobs.map((job) => [job.id, job.needsAttention])).toEqual([
    [2, false],
    [1, true],
  ])
})

test('the answer holds the newest 50 jobs and each older job that downloads or failed and needs attention', () => {
  const episodes = { 101: [createEpisode(2, 1), createEpisode(2, 2, { hasFile: true }), createEpisode(2, 3)] }
  // The four oldest jobs: one that failed for a missing episode, one that downloads, one that failed for
  // an episode with a file, and one that is imported. The 56 newer jobs cover another series.
  const oldJobs = [
    createJob({ id: 1, state: 'failed', episodeIds: [2001] }),
    createJob({ id: 2, state: 'downloading', episodeIds: [2003] }),
    createJob({ id: 3, state: 'failed', episodeIds: [2002] }),
    createJob({ id: 4, state: 'imported', episodeIds: [2002] }),
  ]
  const newJobs = Array.from({ length: 56 }, (_, index) =>
    createJob({ id: 5 + index, seriesId: 202, episodeIds: [9001] }),
  )

  const answer = buildStateAnswer(createInput({ jobs: [...oldJobs, ...newJobs], episodes }))

  expect(answer.jobs).toHaveLength(52)
  expect(answer.jobs.slice(0, 2).map((job) => job.id)).toEqual([60, 59])
  expect(answer.jobs.slice(49).map((job) => job.id)).toEqual([11, 2, 1])
})

test('the text of the state answer holds no download link and no key', () => {
  const sources = [createSource({ downloadUrl: JACKETT_LINK, topicKey: null, topicUrl: null })]
  const episodes = { 101: [createEpisode(1, 1, { hasFile: true })] }
  const jobs = [createJob({ sourceId: 1, siteName: 'exampletracker', episodeIds: [1001] })]
  const storedCodes = [createCode(1, 1, 1)]

  const text = JSON.stringify(buildStateAnswer(createInput({ sources, jobs, episodes, storedCodes })))

  expect(text).not.toContain('jackett_apikey')
  expect(text).not.toContain(JACKETT_KEY)
  expect(text).not.toContain('downloadUrl')
  // The site name of this source comes from the link, so the answer is not empty.
  expect(text).toContain('"siteName":"exampletracker"')
  expect(text).toContain('"winnerName":"exampletracker"')
  expect(text).toContain('"newestEpisode":{"seasonNumber":1,"episodeNumber":1}')
})

test('a state request reads the episodes of each followed series and of each series with a failed newest job', () => {
  const series = [
    { id: 101, title: 'Moonlit Harbor' },
    { id: 202, title: 'Paper Lanterns' },
    { id: 303, title: 'Glass Orchard' },
    { id: 404, title: 'Tin Lighthouse' },
  ]
  const jobs = [
    createJob({ id: 1, seriesId: 202, state: 'failed', episodeIds: [5001] }),
    createJob({ id: 2, seriesId: 303, state: 'failed', episodeIds: [6001] }),
    createJob({ id: 3, seriesId: 303, state: 'imported', episodeIds: [6001] }),
    createJob({ id: 4, seriesId: 404, state: 'imported', episodeIds: [7001] }),
    createJob({ id: 5, seriesId: 808, state: 'failed', episodeIds: [8001] }),
  ]

  // Sonarr has no series 909 and no series 808, so no episode list is read for them.
  expect(getSeriesIdsToRead([101, 909], jobs.map(parseJob), series)).toEqual([101, 202])
})

test('the series ids, the seasons and the ranks are sorted as numbers', () => {
  const sources = [
    createSource({ id: 1, seriesId: 1000, rank: 1, seasons: [1] }),
    createSource({ id: 2, seriesId: 999, rank: 10, seasons: [10], topicKey: 'tenth:1' }),
    createSource({ id: 3, seriesId: 999, rank: 9, seasons: [9, 0], topicKey: 'ninth:1' }),
  ]

  const answer = buildStateAnswer(createInput({ sources }))

  expect(answer.followedSeries.map((series) => series.seriesId)).toEqual([999, 1000])
  expect(answer.followedSeries[0]!.seasons).toEqual([0, 9, 10])
  expect(answer.followedSeries[0]!.strips.map((strip) => strip.seasonNumber)).toEqual([0, 9, 10])
  expect(answer.followedSeries[0]!.sources.map((source) => source.label)).toEqual(['ninth', 'tenth'])
})

test('a followed series with no sources shows the strips of its monitored seasons and is not paused', () => {
  const seasons = [
    { seasonNumber: 0, monitored: false },
    { seasonNumber: 1, monitored: true },
    { seasonNumber: 2, monitored: false },
    { seasonNumber: 3, monitored: true },
  ]
  const series = [{ id: 101, title: 'Moonlit Harbor', seasons }]
  const unmonitored = { monitored: false }
  const episodes = {
    101: [
      createEpisode(0, 1, unmonitored),
      createEpisode(1, 1, { hasFile: true }),
      createEpisode(2, 1, unmonitored),
      createEpisode(3, 1),
    ],
  }

  const [followed] = buildStateAnswer(createInput({ followedSeriesIds: [101], series, episodes })).followedSeries

  expect(followed!.seasons).toEqual([1, 3])
  expect(followed!.strips.map((strip) => strip.seasonNumber)).toEqual([1, 3])
  expect(followed!.missingCodes).toEqual(['S03E01'])
  expect(followed!.sources).toEqual([])
  expect(followed!.isAllPaused).toBe(false)
})

test('a followed series with no sources is not stalled by an old monitored episode of an unmonitored season', () => {
  const seasons = [
    { seasonNumber: 0, monitored: false },
    { seasonNumber: 1, monitored: true },
  ]
  const series = [{ id: 101, title: 'Moonlit Harbor', seasons }]
  const episodes = { 101: [createEpisode(0, 1, AIRED_FIVE_DAYS_AGO), createEpisode(1, 1, { hasFile: true })] }

  const [followed] = buildStateAnswer(createInput({ followedSeriesIds: [101], series, episodes })).followedSeries

  expect(followed!.missingCodes).toEqual([])
  expect(followed!.isStalled).toBe(false)
})

test('a followed series with no sources and no season list in Sonarr has no strips', () => {
  const answer = buildStateAnswer(createInput({ followedSeriesIds: [101] }))

  expect(answer.followedSeries.map((series) => [series.seriesId, series.strips])).toEqual([[101, []]])
})

const MOVIE_FILE = {
  id: 31,
  movieId: 707,
  resolution: 1080,
  subtitleLanguages: ['English'],
  releaseGroup: 'HarborSubs',
  edition: null,
  sceneName: 'Quiet.Orbit.2026.1080p.WEB-DL-HarborSubs',
}

function createMovie(fields: Partial<Movie> = {}): Movie {
  return {
    id: 707,
    title: 'Quiet Orbit',
    tmdbId: 9001,
    imdbId: null,
    year: 2026,
    status: 'released',
    isMonitored: true,
    file: null,
    alternateTitles: [],
    overview: null,
    addedAt: null,
    digitalRelease: null,
    ...fields,
  }
}

function createMovieJob(fields: Partial<Job>): Job {
  const files = JSON.stringify([{ name: 'Quiet Orbit 2026 1080p/Quiet Orbit 2026 1080p.mkv' }])
  return createJob({ seriesId: null, movieId: 707, files, ...fields })
}

test('without movies, the state answer has no movie part', () => {
  const answer = buildStateAnswer(createInput({ movies: null }))

  expect('followedMovies' in answer).toBe(false)
})

test('a followed movie has its title, year, status, dates, file facts with the library level, and its jobs', () => {
  const jobs = [createMovieJob({ id: 2, state: 'imported', message: 'Imported the movie file.' })]
  const movies = [createMovie({ file: MOVIE_FILE, digitalRelease: '2026-12-01T00:00:00Z' })]
  const movieSearchTimes = { 707: '2026-10-13T06:00:00+00:00' }

  const answer = buildStateAnswer(createInput({ jobs, movies, followedMovieIds: [707], movieSearchTimes }))

  expect(answer.followedMovies).toEqual([
    {
      movieId: 707,
      title: 'Quiet Orbit',
      year: 2026,
      status: 'released',
      digitalRelease: '2026-12-01T00:00:00Z',
      searchedAt: '2026-10-13T06:00:00+00:00',
      state: 'waitingForRussian',
      file: {
        resolution: 1080,
        subtitleLevel: 'englishOnly',
        releaseGroup: 'HarborSubs',
        edition: null,
        sceneName: 'Quiet.Orbit.2026.1080p.WEB-DL-HarborSubs',
      },
      needsAttention: false,
      jobs: [answer.jobs[0]],
      candidates: [],
    },
  ])
  expect(answer.jobs[0]).toMatchObject({ seriesId: null, seriesTitle: null, movieId: 707, movieTitle: 'Quiet Orbit', codes: [] })
})

test('a movie whose newest job failed and that has no file needs attention, and the same movie with a file does not', () => {
  const jobs = [
    createMovieJob({ id: 1, state: 'imported', createdAt: '2026-10-09T08:00:00+00:00' }),
    createMovieJob({ id: 2, state: 'failed', createdAt: '2026-10-10T08:00:00+00:00' }),
  ]

  const withoutFile = buildStateAnswer(createInput({ jobs, movies: [createMovie()], followedMovieIds: [707] }))
  const withFile = buildStateAnswer(
    createInput({ jobs, movies: [createMovie({ file: MOVIE_FILE })], followedMovieIds: [707] }),
  )

  expect(withoutFile.followedMovies![0]!.needsAttention).toBe(true)
  expect(withoutFile.jobs.map((job) => [job.id, job.needsAttention])).toEqual([
    [2, true],
    [1, false],
  ])
  expect(withFile.followedMovies![0]!.needsAttention).toBe(false)
  expect(withFile.jobs.every((job) => !job.needsAttention)).toBe(true)
})

test('a movie whose older job failed and whose newest job is imported needs no attention', () => {
  const jobs = [
    createMovieJob({ id: 1, state: 'failed', createdAt: '2026-10-09T08:00:00+00:00' }),
    createMovieJob({ id: 2, state: 'downloading', createdAt: '2026-10-10T08:00:00+00:00' }),
  ]

  const answer = buildStateAnswer(createInput({ jobs, movies: [createMovie()], followedMovieIds: [707] }))

  expect(answer.followedMovies![0]!.needsAttention).toBe(false)
})

test('a followed movie that Radarr no longer has stays in the answer without a title', () => {
  const answer = buildStateAnswer(createInput({ movies: [], followedMovieIds: [808] }))

  expect(answer.followedMovies).toEqual([
    {
      movieId: 808,
      title: null,
      year: null,
      status: null,
      digitalRelease: null,
      searchedAt: null,
      file: null,
      state: 'waiting',
      needsAttention: false,
      jobs: [],
      candidates: [],
    },
  ])
})

function getMovieState(fields: Partial<Movie>, jobs: Job[] = []) {
  const answer = buildStateAnswer(createInput({ jobs, movies: [createMovie(fields)], followedMovieIds: [707] }))
  return answer.followedMovies![0]!.state
}

test('the state of a movie file comes from its library subtitle list', () => {
  expect(getMovieState({ file: { ...MOVIE_FILE, subtitleLanguages: ['English'] } })).toBe('waitingForRussian')
  expect(getMovieState({ file: { ...MOVIE_FILE, subtitleLanguages: [] } })).toBe('subtitlesUnknown')
  expect(getMovieState({ file: { ...MOVIE_FILE, subtitleLanguages: ['French'] } })).toBe('subtitlesUnknown')
  expect(getMovieState({ file: { ...MOVIE_FILE, subtitleLanguages: ['English', 'Russian'] } })).toBe('hasRussian')
})

test('a movie without a file waits for a release, downloads with a running job and needs attention after a failed job', () => {
  expect(getMovieState({})).toBe('waiting')
  expect(getMovieState({}, [createMovieJob({ state: 'downloading' })])).toBe('downloading')
  expect(getMovieState({}, [createMovieJob({ state: 'failed' })])).toBe('attention')
})

test('a running job of a movie with a file gives the state Downloading', () => {
  expect(getMovieState({ file: MOVIE_FILE }, [createMovieJob({ state: 'downloading' })])).toBe('downloading')
})

test('a source that the service added carries its reason, and a source that the owner added carries none', () => {
  const sources = [
    createSource({ id: 1, rank: 1 }),
    createSource({ id: 2, rank: 2, isAddedByService: true, addedReason: 'stalled' }),
  ]

  const [series] = buildStateAnswer(createInput({ sources })).followedSeries

  expect(series!.sources.map((source) => [source.id, source.addedReason])).toEqual([
    [1, null],
    [2, 'stalled'],
  ])
})

const CANDIDATE_TOPIC_URL = 'https://rutracker.org/forum/viewtopic.php?t=640010'

/** A rutracker candidate with known Russian subtitles at 1080p that covers the episode 1 of season 2. */
function createCandidate(fields: Partial<Candidate>): Candidate {
  return {
    id: 1,
    joinedDownloadUrls: null,
    size: null,
    itemKind: 'series',
    itemId: 101,
    provider: 'rutracker',
    topicKey: 'rutracker:640010',
    releaseKey: 'rutracker:640010',
    infoHash: null,
    title: 'Лунная гавань / Moonlit Harbor / Сезон: 2 / Серии: 1 из 8 [2026, WEB-DL 1080p] Sub (Rus)',
    topicUrl: CANDIDATE_TOPIC_URL,
    downloadUrl: 'https://rutracker.org/forum/dl.php?t=640010',
    seeders: 10,
    anidbId: null,
    facts: {
      subtitleLevel: { value: 'knownRussian', state: 'assumed', origin: 'rutracker tag Sub (Rus)' },
      hasOriginalAudio: { value: true, state: 'assumed', origin: 'rutracker tag Sub (Rus)' },
      resolution: { value: 1080, state: 'assumed', origin: 'rutracker title' },
      ripKind: 'WEB-DL',
      isDiscImage: false,
      isRaw: false,
      group: null,
      editionWords: [],
    },
    episodes: [{ seasonNumber: 2, episodeNumber: 1 }],
    proposedSeasonNumber: null,
    firstSeenAt: '2026-10-13T07:00:00+00:00',
    isFromAddSearch: false,
    failedGateInfoHash: null,
    failedGateReason: null,
    ...fields,
  }
}

const FILE_WITH_EMPTY_LIST: EpisodeFile = {
  id: 41,
  seasonNumber: 2,
  releaseGroup: null,
  resolution: 1080,
  subtitleLanguages: [],
  sceneName: null,
}

/** The ids of the candidates that the card shows in the hint. */
function getHintIds(item: FollowedSeriesAnswer | FollowedMovieAnswer): number[] {
  return item.candidates.filter((candidate) => candidate.isBetterThanFile).map((candidate) => candidate.id)
}

test('a file with an empty subtitle list and a better candidate give a hint', () => {
  const candidate = createCandidate({ id: 7 })
  const episodes = { 101: [createEpisode(2, 1, { hasFile: true, episodeFileId: 41 })] }

  const answer = buildStateAnswer(
    createInput({ followedSeriesIds: [101], episodes, candidates: [candidate], episodeFiles: { 101: [FILE_WITH_EMPTY_LIST] } }),
  )

  expect(getHintIds(answer.followedSeries[0]!)).toEqual([7])
})

test('a candidate that is not better than the file gives no hint', () => {
  const russianFile = { ...FILE_WITH_EMPTY_LIST, subtitleLanguages: ['Russian'] }
  const episodes = { 101: [createEpisode(2, 1, { hasFile: true, episodeFileId: 41 })] }

  const answer = buildStateAnswer(
    createInput({ followedSeriesIds: [101], episodes, candidates: [createCandidate({})], episodeFiles: { 101: [russianFile] } }),
  )

  expect(getHintIds(answer.followedSeries[0]!)).toEqual([])
})

test('a followed movie with a file gives a hint for a better candidate', () => {
  const candidate = createCandidate({ id: 8, itemKind: 'movie', itemId: 707, episodes: [] })
  const movies = [createMovie({ file: MOVIE_FILE })]

  const answer = buildStateAnswer(createInput({ movies, followedMovieIds: [707], movieCandidates: [candidate] }))

  expect(getHintIds(answer.followedMovies![0]!)).toEqual([8])
})

test('a series and a movie that are not followed are only in the picker list, and the answer names no candidate', () => {
  const episodes = { 101: [createEpisode(2, 1, { hasFile: true, episodeFileId: 41 })] }
  const movieCandidate = createCandidate({ id: 8, itemKind: 'movie', itemId: 707, episodes: [] })

  const answer = buildStateAnswer(
    createInput({
      followedSeriesIds: [],
      episodes,
      candidates: [createCandidate({ id: 7 })],
      episodeFiles: { 101: [FILE_WITH_EMPTY_LIST] },
      movies: [createMovie({ file: MOVIE_FILE })],
      followedMovieIds: [],
      movieCandidates: [movieCandidate],
    }),
  )

  expect(answer.series).toEqual([{ id: 101, title: 'Moonlit Harbor' }])
  expect(JSON.stringify(answer)).not.toContain(CANDIDATE_TOPIC_URL)
})

test('the answer carries the Jellyfin problem for the banner', () => {
  const problem = { kind: 'readFailed', errorText: 'Jellyfin answered 401 to Users: Unauthorized' } as const

  expect(buildStateAnswer({ ...createInput({}), jellyfinProblem: problem }).jellyfinProblem).toEqual(problem)
  const emptyKey = { kind: 'keyIsEmpty', keyPageUrl: 'http://192.168.1.20:8096/web/#/dashboard/keys' } as const
  expect(buildStateAnswer({ ...createInput({}), jellyfinProblem: emptyKey }).jellyfinProblem).toEqual(emptyKey)
})
