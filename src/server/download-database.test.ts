import { afterEach, expect, test } from 'bun:test'
import { eq } from 'drizzle-orm'
import { readFileSync } from 'node:fs'
import { createTwoSeasons } from '../shared/episodes.fixture'
import {
  loadFollowedSeriesIds,
  loadSources,
  saveCheckedSource,
  saveFollowing,
  savePausedFlag,
  saveRemoval,
  saveUnfollow,
} from './db'
import type { Db } from './db'
import {
  createDirectory,
  loadJobsSortedById,
  loadSourcesSortedById,
  openMigratedDatabase,
  removeDirectories,
} from './db.fixture'
import { startRequestedJob } from './download'
import type { DownloadRequest } from './download'
import { OwnerError } from './errors'
import { parseJob } from './jobs'
import type { KeptPreview } from './preview'
import { createDatabaseFile } from './database-file.fixture'
import type { QbittorrentClient } from './qbittorrent'
import { followedSeries, jobs, sources, storedCodes } from './schema'
import { createServices } from './services.fixture'
import { buildStateAnswer } from './state'

afterEach(removeDirectories)

const FOLLOWED_FOLDER = 'Moonlit Harbor S02 1080p'

const FOLLOWED_INFO_HASH = 'c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00'

const FOLLOWED_FILES = ['03', '04', '05'].map((number) => `${FOLLOWED_FOLDER}/Moonlit Harbor - ${number}.mkv`)

const NEW_TOPIC_URL = 'https://exampletracker.org/forum/viewtopic.php?t=640002'

const INVENTED_JACKETT_LINK =
  'http://jackett:9117/dl/exampletracker/?jackett_apikey=invented-jackett-key&path=aW52ZW50ZWQ'

const KEPT_PREVIEW_OF_NEW_TOPIC: KeptPreview = {
  torrentBytes: null,
  files: FOLLOWED_FILES.map((name) => ({ name, size: 700 })),
  releaseName: FOLLOWED_FOLDER,
  topicUrl: NEW_TOPIC_URL,
  downloadUrl: INVENTED_JACKETT_LINK,
  anidbId: null,
}

/** The request selects file 03, lists file 04 without a tick and removes the link of file 05 by hand. */
const FOLLOW_REQUEST: DownloadRequest = {
  seriesId: 303,
  infoHash: FOLLOWED_INFO_HASH,
  numbering: { kind: 'season', seasonNumber: 2, isChosenByOwner: false },
  isFollowOn: true,
  isNumberingUsed: true,
  files: [
    { path: FOLLOWED_FILES[0]!, code: 'S02E03', isSelected: true, isMadeByHand: false },
    { path: FOLLOWED_FILES[1]!, code: 'S02E04', isSelected: false, isMadeByHand: false },
    { path: FOLLOWED_FILES[2]!, code: '', isSelected: false, isMadeByHand: true },
  ],
}

const FOLLOW_TIME = '2026-10-13T08:00:00+00:00'

/** The migrated database follows the series 101 and 202. This one also follows the series 303, which has no source. */
function openDatabaseThatFollows303(path = createDatabaseFile(createDirectory())): Db {
  const db = openMigratedDatabase(path)
  saveFollowing(db, 303, '2026-10-12T08:00:00+00:00')
  return db
}

/**
 * Sends a download request through the tables of the database. No test calls Sonarr or qBittorrent, so fixed
 * answers stand in for Sonarr, and the start in qBittorrent succeeds unless the case gives another one.
 */
function sendDownloadWithDatabase(
  db: Db,
  request: DownloadRequest,
  kept: KeptPreview = KEPT_PREVIEW_OF_NEW_TOPIC,
  startWantedFiles: QbittorrentClient['startWantedFiles'] = () => Promise.resolve(),
) {
  const { services } = createServices({
    sonarr: {
      getEpisodes: () => Promise.resolve(createTwoSeasons()),
      getTitles: () => Promise.resolve(['Moonlit Harbor']),
      parse: () => Promise.resolve(null),
      getSeries: () =>
        Promise.resolve([
          { id: 101, title: 'Moonlit Harbor' },
          { id: 202, title: 'Paper Lanterns' },
        ]),
    },
    qbittorrent: { startWantedFiles },
  })
  return startRequestedJob(db, services, request, new Map([[request.infoHash, kept]]), 'owner')
}

