import { Database } from 'bun:sqlite'
import { afterEach, expect, test } from 'bun:test'
import { appendFileSync, cpSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  MIGRATIONS_FOLDER,
  applyMigrations,
  loadMigrationTime,
  openDatabase,
  removeSecretFromJobMessages,
  saveJob,
  saveNewSource,
} from './db'
import {
  createDirectory,
  loadJobsSortedById,
  loadSourcesSortedById,
  openMigratedDatabase,
  readFromFile,
  readRows,
  removeDirectories,
} from './db.fixture'
import { loadCandidates, saveFoundReleases } from './candidates'
import { buildJob } from './jobs'
import { advanceJobs } from './loop'
import type { ListedTorrent } from './qbittorrent'
import { followedSeries, jobs, settings, storedCodes } from './schema'
import { createServices } from './services.fixture'
import { getSiteName } from './sources'
import { createNewSource } from './sources.fixture'
import { toStoredTime } from './time'

afterEach(removeDirectories)

/** The value is invented. The rows store it in a download link, in an error text and in a job message. */
export const JACKETT_API_KEY = 'k9x2m4q8w1z7r5t3v6y0b8n4c2j1h5g3'

// The rows have the stored forms of a database at the first migration: times with '+00:00', seasons and files as
// JSON with a space after each separator, and info hashes in lower case. All data is invented.
const FIRST_STEP_ROWS = `
  insert into subscriptions values
    (1, 101, 'https://exampletracker.org/forum/viewtopic.php?t=640001', 'exampletracker:640001',
     'http://jackett:9117/dl/exampletracker/?jackett_apikey=${JACKETT_API_KEY}&path=aW52ZW50ZWQ&file=Moonlit+Harbor',
     'Moonlit Harbor S01 1080p', '0123456789abcdef0123456789abcdef01234567', '[1]',
     '2026-03-01T18:30:00+00:00', '2026-02-22T09:15:00+00:00', null, '2026-01-10T12:00:00+00:00'),
    (2, 101, 'https://othertracker.net/details.php?id=7702', 'othertracker:7702', null,
     'Moonlit Harbor Specials', '89abcdef0123456789abcdef0123456789abcdef', '[0, 2]',
     '2026-03-01T18:31:00+00:00', null,
     'The download of http://jackett:9117/dl/othertracker/?jackett_apikey=${JACKETT_API_KEY} failed.',
     '2026-02-01T08:00:00+00:00'),
    (3, 202, null, null, 'https://files.example/paper-lanterns.torrent',
     'Paper Lanterns', 'fedcba9876543210fedcba9876543210fedcba98', '[]',
     null, null, null, '2026-02-15T20:45:00+00:00');

  insert into jobs values
    (1, '0123456789abcdef0123456789abcdef01234567', 101, 'Moonlit Harbor S01 1080p',
     '[{"name": "Moonlit Harbor S01 1080p/Moonlit Harbor - 01.mkv", "code": "S01E01", "episode_ids": [5001], "release_type": "multiEpisode"}, {"name": "Moonlit Harbor S01 1080p/Moonlit Harbor - 02.mkv", "code": "S01E02", "episode_ids": [5002], "release_type": "multiEpisode"}]',
     'imported', 'Imported S01E01, S01E02.', '2026-01-10T12:00:05+00:00', '2026-01-10T12:40:00+00:00'),
    (2, '0123456789abcdef0123456789abcdef01234567', 101, 'Moonlit Harbor S01 1080p',
     '[{"name": "Moonlit Harbor S01 1080p/Moonlit Harbor - 09-10.mkv", "code": "S01E09-E10", "episode_ids": [5009, 5010], "release_type": "multiEpisode"}]',
     'downloading', null, '2026-03-01T18:30:02+00:00', '2026-03-01T18:30:02+00:00'),
    (3, 'fedcba9876543210fedcba9876543210fedcba98', 202, 'Paper Lanterns',
     '[{"name": "Paper Lanterns.mkv", "code": "S02E03", "episode_ids": [6203], "release_type": "singleEpisode"}]',
     'failed', 'The torrent was removed from qBittorrent.', '2026-02-15T20:45:10+00:00', '2026-02-16T07:00:00+00:00'),
    (4, '89abcdef0123456789abcdef0123456789abcdef', 101, 'Moonlit Harbor Specials',
     '[{"name": "Moonlit Harbor Specials/Special 01.mkv", "code": "S00E01", "episode_ids": [5101]}]',
     'failed', 'qBittorrent reports the state error.', '2026-02-01T08:00:04+00:00', '2026-02-01T08:05:00+00:00'),
    (5, '5555555555555555555555555555555555555555', 101, 'Moonlit Harbor - 11',
     '[{"name": "Moonlit Harbor - 11.mkv", "code": "S01E11", "episode_ids": [5011], "release_type": "singleEpisode"}]',
     'failed',
     'Sonarr answered 500 to manualimport: http://jackett:9117/dl/exampletracker/?jackett_apikey=${JACKETT_API_KEY}&path=aW52ZW50ZWQ is not available.',
     '2026-02-20T10:00:00+00:00', '2026-02-20T10:00:03+00:00'),
    (6, '0123456789abcdef0123456789abcdef01234567', 303, 'Moonlit Harbor S01 1080p',
     '[{"name": "Moonlit Harbor S01 1080p/Moonlit Harbor - 01.mkv", "code": "S01E01", "episode_ids": [7001]}]',
     'imported', 'Imported S01E01.', '2026-01-12T09:00:00+00:00', '2026-01-12T09:30:00+00:00');

  insert into settings values ('grabs_seen_at', '2026-03-01T18:29:30+00:00');
`

