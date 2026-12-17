import { expect, test } from 'bun:test'
import { sql } from 'drizzle-orm'
import type { Episode } from '../shared/episodes'
import { createTwoSeasons } from '../shared/episodes.fixture'
import { FIXTURE_LISTS } from './anime-lists.fixture'
import { loadJobs, loadSources, saveJob, saveJobResult, saveRemoval, savePriority } from './db'
import type { Db } from './db'
import { openTestDatabase, readStoredCodes } from './db.fixture'
import { getEpisodeStatus } from './episode-status'
import type { ImportCommand } from './import'
import { OwnerError } from './errors'
import { INVENTED_TVDB_ID, createInventedJellyfin, createJellyfinOfEveryEpisode } from './jellyfin.fixture'
import type { InventedUserData } from './jellyfin.fixture'
import type { JellyfinClient } from './jellyfin'
import { parseJob } from './jobs'
import { createJob } from './jobs.fixture'
import { advanceJobs, retryJob } from './loop'
import { runCheckNow, runRound, runSourceCheckByHand } from './rounds'
import type { Job, Source, StoredCode } from './schema'
import type { Provider } from './providers/provider'
import { createProviderRegistry } from './providers/registry'
import {
  createInventedProvider,
  createInventedQbittorrent,
  createServices,
  failTheCase,
  getPriorities,
} from './services.fixture'
import type { GivenServices } from './services.fixture'
import { getWatchedNumbers, keepPageStates } from './page-watch-states.fixture'
import { createSource } from './sources.fixture'
import { getFollowedSeriesStatistics } from './statistics'
import { BLEACH_PREVIEW } from './test-set-previews.fixture'
import type { Torrent } from './torrent'

const STORED_HASH = '0123456789abcdef0123456789abcdef01234567'
const NEW_HASH = '89abcdef0123456789abcdef0123456789abcdef'
const OTHER_NEW_HASH = 'fedcba9876543210fedcba9876543210fedcba98'
const MIGRATION_TIME = '2026-10-01T00:00:00+00:00'
const FIRST_SEEN_TIME = '2026-10-05T08:00:00+00:00'
const EARLIER_CHECK_TIME = '2026-10-13T07:00:00+00:00'
const CHECK_TIME = '2026-10-13T08:00:00+00:00'
const JACKETT_API_KEY = 'invented-jackett-key'
const JACKETT_LINK = `http://jackett:9117/dl/exampletracker/?jackett_apikey=${JACKETT_API_KEY}&path=aW52ZW50ZWQ`
const TOPIC_LINK = 'https://exampletracker.org/forum/viewtopic.php?t=640001'
const SECOND_TOPIC_LINK = 'https://othertracker.net/details.php?id=7702'
const THIRD_TOPIC_LINK = 'https://thirdtracker.example/viewtopic.php?t=31'
const TORRENT_BYTES = new Uint8Array([100, 101])
const FILE_01 = 'Series/Series - 01.mkv'
const FILE_02 = 'Series/Series - 02.mkv'

/**
 * A source of the rutracker provider after a confirm under 'Season 2' that the owner did not choose, with a torrent
 * that was read. Its priority is 0, so it replaces no file unless the case gives a priority.
 */
function createConfirmedSource(fields: Partial<Source> = {}): Source {
  return createSource({
    priority: 0,
    provider: 'rutracker',
    infoHash: STORED_HASH,
    seasons: [2],
    areCodesRead: true,
    isNumberingConfirmed: true,
    isNumberingUsed: true,
    numberingKind: 'season',
    numberingSeasonNumber: 2,
    checkedAt: EARLIER_CHECK_TIME,
    ...fields,
  })
}

/** A second source of the same series, at rank 2, from another tracker. */
function createSecondSource(fields: Partial<Source> = {}): Source {
  const topicFields = { topicUrl: SECOND_TOPIC_LINK, topicKey: 'othertracker:7702' }
  return createConfirmedSource({ id: 2, rank: 2, ...topicFields, ...fields })
}

function createCode(sourceId: number, episodeNumber: number, fields: Partial<StoredCode> = {}): StoredCode {
  const flags = { isSeenWhenStored: false, isFailed: false }
  return { sourceId, seasonNumber: 2, episodeNumber, firstSeenAt: FIRST_SEEN_TIME, ...flags, ...fields }
}

/** The torrent of a topic in the form that the torrent parser gives. */
function createTorrent(infoHash: string, names: string[]): Torrent {
  return { infoHash, name: 'Series [new]', comment: '', files: names.map((name) => ({ name, size: 1000 })) }
}

/** A database in memory that has a migration time, with the rows of the case. */
function openCheckDatabase(rows: { sources: Source[]; storedCodes?: StoredCode[]; jobs?: Job[] }): Db {
  return openTestDatabase({ ...rows, migratedAt: MIGRATION_TIME })
}

/**
 * The services of a check. A topic gives the torrent of the case, or the error of the case, through the rutracker
 * provider and its download link. A download of a link without a provider fails the case.
 * Sonarr has the fixture 'two seasons' and reads no name. qBittorrent is the invented qBittorrent, which knows
 * the files of each torrent of the case.
 */
function createCheckServices(
  torrents: Record<string, Torrent | Error>,
  { getTorrent: givenGetTorrent, ...given }: GivenServices & { getTorrent?: Provider['getTorrent'] } = {},
) {
  const servedTorrents = Object.values(torrents).filter((torrent): torrent is Torrent => !(torrent instanceof Error))
  const qbittorrent = createInventedQbittorrent(
    Object.fromEntries(servedTorrents.map((torrent) => [torrent.infoHash, torrent.files])),
  )
  const getTorrent: Provider['getTorrent'] =
    givenGetTorrent ??
    (({ topicUrl }) => {
      const torrent = torrents[topicUrl ?? '']
      if (torrent === undefined) return failTheCase()
      if (torrent instanceof Error) return Promise.reject(torrent)
      return Promise.resolve({ torrent, torrentBytes: TORRENT_BYTES, downloadUrl: JACKETT_LINK })
    })
  // The search finds no topic, so a source without a subtitle level stays without one.
  const provider = { ...createInventedProvider('rutracker', getTorrent), searchTitle: () => Promise.resolve([]) }
  const { services, logEntries } = createServices({
    ...given,
    sonarr: {
      getTitles: () => Promise.resolve(['Series', 'Series: The Other Title']),
      getEpisodes: () => Promise.resolve(createTwoSeasons()),
      getSeriesDetails: () => Promise.resolve({ title: 'Series', alternateTitles: [], genres: [], year: 2026, tvdbId: INVENTED_TVDB_ID }),
      parse: () => Promise.resolve(null),
      ...given.sonarr,
    },
    jellyfin: given.jellyfin ?? createJellyfinOfEveryEpisode().client,
    providers: given.providers ?? createProviderRegistry([provider], failTheCase),
    qbittorrent: { ...qbittorrent.client, ...given.qbittorrent },
  })
  return { services, logEntries, qbittorrentEntries: qbittorrent.entries }
}

// The fixture 'two seasons': season 1 has 12 episodes with files, and season 2 has 12 episodes without files.
// The id of an episode is its season number times 1000 plus its episode number.

test('an unchanged info hash without a failed job sets the check time and clears an old error', async () => {
  const source = createConfirmedSource({ error: 'The download from jackett:9117 failed.', downloadUrl: null })
  const storedCodes = [createCode(1, 1, { isFailed: true }), createCode(1, 2)]
  const job = createJob({ id: 1, state: 'imported', episodeIds: [2001] })
  const db = openCheckDatabase({ sources: [source], storedCodes, jobs: [job] })
  const { services, logEntries, qbittorrentEntries } = createCheckServices(
    { [TOPIC_LINK]: createTorrent(STORED_HASH, [FILE_01, FILE_02]) },
    // An unchanged torrent is not mapped, so Sonarr reads no name.
    { sonarr: { parse: failTheCase } },
  )

  const results = await runSourceCheckByHand(db, services, 1)

  expect(results).toEqual([{ sourceId: 1, outcome: 'checked' }])
  expect(loadSources(db)).toEqual([{ ...source, checkedAt: CHECK_TIME, downloadUrl: JACKETT_LINK, error: null }])
  expect(readStoredCodes(db)).toEqual(storedCodes)
  expect(loadJobs(db)).toEqual([job])
  expect(qbittorrentEntries.size).toBe(0)
  expect(logEntries).toEqual([])
})

test('a changed info hash whose torrent holds nothing to take stores the change and starts no job', async () => {
  const source = createConfirmedSource({ seasons: [1], changedAt: null })
  const episodesWithFiles = createTwoSeasons().map((episode) => ({ ...episode, hasFile: true }))
  const db = openCheckDatabase({
    sources: [source],
    storedCodes: [createCode(1, 1, { isFailed: true }), createCode(1, 9)],
  })
  const { services, logEntries, qbittorrentEntries } = createCheckServices(
    { [TOPIC_LINK]: createTorrent(NEW_HASH, [FILE_01, FILE_02]) },
    { sonarr: { getEpisodes: () => Promise.resolve(episodesWithFiles) } },
  )

  const results = await runSourceCheckByHand(db, services, 1)

  expect(results).toEqual([{ sourceId: 1, outcome: 'checked' }])
  expect(loadSources(db)).toEqual([
    {
      ...source,
      infoHash: NEW_HASH,
      name: 'Series [new]',
      changedAt: CHECK_TIME,
      seasons: [2],
      checkedAt: CHECK_TIME,
      downloadUrl: JACKETT_LINK,
    },
  ])
  // The code that stays keeps its time and loses its failed mark. The code of episode 9 is gone with its file.
  expect(readStoredCodes(db)).toEqual([createCode(1, 1), createCode(1, 2, { firstSeenAt: CHECK_TIME })])
  expect(loadJobs(db)).toEqual([])
  expect(qbittorrentEntries.size).toBe(0)
  expect(logEntries).toEqual([
    { level: 'info', message: `The torrent of the source 1 (${TOPIC_LINK}) changed to Series [new].` },
  ])
})

