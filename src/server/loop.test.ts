import { expect, test } from 'bun:test'
import { sql } from 'drizzle-orm'
import type { Episode } from '../shared/episodes'
import { createEpisode } from '../shared/episodes.fixture'
import { FIXTURE_LISTS, TVDB_IDS } from './anime-lists.fixture'
import { createApp, createServiceReleaseSearches } from './app'
import { dismissCandidate, loadCandidates } from './candidates'
import { loadFollowedMovieIds, loadFollowedMovies, loadFollowedSeries, loadJobs, saveMovieFollowing, saveSeriesStalled } from './db'
import type { Db } from './db'
import { openTestDatabase } from './db.fixture'
import { OwnerError } from './errors'
import type { Services } from './jobs'
import { UPGRADE_REJECTIONS } from './import-rejections.fixture'
import { INVENTED_TVDB_ID, createInventedJellyfin, createJellyfinOfEpisodes, createJellyfinOfMovie } from './jellyfin.fixture'
import type { JellyfinClient } from './jellyfin'
import { createJob } from './jobs.fixture'
import type { Config } from './config'
import { createNotificationSender, loadLastNotificationError, savePageAddress } from './notifications'
import type { PostMessage } from './notifications'
import { advanceJobs, getJobBranch, retryJob, runLoop } from './loop'
import { createQbittorrentClient } from './qbittorrent'
import type { ListedTorrent } from './qbittorrent'
import type { Movie } from './radarr'
import type { Job } from './schema'
import type { DailySearches } from './automatic-sources'
import type { NyaaReads } from './nyaa-jobs'
import type { MovieReads } from './movie-following'
import type { NetworkCalls } from './providers/jackett'
import type { Provider, ReleaseRow } from './providers/provider'
import { createNyaaProvider } from './providers/nyaa'
import { DAN_DA_DAN_SEASON_2_ANIDB_ID, LIST_TEXT, TRACK_LIST_TEXTS } from './providers/nyaa.fixture'
import { createProviderRegistry } from './providers/registry'
import { createReleaseSearches } from './release-search'
import { createInventedProvider, createInventedQbittorrent, createServices, failTheCase } from './services.fixture'
import type { GivenServices, InventedEntry } from './services.fixture'
import type { SonarrClient } from './sonarr'
import { getWatchedNumbers, keepPageStates } from './page-watch-states.fixture'
import { createSource } from './sources.fixture'

const SAVE_PATH = '/downloads/ongoarr'

test('a job whose torrent qBittorrent no longer has fails', () => {
  expect(getJobBranch(null)).toEqual({ kind: 'fail', message: 'The torrent was removed from qBittorrent.' })
})

test.each([
  ['error', 'qBittorrent reports the state error.'],
  ['missingFiles', 'qBittorrent reports the state missingFiles.'],
])(
  'a job whose torrent has the state %p fails at every progress, and the message names the state',
  (state, message) => {
    expect(getJobBranch({ state, progress: 0.4, savePath: SAVE_PATH })).toEqual({ kind: 'fail', message })
    expect(getJobBranch({ state, progress: 1, savePath: SAVE_PATH })).toEqual({ kind: 'fail', message })
  },
)

test.each(['stalledUP', 'uploading', 'stoppedUP', 'pausedUP', 'queuedUP', 'forcedUP'])(
  'a complete torrent in the state %p is imported from its save path',
  (state) => {
    expect(getJobBranch({ state, progress: 1, savePath: SAVE_PATH })).toEqual({ kind: 'import', savePath: SAVE_PATH })
  },
)

test.each(['moving', 'checkingDL', 'checkingUP', 'checkingResumeData', 'metaDL', 'forcedMetaDL', 'allocating'])(
  'a complete torrent in the busy state %p waits',
  (state) => {
    expect(getJobBranch({ state, progress: 1, savePath: SAVE_PATH })).toEqual({ kind: 'wait' })
  },
)

test.each([0, 0.4, 0.999])('a torrent with the progress %p waits', (progress) => {
  expect(getJobBranch({ state: 'downloading', progress, savePath: SAVE_PATH })).toEqual({ kind: 'wait' })
  expect(getJobBranch({ state: 'stalledUP', progress, savePath: SAVE_PATH })).toEqual({ kind: 'wait' })
})

const FIRST_HASH = 'c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00'
const SECOND_HASH = '0123456789abcdef0123456789abcdef01234567'
const JACKETT_API_KEY = 'invented-jackett-key'
const JACKETT_LINK = `http://jackett:9117/dl/exampletracker/?jackett_apikey=${JACKETT_API_KEY}&path=aW52ZW50ZWQ`
const CLEANED_LINK = 'http://jackett:9117/dl/exampletracker/?jackett_apikey=[secret]&path=aW52ZW50ZWQ'
const UPDATE_TIME = '2026-10-13T08:00:00+00:00'
const LOOP_FAILURE_TEXT = 'The background loop failed. It tries again in 30 seconds.'

/** A torrent in the form of the torrent list of qBittorrent. By default it is complete. */
function createListedTorrent(fields: Partial<ListedTorrent> = {}): ListedTorrent {
  return {
    infoHash: FIRST_HASH,
    name: 'Series S02 1080p',
    category: 'ongoarr',
    progress: 1,
    size: 1000,
    state: 'stalledUP',
    addedAt: null,
    seedCount: null,
    savePath: SAVE_PATH,
    tracker: '',
    ...fields,
  }
}

const ACCEPTED_CHECK = {
  quality: { quality: { id: 3, name: 'WEBDL-1080p' }, revision: { version: 1, real: 0, isRepack: false } },
  languages: [{ id: 8, name: 'Japanese' }],
}

/** Sonarr accepts every file, ends the import command as completed and then reports a file for each asked episode. */
const ACCEPTING_SONARR: Partial<SonarrClient> = {
  sendImportCheck: () => Promise.resolve(ACCEPTED_CHECK),
  runCommand: () => Promise.resolve({ id: 1, status: 'completed' }),
  getEpisodesByIds: (episodeIds) =>
    Promise.resolve(episodeIds.map((id) => createEpisode(Math.floor(id / 1000), id % 1000, { hasFile: true }))),
}

/** The services of the job step. qBittorrent answers with the values of the case, and Sonarr accepts every file. */
function createJobServices(given: GivenServices = {}) {
  return createServices({ ...given, sonarr: { ...ACCEPTING_SONARR, ...given.sonarr } })
}

/** The job of createJob() after the job step stored its end. */
function createEndedJob(fields: Partial<Job>): Job {
  return createJob({ id: 4, updatedAt: UPDATE_TIME, ...fields })
}

test('a job whose torrent qBittorrent no longer has is stored as failed, and the log gets one line', async () => {
  const db = openTestDatabase({ jobs: [createJob({ id: 4, state: 'downloading' })] })
  const { services, logEntries } = createJobServices({ qbittorrent: { getTorrent: () => Promise.resolve(null) } })

  await advanceJobs(db, services)

  const message = 'The torrent was removed from qBittorrent.'
  expect(loadJobs(db)).toEqual([createEndedJob({ state: 'failed', message, failedStep: 'download' })])
  expect(logEntries).toEqual([{ level: 'info', message: 'Job 4 is failed: The torrent was removed from qBittorrent.' }])
})

test('a job with a complete torrent is imported, and its end is stored', async () => {
  const db = openTestDatabase({ jobs: [createJob({ id: 4, state: 'downloading' })] })
  const { services, logEntries } = createJobServices({
    qbittorrent: { getTorrent: () => Promise.resolve(createListedTorrent()) },
  })

  await advanceJobs(db, services)

  expect(loadJobs(db)).toEqual([createEndedJob({ state: 'imported', message: 'Imported S02E03.', importedEpisodeIds: [2003] })])
  expect(logEntries).toEqual([{ level: 'info', message: 'Job 4 is imported: Imported S02E03.' }])
})

test('a job whose torrent has the category of an earlier version is imported', async () => {
  const db = openTestDatabase({ jobs: [createJob({ id: 4, state: 'downloading' })] })
  const qbittorrentAnswer = [
    {
      hash: FIRST_HASH,
      name: 'Series S02 1080p',
      category: 'earlier-category',
      progress: 1,
      size: 1000,
      state: 'stalledUP',
      save_path: SAVE_PATH,
    },
  ]
  const qbittorrentServer = Bun.serve({ port: 0, fetch: () => Response.json(qbittorrentAnswer) })
  try {
    const qbittorrent = createQbittorrentClient(
      { qbittorrentUrl: `http://localhost:${qbittorrentServer.port}`, qbittorrentUsername: 'user', qbittorrentPassword: 'secret' },
      { info: () => {} },
    )
    const { services } = createJobServices({ qbittorrent })

    await advanceJobs(db, services)

    expect(loadJobs(db)).toEqual([createEndedJob({ state: 'imported', message: 'Imported S02E03.', importedEpisodeIds: [2003] })])
  } finally {
    await qbittorrentServer.stop(true)
  }
})

const MOVIE_JOB_FIELDS = {
  id: 4,
  state: 'downloading' as const,
  seriesId: null,
  movieId: 707,
  files: JSON.stringify([{ name: 'Quiet Orbit 2026 1080p/Quiet Orbit 2026 1080p.mkv' }]),
}
/** Radarr has a file for the movie while the replacement job downloads. */
const MOVIE_WITH_FILE: Movie = {
  id: 707,
  title: 'Quiet Orbit',
  tmdbId: 9001,
  imdbId: null,
  year: 2026,
  status: 'released',
  isMonitored: true,
  file: { id: 5, movieId: 707, resolution: 1080, subtitleLanguages: ['English'], releaseGroup: null, edition: null, sceneName: null },
  alternateTitles: [],
  overview: null,
  addedAt: null,
  digitalRelease: null,
}

const MOVIE_FILE = {
  id: 31,
  movieId: 707,
  resolution: 1080,
  subtitleLanguages: [],
  releaseGroup: null,
  edition: null,
  sceneName: null,
}

test('a job with a movie id is imported through Radarr, and Sonarr gets no call', async () => {
  const db = openTestDatabase({ jobs: [createJob(MOVIE_JOB_FIELDS)] })
  const filesInOrder = [null, MOVIE_FILE]
  const { services } = createServices({
    qbittorrent: { getTorrent: () => Promise.resolve(createListedTorrent()) },
    radarr: {
      sendImportCheck: () => Promise.resolve(ACCEPTED_CHECK),
      runCommand: () => Promise.resolve({ id: 1, status: 'completed' }),
      getMovieFile: () => Promise.resolve(filesInOrder.shift() ?? null),
    },
  })

  await advanceJobs(db, services)

  expect(loadJobs(db)).toEqual([
    createEndedJob({ ...MOVIE_JOB_FIELDS, state: 'imported', message: 'Imported the movie file.' }),
  ])
})

/**
 * The import of the movie job 4 for the followed movie 707 succeeds. The Radarr monitored flags are kept in order.
 * Radarr can refuse the change of the flag.
 */