/** Applies only the first migrations to the file, so that a test can add rows before the later migrations. */
function applyFirstMigrations(path: string, count: number): void {
  const folder = join(createDirectory(), 'drizzle')
  cpSync(MIGRATIONS_FOLDER, folder, { recursive: true })
  const journalPath = join(folder, 'meta', '_journal.json')
  const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: unknown[] }
  writeFileSync(journalPath, JSON.stringify({ ...journal, entries: journal.entries.slice(0, count) }))
  applyMigrations(openDatabase(path), folder)
}

/** Creates the file ongoarr.db with the tables of the first migration and the rows of the cases. */
function createDatabaseOfFirstMigration(directory: string): string {
  const path = join(directory, 'ongoarr.db')
  applyFirstMigrations(path, 1)
  addRows(path, FIRST_STEP_ROWS)
  return path
}

/** Adds rows to a file before the later migrations run. */
function addRows(path: string, statements: string): void {
  const connection = new Database(path)
  connection.run(statements)
  connection.close()
}

function readTableNames(connection: Database): string[] {
  const tables = connection.query<{ name: string }, []>("select name from sqlite_master where type = 'table'").all()
  return tables.map(({ name }) => name).sort()
}

function readDefinitions(path: string) {
  return readFromFile(path, (connection) =>
    readTableNames(connection).map((table) => ({
      table,
      columns: connection.query(`select name, type, "notnull", dflt_value, pk from pragma_table_info('${table}')`).all(),
      indexes: connection.query(`select "unique", origin, partial from pragma_index_list('${table}')`).all(),
    })),
  )
}

function readAllTables(path: string) {
  return readFromFile(path, (connection) =>
    readTableNames(connection).map((table) => ({
      table,
      rows: connection.query(`select * from ${table} order by 1`).all(),
    })),
  )
}

/** The table in which Drizzle records the applied migrations is not a table of the service. */
function withoutMigrationRecords<Entry extends { table: string }>(entries: Entry[]): Entry[] {
  return entries.filter(({ table }) => table !== '__drizzle_migrations')
}

const NEW_FIELDS_OF_A_CONVERTED_SOURCE = {
  isPaused: false,
  priority: 1,
  numberingKind: 'automatic' as const,
  numberingSeasonNumber: null,
  startSeasonNumber: null,
  startEpisodeNumber: null,
  isNumberingConfirmed: false,
  isNumberingChosenByOwner: false,
  isNumberingUsed: false,
  needsMappingCheck: false,
  areCodesRead: false,
  acceptedUnmappedPaths: [],
  linksMadeByHand: [],
  anidbId: null,
  error: null,
  provider: null,
  forumId: null,
  subtitleLevel: null,
  isAddedByService: false,
  addedReason: null,
}

test('the migrations turn each stored topic into one source with the same stored values and no error text', () => {
  const db = openMigratedDatabase(createDatabaseOfFirstMigration(createDirectory()))

  expect(loadSourcesSortedById(db)).toEqual([
    {
      ...NEW_FIELDS_OF_A_CONVERTED_SOURCE,
      id: 1,
      seriesId: 101,
      topicUrl: 'https://exampletracker.org/forum/viewtopic.php?t=640001',
      topicKey: 'exampletracker:640001',
      downloadUrl:
        'http://jackett:9117/dl/exampletracker/?jackett_apikey=k9x2m4q8w1z7r5t3v6y0b8n4c2j1h5g3&path=aW52ZW50ZWQ&file=Moonlit+Harbor',
      name: 'Moonlit Harbor S01 1080p',
      infoHash: '0123456789abcdef0123456789abcdef01234567',
      rank: 1,
      seasons: [1],
      checkedAt: '2026-03-01T18:30:00+00:00',
      changedAt: '2026-02-22T09:15:00+00:00',
      createdAt: '2026-01-10T12:00:00+00:00',
    },
    {
      ...NEW_FIELDS_OF_A_CONVERTED_SOURCE,
      id: 2,
      seriesId: 101,
      topicUrl: 'https://othertracker.net/details.php?id=7702',
      topicKey: 'othertracker:7702',
      downloadUrl: null,
      name: 'Moonlit Harbor Specials',
      infoHash: '89abcdef0123456789abcdef0123456789abcdef',
      rank: 2,
      seasons: [0, 2],
      checkedAt: '2026-03-01T18:31:00+00:00',
      changedAt: null,
      createdAt: '2026-02-01T08:00:00+00:00',
    },
    {
      ...NEW_FIELDS_OF_A_CONVERTED_SOURCE,
      id: 3,
      seriesId: 202,
      topicUrl: null,
      topicKey: null,
      downloadUrl: 'https://files.example/paper-lanterns.torrent',
      name: 'Paper Lanterns',
      infoHash: 'fedcba9876543210fedcba9876543210fedcba98',
      rank: 1,
      seasons: [],
      checkedAt: null,
      changedAt: null,
      createdAt: '2026-02-15T20:45:00+00:00',
    },
  ])
  expect(db.select().from(storedCodes).all()).toEqual([])
})

