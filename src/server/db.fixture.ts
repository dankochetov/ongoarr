import { Database } from 'bun:sqlite'
import { asc } from 'drizzle-orm'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { applyMigrations, loadSources, openDatabase } from './db'
import type { Db } from './db'
import { followedSeries, jobs, settings, sources, storedCodes } from './schema'
import type { Job, Source, StoredCode } from './schema'

type Rows = {
  /** The default is the series ids of the sources. */
  followedSeriesIds?: number[]
  sources?: Source[]
  storedCodes?: StoredCode[]
  jobs?: Job[]
  /** The time at which the migration converted the data of an existing database. */
  migratedAt?: string
}

/** A migrated database in memory with the rows of the case. Each test opens its own database. */
export function openTestDatabase(rows: Rows = {}): Db {
  const db = openDatabase(':memory:')
  applyMigrations(db)
  if (rows.sources !== undefined && rows.sources.length > 0) db.insert(sources).values(rows.sources).run()
  const followedSeriesIds = rows.followedSeriesIds ?? [...new Set(rows.sources?.map((source) => source.seriesId))]
  for (const seriesId of followedSeriesIds) {
    db.insert(followedSeries).values({ seriesId, startedAt: '2026-01-10T12:00:00+00:00' }).run()
  }
  if (rows.storedCodes !== undefined && rows.storedCodes.length > 0) {
    db.insert(storedCodes).values(rows.storedCodes).run()
  }
  if (rows.jobs !== undefined && rows.jobs.length > 0) db.insert(jobs).values(rows.jobs).run()
  if (rows.migratedAt !== undefined) db.insert(settings).values({ key: 'migrated_at', value: rows.migratedAt }).run()
  return db
}

/** Every stored code, sorted by the source, the season and the episode. */
export function readStoredCodes(db: Db): StoredCode[] {
  const { sourceId, seasonNumber, episodeNumber } = storedCodes
  return db.select().from(storedCodes).orderBy(asc(sourceId), asc(seasonNumber), asc(episodeNumber)).all()
}

const directories: string[] = []

export function createDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), 'ongoarr-test-'))
  directories.push(directory)
  return directory
}

/** Reads a file through its own connection, without the module under test. */
export function readFromFile<Result>(path: string, read: (connection: Database) => Result): Result {
  const connection = new Database(path, { readonly: true })
  try {
    return read(connection)
  } finally {
    connection.close()
  }
}

export function readRows(path: string, statement: string) {
  return readFromFile(path, (connection) => connection.query(statement).all())
}

export function openMigratedDatabase(path: string): Db {
  const db = openDatabase(path)
  applyMigrations(db)
  return db
}

export function loadSourcesSortedById(db: Db) {
  return loadSources(db).sort((first, second) => first.id - second.id)
}

export function loadJobsSortedById(db: Db) {
  return db.select().from(jobs).orderBy(asc(jobs.id)).all()
}

/** Removes the directories of the files of a test. Each test file calls it after each test. */
export function removeDirectories(): void {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true })
}
