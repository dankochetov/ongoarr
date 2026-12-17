import { Database } from 'bun:sqlite'
import { afterEach, expect, test } from 'bun:test'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { eq } from 'drizzle-orm'
import { createTwoSeasons } from '../shared/episodes.fixture'
import {
  applyMigrations,
  followMonitoredMoviesOnFirstStart,
  loadFollowedMovieIds,
  loadFollowedSeriesIds,
  loadSources,
  loadStoredCodes,
  openDatabase,
  saveCheckedSource,
  saveEmptySubtitleLevels,
  saveJobResult,
  saveMove,
  saveNewSource,
  savePausedFlag,
  saveRemoval,
  saveRetry,
  saveUnfollow,
} from './db'
import {
  createDirectory,
  openTestDatabase,
  loadJobsSortedById,
  loadSourcesSortedById,
  openMigratedDatabase,
  readFromFile,
  readRows,
  removeDirectories,
} from './db.fixture'
import type { FetchedTorrent, TorrentRequest } from './providers/provider'
import { createProviderRegistry } from './providers/registry'
import { createDatabaseFile } from './database-file.fixture'
import { runRound, runSourceCheckByHand } from './rounds'
import { jobs, settings, storedCodes } from './schema'
import { createServices, failTheCase } from './services.fixture'
import type { SonarrClient } from './sonarr'
import { createNewSource, createSource } from './sources.fixture'

afterEach(removeDirectories)

test('a pause and a resume store the paused flag of one source and change nothing else', () => {
  const db = openMigratedDatabase(createDatabaseFile(createDirectory()))
  const sourcesBefore = loadSourcesSortedById(db)
  const jobsBefore = loadJobsSortedById(db)

  savePausedFlag(db, 2, true)
  // A request that repeats the stored value changes nothing.
  savePausedFlag(db, 2, true)

  const [first, second, third] = sourcesBefore
  expect(loadSourcesSortedById(db)).toEqual([first!, { ...second!, isPaused: true }, third!])
  expect(loadJobsSortedById(db)).toEqual(jobsBefore)

  savePausedFlag(db, 2, false)

  expect(loadSourcesSortedById(db)).toEqual(sourcesBefore)
  expect(() => savePausedFlag(db, 999, true)).toThrow('No source has the id 999. Reload the page and try again.')
  expect(loadSourcesSortedById(db)).toEqual(sourcesBefore)
})

test('a move stores the swapped ranks of the two sources, and a refused move stores nothing', () => {
  const db = openMigratedDatabase(createDatabaseFile(createDirectory()))
  const loadRanks = () => loadSourcesSortedById(db).map(({ id, seriesId, rank }) => [id, seriesId, rank])
  expect(loadRanks()).toEqual([
    [1, 101, 1],
    [2, 101, 2],
    [3, 202, 1],
  ])

  saveMove(db, 2, 'up')

  const ranksAfterTheMove = [
    [1, 101, 2],
    [2, 101, 1],
    [3, 202, 1],
  ]
  expect(loadRanks()).toEqual(ranksAfterTheMove)
  expect(() => saveMove(db, 2, 'up')).toThrow('This source is already at the end of the list.')
  expect(() => saveMove(db, 3, 'down')).toThrow('This source is already at the end of the list.')
  expect(loadRanks()).toEqual(ranksAfterTheMove)
})

const STORED_CODE = { seasonNumber: 1, firstSeenAt: '2026-03-01T18:30:00+00:00', isSeenWhenStored: false }

test('a removal deletes the source with its stored data and closes the gap in the ranks, and its jobs stay', () => {
  const db = openMigratedDatabase(createDatabaseFile(createDirectory()))
  const codes = [
    { ...STORED_CODE, sourceId: 1, episodeNumber: 9, isFailed: true },
    { ...STORED_CODE, sourceId: 1, episodeNumber: 10, isFailed: false },
    { ...STORED_CODE, sourceId: 2, episodeNumber: 9, isFailed: false },
  ]
  db.insert(storedCodes).values(codes).run()
  const [, secondSource, thirdSource] = loadSourcesSortedById(db)
  const jobsBefore = loadJobsSortedById(db)

  saveRemoval(db, (source) => source.id === 1)

  expect(loadSourcesSortedById(db)).toEqual([{ ...secondSource!, rank: 1 }, thirdSource!])
  expect(db.select().from(storedCodes).all()).toEqual([codes[2]!])
  // The jobs 1 and 2 belonged to the removed source. Job 2 still downloads.
  expect(loadJobsSortedById(db)).toEqual([
    { ...jobsBefore[0]!, sourceId: null, siteName: 'exampletracker' },
    { ...jobsBefore[1]!, sourceId: null, siteName: 'exampletracker', state: 'downloading' },
    ...jobsBefore.slice(2),
  ])
})