test('the sources of one series get the ranks by creation time, and by id for equal creation times', () => {
  const path = createDatabaseOfFirstMigration(createDirectory())
  addRows(
    path,
    `insert into subscriptions (id, series_id, topic_key, created_at) values
       (4, 101, 'thirdtracker:1', '2025-12-31T23:59:59+00:00'),
       (5, 101, 'thirdtracker:2', '2026-01-10T12:00:00+00:00')`,
  )

  const db = openMigratedDatabase(path)

  const ranks = loadSourcesSortedById(db).map(({ id, seriesId, createdAt, rank }) => [id, seriesId, createdAt, rank])
  expect(ranks).toEqual([
    [1, 101, '2026-01-10T12:00:00+00:00', 2],
    [2, 101, '2026-02-01T08:00:00+00:00', 4],
    [3, 202, '2026-02-15T20:45:00+00:00', 1],
    [4, 101, '2025-12-31T23:59:59+00:00', 1],
    [5, 101, '2026-01-10T12:00:00+00:00', 3],
  ])
})

test('each job keeps its stored values', () => {
  const path = createDatabaseOfFirstMigration(createDirectory())
  const jobsBefore = readRows(path, 'select * from jobs order by id')

  const db = openMigratedDatabase(path)

  const keptColumns = 'id, info_hash, series_id, name, files, state, message, created_at, updated_at'
  expect(readRows(path, `select ${keptColumns} from jobs order by id`)).toEqual(jobsBefore)
  expect(jobsBefore).toHaveLength(6)
  const downloadingJob = loadJobsSortedById(db)[1]!
  expect(downloadingJob.state).toBe('downloading')
  expect(JSON.parse(downloadingJob.files)).toEqual([
    {
      name: 'Moonlit Harbor S01 1080p/Moonlit Harbor - 09-10.mkv',
      code: 'S01E09-E10',
      episode_ids: [5009, 5010],
      release_type: 'multiEpisode',
    },
  ])
})

test('a new job is stored after the six jobs of the file, and its row holds every value of the job', () => {
  const path = createDatabaseOfFirstMigration(createDirectory())
  const db = openMigratedDatabase(path)
  const file = { name: 'Moonlit Harbor S02 1080p/Moonlit Harbor - 03.mkv', code: 'S02E03', episodeIds: [2003] }
  const job = buildJob(
    {
      infoHash: 'c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00',
      seriesId: 101,
      name: 'Moonlit Harbor S02 1080p',
      files: [file],
      releaseType: 'singleEpisode',
      origin: 'service',
    },
    new Date('2026-10-13T08:00:00Z'),
  )

  const id = saveJob(db, job)

  expect(id).toBe(7)
  expect(readRows(path, 'select * from jobs where id = 7')).toEqual([
    {
      id: 7,
      info_hash: 'c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00',
      series_id: 101,
      movie_id: null,
      name: 'Moonlit Harbor S02 1080p',
      files:
        '[{"name":"Moonlit Harbor S02 1080p/Moonlit Harbor - 03.mkv","code":"S02E03","episode_ids":[2003],"release_type":"singleEpisode"}]',
      state: 'downloading',
      message: null,
      source_id: null,
      site_name: null,
      failed_step: null,
      is_replacement: 0,
      origin: 'service',
      is_retried_by_owner: 0,
      imported_episode_ids: null,
      subtitle_level: null,
      created_at: '2026-10-13T08:00:00+00:00',
      updated_at: '2026-10-13T08:00:00+00:00',
    },
  ])
})

test('the seventh migration keeps the series id of each job and gives it no movie, no replacement and no level', () => {
  const path = createDatabaseOfFirstMigration(createDirectory())
  const seriesIdsBefore = readRows(path, 'select id, series_id from jobs order by id')

  openMigratedDatabase(path)

  expect(readRows(path, 'select id, series_id from jobs order by id')).toEqual(seriesIdsBefore)
  expect(readRows(path, 'select distinct movie_id, is_replacement, subtitle_level from jobs')).toEqual([
    { movie_id: null, is_replacement: 0, subtitle_level: null },
  ])
})

