import { join } from 'node:path'
import { openMigratedDatabase } from './db.fixture'
import { followedSeries, jobs, settings, sources } from './schema'
import type { Job, Source } from './schema'

const STORED_TIME = '2026-04-01T00:00:00+00:00'

function createSource(fields: Pick<Source, 'id' | 'seriesId' | 'rank' | 'createdAt'> & Partial<Source>): Source {
  return {
    topicUrl: null,
    topicKey: null,
    downloadUrl: null,
    name: null,
    infoHash: null,
    priority: 1,
    isPaused: false,
    numberingKind: 'automatic',
    numberingSeasonNumber: null,
    startSeasonNumber: null,
    startEpisodeNumber: null,
    isNumberingConfirmed: false,
    isNumberingChosenByOwner: false,
    isNumberingUsed: false,
    seasons: [],
    needsMappingCheck: false,
    areCodesRead: false,
    acceptedUnmappedPaths: [],
    linksMadeByHand: [],
    checkedAt: null,
    changedAt: null,
    error: null,
    provider: null,
    forumId: null,
    subtitleLevel: null,
    isAddedByService: false,
    addedReason: null,
    anidbId: null,
    ...fields,
  }
}

function createJob(fields: Pick<Job, 'id' | 'infoHash' | 'seriesId' | 'name' | 'files' | 'state' | 'createdAt' | 'updatedAt'> & Partial<Job>): Job {
  return {
    movieId: null,
    message: null,
    sourceId: null,
    siteName: null,
    failedStep: null,
    isReplacement: false,
    origin: null,
    isRetriedByOwner: false,
    importedEpisodeIds: null,
    subtitleLevel: null,
    ...fields,
  }
}

/** The invented Jackett API key that the download link of the source 1 and the message of the job 5 hold. */
export const JACKETT_API_KEY = 'k9x2m4q8w1z7r5t3v6y0b8n4c2j1h5g3'

const SOURCES: Source[] = [
  createSource({
    id: 1,
    seriesId: 101,
    topicUrl: 'https://exampletracker.org/forum/viewtopic.php?t=640001',
    topicKey: 'exampletracker:640001',
    downloadUrl: `http://jackett:9117/dl/exampletracker/?jackett_apikey=${JACKETT_API_KEY}&path=aW52ZW50ZWQ&file=Moonlit+Harbor`,
    name: 'Moonlit Harbor S01 1080p',
    infoHash: '0123456789abcdef0123456789abcdef01234567',
    rank: 1,
    seasons: [1],
    checkedAt: '2026-03-01T18:30:00+00:00',
    changedAt: '2026-02-22T09:15:00+00:00',
    createdAt: '2026-01-10T12:00:00+00:00',
  }),
  createSource({
    id: 2,
    seriesId: 101,
    topicUrl: 'https://othertracker.net/details.php?id=7702',
    topicKey: 'othertracker:7702',
    name: 'Moonlit Harbor Specials',
    infoHash: '89abcdef0123456789abcdef0123456789abcdef',
    rank: 2,
    seasons: [0, 2],
    checkedAt: '2026-03-01T18:31:00+00:00',
    createdAt: '2026-02-01T08:00:00+00:00',
  }),
  createSource({
    id: 3,
    seriesId: 202,
    downloadUrl: 'https://files.example/paper-lanterns.torrent',
    name: 'Paper Lanterns',
    infoHash: 'fedcba9876543210fedcba9876543210fedcba98',
    rank: 1,
    createdAt: '2026-02-15T20:45:00+00:00',
  }),
]