test('the removal of the last source keeps the followed series, and its jobs stay', () => {
  const db = openMigratedDatabase(createDatabaseFile(createDirectory()))
  const getJobSources = () => loadJobsSortedById(db).map((job) => [job.id, job.sourceId, job.siteName])

  saveRemoval(db, (source) => source.id === 3)

  expect(loadFollowedSeriesIds(db)).toEqual([101, 202])
  expect(loadSourcesSortedById(db).map(({ id, seriesId, rank }) => [id, seriesId, rank])).toEqual([
    [1, 101, 1],
    [2, 101, 2],
  ])
  expect(getJobSources()).toEqual([
    [1, 1, 'exampletracker'],
    [2, 1, 'exampletracker'],
    [3, null, 'files'],
    [4, 2, 'othertracker'],
    [5, null, null],
    [6, null, null],
  ])
})

test('an unfollow removes the followed series and its sources, and its jobs stay', () => {
  const db = openMigratedDatabase(createDatabaseFile(createDirectory()))
  const jobsBefore = loadJobsSortedById(db)

  saveUnfollow(db, 101)

  expect(loadFollowedSeriesIds(db)).toEqual([202])
  expect(loadSources(db).map((source) => source.seriesId)).toEqual([202])
  saveUnfollow(db, 202)
  expect(loadFollowedSeriesIds(db)).toEqual([])
  expect(loadSources(db)).toEqual([])
  // The jobs of the removed sources lose the source id and keep the site name.
  const withoutSource = (job: (typeof jobsBefore)[number]) => ({ ...job, sourceId: null })
  expect(loadJobsSortedById(db)).toEqual(jobsBefore.map(withoutSource))
})

test('the removal of a source and the unfollow of a series that are gone already write nothing', () => {
  const path = createDatabaseFile(createDirectory())
  const db = openMigratedDatabase(path)
  const bytesBefore = readFileSync(path)

  saveRemoval(db, (source) => source.id === 999)
  saveUnfollow(db, 303)

  expect(readFileSync(path).equals(bytesBefore)).toBe(true)
})

const FAILED_RESULT = {
  state: 'failed' as const,
  message: 'The torrent was removed from qBittorrent.',
  failedStep: 'download' as const,
  updatedAt: '2026-10-13T08:00:00+00:00',
}

test('a job of a source that ends as failed gives the failed mark to the stored codes that it covers', () => {
  const db = openMigratedDatabase(createDatabaseFile(createDirectory()))
  const codes = [8, 9, 10].map((episodeNumber) => ({ ...STORED_CODE, sourceId: 1, episodeNumber, isFailed: false }))
  const codeOfOtherSource = { ...STORED_CODE, sourceId: 2, episodeNumber: 9, isFailed: false }
  db.insert(storedCodes).values([...codes, codeOfOtherSource]).run()

  // Job 2 belongs to source 1 and covers S01E09 and S01E10.
  saveJobResult(db, 2, FAILED_RESULT)

  expect(loadJobsSortedById(db)[1]).toMatchObject({ id: 2, ...FAILED_RESULT })
  expect(db.select().from(storedCodes).all()).toEqual([
    codes[0]!,
    { ...codes[1]!, isFailed: true },
    { ...codes[2]!, isFailed: true },
    codeOfOtherSource,
  ])
})

test('an imported job and a failed job without a source set no failed mark', () => {
  const db = openMigratedDatabase(createDatabaseFile(createDirectory()))
  const codes = [9, 11].map((episodeNumber) => ({ ...STORED_CODE, sourceId: 1, episodeNumber, isFailed: false }))
  db.insert(storedCodes).values(codes).run()

  saveJobResult(db, 2, {
    ...FAILED_RESULT,
    state: 'imported',
    message: 'Imported S01E09, S01E10.',
    failedStep: null,
  })
  // Job 5 covers S01E11 and has no source.
  saveJobResult(db, 5, FAILED_RESULT)

  expect(db.select().from(storedCodes).all()).toEqual(codes)
})