test('after the seventh migration a job with a movie id and no series id can be stored', () => {
  const path = createDatabaseOfFirstMigration(createDirectory())
  const db = openMigratedDatabase(path)
  const file = { name: 'Quiet Orbit 2026 1080p/Quiet Orbit 2026 1080p.mkv', code: '', episodeIds: [] }
  const job = buildJob(
    {
      infoHash: 'facade00facade00facade00facade00facade00',
      seriesId: null,
      name: 'Quiet Orbit 2026 1080p',
      files: [file],
      releaseType: 'singleEpisode',
      origin: 'owner',
    },
    new Date('2026-10-13T08:00:00Z'),
  )

  const id = saveJob(db, { ...job, movieId: 707, isReplacement: true, subtitleLevel: 'englishOnly' })

  expect(readRows(path, `select series_id, movie_id, is_replacement, subtitle_level from jobs where id = ${id}`)).toEqual([
    { series_id: null, movie_id: 707, is_replacement: 1, subtitle_level: 'englishOnly' },
  ])
})

test('after the seventh migration a job with no series id and no movie id cannot be stored', () => {
  const db = openMigratedDatabase(createDatabaseOfFirstMigration(createDirectory()))
  const job = buildJob(
    { infoHash: 'facade00facade00facade00facade00facade00', seriesId: null, name: null, files: [], releaseType: 'unknown', origin: 'owner' },
    new Date('2026-10-13T08:00:00Z'),
  )

  expect(() => saveJob(db, job)).toThrow('jobs_has_item')
})

test('a job that was downloading before the migrations is advanced and imported', async () => {
  const db = openMigratedDatabase(createDatabaseOfFirstMigration(createDirectory()))
  const jobsBefore = loadJobsSortedById(db)
  expect(jobsBefore[1]!.state).toBe('downloading')
  // No test calls qBittorrent or Sonarr. These functions stand in for both. The torrent of the job is complete.
  // Sonarr accepts the file. After the command it reports a file for each episode of season 1 that it is asked for.
  const quality = { quality: { id: 3, name: 'WEBDL-1080p' }, revision: { version: 1, real: 0, isRepack: false } }
  const torrent: ListedTorrent = {
    infoHash: jobsBefore[1]!.infoHash,
    name: 'Moonlit Harbor S01 1080p',
    category: 'ongoarr',
    progress: 1,
    size: 1000,
    state: 'stalledUP',
    addedAt: null,
    seedCount: null,
    savePath: '/downloads/ongoarr',
    tracker: '',
  }
  const { services } = createServices({
    sonarr: {
      sendImportCheck: () => Promise.resolve({ quality, languages: [{ id: 8, name: 'Japanese' }] }),
      runCommand: () => Promise.resolve({ id: 1, status: 'completed' }),
      getEpisodesByIds: (episodeIds) =>
        Promise.resolve(
          episodeIds.map((id) => ({ id, seasonNumber: 1, episodeNumber: id - 5000, hasFile: true, monitored: true })),
        ),
    },
    qbittorrent: { getTorrent: () => Promise.resolve(torrent) },
    now: () => new Date('2026-10-13T08:00:00Z'),
  })

  await advanceJobs(db, services)

  const importedJob = {
    ...jobsBefore[1]!,
    state: 'imported' as const,
    message: 'Imported S01E09, S01E10.',
    importedEpisodeIds: [5009, 5010],
    updatedAt: '2026-10-13T08:00:00+00:00',
  }
  expect(loadJobsSortedById(db)).toEqual([jobsBefore[0]!, importedJob, ...jobsBefore.slice(2)])
})

test('a job gets the source with the same info hash and series id, and the site name of that source', () => {
  const db = openMigratedDatabase(createDatabaseOfFirstMigration(createDirectory()))

  const linkedJobs = loadJobsSortedById(db).map((job) => [
    job.id,
    job.infoHash,
    job.seriesId,
    job.sourceId,
    job.siteName,
  ])
  expect(linkedJobs).toEqual([
    [1, '0123456789abcdef0123456789abcdef01234567', 101, 1, 'exampletracker'],
    [2, '0123456789abcdef0123456789abcdef01234567', 101, 1, 'exampletracker'],
    [3, 'fedcba9876543210fedcba9876543210fedcba98', 202, 3, 'files'],
    [4, '89abcdef0123456789abcdef0123456789abcdef', 101, 2, 'othertracker'],
    [5, '5555555555555555555555555555555555555555', 101, null, null],
    [6, '0123456789abcdef0123456789abcdef01234567', 303, null, null],
  ])
})

