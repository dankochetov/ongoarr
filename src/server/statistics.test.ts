import { expect, test } from 'bun:test'
import type { Episode } from '../shared/episodes'
import { createEpisode } from '../shared/episodes.fixture'
import { getEpisodeStatus } from './episode-status'
import { parseJob } from './jobs'
import { createJob } from './jobs.fixture'
import type { Job, Source, StoredCode } from './schema'
import { createSource } from './sources.fixture'
import { getFollowedSeriesStatistics } from './statistics'

const NOW = new Date('2026-10-13T08:00:00Z')
const SIX_DAYS_AGO = '2026-10-07T08:00:00+00:00'
const FIVE_DAYS_AGO = '2026-10-08T08:00:00+00:00'
const FOUR_DAYS_AGO = '2026-10-09T08:00:00+00:00'
const TWO_DAYS_AGO = '2026-10-11T08:00:00+00:00'
const YESTERDAY = '2026-10-12T08:00:00+00:00'
const AIRED_FIVE_DAYS_AGO = { airDateUtc: '2026-10-08T08:00:00Z' }

/** S01E03 aired five days ago and has no file. Its id is 1003. */
const MISSING_EPISODE = createEpisode(1, 3, AIRED_FIVE_DAYS_AGO)
/** The one source covers season 1, and its torrent changed five days ago. */
const QUIET_SOURCE = createSource({ id: 1, seasons: [1], changedAt: FIVE_DAYS_AGO })

function createCode(sourceId: number, seasonNumber: number, episodeNumber: number, firstSeenAt = FIVE_DAYS_AGO) {
  return { sourceId, seasonNumber, episodeNumber, firstSeenAt, isSeenWhenStored: false, isFailed: false }
}

type Setup = { sources?: Source[]; storedCodes?: StoredCode[]; jobs?: Job[]; episodes?: Episode[] }

/** The status of each episode comes from the status rule, like in the state answer. */
function getStatistics({ sources = [], storedCodes = [], jobs = [], episodes = [] }: Setup) {
  const parsedJobs = jobs.map(parseJob)
  const runningJobs = parsedJobs.filter((job) => job.state === 'downloading')
  const downloadingEpisodeIds = new Set(runningJobs.flatMap((job) => job.episodeIds))
  const statuses = new Map(
    episodes.map((episode) => [episode.id, getEpisodeStatus(episode, NOW, downloadingEpisodeIds)]),
  )
  return getFollowedSeriesStatistics({ sources, storedCodes, jobs: parsedJobs, episodes, statuses, now: NOW })
}

test('a followed series is stalled when its one active source is quiet and lacks an old missing episode', () => {
  const statistics = getStatistics({ sources: [QUIET_SOURCE], episodes: [MISSING_EPISODE] })

  expect(statistics.isStalled).toBe(true)
  expect(statistics.stalledSince).toBe(FIVE_DAYS_AGO)
  expect(statistics.sources.get(1)!.isStalled).toBe(true)
})

test('a followed series is not stalled when the source changed two days ago', () => {
  const source = createSource({ id: 1, seasons: [1], changedAt: TWO_DAYS_AGO })

  const statistics = getStatistics({ sources: [source], episodes: [MISSING_EPISODE] })

  expect(statistics.isStalled).toBe(false)
  expect(statistics.stalledSince).toBeNull()
  expect(statistics.sources.get(1)!.isStalled).toBe(false)
})

test('a followed series with no sources is stalled when an aired monitored episode is missing for four days', () => {
  const episode = createEpisode(1, 3, { airDateUtc: '2026-10-09T08:00:00Z' })

  const statistics = getStatistics({ episodes: [episode] })

  expect(statistics.isStalled).toBe(true)
  expect(statistics.stalledSince).toBe('2026-10-09T08:00:00Z')
})

test('a followed series with no sources is not stalled when the missing episode aired two days ago', () => {
  const episode = createEpisode(1, 3, { airDateUtc: '2026-10-11T08:00:00Z' })

  expect(getStatistics({ episodes: [episode] }).isStalled).toBe(false)
})

test('a followed series with no sources is not stalled by an old episode that is not monitored', () => {
  const episode = createEpisode(1, 3, { ...AIRED_FIVE_DAYS_AGO, monitored: false })

  expect(getStatistics({ episodes: [episode] }).isStalled).toBe(false)
})