test('a retry puts a failed job back to downloading, clears its message and step, marks it as retried by the owner, and changes nothing else', () => {
  const db = openMigratedDatabase(createDatabaseFile(createDirectory()))
  const jobsBefore = loadJobsSortedById(db)
  expect(jobsBefore[3]).toMatchObject({ id: 4, state: 'failed', failedStep: 'download' })

  saveRetry(db, 4, '2026-10-13T08:00:00+00:00')

  const retriedJob = {
    ...jobsBefore[3]!,
    state: 'downloading' as const,
    message: null,
    failedStep: null,
    isRetriedByOwner: true,
    updatedAt: '2026-10-13T08:00:00+00:00',
  }
  expect(loadJobsSortedById(db)).toEqual([...jobsBefore.slice(0, 3), retriedJob, ...jobsBefore.slice(4)])
})

test('a retry clears the list of imported episodes', () => {
  const db = openMigratedDatabase(createDatabaseFile(createDirectory()))
  db.update(jobs).set({ importedEpisodeIds: [203] }).where(eq(jobs.id, 4)).run()

  saveRetry(db, 4, '2026-10-13T08:00:00+00:00')
  expect(loadJobsSortedById(db)[3]!.importedEpisodeIds).toBeNull()
})

test('a retry keeps the failed mark of the stored codes of its source', () => {
  const db = openMigratedDatabase(createDatabaseFile(createDirectory()))
  // Job 3 belongs to source 3 and covers S02E03.
  const code = { ...STORED_CODE, sourceId: 3, seasonNumber: 2, episodeNumber: 3, isFailed: true }
  db.insert(storedCodes).values(code).run()

  saveRetry(db, 3, '2026-10-13T08:00:00+00:00')

  expect(db.select().from(storedCodes).all()).toEqual([code])
})

test('a check stores the fields of the source and replaces its stored codes with their failed marks', () => {
  const db = openMigratedDatabase(createDatabaseFile(createDirectory()))
  const oldCodes = [
    { ...STORED_CODE, sourceId: 1, episodeNumber: 9, isFailed: true },
    { ...STORED_CODE, sourceId: 2, episodeNumber: 9, isFailed: true },
  ]
  db.insert(storedCodes).values(oldCodes).run()
  const [firstSource, secondSource, thirdSource] = loadSourcesSortedById(db)
  const changedFields = {
    infoHash: 'c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00',
    name: 'Moonlit Harbor S01 1080p [new]',
    changedAt: '2026-10-13T08:00:00+00:00',
    // Season 0 is a covered season like every other season.
    seasons: [0, 1],
    areCodesRead: true,
    checkedAt: '2026-10-13T08:00:00+00:00',
    error: null,
  }
  const newCode = { ...STORED_CODE, sourceId: 1, episodeNumber: 10, isSeenWhenStored: true, isFailed: false }

  expect(saveCheckedSource(db, 1, changedFields, [newCode])).toEqual({ isStored: true, jobId: null })

  expect(loadSourcesSortedById(db)).toEqual([{ ...firstSource!, ...changedFields }, secondSource!, thirdSource!])
  expect(loadStoredCodes(db, 1)).toEqual([newCode])
  expect(loadStoredCodes(db, 2)).toEqual([oldCodes[1]!])

  // A torrent that gives no code leaves the source without stored codes.
  saveCheckedSource(db, 1, changedFields, [])

  expect(loadStoredCodes(db, 1)).toEqual([])
})

test('a failed check stores only its time and its error text, and the stored codes stay', () => {
  const db = openMigratedDatabase(createDatabaseFile(createDirectory()))
  const codes = [{ ...STORED_CODE, sourceId: 1, episodeNumber: 9, isFailed: true }]
  db.insert(storedCodes).values(codes).run()
  const [firstSource, ...otherSources] = loadSourcesSortedById(db)
  const failedFields = { checkedAt: '2026-10-13T08:00:00+00:00', error: 'Jackett did not answer with a feed.' }

  saveCheckedSource(db, 1, failedFields, null)

  expect(loadSourcesSortedById(db)).toEqual([{ ...firstSource!, ...failedFields }, ...otherSources])
  expect(loadStoredCodes(db, 1)).toEqual(codes)
})