test('a job of a source without a topic key gets the site name that the download link gives', () => {
  const path = createDatabaseOfFirstMigration(createDirectory())
  const downloadLinks = [
    'http://jackett:9117/dl/exampletracker/?jackett_apikey=invented&path=aW52ZW50ZWQ',
    'https://host.example/jackett/dl/other-indexer/?jackett_apikey=invented&path=aW52ZW50ZWQ',
    'http://jackett:9117/DL/exampletracker/?jackett_apikey=invented&path=aW52ZW50ZWQ',
    'HTTPS://WWW.Nyaa.Example/download/1.torrent',
    'https://site.example/dl/123/file.torrent',
    'http://192.168.1.5:8080/file.torrent?id=1',
    'magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567',
  ]
  const rows = downloadLinks.map((link, index) => {
    const id = 10 + index
    return `insert into subscriptions (id, series_id, download_url, info_hash, created_at)
              values (${id}, 404, '${link}', 'hash${id}', '2026-01-01T00:00:00+00:00');
            insert into jobs values (${id}, 'hash${id}', 404, null, '[]', 'imported', null,
              '2026-01-01T00:00:00+00:00', '2026-01-01T00:00:00+00:00');`
  })
  addRows(path, rows.join('\n'))

  const db = openMigratedDatabase(path)

  const siteNames = loadJobsSortedById(db)
    .filter((job) => job.seriesId === 404)
    .map((job) => job.siteName)
  expect(siteNames).toEqual(['exampletracker', 'other-indexer', 'jackett', 'nyaa', 'site', '192', 'link'])
})

test('a failed job gets the failed step that its message gives', () => {
  const db = openMigratedDatabase(createDatabaseOfFirstMigration(createDirectory()))

  expect(loadJobsSortedById(db).map(({ id, state, message, failedStep }) => [id, state, message, failedStep])).toEqual([
    [1, 'imported', 'Imported S01E01, S01E02.', null],
    [2, 'downloading', null, null],
    [3, 'failed', 'The torrent was removed from qBittorrent.', 'download'],
    [4, 'failed', 'qBittorrent reports the state error.', 'download'],
    [
      5,
      'failed',
      'Sonarr answered 500 to manualimport: http://jackett:9117/dl/exampletracker/?jackett_apikey=k9x2m4q8w1z7r5t3v6y0b8n4c2j1h5g3&path=aW52ZW50ZWQ is not available.',
      'import',
    ],
    [6, 'imported', 'Imported S01E01.', null],
  ])
})

test('the migrations store their time and remove the stored read time of the Sonarr history', () => {
  const db = openMigratedDatabase(createDatabaseOfFirstMigration(createDirectory()))

  const stored = new Map(db.select().from(settings).all().map(({ key, value }) => [key, value]))
  const migratedAt = stored.get('migrated_at')!
  expect(migratedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+00:00$/)
  expect(loadJobsSortedById(db).every((job) => job.createdAt < migratedAt)).toBe(true)
  expect([...stored.keys()]).toEqual(['migrated_at'])
  expect(stored.has('grabs_seen_at')).toBe(false)
})

test('the fifth migration makes each series that has a source a followed series from the time of the migration', () => {
  const timeBefore = toStoredTime(new Date())
  const db = openMigratedDatabase(createDatabaseOfFirstMigration(createDirectory()))
  const timeAfter = toStoredTime(new Date())

  const rows = db.select().from(followedSeries).orderBy(followedSeries.seriesId).all()

  // The file holds two sources of the series 101 and one source of the series 202.
  expect(rows.map(({ seriesId, searchedAt }) => [seriesId, searchedAt])).toEqual([
    [101, null],
    [202, null],
  ])
  for (const { startedAt } of rows) {
    expect(startedAt >= timeBefore && startedAt <= timeAfter).toBe(true)
  }
})

test('the step at start replaces the Jackett API key in the job messages, and a second run changes nothing', () => {
  const path = createDatabaseOfFirstMigration(createDirectory())
  const db = openMigratedDatabase(path)

  removeSecretFromJobMessages(db, JACKETT_API_KEY)

  expect(loadJobsSortedById(db).map((job) => job.message)).toEqual([
    'Imported S01E01, S01E02.',
    null,
    'The torrent was removed from qBittorrent.',
    'qBittorrent reports the state error.',
    'Sonarr answered 500 to manualimport: http://jackett:9117/dl/exampletracker/?jackett_apikey=[secret]&path=aW52ZW50ZWQ is not available.',
    'Imported S01E01.',
  ])
  const bytesAfterFirstRun = readFileSync(path)
  removeSecretFromJobMessages(db, JACKETT_API_KEY)
  expect(readFileSync(path).equals(bytesAfterFirstRun)).toBe(true)
})

test('the step at start with an empty key changes no job message', () => {
  const path = createDatabaseOfFirstMigration(createDirectory())
  const db = openMigratedDatabase(path)
  const messagesBefore = loadJobsSortedById(db).map((job) => job.message)

  removeSecretFromJobMessages(db, '')

  expect(loadJobsSortedById(db).map((job) => job.message)).toEqual(messagesBefore)
})