test('a followed series is not stalled when an active source that covers the season has the episode', () => {
  const other = createSource({ id: 2, rank: 2, seasons: [1], changedAt: FIVE_DAYS_AGO })

  const statistics = getStatistics({
    sources: [QUIET_SOURCE, other],
    storedCodes: [createCode(2, 1, 3)],
    episodes: [MISSING_EPISODE],
  })

  expect(statistics.isStalled).toBe(false)
  // The first source is still stalled, because it is quiet and lacks the episode.
  expect(statistics.sources.get(1)!.isStalled).toBe(true)
  expect(statistics.sources.get(2)!.isStalled).toBe(false)
})

test.each([
  ['aired two days ago', createEpisode(1, 3, { airDateUtc: '2026-10-11T08:00:00Z' }), []],
  ['aired exactly three days ago', createEpisode(1, 3, { airDateUtc: '2026-10-10T08:00:00Z' }), []],
  ['is not monitored', createEpisode(1, 3, { ...AIRED_FIVE_DAYS_AGO, monitored: false }), []],
  ['has no air date', createEpisode(1, 3, { airDateUtc: null }), []],
  ['has a file', createEpisode(1, 3, { ...AIRED_FIVE_DAYS_AGO, hasFile: true }), []],
  ['is covered by a running job', MISSING_EPISODE, [createJob({ state: 'downloading', episodeIds: [1003] })]],
])('a followed series is not stalled when the episode %s', (_case, episode, jobs) => {
  const statistics = getStatistics({ sources: [QUIET_SOURCE], episodes: [episode], jobs })

  expect(statistics.isStalled).toBe(false)
  expect(statistics.sources.get(1)!.isStalled).toBe(false)
})

test('an episode that aired three days and one minute ago is old', () => {
  const episode = createEpisode(1, 3, { airDateUtc: '2026-10-10T07:59:00Z' })

  expect(getStatistics({ sources: [QUIET_SOURCE], episodes: [episode] }).isStalled).toBe(true)
})

test.each([
  ['3 days and 1 minute ago', '2026-10-10T07:59:00+00:00', true],
  ['exactly 3 days ago', '2026-10-10T08:00:00+00:00', false],
  ['2 days and 23 hours ago', '2026-10-10T09:00:00+00:00', false],
])('a source that changed %s is quiet: %p', (_case, changedAt, isQuiet) => {
  const source = createSource({ id: 1, seasons: [1], changedAt })

  const statistics = getStatistics({ sources: [source], episodes: [MISSING_EPISODE] })

  expect(statistics.isStalled).toBe(isQuiet)
  expect(statistics.sources.get(1)!.isStalled).toBe(isQuiet)
})

test('a source without a change time counts from the time when it was added', () => {
  const addedLongAgo = createSource({ id: 1, seasons: [1], changedAt: null, createdAt: FIVE_DAYS_AGO })
  const addedLately = createSource({ id: 1, seasons: [1], changedAt: null, createdAt: TWO_DAYS_AGO })

  const stalled = getStatistics({ sources: [addedLongAgo], episodes: [MISSING_EPISODE] })

  expect(stalled.isStalled).toBe(true)
  expect(stalled.stalledSince).toBe(FIVE_DAYS_AGO)
  expect(getStatistics({ sources: [addedLately], episodes: [MISSING_EPISODE] }).isStalled).toBe(false)
})

test('a quiet source for season 1 makes the series stalled, also when a source for season 2 changed yesterday', () => {
  const sourceOfSeasonTwo = createSource({ id: 2, rank: 2, seasons: [2], changedAt: YESTERDAY })

  const statistics = getStatistics({ sources: [QUIET_SOURCE, sourceOfSeasonTwo], episodes: [MISSING_EPISODE] })

  expect(statistics.isStalled).toBe(true)
  expect(statistics.stalledSince).toBe(FIVE_DAYS_AGO)
  expect(statistics.sources.get(2)!.isStalled).toBe(false)
})

test('an old missing episode of a season that no source covers makes the series stalled from its air time', () => {
  const episodeOfSeasonTwo = createEpisode(2, 1, AIRED_FIVE_DAYS_AGO)

  const statistics = getStatistics({ sources: [QUIET_SOURCE], episodes: [episodeOfSeasonTwo] })

  expect(statistics.isStalled).toBe(true)
  expect(statistics.stalledSince).toBe(AIRED_FIVE_DAYS_AGO.airDateUtc)
  expect(statistics.sources.get(1)!.isStalled).toBe(false)
})