async function importFollowedMovieJob(
  subtitleLevel: Job['subtitleLevel'],
  isFlagChangeRefused = false,
  { isReplacement = false, checkAnswer = ACCEPTED_CHECK }: { isReplacement?: boolean; checkAnswer?: typeof ACCEPTED_CHECK } = {},
) {
  const db = openTestDatabase({ jobs: [createJob({ ...MOVIE_JOB_FIELDS, subtitleLevel, isReplacement })] })
  saveMovieFollowing(db, 707, '2026-10-01T00:00:00+00:00')
  const filesInOrder = [null, MOVIE_FILE]
  const monitoredFlags: [number, boolean][] = []
  const { services, logEntries } = createServices({
    qbittorrent: { getTorrent: () => Promise.resolve(createListedTorrent()) },
    jellyfin: createJellyfinOfMovie(9001).client,
    radarr: {
      getMovie: () => Promise.resolve({ ...MOVIE_WITH_FILE }),
      sendImportCheck: () => Promise.resolve(checkAnswer),
      runCommand: () => Promise.resolve({ id: 1, status: 'completed' }),
      getMovieFile: () => Promise.resolve(filesInOrder.shift() ?? null),
      setMonitored: async (movieId, isMonitored) => {
        if (isFlagChangeRefused) throw new OwnerError('Radarr answered 503 to the change of the movie.')
        monitoredFlags.push([movieId, isMonitored])
      },
    },
  })
  await advanceJobs(db, services)
  return { db, monitoredFlags, logEntries }
}

test('the import of a movie job with known Russian subtitles ends the following and turns off monitoring', async () => {
  const { db, monitoredFlags } = await importFollowedMovieJob('knownRussian')

  expect(loadFollowedMovieIds(db)).toEqual([])
  expect(monitoredFlags).toEqual([[707, false]])
  expect(loadJobs(db)[0]).toMatchObject({
    state: 'imported',
    message: 'Imported the movie file. Following ended: imported with Russian subtitles.',
  })
})

test('a replacement movie job with known Russian subtitles is imported over an upgrade rejection and ends the following', async () => {
  const checkAnswer = { ...ACCEPTED_CHECK, rejections: [{ reason: UPGRADE_REJECTIONS.radarr[0] }] }

  const { db } = await importFollowedMovieJob('knownRussian', false, { isReplacement: true, checkAnswer })

  expect(loadFollowedMovieIds(db)).toEqual([])
  expect(loadJobs(db)[0]).toMatchObject({
    state: 'imported',
    message: 'Imported the movie file. Following ended: imported with Russian subtitles.',
  })
})

test('the import of a movie job with English subtitles only keeps the following', async () => {
  const { db, monitoredFlags } = await importFollowedMovieJob('englishOnly')

  expect(loadFollowedMovieIds(db)).toEqual([707])
  expect(monitoredFlags).toEqual([])
  expect(loadJobs(db)[0]).toMatchObject({ state: 'imported', message: 'Imported the movie file.' })
})

test('the import of a movie job with known Russian subtitles keeps the following when Radarr refuses the change', async () => {
  const { db, logEntries } = await importFollowedMovieJob('knownRussian', true)

  expect(loadFollowedMovieIds(db)).toEqual([707])
  expect(loadJobs(db)[0]).toMatchObject({ state: 'imported', message: 'Imported the movie file.' })
  expect(logEntries.filter((entry) => entry.level === 'warning')).toEqual([
    {
      level: 'warning',
      message: 'Following of the movie 707 did not end: Radarr answered 503 to the change of the movie.',
    },
  ])
})

test('the Radarr API key is removed from the message of a failed movie job', async () => {
  const db = openTestDatabase({ jobs: [createJob(MOVIE_JOB_FIELDS)] })
  const { services } = createServices({
    qbittorrent: { getTorrent: () => Promise.resolve(createListedTorrent()) },
    radarr: {
      sendImportCheck: () =>
        Promise.reject(new OwnerError('Radarr answered 500 to manualimport: http://indexer/?apikey=invented-radarr-key')),
    },
  })

  await advanceJobs(db, services)

  expect(loadJobs(db)[0]).toMatchObject({
    state: 'failed',
    message: 'Radarr answered 500 to manualimport: http://indexer/?apikey=[secret]',
  })
})

test('a movie job fails with advice when movies are off', async () => {
  const db = openTestDatabase({ jobs: [createJob(MOVIE_JOB_FIELDS)] })
  const { services } = createServices({ qbittorrent: { getTorrent: () => Promise.resolve(createListedTorrent()) } })

  await advanceJobs(db, services)

  expect(loadJobs(db)[0]).toMatchObject({
    state: 'failed',
    message: "This job is for a movie, but the API key of Radarr is not set. Enter it in 'Settings', then retry the job.",
  })
})

test('a job whose torrent has the state error fails in the download step', async () => {
  const db = openTestDatabase({ jobs: [createJob({ id: 4, state: 'downloading' })] })
  const { services } = createJobServices({
    qbittorrent: { getTorrent: () => Promise.resolve(createListedTorrent({ state: 'error', progress: 0.4 })) },
  })

  await advanceJobs(db, services)

  const message = 'qBittorrent reports the state error.'
  expect(loadJobs(db)).toEqual([createEndedJob({ state: 'failed', message, failedStep: 'download' })])
})

test('a job for which Sonarr imported nothing fails in the import step', async () => {
  const db = openTestDatabase({ jobs: [createJob({ id: 4, state: 'downloading' })] })
  const { services } = createJobServices({
    qbittorrent: { getTorrent: () => Promise.resolve(createListedTorrent()) },
    sonarr: {
      getEpisodesByIds: (episodeIds) =>
        Promise.resolve(episodeIds.map((id) => createEpisode(Math.floor(id / 1000), id % 1000))),
    },
  })

  await advanceJobs(db, services)

  const message = 'Sonarr imported nothing.'
  expect(loadJobs(db)).toEqual([createEndedJob({ state: 'failed', message, failedStep: 'import' })])
})

test('a job whose torrent still downloads waits: nothing is stored, and the log gets no line', async () => {
  const job = createJob({ id: 4, state: 'downloading' })
  const db = openTestDatabase({ jobs: [job] })
  const torrent = createListedTorrent({ state: 'downloading', progress: 0.999 })
  const { services, logEntries } = createJobServices({ qbittorrent: { getTorrent: () => Promise.resolve(torrent) } })

  await advanceJobs(db, services)

  expect(loadJobs(db)).toEqual([job])
  expect(logEntries).toEqual([])
})

test('a job that is imported or failed is not looked at', async () => {
  const jobs = [createJob({ id: 1, state: 'imported' }), createJob({ id: 2, state: 'failed' })]
  const db = openTestDatabase({ jobs })
  // qBittorrent no longer has the torrent, so a job that is looked at fails.
  const { services } = createJobServices({ qbittorrent: { getTorrent: () => Promise.resolve(null) } })

  await advanceJobs(db, services)

  expect(loadJobs(db)).toEqual(jobs)
})

test('a failed import fails only its own job with the error text, and the next job is still imported', async () => {
  const failure = new OwnerError('The Sonarr import did not finish within 30 minutes.')
  const db = openTestDatabase({
    jobs: [
      createJob({ id: 1, state: 'downloading', infoHash: FIRST_HASH, episodeIds: [2003] }),
      createJob({ id: 2, state: 'downloading', infoHash: SECOND_HASH, episodeIds: [2004] }),
    ],
  })
  const { services, logEntries } = createJobServices({
    qbittorrent: { getTorrent: () => Promise.resolve(createListedTorrent()) },
    sonarr: {
      // The import of the episode of job 1 does not finish.
      runCommand: (command) =>
        command.name === 'ManualImport' && 'files' in command && JSON.stringify(command).includes('2003')
          ? Promise.reject(failure)
          : Promise.resolve({ id: 1, status: 'completed' }),
    },
  })

  await advanceJobs(db, services)

  expect(loadJobs(db).map(({ id, state, message, failedStep }) => ({ id, state, message, failedStep }))).toEqual([
    { id: 1, state: 'failed', message: 'The Sonarr import did not finish within 30 minutes.', failedStep: 'import' },
    { id: 2, state: 'imported', message: 'Imported S02E04.', failedStep: null },
  ])
  expect(logEntries).toEqual([
    { level: 'error', message: 'The import of job 1 failed.', error: failure },
    { level: 'info', message: 'Job 1 is failed: The Sonarr import did not finish within 30 minutes.' },
    { level: 'info', message: 'Job 2 is imported: Imported S02E04.' },
  ])
})

test('an import that fails with an unexpected error fails its job with a message that names the error', async () => {
  const db = openTestDatabase({ jobs: [createJob({ id: 4, state: 'downloading' })] })
  const { services } = createJobServices({
    qbittorrent: { getTorrent: () => Promise.resolve(createListedTorrent()) },
    sonarr: { sendImportCheck: () => Promise.reject(new TypeError('undefined is not an object')) },
  })

  await advanceJobs(db, services)

  const message = 'Unexpected error: TypeError: undefined is not an object'
  expect(loadJobs(db)).toEqual([createEndedJob({ state: 'failed', message, failedStep: 'import' })])
})

test('a failed call of qBittorrent ends the job step, and no later job is looked at', async () => {
  const failure = new OwnerError(
    'qBittorrent did not answer within 60 seconds. Check that qBittorrent is running, then try again.',
  )
  const jobs = [
    createJob({ id: 1, state: 'downloading', infoHash: FIRST_HASH }),
    createJob({ id: 2, state: 'downloading', infoHash: SECOND_HASH }),
  ]
  const db = openTestDatabase({ jobs })
  // qBittorrent no longer has the second torrent, so a look at the second job fails that job.
  const { services } = createJobServices({
    qbittorrent: {
      getTorrent: (infoHash) => (infoHash === FIRST_HASH ? Promise.reject(failure) : Promise.resolve(null)),
    },
  })

  const error = await advanceJobs(db, services).catch((reason: unknown) => reason)

  expect(error).toBe(failure)
  expect(loadJobs(db)).toEqual(jobs)
})

test.each<[string, GivenServices['sonarr'], string]>([
  [
    'the message of an import',
    {
      sendImportCheck: () =>
        Promise.resolve({ ...ACCEPTED_CHECK, rejections: [{ reason: `${JACKETT_LINK} is missing` }] }),
    },
    `S02E03 was skipped: ${CLEANED_LINK} is missing.`,
  ],
  [
    'the error text of a failed import',
    { runCommand: () => Promise.reject(new OwnerError(`Sonarr answered 500 to manualimport: ${JACKETT_LINK}`)) },
    `Sonarr answered 500 to manualimport: ${CLEANED_LINK}`,
  ],
])('a secret in %s reaches neither the stored message nor the log line', async (_text, sonarr, message) => {
  const db = openTestDatabase({ jobs: [createJob({ id: 4, state: 'downloading' })] })
  const { services, logEntries } = createJobServices({
    qbittorrent: { getTorrent: () => Promise.resolve(createListedTorrent()) },
    sonarr,
  })

  await advanceJobs(db, services)

  expect(loadJobs(db)).toEqual([createEndedJob({ state: 'failed', message, failedStep: 'import' })])
  expect(logEntries.at(-1)).toEqual({ level: 'info', message: `Job 4 is failed: ${message}` })
})

class EndOfCase extends Error {}