test('all files of one check go into one job, which carries the source and its site name', async () => {
  const db = openCheckDatabase({ sources: [createConfirmedSource()] })
  const { services, logEntries, qbittorrentEntries } = createCheckServices({
    [TOPIC_LINK]: createTorrent(NEW_HASH, [FILE_01, FILE_02, 'Series/Series - 01.ass']),
  })

  const results = await runSourceCheckByHand(db, services, 1)

  expect(results).toEqual([{ sourceId: 1, outcome: 'startedJob', jobId: 1 }])
  expect(getPriorities(qbittorrentEntries.get(NEW_HASH))).toEqual({
    [FILE_01]: 1,
    [FILE_02]: 1,
    'Series/Series - 01.ass': 1,
  })
  expect(qbittorrentEntries.get(NEW_HASH)?.isStarted).toBe(true)
  expect(loadJobs(db)).toEqual([
    {
      id: 1,
      infoHash: NEW_HASH,
      seriesId: 101,
      name: 'Series [new]',
      files:
        '[{"name":"Series/Series - 01.mkv","code":"S02E01","episode_ids":[2001],"release_type":"multiEpisode"},{"name":"Series/Series - 02.mkv","code":"S02E02","episode_ids":[2002],"release_type":"multiEpisode"}]',
      state: 'downloading',
      message: null,
      sourceId: 1,
      siteName: 'exampletracker',
      failedStep: null,
      movieId: null,
      origin: 'service',
      isReplacement: false,
      isRetriedByOwner: false,
      importedEpisodeIds: null,
      subtitleLevel: null,
      createdAt: CHECK_TIME,
      updatedAt: CHECK_TIME,
    },
  ])
  expect(loadSources(db)[0]).toMatchObject({ infoHash: NEW_HASH, changedAt: CHECK_TIME, error: null })
  expect(logEntries).toEqual([
    { level: 'info', message: 'Job 1 downloads S02E01, S02E02 from Series [new].' },
    { level: 'info', message: `The torrent of the source 1 (${TOPIC_LINK}) changed to Series [new].` },
  ])
})

test('a check asks Sonarr to read each video file name and never the torrent name', async () => {
  const db = openCheckDatabase({ sources: [createConfirmedSource()] })
  const parsedNames: string[] = []
  const parse = (title: string) => {
    parsedNames.push(title)
    return Promise.resolve(null)
  }
  const torrent = createTorrent(NEW_HASH, [FILE_01, FILE_02, 'Series/Series - 01.ass'])
  const { services } = createCheckServices({ [TOPIC_LINK]: torrent }, { sonarr: { parse } })

  await runSourceCheckByHand(db, services, 1)

  expect(parsedNames).toEqual(['Series - 01.mkv', 'Series - 02.mkv'])
  expect(parsedNames).not.toContain(torrent.name)
})

// AniDB 990215 is the fourth part of TVDB season 17 of Bleach, with the episode offset 40.
const KASHIN_TAN_ANIDB_ID = 990215

function readJobCodes(db: Db): string[][] {
  return loadJobs(db).map((job) => JSON.parse(job.files).map((file: { code: string }) => file.code))
}

test('a check of an anime source maps its files through the stored anime season, also without a romaji name', async () => {
  const { torrent: bleachTorrent, episodes } = BLEACH_PREVIEW
  const source = createConfirmedSource({
    seasons: [17],
    numberingSeasonNumber: 17,
    isNumberingUsed: false,
    anidbId: KASHIN_TAN_ANIDB_ID,
  })
  const db = openCheckDatabase({ sources: [source] })
  const files = bleachTorrent.files.slice(0, 2)
  const torrent = { ...bleachTorrent, infoHash: NEW_HASH, name: 'BLEACH S04 1080p', files }
  const { services } = createCheckServices(
    { [TOPIC_LINK]: torrent },
    { getAnimeLists: () => FIXTURE_LISTS, sonarr: { getEpisodes: () => Promise.resolve(episodes) } },
  )

  const results = await runSourceCheckByHand(db, services, 1)

  expect(results).toEqual([{ sourceId: 1, outcome: 'startedJob', jobId: 1 }])
  expect(readJobCodes(db)).toEqual([['S17E41', 'S17E42']])
  expect(loadSources(db)[0]).toMatchObject({ needsMappingCheck: false, seasons: [17] })
})

test('a check of an anime source whose anime season the id lists do not know fails and takes nothing', async () => {
  const db = openCheckDatabase({ sources: [createConfirmedSource({ anidbId: 1 })] })
  const torrent = createTorrent(NEW_HASH, [FILE_01])
  const { services } = createCheckServices({ [TOPIC_LINK]: torrent }, { getAnimeLists: () => FIXTURE_LISTS })

  const [result] = await runSourceCheckByHand(db, services, 1)

  expect(result).toMatchObject({ sourceId: 1, outcome: 'failed' })
  expect(loadJobs(db)).toEqual([])
  expect(loadSources(db)[0]).toMatchObject({ infoHash: STORED_HASH, needsMappingCheck: false })
})

test('a check of a source without a stored anime season reads a bare number by the confirmed numbering', async () => {
  const db = openCheckDatabase({ sources: [createConfirmedSource()] })
  // The torrent name matches an anime season of the id lists.
  const torrent = { ...createTorrent(NEW_HASH, ['Series/Series - 03.mkv']), name: BLEACH_PREVIEW.torrent.name }
  const { services } = createCheckServices({ [TOPIC_LINK]: torrent }, { getAnimeLists: () => FIXTURE_LISTS })

  const results = await runSourceCheckByHand(db, services, 1)

  expect(results).toEqual([{ sourceId: 1, outcome: 'startedJob', jobId: 1 }])
  expect(readJobCodes(db)).toEqual([['S02E03']])
})

test('a new file whose season comes only from the torrent name gives "Mapping needs a check"', async () => {
  const source = createSource({ provider: 'rutracker', infoHash: STORED_HASH, seasons: [1, 2], areCodesRead: true })
  const db = openCheckDatabase({ sources: [source] })
  const torrent = { ...createTorrent(NEW_HASH, ['Series S02/Series - 05.mkv']), name: 'Series S02' }
  const { services, qbittorrentEntries } = createCheckServices({ [TOPIC_LINK]: torrent })

  const results = await runSourceCheckByHand(db, services, 1)

  expect(results).toEqual([{ sourceId: 1, outcome: 'checked' }])
  expect(loadJobs(db)).toEqual([])
  expect(qbittorrentEntries.size).toBe(0)
  expect(loadSources(db)[0]).toMatchObject({ infoHash: NEW_HASH, needsMappingCheck: true })
})

const QBITTORRENT_FAILURE = new OwnerError('qBittorrent did not add the torrent. Check the qBittorrent log.')
const FAILED_QBITTORRENT: GivenServices = {
  qbittorrent: { startWantedFiles: () => Promise.reject(QBITTORRENT_FAILURE) },
}

test('a check that cannot start its job stores only the error text and the check time', async () => {
  const source = createConfirmedSource({ changedAt: null })
  const storedCodes = [createCode(1, 1, { isFailed: true })]
  const db = openCheckDatabase({ sources: [source], storedCodes })
  const torrents = { [TOPIC_LINK]: createTorrent(NEW_HASH, [FILE_01, FILE_02]) }
  const { services, logEntries } = createCheckServices(torrents, FAILED_QBITTORRENT)

  const results = await runSourceCheckByHand(db, services, 1)

  const error = 'qBittorrent did not add the torrent. Check the qBittorrent log.'
  expect(results).toEqual([{ sourceId: 1, outcome: 'failed', error }])
  // The info hash, the release name, the change time and the stored codes with their failed marks stay.
  expect(loadSources(db)).toEqual([{ ...source, checkedAt: CHECK_TIME, error }])
  expect(readStoredCodes(db)).toEqual(storedCodes)
  expect(loadJobs(db)).toEqual([])
  expect(logEntries).toEqual([
    { level: 'warning', message: `The check of the source 1 (${TOPIC_LINK}) failed: ${error}` },
  ])
})

test('the check after a job that could not start finds the same change again and starts the job', async () => {
  const torrents = { [TOPIC_LINK]: createTorrent(NEW_HASH, [FILE_01]) }
  const db = openCheckDatabase({ sources: [createConfirmedSource()] })
  await runSourceCheckByHand(db, createCheckServices(torrents, FAILED_QBITTORRENT).services, 1)

  const results = await runSourceCheckByHand(db, createCheckServices(torrents).services, 1)

  expect(results).toEqual([{ sourceId: 1, outcome: 'startedJob', jobId: 1 }])
  expect(loadSources(db)[0]).toMatchObject({ infoHash: NEW_HASH, changedAt: CHECK_TIME, error: null })
})

// An answer of Sonarr or of Jackett can quote a link that holds the Jackett API key.
const QUOTED_LINK_FAILURE = new OwnerError(`The other service answered 500: ${JACKETT_LINK} is not available.`)
const rejectWithQuotedLink = () => Promise.reject(QUOTED_LINK_FAILURE)
const CHANGED_TORRENT = { [TOPIC_LINK]: createTorrent(NEW_HASH, [FILE_01]) }

test.each<[string, Record<string, Torrent | Error>, GivenServices]>([
  ['whose torrent cannot be fetched', { [TOPIC_LINK]: QUOTED_LINK_FAILURE }, {}],
  [
    'that cannot read the titles of the series from Sonarr',
    CHANGED_TORRENT,
    { sonarr: { getTitles: rejectWithQuotedLink } },
  ],
  ['that cannot read the episodes from Sonarr', CHANGED_TORRENT, { sonarr: { getEpisodes: rejectWithQuotedLink } }],
  ['that cannot read a file name through Sonarr', CHANGED_TORRENT, { sonarr: { parse: rejectWithQuotedLink } }],
])('a check %s stores only its time and its error text without a secret', async (_text, torrents, given) => {
  const source = createConfirmedSource()
  const storedCodes = [createCode(1, 1, { isFailed: true })]
  const db = openCheckDatabase({ sources: [source], storedCodes })
  const { services, logEntries } = createCheckServices(torrents, given)

  const results = await runSourceCheckByHand(db, services, 1)

  const cleanedLink = 'http://jackett:9117/dl/exampletracker/?jackett_apikey=[secret]&path=aW52ZW50ZWQ'
  const error = `The other service answered 500: ${cleanedLink} is not available.`
  expect(results).toEqual([{ sourceId: 1, outcome: 'failed', error }])
  expect(loadSources(db)).toEqual([{ ...source, checkedAt: CHECK_TIME, error }])
  expect(readStoredCodes(db)).toEqual(storedCodes)
  expect(loadJobs(db)).toEqual([])
  expect(logEntries).toEqual([
    { level: 'warning', message: `The check of the source 1 (${TOPIC_LINK}) failed: ${error}` },
  ])
})

test('an unexpected error inside a check fails only that check, and the error text names the error', async () => {
  const source = createConfirmedSource()
  const db = openCheckDatabase({ sources: [source] })
  const { services } = createCheckServices(CHANGED_TORRENT, {
    sonarr: { getEpisodes: () => Promise.reject(new TypeError('undefined is not an object')) },
  })

  const results = await runSourceCheckByHand(db, services, 1)

  const error = 'Unexpected error: TypeError: undefined is not an object'
  expect(results).toEqual([{ sourceId: 1, outcome: 'failed', error }])
  expect(loadSources(db)).toEqual([{ ...source, checkedAt: CHECK_TIME, error }])
})

const WRITE_FAILURE = 'database or disk is full'