test('an old missing episode of a season that only a paused source covers makes the series stalled', () => {
  const episodeOfSeasonThree = createEpisode(3, 1, AIRED_FIVE_DAYS_AGO)
  const pausedSource = createSource({ id: 2, rank: 2, seasons: [3], isPaused: true, changedAt: YESTERDAY })

  const statistics = getStatistics({
    sources: [QUIET_SOURCE, pausedSource],
    episodes: [episodeOfSeasonThree],
  })

  expect(statistics.isStalled).toBe(true)
  expect(statistics.sources.get(1)!.isStalled).toBe(false)
  expect(statistics.sources.get(2)!.isStalled).toBe(false)
})

test('the stalled time of one episode is the newest last change among the active sources of its season', () => {
  const changedLater = createSource({ id: 2, rank: 2, seasons: [1], changedAt: FOUR_DAYS_AGO })
  // A paused source and a source of another season do not count, although they changed later.
  const paused = createSource({ id: 3, rank: 3, seasons: [1], isPaused: true, changedAt: TWO_DAYS_AGO })
  const ofOtherSeason = createSource({ id: 4, rank: 4, seasons: [2], changedAt: YESTERDAY })

  const statistics = getStatistics({
    sources: [QUIET_SOURCE, changedLater, paused, ofOtherSeason],
    episodes: [MISSING_EPISODE],
  })

  expect(statistics.stalledSince).toBe(FOUR_DAYS_AGO)
})

test('with several old missing episodes the stalled time is the earliest of their times', () => {
  const sourceOfSeasonOne = createSource({ id: 1, seasons: [1], changedAt: FOUR_DAYS_AGO })
  const sourceOfSeasonTwo = createSource({ id: 2, rank: 2, seasons: [2], changedAt: SIX_DAYS_AGO })

  const statistics = getStatistics({
    sources: [sourceOfSeasonOne, sourceOfSeasonTwo],
    episodes: [MISSING_EPISODE, createEpisode(2, 1, AIRED_FIVE_DAYS_AGO)],
  })

  expect(statistics.stalledSince).toBe(SIX_DAYS_AGO)
})

test('a followed series whose sources are all paused is stalled, and a paused source is not stalled', () => {
  const paused = createSource({ id: 1, seasons: [1], isPaused: true, changedAt: YESTERDAY })

  const statistics = getStatistics({ sources: [paused], episodes: [MISSING_EPISODE] })

  expect(statistics.isStalled).toBe(true)
  expect(statistics.sources.get(1)!.isStalled).toBe(false)
})

test('a paused source does not count for stalled, with the episode or with a late change', () => {
  const pausedWithEpisode = createSource({ id: 2, rank: 2, seasons: [1], isPaused: true, changedAt: YESTERDAY })

  const statistics = getStatistics({
    sources: [QUIET_SOURCE, pausedWithEpisode],
    storedCodes: [createCode(2, 1, 3)],
    episodes: [MISSING_EPISODE],
  })

  expect(statistics.isStalled).toBe(true)
  expect(statistics.stalledSince).toBe(FIVE_DAYS_AGO)
})

test('a source with a failed check and the mark for a mapping check counts like every other active source', () => {
  const source = createSource({
    id: 1,
    seasons: [1],
    changedAt: FIVE_DAYS_AGO,
    error: 'The tracker answered with the status 503.',
    needsMappingCheck: true,
  })

  const statistics = getStatistics({ sources: [source], episodes: [MISSING_EPISODE] })

  expect(statistics.isStalled).toBe(true)
  expect(statistics.sources.get(1)!.isStalled).toBe(true)
})

test.each([
  ['is paused', createSource({ id: 1, seasons: [1], changedAt: FIVE_DAYS_AGO, isPaused: true }), []],
  ['changed two days ago', createSource({ id: 1, seasons: [1], changedAt: TWO_DAYS_AGO }), []],
  ['has the episode', QUIET_SOURCE, [createCode(1, 1, 3)]],
  ['does not cover the season', createSource({ id: 1, seasons: [2], changedAt: FIVE_DAYS_AGO }), []],
])('a source is not stalled when it %s', (_case, source, storedCodes) => {
  const statistics = getStatistics({ sources: [source], storedCodes, episodes: [MISSING_EPISODE] })

  expect(statistics.sources.get(1)!.isStalled).toBe(false)
})

