import { expect, test } from 'bun:test'
import { OwnerError } from './errors'
import {
  buildJob,
  createLock,
  getDeliveringJobs,
  getDownloadingFileNames,
  getDownloadingInfoHashes,
  getNewestJobs,
  getReleaseType,
  loadProgress,
  needsAttention,
  parseJob,
} from './jobs'
import { createJob } from './jobs.fixture'

test('a job is parsed into the codes and the episode ids of its files', () => {
  const job = createJob({
    files:
      '[{"name": "Series/Series - 09-10.mkv", "code": "S01E09-E10", "episode_ids": [1009, 1010], "release_type": "multiEpisode"}, {"name": "Series/Series - 11.mkv", "code": "S01E11", "episode_ids": [1011]}]',
  })

  expect(parseJob(job)).toEqual({ ...job, codes: ['S01E09-E10', 'S01E11'], episodeIds: [1009, 1010, 1011] })
})

test.each(['', 'null', '{}', '[', '"S01E01"'])(
  'a job whose stored files are the text %p has no codes and no episodes',
  (files) => {
    const job = createJob({ files })

    expect(parseJob(job)).toEqual({ ...job, codes: [], episodeIds: [] })
  },
)

test('a stored file list drops each entry that is no file of a job and keeps the other files', () => {
  const file = '{"name": "Series/Series - 11.mkv", "code": "S01E11", "episode_ids": [1011]}'
  const job = createJob({ files: `[null, "S01E01", {"name": "Series/Series - 12.mkv"}, ${file}]` })

  expect(parseJob(job)).toEqual({ ...job, codes: ['S01E11'], episodeIds: [1011] })
})

test('the newest job of an episode is the job that was created last, and a retry does not make a job newer', () => {
  // The older job was retried, so its update time is the later one.
  const older = parseJob(
    createJob({ id: 1, createdAt: '2026-10-10T08:00:00+00:00', updatedAt: '2026-10-12T08:00:00+00:00' }),
  )
  const newer = parseJob(createJob({ id: 2, createdAt: '2026-10-11T08:00:00+00:00' }))
  const ofOtherEpisode = parseJob(createJob({ id: 3, createdAt: '2026-10-12T08:00:00+00:00', episodeIds: [2004] }))

  const newestJobs = getNewestJobs([newer, ofOtherEpisode, older])

  expect([...newestJobs]).toEqual([
    [2003, newer],
    [2004, ofOtherEpisode],
  ])
})

test('of two jobs with the same creation time the job with the higher id is the newest', () => {
  const first = parseJob(createJob({ id: 9 }))
  const second = parseJob(createJob({ id: 10 }))

  expect(getNewestJobs([second, first]).get(2003)).toBe(second)
  expect(getNewestJobs([first, second]).get(2003)).toBe(second)
})

test('the job that delivered an episode is the imported job with the latest update time, and a retry of an older job makes it the one', () => {
  // The older job was created first and imported last, after its retry.
  const older = parseJob(createJob({ id: 1, createdAt: '2026-10-10T08:00:00+00:00', updatedAt: '2026-10-12T08:00:00+00:00' }))
  const newer = parseJob(createJob({ id: 2, createdAt: '2026-10-11T08:00:00+00:00', updatedAt: '2026-10-11T09:00:00+00:00' }))

  expect(getDeliveringJobs([newer, older]).get(2003)).toBe(older)
  expect(getDeliveringJobs([older, newer]).get(2003)).toBe(older)
})

test('of two imported jobs with the same update time the job with the higher id delivered the episode', () => {
  const first = parseJob(createJob({ id: 9 }))
  const second = parseJob(createJob({ id: 10 }))

  expect(getDeliveringJobs([second, first]).get(2003)).toBe(second)
  expect(getDeliveringJobs([first, second]).get(2003)).toBe(second)
})

test('a job that failed or runs delivered nothing, also when it is newer', () => {
  const imported = parseJob(createJob({ id: 1, updatedAt: '2026-10-10T08:00:00+00:00' }))
  const failed = parseJob(createJob({ id: 2, state: 'failed', updatedAt: '2026-10-12T08:00:00+00:00' }))
  const running = parseJob(createJob({ id: 3, state: 'downloading', updatedAt: '2026-10-12T08:00:00+00:00' }))

  expect(getDeliveringJobs([imported, failed, running]).get(2003)).toBe(imported)
  expect(getDeliveringJobs([failed, running]).size).toBe(0)
})

test('an imported job delivered only the episodes that it imported, and an older job without the list delivered all its episodes', () => {
  const partial = parseJob(createJob({ id: 2, episodeIds: [2003, 2004], importedEpisodeIds: [2003], updatedAt: '2026-10-12T08:00:00+00:00' }))
  const withoutList = parseJob(createJob({ id: 1, episodeIds: [2003, 2004], importedEpisodeIds: null, updatedAt: '2026-10-11T08:00:00+00:00' }))

  const deliveringJobs = getDeliveringJobs([partial, withoutList])

  expect(deliveringJobs.get(2003)).toBe(partial)
  expect(deliveringJobs.get(2004)).toBe(withoutList)
  expect(getDeliveringJobs([withoutList]).get(2003)).toBe(withoutList)
})