test('a follow request for a followed series without a source stores the source at rank 1, its codes and its job', async () => {
  const db = openDatabaseThatFollows303()

  const answer = await sendDownloadWithDatabase(db, FOLLOW_REQUEST)

  expect(answer).toEqual({ jobId: 7, seriesId: 303, sourceId: 4, following: 'sourceAdded' })
  expect(loadSourcesSortedById(db)[3]).toEqual({
    id: 4,
    seriesId: 303,
    topicUrl: NEW_TOPIC_URL,
    topicKey: 'exampletracker:640002',
    downloadUrl: INVENTED_JACKETT_LINK,
    name: FOLLOWED_FOLDER,
    infoHash: FOLLOWED_INFO_HASH,
    rank: 1,
    priority: 1,
    isPaused: false,
    numberingKind: 'season',
    numberingSeasonNumber: 2,
    startSeasonNumber: null,
    startEpisodeNumber: null,
    isNumberingConfirmed: true,
    isNumberingChosenByOwner: false,
    isNumberingUsed: true,
    seasons: [2],
    needsMappingCheck: false,
    areCodesRead: true,
    acceptedUnmappedPaths: ['Moonlit Harbor - 05.mkv'],
    linksMadeByHand: [{ path: 'Moonlit Harbor - 05.mkv', code: '' }],
    anidbId: null,
    checkedAt: null,
    changedAt: FOLLOW_TIME,
    error: null,
    createdAt: FOLLOW_TIME,
    provider: null,
    forumId: null,
    subtitleLevel: null,
    isAddedByService: false,
    addedReason: null,
  })
  // The codes of both linked files are stored, also the code of the file without a tick.
  const codeOfNewSource = { sourceId: 4, seasonNumber: 2, firstSeenAt: FOLLOW_TIME, isSeenWhenStored: true }
  expect(db.select().from(storedCodes).all()).toEqual([
    { ...codeOfNewSource, episodeNumber: 3, isFailed: false },
    { ...codeOfNewSource, episodeNumber: 4, isFailed: false },
  ])
  // The job holds only the selected file, and it carries the id and the site name of the new source.
  expect(loadJobsSortedById(db)[6]).toMatchObject({
    id: 7,
    infoHash: FOLLOWED_INFO_HASH,
    seriesId: 303,
    state: 'downloading',
    sourceId: 4,
    siteName: 'exampletracker',
    createdAt: FOLLOW_TIME,
  })
  expect(loadJobsSortedById(db)[6]!.files).toBe(
    '[{"name":"Moonlit Harbor S02 1080p/Moonlit Harbor - 03.mkv","code":"S02E03","episode_ids":[2003],"release_type":"multiEpisode"}]',
  )
})

test('a confirm with following on for a series that is not followed starts one job and adds no source', async () => {
  const db = openMigratedDatabase(createDatabaseFile(createDirectory()))
  const jobsBefore = loadJobsSortedById(db)

  const answer = await sendDownloadWithDatabase(db, FOLLOW_REQUEST)

  expect(answer).toEqual({ jobId: 7, seriesId: 303, sourceId: null, following: 'notFollowed' })
  expect(loadJobsSortedById(db)).toHaveLength(jobsBefore.length + 1)
  expect(loadJobsSortedById(db)[6]).toMatchObject({ seriesId: 303, sourceId: null, siteName: null })
  expect(loadSources(db).filter((source) => source.seriesId === 303)).toEqual([])
  expect(db.select().from(followedSeries).where(eq(followedSeries.seriesId, 303)).get()).toBeUndefined()
})