test('a check stores nothing for a source that was removed while the check ran', () => {
  const path = createDatabaseFile(createDirectory())
  const db = openMigratedDatabase(path)
  saveRemoval(db, (source) => source.id === 1)
  const bytesBefore = readFileSync(path)
  const code = { ...STORED_CODE, sourceId: 1, episodeNumber: 9, isFailed: false }

  const result = saveCheckedSource(db, 1, { checkedAt: '2026-10-13T08:00:00+00:00', error: null }, [code])

  expect(result).toEqual({ isStored: false, jobId: null })
  expect(readFileSync(path).equals(bytesBefore)).toBe(true)
})

test('a new source with known Russian subtitles is stored directly above the first English source of its series', () => {
  const db = openTestDatabase({
    sources: [
      createSource({ id: 1, rank: 1, topicKey: 'exampletracker:1', subtitleLevel: 'knownRussian' }),
      createSource({ id: 2, rank: 2, topicKey: 'exampletracker:2', subtitleLevel: 'englishOnly' }),
    ],
  })

  saveNewSource(db, createNewSource({ subtitleLevel: 'knownRussian' }), [], null)

  expect(loadSourcesSortedById(db).map((source) => [source.id, source.rank])).toEqual([
    [1, 1],
    [2, 3],
    [3, 2],
  ])
})

test('a search row gives its subtitle level only to a source of its topic that has no stored level', () => {
  const db = openTestDatabase({
    sources: [
      createSource({ id: 1, rank: 1, topicKey: 'rutracker:1' }),
      createSource({ id: 2, rank: 2, topicKey: 'rutracker:2', subtitleLevel: 'englishOnly' }),
    ],
  })

  saveEmptySubtitleLevels(db, [
    { topicKey: 'rutracker:1', subtitleLevel: 'knownRussian' },
    { topicKey: 'rutracker:2', subtitleLevel: 'knownRussian' },
  ])

  expect(loadSourcesSortedById(db).map((source) => source.subtitleLevel)).toEqual(['knownRussian', 'englishOnly'])
})

test('a new source never gets the id of a removed source, so an earlier check writes nothing on it', () => {
  const db = openMigratedDatabase(createDatabaseFile(createDirectory()))
  // The source 3 has the highest id of the file.
  saveRemoval(db, (source) => source.id === 3)
  saveNewSource(db, createNewSource(), [], null)
  const sourcesAfterAdd = loadSourcesSortedById(db)

  const checkedAt = '2026-10-13T08:00:00+00:00'
  const result = saveCheckedSource(db, 3, { checkedAt, error: 'The check began before the removal.' }, [])

  expect(sourcesAfterAdd.map((source) => [source.id, source.seriesId])).toEqual([
    [1, 101],
    [2, 101],
    [4, 101],
  ])
  expect(result).toEqual({ isStored: false, jobId: null })
  expect(loadSourcesSortedById(db)).toEqual(sourcesAfterAdd)
})

/**
 * The services of a check on a real database. The case gives the titles of the series and the torrent of each topic,
 * with or without a provider. Sonarr reads no name, and qBittorrent starts every file.
 */
function createCheckServices(
  answers: Pick<SonarrClient, 'getTitles'> & { getTorrent: (request: TorrentRequest) => Promise<FetchedTorrent> },
) {
  // Every episode of both seasons is monitored and has no file, so a check that takes an episode starts a job.
  const episodes = createTwoSeasons().map((episode) => ({ ...episode, hasFile: false }))
  return createServices({
    sonarr: {
      getTitles: answers.getTitles,
      getEpisodes: () => Promise.resolve(episodes),
      parse: () => Promise.resolve(null),
    },
    // The case gives each torrent itself, so the choice between a provider and a direct download plays no role.
    providers: {
      ...createProviderRegistry([], failTheCase),
      getTorrent: (_providerName, request) => answers.getTorrent(request),
    },
    qbittorrent: { startWantedFiles: () => Promise.resolve() },
    now: () => new Date('2026-10-13T08:00:00Z'),
  })
}