/**
 * The clock of a case stands in for the real clock and the real sleep. It starts at 08:00:00. A sleep takes no time
 * and moves the clock forward by its length, and the loop ends with an error at the given sleep. A call of another
 * service can move the clock forward by the time that the call lasts.
 */
function createClock(sleepCount: number) {
  let time = Date.parse('2026-10-13T08:00:00Z')
  let sleeps = 0
  return {
    now: () => new Date(time),
    wait: (milliseconds: number) => {
      time += milliseconds
      sleeps += 1
      return sleeps === sleepCount ? Promise.reject(new EndOfCase()) : Promise.resolve()
    },
    moveForward: (milliseconds: number) => {
      time += milliseconds
    },
    /** Whether the clock shows the given time of the day of the case, or a later time. */
    isAtLeast: (timeOfDay: string) => time >= Date.parse(`2026-10-13T${timeOfDay}Z`),
  }
}

type Clock = ReturnType<typeof createClock>

/**
 * The services of the loop. qBittorrent has the category of the service, and Sonarr and Radarr have a recycle bin path,
 * unless the case gives another answer.
 */
function createLoopServices(clock: Clock, given: GivenServices = {}) {
  const getRecycleBin = () => Promise.resolve('/data/recycle')
  return createServices({
    now: clock.now,
    wait: clock.wait,
    ...given,
    sonarr: { getRecycleBin, ...given.sonarr },
    ...(given.radarr === undefined ? {} : { radarr: { getRecycleBin, ...given.radarr } }),
    qbittorrent: { createMissingCategory: () => Promise.resolve(), ...given.qbittorrent },
  })
}

/** A case without a stalled series starts no release search, and a case without the nyaa provider reads no nyaa list. */
const NO_SEARCHES: DailySearches & NyaaReads & MovieReads = {
  start: failTheCase,
  addFinishedListener: failTheCase,
  readNyaaReleases: failTheCase,
  readNyaaList: failTheCase,
}

/** Runs the loop until the clock ends the case, and gives the time of the next round that the loop gave last. */
async function runLoopUntilEndOfCase(
  db: Db,
  services: Services,
  checkIntervalMinutes: number,
  releaseSearches = NO_SEARCHES,
  getNotificationSwitches: () => Pick<Config, 'telegramEnabled' | 'notifyNewCandidates'> = () => ({ telegramEnabled: false, notifyNewCandidates: false }),
): Promise<string | null> {
  let nextRoundTime: Date | null = null
  const loop = runLoop(db, {
    getCurrent: () => ({ services, config: { checkIntervalMinutes, ...getNotificationSwitches() }, missingSettings: [], releaseSearches }),
    getNextRoundTime: () => nextRoundTime,
    saveNextRoundTime: (time) => {
      nextRoundTime = time
    },
  })
  const error = await loop.catch((reason: unknown) => reason)
  if (!(error instanceof EndOfCase)) throw error
  return nextRoundTime === null ? null : (nextRoundTime as Date).toISOString()
}

test('the next pass starts only after the pass before it ended and after a sleep of 30 seconds', async () => {
  const db = openTestDatabase({ jobs: [createJob({ id: 1, state: 'downloading' })] })
  const clock = createClock(3)
  const { services } = createLoopServices(clock, {
    qbittorrent: {
      // Each answer of qBittorrent takes 20 seconds. The owner removed the torrent at 08:01:30.
      getTorrent: async () => {
        const isRemoved = clock.isAtLeast('08:01:30')
        for (let turn = 0; turn < 10; turn += 1) await Promise.resolve()
        clock.moveForward(20_000)
        return isRemoved ? null : createListedTorrent({ state: 'downloading', progress: 0.4 })
      },
    },
  })

  const nextRoundAt = await runLoopUntilEndOfCase(db, services, 60)

  // A pass lasts 20 seconds and the sleep after it 30 seconds, so the third pass asks at 08:01:40.
  expect(loadJobs(db)[0]).toMatchObject({ state: 'failed', updatedAt: '2026-10-13T08:02:00+00:00' })
  // The round of the first pass began after the job step of that pass.
  expect(nextRoundAt).toBe('2026-10-13T09:00:20.000Z')
  expect(clock.now().toISOString()).toBe('2026-10-13T08:02:30.000Z')
})

test('the category step runs first until it succeeded, and a pass in which it fails does nothing else', async () => {
  const db = openTestDatabase({ jobs: [createJob({ id: 1, state: 'downloading' })] })
  const clock = createClock(4)
  const failure = new OwnerError("qBittorrent rejected the login. Check QBIT_USERNAME and QBIT_PASSWORD in 'Settings'.")
  const { services, logEntries } = createLoopServices(clock, {
    qbittorrent: {
      // The category call succeeds only in the third pass. A pass that ran the step again would log a third error.
      createMissingCategory: () =>
        clock.isAtLeast('08:01:00') && !clock.isAtLeast('08:01:30') ? Promise.resolve() : Promise.reject(failure),
      getTorrent: () => Promise.resolve(null),
    },
  })

  const nextRoundAt = await runLoopUntilEndOfCase(db, services, 60)

  expect(loadJobs(db)[0]).toMatchObject({ state: 'failed', updatedAt: '2026-10-13T08:01:00+00:00' })
  expect(nextRoundAt).toBe('2026-10-13T09:01:00.000Z')
  expect(logEntries).toEqual([
    { level: 'error', message: LOOP_FAILURE_TEXT, error: failure },
    { level: 'error', message: LOOP_FAILURE_TEXT, error: failure },
    { level: 'info', message: 'Job 1 is failed: The torrent was removed from qBittorrent.' },
  ])
})

test('every error of a pass goes to the log with the error, and the next pass runs 30 seconds later', async () => {
  const db = openTestDatabase({ jobs: [createJob({ id: 1, state: 'downloading' })] })
  const clock = createClock(3)
  const unexpectedError = new TypeError('entries.map is not a function')
  const qbittorrentError = new OwnerError('qBittorrent cannot be reached (Unable to connect).')
  const { services, logEntries } = createLoopServices(clock, {
    qbittorrent: {
      getTorrent: () => {
        if (clock.isAtLeast('08:01:00')) return Promise.resolve(null)
        return Promise.reject(clock.isAtLeast('08:00:30') ? qbittorrentError : unexpectedError)
      },
    },
  })

  await runLoopUntilEndOfCase(db, services, 60)

  expect(loadJobs(db)[0]).toMatchObject({ state: 'failed', updatedAt: '2026-10-13T08:01:00+00:00' })
  expect(clock.now().toISOString()).toBe('2026-10-13T08:01:30.000Z')
  expect(logEntries).toEqual([
    { level: 'error', message: LOOP_FAILURE_TEXT, error: unexpectedError },
    { level: 'error', message: LOOP_FAILURE_TEXT, error: qbittorrentError },
    { level: 'info', message: 'Job 1 is failed: The torrent was removed from qBittorrent.' },
  ])
})

test('a round reads no history from Sonarr, and the next round begins one check interval after it', async () => {
  const db = openTestDatabase()
  const clock = createClock(4)
  // Every call of Sonarr fails the case.
  const { services, logEntries } = createLoopServices(clock)

  // The interval is 1 minute and a pass comes every 30 seconds, so every second pass begins a round.
  const nextRoundAt = await runLoopUntilEndOfCase(db, services, 1)

  expect(logEntries).toEqual([])
  expect(nextRoundAt).toBe('2026-10-13T08:02:00.000Z')
})

test('a round reads the recycle bin paths and keeps the libraries whose path is empty', async () => {
  const db = openTestDatabase()
  const clock = createClock(2)
  const { services } = createLoopServices(clock, { sonarr: { getRecycleBin: () => Promise.resolve('') } })

  await runLoopUntilEndOfCase(db, services, 1)

  expect(services.recycleBins.librariesWithoutPath).toEqual(['Sonarr'])
})

test('a pass whose category step or job step fails begins no round, and the first good pass begins it', async () => {
  const db = openTestDatabase({ jobs: [createJob({ id: 1, state: 'downloading' })] })
  const clock = createClock(3)
  const failure = new OwnerError('qBittorrent cannot be reached (Unable to connect).')
  // The category step fails in the first pass, and the job step fails in the second pass.
  const { services } = createLoopServices(clock, {
    qbittorrent: {
      createMissingCategory: () => (clock.isAtLeast('08:00:30') ? Promise.resolve() : Promise.reject(failure)),
      getTorrent: () =>
        clock.isAtLeast('08:01:00')
          ? Promise.resolve(createListedTorrent({ state: 'downloading', progress: 0.4 }))
          : Promise.reject(failure),
    },
  })

  const nextRoundAt = await runLoopUntilEndOfCase(db, services, 60)

  expect(nextRoundAt).toBe('2026-10-13T09:01:00.000Z')
})

test('a round that fails goes to the log, and the next round begins one check interval after its start', async () => {
  const db = openTestDatabase({ sources: [createSource({})] })
  // Without the table of the followed series, every round fails when it reads the followed series.
  db.run(sql`drop table followed_series`)
  const clock = createClock(3)
  const { services, logEntries } = createLoopServices(clock)

  const nextRoundAt = await runLoopUntilEndOfCase(db, services, 1)

  // The rounds begin at 08:00:00 and 08:01:00. The pass at 08:00:30 begins no round.
  expect(logEntries.map((entry) => [entry.level, entry.message, String(entry.error)])).toEqual([
    ['error', LOOP_FAILURE_TEXT, 'SQLiteError: no such table: followed_series'],
    ['error', LOOP_FAILURE_TEXT, 'SQLiteError: no such table: followed_series'],
  ])
  expect(nextRoundAt).toBe('2026-10-13T08:02:00.000Z')
})

test('a stalled series gets one daily search in 24 hours, and a series that is not stalled gets none', async () => {
  const db = openTestDatabase({ followedSeriesIds: [101, 102] })
  // The loop ends at 2026-10-14T09:00:30, after 25 rounds with one round each hour.
  const clock = createClock(25 * 120 + 1)
  // The episode of the series 101 aired five days before the case starts, and that of the series 102 one day before.
  const episodesBySeries: Record<number, Episode[]> = {
    101: [createEpisode(2, 5, { airDateUtc: '2026-10-08T15:00:00Z' })],
    102: [createEpisode(1, 3, { airDateUtc: '2026-10-12T15:00:00Z' })],
  }
  const seasons = [{ seasonNumber: 1, monitored: true }, { seasonNumber: 2, monitored: true }]
  const { services, logEntries } = createLoopServices(clock, {
    sonarr: {
      getSeries: () => Promise.resolve([101, 102].map((id) => ({ id, title: `Series ${id}`, status: 'continuing', seasons }))),
      getEpisodes: (seriesId) => Promise.resolve(episodesBySeries[seriesId] ?? []),
      getEpisodeFiles: () => Promise.resolve([]),
      getSeriesDetails: () =>
        Promise.resolve({ title: 'Moonlit Harbor', alternateTitles: [], genres: [], year: 2026, tvdbId: null }),
    },
  })
  // The provider finds nothing, so no candidate starts a torrent download.
  const reads: string[] = []
  const searchTitle = (query: string) => {
    reads.push(`${query} ${clock.now().toISOString()}`)
    return Promise.resolve([])
  }
  const provider = { ...createInventedProvider('kinozal', failTheCase), searchTitle }
  const releaseSearches = createReleaseSearches({
    providers: [provider],
    now: clock.now,
    secrets: [],
    firstId: 1,
    wait: failTheCase,
    writeWarning: failTheCase,
  })

  await runLoopUntilEndOfCase(db, services, 60, releaseSearches)

  expect(reads).toEqual(['Moonlit Harbor 2026-10-13T08:00:00.000Z', 'Moonlit Harbor 2026-10-14T08:00:00.000Z'])
  expect(logEntries.filter((entry) => entry.level !== 'info')).toEqual([])
})