/**
 * From now on SQLite refuses every update of the source that matches the condition, with the error of a full disk.
 * A full disk cannot be made in a test, and the trigger gives the same error from the real database.
 */
function failSourceUpdates(db: Db, condition: string): void {
  const raise = `SELECT RAISE(ABORT, '${WRITE_FAILURE}')`
  db.run(sql.raw(`CREATE TRIGGER failed_update BEFORE UPDATE ON sources WHEN ${condition} BEGIN ${raise}; END`))
}

test('a round checks the next series when a failed check cannot store its error text', async () => {
  const otherSeriesSource = createConfirmedSource({ id: 3, seriesId: 202, topicUrl: THIRD_TOPIC_LINK })
  const db = openCheckDatabase({ sources: [createConfirmedSource(), otherSeriesSource] })
  failSourceUpdates(db, 'OLD.id = 1')
  const { services, logEntries } = createCheckServices({
    [TOPIC_LINK]: new OwnerError('Jackett did not answer with a feed.'),
    [THIRD_TOPIC_LINK]: createTorrent(STORED_HASH, [FILE_01]),
  })

  await runRound(db, services)

  expect(loadSources(db)[1]).toEqual({ ...otherSeriesSource, checkedAt: CHECK_TIME, downloadUrl: JACKETT_LINK })
  expect(logEntries.map(({ level, message }) => ({ level, message }))).toEqual([
    {
      level: 'warning',
      message: `The check of the source 1 (${TOPIC_LINK}) failed: Jackett did not answer with a feed.`,
    },
    { level: 'error', message: `The error text of the check of the source 1 (${TOPIC_LINK}) was not stored.` },
  ])
})

test('a check whose result cannot be stored stores no job either', async () => {
  const source = createConfirmedSource()
  const db = openCheckDatabase({ sources: [source] })
  // Only the write of a successful check fails. The write of the error text succeeds.
  failSourceUpdates(db, 'NEW.error IS NULL')
  const { services } = createCheckServices({ [TOPIC_LINK]: createTorrent(NEW_HASH, [FILE_01]) })

  const results = await runSourceCheckByHand(db, services, 1)

  const error = `Unexpected error: SQLiteError: ${WRITE_FAILURE}`
  expect(results).toEqual([{ sourceId: 1, outcome: 'failed', error }])
  expect(loadSources(db)).toEqual([{ ...source, checkedAt: CHECK_TIME, error }])
  expect(loadJobs(db)).toEqual([])
})

test('the first check of a converted source stores its codes with the flag and starts no job', async () => {
  // The source is in the state that the migration gives it: its codes were never read.
  const source = createSource({ seasons: [2], downloadUrl: JACKETT_LINK, provider: 'rutracker' })
  const db = openCheckDatabase({ sources: [source] })
  // The episodes 1 and 2 of season 2 are monitored and have no file. The file S02E99 maps to no episode.
  const names = ['Series/Series S02E01.mkv', 'Series/Series S02E02.mkv', 'Series/Series S02E99.mkv']
  const { services, logEntries, qbittorrentEntries } = createCheckServices({
    [TOPIC_LINK]: createTorrent(STORED_HASH, names),
  })

  const results = await runSourceCheckByHand(db, services, 1)

  expect(results).toEqual([{ sourceId: 1, outcome: 'checked' }])
  expect(loadSources(db)).toEqual([
    { ...source, areCodesRead: true, acceptedUnmappedPaths: ['Series S02E99.mkv'], checkedAt: CHECK_TIME },
  ])
  const flags = { firstSeenAt: CHECK_TIME, isSeenWhenStored: true }
  expect(readStoredCodes(db)).toEqual([createCode(1, 1, flags), createCode(1, 2, flags)])
  expect(loadJobs(db)).toEqual([])
  expect(qbittorrentEntries.size).toBe(0)
  expect(logEntries).toEqual([])
})

test('a failed job from before the migration starts no download after the first reading', async () => {
  const failedJob = createJob({ id: 1, state: 'failed', episodeIds: [2001], createdAt: '2026-09-30T23:59:59+00:00' })
  const db = openCheckDatabase({ sources: [createSource({ seasons: [2], provider: 'rutracker' })], jobs: [failedJob] })
  const { services, qbittorrentEntries } = createCheckServices({ [TOPIC_LINK]: createTorrent(STORED_HASH, [FILE_01]) })

  const firstResults = await runSourceCheckByHand(db, services, 1)
  const secondResults = await runSourceCheckByHand(db, services, 1)

  expect(firstResults).toEqual([{ sourceId: 1, outcome: 'checked' }])
  expect(secondResults).toEqual([{ sourceId: 1, outcome: 'checked' }])
  expect(loadJobs(db)).toEqual([failedJob])
  expect(qbittorrentEntries.size).toBe(0)
})

test('a check of a followed series gives one result for each active source, by rank', async () => {
  const db = openCheckDatabase({
    sources: [
      createConfirmedSource({ id: 6, rank: 4, topicUrl: THIRD_TOPIC_LINK, topicKey: 'thirdtracker:31' }),
      createConfirmedSource({ id: 4, rank: 3, isPaused: true, topicUrl: 'https://paused.example/topic?t=4' }),
      createSecondSource({ id: 3, rank: 2 }),
      createConfirmedSource({ id: 5, rank: 1 }),
      // A source of another followed series.
      createConfirmedSource({ id: 7, rank: 1, seriesId: 202, topicUrl: 'https://other.example/topic?t=7' }),
    ],
  })
  // Each read of the clock gives a later minute.
  let minute = 0
  const { services } = createCheckServices(
    {
      [TOPIC_LINK]: new OwnerError('Jackett found no release for the topic exampletracker:640001.'),
      [SECOND_TOPIC_LINK]: createTorrent(NEW_HASH, [FILE_01, FILE_02]),
      [THIRD_TOPIC_LINK]: createTorrent(OTHER_NEW_HASH, [FILE_01, FILE_02]),
    },
    { now: () => new Date(Date.UTC(2026, 9, 13, 8, minute++)) },
  )

  const results = await runCheckNow(db, services, 101)

  expect(results).toEqual([
    { sourceId: 5, outcome: 'failed', error: 'Jackett found no release for the topic exampletracker:640001.' },
    { sourceId: 3, outcome: 'startedJob', jobId: 1 },
    // The job of the source at rank 2 covers both episodes, so the source at rank 4 takes nothing.
    { sourceId: 6, outcome: 'checked' },
  ])
  expect(loadJobs(db).map((job) => [job.id, job.sourceId, job.siteName])).toEqual([[1, 3, 'othertracker']])
  // Both sources got the episodes in one check of the followed series, so their first-seen times are equal.
  const newCode = { firstSeenAt: CHECK_TIME }
  expect(readStoredCodes(db)).toEqual([
    createCode(3, 1, newCode),
    createCode(3, 2, newCode),
    createCode(6, 1, newCode),
    createCode(6, 2, newCode),
  ])
  expect(loadSources(db).map((source) => [source.id, source.checkedAt])).toEqual([
    [3, CHECK_TIME],
    [4, EARLIER_CHECK_TIME],
    [5, CHECK_TIME],
    [6, CHECK_TIME],
    [7, EARLIER_CHECK_TIME],
  ])
})

test('after a failed job the next check takes the episode from the highest source without a failed mark', async () => {
  const storedCodes = [createCode(1, 1, { isFailed: true }), createCode(2, 1), createCode(3, 1)]
  const failedJob = createJob({ id: 1, state: 'failed', sourceId: 1, episodeIds: [2001], createdAt: MIGRATION_TIME })
  const db = openCheckDatabase({
    sources: [createConfirmedSource(), createSecondSource(), createSecondSource({ id: 3, rank: 3 })],
    storedCodes,
    jobs: [failedJob],
  })
  // No torrent changed.
  const { services } = createCheckServices({
    [TOPIC_LINK]: createTorrent(STORED_HASH, [FILE_01]),
    [SECOND_TOPIC_LINK]: createTorrent(STORED_HASH, [FILE_01]),
  })

  const results = await runCheckNow(db, services, 101)

  expect(results).toEqual([
    { sourceId: 1, outcome: 'checked' },
    { sourceId: 2, outcome: 'startedJob', jobId: 2 },
    { sourceId: 3, outcome: 'checked' },
  ])
  expect(loadJobs(db).map((job) => [job.id, job.sourceId, job.state])).toEqual([
    [1, 1, 'failed'],
    [2, 2, 'downloading'],
  ])
  // An unchanged torrent keeps its stored codes and its failed marks.
  expect(readStoredCodes(db)).toEqual(storedCodes)
})

test('a changed torrent with a new unmapped file starts no job, and the other source takes episodes', async () => {
  const sources = [createConfirmedSource(), createSecondSource()]
  const db = openCheckDatabase({ sources, storedCodes: [createCode(1, 1, { isFailed: true })] })
  // Season 2 has 12 episodes, so the file 13 maps to no episode under the stored numbering 'Season 2'.
  const { services } = createCheckServices({
    [TOPIC_LINK]: createTorrent(NEW_HASH, [FILE_01, 'Series/Series - 13.mkv']),
    [SECOND_TOPIC_LINK]: createTorrent(OTHER_NEW_HASH, [FILE_01]),
  })

  const results = await runCheckNow(db, services, 101)

  expect(results).toEqual([
    { sourceId: 1, outcome: 'checked' },
    { sourceId: 2, outcome: 'startedJob', jobId: 1 },
  ])
  expect(loadSources(db)[0]).toEqual({
    ...sources[0]!,
    infoHash: NEW_HASH,
    name: 'Series [new]',
    changedAt: CHECK_TIME,
    needsMappingCheck: true,
    checkedAt: CHECK_TIME,
    downloadUrl: JACKETT_LINK,
  })
  expect(readStoredCodes(db)).toEqual([createCode(1, 1), createCode(2, 1, { firstSeenAt: CHECK_TIME })])
  expect(loadJobs(db).map((job) => job.sourceId)).toEqual([2])
})

test('a round checks every followed series and skips a source that was removed after the round began', async () => {
  const db = openCheckDatabase({
    sources: [
      createConfirmedSource(),
      createSecondSource(),
      createConfirmedSource({ id: 3, seriesId: 202, topicUrl: THIRD_TOPIC_LINK, topicKey: 'thirdtracker:31' }),
    ],
  })
  const unchangedTorrent = createTorrent(STORED_HASH, [FILE_01])
  // The topic of the second source offers a new episode, so a check of that source would start a job.
  const torrents: Record<string, Torrent> = {
    [TOPIC_LINK]: unchangedTorrent,
    [SECOND_TOPIC_LINK]: createTorrent(NEW_HASH, [FILE_02]),
    [THIRD_TOPIC_LINK]: unchangedTorrent,
  }
  const { services } = createCheckServices(torrents, {
    getTorrent: ({ topicUrl }) => {
      // The owner removes the second source of the series while the check of its first source runs.
      saveRemoval(db, (source) => source.id === 2)
      const torrent = torrents[topicUrl!]!
      return Promise.resolve({ torrent, torrentBytes: TORRENT_BYTES, downloadUrl: JACKETT_LINK })
    },
  })

  await runRound(db, services)

  expect(loadSources(db).map((source) => [source.id, source.checkedAt])).toEqual([
    [1, CHECK_TIME],
    [3, CHECK_TIME],
  ])
  expect(loadJobs(db)).toEqual([])
})