test('a second run of the migrations applies nothing and changes nothing', () => {
  const path = createDatabaseOfFirstMigration(createDirectory())
  expect(applyMigrations(openDatabase(path))).toBe(14)
  const bytesAfterFirstRun = readFileSync(path)

  const appliedCount = applyMigrations(openDatabase(path))

  expect(appliedCount).toBe(0)
  expect(readFileSync(path).equals(bytesAfterFirstRun)).toBe(true)
})

test('a start without a database file creates the tables and columns of a migrated database, and no rows', () => {
  const newPath = join(createDirectory(), 'ongoarr.db')
  const existingPath = createDatabaseOfFirstMigration(createDirectory())
  openMigratedDatabase(existingPath)

  const appliedCount = applyMigrations(openDatabase(newPath))

  expect(appliedCount).toBe(15)
  expect(readDefinitions(newPath)).toEqual(readDefinitions(existingPath))
  expect(withoutMigrationRecords(readAllTables(newPath))).toEqual([
    { table: 'candidates', rows: [] },
    { table: 'dismissed_releases', rows: [] },
    { table: 'followed_movies', rows: [] },
    { table: 'followed_series', rows: [] },
    { table: 'jobs', rows: [] },
    { table: 'search_titles', rows: [] },
    { table: 'settings', rows: [] },
    { table: 'sources', rows: [] },
    // SQLite keeps the highest id that a source ever had in this table.
    { table: 'sqlite_sequence', rows: [{ name: 'sources', seq: 0 }] },
    { table: 'stored_codes', rows: [] },
  ])
})

test('after the third migration a new source gets an id above each source id that a job holds', () => {
  const path = createDatabaseOfFirstMigration(createDirectory())
  applyFirstMigrations(path, 2)
  // The sources 1 and 2 were removed, and the job 1 holds the id of a removed source with a higher id.
  addRows(path, 'DELETE FROM sources WHERE id <> 3; UPDATE jobs SET source_id = 9 WHERE id = 1;')
  const db = openDatabase(path)

  const appliedCount = applyMigrations(db)
  saveNewSource(db, createNewSource({ seriesId: 202 }), [], null)

  expect(appliedCount).toBe(13)
  expect(loadSourcesSortedById(db).map((source) => source.id)).toEqual([3, 10])
})

test('the fourth migration gives a rutracker topic and a kinozal topic their provider, and other sources none', () => {
  const path = createDatabaseOfFirstMigration(createDirectory())
  applyFirstMigrations(path, 3)
  // The file holds a topic of another tracker as source 2 and a source with only a download link as source 3.
  addRows(
    path,
    `UPDATE sources SET topic_url = 'https://rutracker.org/forum/viewtopic.php?t=6877836',
       topic_key = 'rutracker:6877836' WHERE id = 1;
     INSERT INTO sources (id, series_id, topic_url, topic_key, rank, created_at)
       VALUES (4, 202, 'https://kinozal.tv/details.php?id=2051234', 'kinozal:2051234', 2, '2026-03-01T00:00:00+00:00');`,
  )
  const db = openDatabase(path)

  const appliedCount = applyMigrations(db)

  expect(appliedCount).toBe(12)
  expect(loadSourcesSortedById(db).map((source) => [source.topicKey, source.provider, source.forumId])).toEqual([
    ['rutracker:6877836', 'rutracker', null],
    ['othertracker:7702', null, null],
    [null, null, null],
    ['kinozal:2051234', 'kinozal', null],
  ])
})

const FAILED_HASH = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'

test('the twelfth migration keeps each candidate without a size, and the next read of the same title keeps its failure', () => {
  const path = createDatabaseOfFirstMigration(createDirectory())
  applyFirstMigrations(path, 11)
  addRows(
    path,
    `INSERT INTO candidates (item_kind, item_id, release_key, provider, topic_key, info_hash, title, download_url, facts,
       first_seen_at, failed_gate_info_hash, failed_gate_reason)
     VALUES ('series', 202, 'kinozal:2051234', 'kinozal', 'kinozal:2051234', '${FAILED_HASH}', 'Moonlit Harbor S02',
       'https://kinozal.tv/download.php?id=2051234', '{}', '2026-11-01T00:00:00+00:00', '${FAILED_HASH}', 'No path.');`,
  )
  const [candidateBefore] = readRows(path, 'select * from candidates') as object[]
  const db = openDatabase(path)

  const appliedCount = applyMigrations(db)

  expect(appliedCount).toBe(4)
  expect(readRows(path, 'select * from candidates')).toEqual([{ ...candidateBefore, size: null }])

  const [candidate] = loadCandidates(db, { itemKind: 'series', itemId: 202 })
  if (candidate === undefined) throw new Error('The migrated database has no candidate.')
  const { id, itemKind, itemId, releaseKey, firstSeenAt, isFromAddSearch, failedGateInfoHash, failedGateReason, ...release } =
    candidate
  const foundRelease = { ...release, infoHash: null, size: 4_000_000_000 }
  saveFoundReleases(db, { itemKind, itemId }, [foundRelease], { foundAt: '2026-11-16T08:00:00+00:00', isFromAddSearch: false })

  expect(loadCandidates(db, { itemKind, itemId })).toMatchObject([
    { infoHash: FAILED_HASH, size: 4_000_000_000, failedGateInfoHash: FAILED_HASH },
  ])
})