test('a movie in cinemas gets one title search in 24 hours, an announced movie gets none, and no feed is read', async () => {
  const db = openTestDatabase()
  saveMovieFollowing(db, 707, '2026-10-01T00:00:00+00:00')
  saveMovieFollowing(db, 708, '2026-10-01T00:00:00+00:00')
  // The loop ends at 2026-10-14T09:00:30, after 25 rounds with one round each hour.
  const clock = createClock(25 * 120 + 1)
  const movie = {
    id: 707,
    title: 'Quiet Orbit',
    tmdbId: 9001,
    imdbId: null,
    year: 2026,
    status: 'inCinemas',
    isMonitored: true,
    file: null,
    alternateTitles: [],
    overview: null,
    addedAt: null,
    digitalRelease: null,
  }
  const announcedMovie = { ...movie, id: 708, title: 'Paper Lanterns', tmdbId: 9002, status: 'announced' }
  // The provider finds one release in the forum 313. The release is from the first read, so it starts no download.
  // No forum is configured, so a feed read can only come from the movie.
  const reads: string[] = []
  const forumFeedReads: number[] = []
  const row = {
    provider: 'kinozal' as const,
    title: 'Тихая орбита / Quiet Orbit / 2026 / СТ / WEB-DL (1080p)',
    topicUrl: 'https://kinozal.example/topic/1',
    topicKey: 'kinozal:1',
    downloadUrl: 'https://kinozal.example/download/1',
    seeders: 10,
    size: 4_000_000_000,
    category: null,
    forumId: 313,
    infoHash: null,
  }
  const provider = {
    ...createInventedProvider('kinozal', failTheCase),
    capabilities: ['titleSearch', 'torrentDownload', 'forumFeed'] as const,
    forumIds: [],
    searchTitle: (query: string) => {
      reads.push(`${query} ${clock.now().toISOString()}`)
      return Promise.resolve([row])
    },
    readForumFeed: (forumId: number) => {
      forumFeedReads.push(forumId)
      return Promise.resolve([])
    },
  }
  const { services, logEntries } = createLoopServices(clock, {
    radarr: { getMovies: () => Promise.resolve([movie, announcedMovie]) },
    providers: createProviderRegistry([provider], failTheCase),
  })
  const releaseSearches = createReleaseSearches({
    providers: [provider],
    now: clock.now,
    secrets: [],
    firstId: 1,
    wait: failTheCase,
    writeWarning: failTheCase,
  })

  await runLoopUntilEndOfCase(db, services, 60, releaseSearches)

  expect(reads).toEqual(['Quiet Orbit 2026-10-13T08:00:00.000Z', 'Quiet Orbit 2026-10-14T08:00:00.000Z'])
  expect(forumFeedReads).toEqual([])
  expect(loadJobs(db)).toEqual([])
  expect(logEntries.filter((entry) => entry.level !== 'info')).toEqual([])
})

test('the loop reads the nyaa list only for the season with a missing episode, and only one time in the hour', async () => {
  const db = openTestDatabase({ followedSeriesIds: [101] })
  // The loop ends at 08:45:30, after four rounds with one round each 15 minutes.
  const clock = createClock(45 * 2 + 1)
  // Season 1 has no missing episode. The series ended, so the releases start no download.
  const episodes = [createEpisode(1, 1, { hasFile: true }), createEpisode(2, 3, { airDateUtc: '2026-10-12T15:00:00Z' })]
  const seasons = [{ seasonNumber: 1, monitored: true }, { seasonNumber: 2, monitored: true }]
  const listAnidbIds: number[] = []
  const calls: NetworkCalls = {
    getText: (text) => {
      const url = new URL(text)
      const anidbId = url.searchParams.get('aid')
      if (anidbId === null) return Promise.resolve(TRACK_LIST_TEXTS.notRead)
      listAnidbIds.push(Number(anidbId))
      return Promise.resolve(LIST_TEXT)
    },
    getFile: failTheCase,
  }
  const { services, logEntries } = createLoopServices(clock, {
    sonarr: {
      getSeries: () => Promise.resolve([{ id: 101, title: 'Dan Da Dan', status: 'ended', seasons }]),
      getEpisodes: () => Promise.resolve(episodes),
      getEpisodeFiles: () => Promise.resolve([]),
      getSeriesDetails: () =>
        Promise.resolve({ title: 'Dan Da Dan', alternateTitles: [], genres: ['Anime'], year: 2024, tvdbId: TVDB_IDS.danDaDan }),
    },
    providers: createProviderRegistry([createNyaaProvider(calls)], failTheCase),
    getAnimeLists: () => FIXTURE_LISTS,
  })
  const releaseSearches = createReleaseSearches({
    providers: services.providers.providers,
    now: clock.now,
    secrets: [],
    firstId: 1,
    wait: failTheCase,
    writeWarning: failTheCase,
  })

  await runLoopUntilEndOfCase(db, services, 15, releaseSearches)

  expect(listAnidbIds).toEqual([DAN_DA_DAN_SEASON_2_ANIDB_ID])
  expect(logEntries.filter((entry) => entry.level !== 'info')).toEqual([])
})

const FAILED_JOB = createJob({ id: 7, state: 'failed', failedStep: 'download', message: 'Something failed.' })
const RETRIED_JOB: Job = {
  ...FAILED_JOB,
  state: 'downloading',
  message: null,
  failedStep: null,
  isRetriedByOwner: true,
  updatedAt: '2026-10-13T08:00:00+00:00',
}

/** The services of a retry. The invented qBittorrent has a stopped entry for the torrent, or no entry. */
function createRetryServices(hasTorrent: boolean, given: GivenServices = {}) {
  const entries = new Map<string, InventedEntry>()
  if (hasTorrent) entries.set(FAILED_JOB.infoHash, { files: [], isStarted: false })
  const qbittorrent = createInventedQbittorrent({}, entries)
  const { services } = createServices({ ...given, qbittorrent: { ...qbittorrent.client, ...given.qbittorrent } })
  return { services, entries }
}

test('a retry starts the torrent that qBittorrent has, and the job runs again', async () => {
  const db = openTestDatabase({ jobs: [FAILED_JOB] })
  const { services, entries } = createRetryServices(true)

  await retryJob(db, services, 7)

  expect(entries.get(FAILED_JOB.infoHash)?.isStarted).toBe(true)
  expect(loadJobs(db)).toEqual([RETRIED_JOB])
})

test('a retry starts no torrent when qBittorrent does not have it, and the job runs again', async () => {
  const db = openTestDatabase({ jobs: [FAILED_JOB] })
  const { services, entries } = createRetryServices(false)

  await retryJob(db, services, 7)

  expect(entries.size).toBe(0)
  expect(loadJobs(db)).toEqual([RETRIED_JOB])
})

test.each(['downloading', 'imported'] as const)('a job in the state %s cannot be retried', async (state) => {
  const job = createJob({ id: 7, state })
  const db = openTestDatabase({ jobs: [job] })
  const { services, entries } = createRetryServices(true)

  const error = await retryJob(db, services, 7).catch((reason: unknown) => reason)

  expect(error).toEqual(new OwnerError('Job 7 did not fail, so there is nothing to retry.'))
  expect(entries.get(FAILED_JOB.infoHash)?.isStarted).toBe(false)
  expect(loadJobs(db)).toEqual([job])
})

test('a retry of an id that no job has gives the status 404', async () => {
  const db = openTestDatabase({ jobs: [FAILED_JOB] })
  const { services } = createRetryServices(true)

  const error = await retryJob(db, services, 8).catch((reason: unknown) => reason)

  expect(error).toEqual(new OwnerError('No job has the id 8. Reload the page and try again.', 404))
  expect(loadJobs(db)).toEqual([FAILED_JOB])
})

test('a torrent that does not start leaves the job failed', async () => {
  const failure = new OwnerError('qBittorrent answered 500 to torrents/start.')
  const db = openTestDatabase({ jobs: [FAILED_JOB] })
  const { services } = createRetryServices(true, { qbittorrent: { startTorrent: () => Promise.reject(failure) } })

  const error = await retryJob(db, services, 7).catch((reason: unknown) => reason)

  expect(error).toBe(failure)
  expect(loadJobs(db)).toEqual([FAILED_JOB])
})

// A job that the service started reads the watch states again before its import.

/** Episodes 3 and 4 of season 2 share one library file. Episode 5 has another file, and episode 6 has none. */
const LIBRARY_EPISODES = [
  createEpisode(2, 3, { hasFile: true, episodeFileId: 51 }),
  createEpisode(2, 4, { hasFile: true, episodeFileId: 51 }),
  createEpisode(2, 5, { hasFile: true, episodeFileId: 52 }),
  createEpisode(2, 6),
]

function createWatchServices(jellyfin: JellyfinClient, episodes: Episode[] = LIBRARY_EPISODES) {
  return createJobServices({
    qbittorrent: { getTorrent: () => Promise.resolve(createListedTorrent()) },
    jellyfin,
    sonarr: {
      getEpisodes: () => Promise.resolve(episodes),
      getSeriesDetails: () =>
        Promise.resolve({ title: 'Series', alternateTitles: [], genres: [], year: 2026, tvdbId: INVENTED_TVDB_ID }),
    },
  })
}

const WATCHED_EPISODE_4 = [{ seasonNumber: 2, episodeNumber: 4 }]

test.each([
  ['an automatic nyaa job', { origin: 'nyaa' }],
  ['a job of the service', { origin: 'service' }],
  ['a running replacement from before the origin column', { origin: null, isReplacement: true }],
] as const)('%s fails without an import when its library file was watched, also through a shared file', async (_name, fields) => {
  const db = openTestDatabase({ jobs: [createJob({ id: 4, state: 'downloading', episodeIds: [2003], ...fields })] })
  const jellyfin = createJellyfinOfEpisodes(INVENTED_TVDB_ID, LIBRARY_EPISODES, WATCHED_EPISODE_4)
  const { services } = createWatchServices(jellyfin.client)
  services.sonarr.runCommand = failTheCase

  await advanceJobs(db, services)

  expect(loadJobs(db)[0]).toMatchObject({ state: 'failed', failedStep: 'import' })
  expect(loadJobs(db)[0]!.message).toBe(
    'Jellyfin shows S02E04 as watched, so the library file stays and the new file is not imported. To replace the file, download it again by hand.',
  )
})