test('a confirm with following off for a series that is not followed adds no followed series and no source', async () => {
  const db = openMigratedDatabase(createDatabaseFile(createDirectory()))

  const answer = await sendDownloadWithDatabase(db, { ...FOLLOW_REQUEST, isFollowOn: false })

  expect(answer).toMatchObject({ seriesId: 303, sourceId: null, following: 'notFollowed' })
  expect(loadFollowedSeriesIds(db)).toEqual([101, 202])
  expect(loadSources(db).filter((source) => source.seriesId === 303)).toEqual([])
})

test('a follow request without a tick adds the source at the last rank of its series and stores no job', async () => {
  const db = openMigratedDatabase(createDatabaseFile(createDirectory()))
  const jobsBefore = loadJobsSortedById(db)
  const withoutTicks = FOLLOW_REQUEST.files.map((file) => ({ ...file, isSelected: false }))

  const answer = await sendDownloadWithDatabase(db, { ...FOLLOW_REQUEST, seriesId: 101, files: withoutTicks })

  expect(answer).toEqual({ jobId: null, seriesId: 101, sourceId: 4, following: 'sourceAdded' })
  expect(loadSourcesSortedById(db).map(({ id, seriesId, rank }) => [id, seriesId, rank])).toEqual([
    [1, 101, 1],
    [2, 101, 2],
    [3, 202, 1],
    [4, 101, 3],
  ])
  expect(loadJobsSortedById(db)).toEqual(jobsBefore)
  expect(db.select().from(storedCodes).all()).toHaveLength(2)
})

test('a follow request with an empty file list stores the source without codes and without a job', async () => {
  const db = openDatabaseThatFollows303()
  const jobsBefore = loadJobsSortedById(db)

  const answer = await sendDownloadWithDatabase(db, { ...FOLLOW_REQUEST, files: [] })

  expect(answer).toEqual({ jobId: null, seriesId: 303, sourceId: 4, following: 'sourceAdded' })
  expect(loadSourcesSortedById(db)[3]).toMatchObject({ id: 4, seriesId: 303, rank: 1, seasons: [], areCodesRead: true })
  expect(db.select().from(storedCodes).all()).toEqual([])
  expect(loadJobsSortedById(db)).toEqual(jobsBefore)
})

test('the new source stands last in the state answer, and neither answer holds its download link', async () => {
  const db = openMigratedDatabase(createDatabaseFile(createDirectory()))

  const answer = await sendDownloadWithDatabase(db, { ...FOLLOW_REQUEST, seriesId: 101 })

  const stateAnswer = buildStateAnswer({
    checkIntervalMinutes: 60,
    followedSeriesIds: loadFollowedSeriesIds(db),
    nyaaBySeriesId: new Map(),
    sources: loadSources(db),
    storedCodes: db.select().from(storedCodes).all(),
    jobs: loadJobsSortedById(db).map(parseJob),
    series: [{ id: 101, title: 'Moonlit Harbor' }],
    movies: null,
    followedMovieIds: [],
    movieSearchTimes: new Map(),
    episodesBySeriesId: new Map(),
    progressByInfoHash: new Map(),
    candidates: [],
    movieCandidates: [],
    episodeFilesBySeriesId: new Map(),
    now: new Date('2026-10-13T08:00:05Z'),
    failedReads: [],
    librariesWithoutRecycleBin: [],
    jellyfinProblem: null,
  })
  const sourcesOfSeries = stateAnswer.followedSeries.find((series) => series.seriesId === 101)!.sources
  expect(sourcesOfSeries.map((source) => [source.id, source.label])).toEqual([
    [1, 'exampletracker #1'],
    [2, 'othertracker'],
    [4, 'exampletracker #3'],
  ])
  expect(loadSourcesSortedById(db)[3]!.downloadUrl).toBe(INVENTED_JACKETT_LINK)
  for (const text of [JSON.stringify(stateAnswer), JSON.stringify(answer)]) {
    expect(text).not.toContain('invented-jackett-key')
    expect(text).not.toContain('downloadUrl')
  }
})

const TOPIC_URL_OF_SOURCE_ONE = 'https://exampletracker.org/forum/viewtopic.php?t=640001'