test('a source has an episode also when the stored code carries the failed mark', () => {
  const statistics = getStatistics({
    sources: [QUIET_SOURCE],
    storedCodes: [{ ...createCode(1, 1, 3), isFailed: true }],
    episodes: [MISSING_EPISODE],
  })

  expect(statistics.isStalled).toBe(false)
  expect(statistics.episodes.get(1003)).toMatchObject({ sourcesWith: 1, sourcesTotal: 1 })
})

test('the sources of an episode are the active sources that cover its season', () => {
  const sourceOfSeasonOne = createSource({ id: 1, seasons: [1] })
  const sourceOfSeasonTwo = createSource({ id: 2, rank: 2, seasons: [2] })
  const pausedWithEpisode = createSource({ id: 3, rank: 3, seasons: [2], isPaused: true })
  const withoutEpisode = createSource({ id: 4, rank: 4, seasons: [1, 2] })

  const statistics = getStatistics({
    sources: [sourceOfSeasonOne, sourceOfSeasonTwo],
    storedCodes: [createCode(1, 1, 1), createCode(2, 2, 1)],
    episodes: [createEpisode(2, 1), createEpisode(2, 2)],
  })
  const withMoreSources = getStatistics({
    sources: [sourceOfSeasonOne, sourceOfSeasonTwo, pausedWithEpisode, withoutEpisode],
    storedCodes: [createCode(2, 2, 1), createCode(3, 2, 1)],
    episodes: [createEpisode(2, 1)],
  })

  expect(statistics.episodes.get(2001)).toMatchObject({ sourcesWith: 1, sourcesTotal: 1 })
  expect(statistics.episodes.get(2002)).toMatchObject({ sourcesWith: 0, sourcesTotal: 1 })
  // The paused source is in neither number, and the source without the episode is only in the total.
  expect(withMoreSources.episodes.get(2001)).toMatchObject({ sourcesWith: 1, sourcesTotal: 2 })
})

const EPISODE_WITH_FILE = createEpisode(1, 3, { hasFile: true })
const SOURCE_A = createSource({ id: 1, rank: 1, seasons: [1] })
const SOURCE_B = createSource({ id: 2, rank: 2, seasons: [1], topicKey: 'othertracker:77', topicUrl: null })
const FIRST_SEEN_AT_10 = '2026-10-09T10:00:00+00:00'
const FIRST_SEEN_AT_13 = '2026-10-09T13:00:00+00:00'

function createImportedJob(id: number, sourceId: number | null, fields: Parameters<typeof createJob>[0] = {}): Job {
  const siteName = sourceId === null ? null : 'exampletracker'
  return createJob({ id, sourceId, siteName, state: 'imported', episodeIds: [1003], ...fields })
}

test('the winner of an episode with a file is the source of the job that imported it', () => {
  const statistics = getStatistics({
    sources: [SOURCE_A, SOURCE_B],
    jobs: [createImportedJob(1, 2)],
    episodes: [EPISODE_WITH_FILE],
  })

  expect(statistics.episodes.get(1003)!.winnerName).toBe('othertracker')
})

test('after a fallback the winner is the source of the job that imported the episode', () => {
  const failedJob = createJob({
    id: 1,
    sourceId: 1,
    siteName: 'exampletracker',
    state: 'failed',
    episodeIds: [1003],
    createdAt: '2026-10-09T10:00:00+00:00',
  })
  const importedJob = createImportedJob(2, 2, { createdAt: '2026-10-09T13:00:00+00:00' })

  const statistics = getStatistics({
    sources: [SOURCE_A, SOURCE_B],
    // Source A had the episode first, and its job failed.
    storedCodes: [createCode(1, 1, 3, FIRST_SEEN_AT_10), createCode(2, 1, 3, FIRST_SEEN_AT_13)],
    jobs: [failedJob, importedJob],
    episodes: [EPISODE_WITH_FILE],
  })

  expect(statistics.episodes.get(1003)).toMatchObject({
    winnerName: 'othertracker',
    runnerUpName: null,
    leadHours: null,
  })
})

test('of two jobs that imported an episode the newest one gives the winner', () => {
  const older = createImportedJob(1, 1, { createdAt: '2026-10-09T10:00:00+00:00' })
  const newer = createImportedJob(2, 2, { createdAt: '2026-10-10T10:00:00+00:00' })

  const statistics = getStatistics({
    sources: [SOURCE_A, SOURCE_B],
    jobs: [newer, older],
    episodes: [EPISODE_WITH_FILE],
  })

  expect(statistics.episodes.get(1003)!.winnerName).toBe('othertracker')
})