test('a state that the page kept as unwatched does not let a job of the service import over a file that was watched since', async () => {
  const db = openTestDatabase({ jobs: [createJob({ id: 4, state: 'downloading', episodeIds: [2003], origin: 'service' })] })
  const unwatched = createJellyfinOfEpisodes(INVENTED_TVDB_ID, LIBRARY_EPISODES)
  const { services } = createWatchServices(unwatched.client)
  const answer = await keepPageStates(services, { id: 101, tvdbId: INVENTED_TVDB_ID, title: 'Series' })
  expect(getWatchedNumbers(answer)).toEqual([])
  const readsOfThePage = unwatched.requests.length
  expect(readsOfThePage).toBeGreaterThan(0)
  unwatched.setWatched(WATCHED_EPISODE_4)
  services.sonarr.runCommand = failTheCase

  await advanceJobs(db, services)

  expect(loadJobs(db)[0]).toMatchObject({ state: 'failed', failedStep: 'import' })
  expect(unwatched.requests.length).toBeGreaterThan(readsOfThePage)
})

test.each(['nyaa', 'service'] as const)(
  'a job with the origin %s imports when a user only started the library file, and Jellyfin sent a playback position',
  async (origin) => {
    const db = openTestDatabase({ jobs: [createJob({ id: 4, state: 'downloading', episodeIds: [2003], origin })] })
    const started = createInventedJellyfin({
      userIds: ['u'],
      series: [
        {
          id: 'series-1',
          tvdbId: String(INVENTED_TVDB_ID),
          items: LIBRARY_EPISODES.map(({ episodeNumber }) => ({
            season: 2,
            number: episodeNumber,
            playbackPositionTicks: episodeNumber === 4 ? 600_000_000 : 0,
            userData: { u: { Played: false } },
          })),
        },
      ],
    })
    const { services } = createWatchServices(started.client)

    await advanceJobs(db, services)

    expect(loadJobs(db)[0]).toMatchObject({ state: 'imported' })
    expect(started.requests.length).toBeGreaterThan(0)
  },
)

test.each([
  ['a job that the owner started', { origin: 'owner', isReplacement: true }],
  ['an older job that is no replacement', { origin: null, isReplacement: false }],
] as const)('%s is imported although the file was watched, and Jellyfin gets no request', async (_name, fields) => {
  const db = openTestDatabase({ jobs: [createJob({ id: 4, state: 'downloading', episodeIds: [2003], ...fields })] })
  const jellyfin = createJellyfinOfEpisodes(INVENTED_TVDB_ID, LIBRARY_EPISODES, WATCHED_EPISODE_4)
  const { services } = createWatchServices(jellyfin.client)
  // A replacement shows a new file id after the import.
  let readCount = 0
  services.sonarr.getEpisodesByIds = () =>
    Promise.resolve([createEpisode(2, 3, { hasFile: true, episodeFileId: 50 + readCount++ })])

  await advanceJobs(db, services)

  expect(loadJobs(db)[0]).toMatchObject({ state: 'imported' })
  expect(jellyfin.requests).toEqual([])
})

test.each([
  ['a nyaa job', { origin: 'nyaa' }],
  ['a service job', { origin: 'service' }],
  ['an older replacement without an origin', { origin: null, isReplacement: true }],
] as const)('%s that the owner retried keeps its origin, skips the watch check and is imported', async (_name, fields) => {
  const db = openTestDatabase({
    jobs: [createJob({ id: 4, state: 'failed', failedStep: 'import', message: 'Failed.', episodeIds: [2003], ...fields })],
  })
  const jellyfin = createJellyfinOfEpisodes(INVENTED_TVDB_ID, LIBRARY_EPISODES, WATCHED_EPISODE_4)
  const { services } = createWatchServices(jellyfin.client)
  services.qbittorrent.startTorrent = () => Promise.resolve()
  // A replacement shows a new file id after the import.
  let readCount = 0
  services.sonarr.getEpisodesByIds = () =>
    Promise.resolve([createEpisode(2, 3, { hasFile: true, episodeFileId: 50 + readCount++ })])

  await retryJob(db, services, 4)
  await advanceJobs(db, services)

  expect(loadJobs(db)[0]).toMatchObject({ state: 'imported', origin: fields.origin, isRetriedByOwner: true })
  expect(jellyfin.requests).toEqual([])
})

test('a job of the service whose episodes have no file at the import is imported without a request to Jellyfin', async () => {
  const db = openTestDatabase({ jobs: [createJob({ id: 4, state: 'downloading', episodeIds: [2006], origin: 'service' })] })
  const jellyfin = createJellyfinOfEpisodes(INVENTED_TVDB_ID, LIBRARY_EPISODES)
  const { services } = createWatchServices(jellyfin.client)

  await advanceJobs(db, services)

  expect(loadJobs(db)[0]).toMatchObject({ state: 'imported' })
  expect(jellyfin.requests).toEqual([])
})

test('a job of the service imports when the library file is unwatched', async () => {
  const db = openTestDatabase({ jobs: [createJob({ id: 4, state: 'downloading', episodeIds: [2003], origin: 'service' })] })
  const { services } = createWatchServices(createJellyfinOfEpisodes(INVENTED_TVDB_ID, LIBRARY_EPISODES).client)

  await advanceJobs(db, services)

  expect(loadJobs(db)[0]).toMatchObject({ state: 'imported' })
})

test('a job whose watch state is not known waits, the other jobs advance, and the log names the wait one time', async () => {
  const db = openTestDatabase({
    jobs: [
      createJob({ id: 1, state: 'downloading', infoHash: FIRST_HASH, episodeIds: [2003], origin: 'service' }),
      createJob({ id: 2, state: 'downloading', infoHash: SECOND_HASH, episodeIds: [2006], origin: 'service' }),
    ],
  })
  const failing = createInventedJellyfin({ userIds: ['u'], series: [], failingEndpoint: 'Users' })
  const { services, logEntries } = createWatchServices(failing.client)
  const waitingJobIds = new Set<number>()

  await advanceJobs(db, services, waitingJobIds)
  await advanceJobs(db, services, waitingJobIds)
  await advanceJobs(db, services, waitingJobIds)

  expect(loadJobs(db).map(({ id, state }) => ({ id, state }))).toEqual([
    { id: 1, state: 'downloading' },
    { id: 2, state: 'imported' },
  ])
  expect(logEntries.filter((entry) => entry.message.includes('Job 1'))).toHaveLength(1)

  services.jellyfin = createJellyfinOfEpisodes(INVENTED_TVDB_ID, LIBRARY_EPISODES).client
  await advanceJobs(db, services, waitingJobIds)

  expect(loadJobs(db)[0]).toMatchObject({ id: 1, state: 'imported' })
})

test('a movie job of the service fails without an import when the movie was watched, and imports when it was not', async () => {
  const watched = createJellyfinOfMovie(9001, true)
  const db = openTestDatabase({ jobs: [createJob({ ...MOVIE_JOB_FIELDS, origin: 'service' })] })
  const { services } = createServices({
    qbittorrent: { getTorrent: () => Promise.resolve(createListedTorrent()) },
    jellyfin: watched.client,
    radarr: { getMovie: () => Promise.resolve({ ...MOVIE_WITH_FILE }), runCommand: failTheCase },
  })

  await advanceJobs(db, services)

  expect(loadJobs(db)[0]).toMatchObject({ state: 'failed', failedStep: 'import' })
  expect(loadJobs(db)[0]!.message).toContain('Jellyfin shows the movie as watched')
})

test('a movie job of the service waits without an import when Jellyfin does not have the movie', async () => {
  const empty = createInventedJellyfin({ userIds: ['u'], series: [] })
  const db = openTestDatabase({ jobs: [createJob({ ...MOVIE_JOB_FIELDS, origin: 'service' })] })
  const { services } = createServices({
    qbittorrent: { getTorrent: () => Promise.resolve(createListedTorrent()) },
    jellyfin: empty.client,
    radarr: { getMovie: () => Promise.resolve({ ...MOVIE_WITH_FILE }), sendImportCheck: failTheCase, runCommand: failTheCase },
  })

  await advanceJobs(db, services)

  expect(loadJobs(db)[0]).toMatchObject({ state: 'downloading', message: null })
  expect(empty.requests.length).toBeGreaterThan(0)
})

test('a movie job of the service imports when a user only started the movie, and Jellyfin sent a playback position', async () => {
  const started = createInventedJellyfin({
    userIds: ['u'],
    series: [{ id: 'movie-1', kind: 'Movie', tmdbId: '9001', items: [{ playbackPositionTicks: 600_000_000, userData: { u: { Played: false } } }] }],
  })
  const db = openTestDatabase({ jobs: [createJob({ ...MOVIE_JOB_FIELDS, origin: 'service' })] })
  const filesInOrder = [null, MOVIE_FILE]
  const { services } = createServices({
    qbittorrent: { getTorrent: () => Promise.resolve(createListedTorrent()) },
    jellyfin: started.client,
    radarr: {
      getMovie: () => Promise.resolve({ ...MOVIE_WITH_FILE }),
      sendImportCheck: () => Promise.resolve(ACCEPTED_CHECK),
      runCommand: () => Promise.resolve({ id: 1, status: 'completed' }),
      getMovieFile: () => Promise.resolve(filesInOrder.shift() ?? null),
    },
  })

  await advanceJobs(db, services)

  expect(loadJobs(db)[0]).toMatchObject({ state: 'imported' })
  expect(started.requests.length).toBeGreaterThan(0)
})

const BOT_TOKEN = '123456:invented-bot-token'
const PAGE_ADDRESS = 'https://sync.example.test'
const SERIES_TITLE = { title: 'Moonlit Harbor', alternateTitles: [], genres: [], year: 2026, tvdbId: INVENTED_TVDB_ID }
const SEASON_TWO = Array.from({ length: 12 }, (_, index) => createEpisode(2, index + 1, { hasFile: true }))
const NOTIFICATION_CONFIG = {
  telegramEnabled: true,
  telegramBotToken: BOT_TOKEN,
  telegramChatId: '-1001234567890',
  notifyNewContent: true,
  notifyFailedJobs: true,
  notifyNewCandidates: false,
  notifyCandidateNames: false,
  notifyStalledSeries: false,
  pageUrl: PAGE_ADDRESS,
}

type NotifyingCase = {
  jobs: Job[]
  config?: Partial<typeof NOTIFICATION_CONFIG>
  post?: PostMessage
  given?: GivenServices
}

/** Jobs of the loop with the real sender. Only the call to Telegram is a fake that records the texts. */
function createNotifyingCase({ jobs, config = {}, post, given = {} }: NotifyingCase) {
  const db = openTestDatabase({ jobs })
  const { services, logEntries } = createJobServices({
    qbittorrent: { getTorrent: () => Promise.resolve(createListedTorrent()) },
    ...given,
    sonarr: { getSeriesDetails: () => Promise.resolve(SERIES_TITLE), getEpisodes: () => Promise.resolve(SEASON_TWO), ...given.sonarr },
  })
  const sent: { chatId: string; text: string }[] = []
  const sender = createNotificationSender({
    db,
    getConfig: () => ({ ...NOTIFICATION_CONFIG, ...config }),
    getClients: () => services,
    log: services.log,
    secrets: [...services.secrets, BOT_TOKEN],
    now: services.now,
    post:
      post ??
      ((message) => {
        sent.push({ chatId: message.chatId, text: message.text })
        return Promise.resolve()
      }),
  })
  services.sendNotification = sender.send
  return { db, services, sender, sent, logEntries }
}