const KEPT_PREVIEW_OF_SOURCE_ONE: KeptPreview = { ...KEPT_PREVIEW_OF_NEW_TOPIC, topicUrl: TOPIC_URL_OF_SOURCE_ONE }

/** The same request as the follow request, for the series of source 1, with the follow flag off. */
const REQUEST_FOR_SOURCE_ONE: DownloadRequest = { ...FOLLOW_REQUEST, seriesId: 101, isFollowOn: false }

const OLD_CODE = {
  sourceId: 1,
  seasonNumber: 2,
  episodeNumber: 3,
  firstSeenAt: '2026-10-05T08:00:00+00:00',
  isSeenWhenStored: false,
  isFailed: true,
}

/** Source 1 has the mark, and it stores the failed code S02E03 and the code S02E09 of the old torrent. */
function setMarkOnSourceOne(db: Db): void {
  const oldCodes = [OLD_CODE, { ...OLD_CODE, episodeNumber: 9, isFailed: false }]
  saveCheckedSource(db, 1, { needsMappingCheck: true }, oldCodes)
  savePausedFlag(db, 1, true)
}

test('a request for a source of the series saves its mapping, its codes and its job in one step', async () => {
  const db = openMigratedDatabase(createDatabaseFile(createDirectory()))
  setMarkOnSourceOne(db)
  const sourcesBefore = loadSourcesSortedById(db)

  const answer = await sendDownloadWithDatabase(db, REQUEST_FOR_SOURCE_ONE, KEPT_PREVIEW_OF_SOURCE_ONE)

  expect(answer).toEqual({ jobId: 7, seriesId: 101, sourceId: 1, following: 'notFollowed' })
  const [sourceOne, ...otherSources] = loadSourcesSortedById(db)
  expect(sourceOne).toEqual({
    ...sourcesBefore[0]!,
    numberingKind: 'season',
    numberingSeasonNumber: 2,
    isNumberingConfirmed: true,
    isNumberingChosenByOwner: false,
    isNumberingUsed: true,
    seasons: [2],
    needsMappingCheck: false,
    areCodesRead: true,
    infoHash: FOLLOWED_INFO_HASH,
    name: FOLLOWED_FOLDER,
    acceptedUnmappedPaths: ['Moonlit Harbor - 05.mkv'],
    linksMadeByHand: [{ path: 'Moonlit Harbor - 05.mkv', code: '' }],
    changedAt: FOLLOW_TIME,
  })
  expect(sourceOne).toMatchObject({ rank: 1, isPaused: true, checkedAt: '2026-03-01T18:30:00+00:00' })
  expect(otherSources).toEqual(sourcesBefore.slice(1))
  const newCode = { sourceId: 1, seasonNumber: 2, firstSeenAt: FOLLOW_TIME, isSeenWhenStored: true, isFailed: false }
  expect(db.select().from(storedCodes).all()).toEqual([
    { ...OLD_CODE, isFailed: false },
    { ...newCode, episodeNumber: 4 },
  ])
  expect(loadJobsSortedById(db)[6]).toMatchObject({
    id: 7,
    sourceId: 1,
    siteName: 'exampletracker',
    state: 'downloading',
  })
})

test('a request for a source without a ticked file saves the mapping and stores no job', async () => {
  const db = openMigratedDatabase(createDatabaseFile(createDirectory()))
  setMarkOnSourceOne(db)
  const jobsBefore = loadJobsSortedById(db)
  const withoutTicks = REQUEST_FOR_SOURCE_ONE.files.map((file) => ({ ...file, isSelected: false }))

  const request = { ...REQUEST_FOR_SOURCE_ONE, files: withoutTicks }
  const answer = await sendDownloadWithDatabase(db, request, KEPT_PREVIEW_OF_SOURCE_ONE)

  expect(answer).toEqual({ jobId: null, seriesId: 101, sourceId: 1, following: 'notFollowed' })
  expect(loadSourcesSortedById(db)[0]).toMatchObject({ needsMappingCheck: false, infoHash: FOLLOWED_INFO_HASH })
  expect(loadJobsSortedById(db)).toEqual(jobsBefore)
})