test('a retry makes an older job the winner when it imported last, and a job that imported only other episodes is no winner', () => {
  // Job 1 was created first and imported after its retry. Job 3 imported episode 1004 only.
  const retried = createImportedJob(1, 1, { createdAt: '2026-10-09T10:00:00+00:00', updatedAt: '2026-10-12T10:00:00+00:00' })
  const newer = createImportedJob(2, 2, { createdAt: '2026-10-10T10:00:00+00:00', updatedAt: '2026-10-10T11:00:00+00:00' })
  const partial = createImportedJob(3, 2, {
    episodeIds: [1003, 1004], importedEpisodeIds: [1004], createdAt: '2026-10-11T10:00:00+00:00', updatedAt: '2026-10-13T07:00:00+00:00',
  })

  const statistics = getStatistics({
    sources: [SOURCE_A, SOURCE_B],
    jobs: [newer, retried, partial],
    episodes: [EPISODE_WITH_FILE],
  })

  expect(statistics.episodes.get(1003)!.winnerName).toBe('exampletracker')
  expect(statistics.sources.get(1)!.winCount).toBe(1)
  expect(statistics.sources.get(2)!.winCount).toBe(0)
})

test('the winner of an episode that downloads is the source of the running job', () => {
  const olderImport = createImportedJob(1, 1, { createdAt: '2026-10-09T10:00:00+00:00' })
  const runningJob = createJob({
    id: 2,
    sourceId: 2,
    siteName: 'othertracker',
    state: 'downloading',
    episodeIds: [1003],
    createdAt: '2026-10-12T10:00:00+00:00',
  })

  const statistics = getStatistics({
    sources: [SOURCE_A, SOURCE_B],
    jobs: [olderImport, runningJob],
    episodes: [createEpisode(1, 3)],
  })

  expect(statistics.episodes.get(1003)!.winnerName).toBe('othertracker')
})

test('a newer job that failed or still runs does not change the winner of an episode with a file', () => {
  const importedJob = createImportedJob(1, 1, { createdAt: '2026-10-09T10:00:00+00:00' })
  const laterJobs = (['failed', 'downloading'] as const).map((state, index) =>
    createJob({
      id: 2 + index,
      sourceId: 2,
      siteName: 'othertracker',
      state,
      episodeIds: [1003],
      createdAt: '2026-10-11T10:00:00+00:00',
    }),
  )

  const statistics = getStatistics({
    sources: [SOURCE_A, SOURCE_B],
    jobs: [importedJob, ...laterJobs],
    episodes: [EPISODE_WITH_FILE],
  })

  expect(statistics.episodes.get(1003)!.winnerName).toBe('exampletracker')
  expect(statistics.sources.get(1)!.winCount).toBe(1)
})

test('a newer job that failed does not change the winner of an episode that downloads', () => {
  const runningJob = createJob({
    id: 1,
    sourceId: 1,
    siteName: 'exampletracker',
    state: 'downloading',
    episodeIds: [1003],
    createdAt: '2026-10-12T10:00:00+00:00',
  })
  const failedJob = createJob({
    id: 2,
    sourceId: 2,
    siteName: 'othertracker',
    state: 'failed',
    episodeIds: [1003],
    createdAt: '2026-10-12T11:00:00+00:00',
  })

  const statistics = getStatistics({
    sources: [SOURCE_A, SOURCE_B],
    jobs: [runningJob, failedJob],
    episodes: [createEpisode(1, 3)],
  })

  expect(statistics.episodes.get(1003)!.winnerName).toBe('exampletracker')
})

test('an episode without a file and without a running job has no winner', () => {
  const statistics = getStatistics({
    sources: [SOURCE_A],
    jobs: [createImportedJob(1, 1)],
    episodes: [createEpisode(1, 3)],
  })

  expect(statistics.episodes.get(1003)!.winnerName).toBeNull()
})

test('an episode whose newest importing job had no source has no winner', () => {
  const withSource = createImportedJob(1, 1, { createdAt: '2026-10-09T10:00:00+00:00' })
  const withoutSource = createImportedJob(2, null, { createdAt: '2026-10-10T10:00:00+00:00' })

  const statistics = getStatistics({
    sources: [SOURCE_A],
    jobs: [withSource, withoutSource],
    episodes: [EPISODE_WITH_FILE],
  })

  expect(statistics.episodes.get(1003)!.winnerName).toBeNull()
  expect(statistics.sources.get(1)!.winCount).toBe(0)
})