test('a round skips a paused source and a followed series whose sources are all paused', async () => {
  const db = openCheckDatabase({
    sources: [
      createConfirmedSource({ isPaused: true }),
      createSecondSource(),
      createConfirmedSource({ id: 3, seriesId: 202, isPaused: true, topicUrl: THIRD_TOPIC_LINK }),
    ],
  })
  const { services } = createCheckServices({ [SECOND_TOPIC_LINK]: createTorrent(STORED_HASH, [FILE_01]) })

  await runRound(db, services)

  expect(loadSources(db).map((source) => [source.id, source.checkedAt])).toEqual([
    [1, EARLIER_CHECK_TIME],
    [2, CHECK_TIME],
    [3, EARLIER_CHECK_TIME],
  ])
})

/** The error of a refused check, or nothing for a check that ran. */
async function getRefusal(check: Promise<unknown>): Promise<unknown> {
  return check.then(
    () => null,
    (reason: unknown) => reason,
  )
}

test('the check of one source is refused for a paused source and for an id that no source has', async () => {
  const db = openCheckDatabase({ sources: [createConfirmedSource({ isPaused: true })] })
  const { services } = createCheckServices({})

  const pausedRefusal = await getRefusal(runSourceCheckByHand(db, services, 1))
  const unknownRefusal = await getRefusal(runSourceCheckByHand(db, services, 999))

  expect(pausedRefusal).toEqual(new OwnerError('The source is disabled. Enable the source first.'))
  expect(pausedRefusal).toHaveProperty('status', 400)
  expect(unknownRefusal).toEqual(new OwnerError('No source has the id 999. Reload the page and try again.', 404))
  expect(unknownRefusal).toHaveProperty('status', 404)
  expect(loadSources(db)[0]!.checkedAt).toBe(EARLIER_CHECK_TIME)
})

test("'Check now' is refused for a series that is not followed and for a series with only paused sources", async () => {
  const db = openCheckDatabase({
    sources: [createConfirmedSource({ isPaused: true }), createSecondSource({ isPaused: true })],
  })
  const { services } = createCheckServices({})

  const pausedRefusal = await getRefusal(runCheckNow(db, services, 101))
  const unknownRefusal = await getRefusal(runCheckNow(db, services, 303))

  expect(pausedRefusal).toEqual(
    new OwnerError('Every source of this series is disabled. Enable a source, then check again.'),
  )
  expect(pausedRefusal).toHaveProperty('status', 400)
  expect(unknownRefusal).toEqual(new OwnerError('The series 303 is not followed. Reload the page and try again.', 404))
  expect(unknownRefusal).toHaveProperty('status', 404)
  expect(loadSources(db).map((source) => source.checkedAt)).toEqual([EARLIER_CHECK_TIME, EARLIER_CHECK_TIME])
})

test("'Check now' is refused for a followed series with no sources, and a round checks nothing for it", async () => {
  const db = openTestDatabase({ followedSeriesIds: [101] })
  // Each call to Sonarr, to qBittorrent or to a provider fails, and the round writes such a failure to the log.
  const { services, logEntries } = createServices()

  const refusal = await getRefusal(runCheckNow(db, services, 101))
  await runRound(db, services)

  expect(refusal).toEqual(new OwnerError('This series has no topic sources. Add a topic source, then check again.'))
  expect(refusal).toHaveProperty('status', 400)
  expect(logEntries).toEqual([])
})

test('a check waits for the download that holds the lock and sees the job of that download', async () => {
  const db = openCheckDatabase({ sources: [createConfirmedSource()] })
  // The new torrent of the source offers episode 1, which the download also takes.
  const { services } = createCheckServices({ [TOPIC_LINK]: createTorrent(NEW_HASH, [FILE_01]) })
  const { id: _id, ...jobOfDownload } = createJob({ state: 'downloading', episodeIds: [2001] })
  let endDownload = () => {}
  const download = services.runLocked(async () => {
    await new Promise<void>((resolve) => {
      endDownload = resolve
    })
    saveJob(db, jobOfDownload)
  })

  const check = runCheckNow(db, services, 101)
  // The download waits here for qBittorrent. A check that takes no lock runs to its end during this wait.
  for (let turn = 0; turn < 100; turn += 1) await Promise.resolve()
  endDownload()
  const [, results] = await Promise.all([download, check])

  expect(results).toEqual([{ sourceId: 1, outcome: 'checked' }])
  expect(loadJobs(db).map((job) => [job.id, job.infoHash])).toEqual([[1, STORED_HASH]])
})

const DIRECT_LINK = 'https://files.example/series-s02.torrent'

test('a source without a provider and with a stored link is checked through that link with no provider call', async () => {
  const source = createConfirmedSource({ provider: null, topicUrl: null, topicKey: null, downloadUrl: DIRECT_LINK })
  const db = openCheckDatabase({ sources: [source] })
  const downloadedLinks: string[] = []
  const torrent = createTorrent(STORED_HASH, [FILE_01])
  const rutracker = createInventedProvider('rutracker', failTheCase)
  const providers = createProviderRegistry([rutracker], (url) => {
    downloadedLinks.push(url)
    return Promise.resolve({ torrent, torrentBytes: TORRENT_BYTES, downloadUrl: url })
  })
  const { services } = createCheckServices({}, { providers, sonarr: { parse: failTheCase } })

  const results = await runSourceCheckByHand(db, services, 1)

  expect(results).toEqual([{ sourceId: 1, outcome: 'checked' }])
  expect(downloadedLinks).toEqual([DIRECT_LINK])
})

test('a source without a provider is checked through its stored link also when the link has a topic parameter', async () => {
  const link = 'https://nnmclub.to/forum/download.php?id=7702'
  const source = createConfirmedSource({ provider: null, topicUrl: null, topicKey: null, downloadUrl: link })
  const db = openCheckDatabase({ sources: [source] })
  const downloadedLinks: string[] = []
  const torrent = createTorrent(STORED_HASH, [FILE_01])
  const rutracker = createInventedProvider('rutracker', failTheCase)
  const providers = createProviderRegistry([rutracker], (url) => {
    downloadedLinks.push(url)
    return Promise.resolve({ torrent, torrentBytes: TORRENT_BYTES, downloadUrl: url })
  })
  const { services } = createCheckServices({}, { providers, sonarr: { parse: failTheCase } })

  const results = await runSourceCheckByHand(db, services, 1)

  expect(results).toEqual([{ sourceId: 1, outcome: 'checked' }])
  expect(downloadedLinks).toEqual([link])
})

test('a source without a provider and without a stored link fails with an error that names PROVIDERS', async () => {
  const source = createConfirmedSource({ provider: null, topicUrl: SECOND_TOPIC_LINK, topicKey: 'othertracker:7702' })
  const db = openCheckDatabase({ sources: [{ ...source, downloadUrl: null }] })
  const { services } = createCheckServices({}, { getTorrent: failTheCase })

  const results = await runSourceCheckByHand(db, services, 1)

  const error =
    'No provider that is on can get the topic othertracker:7702. ' +
    "Add the provider of its tracker to PROVIDERS in 'Settings', or use a download link of the release."
  expect(results).toEqual([{ sourceId: 1, outcome: 'failed', error }])
  expect(loadSources(db)[0]!.error).toBe(error)
})

const FORUM_ID = 1106
const SECOND_RUTRACKER_LINK = 'https://exampletracker.org/forum/viewtopic.php?t=640002'

/**
 * A rutracker provider that has the hash lists of the case and the forum 1106 in its configuration. It records each
 * hash list read and each torrent download.
 */
function createHashLookupProvider(
  hashLists: Record<number, Record<string, string> | Error>,
  torrents: Record<string, Torrent>,
) {
  const readForumIds: number[] = []
  const downloadedLinks: string[] = []
  const provider: Provider = {
    ...createInventedProvider('rutracker', ({ topicUrl }) => {
      downloadedLinks.push(topicUrl ?? '')
      const torrent = torrents[topicUrl ?? ''] ?? failTheCase()
      return Promise.resolve({ torrent, torrentBytes: TORRENT_BYTES, downloadUrl: JACKETT_LINK })
    }),
    capabilities: ['titleSearch', 'torrentDownload', 'hashLookup'],
    forumIds: [FORUM_ID],
    getForumHashes: (forumId) => {
      readForumIds.push(forumId)
      const hashList = hashLists[forumId] ?? {}
      return hashList instanceof Error ? Promise.reject(hashList) : Promise.resolve(new Map(Object.entries(hashList)))
    },
  }
  return { providers: createProviderRegistry([provider], failTheCase), readForumIds, downloadedLinks }
}

test('a rutracker source whose hash list gives the stored info hash downloads no torrent and stores the check time', async () => {
  const source = createConfirmedSource({ forumId: FORUM_ID, error: 'The download from jackett:9117 failed.' })
  const db = openCheckDatabase({ sources: [source] })
  const lookup = createHashLookupProvider({ [FORUM_ID]: { '640001': STORED_HASH } }, {})
  const { services, logEntries } = createCheckServices({}, { providers: lookup.providers })

  await runRound(db, services)

  expect(loadSources(db)).toEqual([{ ...source, checkedAt: CHECK_TIME, error: null }])
  expect(lookup.downloadedLinks).toEqual([])
  expect(logEntries).toEqual([])
})

test('a rutracker source downloads the torrent when the hash differs, when the topic is absent, and when it has no forum and no configured hash list holds its topic', async () => {
  const sources = [
    createConfirmedSource({ forumId: FORUM_ID }),
    createConfirmedSource({ id: 2, seriesId: 202, topicUrl: SECOND_RUTRACKER_LINK, topicKey: 'exampletracker:640002', forumId: FORUM_ID }),
    createConfirmedSource({ id: 3, seriesId: 303, topicUrl: THIRD_TOPIC_LINK, topicKey: 'thirdtracker:31' }),
  ]
  const db = openCheckDatabase({ sources })
  const torrents = {
    [TOPIC_LINK]: createTorrent(STORED_HASH, [FILE_01]),
    [SECOND_RUTRACKER_LINK]: createTorrent(STORED_HASH, [FILE_01]),
    [THIRD_TOPIC_LINK]: createTorrent(STORED_HASH, [FILE_01]),
  }
  const lookup = createHashLookupProvider({ [FORUM_ID]: { '640001': NEW_HASH } }, torrents)
  const { services } = createCheckServices(torrents, { providers: lookup.providers })

  await runRound(db, services)

  expect(lookup.downloadedLinks).toEqual([TOPIC_LINK, SECOND_RUTRACKER_LINK, THIRD_TOPIC_LINK])
  expect(loadSources(db).map((source) => [source.id, source.checkedAt, source.forumId])).toEqual([
    [1, CHECK_TIME, FORUM_ID],
    [2, CHECK_TIME, FORUM_ID],
    [3, CHECK_TIME, null],
  ])
  expect(lookup.readForumIds).toEqual([FORUM_ID])
})