test('a source that is removed while its job starts gets nothing, and the job has no source', async () => {
  const db = openMigratedDatabase(createDatabaseFile(createDirectory()))
  setMarkOnSourceOne(db)
  const removeSourceOne = () => {
    saveRemoval(db, (source) => source.id === 1)
    return Promise.resolve()
  }

  await sendDownloadWithDatabase(db, REQUEST_FOR_SOURCE_ONE, KEPT_PREVIEW_OF_SOURCE_ONE, removeSourceOne)

  expect(loadSourcesSortedById(db).map((source) => source.id)).toEqual([2, 3])
  expect(db.select().from(storedCodes).all()).toEqual([])
  expect(loadJobsSortedById(db)[6]).toMatchObject({ id: 7, sourceId: null, siteName: 'exampletracker' })
})

test('a request for a source whose job cannot start writes nothing', async () => {
  const path = createDatabaseFile(createDirectory())
  const db = openMigratedDatabase(path)
  setMarkOnSourceOne(db)
  const bytesBefore = readFileSync(path)
  const failInQbittorrent = () => Promise.reject(new OwnerError(START_FAILURE))

  const request = sendDownloadWithDatabase(db, REQUEST_FOR_SOURCE_ONE, KEPT_PREVIEW_OF_SOURCE_ONE, failInQbittorrent)

  expect(await request.catch((reason: unknown) => reason)).toEqual(new OwnerError(START_FAILURE))
  expect(readFileSync(path).equals(bytesBefore)).toBe(true)
})

test('a request for a source stores its links made by hand and its removed links with their codes', async () => {
  const db = openMigratedDatabase(createDatabaseFile(createDirectory()))
  const files = [
    { path: FOLLOWED_FILES[0]!, code: 'S02E04', isSelected: false, isMadeByHand: true },
    { path: FOLLOWED_FILES[1]!, code: '', isSelected: false, isMadeByHand: true },
    { path: FOLLOWED_FILES[2]!, code: 'S02E03', isSelected: false, isMadeByHand: false },
  ]

  await sendDownloadWithDatabase(db, { ...REQUEST_FOR_SOURCE_ONE, files }, KEPT_PREVIEW_OF_SOURCE_ONE)

  expect(loadSourcesSortedById(db)[0]).toMatchObject({
    linksMadeByHand: [
      { path: 'Moonlit Harbor - 03.mkv', code: 'S02E04' },
      { path: 'Moonlit Harbor - 04.mkv', code: '' },
    ],
    acceptedUnmappedPaths: ['Moonlit Harbor - 04.mkv'],
  })
})

test('a torrent that a source stores by its info hash alone belongs to that source', async () => {
  const db = openMigratedDatabase(createDatabaseFile(createDirectory()))
  setMarkOnSourceOne(db)
  const withoutKeys = { topicUrl: null, topicKey: null, downloadUrl: null, infoHash: FOLLOWED_INFO_HASH }
  db.update(sources).set(withoutKeys).where(eq(sources.id, 1)).run()
  const changeTimeBefore = loadSourcesSortedById(db)[0]!.changedAt
  const withoutTicks = REQUEST_FOR_SOURCE_ONE.files.map((file) => ({ ...file, isSelected: false }))
  const kept = { ...KEPT_PREVIEW_OF_NEW_TOPIC, topicUrl: null, downloadUrl: null }

  const answer = await sendDownloadWithDatabase(db, { ...REQUEST_FOR_SOURCE_ONE, files: withoutTicks }, kept)

  expect(answer).toEqual({ jobId: null, seriesId: 101, sourceId: 1, following: 'notFollowed' })
  expect(loadSourcesSortedById(db)[0]).toMatchObject({ needsMappingCheck: false, changedAt: changeTimeBefore })
  const newCode = { sourceId: 1, seasonNumber: 2, firstSeenAt: FOLLOW_TIME, isSeenWhenStored: true, isFailed: false }
  expect(db.select().from(storedCodes).all()).toEqual([OLD_CODE, { ...newCode, episodeNumber: 4 }])
})