test('the winner is named by the label of its source, which carries the rank for two sources of one site', () => {
  const secondOfSameSite = createSource({ id: 2, rank: 2, seasons: [1], topicKey: 'exampletracker:640002' })

  const statistics = getStatistics({
    sources: [SOURCE_A, secondOfSameSite],
    jobs: [createImportedJob(1, 2)],
    episodes: [EPISODE_WITH_FILE],
  })

  expect(statistics.episodes.get(1003)!.winnerName).toBe('exampletracker #2')
})

test('the label of the winner numbers the places in the order of priority and rank, not the stored ranks', () => {
  const lowPriority = createSource({ id: 1, rank: 1, priority: 0, seasons: [1], topicKey: 'exampletracker:640001' })
  const highPriority = createSource({ id: 2, rank: 2, priority: 5, seasons: [1], topicKey: 'exampletracker:640002' })

  const statistics = getStatistics({
    sources: [lowPriority, highPriority],
    jobs: [createImportedJob(1, 1), createImportedJob(2, 2, { episodeIds: [1004] })],
    episodes: [EPISODE_WITH_FILE, createEpisode(1, 4, { hasFile: true })],
  })

  expect(statistics.episodes.get(1003)!.winnerName).toBe('exampletracker #2')
  expect(statistics.episodes.get(1004)!.winnerName).toBe('exampletracker #1')
})

test('with equal first-seen times the runner-up is the source of the higher priority, also with a higher rank number', () => {
  const winner = createSource({ id: 1, rank: 1, priority: 1, seasons: [1] })
  const lowPriority = createSource({ id: 2, rank: 2, priority: 0, seasons: [1], topicKey: 'thirdtracker:5' })
  const highPriority = createSource({ id: 3, rank: 3, priority: 5, seasons: [1], topicKey: 'othertracker:7' })

  const statistics = getStatistics({
    sources: [winner, lowPriority, highPriority],
    storedCodes: [
      createCode(1, 1, 3, FIRST_SEEN_AT_10),
      createCode(2, 1, 3, FIRST_SEEN_AT_10),
      createCode(3, 1, 3, FIRST_SEEN_AT_10),
    ],
    jobs: [createImportedJob(1, 1)],
    episodes: [EPISODE_WITH_FILE],
  })

  expect(statistics.episodes.get(1003)).toMatchObject({ runnerUpName: 'othertracker', leadHours: 0 })
})

test.each([
  ['imported', EPISODE_WITH_FILE],
  ['downloading', createEpisode(1, 3)],
] as const)('the stored site name of a %s job names the winner after its source was removed', (state, episode) => {
  // The removal empties the source id of the job and keeps its site name.
  const jobOfRemovedSource = createImportedJob(1, null, { siteName: 'oldtracker', state })

  const statistics = getStatistics({
    sources: [SOURCE_A],
    storedCodes: [createCode(1, 1, 3, FIRST_SEEN_AT_13)],
    jobs: [jobOfRemovedSource],
    episodes: [episode],
  })

  expect(statistics.episodes.get(1003)).toMatchObject({
    winnerName: 'oldtracker',
    runnerUpName: null,
    leadHours: null,
  })
  expect(statistics.sources.get(1)!.winCount).toBe(0)
})

test('the lead is the time between the first-seen times of the winner and of the runner-up', () => {
  const statistics = getStatistics({
    sources: [SOURCE_A, SOURCE_B],
    storedCodes: [createCode(1, 1, 3, FIRST_SEEN_AT_10), createCode(2, 1, 3, FIRST_SEEN_AT_13)],
    jobs: [createImportedJob(1, 1)],
    episodes: [EPISODE_WITH_FILE],
  })

  expect(statistics.episodes.get(1003)).toMatchObject({
    winnerName: 'exampletracker',
    runnerUpName: 'othertracker',
    leadHours: 3,
  })
})

test('with three sources the runner-up is the second by first-seen time, and the lead is measured to it', () => {
  const sourceC = createSource({ id: 3, rank: 3, seasons: [1], topicKey: 'thirdtracker:5', topicUrl: null })

  const statistics = getStatistics({
    sources: [SOURCE_A, SOURCE_B, sourceC],
    storedCodes: [
      createCode(1, 1, 3, FIRST_SEEN_AT_10),
      createCode(2, 1, 3, '2026-10-09T16:00:00+00:00'),
      createCode(3, 1, 3, FIRST_SEEN_AT_13),
    ],
    jobs: [createImportedJob(1, 1)],
    episodes: [EPISODE_WITH_FILE],
  })

  expect(statistics.episodes.get(1003)).toMatchObject({ runnerUpName: 'thirdtracker', leadHours: 3 })
})