test('a first reading downloads the torrent also when the hash list gives the stored info hash', async () => {
  const source = createSource({ seasons: [2], provider: 'rutracker', infoHash: STORED_HASH, forumId: FORUM_ID })
  const db = openCheckDatabase({ sources: [source] })
  const torrents = { [TOPIC_LINK]: createTorrent(STORED_HASH, ['Series/Series S02E01.mkv', 'Series/Series S02E02.mkv']) }
  const lookup = createHashLookupProvider({ [FORUM_ID]: { '640001': STORED_HASH } }, torrents)
  const { services } = createCheckServices(torrents, { providers: lookup.providers })

  await runRound(db, services)

  expect(lookup.downloadedLinks).toEqual([TOPIC_LINK])
  expect(loadSources(db)[0]).toMatchObject({ areCodesRead: true, checkedAt: CHECK_TIME })
  const flags = { firstSeenAt: CHECK_TIME, isSeenWhenStored: true }
  expect(readStoredCodes(db)).toEqual([createCode(1, 1, flags), createCode(1, 2, flags)])
})

test('two sources of one forum cause one hash list read in a round', async () => {
  const sources = [
    createConfirmedSource({ forumId: FORUM_ID }),
    createSecondSource({ topicUrl: SECOND_RUTRACKER_LINK, topicKey: 'exampletracker:640002', forumId: FORUM_ID }),
  ]
  const db = openCheckDatabase({ sources })
  const lookup = createHashLookupProvider({ [FORUM_ID]: { '640001': STORED_HASH, '640002': STORED_HASH } }, {})
  const { services } = createCheckServices({}, { providers: lookup.providers })

  await runRound(db, services)

  expect(lookup.readForumIds).toEqual([FORUM_ID])
  expect(lookup.downloadedLinks).toEqual([])
  expect(loadSources(db).map((source) => source.checkedAt)).toEqual([CHECK_TIME, CHECK_TIME])
})

test('a source with no forum stores the configured forum whose hash list holds its topic', async () => {
  const db = openCheckDatabase({ sources: [createConfirmedSource()] })
  const lookup = createHashLookupProvider({ [FORUM_ID]: { '640001': STORED_HASH } }, {})
  const { services } = createCheckServices({}, { providers: lookup.providers })

  await runSourceCheckByHand(db, services, 1)

  expect(loadSources(db)[0]?.forumId).toBe(FORUM_ID)
  expect(lookup.downloadedLinks).toEqual([])
})

test('a failed hash list read is logged one time and the checks download their torrents', async () => {
  const sources = [
    createConfirmedSource({ forumId: FORUM_ID }),
    createSecondSource({ topicUrl: SECOND_RUTRACKER_LINK, topicKey: 'exampletracker:640002', forumId: FORUM_ID }),
  ]
  const db = openCheckDatabase({ sources })
  const torrents = {
    [TOPIC_LINK]: createTorrent(STORED_HASH, [FILE_01]),
    [SECOND_RUTRACKER_LINK]: createTorrent(STORED_HASH, [FILE_01]),
  }
  const failure = new OwnerError('api.rutracker.cc answered with the status 503. The service tries again in the next round.')
  const lookup = createHashLookupProvider({ [FORUM_ID]: failure }, torrents)
  const { services, logEntries } = createCheckServices(torrents, { providers: lookup.providers })

  await runRound(db, services)

  expect(lookup.downloadedLinks).toEqual([TOPIC_LINK, SECOND_RUTRACKER_LINK])
  expect(logEntries).toEqual([
    { level: 'warning', message: `The hash list of the forum ${FORUM_ID} was not read: ${failure.message}` },
  ])
})

/** Season 2 of the fixture 'two seasons' where the given episode numbers have a library file. */
function createEpisodesWithFiles(libraryFileIds: Record<number, number>) {
  return createTwoSeasons().map((episode) =>
    episode.seasonNumber === 2 && libraryFileIds[episode.episodeNumber] !== undefined
      ? { ...episode, hasFile: true, episodeFileId: libraryFileIds[episode.episodeNumber]! }
      : episode,
  )
}

test('a source replaces a file of a lower priority, and its job is a replacement of the service', async () => {
  const db = openCheckDatabase({ sources: [createConfirmedSource({ priority: 1 })] })
  const torrent = { ...createTorrent(NEW_HASH, [FILE_01]), name: 'Series S02 1080p WEB-DL' }
  const { services } = createCheckServices(
    { [TOPIC_LINK]: torrent },
    { sonarr: { getEpisodes: () => Promise.resolve(createEpisodesWithFiles({ 1: 51 })) }, jellyfin: createJellyfinOfEveryEpisode().client },
  )

  await runSourceCheckByHand(db, services, 1)

  expect(loadJobs(db)).toMatchObject([{ sourceId: 1, isReplacement: true, origin: 'service' }])
  expect(readJobCodes(db)).toEqual([['S02E01']])
})

test('a Russian subtitle file in a changed torrent stores the level of the source, and no search for the topic title runs', async () => {
  const db = openCheckDatabase({ sources: [createConfirmedSource()] })
  const torrent = createTorrent(NEW_HASH, [FILE_01, 'Series/Series - 01.rus.ass'])
  const { services } = createCheckServices({ [TOPIC_LINK]: torrent })

  await runSourceCheckByHand(db, services, 1)

  expect(loadSources(db)[0]!.subtitleLevel).toBe('knownRussian')
  expect(loadSources(db)[0]!.error).toBeNull()
})

test('a changed torrent without a Russian subtitle file leaves the level empty and makes no search for the topic title', async () => {
  const db = openCheckDatabase({ sources: [createConfirmedSource()] })
  const { services, logEntries } = createCheckServices({ [TOPIC_LINK]: createTorrent(NEW_HASH, [FILE_01, FILE_02]) })

  await runSourceCheckByHand(db, services, 1)

  expect(loadSources(db)[0]).toMatchObject({ subtitleLevel: null, infoHash: NEW_HASH })
  expect(readJobCodes(db)).toEqual([['S02E01', 'S02E02']])
  expect(logEntries.filter((entry) => entry.level === 'warning')).toEqual([])
})

// The watch state decides each replacement. These cases use the invented Jellyfin.

const SEASON_TWO = [1, 2, 3].map((episodeNumber) => ({ seasonNumber: 2, episodeNumber }))

type ReplaceCaseOptions = {
  libraryFileIds?: Record<number, number>
  areBinsSet?: boolean
  /** The info hash that the topic gives now. The default is a changed torrent. */
  torrentHash?: string
  priority?: number
  storedCodes?: StoredCode[]
  jobs?: Job[]
  extraSources?: Source[]
}

/**
 * A source with the priority 1 whose torrent has the given files. The episodes in `libraryFileIds` have a library file
 * under the given file id, and no job delivered these files.
 */
function createReplaceCase(jellyfin: JellyfinClient, names: string[], options: ReplaceCaseOptions = {}) {
  const { libraryFileIds = { 1: 51 }, torrentHash = NEW_HASH, priority = 1 } = options
  const db = openCheckDatabase({
    sources: [createConfirmedSource({ priority }), ...(options.extraSources ?? [])],
    storedCodes: options.storedCodes ?? [],
    jobs: options.jobs ?? [],
  })
  const episodes = createEpisodesWithFiles(libraryFileIds)
  const torrent = { ...createTorrent(torrentHash, names), name: 'Series S02 1080p WEB-DL' }
  const { services, logEntries } = createCheckServices(
    { [TOPIC_LINK]: torrent },
    { jellyfin, sonarr: { getEpisodes: () => Promise.resolve(episodes) } },
  )
  if (options.areBinsSet === false) services.recycleBins.librariesWithoutPath = ['Sonarr']
  return { db, services, logEntries }
}

const TWO_USERS = ['user-1', 'user-2']

/** A Jellyfin with the episodes 1 to 3 of season 2. The data of each user is given by episode number. */
function createJellyfinOfSeasonTwo(userData: Record<number, Record<string, InventedUserData>>, userIds = TWO_USERS) {
  return createInventedJellyfin({
    userIds,
    series: [
      {
        id: 'series-1',
        tvdbId: String(INVENTED_TVDB_ID),
        items: SEASON_TWO.map(({ episodeNumber }) => ({
          season: 2,
          number: episodeNumber,
          userData: userData[episodeNumber] ?? Object.fromEntries(userIds.map((id) => [id, { Played: false }])),
        })),
      },
    ],
  })
}

test('a changed torrent replaces a file that no user watched', async () => {
  const jellyfin = createJellyfinOfSeasonTwo({})
  const { db, services } = createReplaceCase(jellyfin.client, [FILE_01])

  await runSourceCheckByHand(db, services, 1)

  expect(readJobCodes(db)).toEqual([['S02E01']])
  expect(loadJobs(db)[0]).toMatchObject({ isReplacement: true, origin: 'service' })
})

test('a changed torrent keeps the file when a second user watched it', async () => {
  const jellyfin = createJellyfinOfSeasonTwo({ 1: { 'user-1': { Played: false }, 'user-2': { Played: true } } })
  const { db, services } = createReplaceCase(jellyfin.client, [FILE_01])

  await runSourceCheckByHand(db, services, 1)

  expect(loadJobs(db)).toEqual([])
})

test('a changed torrent replaces a file that a user only started', async () => {
  const jellyfin = createJellyfinOfSeasonTwo({})
  jellyfin.answers.series[0]!.items[0]!.playbackPositionTicks = 600_000_000
  const { db, services } = createReplaceCase(jellyfin.client, [FILE_01])

  await runSourceCheckByHand(db, services, 1)

  expect(readJobCodes(db)).toEqual([['S02E01']])
  expect(loadJobs(db)[0]).toMatchObject({ isReplacement: true, origin: 'service' })
})

test('a file that one user started and another user has no data for stays', async () => {
  const jellyfin = createJellyfinOfSeasonTwo({ 1: { 'user-1': { Played: false } } })
  jellyfin.answers.series[0]!.items[0]!.playbackPositionTicks = 600_000_000
  const { db, services } = createReplaceCase(jellyfin.client, [FILE_01])

  await runSourceCheckByHand(db, services, 1)

  expect(loadJobs(db)).toEqual([])
})