const SEASON_PACK_JOB = { id: 4, state: 'downloading' as const, episodeIds: SEASON_TWO.map((episode) => episode.id) }

test('a season pack sends one message with the range of its episodes, the release name and the link', async () => {
  const { db, services, sender, sent } = createNotifyingCase({ jobs: [createJob(SEASON_PACK_JOB)] })

  await advanceJobs(db, services)
  await sender.whenIdle()

  expect(sent).toEqual([
    {
      chatId: '-1001234567890',
      text: 'New content: Moonlit Harbor - S02E01-E12\nRelease: Series S02 1080p\nhttps://sync.example.test/library/series/101',
    },
  ])
})

test('the codes are the episodes that the import delivered, and not all files of the job', async () => {
  const { db, services, sender, sent } = createNotifyingCase({
    jobs: [createJob({ id: 4, state: 'downloading', episodeIds: [2001, 2002, 2003] })],
    given: {
      sonarr: {
        getEpisodesByIds: () => Promise.resolve([createEpisode(2, 1, { hasFile: true }), createEpisode(2, 2, { hasFile: true }), createEpisode(2, 3)]),
      },
    },
  })

  await advanceJobs(db, services)
  await sender.whenIdle()

  expect(sent.map(({ text }) => text.split('\n')[0])).toEqual(['New content: Moonlit Harbor - S02E01-E02'])
})

test('a movie sends the word movie, and its link opens the detail page of the movie', async () => {
  const filesInOrder = [null, MOVIE_FILE]
  const { db, services, sender, sent } = createNotifyingCase({
    jobs: [createJob(MOVIE_JOB_FIELDS)],
    given: {
      radarr: {
        sendImportCheck: () => Promise.resolve(ACCEPTED_CHECK),
        runCommand: () => Promise.resolve({ id: 1, status: 'completed' }),
        getMovieFile: () => Promise.resolve(filesInOrder.shift() ?? null),
        getMovie: () => Promise.resolve(MOVIE_WITH_FILE),
      },
    },
  })

  await advanceJobs(db, services)
  await sender.whenIdle()

  expect(sent.map(({ text }) => text)).toEqual([
    'New content: Quiet Orbit - movie\nRelease: Series S02 1080p\nhttps://sync.example.test/library/movies/707',
  ])
})

test('a replacement says that the file was replaced, also for a download that the owner started by hand', async () => {
  let readCount = 0
  const { db, services, sender, sent } = createNotifyingCase({
    jobs: [createJob({ id: 4, state: 'downloading', episodeIds: [2003], origin: 'owner', isReplacement: true })],
    given: {
      sonarr: {
        getEpisodesByIds: () => Promise.resolve([createEpisode(2, 3, { hasFile: true, episodeFileId: 50 + readCount++ })]),
        getEpisodes: () => Promise.resolve([createEpisode(2, 3, { hasFile: true })]),
      },
    },
  })

  await advanceJobs(db, services)
  await sender.whenIdle()

  expect(sent.map(({ text }) => text)).toEqual([
    'New content: Moonlit Harbor - S02E03\nThe file was replaced.\nRelease: Series S02 1080p\nhttps://sync.example.test/library/series/101',
  ])
})

test('a job that fails sends the title, the codes, the failed step, the failure text and the release name', async () => {
  const { db, services, sender, sent } = createNotifyingCase({
    jobs: [createJob({ id: 4, state: 'downloading', episodeIds: [2003] })],
    given: { qbittorrent: { getTorrent: () => Promise.resolve(null) } },
  })

  await advanceJobs(db, services)
  await sender.whenIdle()

  expect(sent.map(({ text }) => text)).toEqual([
    'Failed job: Moonlit Harbor - S02E03\nThe download failed: The torrent was removed from qBittorrent.\nRelease: Series S02 1080p\nhttps://sync.example.test/library/series/101',
  ])
})

test('the failure text in a message holds no secret of a service', async () => {
  const { db, services, sender, sent } = createNotifyingCase({
    jobs: [createJob({ id: 4, state: 'downloading', episodeIds: [2003] })],
    given: { sonarr: { sendImportCheck: () => Promise.reject(new OwnerError(`Sonarr said no to ${JACKETT_LINK}`)) } },
  })

  await advanceJobs(db, services)
  await sender.whenIdle()

  expect(sent[0]!.text).toContain('The import failed: Sonarr said no to http://jackett:9117/dl/exampletracker/?jackett_apikey=[secret]')
  expect(sent[0]!.text).not.toContain(JACKETT_API_KEY)
})

test('a job that fails again after a retry sends a second message', async () => {
  const { db, services, sender, sent } = createNotifyingCase({
    jobs: [createJob({ id: 4, state: 'downloading', episodeIds: [2003] })],
    given: { qbittorrent: { getTorrent: () => Promise.resolve(null) } },
  })

  await advanceJobs(db, services)
  await retryJob(db, services, 4)
  await advanceJobs(db, services)
  await sender.whenIdle()

  expect(sent).toHaveLength(2)
  expect(sent[1]!.text).toContain('The download failed')
})

test('a job that ends by the order of the owner is announced like every other job', async () => {
  const { db, services, sender, sent } = createNotifyingCase({
    jobs: [createJob({ id: 4, state: 'downloading', episodeIds: [2003], origin: 'owner' })],
  })

  await advanceJobs(db, services)
  await sender.whenIdle()

  expect(sent).toHaveLength(1)
})

test('a kind that is off sends nothing, and the other kind still sends', async () => {
  const jobs = [createJob({ id: 4, state: 'downloading', episodeIds: [2003] }), createJob({ id: 5, state: 'downloading', episodeIds: [2004] })]
  let isFirstTorrent = true
  const { db, services, sender, sent } = createNotifyingCase({
    jobs,
    config: { notifyNewContent: false },
    given: { qbittorrent: { getTorrent: () => Promise.resolve(isFirstTorrent ? ((isFirstTorrent = false), createListedTorrent()) : null) } },
  })

  await advanceJobs(db, services)
  await sender.whenIdle()

  expect(sent.map(({ text }) => text.split('\n')[0])).toEqual(['Failed job: Moonlit Harbor - S02E04'])
})

test('the failed jobs kind that is off sends nothing for a failed job', async () => {
  const { db, services, sender, sent } = createNotifyingCase({
    jobs: [createJob({ id: 4, state: 'downloading' })],
    config: { notifyFailedJobs: false },
    given: { qbittorrent: { getTorrent: () => Promise.resolve(null) } },
  })

  await advanceJobs(db, services)
  await sender.whenIdle()

  expect(sent).toEqual([])
})

test('with the main switch off nothing is sent, and the service keeps nothing for later', async () => {
  const post = () => Promise.reject(new Error('The call must not happen.'))
  const { db, services, sender, logEntries } = createNotifyingCase({
    jobs: [createJob({ id: 4, state: 'downloading' })],
    config: { telegramEnabled: false },
    post,
  })

  await advanceJobs(db, services)
  await sender.whenIdle()

  expect(loadLastNotificationError(db)).toBeNull()
  expect(logEntries.map(({ level }) => level)).toEqual(['info'])
})

test('a message has no link when no address is known, and uses the address of the last browser when the setting is empty', async () => {
  const withoutAddress = createNotifyingCase({ jobs: [createJob({ id: 4, state: 'downloading' })], config: { pageUrl: '' } })
  await advanceJobs(withoutAddress.db, withoutAddress.services)
  await withoutAddress.sender.whenIdle()

  const withBrowserAddress = createNotifyingCase({ jobs: [createJob({ id: 4, state: 'downloading' })], config: { pageUrl: '' } })
  savePageAddress(withBrowserAddress.db, 'http://ongoarr.example.test')
  await advanceJobs(withBrowserAddress.db, withBrowserAddress.services)
  await withBrowserAddress.sender.whenIdle()

  const withSetting = createNotifyingCase({ jobs: [createJob({ id: 4, state: 'downloading' })] })
  savePageAddress(withSetting.db, 'http://ongoarr.example.test')
  await advanceJobs(withSetting.db, withSetting.services)
  await withSetting.sender.whenIdle()

  expect(withoutAddress.sent[0]!.text).toBe('New content: Moonlit Harbor - S02E03\nRelease: Series S02 1080p')
  expect(withBrowserAddress.sent[0]!.text.split('\n').at(-1)).toBe('http://ongoarr.example.test/library/series/101')
  expect(withSetting.sent[0]!.text.split('\n').at(-1)).toBe('https://sync.example.test/library/series/101')
})

test('a message still goes out with the release name when Sonarr cannot give the title', async () => {
  const { db, services, sender, sent } = createNotifyingCase({
    jobs: [createJob({ id: 4, state: 'downloading', episodeIds: [2003] })],
    given: { sonarr: { getSeriesDetails: () => Promise.reject(new OwnerError('Sonarr cannot be reached.')) } },
  })

  await advanceJobs(db, services)
  await sender.whenIdle()

  expect(sent.map(({ text }) => text)).toEqual([
    'New content: S02E03\nRelease: Series S02 1080p\nhttps://sync.example.test/library/series/101',
  ])
})

test('a call that fails goes to the log and is stored without the token, and a later success clears it', async () => {
  let isFailing = true
  const post: PostMessage = ({ token }) =>
    isFailing
      ? Promise.reject(new Error(`fetch failed for https://api.telegram.org/bot${token}/sendMessage`))
      : Promise.resolve()
  const { db, services, sender, logEntries } = createNotifyingCase({
    jobs: [createJob({ id: 4, state: 'downloading', episodeIds: [2003] }), createJob({ id: 5, state: 'downloading', episodeIds: [2004] })],
    post,
  })
  const runOne = async () => {
    await advanceJobs(db, services)
    await sender.whenIdle()
  }

  await runOne()

  expect(loadJobs(db).map((job) => job.state)).toEqual(['imported', 'imported'])
  const stored = loadLastNotificationError(db)!
  expect(stored.at).toBe('2026-10-13T08:00:00+00:00')
  expect(stored.text).toContain('fetch failed for https://api.telegram.org/bot[secret]/sendMessage')
  expect(JSON.stringify([stored, logEntries])).not.toContain(BOT_TOKEN)
  expect(logEntries.filter(({ level }) => level === 'error')).toHaveLength(2)

  isFailing = false
  services.sendNotification({ kind: 'newContent', item: { kind: 'series', id: 101 }, episodeIds: [2003], codes: [], isReplacement: false, releaseName: null })
  await sender.whenIdle()

  expect(loadLastNotificationError(db)).toBeNull()
})