test('equal first-seen times give a lead of 0 hours, and the higher-ranked source is the runner-up', () => {
  // A sort of the ranks 2 and 10 as texts would put 10 first.
  const sourceC = createSource({ id: 3, rank: 10, seasons: [1], topicKey: 'thirdtracker:5', topicUrl: null })

  const statistics = getStatistics({
    // The sources are passed against their rank order.
    sources: [sourceC, SOURCE_B, SOURCE_A],
    storedCodes: [
      createCode(3, 1, 3, FIRST_SEEN_AT_10),
      createCode(2, 1, 3, FIRST_SEEN_AT_10),
      createCode(1, 1, 3, FIRST_SEEN_AT_10),
    ],
    jobs: [createImportedJob(1, 1)],
    episodes: [EPISODE_WITH_FILE],
  })

  expect(statistics.episodes.get(1003)).toMatchObject({ runnerUpName: 'othertracker', leadHours: 0 })
})

test.each([
  ['12:29', '2026-10-09T12:29:00+00:00', 2],
  ['12:30', '2026-10-09T12:30:00+00:00', 3],
  ['10:20', '2026-10-09T10:20:00+00:00', 0],
])('a runner-up at %s after a winner at 10:00 gives a lead of %p whole hours', (_time, firstSeenAt, leadHours) => {
  const statistics = getStatistics({
    sources: [SOURCE_A, SOURCE_B],
    storedCodes: [createCode(1, 1, 3, FIRST_SEEN_AT_10), createCode(2, 1, 3, firstSeenAt)],
    jobs: [createImportedJob(1, 1)],
    episodes: [EPISODE_WITH_FILE],
  })

  expect(statistics.episodes.get(1003)!.leadHours).toBe(leadHours)
})

test('a source that had the episode before the winner is no runner-up, so no lead is below 0', () => {
  const statistics = getStatistics({
    sources: [SOURCE_A, SOURCE_B],
    storedCodes: [createCode(1, 1, 3, FIRST_SEEN_AT_13), createCode(2, 1, 3, FIRST_SEEN_AT_10)],
    jobs: [createImportedJob(1, 1)],
    episodes: [EPISODE_WITH_FILE],
  })

  expect(statistics.episodes.get(1003)).toMatchObject({
    winnerName: 'exampletracker',
    runnerUpName: null,
    leadHours: null,
  })
})

const WINNER_CODE = createCode(1, 1, 3, FIRST_SEEN_AT_10)
const OTHER_CODE = createCode(2, 1, 3, FIRST_SEEN_AT_13)
const WINNER_CODE_SEEN_WHEN_STORED = { ...WINNER_CODE, isSeenWhenStored: true }
const OTHER_CODE_SEEN_WHEN_STORED = { ...OTHER_CODE, isSeenWhenStored: true }

test.each([
  ['the code of the winner was seen when the source was stored', [WINNER_CODE_SEEN_WHEN_STORED, OTHER_CODE]],
  ['the code of the runner-up was seen when the source was stored', [WINNER_CODE, OTHER_CODE_SEEN_WHEN_STORED]],
  ['only one source has the episode', [WINNER_CODE]],
  ['the winner does not have the episode among its stored codes', [OTHER_CODE]],
])('lead and runner-up are empty when %s', (_case, storedCodes) => {
  const statistics = getStatistics({
    sources: [SOURCE_A, SOURCE_B],
    storedCodes,
    jobs: [createImportedJob(1, 1)],
    episodes: [EPISODE_WITH_FILE],
  })

  expect(statistics.episodes.get(1003)).toMatchObject({
    winnerName: 'exampletracker',
    runnerUpName: null,
    leadHours: null,
  })
})

test('a first candidate with the flag gives no runner-up, also when a later candidate has no flag', () => {
  const sourceC = createSource({ id: 3, rank: 3, seasons: [1], topicKey: 'thirdtracker:5', topicUrl: null })

  const statistics = getStatistics({
    sources: [SOURCE_A, SOURCE_B, sourceC],
    storedCodes: [
      WINNER_CODE,
      { ...createCode(2, 1, 3, '2026-10-09T11:00:00+00:00'), isSeenWhenStored: true },
      createCode(3, 1, 3, FIRST_SEEN_AT_13),
    ],
    jobs: [createImportedJob(1, 1)],
    episodes: [EPISODE_WITH_FILE],
  })

  expect(statistics.episodes.get(1003)).toMatchObject({ runnerUpName: null, leadHours: null })
})