test('a file whose state is not known stays, and a later check replaces it on the unchanged torrent, one time', async () => {
  // User 2 has no data for the episode, so that user could have watched it.
  const jellyfin = createJellyfinOfSeasonTwo({ 1: { 'user-1': { Played: false } } })
  const { db, services } = createReplaceCase(jellyfin.client, [FILE_01], { storedCodes: [createCode(1, 1)] })

  await runSourceCheckByHand(db, services, 1)

  expect(loadJobs(db)).toEqual([])
  expect(loadSources(db)[0]!.infoHash).toBe(NEW_HASH)
  services.jellyfin = createJellyfinOfSeasonTwo({}).client
  await runSourceCheckByHand(db, services, 1)
  expect(readJobCodes(db)).toEqual([['S02E01']])
  // The job runs, then it imports. The file has the priority of the source now, so no check replaces it again.
  saveJobResult(db, loadJobs(db)[0]!.id, { state: 'imported', message: 'Imported.', failedStep: null, updatedAt: CHECK_TIME })
  await runSourceCheckByHand(db, services, 1)
  await runSourceCheckByHand(db, services, 1)
  expect(readJobCodes(db)).toEqual([['S02E01']])
})

test('a state that the page kept as unwatched does not replace a file that Jellyfin shows as watched now', async () => {
  const unwatched = createJellyfinOfSeasonTwo({})
  const { db, services } = createReplaceCase(unwatched.client, [FILE_01])
  const answer = await keepPageStates(services, { id: 101, tvdbId: INVENTED_TVDB_ID, title: 'Series' })
  expect(getWatchedNumbers(answer)).toEqual([])
  const readsOfThePage = unwatched.requests.length
  expect(readsOfThePage).toBeGreaterThan(0)
  unwatched.answers.series[0]!.items[0]!.userData = { 'user-1': { Played: true }, 'user-2': { Played: false } }

  await runSourceCheckByHand(db, services, 1)

  expect(loadJobs(db)).toEqual([])
  expect(unwatched.requests.length).toBeGreaterThan(readsOfThePage)
})

test('a state that the page kept as unwatched does not replace a file when the read for the check fails', async () => {
  const jellyfin = createJellyfinOfSeasonTwo({})
  const { db, services } = createReplaceCase(jellyfin.client, [FILE_01])
  const answer = await keepPageStates(services, { id: 101, tvdbId: INVENTED_TVDB_ID, title: 'Series' })
  expect(getWatchedNumbers(answer)).toEqual([])
  const readsOfThePage = jellyfin.requests.length
  expect(readsOfThePage).toBeGreaterThan(0)
  jellyfin.answers.failingEndpoint = 'Users'

  await runSourceCheckByHand(db, services, 1)

  expect(loadJobs(db)).toEqual([])
  expect(jellyfin.requests.length).toBeGreaterThan(readsOfThePage)
  expect(jellyfin.client.getProblem()).toMatchObject({ kind: 'readFailed' })
})

test('a watched file keeps its file, and the change is stored', async () => {
  const jellyfin = createJellyfinOfSeasonTwo({ 1: { 'user-1': { Played: true }, 'user-2': { Played: false } } })
  const { db, services } = createReplaceCase(jellyfin.client, [FILE_01])

  await runSourceCheckByHand(db, services, 1)

  expect(loadJobs(db)).toEqual([])
  expect(loadSources(db)[0]!.infoHash).toBe(NEW_HASH)
})

test('an episode that Jellyfin does not have is not replaced, and the next check replaces it when Jellyfin has it', async () => {
  const empty = createInventedJellyfin({ userIds: TWO_USERS, series: [] })
  const { db, services } = createReplaceCase(empty.client, [FILE_01], { storedCodes: [createCode(1, 1)] })

  await runSourceCheckByHand(db, services, 1)

  expect(loadJobs(db)).toEqual([])
  expect(empty.client.getProblem()).toBeNull()
  services.jellyfin = createJellyfinOfSeasonTwo({}).client
  await runSourceCheckByHand(db, services, 1)
  expect(readJobCodes(db)).toEqual([['S02E01']])
})

test('a failed read of Jellyfin replaces no file and shows the problem, and a later check replaces the file when the read works', async () => {
  const failing = createInventedJellyfin({ userIds: TWO_USERS, series: [], failingEndpoint: 'Users' })
  const { db, services, logEntries } = createReplaceCase(failing.client, [FILE_01], { storedCodes: [createCode(1, 1)] })

  await runSourceCheckByHand(db, services, 1)

  expect(loadJobs(db)).toEqual([])
  expect(failing.client.getProblem()).toMatchObject({ kind: 'readFailed' })
  expect(logEntries.filter((entry) => entry.message.includes('invented-jellyfin-key'))).toEqual([])
  services.jellyfin = createJellyfinOfSeasonTwo({}).client
  await runSourceCheckByHand(db, services, 1)
  expect(readJobCodes(db)).toEqual([['S02E01']])
})

test('the failure of one user fails the whole read, also when the other users did not watch the file', async () => {
  const jellyfin = createInventedJellyfin({
    userIds: TWO_USERS,
    series: [{ id: 'series-1', tvdbId: String(INVENTED_TVDB_ID), items: [{ season: 2, number: 1, userData: {} }] }],
    failingEndpoint: 'Shows',
  })
  const { db, services } = createReplaceCase(jellyfin.client, [FILE_01])

  await runSourceCheckByHand(db, services, 1)

  expect(loadJobs(db)).toEqual([])
})

test('an empty Jellyfin key replaces no file and sends no request', async () => {
  const { db, services } = createReplaceCase(createServices().services.jellyfin, [FILE_01])

  await runSourceCheckByHand(db, services, 1)

  expect(loadJobs(db)).toEqual([])
  expect(services.jellyfin.getProblem()).toEqual({ kind: 'keyIsEmpty', keyPageUrl: null })
})

test('a shared library file stays when one of its episodes is watched', async () => {
  const jellyfin = createJellyfinOfSeasonTwo({ 2: { 'user-1': { Played: true }, 'user-2': { Played: false } } })
  const { db, services } = createReplaceCase(jellyfin.client, [FILE_01], { libraryFileIds: { 1: 51, 2: 51 } })

  await runSourceCheckByHand(db, services, 1)

  expect(loadJobs(db)).toEqual([])
})

test('a shared library file is replaced when every episode of it is unwatched', async () => {
  const jellyfin = createJellyfinOfSeasonTwo({})
  const { db, services } = createReplaceCase(jellyfin.client, [FILE_01], { libraryFileIds: { 1: 51, 2: 51 } })

  await runSourceCheckByHand(db, services, 1)

  expect(readJobCodes(db)).toEqual([['S02E01']])
})

const BOTH_EPISODES_FILE = 'Series/Series S02E01-E02.mkv'

test('a new file over two episodes is taken only when the library file of each episode is replaceable', async () => {
  const unwatched = createReplaceCase(createJellyfinOfSeasonTwo({}).client, [BOTH_EPISODES_FILE], { libraryFileIds: { 1: 51, 2: 52 } })
  const oneWatched = createReplaceCase(
    createJellyfinOfSeasonTwo({ 2: { 'user-1': { Played: true }, 'user-2': { Played: false } } }).client,
    [BOTH_EPISODES_FILE],
    { libraryFileIds: { 1: 51, 2: 52 } },
  )

  await runSourceCheckByHand(unwatched.db, unwatched.services, 1)
  await runSourceCheckByHand(oneWatched.db, oneWatched.services, 1)

  expect(readJobCodes(unwatched.db)).toEqual([['S02E01-E02']])
  expect(loadJobs(oneWatched.db)).toEqual([])
})

test('a file for a missing episode is not taken when it also covers a watched episode, and another file is taken instead', async () => {
  // Episode 1 has a watched file. Episode 2 is missing. The first file covers both, and the second covers episode 2.
  const jellyfin = createJellyfinOfSeasonTwo({ 1: { 'user-1': { Played: true }, 'user-2': { Played: false } } })
  const { db, services } = createReplaceCase(jellyfin.client, [BOTH_EPISODES_FILE, 'Series/Series S02E02 v2.mkv'])

  await runSourceCheckByHand(db, services, 1)

  expect(readJobCodes(db)).toEqual([['S02E02']])
})

test('a file for a missing episode is not taken when it also covers an unmonitored episode with a library file', async () => {
  const { db, services } = createReplaceCase(createJellyfinOfSeasonTwo({}).client, [BOTH_EPISODES_FILE, 'Series/Series S02E02 v2.mkv'])
  const episodes = createEpisodesWithFiles({ 1: 51 }).map((episode) =>
    episode.seasonNumber === 2 && episode.episodeNumber === 1 ? { ...episode, monitored: false } : episode,
  )
  services.sonarr.getEpisodes = () => Promise.resolve(episodes)

  await runSourceCheckByHand(db, services, 1)

  expect(readJobCodes(db)).toEqual([['S02E02']])
})

test('a download of missing episodes that replaces nothing works when Jellyfin fails, and sends no request', async () => {
  const failing = createInventedJellyfin({ userIds: TWO_USERS, series: [], failingEndpoint: 'Users' })
  const { db, services } = createReplaceCase(failing.client, [FILE_02])

  await runSourceCheckByHand(db, services, 1)

  expect(readJobCodes(db)).toEqual([['S02E02']])
  expect(failing.requests).toEqual([])
})

test('a check reads Jellyfin one time for all episodes of the series, and sends the key only in the header', async () => {
  const jellyfin = createJellyfinOfSeasonTwo({})
  const { db, services } = createReplaceCase(jellyfin.client, [FILE_01, FILE_02], { libraryFileIds: { 1: 51, 2: 52 } })

  await runSourceCheckByHand(db, services, 1)

  const urls = jellyfin.requests.map((request) => request.url)
  expect(urls.filter((url) => url.includes('/Users'))).toHaveLength(1)
  expect(urls.filter((url) => url.includes('/Shows/'))).toHaveLength(TWO_USERS.length)
  expect(urls.some((url) => url.includes('invented-jellyfin-key'))).toBe(false)
  expect(new Set(jellyfin.requests.map((request) => request.authorization))).toEqual(
    new Set(['MediaBrowser Token="invented-jellyfin-key"']),
  )
})

test('a check of a source that can replace no file sends no request to Jellyfin', async () => {
  const jellyfin = createJellyfinOfSeasonTwo({})
  // The priority 0 is not higher than the priority of a file without a job.
  const { db, services } = createReplaceCase(jellyfin.client, [FILE_01], { priority: 0 })

  await runSourceCheckByHand(db, services, 1)

  expect(loadJobs(db)).toEqual([])
  expect(jellyfin.requests).toEqual([])
})

// The recycle bins. Without them no automatic work replaces a file.