test('the existing sources have no subtitle level and no reason of an automatic source after the migrations', () => {
  const db = openMigratedDatabase(createDatabaseOfFirstMigration(createDirectory()))

  const sources = loadSourcesSortedById(db)

  expect(sources.length).toBeGreaterThan(0)
  for (const source of sources) {
    expect(source).toMatchObject({ subtitleLevel: null, isAddedByService: false, addedReason: null })
  }
})

test('a new source of a rutracker topic gets the rutracker provider', () => {
  const db = openMigratedDatabase(createDatabaseOfFirstMigration(createDirectory()))
  const topicUrl = 'https://rutracker.org/forum/viewtopic.php?t=6877836'

  saveNewSource(db, createNewSource({ topicUrl, topicKey: 'rutracker:6877836' }), [], null)

  expect(loadSourcesSortedById(db).at(-1)).toMatchObject({ topicKey: 'rutracker:6877836', provider: 'rutracker' })
})

test('a second migration that fails on an existing database leaves its tables and rows unchanged', () => {
  const path = createDatabaseOfFirstMigration(createDirectory())
  const definitionsBefore = readDefinitions(path)
  const tablesBefore = readAllTables(path)
  const recordsBefore = readRows(path, 'select * from __drizzle_migrations')
  const folder = join(createDirectory(), 'drizzle')
  cpSync(MIGRATIONS_FOLDER, folder, { recursive: true })
  // The statement fails after the migration converted every row and removed the old table.
  const failingStatement = 'INSERT INTO `missing_table` (`id`) VALUES (1);'
  appendFileSync(join(folder, '0001_sources.sql'), `\n--> statement-breakpoint\n${failingStatement}`)
  const db = openDatabase(path)

  expect(() => applyMigrations(db, folder)).toThrow('INSERT INTO `missing_table`')

  expect(readDefinitions(path)).toEqual(definitionsBefore)
  expect(readAllTables(path)).toEqual(tablesBefore)
  expect(withoutMigrationRecords(tablesBefore).map(({ table, rows }) => [table, rows.length])).toEqual([
    ['jobs', 6],
    ['settings', 1],
    ['subscriptions', 3],
  ])
  expect(readRows(path, 'select * from __drizzle_migrations')).toEqual(recordsBefore)
})

test('the time of the migration is read from a converted database, and a new installation has none', () => {
  const convertedDb = openMigratedDatabase(createDatabaseOfFirstMigration(createDirectory()))
  const newDb = openMigratedDatabase(join(createDirectory(), 'ongoarr.db'))

  const stored = convertedDb.select().from(settings).all()
  expect(loadMigrationTime(convertedDb)).toBe(stored.find(({ key }) => key === 'migrated_at')!.value)
  expect(loadMigrationTime(convertedDb)).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+00:00$/)
  expect(loadMigrationTime(newDb)).toBeNull()
})

test('the priority migration gives each source 1 and each source of the service 0, and nyaa starts at 0 and on', () => {
  const path = join(createDirectory(), 'ongoarr.db')
  applyFirstMigrations(path, 13)
  const source = (id: number, byService: number) =>
    `INSERT INTO sources (id, series_id, rank, created_at, is_added_by_service, topic_key) VALUES (${id}, 101, ${id}, '2026-10-01T00:00:00+00:00', ${byService}, 'kinozal:${id}');`
  addRows(
    path,
    `${source(1, 0)} ${source(2, 1)} INSERT INTO followed_series (series_id, started_at) VALUES (101, '2026-10-01T00:00:00+00:00');`,
  )

  const db = openDatabase(path)
  applyMigrations(db)

  expect(loadSourcesSortedById(db).map((row) => row.priority)).toEqual([1, 0])
  expect(db.select().from(followedSeries).all()).toMatchObject([{ seriesId: 101, nyaaPriority: 0, isNyaaEnabled: true }])
})

test('the migration of the stalled state gives an existing followed series no value', () => {
  const path = join(createDirectory(), 'ongoarr.db')
  applyFirstMigrations(path, 14)
  addRows(path, "INSERT INTO followed_series (series_id, started_at) VALUES (101, '2026-10-01T00:00:00+00:00');")

  const db = openDatabase(path)
  const appliedCount = applyMigrations(db)

  expect(appliedCount).toBe(1)
  expect(db.select().from(followedSeries).all()).toMatchObject([{ seriesId: 101, wasStalled: null }])
})

