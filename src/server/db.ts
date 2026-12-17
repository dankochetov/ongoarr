import { Database } from 'bun:sqlite'
import { and, eq, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/bun-sqlite'
import { migrate } from 'drizzle-orm/bun-sqlite/migrator'
import { join } from 'node:path'
import type { CheckedFields } from './checks'
import { OwnerError } from './errors'
import { parseJob, parseStoredFiles } from './jobs'
import { getProviderName } from './providers/provider'
import * as schema from './schema'
import type { FollowedMovie, FollowedSeries, Job, Source, StoredCode } from './schema'
import { removeSecrets } from './secrets'
import {
  findSourceOfNewTorrent,
  getFollowPlan,
  getMovedRanks,
  getReleaseKey,
  getRemovalPlan,
  getSiteName,
  getSource,
} from './sources'
import type { MoveDirection, NewSource } from './sources'
import { getCoveredCodes, getSkippedCodes } from './stored-codes'

export const MIGRATIONS_FOLDER = join(import.meta.dir, '../../drizzle')

const MIGRATIONS_TABLE = '__drizzle_migrations'

export type Db = ReturnType<typeof openDatabase>

export function openDatabase(path: string) {
  const connection = new Database(path)
  // Another process, for example the sqlite3 tool, can hold a lock on the file. The driver does not wait by default.
  connection.run('PRAGMA busy_timeout = 30000')
  return drizzle(connection, { schema })
}

function countAppliedMigrations(db: Db): number {
  const tables = db.all(sql`select name from sqlite_master where name = ${MIGRATIONS_TABLE}`)
  if (tables.length === 0) return 0
  return db.all<{ count: number }>(sql`select count(*) as count from ${sql.identifier(MIGRATIONS_TABLE)}`)[0]!.count
}

/**
 * Returns the number of migrations that this call applied.
 * Drizzle runs all pending migrations in one transaction, so a failure rolls back every one of them.
 */
export function applyMigrations(db: Db, migrationsFolder = MIGRATIONS_FOLDER): number {
  const countBefore = countAppliedMigrations(db)
  migrate(db, { migrationsFolder, migrationsTable: MIGRATIONS_TABLE })
  return countAppliedMigrations(db) - countBefore
}

export function loadSources(db: Db): Source[] {
  return db.select().from(schema.sources).all()
}

export function loadFollowedSeriesIds(db: Db): number[] {
  const { followedSeries } = schema
  return db
    .select({ seriesId: followedSeries.seriesId })
    .from(followedSeries)
    .orderBy(followedSeries.seriesId)
    .all()
    .map((row) => row.seriesId)
}

export function loadFollowedSeries(db: Db): FollowedSeries[] {
  return db.select().from(schema.followedSeries).orderBy(schema.followedSeries.seriesId).all()
}

/** Stores the time of the last daily search of a followed series. */
export function saveSeriesSearchTime(db: Db, seriesId: number, searchedAt: string): void {
  const { followedSeries } = schema
  db.update(followedSeries).set({ searchedAt }).where(eq(followedSeries.seriesId, seriesId)).run()
}

export function saveSeriesStalled(db: Db, seriesId: number, wasStalled: boolean): void {
  const { followedSeries } = schema
  db.update(followedSeries).set({ wasStalled }).where(eq(followedSeries.seriesId, seriesId)).run()
}

/**
 * A series that is followed already keeps the time when its following started and its nyaa values. A series that
 * follows again after its end gets the default nyaa values, because the end removed the row.
 */
export function saveFollowing(
  db: Db,
  seriesId: number,
  startedAt: string,
  nyaa: { nyaaPriority?: number | undefined; isNyaaEnabled?: boolean | undefined } = {},
): void {
  db.insert(schema.followedSeries).values({ seriesId, startedAt, ...nyaa }).onConflictDoNothing().run()
}

/** Stores the given nyaa values of a followed series. A series that is not followed is refused. */
export function saveNyaaSettings(
  db: Db,
  seriesId: number,
  { priority, isEnabled }: { priority?: number | undefined; isEnabled?: boolean | undefined },
): void {
  const { followedSeries } = schema
  const values = {
    ...(priority === undefined ? {} : { nyaaPriority: priority }),
    ...(isEnabled === undefined ? {} : { isNyaaEnabled: isEnabled }),
  }
  const stored = db.update(followedSeries).set(values).where(eq(followedSeries.seriesId, seriesId)).returning().all()
  if (stored.length === 0) {
    throw new OwnerError(`The series ${seriesId} is not followed. Reload the page and try again.`, 404)
  }
}

export function loadFollowedMovieIds(db: Db): number[] {
  const { followedMovies } = schema
  return db
    .select({ movieId: followedMovies.movieId })
    .from(followedMovies)
    .orderBy(followedMovies.movieId)
    .all()
    .map((row) => row.movieId)
}

/** The time of the last daily search of each followed movie that had one. */
export function loadMovieSearchTimes(db: Db): Map<number, string> {
  const { followedMovies } = schema
  const rows = db
    .select({ movieId: followedMovies.movieId, searchedAt: followedMovies.searchedAt })
    .from(followedMovies)
    .all()
  return new Map(rows.flatMap((row) => (row.searchedAt === null ? [] : [[row.movieId, row.searchedAt] as const])))
}

export function loadFollowedMovies(db: Db): FollowedMovie[] {
  return db.select().from(schema.followedMovies).orderBy(schema.followedMovies.movieId).all()
}

/** Stores the time of the last daily search of a followed movie. */
export function saveMovieSearchTime(db: Db, movieId: number, searchedAt: string): void {
  const { followedMovies } = schema
  db.update(followedMovies).set({ searchedAt }).where(eq(followedMovies.movieId, movieId)).run()
}

export function saveMovieFirstReadDone(db: Db, movieId: number): void {
  const { followedMovies } = schema
  db.update(followedMovies).set({ isFirstReadDone: true }).where(eq(followedMovies.movieId, movieId)).run()
}

/** A movie that is followed already keeps the time when its following started. */
export function saveMovieFollowing(db: Db, movieId: number, startedAt: string): void {
  db.insert(schema.followedMovies).values({ movieId, startedAt }).onConflictDoNothing().run()
}

export function saveMovieUnfollow(db: Db, movieId: number): void {
  db.delete(schema.followedMovies).where(eq(schema.followedMovies.movieId, movieId)).run()
}

export type SearchTitleItemKind = (typeof schema.searchTitles.$inferSelect)['itemKind']

export function loadOwnerSearchTitles(db: Db, itemKind: SearchTitleItemKind, itemId: number): string[] {
  const { searchTitles } = schema
  const row = db
    .select({ titles: searchTitles.titles })
    .from(searchTitles)
    .where(and(eq(searchTitles.itemKind, itemKind), eq(searchTitles.itemId, itemId)))
    .get()
  return row?.titles ?? []
}

/** The titles replace the stored titles of the item. An empty list removes the row. */
export function saveOwnerSearchTitles(db: Db, itemKind: SearchTitleItemKind, itemId: number, titles: readonly string[]): void {
  const { searchTitles } = schema
  if (titles.length === 0) {
    db.delete(searchTitles)
      .where(and(eq(searchTitles.itemKind, itemKind), eq(searchTitles.itemId, itemId)))
      .run()
    return
  }
  db.insert(searchTitles)
    .values({ itemKind, itemId, titles: [...titles] })
    .onConflictDoUpdate({ target: [searchTitles.itemKind, searchTitles.itemId], set: { titles: [...titles] } })
    .run()
}

/** The settings key that records the first start with Radarr. */
const MONITORED_MOVIES_FOLLOWED_KEY = 'monitored_movies_followed_at'

/**
 * On the first start with Radarr, each movie that Radarr monitors becomes a followed movie. A later start reads
 * nothing from Radarr. A failed read stores nothing, so the next start tries again.
 */
export async function followMonitoredMoviesOnFirstStart(
  db: Db,
  getMovies: () => Promise<readonly { id: number; isMonitored: boolean }[]>,
  startedAt: string,
): Promise<void> {
  const { settings } = schema
  if (db.select().from(settings).where(eq(settings.key, MONITORED_MOVIES_FOLLOWED_KEY)).get() !== undefined) return
  const movies = await getMovies()
  db.transaction((transaction) => {
    for (const movie of movies.filter((item) => item.isMonitored)) {
      transaction.insert(schema.followedMovies).values({ movieId: movie.id, startedAt }).onConflictDoNothing().run()
    }
    transaction.insert(settings).values({ key: MONITORED_MOVIES_FOLLOWED_KEY, value: startedAt }).run()
  })
}

export function loadJobs(db: Db): Job[] {
  return db.select().from(schema.jobs).all()
}

/**
 * Returns the id of the stored job. A source can be removed while its job starts, so the job of a source that is
 * gone is stored without the source id.
 */
export function saveJob(db: Db, job: Omit<Job, 'id'>): number {
  const { sources } = schema
  return db.transaction((transaction) => {
    const source =
      job.sourceId === null
        ? undefined
        : transaction.select({ id: sources.id }).from(sources).where(eq(sources.id, job.sourceId)).get()
    return insertJob(transaction, { ...job, sourceId: source?.id ?? null })
  })
}

/**
 * A job of a source that ends as failed gives the failed mark to each stored code of that source that it covers. A job
 * that imported only some of its episodes gives the mark to the codes of the other episodes. The mark is stored in the
 * transaction of the result, so no check reads the job without the mark.
 */
export function saveJobResult(
  db: Db,
  jobId: number,
  result: Pick<Job, 'state' | 'message' | 'failedStep' | 'updatedAt'> & Partial<Pick<Job, 'importedEpisodeIds'>>,
): void {
  const { jobs, storedCodes } = schema
  db.transaction((transaction) => {
    const fields = { ...result, importedEpisodeIds: result.importedEpisodeIds ?? null }
    const job = transaction.update(jobs).set(fields).where(eq(jobs.id, jobId)).returning().get()
    if (job === undefined || job.sourceId === null) return
    const codesOfSource = transaction.select().from(storedCodes).where(eq(storedCodes.sourceId, job.sourceId)).all()
    const markedCodes =
      job.state === 'failed'
        ? getCoveredCodes(codesOfSource, parseJob(job).codes)
        : job.state === 'imported' && job.importedEpisodeIds !== null
          ? getSkippedCodes(codesOfSource, parseStoredFiles(job.files), job.importedEpisodeIds)
          : []
    for (const code of markedCodes) {
      const isSameCode = and(
        eq(storedCodes.sourceId, code.sourceId),
        eq(storedCodes.seasonNumber, code.seasonNumber),
        eq(storedCodes.episodeNumber, code.episodeNumber),
      )
      transaction.update(storedCodes).set({ isFailed: true }).where(isSameCode).run()
    }
  })
}

/**
 * The same job runs again. Its creation time and its origin stay, so a retry does not make the job newer. Only the
 * owner retries a job, so the job is marked as retried by the owner. The job delivers nothing until it imports again.
 */
export function saveRetry(db: Db, jobId: number, updatedAt: string): void {
  const { jobs } = schema
  const runningFields = {
    state: 'downloading' as const,
    message: null,
    failedStep: null,
    importedEpisodeIds: null,
    updatedAt,
    isRetriedByOwner: true,
  }
  db.update(jobs).set(runningFields).where(eq(jobs.id, jobId)).run()
}

export function loadStoredCodes(db: Db, sourceId: number): StoredCode[] {
  return db.select().from(schema.storedCodes).where(eq(schema.storedCodes.sourceId, sourceId)).all()
}

/** The time at which the migration converted the data of an existing database. A new installation has no such time. */
export function loadMigrationTime(db: Db): string | null {
  const { settings } = schema
  return db.select().from(settings).where(eq(settings.key, 'migrated_at')).get()?.value ?? null
}

type Transaction = Parameters<Parameters<Db['transaction']>[0]>[0]

/** A release that becomes a source or a job of an item is no longer a candidate of that item. */
function deleteCandidatesOfRelease(
  transaction: Transaction,
  item: { itemKind: 'series' | 'movie'; itemId: number },
  release: Pick<Source, 'topicKey' | 'infoHash'>,
): void {
  const { candidates } = schema
  const releaseKey = getReleaseKey(release)
  const matches = [
    ...(releaseKey === null ? [] : [eq(candidates.releaseKey, releaseKey)]),
    ...(release.infoHash === null ? [] : [eq(candidates.infoHash, release.infoHash)]),
  ]
  if (matches.length === 0) return
  transaction
    .delete(candidates)
    .where(and(eq(candidates.itemKind, item.itemKind), eq(candidates.itemId, item.itemId), or(...matches)))
    .run()
}

function insertJob(transaction: Transaction, job: Omit<Job, 'id'>): number {
  const item =
    job.seriesId === null ? { itemKind: 'movie' as const, itemId: job.movieId! } : { itemKind: 'series' as const, itemId: job.seriesId }
  deleteCandidatesOfRelease(transaction, item, { topicKey: null, infoHash: job.infoHash })
  return transaction.insert(schema.jobs).values(job).returning({ id: schema.jobs.id }).get().id
}

/**
 * Sets the fields of a source. Given stored codes replace the stored codes of the source as one set, and with them
 * every failed mark. With null the stored codes stay. Returns false for a source that does not exist.
 */
function setSourceFieldsAndCodes(
  transaction: Transaction,
  sourceId: number,
  fields: Partial<Source>,
  newStoredCodes: readonly StoredCode[] | null,
): boolean {
  const { sources, storedCodes } = schema
  const stored = transaction.update(sources).set(fields).where(eq(sources.id, sourceId)).returning().all()
  if (stored.length === 0) return false
  if (newStoredCodes !== null) {
    transaction.delete(storedCodes).where(eq(storedCodes.sourceId, sourceId)).run()
    if (newStoredCodes.length > 0) transaction.insert(storedCodes).values([...newStoredCodes]).run()
  }
  return true
}

/**
 * Stores the fields of a source after its check, and the job that the check started, in one transaction. New stored
 * codes replace the stored codes of the source as one set, and with them every failed mark. A source that was
 * removed during its check gets nothing, and its job is then stored without the id of the source.
 * Returns whether the source got the fields, and the id of the job.
 */
export function saveCheckedSource(
  db: Db,
  sourceId: number,
  fields: CheckedFields,
  newStoredCodes: readonly StoredCode[] | null,
  job: Omit<Job, 'id'> | null = null,
): { isStored: boolean; jobId: number | null } {
  return db.transaction((transaction) => {
    const isStored = setSourceFieldsAndCodes(transaction, sourceId, fields, newStoredCodes)
    const jobId = job === null ? null : insertJob(transaction, { ...job, sourceId: isStored ? sourceId : null })
    return { isStored, jobId }
  })
}

/** Each source of a topic that has no stored subtitle level gets the level that a search row gives for the topic. */
export function saveEmptySubtitleLevels(
  db: Db,
  levels: readonly { topicKey: string; subtitleLevel: NonNullable<Source['subtitleLevel']> }[],
): void {
  const { sources } = schema
  db.transaction((transaction) => {
    for (const { topicKey, subtitleLevel } of levels) {
      transaction
        .update(sources)
        .set({ subtitleLevel })
        .where(and(eq(sources.topicKey, topicKey), isNull(sources.subtitleLevel)))
        .run()
    }
  })
}

/** Each source of a topic that has no stored forum gets the forum that a forum feed or a hash list gives for the topic. */
export function saveEmptyForumIds(db: Db, forums: readonly { topicKey: string; forumId: number }[]): void {
  const { sources } = schema
  db.transaction((transaction) => {
    for (const { topicKey, forumId } of forums) {
      transaction
        .update(sources)
        .set({ forumId })
        .where(and(eq(sources.topicKey, topicKey), isNull(sources.forumId)))
        .run()
    }
  })
}

export function savePausedFlag(db: Db, sourceId: number, isPaused: boolean): void {
  const stored = db.update(schema.sources).set({ isPaused }).where(eq(schema.sources.id, sourceId)).returning().all()
  // An update of no row is no error for the database, so the unknown id is refused here.
  getSource(stored, sourceId)
}

export function savePriority(db: Db, sourceId: number, priority: number): void {
  const stored = db.update(schema.sources).set({ priority }).where(eq(schema.sources.id, sourceId)).returning().all()
  // An update of no row is no error for the database, so the unknown id is refused here.
  getSource(stored, sourceId)
}

/** A move reads the ranks and stores both new ranks in one transaction, so the ranks of a series keep no gap. */
export function saveMove(db: Db, sourceId: number, direction: MoveDirection): void {
  db.transaction((transaction) => {
    const sources = transaction.select().from(schema.sources).all()
    for (const { id, rank } of getMovedRanks(sources, sourceId, direction)) {
      transaction.update(schema.sources).set({ rank }).where(eq(schema.sources.id, id)).run()
    }
  })
}

/**
 * Deletes the picked sources with their stored codes and stores the new ranks. The jobs of a removed source stay:
 * they lose the id of the source and keep its site name.
 */
function deleteSources(transaction: Transaction, isRemoved: (source: Source) => boolean): void {
  const sources = transaction.select().from(schema.sources).all()
  const { removedIds, ranks } = getRemovalPlan(sources, isRemoved)
  if (removedIds.length === 0) return
  transaction.delete(schema.storedCodes).where(inArray(schema.storedCodes.sourceId, removedIds)).run()
  transaction.update(schema.jobs).set({ sourceId: null }).where(inArray(schema.jobs.sourceId, removedIds)).run()
  transaction.delete(schema.sources).where(inArray(schema.sources.id, removedIds)).run()
  for (const { id, rank } of ranks) {
    transaction.update(schema.sources).set({ rank }).where(eq(schema.sources.id, id)).run()
  }
}

/**
 * A removal of sources runs in one transaction. The series stays followed, also when it has no source left.
 * The topic of each removed source becomes a dismissed release of its series, so it never returns as a candidate.
 */
export function saveRemoval(db: Db, isRemoved: (source: Source) => boolean): void {
  db.transaction((transaction) => {
    const removed = transaction.select().from(schema.sources).all().filter(isRemoved)
    for (const source of removed) {
      const releaseKey = getReleaseKey(source)
      if (releaseKey === null) continue
      const dismissed = { itemKind: 'series' as const, itemId: source.seriesId, releaseKey }
      transaction.insert(schema.dismissedReleases).values(dismissed).onConflictDoNothing().run()
    }
    deleteSources(transaction, isRemoved)
  })
}

/** The end of following removes every source of the series and the followed series in one transaction. */
export function saveUnfollow(db: Db, seriesId: number): void {
  db.transaction((transaction) => {
    deleteSources(transaction, (source) => source.seriesId === seriesId)
    transaction.delete(schema.followedSeries).where(eq(schema.followedSeries.seriesId, seriesId)).run()
  })
}

/**
 * Stores a new source at the rank that its subtitle level gives, with its stored codes and with the job of the same
 * request. The job gets the id and the site name of the source. Returns both ids.
 */
function insertNewSource(
  transaction: Transaction,
  newSource: NewSource,
  codes: readonly Omit<StoredCode, 'sourceId'>[],
  job: Omit<Job, 'id'> | null,
) {
  const sources = transaction.select().from(schema.sources).all()
  const { rank, ranks } = getFollowPlan(sources, newSource.seriesId, newSource.subtitleLevel)
  for (const moved of ranks) {
    transaction.update(schema.sources).set({ rank: moved.rank }).where(eq(schema.sources.id, moved.id)).run()
  }
  deleteCandidatesOfRelease(transaction, { itemKind: 'series', itemId: newSource.seriesId }, newSource)
  const source = { ...newSource, rank, provider: getProviderName(newSource.topicKey) }
  const sourceId = transaction.insert(schema.sources).values(source).returning({ id: schema.sources.id }).get().id
  if (codes.length > 0) {
    transaction.insert(schema.storedCodes).values(codes.map((code) => ({ ...code, sourceId }))).run()
  }
  if (job === null) return { sourceId, jobId: null }
  const jobId = insertJob(transaction, { ...job, sourceId, siteName: getSiteName(newSource) })
  return { sourceId, jobId }
}

type SavedNewSource =
  | { sourceId: number; jobId: number | null }
  | { sourceOfTorrent: Source }
  | { isSeriesFollowed: false; jobId: number | null }

/**
 * Stores the new source of a download request, its stored codes and its job in one transaction. The request read
 * the sources and the followed series before it waited for qBittorrent, and they can change in that time.
 * A series that is not followed at this moment gets only the job, without a source. A torrent that belongs to
 * a source at this moment stores nothing and returns that source.
 */
export function saveNewSource(
  db: Db,
  newSource: NewSource,
  codes: readonly Omit<StoredCode, 'sourceId'>[],
  job: Omit<Job, 'id'> | null,
): SavedNewSource {
  return db.transaction((transaction) => {
    const { followedSeries } = schema
    const following = transaction.select().from(followedSeries).where(eq(followedSeries.seriesId, newSource.seriesId))
    if (following.get() === undefined) {
      const jobId = job === null ? null : insertJob(transaction, { ...job, sourceId: null, siteName: null })
      return { isSeriesFollowed: false as const, jobId }
    }
    const sources = transaction.select().from(schema.sources).all()
    const sourceOfTorrent = findSourceOfNewTorrent(sources, newSource.seriesId, newSource)
    if (sourceOfTorrent !== undefined) return { sourceOfTorrent }
    return insertNewSource(transaction, newSource, codes, job)
  })
}

/**
 * Stores the confirmed mapping of an existing source: its fields, its stored codes as one set, and the job of the
 * same request, in one transaction. A source that was removed while the job started gets nothing, and the job is
 * then stored without the id of the source. Returns the id of the job, or nothing for a request without a job.
 */
export function saveSourceMapping(
  db: Db,
  sourceId: number,
  fields: Partial<Source>,
  codes: readonly StoredCode[],
  job: Omit<Job, 'id'> | null,
): number | null {
  return db.transaction((transaction) => {
    const isSourceStored = setSourceFieldsAndCodes(transaction, sourceId, fields, codes)
    return job === null ? null : insertJob(transaction, { ...job, sourceId: isSourceStored ? sourceId : null })
  })
}

/**
 * A job message from before the migration can quote the answer of another service, and such an answer can hold
 * the API key of the indexer. A migration file must not hold the key, so the service runs this step at each start.
 * A repeat writes nothing.
 */
export function removeSecretFromJobMessages(db: Db, secret: string): void {
  const { jobs } = schema
  db.transaction((transaction) => {
    const jobsWithMessage = transaction.select().from(jobs).where(isNotNull(jobs.message)).all()
    for (const { id, message } of jobsWithMessage) {
      const cleanedMessage = removeSecrets(message!, [secret])
      if (cleanedMessage === message) continue
      transaction.update(jobs).set({ message: cleanedMessage }).where(eq(jobs.id, id)).run()
    }
  })
}