test('without a recycle bin path in Sonarr no request goes to Jellyfin, and the change is stored', async () => {
  const jellyfin = createJellyfinOfSeasonTwo({})
  const { db, services } = createReplaceCase(jellyfin.client, [FILE_01], { areBinsSet: false })

  await runSourceCheckByHand(db, services, 1)

  expect(loadJobs(db)).toEqual([])
  expect(jellyfin.requests).toEqual([])
  expect(loadSources(db)[0]!.infoHash).toBe(NEW_HASH)
})

test('without a recycle bin path a changed torrent takes only a missing episode, and a later check replaces the file one time', async () => {
  const jellyfin = createJellyfinOfSeasonTwo({})
  const { db, services } = createReplaceCase(jellyfin.client, [FILE_01, FILE_02], {
    areBinsSet: false,
    storedCodes: [createCode(1, 1)],
  })

  await runSourceCheckByHand(db, services, 1)

  expect(readJobCodes(db)).toEqual([['S02E02']])
  expect(loadJobs(db)).toMatchObject([{ isReplacement: false }])
  expect(loadSources(db)[0]!.infoHash).toBe(NEW_HASH)
  expect(jellyfin.requests).toEqual([])

  // The torrent stays the same. Only the recycle bins change.
  services.recycleBins.librariesWithoutPath = []
  await runSourceCheckByHand(db, services, 1)

  expect(readJobCodes(db)).toEqual([['S02E02'], ['S02E01']])
  expect(loadJobs(db)[1]).toMatchObject({ isReplacement: true })
  saveJobResult(db, loadJobs(db)[1]!.id, { state: 'imported', message: 'Imported.', failedStep: null, updatedAt: CHECK_TIME })
  await runSourceCheckByHand(db, services, 1)
  expect(readJobCodes(db)).toEqual([['S02E02'], ['S02E01']])
})

test('without a recycle bin path an unchanged torrent downloads no torrent file and reads no Jellyfin in each round', async () => {
  const jellyfin = createJellyfinOfSeasonTwo({})
  const source = createConfirmedSource({ priority: 1, forumId: FORUM_ID })
  const db = openCheckDatabase({ sources: [source], storedCodes: [createCode(1, 1)] })
  const torrents = { [TOPIC_LINK]: createTorrent(STORED_HASH, [FILE_01]) }
  const lookup = createHashLookupProvider({ [FORUM_ID]: { '640001': STORED_HASH } }, torrents)
  const { services } = createCheckServices(torrents, {
    providers: lookup.providers,
    jellyfin: jellyfin.client,
    sonarr: { getEpisodes: () => Promise.resolve(createEpisodesWithFiles({ 1: 51 })) },
  })
  services.recycleBins.librariesWithoutPath = ['Sonarr']

  await runRound(db, services)
  await runRound(db, services)

  expect(lookup.downloadedLinks).toEqual([])
  expect(jellyfin.requests).toEqual([])
})

test('an unchanged torrent whose replacement the watch state stops downloads no torrent file, and a later round replaces it', async () => {
  const jellyfin = createJellyfinOfSeasonTwo({ 1: { 'user-1': { Played: true }, 'user-2': { Played: false } } })
  const source = createConfirmedSource({ priority: 1, forumId: FORUM_ID })
  const db = openCheckDatabase({ sources: [source], storedCodes: [createCode(1, 1)] })
  const torrents = { [TOPIC_LINK]: createTorrent(STORED_HASH, [FILE_01]) }
  const lookup = createHashLookupProvider({ [FORUM_ID]: { '640001': STORED_HASH } }, torrents)
  const { services } = createCheckServices(torrents, {
    providers: lookup.providers,
    jellyfin: jellyfin.client,
    sonarr: { getEpisodes: () => Promise.resolve(createEpisodesWithFiles({ 1: 51 })) },
  })

  await runRound(db, services)
  await runRound(db, services)

  expect(lookup.downloadedLinks).toEqual([])
  expect(loadJobs(db)).toEqual([])
  expect(jellyfin.requests.length).toBeGreaterThan(0)

  services.jellyfin = createJellyfinOfSeasonTwo({}).client
  await runRound(db, services)

  expect(lookup.downloadedLinks).toEqual([TOPIC_LINK])
  expect(readJobCodes(db)).toEqual([['S02E01']])
})

test('a failed job of a changed torrent does not start again at the next checks', async () => {
  const jellyfin = createJellyfinOfSeasonTwo({})
  const { db, services } = createReplaceCase(jellyfin.client, [FILE_01, FILE_02], { storedCodes: [createCode(1, 1)] })

  await runSourceCheckByHand(db, services, 1)
  expect(readJobCodes(db)).toEqual([['S02E01', 'S02E02']])
  saveJobResult(db, loadJobs(db)[0]!.id, { state: 'failed', message: 'Sonarr rejected the file.', failedStep: 'import', updatedAt: CHECK_TIME })
  await runSourceCheckByHand(db, services, 1)
  await runSourceCheckByHand(db, services, 1)

  expect(readJobCodes(db)).toEqual([['S02E01', 'S02E02']])
})

// Priorities.

test('a change of the priority replaces a file on an unchanged torrent, and an equal priority does not', async () => {
  const other = createSecondSource({ priority: 1 })
  const job = createJob({ id: 1, state: 'imported', episodeIds: [2001], sourceId: 2 })
  const { db, services } = createReplaceCase(createJellyfinOfSeasonTwo({}).client, [FILE_01], {
    torrentHash: STORED_HASH,
    storedCodes: [createCode(1, 1)],
    jobs: [job],
    extraSources: [other],
  })

  await runSourceCheckByHand(db, services, 1)
  expect(loadJobs(db)).toHaveLength(1)

  savePriority(db, 1, 2)
  await runSourceCheckByHand(db, services, 1)
  expect(readJobCodes(db)).toEqual([['S02E01'], ['S02E01']])
  expect(loadJobs(db)[1]).toMatchObject({ sourceId: 1, isReplacement: true })

  // The job of the source with the higher priority runs. The next checks find the file under the same priority.
  saveJobResult(db, loadJobs(db)[1]!.id, { state: 'imported', message: 'Imported.', failedStep: null, updatedAt: CHECK_TIME })
  await runSourceCheckByHand(db, services, 1)
  expect(loadJobs(db)).toHaveLength(2)
})

test('two sources with an equal priority never replace the files of each other', async () => {
  const { db, services } = createReplaceCase(createJellyfinOfSeasonTwo({}).client, [FILE_01], {
    storedCodes: [createCode(1, 1), createCode(2, 1)],
    extraSources: [createSecondSource({ priority: 1 })],
    torrentHash: STORED_HASH,
  })
  // Both topics give the same torrent.
  services.providers = createProviderRegistry(
    [
      createInventedProvider('rutracker', () =>
        Promise.resolve({ torrent: createTorrent(STORED_HASH, [FILE_01]), torrentBytes: TORRENT_BYTES, downloadUrl: JACKETT_LINK }),
      ),
    ],
    failTheCase,
  )

  for (let round = 0; round < 3; round += 1) {
    await runRound(db, services)
    for (const running of loadJobs(db).filter((job) => job.state === 'downloading')) {
      saveJobResult(db, running.id, { state: 'imported', message: 'Imported.', failedStep: null, updatedAt: CHECK_TIME })
    }
  }

  expect(loadJobs(db)).toHaveLength(1)
})

test('a disabled source protects its file with its priority and takes nothing', async () => {
  const disabled = createSecondSource({ priority: 3, isPaused: true })
  const job = createJob({ id: 1, state: 'imported', episodeIds: [2001], sourceId: 2 })
  const { db, services } = createReplaceCase(createJellyfinOfSeasonTwo({}).client, [FILE_01], {
    priority: 2,
    jobs: [job],
    extraSources: [disabled],
  })

  await runRound(db, services)

  expect(loadJobs(db)).toHaveLength(1)
  expect(loadSources(db).find((source) => source.id === 2)!.checkedAt).toBe(EARLIER_CHECK_TIME)
})

test('the file of a deleted source has the priority 0, and the file of a one-off download of the owner has the priority 1', async () => {
  const deleted = createJob({ id: 1, state: 'imported', episodeIds: [2001], origin: 'owner', siteName: 'exampletracker' })
  const oneOff = createJob({ id: 2, state: 'imported', episodeIds: [2002], origin: 'owner' })
  const { db, services } = createReplaceCase(createJellyfinOfSeasonTwo({}).client, [FILE_01, FILE_02], {
    libraryFileIds: { 1: 51, 2: 52 },
    jobs: [deleted, oneOff],
  })

  await runSourceCheckByHand(db, services, 1)

  expect(readJobCodes(db).slice(2)).toEqual([['S02E01']])
})

test('a followed series checks its sources by priority and then by rank', async () => {
  const first = createConfirmedSource({ priority: 0 })
  const second = createSecondSource({ priority: 2 })
  const third = createConfirmedSource({ id: 3, rank: 3, priority: 2, topicUrl: THIRD_TOPIC_LINK, topicKey: 'thirdtracker:31' })
  const db = openCheckDatabase({ sources: [first, second, third] })
  const { services } = createCheckServices({
    [TOPIC_LINK]: createTorrent(STORED_HASH, [FILE_01]),
    [SECOND_TOPIC_LINK]: createTorrent(STORED_HASH, [FILE_01]),
    [THIRD_TOPIC_LINK]: createTorrent(STORED_HASH, [FILE_01]),
  })

  const results = await runCheckNow(db, services, 101)

  expect(results.map((result) => result.sourceId)).toEqual([2, 3, 1])
})

// The job that delivered a file, and partly imported jobs. Jobs import through advanceJobs, and checks run after that.

const COMPLETE_TORRENT = {
  infoHash: STORED_HASH,
  name: 'Series',
  category: 'ongoarr',
  progress: 1,
  size: 2000,
  state: 'stalledUP',
  addedAt: null,
  seedCount: null,
  savePath: '/downloads/ongoarr',
  tracker: '',
}

type LibraryOptions = {
  /** Sonarr rejects the file with this name. */
  rejectedFileName?: string
  /** The import command runs for these episodes, and Sonarr keeps their old file. */
  unchangedEpisodeIds?: number[]
}