test('a slow call does not hold up the next job, and the messages go out in the order of the jobs', async () => {
  const sent: string[] = []
  const releases: (() => void)[] = []
  const post: PostMessage = ({ text }) =>
    new Promise((resolve) => {
      releases.push(() => {
        sent.push(text.split('\n')[0]!)
        resolve()
      })
    })
  const { db, services, sender } = createNotifyingCase({
    jobs: [createJob({ id: 4, state: 'downloading', episodeIds: [2003] }), createJob({ id: 5, state: 'downloading', episodeIds: [2004] })],
    post,
  })

  await advanceJobs(db, services)

  expect(loadJobs(db).map((job) => job.state)).toEqual(['imported', 'imported'])
  expect(sent).toEqual([])
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(releases).toHaveLength(1)
  releases[0]!()
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(releases).toHaveLength(2)
  releases[1]!()
  await sender.whenIdle()
  expect(sent).toEqual(['New content: Moonlit Harbor - S02E03', 'New content: Moonlit Harbor - S02E04'])
})

const MOONLIT_NAME = 'Лунная гавань / Moonlit Harbor'
const OTHER_SHOW_NAME = 'Другое шоу / Other Show'
const FIRST_FEED_ROW = 640001

function createSeriesRow(topicNumber: number, name = MOONLIT_NAME, seasonNumber = 2): ReleaseRow {
  return {
    provider: 'rutracker',
    title: `${name} / Сезон: ${seasonNumber} / Серии: 1-3 из 8 [2020, драма, WEB-DL 1080p] Sub (Rus, Eng)`,
    topicUrl: `https://rutracker.org/forum/viewtopic.php?t=${topicNumber}`,
    topicKey: `rutracker:${topicNumber}`,
    downloadUrl: `https://rutracker.org/forum/dl.php?t=${topicNumber}`,
    seeders: 10,
    size: 4325462000,
    category: 1106,
    forumId: 1106,
    infoHash: null,
  }
}

function createMovieRow(topicNumber: number, resolution: number): ReleaseRow {
  return {
    provider: 'kinozal',
    title: `Тихая орбита / Quiet Orbit / 2026 / СТ / WEB-DL (${resolution}p)`,
    topicUrl: `https://kinozal.tv/details.php?id=${topicNumber}`,
    topicKey: `kinozal:${topicNumber}`,
    downloadUrl: `https://kinozal.tv/download.php?id=${topicNumber}`,
    seeders: 10,
    size: 4325462000,
    category: null,
    forumId: null,
    infoHash: String(topicNumber).padEnd(40, '0'),
  }
}

/** The series 101 is stalled, because an episode of it aired five days ago and has no file. The series 102 is not. */
const CANDIDATE_EPISODES: Record<number, Episode[]> = {
  101: [1, 2, 3, 4].map((number) => createEpisode(2, number, { hasFile: true })).concat(createEpisode(2, 5, { airDateUtc: '2026-10-08T15:00:00Z' })),
  102: [1, 2, 3].map((number) => createEpisode(1, number, { hasFile: true })),
}
const CANDIDATE_TITLES: Record<number, string> = { 101: 'Moonlit Harbor', 102: 'Other Show' }
function createCandidateSonarr(episodes = CANDIDATE_EPISODES): GivenServices['sonarr'] {
  return {
  getSeries: () =>
    Promise.resolve(
      [101, 102].map((id) => ({
        id,
        title: CANDIDATE_TITLES[id]!,
        status: 'continuing',
        seasons: [{ seasonNumber: id === 101 ? 2 : 1, monitored: true }],
      })),
    ),
  getEpisodes: (seriesId) => Promise.resolve(episodes[seriesId] ?? []),
  getEpisodeFiles: () => Promise.resolve([]),
  getSeriesDetails: (seriesId) =>
    Promise.resolve({ title: CANDIDATE_TITLES[seriesId] ?? 'Unknown', alternateTitles: [], genres: [], year: 2020, tvdbId: null }),
  }
}
const QUIET_ORBIT: Movie = {
  id: 707,
  title: 'Quiet Orbit',
  tmdbId: 9001,
  imdbId: null,
  year: 2026,
  status: 'released',
  isMonitored: true,
  file: null,
  alternateTitles: ['Тихая орбита'],
  overview: null,
  addedAt: null,
  digitalRelease: null,
}
const CANDIDATES_ON = { notifyNewCandidates: true }

function createCandidateProvider(parts: { feed?: ReleaseRow[]; searchTitle?: Provider['searchTitle'] }): Provider {
  return {
    name: 'rutracker',
    capabilities: ['titleSearch', 'torrentDownload', 'forumFeed'],
    forumIds: [1106],
    searchTitle: parts.searchTitle ?? (() => Promise.resolve([])),
    readForumFeed: () => Promise.resolve(parts.feed ?? []),
    getTorrent: () => Promise.reject(new OwnerError('The case reads no torrent.')),
  }
}

function createMovieProvider(searchTitle: Provider['searchTitle']): Provider {
  return {
    name: 'kinozal',
    capabilities: ['titleSearch', 'torrentDownload'],
    searchTitle,
    getTorrent: () => Promise.reject(new OwnerError('The case reads no torrent.')),
  }
}

type CandidateRoundCase = {
  provider: Provider
  config?: Partial<typeof NOTIFICATION_CONFIG>
  releaseSearches?: DailySearches & NyaaReads & MovieReads
  sonarr?: GivenServices['sonarr']
}

/**
 * One round of the loop with the real sender. Only the call to Telegram is a fake that records the texts. Each call is a
 * new start of the service, with its own clock and its own sender, on the same database.
 */
async function runCandidateRound(db: Db, { provider, config = {}, releaseSearches, sonarr = createCandidateSonarr() }: CandidateRoundCase) {
  const clock = createClock(1)
  const { services, logEntries } = createLoopServices(clock, {
    sonarr,
    radarr: { getMovies: () => Promise.resolve([QUIET_ORBIT]), getMovie: () => Promise.resolve(QUIET_ORBIT) },
    providers: createProviderRegistry([provider], failTheCase),
  })
  const sent: string[] = []
  const sender = createNotificationSender({
    db,
    getConfig: () => ({ ...NOTIFICATION_CONFIG, ...config }),
    getClients: () => services,
    log: services.log,
    secrets: [...services.secrets, BOT_TOKEN],
    now: services.now,
    post: (message) => {
      sent.push(message.text)
      return Promise.resolve()
    },
  })
  services.sendNotification = sender.send
  const searches =
    releaseSearches ??
    createReleaseSearches({
      providers: services.providers.providers,
      now: clock.now,
      secrets: [],
      firstId: 1,
      wait: () => new Promise(() => {}),
      writeWarning: failTheCase,
    })
  await runLoopUntilEndOfCase(db, services, 60, searches, () => ({ ...NOTIFICATION_CONFIG, ...config }))
  /** Waits for a search that was started in the round, and for the messages that it caused. */
  const settle = async () => {
    await Bun.sleep(0)
    await sender.whenIdle()
  }
  await settle()
  return { sent, settle, logEntries }
}

const MOONLIT_LINK = 'https://sync.example.test/library/series/101'

test('a round sends one message for the candidates of a series from the forum feed and from the daily search', async () => {
  const db = openTestDatabase({ followedSeriesIds: [101] })
  // The search finds one row again that the feed gave, and one row that is new.
  const provider = createCandidateProvider({
    feed: [createSeriesRow(640001), createSeriesRow(640002)],
    searchTitle: () => Promise.resolve([createSeriesRow(640002), createSeriesRow(640003)]),
  })

  const { sent } = await runCandidateRound(db, { provider, config: CANDIDATES_ON })

  expect(sent).toEqual([`Moonlit Harbor\nNew candidates: 3\n${MOONLIT_LINK}`])
})

test('a movie sends the title, the word movie and the link of its detail page', async () => {
  const db = openTestDatabase()
  saveMovieFollowing(db, 707, '2026-10-01T00:00:00+00:00')
  const provider = createMovieProvider(() => Promise.resolve([createMovieRow(990001, 720), createMovieRow(990002, 1080)]))

  const { sent } = await runCandidateRound(db, { provider, config: CANDIDATES_ON })

  expect(sent).toEqual(['Quiet Orbit - movie\nNew candidates: 2\nhttps://sync.example.test/library/movies/707'])
})

test('with the names switch on, the message names the first three candidates, the best first, and counts the rest', async () => {
  const db = openTestDatabase()
  saveMovieFollowing(db, 707, '2026-10-01T00:00:00+00:00')
  const provider = createMovieProvider(() =>
    Promise.resolve([720, 2160, 480, 1080, 576].map((resolution, index) => createMovieRow(990001 + index, resolution))),
  )

  const { sent } = await runCandidateRound(db, { provider, config: { ...CANDIDATES_ON, notifyCandidateNames: true } })

  expect(sent).toEqual([
    [
      'Quiet Orbit - movie',
      'New candidates: 5',
      '- Тихая орбита / Quiet Orbit / 2026 / СТ / WEB-DL (2160p)',
      '- Тихая орбита / Quiet Orbit / 2026 / СТ / WEB-DL (1080p)',
      '- Тихая орбита / Quiet Orbit / 2026 / СТ / WEB-DL (720p)',
      'and 2 more',
      'https://sync.example.test/library/movies/707',
    ].join('\n'),
  ])
})

test('one new candidate sends its name without a count of the rest', async () => {
  const db = openTestDatabase({ followedSeriesIds: [101] })
  const provider = createCandidateProvider({ feed: [createSeriesRow(FIRST_FEED_ROW)] })

  const { sent } = await runCandidateRound(db, { provider, config: { ...CANDIDATES_ON, notifyCandidateNames: true } })

  expect(sent).toEqual([`Moonlit Harbor\nNew candidate: 1\n- ${createSeriesRow(FIRST_FEED_ROW).title}\n${MOONLIT_LINK}`])
})

test('a candidate that a later round finds again sends nothing, and a new one counts alone', async () => {
  const db = openTestDatabase({ followedSeriesIds: [101] })
  const first = createSeriesRow(640001)

  const firstRound = await runCandidateRound(db, { provider: createCandidateProvider({ feed: [first] }), config: CANDIDATES_ON })
  const secondRound = await runCandidateRound(db, { provider: createCandidateProvider({ feed: [first] }), config: CANDIDATES_ON })
  const thirdRound = await runCandidateRound(db, {
    provider: createCandidateProvider({ feed: [first, createSeriesRow(640002)] }),
    config: CANDIDATES_ON,
  })

  expect(firstRound.sent).toHaveLength(1)
  expect(secondRound.sent).toEqual([])
  expect(thirdRound.sent).toEqual([`Moonlit Harbor\nNew candidate: 1\n${MOONLIT_LINK}`])
})

test('candidates that existed before the kind was turned on send nothing', async () => {
  const db = openTestDatabase({ followedSeriesIds: [101] })
  const feed = [createSeriesRow(640001), createSeriesRow(640002)]

  const whileOff = await runCandidateRound(db, { provider: createCandidateProvider({ feed }) })
  const afterTurnOn = await runCandidateRound(db, { provider: createCandidateProvider({ feed }), config: CANDIDATES_ON })

  expect(whileOff.sent).toEqual([])
  expect(loadCandidates(db, { itemKind: 'series', itemId: 101 })).toHaveLength(2)
  expect(afterTurnOn.sent).toEqual([])
})