const JOBS: Job[] = [
  createJob({
    id: 1,
    infoHash: '0123456789abcdef0123456789abcdef01234567',
    seriesId: 101,
    name: 'Moonlit Harbor S01 1080p',
    files:
      '[{"name": "Moonlit Harbor S01 1080p/Moonlit Harbor - 01.mkv", "code": "S01E01", "episode_ids": [5001], "release_type": "multiEpisode"}, {"name": "Moonlit Harbor S01 1080p/Moonlit Harbor - 02.mkv", "code": "S01E02", "episode_ids": [5002], "release_type": "multiEpisode"}]',
    state: 'imported',
    message: 'Imported S01E01, S01E02.',
    sourceId: 1,
    siteName: 'exampletracker',
    createdAt: '2026-01-10T12:00:05+00:00',
    updatedAt: '2026-01-10T12:40:00+00:00',
  }),
  createJob({
    id: 2,
    infoHash: '0123456789abcdef0123456789abcdef01234567',
    seriesId: 101,
    name: 'Moonlit Harbor S01 1080p',
    files:
      '[{"name": "Moonlit Harbor S01 1080p/Moonlit Harbor - 09-10.mkv", "code": "S01E09-E10", "episode_ids": [5009, 5010], "release_type": "multiEpisode"}]',
    state: 'downloading',
    sourceId: 1,
    siteName: 'exampletracker',
    createdAt: '2026-03-01T18:30:02+00:00',
    updatedAt: '2026-03-01T18:30:02+00:00',
  }),
  createJob({
    id: 3,
    infoHash: 'fedcba9876543210fedcba9876543210fedcba98',
    seriesId: 202,
    name: 'Paper Lanterns',
    files: '[{"name": "Paper Lanterns.mkv", "code": "S02E03", "episode_ids": [6203], "release_type": "singleEpisode"}]',
    state: 'failed',
    message: 'The torrent was removed from qBittorrent.',
    sourceId: 3,
    siteName: 'files',
    failedStep: 'download',
    createdAt: '2026-02-15T20:45:10+00:00',
    updatedAt: '2026-02-16T07:00:00+00:00',
  }),
  createJob({
    id: 4,
    infoHash: '89abcdef0123456789abcdef0123456789abcdef',
    seriesId: 101,
    name: 'Moonlit Harbor Specials',
    files: '[{"name": "Moonlit Harbor Specials/Special 01.mkv", "code": "S00E01", "episode_ids": [5101]}]',
    state: 'failed',
    message: 'qBittorrent reports the state error.',
    sourceId: 2,
    siteName: 'othertracker',
    failedStep: 'download',
    createdAt: '2026-02-01T08:00:04+00:00',
    updatedAt: '2026-02-01T08:05:00+00:00',
  }),
  createJob({
    id: 5,
    infoHash: '5555555555555555555555555555555555555555',
    seriesId: 101,
    name: 'Moonlit Harbor - 11',
    files: '[{"name": "Moonlit Harbor - 11.mkv", "code": "S01E11", "episode_ids": [5011], "release_type": "singleEpisode"}]',
    state: 'failed',
    message: `Sonarr answered 500 to manualimport: http://jackett:9117/dl/exampletracker/?jackett_apikey=${JACKETT_API_KEY}&path=aW52ZW50ZWQ is not available.`,
    failedStep: 'import',
    createdAt: '2026-02-20T10:00:00+00:00',
    updatedAt: '2026-02-20T10:00:03+00:00',
  }),
  createJob({
    id: 6,
    infoHash: '0123456789abcdef0123456789abcdef01234567',
    seriesId: 303,
    name: 'Moonlit Harbor S01 1080p',
    files: '[{"name": "Moonlit Harbor S01 1080p/Moonlit Harbor - 01.mkv", "code": "S01E01", "episode_ids": [7001]}]',
    state: 'imported',
    message: 'Imported S01E01.',
    createdAt: '2026-01-12T09:00:00+00:00',
    updatedAt: '2026-01-12T09:30:00+00:00',
  }),
]

/**
 * Creates the file ongoarr.db in the directory and returns its path. The file has the present tables with
 * three sources, six jobs and two followed series. The series 303 has a job and no source. All data is invented.
 */
export function createDatabaseFile(directory: string): string {
  const path = join(directory, 'ongoarr.db')
  const db = openMigratedDatabase(path)
  db.insert(sources).values(SOURCES).run()
  db.insert(jobs).values(JOBS).run()
  db.insert(followedSeries).values([101, 202].map((seriesId) => ({ seriesId, startedAt: STORED_TIME }))).run()
  db.insert(settings).values({ key: 'migrated_at', value: STORED_TIME }).run()
  db.$client.close()
  return path
}