/** A Sonarr whose episodes change when an import command runs, so a later check sees the new files. */
function createLibrary(libraryFileIds: Record<number, number>, { rejectedFileName, unchangedEpisodeIds = [] }: LibraryOptions = {}) {
  let episodes = createEpisodesWithFiles(libraryFileIds)
  const sonarr: NonNullable<GivenServices['sonarr']> = {
    getEpisodes: () => Promise.resolve(episodes),
    getEpisodesByIds: (episodeIds) => Promise.resolve(episodes.filter((episode) => episodeIds.includes(episode.id))),
    sendImportCheck: (check) =>
      Promise.resolve({
        quality: { quality: { id: 3, name: 'WEBDL-1080p' }, revision: { version: 1, real: 0, isRepack: false } },
        languages: [{ id: 8, name: 'Japanese' }],
        rejections: rejectedFileName !== undefined && check.path.endsWith(rejectedFileName) ? [{ reason: 'The file is a sample.' }] : [],
      }),
    runCommand: (command) => {
      const importedIds = (command as ImportCommand).files.flatMap((item) => item.episodeIds)
      episodes = episodes.map((episode) =>
        importedIds.includes(episode.id) && !unchangedEpisodeIds.includes(episode.id)
          ? { ...episode, hasFile: true, episodeFileId: (episode.episodeFileId ?? 0) + 100 }
          : episode,
      )
      return Promise.resolve({ id: 1, status: 'completed' })
    },
  }
  return { sonarr, getEpisodes: () => episodes }
}

/** The services of a check whose torrents are complete in qBittorrent, so that advanceJobs imports each job. */
function createImportServices(torrents: Record<string, Torrent>, library: ReturnType<typeof createLibrary>) {
  return createCheckServices(torrents, {
    sonarr: library.sonarr,
    jellyfin: createJellyfinOfSeasonTwo({}).client,
    qbittorrent: { getTorrent: () => Promise.resolve(COMPLETE_TORRENT), startTorrent: () => Promise.resolve() },
  })
}

function getWinnerName(db: Db, episodes: readonly Episode[], episodeId: number): string | null {
  const statuses = new Map(episodes.map((episode) => [episode.id, getEpisodeStatus(episode, new Date(CHECK_TIME), new Set())]))
  const statistics = getFollowedSeriesStatistics({
    sources: loadSources(db),
    storedCodes: readStoredCodes(db),
    jobs: loadJobs(db).map(parseJob),
    episodes,
    statuses,
    now: new Date(CHECK_TIME),
  })
  return statistics.episodes.get(episodeId)!.winnerName
}

const DAY_ONE = '2026-10-10T08:00:00+00:00'
const DAY_ONE_LATER = '2026-10-10T09:00:00+00:00'
const DAY_TWO = '2026-10-11T08:00:00+00:00'
const DAY_TWO_LATER = '2026-10-11T09:00:00+00:00'

test('a job that the owner retried and that imports last delivered the file, so its source decides the priority and the winner', async () => {
  // The source with the priority 3 has the older job, which failed. The nyaa job (priority 0) imported the file.
  const failedJob = createJob({
    id: 1, state: 'failed', failedStep: 'import', sourceId: 1, siteName: 'exampletracker', origin: 'service',
    isReplacement: true, episodeIds: [2001], createdAt: DAY_ONE, updatedAt: DAY_ONE_LATER,
  })
  const nyaaJob = createJob({ id: 2, origin: 'nyaa', episodeIds: [2001], createdAt: DAY_TWO, updatedAt: DAY_TWO_LATER })
  const db = openCheckDatabase({
    sources: [createConfirmedSource({ priority: 3 }), createSecondSource({ priority: 2 })],
    storedCodes: [createCode(1, 1), createCode(2, 1)],
    jobs: [failedJob, nyaaJob],
  })
  const library = createLibrary({ 1: 51 })
  const torrents = { [TOPIC_LINK]: createTorrent(STORED_HASH, [FILE_01]), [SECOND_TOPIC_LINK]: createTorrent(STORED_HASH, [FILE_01]) }
  const { services, qbittorrentEntries } = createImportServices(torrents, library)

  await retryJob(db, services, 1)
  await advanceJobs(db, services)
  await runRound(db, services)

  expect(loadJobs(db).map((job) => [job.id, job.state])).toEqual([[1, 'imported'], [2, 'imported']])
  // The source with the priority 2 is between nyaa and the source with the priority 3, and it replaces nothing.
  expect(qbittorrentEntries.size).toBe(0)
  expect(getWinnerName(db, library.getEpisodes(), 2001)).toBe('exampletracker')
})

test('a retried job of a low priority that imports last delivered the file, and a source of a higher priority replaces it', async () => {
  // The failed nyaa job is the older job. The job of the source with the priority 3 imported the file before the retry.
  const failedNyaaJob = createJob({
    id: 1, state: 'failed', failedStep: 'import', origin: 'nyaa', isReplacement: true, episodeIds: [2001],
    createdAt: DAY_ONE, updatedAt: DAY_ONE_LATER,
  })
  const sourceJob = createJob({
    id: 2, sourceId: 1, siteName: 'exampletracker', origin: 'service', episodeIds: [2001], createdAt: DAY_TWO, updatedAt: DAY_TWO_LATER,
  })
  const db = openCheckDatabase({
    sources: [createConfirmedSource({ priority: 3 })],
    storedCodes: [createCode(1, 1)],
    jobs: [failedNyaaJob, sourceJob],
  })
  const library = createLibrary({ 1: 51 })
  const { services } = createImportServices({ [TOPIC_LINK]: createTorrent(STORED_HASH, [FILE_01]) }, library)

  await retryJob(db, services, 1)
  await advanceJobs(db, services)
  expect(getWinnerName(db, library.getEpisodes(), 2001)).toBeNull()
  await runRound(db, services)

  expect(loadJobs(db).map((job) => [job.id, job.state, job.sourceId])).toEqual([[1, 'imported', null], [2, 'imported', 1], [3, 'downloading', 1]])
  expect(loadJobs(db)[2]).toMatchObject({ isReplacement: true, origin: 'service' })
})

type PartialImportOptions = LibraryOptions & {
  /** The info hash of the torrent of the source with the priority 3. The default is an unchanged torrent. */
  torrentHash?: string
  /** The files of the replacement job. The default is one file for each of the episodes 1 and 2. */
  files?: { name: string; code: string; episode_ids: number[] }[]
}

/**
 * The files of the episodes 1 and 2 came from the paused source 3 (priority 1). The job 2 of the source 1 (priority 3)
 * replaces them. The source 2 (priority 2) can take a file of a lower priority.
 */
async function importPartialJob({ torrentHash = STORED_HASH, files, ...libraryOptions }: PartialImportOptions = {}) {
  const thirdSource = createSecondSource({
    id: 3, rank: 3, priority: 1, isPaused: true, topicUrl: THIRD_TOPIC_LINK, topicKey: 'thirdtracker:31',
  })
  const oldJob = createJob({ id: 1, sourceId: 3, siteName: 'thirdtracker', origin: 'service', episodeIds: [2001, 2002], createdAt: DAY_ONE, updatedAt: DAY_ONE_LATER })
  const replacement = createJob({
    id: 2, state: 'downloading', sourceId: 1, siteName: 'exampletracker', origin: 'service', isReplacement: true,
    episodeIds: [2001, 2002], createdAt: DAY_TWO, updatedAt: DAY_TWO,
    ...(files === undefined ? {} : { files: JSON.stringify(files) }),
  })
  const db = openCheckDatabase({
    sources: [createConfirmedSource({ priority: 3 }), createSecondSource({ priority: 2 }), thirdSource],
    storedCodes: [createCode(1, 1), createCode(1, 2), createCode(2, 1), createCode(2, 2)],
    jobs: [oldJob, replacement],
  })
  const library = createLibrary({ 1: 51, 2: 52 }, libraryOptions)
  const torrents = {
    [TOPIC_LINK]: createTorrent(torrentHash, [FILE_01, FILE_02]),
    [SECOND_TOPIC_LINK]: createTorrent(STORED_HASH, [FILE_01, FILE_02]),
  }
  const { services } = createImportServices(torrents, library)
  await advanceJobs(db, services)
  return { db, services, library }
}

test('a replacement job that imports one of two episodes counts only that episode, and its source gets the failed mark on the other', async () => {
  const { db } = await importPartialJob({ rejectedFileName: 'S02E02.mkv' })

  expect(loadJobs(db)[1]).toMatchObject({ state: 'imported', importedEpisodeIds: [2001] })
  expect(loadJobs(db)[1]!.message).toContain('Imported S02E01.')
  expect(readStoredCodes(db).map((code) => [code.sourceId, code.episodeNumber, code.isFailed])).toEqual([
    [1, 1, false],
    [1, 2, true],
    [2, 1, false],
    [2, 2, false],
  ])
})

test('the skipped episode keeps the priority of its old file, so the source of the new job does not download it again and another source replaces it', async () => {
  const { db, services } = await importPartialJob({ rejectedFileName: 'S02E02.mkv' })

  await runRound(db, services)

  // The old file of episode 2 has the priority 1. The source with the priority 3 has the mark, and the source with the priority 2 is above the file.
  expect(loadJobs(db).slice(2)).toMatchObject([{ id: 3, sourceId: 2, isReplacement: true }])
  expect(readJobCodes(db).slice(2)).toEqual([['S02E02']])
})

test('a changed torrent takes the skipped episode again, and the file that the job delivered stays', async () => {
  const { db, services } = await importPartialJob({ rejectedFileName: 'S02E02.mkv', torrentHash: NEW_HASH })

  await runRound(db, services)

  expect(loadJobs(db).slice(2)).toMatchObject([{ id: 3, sourceId: 1, isReplacement: true }])
  expect(readJobCodes(db).slice(2)).toEqual([['S02E02']])
  expect(readStoredCodes(db).filter((code) => code.sourceId === 1).map((code) => code.isFailed)).toEqual([false, false])
})

test('an episode whose file id did not change in the import command counts as not imported', async () => {
  const { db, services } = await importPartialJob({ unchangedEpisodeIds: [2002] })

  expect(loadJobs(db)[1]).toMatchObject({ state: 'imported', importedEpisodeIds: [2001] })
  expect(readStoredCodes(db).filter((code) => code.sourceId === 1).map((code) => code.isFailed)).toEqual([false, true])

  await runRound(db, services)

  expect(loadJobs(db).slice(2)).toMatchObject([{ id: 3, sourceId: 2 }])
})

test('one file that holds two episodes and imports for only one of them gives the failed mark to the other episode only', async () => {
  const bothEpisodes = [{ name: 'Series/Series - 01-02.mkv', code: 'S02E01-E02', episode_ids: [2001, 2002] }]
  const { db } = await importPartialJob({ files: bothEpisodes, unchangedEpisodeIds: [2002] })

  expect(loadJobs(db)[1]).toMatchObject({ state: 'imported', importedEpisodeIds: [2001] })
  expect(readStoredCodes(db).filter((code) => code.sourceId === 1).map((code) => code.isFailed)).toEqual([false, true])
})

test('a job that imports every episode stores them all and gives no failed mark', async () => {
  const { db } = await importPartialJob()

  expect(loadJobs(db)[1]).toMatchObject({ state: 'imported', importedEpisodeIds: [2001, 2002] })
  expect(readStoredCodes(db).every((code) => !code.isFailed)).toBe(true)
})