test('candidates of a round that began with the kind off send nothing, also when the owner turns the kind on during the round', async () => {
  const db = openTestDatabase({ followedSeriesIds: [101] })
  const config = { notifyNewCandidates: false }
  const provider = createCandidateProvider({
    feed: [createSeriesRow(640001)],
    searchTitle: () => {
      config.notifyNewCandidates = true
      return Promise.resolve([createSeriesRow(640002)])
    },
  })

  const round = await runCandidateRound(db, { provider, config })

  expect(round.sent).toEqual([])
  expect(loadCandidates(db, { itemKind: 'series', itemId: 101 })).toHaveLength(2)
})

test('a dismissed release sends nothing', async () => {
  const db = openTestDatabase({ followedSeriesIds: [101] })
  const provider = createCandidateProvider({ feed: [createSeriesRow(640001)] })
  const firstRound = await runCandidateRound(db, { provider })
  dismissCandidate(db, loadCandidates(db, { itemKind: 'series', itemId: 101 })[0]!.id)

  const secondRound = await runCandidateRound(db, { provider, config: CANDIDATES_ON })

  expect(firstRound.sent).toEqual([])
  expect(secondRound.sent).toEqual([])
  expect(loadCandidates(db, { itemKind: 'series', itemId: 101 })).toEqual([])
})

test('a daily search that ends after the round sends its message when it has saved its rows, and another series does not wait', async () => {
  const db = openTestDatabase({ followedSeriesIds: [101, 102] })
  const { promise: rows, resolve: giveRows } = Promise.withResolvers<ReleaseRow[]>()
  const provider = createCandidateProvider({
    feed: [createSeriesRow(640001), createSeriesRow(650001, OTHER_SHOW_NAME, 1)],
    searchTitle: () => rows,
  })

  const round = await runCandidateRound(db, { provider, config: CANDIDATES_ON })

  expect(round.sent).toEqual(['Other Show\nNew candidate: 1\nhttps://sync.example.test/library/series/102'])
  giveRows([createSeriesRow(640002)])
  await round.settle()
  expect(round.sent).toEqual([
    'Other Show\nNew candidate: 1\nhttps://sync.example.test/library/series/102',
    `Moonlit Harbor\nNew candidates: 2\n${MOONLIT_LINK}`,
  ])
})

test('a message leaves out a candidate that the owner dismissed while the search still ran', async () => {
  const db = openTestDatabase({ followedSeriesIds: [101] })
  const { promise: rows, resolve: giveRows } = Promise.withResolvers<ReleaseRow[]>()
  const provider = createCandidateProvider({ feed: [createSeriesRow(640001)], searchTitle: () => rows })
  const round = await runCandidateRound(db, { provider, config: CANDIDATES_ON })

  dismissCandidate(db, loadCandidates(db, { itemKind: 'series', itemId: 101 })[0]!.id)
  giveRows([createSeriesRow(640002)])
  await round.settle()

  expect(round.sent).toEqual([`Moonlit Harbor\nNew candidate: 1\n${MOONLIT_LINK}`])
})

test('a message sends nothing when the owner dismissed every new candidate before the search ended', async () => {
  const db = openTestDatabase({ followedSeriesIds: [101] })
  const { promise: rows, resolve: giveRows } = Promise.withResolvers<ReleaseRow[]>()
  const provider = createCandidateProvider({ feed: [createSeriesRow(640001)], searchTitle: () => rows })
  const round = await runCandidateRound(db, { provider, config: CANDIDATES_ON })

  dismissCandidate(db, loadCandidates(db, { itemKind: 'series', itemId: 101 })[0]!.id)
  giveRows([])
  await round.settle()

  expect(round.sent).toEqual([])
})

/** A real search fails only in a way that a case cannot provoke, so this search service reports the failure itself. */
const FAILING_SEARCHES = {
  ...NO_SEARCHES,
  start: () => 1,
  addFinishedListener: (_searchNumber: number, _listener: unknown, onFailed?: () => void) => onFailed?.(),
}

test('a daily search that fails does not lose the candidates that the feed found in the same round', async () => {
  const db = openTestDatabase({ followedSeriesIds: [101] })
  const provider = createCandidateProvider({ feed: [createSeriesRow(640001), createSeriesRow(640002)] })

  const { sent } = await runCandidateRound(db, { provider, config: CANDIDATES_ON, releaseSearches: FAILING_SEARCHES })

  expect(sent).toEqual([`Moonlit Harbor\nNew candidates: 2\n${MOONLIT_LINK}`])
})

test('a daily read of a movie that fails sends nothing and is not marked as the first read that is done', async () => {
  const db = openTestDatabase()
  saveMovieFollowing(db, 707, '2026-10-01T00:00:00+00:00')
  const provider = createMovieProvider(() => Promise.resolve([createMovieRow(990001, 1080)]))

  const { sent } = await runCandidateRound(db, { provider, config: CANDIDATES_ON, releaseSearches: FAILING_SEARCHES })

  expect(sent).toEqual([])
  expect(loadFollowedMovies(db)[0]).toMatchObject({ movieId: 707, isFirstReadDone: false })
})

test('a search that the owner skips stores its candidates and sends nothing', async () => {
  const db = openTestDatabase({ followedSeriesIds: [101] })
  const provider = createCandidateProvider({
    searchTitle: () => Promise.resolve([createSeriesRow(640001), createSeriesRow(640002)]),
  })
  const { services } = createServices({
    sonarr: createCandidateSonarr(),
    providers: createProviderRegistry([provider], failTheCase),
    wait: () => new Promise(() => {}),
  })
  const sent: string[] = []
  const sender = createNotificationSender({
    db,
    getConfig: () => ({ ...NOTIFICATION_CONFIG, ...CANDIDATES_ON }),
    getClients: () => services,
    log: services.log,
    secrets: [BOT_TOKEN],
    now: services.now,
    post: (message) => {
      sent.push(message.text)
      return Promise.resolve()
    },
  })
  services.sendNotification = sender.send
  const app = createApp({
    db,
    services,
    checkIntervalMinutes: 15,
    releaseSearches: createServiceReleaseSearches(db, services),
  })
  const postJson = (path: string, body: unknown) =>
    app.request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const started = await postJson('/api/search', { seriesId: 101, seasonNumber: 2, isFresh: false })
  const { searchNumber } = (await started.json()) as { searchNumber: number }
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const progress = (await (await app.request(`/api/search/${searchNumber}`)).json()) as { result: unknown }
    if (progress.result !== null) break
    await Bun.sleep(0)
  }

  await postJson('/api/candidates/search', { searchNumber, isFromAddSearch: false })
  await sender.whenIdle()

  expect(loadCandidates(db, { itemKind: 'series', itemId: 101 })).toHaveLength(2)
  expect(sent).toEqual([])
})

const STALLED_ON = { notifyStalledSeries: true }
const STALLED_TEXT = `Stalled series: Moonlit Harbor\nThe series is stalled: an episode that aired more than three days ago is missing, and the series has no sources.\nMissing: S02E05\n${MOONLIT_LINK}`
const NO_PROVIDER_ROWS = createCandidateProvider({})
/** The missing episode of the series 101 has a file, so the series is not stalled. */
const RECOVERED_EPISODES = { ...CANDIDATE_EPISODES, 101: CANDIDATE_EPISODES[101]!.map((episode) => ({ ...episode, hasFile: true })) }

function loadWasStalled(db: Db, seriesId: number) {
  return loadFollowedSeries(db).find((following) => following.seriesId === seriesId)?.wasStalled
}

test('a series that changed from not stalled to stalled sends one message and stores the fact', async () => {
  const db = openTestDatabase({ followedSeriesIds: [101, 102] })
  saveSeriesStalled(db, 101, false)
  saveSeriesStalled(db, 102, false)

  const { sent } = await runCandidateRound(db, { provider: NO_PROVIDER_ROWS, config: STALLED_ON })

  expect(sent).toEqual([STALLED_TEXT])
  expect([loadWasStalled(db, 101), loadWasStalled(db, 102)]).toEqual([true, false])
})

test('a series that stays stalled sends nothing in the next rounds', async () => {
  const db = openTestDatabase({ followedSeriesIds: [101] })
  saveSeriesStalled(db, 101, false)

  const first = await runCandidateRound(db, { provider: NO_PROVIDER_ROWS, config: STALLED_ON })
  const second = await runCandidateRound(db, { provider: NO_PROVIDER_ROWS, config: STALLED_ON })
  const third = await runCandidateRound(db, { provider: NO_PROVIDER_ROWS, config: STALLED_ON })

  expect(first.sent).toEqual([STALLED_TEXT])
  expect(second.sent).toEqual([])
  expect(third.sent).toEqual([])
})

test('a series that recovered and became stalled again sends a second message', async () => {
  const db = openTestDatabase({ followedSeriesIds: [101] })
  saveSeriesStalled(db, 101, true)

  const recovered = await runCandidateRound(db, { provider: NO_PROVIDER_ROWS, config: STALLED_ON, sonarr: createCandidateSonarr(RECOVERED_EPISODES) })
  const stalledAgain = await runCandidateRound(db, { provider: NO_PROVIDER_ROWS, config: STALLED_ON })

  expect(recovered.sent).toEqual([])
  expect(loadWasStalled(db, 101)).toBe(true)
  expect(stalledAgain.sent).toEqual([STALLED_TEXT])
})

test('the kind that is turned on while a series is stalled sends nothing for that series', async () => {
  const db = openTestDatabase({ followedSeriesIds: [101] })
  saveSeriesStalled(db, 101, false)

  const whileOff = await runCandidateRound(db, { provider: NO_PROVIDER_ROWS })
  const afterTurnOn = await runCandidateRound(db, { provider: NO_PROVIDER_ROWS, config: STALLED_ON })

  expect(whileOff.sent).toEqual([])
  expect(loadWasStalled(db, 101)).toBe(true)
  expect(afterTurnOn.sent).toEqual([])
})

test('the first round of a series without a stored fact stores the fact and sends nothing', async () => {
  const db = openTestDatabase({ followedSeriesIds: [101, 102] })
  expect(loadWasStalled(db, 101)).toBeNull()

  const { sent } = await runCandidateRound(db, { provider: NO_PROVIDER_ROWS, config: STALLED_ON })

  expect(sent).toEqual([])
  expect([loadWasStalled(db, 101), loadWasStalled(db, 102)]).toEqual([true, false])
})

test('a read that fails keeps the stored fact and sends nothing, and the other series continue', async () => {
  const db = openTestDatabase({ followedSeriesIds: [101, 102] })
  saveSeriesStalled(db, 101, false)
  saveSeriesStalled(db, 102, true)
  const sonarr = {
    ...createCandidateSonarr(),
    getEpisodes: (seriesId: number) =>
      seriesId === 101 ? Promise.reject(new OwnerError('Sonarr cannot be reached.')) : Promise.resolve(CANDIDATE_EPISODES[seriesId] ?? []),
  }

  const { sent, logEntries } = await runCandidateRound(db, { provider: NO_PROVIDER_ROWS, config: STALLED_ON, sonarr })

  expect(sent).toEqual([])
  expect([loadWasStalled(db, 101), loadWasStalled(db, 102)]).toEqual([false, false])
  expect(logEntries.filter(({ message }) => message.startsWith('The stalled state of the series 101'))).toHaveLength(1)
})