test('a job that a check starts after the removal of its source has no source and keeps the site name', async () => {
  const db = openMigratedDatabase(createDatabaseFile(createDirectory()))
  const changedTorrent = {
    infoHash: 'c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00',
    name: 'Moonlit Harbor S01 1080p [new]',
    comment: '',
    files: [{ name: 'Moonlit Harbor S01 1080p/Moonlit Harbor S01E05.mkv', size: 1000 }],
  }
  const { services, logEntries } = createCheckServices({
    getTitles: () => Promise.resolve(['Moonlit Harbor']),
    getTorrent: () => {
      // The owner removes the source while its check waits for the tracker.
      saveRemoval(db, (source) => source.id === 1)
      const served = { torrentBytes: new Uint8Array(), downloadUrl: 'https://files.example/served' }
      return Promise.resolve({ ...served, torrent: changedTorrent })
    },
  })

  const results = await runSourceCheckByHand(db, services, 1)

  expect(results).toEqual([{ sourceId: 1, outcome: 'startedJob', jobId: 7 }])
  expect(loadSourcesSortedById(db).map((source) => source.id)).toEqual([2, 3])
  expect(loadJobsSortedById(db)[6]).toMatchObject({
    id: 7,
    sourceId: null,
    siteName: 'exampletracker',
    state: 'downloading',
  })
  // The check stored no change of the source, so the log names only the job.
  expect(logEntries.map((entry) => entry.message)).toEqual([
    'Job 7 downloads S01E05 from Moonlit Harbor S01 1080p [new].',
  ])
})

test('a job that a check starts for a source that stays is a job of that source', async () => {
  const db = openMigratedDatabase(createDatabaseFile(createDirectory()))
  const changedTorrent = {
    infoHash: 'c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00',
    name: 'Moonlit Harbor S01 1080p [new]',
    comment: '',
    files: [{ name: 'Moonlit Harbor S01 1080p/Moonlit Harbor S01E05.mkv', size: 1000 }],
  }
  const { services, logEntries } = createCheckServices({
    getTitles: () => Promise.resolve(['Moonlit Harbor']),
    getTorrent: () => {
      const served = { torrentBytes: new Uint8Array(), downloadUrl: 'https://files.example/served' }
      return Promise.resolve({ ...served, torrent: changedTorrent })
    },
  })

  const results = await runSourceCheckByHand(db, services, 1)

  expect(results).toEqual([{ sourceId: 1, outcome: 'startedJob', jobId: 7 }])
  expect(loadJobsSortedById(db)[6]).toMatchObject({
    id: 7,
    sourceId: 1,
    siteName: 'exampletracker',
    state: 'downloading',
  })
  // The job is stored first, and then the source with its new torrent.
  expect(logEntries.map((entry) => entry.message)).toEqual([
    'Job 7 downloads S01E05 from Moonlit Harbor S01 1080p [new].',
    'The torrent of the source 1 (https://exampletracker.org/forum/viewtopic.php?t=640001) changed to Moonlit Harbor S01 1080p [new].',
  ])
})