test('a failed job needs attention while it is the newest job of one of its episodes that is still missing', () => {
  const failed = parseJob(createJob({ id: 1, state: 'failed', episodeIds: [2003, 2004] }))
  const laterForOneEpisode = parseJob(createJob({ id: 2, state: 'imported', episodeIds: [2003] }))

  const newestJobs = getNewestJobs([failed, laterForOneEpisode])

  expect(needsAttention(failed, newestJobs, new Set([2003, 2004]))).toBe(true)
})

test('a failed job needs no attention when a later job covers each of its missing episodes', () => {
  const failed = parseJob(createJob({ id: 1, state: 'failed', episodeIds: [2003, 2004] }))
  const later = parseJob(createJob({ id: 2, state: 'failed', episodeIds: [2003, 2004] }))

  const newestJobs = getNewestJobs([failed, later])

  expect(needsAttention(failed, newestJobs, new Set([2003, 2004]))).toBe(false)
  expect(needsAttention(later, newestJobs, new Set([2003, 2004]))).toBe(true)
})

test('a failed job needs no attention when none of its episodes is missing', () => {
  const failed = parseJob(createJob({ id: 1, state: 'failed', episodeIds: [2003] }))

  expect(needsAttention(failed, getNewestJobs([failed]), new Set())).toBe(false)
})

test('a job that did not fail needs no attention', () => {
  const downloading = parseJob(createJob({ id: 1, state: 'downloading', episodeIds: [2003] }))
  const imported = parseJob(createJob({ id: 2, state: 'imported', episodeIds: [2004] }))
  const newestJobs = getNewestJobs([downloading, imported])
  const missingIds = new Set([2003, 2004])

  expect(needsAttention(downloading, newestJobs, missingIds)).toBe(false)
  expect(needsAttention(imported, newestJobs, missingIds)).toBe(false)
})

test.each([
  [1, 'singleEpisode'],
  [2, 'multiEpisode'],
  [12, 'multiEpisode'],
])('a torrent with %p video files gives the release type %p', (videoCount, releaseType) => {
  expect(getReleaseType(videoCount)).toBe(releaseType)
})

const NEW_JOB = {
  infoHash: 'c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00',
  seriesId: 101,
  origin: 'owner' as const,
  name: 'Moonlit Harbor S02 1080p',
  files: [
    { name: 'Moonlit Harbor S02 1080p/Moonlit Harbor - 03.mkv', code: 'S02E03', episodeIds: [2003] },
    { name: 'Moonlit Harbor S02 1080p/Moonlit Harbor - 04-05.mkv', code: 'S02E04-E05', episodeIds: [2004, 2005] },
  ],
  releaseType: 'seasonPack',
}

test('a new job downloads, has no source, and carries the time of its start in the stored form', () => {
  const job = buildJob(NEW_JOB, new Date('2026-10-13T08:00:00.250Z'))

  expect(job).toEqual({
    infoHash: 'c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00',
    seriesId: 101,
    name: 'Moonlit Harbor S02 1080p',
    files:
      '[{"name":"Moonlit Harbor S02 1080p/Moonlit Harbor - 03.mkv","code":"S02E03","episode_ids":[2003],"release_type":"seasonPack"},{"name":"Moonlit Harbor S02 1080p/Moonlit Harbor - 04-05.mkv","code":"S02E04-E05","episode_ids":[2004,2005],"release_type":"seasonPack"}]',
    state: 'downloading',
    message: null,
    sourceId: null,
    siteName: null,
    failedStep: null,
    movieId: null,
    isReplacement: false,
    isRetriedByOwner: false,
    importedEpisodeIds: null,
    origin: 'owner',
    subtitleLevel: null,
    createdAt: '2026-10-13T08:00:00+00:00',
    updatedAt: '2026-10-13T08:00:00+00:00',
  })
})

test('a new job of a source carries the id and the site name of that source', () => {
  const job = buildJob({ ...NEW_JOB, sourceId: 4, siteName: 'exampletracker' }, new Date('2026-10-13T08:00:00Z'))

  expect(job).toMatchObject({ sourceId: 4, siteName: 'exampletracker', state: 'downloading' })
})

test('a new job is read back with the codes and the episodes of its files', () => {
  const job = { ...buildJob(NEW_JOB, new Date('2026-10-13T08:00:00Z')), id: 7 }

  expect(parseJob(job)).toMatchObject({ codes: ['S02E03', 'S02E04-E05'], episodeIds: [2003, 2004, 2005] })
})

test('the info hashes of the downloading jobs are listed one time each', () => {
  const firstHash = 'c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00'
  const secondHash = '0123456789abcdef0123456789abcdef01234567'
  const jobs = [
    createJob({ id: 1, state: 'downloading', infoHash: firstHash }),
    createJob({ id: 2, state: 'imported', infoHash: '89abcdef0123456789abcdef0123456789abcdef' }),
    createJob({ id: 3, state: 'downloading', infoHash: secondHash }),
    createJob({ id: 4, state: 'downloading', infoHash: firstHash }),
    createJob({ id: 5, state: 'failed', infoHash: secondHash }),
  ]

  expect(getDownloadingInfoHashes(jobs)).toEqual([firstHash, secondHash])
  expect(getDownloadingInfoHashes(jobs.filter((job) => job.state !== 'downloading'))).toEqual([])
})