test('the priority migration gives an imported job without a source the source of its series with exactly the same name', () => {
  const path = join(createDirectory(), 'ongoarr.db')
  applyFirstMigrations(path, 13)
  const created = "'2026-10-01T00:00:00+00:00'"
  const source = (id: number, seriesId: number, name: string, links: string) =>
    `INSERT INTO sources (id, series_id, rank, created_at, name, topic_key, download_url) VALUES (${id}, ${seriesId}, ${id}, ${created}, '${name}', ${links});`
  const job = (id: number, fields: { series?: number | null; movie?: number; name: string; state?: string; origin?: string; source?: number }) =>
    `INSERT INTO jobs (id, info_hash, series_id, movie_id, name, files, state, origin, source_id, created_at, updated_at)
     VALUES (${id}, 'hash${id}', ${fields.series === undefined ? 101 : (fields.series ?? 'NULL')}, ${fields.movie ?? 'NULL'}, '${fields.name}', '[]',
       '${fields.state ?? 'imported'}', ${fields.origin === undefined ? 'NULL' : `'${fields.origin}'`}, ${fields.source ?? 'NULL'}, ${created}, ${created});`
  addRows(
    path,
    [
      source(1, 101, 'Series A', "'kinozal:1', NULL"),
      source(2, 101, 'Series Dup', "'rutracker:2', NULL"),
      source(3, 101, 'Series Dup', "'rutracker:3', NULL"),
      source(4, 202, 'Series A', "'nyaa:4', NULL"),
      source(5, 101, 'Series Link', "NULL, 'http://jackett:9117/dl/nyaa/?jackett_apikey=key&path=abc'"),
      source(6, 101, 'Series Plain', "NULL, 'https://www.example-host.org:8080/file.torrent?x=1'"),
      job(1, { name: 'Series A' }),
      job(2, { name: 'Series Dup' }),
      job(3, { series: 303, name: 'Series A' }),
      job(4, { series: 202, name: 'Series A' }),
      job(5, { name: 'Series A', state: 'failed' }),
      job(6, { name: 'Series A', state: 'downloading' }),
      job(7, { name: 'Series A', origin: 'owner' }),
      job(8, { name: 'Series A', source: 2 }),
      job(9, { series: null, movie: 7, name: 'Series A' }),
      job(10, { name: 'Series Link' }),
      job(11, { name: 'Series Plain' }),
      job(12, { name: 'Series a' }),
    ].join('\n'),
  )

  const db = openDatabase(path)
  applyMigrations(db)

  const sources = loadSourcesSortedById(db)
  const jobs = loadJobsSortedById(db)
  expect(jobs.map((row) => [row.id, row.sourceId])).toEqual([
    [1, 1],
    [2, null],
    [3, null],
    [4, 4],
    [5, null],
    [6, null],
    [7, null],
    [8, 2],
    [9, null],
    [10, 5],
    [11, 6],
    [12, null],
  ])
  // The stored site name is the one that the code gives for the source.
  for (const row of jobs.filter((item) => [1, 4, 10, 11].includes(item.id))) {
    expect(row.siteName).toBe(getSiteName(sources.find((item) => item.id === row.sourceId)!))
  }
  expect(jobs.filter((row) => ![1, 4, 10, 11].includes(row.id)).map((row) => row.siteName)).toEqual(Array(8).fill(null))
  expect(jobs.find((row) => row.id === 10)!.siteName).toBe('nyaa')
  expect(jobs.find((row) => row.id === 11)!.siteName).toBe('example-host')
})

test('the priority migration keeps the site name and the empty source of a job of a deleted source, also when a source has its name', () => {
  const path = join(createDirectory(), 'ongoarr.db')
  applyFirstMigrations(path, 13)
  const created = "'2026-10-01T00:00:00+00:00'"
  const job = (id: number, siteName: string | null) =>
    `INSERT INTO jobs (id, info_hash, series_id, name, files, state, site_name, created_at, updated_at)
     VALUES (${id}, 'hash${id}', 101, 'Series A', '[]', 'imported', ${siteName === null ? 'NULL' : `'${siteName}'`}, ${created}, ${created});`
  addRows(
    path,
    `INSERT INTO sources (id, series_id, rank, created_at, name, topic_key) VALUES (1, 101, 1, ${created}, 'Series A', 'kinozal:1');
     ${job(1, 'oldtracker')} ${job(2, null)}`,
  )

  const db = openDatabase(path)
  applyMigrations(db)

  expect(loadJobsSortedById(db).map((row) => [row.id, row.sourceId, row.siteName])).toEqual([
    [1, null, 'oldtracker'],
    [2, 1, 'kinozal'],
  ])
})