test('the first two rounds on a migrated database read the codes of every source and create no job', async () => {
  const db = openMigratedDatabase(createDatabaseFile(createDirectory()))
  const sourcesBefore = loadSourcesSortedById(db)
  const jobsBefore = loadJobsSortedById(db)
  // Each topic still serves the torrent with the stored info hash of its source.
  const folder = 'Moonlit Harbor S01 1080p'
  const fileNames: Record<number, string[]> = {
    1: [1, 2, 3].map((number) => `${folder}/Moonlit Harbor S01E0${number}.mkv`),
    2: ['Moonlit Harbor Specials/Moonlit Harbor S02E01.mkv'],
    3: ['Paper Lanterns.mkv'],
  }
  const { services } = createCheckServices({
    getTitles: (seriesId) => Promise.resolve([seriesId === 101 ? 'Moonlit Harbor' : 'Paper Lanterns']),
    getTorrent: ({ url, topicUrl }) => {
      const source = loadSources(db).find((item) => item.topicUrl === topicUrl && item.downloadUrl === url)!
      const files = fileNames[source.id]!.map((name) => ({ name, size: 1000 }))
      const torrent = { infoHash: source.infoHash!, name: source.name!, comment: '', files }
      return Promise.resolve({ torrent, torrentBytes: new Uint8Array(), downloadUrl: 'https://files.example/served' })
    },
  })

  await runRound(db, services)
  await runRound(db, services)

  // The jobs 3 and 4 failed before the migration, and their sources have their episodes. No check takes them.
  expect(loadJobsSortedById(db)).toEqual(jobsBefore)
  const checkedFields = {
    areCodesRead: true,
    checkedAt: '2026-10-13T08:00:00+00:00',
    downloadUrl: 'https://files.example/served',
  }
  expect(loadSourcesSortedById(db)).toEqual([
    { ...sourcesBefore[0]!, ...checkedFields },
    { ...sourcesBefore[1]!, ...checkedFields },
    { ...sourcesBefore[2]!, ...checkedFields, acceptedUnmappedPaths: ['Paper Lanterns.mkv'] },
  ])
  const readCode = { firstSeenAt: '2026-10-13T08:00:00+00:00', isSeenWhenStored: true, isFailed: false }
  expect(db.select().from(storedCodes).all()).toEqual([
    { sourceId: 1, seasonNumber: 1, episodeNumber: 1, ...readCode },
    { sourceId: 1, seasonNumber: 1, episodeNumber: 2, ...readCode },
    { sourceId: 1, seasonNumber: 1, episodeNumber: 3, ...readCode },
    { sourceId: 2, seasonNumber: 2, episodeNumber: 1, ...readCode },
  ])
})

test('the database is one file in the default journal mode after the migrations', () => {
  const path = createDatabaseFile(createDirectory())

  applyMigrations(openDatabase(path))

  expect(readdirSync(join(path, '..'))).toEqual(['ongoarr.db'])
  expect(readFromFile(path, (connection) => connection.query('pragma journal_mode').get())).toEqual({
    journal_mode: 'delete',
  })
})

test('a write waits for a lock that another process holds', async () => {
  const path = createDatabaseFile(createDirectory())
  const db = openDatabase(path)
  const lockHolder = Bun.spawn(
    [
      process.execPath,
      '-e',
      `import { Database } from 'bun:sqlite'
       const connection = new Database(${JSON.stringify(path)})
       connection.run('BEGIN IMMEDIATE')
       console.log('locked')
       await Bun.sleep(300)
       connection.run('COMMIT')`,
    ],
    { stdout: 'pipe' },
  )
  await lockHolder.stdout.getReader().read()

  db.insert(settings).values({ key: 'written_during_the_lock', value: 'yes' }).run()

  expect(await lockHolder.exited).toBe(0)
  expect(readRows(path, "select value from settings where key = 'written_during_the_lock'")).toEqual([
    { value: 'yes' },
  ])
})

test('the first start with Radarr follows each monitored movie, and a second start reads nothing and adds nothing', async () => {
  const db = openMigratedDatabase(join(createDirectory(), 'ongoarr.db'))
  const movies = [
    { id: 707, isMonitored: true },
    { id: 808, isMonitored: false },
    { id: 909, isMonitored: true },
  ]
  let readCount = 0
  const getMovies = () => {
    readCount += 1
    return Promise.resolve(movies)
  }

  await followMonitoredMoviesOnFirstStart(db, getMovies, '2026-10-13T08:00:00+00:00')
  movies.push({ id: 1001, isMonitored: true })
  await followMonitoredMoviesOnFirstStart(db, getMovies, '2026-10-14T08:00:00+00:00')

  expect(loadFollowedMovieIds(db)).toEqual([707, 909])
  expect(readCount).toBe(1)
})

test('a failed read of Radarr at the first start stores nothing, so the next start follows the movies', async () => {
  const db = openMigratedDatabase(join(createDirectory(), 'ongoarr.db'))

  const failedStart = followMonitoredMoviesOnFirstStart(db, () => Promise.reject(new Error('Radarr is down.')), 'x')
  await expect(failedStart).rejects.toThrow('Radarr is down.')
  await followMonitoredMoviesOnFirstStart(db, () => Promise.resolve([{ id: 707, isMonitored: true }]), 'x')

  expect(loadFollowedMovieIds(db)).toEqual([707])
})