const FIRST_HASH = 'c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00'
const SECOND_HASH = '0123456789abcdef0123456789abcdef01234567'
const IMPORTED_HASH = '89abcdef0123456789abcdef0123456789abcdef'
const TWO_DOWNLOADING_JOBS = [
  createJob({ id: 1, state: 'downloading', infoHash: FIRST_HASH }),
  createJob({ id: 2, state: 'downloading', infoHash: SECOND_HASH }),
  createJob({ id: 3, state: 'imported', infoHash: IMPORTED_HASH }),
]

function failTheCase(): never {
  throw new Error('The case does not expect this call.')
}

test('the progress comes from qBittorrent, which is asked for the torrents of the downloading jobs', async () => {
  // No test calls qBittorrent. This function stands in for its progress call and reports each torrent that it is
  // asked for.
  const reportedProgress: Record<string, number> = { [FIRST_HASH]: 0.42, [SECOND_HASH]: 1, [IMPORTED_HASH]: 0.5 }
  const getProgress = (infoHashes: readonly string[]) =>
    Promise.resolve(new Map(infoHashes.map((infoHash) => [infoHash, reportedProgress[infoHash]!])))

  const progress = await loadProgress(TWO_DOWNLOADING_JOBS, getProgress, failTheCase)

  expect([...progress]).toEqual([
    [FIRST_HASH, 0.42],
    [SECOND_HASH, 1],
  ])
})

test('without a downloading job qBittorrent is not asked, and no torrent has a progress', async () => {
  const jobs = TWO_DOWNLOADING_JOBS.filter((job) => job.state !== 'downloading')

  expect((await loadProgress(jobs, failTheCase, failTheCase)).size).toBe(0)
})

test('when qBittorrent does not answer, no torrent has a progress, and the log gets one warning', async () => {
  const failure = new OwnerError(
    'qBittorrent did not answer within 60 seconds. Check that qBittorrent is running, then try again.',
  )
  const warnings: string[] = []

  const progress = await loadProgress(
    TWO_DOWNLOADING_JOBS,
    () => Promise.reject(failure),
    (line) => warnings.push(line),
  )

  expect(progress.size).toBe(0)
  expect(warnings).toEqual([
    'The state answer holds no progress of the downloading jobs. qBittorrent did not answer within 60 seconds. Check that qBittorrent is running, then try again.',
  ])
})

test('an unexpected error of the progress call is not hidden', async () => {
  const failure = new TypeError('entries.map is not a function')

  const error = await loadProgress(TWO_DOWNLOADING_JOBS, () => Promise.reject(failure), failTheCase).catch(
    (reason: unknown) => reason,
  )

  expect(error).toBe(failure)
})

test('the file names of the downloading jobs of one torrent leave out other torrents and other states', () => {
  const jobs = [
    createJob({ id: 1, state: 'downloading', infoHash: FIRST_HASH, episodeIds: [2003, 2004] }),
    createJob({ id: 2, state: 'imported', infoHash: FIRST_HASH, episodeIds: [2005] }),
    createJob({ id: 3, state: 'failed', infoHash: FIRST_HASH, episodeIds: [2006] }),
    createJob({ id: 4, state: 'downloading', infoHash: SECOND_HASH, episodeIds: [2007] }),
    createJob({ id: 5, state: 'downloading', infoHash: FIRST_HASH, episodeIds: [2008] }),
    // The stored text of this job is no list of files.
    createJob({ id: 6, state: 'downloading', infoHash: FIRST_HASH, files: 'null' }),
  ]

  expect(getDownloadingFileNames(jobs, FIRST_HASH)).toEqual([
    'Series/Series S02E03.mkv',
    'Series/Series S02E04.mkv',
    'Series/Series S02E08.mkv',
  ])
})

test('two actions under the lock that read a value, wait and write it back both keep their change', async () => {
  const runLocked = createLock()
  let storedNames: string[] = []
  // Each action waits between its read and its write. Without the lock the second write drops the first change.
  const addName = (name: string) =>
    runLocked(async () => {
      const names = storedNames
      await Promise.resolve()
      storedNames = [...names, name]
      return name
    })

  expect(await Promise.all([addName('first'), addName('second')])).toEqual(['first', 'second'])
  expect(storedNames).toEqual(['first', 'second'])
})

test('the lock runs the next action after an action that failed, and each caller gets its own result', async () => {
  const runLocked = createLock()
  const failure = new Error('qBittorrent did not add the torrent.')

  const first = runLocked(() => Promise.reject(failure))
  const second = runLocked(() => Promise.resolve('second result'))

  expect(await first.catch((reason: unknown) => reason)).toBe(failure)
  expect(await second).toBe('second result')
  expect(await runLocked(() => Promise.resolve('third result'))).toBe('third result')
})