test.each([
  ['is paused', createSource({ id: 2, rank: 2, seasons: [1], isPaused: true, topicKey: 'othertracker:77' })],
  ['does not cover the season', createSource({ id: 2, rank: 2, seasons: [2], topicKey: 'othertracker:77' })],
])('a source that %s is no runner-up', (_case, other) => {
  const statistics = getStatistics({
    sources: [SOURCE_A, other],
    storedCodes: [WINNER_CODE, OTHER_CODE],
    jobs: [createImportedJob(1, 1)],
    episodes: [EPISODE_WITH_FILE],
  })

  expect(statistics.episodes.get(1003)).toMatchObject({ runnerUpName: null, leadHours: null })
})

test('a paused winner still has a runner-up and a lead', () => {
  const pausedWinner = createSource({ id: 1, rank: 1, seasons: [1], isPaused: true })

  const statistics = getStatistics({
    sources: [pausedWinner, SOURCE_B],
    storedCodes: [WINNER_CODE, OTHER_CODE],
    jobs: [createImportedJob(1, 1)],
    episodes: [EPISODE_WITH_FILE],
  })

  expect(statistics.episodes.get(1003)).toMatchObject({ runnerUpName: 'othertracker', leadHours: 3 })
})

test('the wins of a source count the episodes with a file whose winner it is', () => {
  const episodes = [
    createEpisode(1, 1, { hasFile: true }),
    createEpisode(1, 2, { hasFile: true }),
    createEpisode(1, 3, { hasFile: true }),
    // This episode still downloads, so it is no win yet.
    createEpisode(1, 4),
    // The file of this episode is gone.
    createEpisode(1, 5),
  ]
  const jobs = [
    createImportedJob(1, 1, { episodeIds: [1001, 1002] }),
    createImportedJob(2, 2, { episodeIds: [1003], createdAt: '2026-10-11T08:00:00+00:00' }),
    createJob({ id: 3, sourceId: 1, siteName: 'exampletracker', state: 'downloading', episodeIds: [1004] }),
    createImportedJob(4, 1, { episodeIds: [1005] }),
    // An older job of source A imported S01E03 too. Only the job that imported last counts.
    createImportedJob(5, 1, { episodeIds: [1003], createdAt: '2026-10-09T08:00:00+00:00', updatedAt: '2026-10-09T09:00:00+00:00' }),
  ]

  const statistics = getStatistics({ sources: [SOURCE_A, SOURCE_B], jobs, episodes })

  expect(statistics.sources.get(1)!.winCount).toBe(2)
  expect(statistics.sources.get(2)!.winCount).toBe(1)
  expect(statistics.episodes.get(1004)!.winnerName).toBe('exampletracker')
})

test('a paused source keeps its wins and is still named as the winner', () => {
  const paused = createSource({ id: 1, seasons: [1], isPaused: true })

  const statistics = getStatistics({
    sources: [paused],
    jobs: [createImportedJob(1, 1)],
    episodes: [EPISODE_WITH_FILE],
  })

  expect(statistics.sources.get(1)!.winCount).toBe(1)
  expect(statistics.episodes.get(1003)!.winnerName).toBe('exampletracker')
})

test('the newest episode of a source is its highest stored code by season and episode as numbers', () => {
  const paused = createSource({ id: 2, rank: 2, seasons: [2, 3], isPaused: true })

  const statistics = getStatistics({
    sources: [SOURCE_A, paused],
    storedCodes: [
      createCode(1, 2, 10),
      createCode(1, 2, 9),
      createCode(1, 1, 12),
      createCode(2, 2, 10),
      createCode(2, 3, 1),
    ],
  })

  expect(statistics.sources.get(1)!.newestEpisode).toEqual({ seasonNumber: 2, episodeNumber: 10 })
  expect(statistics.sources.get(2)!.newestEpisode).toEqual({ seasonNumber: 3, episodeNumber: 1 })
})

test('a source without stored codes has no newest episode', () => {
  const statistics = getStatistics({ sources: [SOURCE_A, SOURCE_B], storedCodes: [createCode(2, 1, 1)] })

  expect(statistics.sources.get(1)).toEqual({ isStalled: false, winCount: 0, newestEpisode: null })
})