test('a torrent of a source of another series stores a job without a source and changes no source', async () => {
  const db = openMigratedDatabase(createDatabaseFile(createDirectory()))
  const sourcesBefore = loadSourcesSortedById(db)
  const downloadUrl = 'https://files.example/paper-lanterns.torrent'
  const kept = { ...KEPT_PREVIEW_OF_NEW_TOPIC, topicUrl: null, downloadUrl }

  const answer = await sendDownloadWithDatabase(db, REQUEST_FOR_SOURCE_ONE, kept)

  expect(answer).toEqual({ jobId: 7, seriesId: 101, sourceId: null, following: 'notFollowed' })
  expect(loadJobsSortedById(db)[6]).toMatchObject({ id: 7, sourceId: null, siteName: null })
  expect(loadSourcesSortedById(db)).toEqual(sourcesBefore)
})

const START_FAILURE = 'qBittorrent did not add the torrent. Check the qBittorrent log.'

const ALREADY_A_SOURCE = 'Turn off "Add as a source" to download from it.'

test.each([
  [
    'a topic that is a source of the chosen series, on another domain',
    { seriesId: 101 },
    { topicUrl: 'https://exampletracker.net/forum/viewtopic.php?t=640001' },
    `This topic is already a source of Moonlit Harbor. ${ALREADY_A_SOURCE}`,
  ],
  [
    'a topic that is a source of another followed series',
    { seriesId: 303 },
    { topicUrl: 'https://othertracker.net/details.php?id=7702' },
    `This topic is already a source of Moonlit Harbor. ${ALREADY_A_SOURCE}`,
  ],
  [
    'a torrent with the download link of a source without a topic key',
    { seriesId: 101 },
    { topicUrl: null, downloadUrl: 'https://files.example/paper-lanterns.torrent' },
    `This topic is already a source of Paper Lanterns. ${ALREADY_A_SOURCE}`,
  ],
  [
    'a torrent without a topic key and without a download link',
    { seriesId: 303 },
    { topicUrl: null, downloadUrl: null },
    'The service cannot check this torrent for new episodes, because it has no topic link and no download link. ' +
      'Turn off "Add as a source", then confirm the mapping again.',
  ],
  ['a start that fails in qBittorrent', { seriesId: 303 }, {}, START_FAILURE],
])('a follow request for %s fails with its text and writes nothing', async (_description, fields, kept, text) => {
  const path = createDatabaseFile(createDirectory())
  const db = openDatabaseThatFollows303(path)
  const bytesBefore = readFileSync(path)
  const failInQbittorrent = () => Promise.reject(new OwnerError(START_FAILURE))

  const request = sendDownloadWithDatabase(
    db,
    { ...FOLLOW_REQUEST, ...fields },
    { ...KEPT_PREVIEW_OF_NEW_TOPIC, ...kept },
    failInQbittorrent,
  )

  expect(await request.catch((reason: unknown) => reason)).toEqual(new OwnerError(text))
  expect(readFileSync(path).equals(bytesBefore)).toBe(true)
})

test('a follow request stores only its job when following ends while qBittorrent starts the files', async () => {
  const db = openMigratedDatabase(createDatabaseFile(createDirectory()))
  const jobsBefore = loadJobsSortedById(db)
  const unfollowDuringStart = () => {
    saveUnfollow(db, 101)
    return Promise.resolve()
  }

  const answer = await sendDownloadWithDatabase(db, { ...FOLLOW_REQUEST, seriesId: 101 }, undefined, unfollowDuringStart)

  expect(answer).toEqual({ jobId: 7, seriesId: 101, sourceId: null, following: 'notFollowed' })
  expect(loadJobsSortedById(db)).toHaveLength(jobsBefore.length + 1)
  expect(loadJobsSortedById(db)[6]).toMatchObject({ seriesId: 101, sourceId: null, siteName: null })
  expect(loadSources(db).filter((source) => source.seriesId === 101)).toEqual([])
  expect(loadFollowedSeriesIds(db)).toEqual([202])
})
