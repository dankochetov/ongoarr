import { expect, test } from 'bun:test'
import type { Episode } from '../shared/episodes'
import { createEpisode, createLongSeries, createTwoSeasons } from '../shared/episodes.fixture'
import { getCheckPlan, getMappingParameters, isReplacementDecision } from './checks'
import type { CheckDecision, CheckInput, CheckJob } from './checks'
import { toErrorAnswer } from './errors'
import { mapFiles } from './mapping'
import type { Source, StoredCode } from './schema'
import { createSource } from './sources.fixture'
import { ALL_UNKNOWN, ALL_UNWATCHED } from './watch-states'

const STORED_HASH = '0123456789abcdef0123456789abcdef01234567'
const NEW_HASH = '89abcdef0123456789abcdef0123456789abcdef'
const MIGRATION_TIME = '2026-10-01T00:00:00+00:00'
const FIRST_SEEN_TIME = '2026-10-05T08:00:00+00:00'
const EARLIER_JOB_TIME = '2026-10-10T08:00:00+00:00'
const LATER_JOB_TIME = '2026-10-11T08:00:00+00:00'
const CHECK_TIME = '2026-10-13T08:00:00+00:00'

/**
 * A source after a confirm under 'Season 2' that the owner did not choose, with a torrent that was read. Its priority
 * is 0, so it replaces no file unless the case gives a priority.
 */
function createConfirmedSource(fields: Partial<Source> = {}): Source {
  return createSource({
    infoHash: STORED_HASH,
    priority: 0,
    seasons: [2],
    areCodesRead: true,
    isNumberingConfirmed: true,
    isNumberingUsed: true,
    numberingKind: 'season',
    numberingSeasonNumber: 2,
    ...fields,
  })
}

/** The stored numbering 'Absolute numbers' with its start episode. */
function createAbsoluteNumbering(
  startSeasonNumber: number,
  startEpisodeNumber: number,
  isNumberingChosenByOwner: boolean,
): Partial<Source> {
  return {
    numberingKind: 'absolute',
    numberingSeasonNumber: null,
    startSeasonNumber,
    startEpisodeNumber,
    isNumberingChosenByOwner,
  }
}

/** The stored codes of source 1. Each code is written as its season number and its episode number. */
function createCodes(codes: [number, number][], fields: Partial<StoredCode> = {}): StoredCode[] {
  return codes.map(([seasonNumber, episodeNumber]) => ({
    sourceId: 1,
    seasonNumber,
    episodeNumber,
    firstSeenAt: FIRST_SEEN_TIME,
    isSeenWhenStored: false,
    isFailed: false,
    ...fields,
  }))
}

/** A job that covers the episodes with the ids. The id of an episode is its season times 1000 plus its number. */
function createJob(state: CheckJob['state'], episodeIds: number[], createdAt = EARLIER_JOB_TIME, id = 1): CheckJob {
  return {
    id, state, createdAt, updatedAt: createdAt, episodeIds, importedEpisodeIds: null,
    sourceId: null, infoHash: STORED_HASH, siteName: null, origin: null,
  }
}

type CheckSetup = {
  source: Source
  storedCodes?: StoredCode[]
  /** The names of the files of the fetched torrent. */
  names: string[]
  infoHash?: string
  episodes?: Episode[]
  jobs?: CheckJob[]
  migratedAt?: string | null
  sources?: CheckInput['sources']
  nyaaPriority?: number
  torrentName?: string
  getWatchState?: CheckInput['getWatchState']
}

function getInputOf(setup: CheckSetup): CheckInput {
  const { episodes = createTwoSeasons(), migratedAt = MIGRATION_TIME } = setup
  return {
    source: setup.source,
    storedCodes: setup.storedCodes ?? [],
    infoHash: setup.infoHash ?? NEW_HASH,
    torrentName: setup.torrentName ?? 'Series [new]',
    episodes,
    jobs: setup.jobs ?? [],
    migratedAt,
    sources: setup.sources ?? [],
    nyaaPriority: setup.nyaaPriority ?? 0,
    getWatchState: setup.getWatchState ?? ALL_UNWATCHED,
    isFollowed: true,
    checkedAt: CHECK_TIME,
  }
}

/** The steps of a check without its services: the torrent is mapped only when the check needs the mapping. */
function getDecision(setup: CheckSetup): CheckDecision {
  const { episodes = createTwoSeasons() } = setup
  const input = getInputOf(setup)
  const plan = getCheckPlan(input)
  if (!plan.needsMapping) return plan.decision
  const mapping = mapFiles({
    ...getMappingParameters(setup.source),
    files: setup.names.map((name) => ({ name, size: 1000 })),
    sonarrReadings: {},
    releaseSeason: null,
    torrentName: input.torrentName,
    animeSeason: null,
    episodes,
    seriesTitles: ['Series'],
  })
  return plan.decide(mapping)
}

function getTakenNames(decision: CheckDecision): string[] {
  return decision.files.map((file) => file.name)
}

/** Each stored code of the decision as a code such as 'S02E03'. */
function getCodes(decision: CheckDecision): string[] {
  const pad = (number: number) => String(number).padStart(2, '0')
  return decision.storedCodes!.map((code) => `S${pad(code.seasonNumber)}E${pad(code.episodeNumber)}`)
}

const NOTHING: CheckDecision = { files: [], changes: {}, storedCodes: null }

// The fixture 'two seasons': season 1 has 12 episodes with files, and season 2 has 12 episodes without files.

test('a changed source takes every monitored episode without a file that no running job covers', () => {
  const episodes = [
    createEpisode(2, 1),
    createEpisode(2, 2, { monitored: false }),
    createEpisode(2, 3),
    createEpisode(2, 4, { airDateUtc: '2099-01-01T00:00:00Z' }),
    createEpisode(2, 5, { airDateUtc: null }),
    createEpisode(2, 6, { hasFile: true }),
  ]

  const decision = getDecision({
    source: createConfirmedSource(),
    names: [1, 2, 3, 4, 5, 6].map((number) => `Series - 0${number}.mkv`),
    episodes,
    jobs: [createJob('downloading', [2003])],
  })

  // The air date is not tested: episode 4 airs in the future, and episode 5 has no air date.
  expect(getTakenNames(decision)).toEqual(['Series - 01.mkv', 'Series - 04.mkv', 'Series - 05.mkv'])
})

test('a changed torrent without a monitored episode without a file downloads nothing, and the change is stored', () => {
  const decision = getDecision({
    source: createConfirmedSource({ numberingSeasonNumber: 1, seasons: [2] }),
    storedCodes: createCodes([[1, 1]], { isFailed: true }),
    names: ['Series - 01.mkv', 'Series - 02.mkv'],
  })

  expect(decision).toEqual({
    files: [],
    changes: {
      infoHash: NEW_HASH,
      name: 'Series [new]',
      changedAt: CHECK_TIME,
      seasons: [1],
      needsMappingCheck: false,
      areCodesRead: true,
      acceptedUnmappedPaths: [],
    },
    // The code that stays keeps its time and loses its failed mark. The new code gets the time of the check.
    storedCodes: [...createCodes([[1, 1]]), ...createCodes([[1, 2]], { firstSeenAt: CHECK_TIME })],
  })
})

test('a check of a source with no stored subtitle level stores known Russian when the file list has a Russian subtitle file', () => {
  const names = ['Series - 01.mkv', 'Series - 01.rus.ass']

  const withoutLevel = getDecision({ source: createConfirmedSource(), names })
  const withLevel = getDecision({ source: createConfirmedSource({ subtitleLevel: 'englishOnly' }), names })
  const withoutRussianFile = getDecision({ source: createConfirmedSource(), names: ['Series - 01.mkv'] })

  expect(withoutLevel.changes.subtitleLevel).toBe('knownRussian')
  expect(withLevel.changes.subtitleLevel).toBeUndefined()
  expect(withoutRussianFile.changes.subtitleLevel).toBeUndefined()
})

test('a check of a source from a nyaa download link stores no subtitle level from a Russian subtitle file', () => {
  const source = createConfirmedSource({
    topicUrl: null,
    topicKey: null,
    downloadUrl: 'https://nyaa.si/download/2105135.torrent',
  })

  const decision = getDecision({ source, names: ['[Group] Series - 01.mkv', '[Group] Series - 01.rus.ass'] })

  expect(decision.changes.subtitleLevel).toBeUndefined()
})

test('the mapping of a check uses the stored numbering and the stored start episode', () => {
  const decision = getDecision({
    source: createConfirmedSource({ ...createAbsoluteNumbering(9, 1, false), seasons: [9] }),
    names: ['Series - 22.mkv', 'Series - 23.mkv'],
    episodes: createLongSeries(),
  })

  // Season 9 of the fixture 'long series' has 22 episodes, so the number 23 from S09E01 is S10E01.
  expect(getCodes(decision)).toEqual(['S09E22', 'S10E01'])
  expect(getTakenNames(decision)).toEqual(['Series - 22.mkv', 'Series - 23.mkv'])
  expect(decision.changes.seasons).toEqual([9, 10])
})

test('an unchanged torrent without a failed job needs no mapping, and the check changes nothing', () => {
  const input = {
    source: createConfirmedSource(),
    storedCodes: createCodes([[2, 8]]),
    infoHash: STORED_HASH,
    torrentName: 'Series',
    episodes: createTwoSeasons(),
    jobs: [createJob('imported', [2008]), createJob('downloading', [2009])],
    migratedAt: MIGRATION_TIME,
    sources: [],
    nyaaPriority: 0,
    getWatchState: ALL_UNWATCHED,
    isFollowed: true,
    checkedAt: CHECK_TIME,
  }

  expect(getCheckPlan(input)).toEqual({ needsMapping: false, decision: NOTHING })
})

test('an unchanged source takes only an episode whose newest job failed, and leaves the other episodes', () => {
  const decision = getDecision({
    source: createConfirmedSource(),
    storedCodes: createCodes([
      [2, 8],
      [2, 9],
    ]),
    names: ['Series - 08.mkv', 'Series - 09.mkv'],
    infoHash: STORED_HASH,
    jobs: [createJob('failed', [2008])],
  })

  expect(getTakenNames(decision)).toEqual(['Series - 08.mkv'])
  expect(decision.changes).toEqual({})
  expect(decision.storedCodes).toBeNull()
})

test('the source of a failed job is left out for that episode while its torrent is the same', () => {
  const storedCodes = [...createCodes([[2, 8]], { isFailed: true }), ...createCodes([[2, 9]])]

  const decision = getDecision({
    source: createConfirmedSource(),
    storedCodes,
    names: ['Series - 08.mkv', 'Series - 09.mkv'],
    infoHash: STORED_HASH,
    jobs: [createJob('failed', [2008])],
  })

  expect(decision).toEqual(NOTHING)
})

test('a failed mark for one episode does not block the same source for another episode', () => {
  const storedCodes = [...createCodes([[2, 8]], { isFailed: true }), ...createCodes([[2, 9]])]

  const decision = getDecision({
    source: createConfirmedSource(),
    storedCodes,
    names: ['Series - 08.mkv', 'Series - 09.mkv'],
    infoHash: STORED_HASH,
    jobs: [createJob('failed', [2008]), createJob('failed', [2009])],
  })

  expect(getTakenNames(decision)).toEqual(['Series - 09.mkv'])
})

test('the fallback source takes the episode also when its code is from the time when the source was stored', () => {
  const decision = getDecision({
    source: createConfirmedSource(),
    storedCodes: createCodes([[2, 8]], { isSeenWhenStored: true }),
    names: ['Series - 08.mkv'],
    infoHash: STORED_HASH,
    jobs: [createJob('failed', [2008])],
  })

  expect(getTakenNames(decision)).toEqual(['Series - 08.mkv'])
})

test('a failed newest job from before the migration causes no take, and a later one does', () => {
  const setup = {
    source: createConfirmedSource(),
    storedCodes: createCodes([[2, 8]]),
    names: ['Series - 08.mkv'],
    infoHash: STORED_HASH,
  }

  const beforeMigration = getDecision({ ...setup, jobs: [createJob('failed', [2008], '2026-09-30T23:59:59+00:00')] })
  const afterMigration = getDecision({ ...setup, jobs: [createJob('failed', [2008], '2026-10-01T00:00:00+00:00')] })

  expect(beforeMigration).toEqual(NOTHING)
  expect(getTakenNames(afterMigration)).toEqual(['Series - 08.mkv'])
})

test('the newest job of an episode is the job that was created last', () => {
  const setup = {
    source: createConfirmedSource(),
    storedCodes: createCodes([[2, 8]]),
    names: ['Series - 08.mkv'],
    infoHash: STORED_HASH,
  }

  // Sonarr skipped the episode inside the newer job, which ended as imported.
  const skipped = getDecision({
    ...setup,
    jobs: [createJob('imported', [2008], LATER_JOB_TIME), createJob('failed', [2008], EARLIER_JOB_TIME)],
  })
  const failedLast = getDecision({
    ...setup,
    jobs: [createJob('failed', [2008], LATER_JOB_TIME), createJob('imported', [2008], EARLIER_JOB_TIME)],
  })

  expect(skipped).toEqual(NOTHING)
  expect(getTakenNames(failedLast)).toEqual(['Series - 08.mkv'])
})

test('an episode whose older job runs again after a retry is not taken', () => {
  const decision = getDecision({
    source: createConfirmedSource(),
    storedCodes: createCodes([[2, 8]]),
    names: ['Series - 08.mkv'],
    infoHash: STORED_HASH,
    jobs: [createJob('failed', [2008], LATER_JOB_TIME), createJob('downloading', [2008], EARLIER_JOB_TIME)],
  })

  expect(decision).toEqual(NOTHING)
})

test('an episode that the new mapping of an unchanged torrent does not give is not taken', () => {
  const decision = getDecision({
    source: createConfirmedSource(),
    storedCodes: createCodes([[2, 8]]),
    names: ['Series - 09.mkv'],
    infoHash: STORED_HASH,
    jobs: [createJob('failed', [2008])],
  })

  expect(decision).toEqual(NOTHING)
})

test('a paused source and a source with the mark take nothing from an unchanged torrent', () => {
  const setup = {
    storedCodes: createCodes([[2, 8]]),
    names: ['Series - 08.mkv'],
    infoHash: STORED_HASH,
    jobs: [createJob('failed', [2008])],
  }

  expect(getDecision({ ...setup, source: createConfirmedSource({ isPaused: true }) })).toEqual(NOTHING)
  // The mark stays, because the check stores nothing.
  expect(getDecision({ ...setup, source: createConfirmedSource({ needsMappingCheck: true }) })).toEqual(NOTHING)
})

/** The job that a check starts for its taken files. A later source of the same check gets it as a running job. */
function createJobOfDecision(decision: CheckDecision): CheckJob {
  const episodeIds = decision.files.flatMap((file) => file.video!.episodes.map((episode) => episode.id))
  return createJob('downloading', episodeIds, CHECK_TIME)
}

test('of two changed sources with the same episode the source with the higher rank takes it', () => {
  const higher = getDecision({ source: createConfirmedSource({ id: 1, rank: 1 }), names: ['Series - 08.mkv'] })
  const lower = getDecision({
    source: createConfirmedSource({ id: 2, rank: 2 }),
    names: ['Series - 08.mkv', 'Series - 09.mkv'],
    jobs: [createJobOfDecision(higher)],
  })

  expect(getTakenNames(higher)).toEqual(['Series - 08.mkv'])
  expect(getTakenNames(lower)).toEqual(['Series - 09.mkv'])
  // Both sources got episode 8 in the same check of the followed series, so its first-seen times are equal.
  expect(higher.storedCodes!.map((code) => code.firstSeenAt)).toEqual([CHECK_TIME])
  expect(lower.storedCodes!.map((code) => code.firstSeenAt)).toEqual([CHECK_TIME, CHECK_TIME])
})

test('an episode with a file and an episode that a running job covers are taken at no rank', () => {
  const decision = getDecision({
    source: createSource({ infoHash: STORED_HASH, seasons: [1, 2], areCodesRead: true, priority: 0 }),
    names: ['Series S01E05.mkv', 'Series S02E05.mkv', 'Series S02E06.mkv'],
    jobs: [createJob('downloading', [2005])],
  })

  expect(getTakenNames(decision)).toEqual(['Series S02E06.mkv'])
})

test('after a failed job the next source takes the episode, and the first one again after its torrent changed', () => {
  const failedJob = createJob('failed', [2008])
  const firstSource = createConfirmedSource({ id: 1, rank: 1 })
  const failedCodes = createCodes([[2, 8]], { isFailed: true })

  const first = { source: firstSource, storedCodes: failedCodes, names: ['Series - 08.mkv'], jobs: [failedJob] }

  const firstUnchanged = getDecision({ ...first, infoHash: STORED_HASH })
  const second = getDecision({
    source: createConfirmedSource({ id: 2, rank: 2 }),
    storedCodes: createCodes([[2, 8]], { sourceId: 2 }),
    names: ['Series - 08.mkv'],
    infoHash: STORED_HASH,
    jobs: [failedJob],
  })
  const firstChanged = getDecision(first)

  expect(firstUnchanged).toEqual(NOTHING)
  expect(getTakenNames(second)).toEqual(['Series - 08.mkv'])
  expect(getTakenNames(firstChanged)).toEqual(['Series - 08.mkv'])
  expect(firstChanged.storedCodes!.map((code) => code.isFailed)).toEqual([false])
})

test('a file with several episodes is taken when one of its episodes has no file and the other file has a lower priority', () => {
  const episodes = [createEpisode(2, 3, { hasFile: true }), createEpisode(2, 4)]

  const decision = getDecision({ source: createConfirmedSource({ priority: 1 }), names: ['Series - 03-04.mkv'], episodes })

  expect(getTakenNames(decision)).toEqual(['Series - 03-04.mkv'])
})

test('an extra with a stored link made by hand is taken, and an extra without a link is not', () => {
  const episodes = [createEpisode(0, 1), createEpisode(2, 1, { hasFile: true })]

  const decision = getDecision({
    source: createConfirmedSource({ linksMadeByHand: [{ path: 'Series - NCOP.mkv', code: 'S00E01' }] }),
    names: ['Series/Series - NCOP.mkv', 'Series/Series - NCED.mkv', 'Series/Series - 01.mkv'],
    episodes,
  })

  expect(getTakenNames(decision)).toEqual(['Series/Series - NCOP.mkv'])
  expect(getCodes(decision)).toEqual(['S00E01', 'S02E01'])
  expect(decision.changes.needsMappingCheck).toBe(false)
})

test('a second version is not taken, and of two files for one episode the first in name order is taken', () => {
  const decision = getDecision({
    source: createConfirmedSource(),
    names: ['Series/1080p/Series - 03.mkv', 'Series/720p/Series - 03.mkv', 'Series/720p/Series - 03v2.mkv'],
  })

  // In name order 720 comes before 1080.
  expect(getTakenNames(decision)).toEqual(['Series/720p/Series - 03.mkv'])
  expect(decision.changes.needsMappingCheck).toBe(false)
})

test('after a change a kept code keeps its time, a new code gets the check time, and a gone code is dropped', () => {
  const storedCodes = [
    ...createCodes([[2, 1]], { isSeenWhenStored: true, isFailed: true }),
    ...createCodes([[2, 2]], { firstSeenAt: '2026-10-06T08:00:00+00:00' }),
  ]

  const names = ['Series - 02.mkv', 'Series - 03.mkv']

  const decision = getDecision({ source: createConfirmedSource(), storedCodes, names })

  expect(decision.storedCodes).toEqual([
    ...createCodes([[2, 2]], { firstSeenAt: '2026-10-06T08:00:00+00:00' }),
    ...createCodes([[2, 3]], { firstSeenAt: CHECK_TIME }),
  ])
})

test('a code that stays keeps the flag of the time when the source was stored, and loses its failed mark', () => {
  const storedCodes = createCodes([[2, 1]], { isSeenWhenStored: true, isFailed: true })

  const decision = getDecision({ source: createConfirmedSource(), storedCodes, names: ['Series - 01.mkv'] })

  expect(decision.storedCodes).toEqual(createCodes([[2, 1]], { isSeenWhenStored: true, isFailed: false }))
})

test('after a change the covered seasons are the seasons of the new links, and they stay when no file has one', () => {
  const source = createConfirmedSource({ numberingKind: 'automatic', isNumberingConfirmed: false, seasons: [1] })

  const withLinks = getDecision({
    source,
    names: ['Series S00E01.mkv', 'Series S01E12-S02E01.mkv'],
    episodes: [...createTwoSeasons(), createEpisode(0, 1)],
  })
  const withoutLinks = getDecision({ source, names: ['Series - NCOP.mkv'] })

  expect(withLinks.changes.seasons).toEqual([0, 1, 2])
  expect(withoutLinks.changes).not.toHaveProperty('seasons')
  expect(withoutLinks.storedCodes).toEqual([])
})

test('the first reading stores the codes with the flag, accepts the unmapped files and takes nothing', () => {
  const source = createSource({ infoHash: STORED_HASH, seasons: [2], changedAt: null })

  const names = ['Series/Series S02E01.mkv', 'Series/Series S02E02.mkv', 'Series/Series S02E99.mkv']

  const decision = getDecision({ source, names, infoHash: STORED_HASH })

  // Both episodes are monitored and have no file. The change time, the covered seasons and the mark stay.
  expect(decision).toEqual({
    files: [],
    changes: { areCodesRead: true, acceptedUnmappedPaths: ['Series S02E99.mkv'] },
    storedCodes: createCodes(
      [
        [2, 1],
        [2, 2],
      ],
      { firstSeenAt: CHECK_TIME, isSeenWhenStored: true },
    ),
  })
})

test('a source with an unconfirmed numbering gives its single season to the mapping rules', () => {
  const linksMadeByHand = [{ path: 'Series - Special.mkv', code: 'S00E01' }]

  expect(getMappingParameters(createSource({ seasons: [17], linksMadeByHand }))).toEqual({
    numbering: { kind: 'automatic' },
    sourceSeason: 17,
    linksMadeByHand,
  })
  expect(getMappingParameters(createSource({ seasons: [1, 2] })).sourceSeason).toBeNull()
  expect(getMappingParameters(createSource({ seasons: [] })).sourceSeason).toBeNull()
})

test('a source with a confirmed numbering gives the stored numbering and no single season', () => {
  expect(getMappingParameters(createConfirmedSource({ seasons: [2], isNumberingChosenByOwner: true }))).toEqual({
    numbering: { kind: 'season', seasonNumber: 2, isChosenByOwner: true },
    sourceSeason: null,
    linksMadeByHand: [],
  })
  expect(getMappingParameters(createConfirmedSource(createAbsoluteNumbering(17, 14, false))).numbering).toEqual({
    kind: 'absolute',
    startEpisode: { seasonNumber: 17, episodeNumber: 14 },
    isChosenByOwner: false,
  })
})

test('a confirmed numbering without its stored number gives an error for the owner, which maps to status 400', () => {
  const source = createConfirmedSource({ numberingSeasonNumber: null })
  let thrown: unknown = null
  try {
    getMappingParameters(source)
  } catch (error) {
    thrown = error
  }

  const text =
    "The source 1 stores the numbering 'season' without its season number. " +
    'Open the mapper for this source and confirm its mapping again.'
  expect(toErrorAnswer(thrown, [])).toEqual({ status: 400, body: { error: text } })
})

/** Season 1 has 12 episodes with files, and season 2 has 24 episodes without files. */
function createSeriesWithLongSecondSeason(): Episode[] {
  return [
    ...Array.from({ length: 12 }, (_, index) => createEpisode(1, index + 1, { hasFile: true })),
    ...Array.from({ length: 24 }, (_, index) => createEpisode(2, index + 1)),
  ]
}

test('a source that was confirmed under Automatic with the numbers 13 to 20 maps the new file 21 to S02E09', () => {
  const names = Array.from({ length: 9 }, (_, index) => `Series - ${13 + index}.mkv`)

  const decision = getDecision({
    // The source covers only season 2, and the number 13 is still the 13th episode of the series.
    source: createConfirmedSource({ ...createAbsoluteNumbering(1, 1, false), seasons: [2] }),
    storedCodes: createCodes(Array.from({ length: 8 }, (_, index) => [2, index + 1] as [number, number])),
    names,
    episodes: createSeriesWithLongSecondSeason(),
    jobs: [createJob('downloading', [2001, 2002, 2003, 2004, 2005, 2006, 2007, 2008])],
  })

  expect(getCodes(decision).join(' ')).toBe('S02E01 S02E02 S02E03 S02E04 S02E05 S02E06 S02E07 S02E08 S02E09')
  expect(getTakenNames(decision)).toEqual(['Series - 21.mkv'])
  expect(decision.changes.needsMappingCheck).toBe(false)
})

test('a stored Season 2 maps a bare number, and a new season folder gives its files its own season', () => {
  const decision = getDecision({
    source: createConfirmedSource(),
    names: ['Series/Series - 05.mkv', 'Series/Season 3/Series - 01.mkv'],
    episodes: [...createTwoSeasons(), createEpisode(3, 1)],
  })

  // The owner did not choose the season, so the new folder gives its files the season 3.
  expect(getCodes(decision)).toEqual(['S02E05', 'S03E01'])
  expect(getTakenNames(decision)).toEqual(['Series/Season 3/Series - 01.mkv', 'Series/Series - 05.mkv'])
})

/** The fixture 'long series' with season 17 made 26 episodes long. The episodes S17E14 to S17E18 have files. */
function createLongSeriesWithLongLastSeason(episodeWithFile?: [number, number]): Episode[] {
  const added = Array.from({ length: 13 }, (_, index) =>
    createEpisode(17, 14 + index, { absoluteEpisodeNumber: 380 + index, hasFile: index < 5 }),
  )
  return [...createLongSeries(), ...added].map((episode) =>
    episode.seasonNumber === episodeWithFile?.[0] && episode.episodeNumber === episodeWithFile[1]
      ? { ...episode, hasFile: true }
      : episode,
  )
}

const LINKS_FROM_S17E14 = [14, 15, 16, 17, 18].map((episodeNumber, index) => ({
  path: `Series - 0${index + 1}.mkv`,
  code: `S17E${episodeNumber}`,
}))
const FILES_01_TO_06 = [1, 2, 3, 4, 5, 6].map((number) => `Series/Series - 0${number}.mkv`)

test.each([
  ['has no file', undefined],
  ['has a file', [1, 6] as [number, number]],
])('a new file that only an unused numbering places sets the mark, also when S01E06 %s', (_, episodeWithFile) => {
  const decision = getDecision({
    source: createConfirmedSource({
      ...createAbsoluteNumbering(1, 1, false),
      isNumberingUsed: false,
      seasons: [17],
      linksMadeByHand: LINKS_FROM_S17E14,
    }),
    storedCodes: createCodes([
      [17, 14],
      [17, 15],
      [17, 16],
      [17, 17],
      [17, 18],
    ]),
    names: FILES_01_TO_06,
    episodes: createLongSeriesWithLongLastSeason(episodeWithFile),
  })

  expect(getTakenNames(decision)).toEqual([])
  expect(decision.changes).toEqual({
    infoHash: NEW_HASH,
    name: 'Series [new]',
    changedAt: CHECK_TIME,
    needsMappingCheck: true,
    areCodesRead: true,
  })
  expect(getCodes(decision)).toEqual(['S17E14', 'S17E15', 'S17E16', 'S17E17', 'S17E18'])
})

test('when the numbering was not used, a new file with an explicit code or in a season folder is still taken', () => {
  const numbering = { ...createAbsoluteNumbering(1, 1, false), isNumberingUsed: false }
  const source = createConfirmedSource({ ...numbering, seasons: [2] })
  const episodes = createSeriesWithLongSecondSeason()

  const bareNumber = getDecision({ source, names: ['Series S02E01.mkv', 'Series - 09.mkv'], episodes })
  const explicitCode = getDecision({ source, names: ['Series S02E09.mkv'], episodes })
  const seasonFolder = getDecision({ source, names: ['Series/Season 2/Series - 09.mkv'], episodes })

  expect(getTakenNames(bareNumber)).toEqual([])
  expect(bareNumber.changes.needsMappingCheck).toBe(true)
  expect(getTakenNames(explicitCode)).toEqual(['Series S02E09.mkv'])
  expect(explicitCode.changes.needsMappingCheck).toBe(false)
  expect(getTakenNames(seasonFolder)).toEqual(['Series/Season 2/Series - 09.mkv'])
  expect(seasonFolder.changes.needsMappingCheck).toBe(false)
})

test('with Absolute numbers from S17E14 that the owner chose, the check takes S17E19 for the new file 06', () => {
  const decision = getDecision({
    source: createConfirmedSource({ ...createAbsoluteNumbering(17, 14, true), seasons: [17] }),
    names: FILES_01_TO_06,
    episodes: createLongSeriesWithLongLastSeason(),
  })

  expect(getTakenNames(decision)).toEqual(['Series/Series - 06.mkv'])
  expect(getCodes(decision)).toEqual(['S17E14', 'S17E15', 'S17E16', 'S17E17', 'S17E18', 'S17E19'])
  expect(decision.changes.needsMappingCheck).toBe(false)
})

test('a season folder that names another season than the chosen Season 2 sets the mark', () => {
  const decision = getDecision({
    source: createConfirmedSource({
      isNumberingChosenByOwner: true,
      linksMadeByHand: [{ path: 'Season 1/Series - 02.mkv', code: 'S02E02' }],
    }),
    names: [
      'Series/Series - 01.mkv',
      'Series/Season 1/Series - 02.mkv',
      'Series/Series - 03.mkv',
      'Series/Season 3/Series - 01.mkv',
    ],
    episodes: [...createTwoSeasons(), createEpisode(3, 1)],
  })

  // The file of the folder Season 3 does not download as S02E01, and nothing else downloads either.
  expect(getTakenNames(decision)).toEqual([])
  expect(decision.changes.needsMappingCheck).toBe(true)
  expect(getCodes(decision)).toEqual(['S02E01', 'S02E02', 'S02E03'])
})

test('a season folder that names the chosen season sets no mark', () => {
  const decision = getDecision({
    source: createConfirmedSource({ isNumberingChosenByOwner: true }),
    names: ['Series/Season 2/Series - 01.mkv'],
  })

  expect(getTakenNames(decision)).toEqual(['Series/Season 2/Series - 01.mkv'])
  expect(decision.changes.needsMappingCheck).toBe(false)
})

test('a season folder against the chosen absolute numbers sets the mark only when it names another season', () => {
  const source = createConfirmedSource({ ...createAbsoluteNumbering(17, 14, true), seasons: [17] })
  const episodes = createLongSeriesWithLongLastSeason()

  const otherSeason = getDecision({ source, names: ['Series/Season 18/Series - 01.mkv'], episodes })
  const sameSeason = getDecision({ source, names: ['Series/Season 17/Series - 06.mkv'], episodes })

  // The absolute number 1 gives S17E14, and the folder names season 18.
  expect(getTakenNames(otherSeason)).toEqual([])
  expect(otherSeason.changes.needsMappingCheck).toBe(true)
  expect(getTakenNames(sameSeason)).toEqual(['Series/Season 17/Series - 06.mkv'])
  expect(getCodes(sameSeason)).toEqual(['S17E19'])
  expect(sameSeason.changes.needsMappingCheck).toBe(false)
})

test('a stored start episode that Sonarr no longer has sets the mark, and nothing is taken', () => {
  const decision = getDecision({
    source: createConfirmedSource({ ...createAbsoluteNumbering(18, 1, false), seasons: [18] }),
    names: ['Series - 07.mkv'],
    episodes: createLongSeries(),
  })

  expect(getTakenNames(decision)).toEqual([])
  expect(decision.changes.needsMappingCheck).toBe(true)
  expect(decision.storedCodes).toEqual([])
})

test('a source with two seasons and an unconfirmed numbering counts a file with only an absolute number as unmapped', () => {
  const source = createSource({ infoHash: STORED_HASH, seasons: [1, 2], areCodesRead: true })

  const absoluteOnly = getDecision({ source, names: ['Series Season 2 - 05.mkv', 'Series - 23.mkv'] })
  const seasonWord = getDecision({ source, names: ['Series Season 2 - 05.mkv'] })
  const confirmed = getDecision({
    source: createConfirmedSource({ ...createAbsoluteNumbering(1, 1, false), seasons: [1, 2] }),
    names: ['Series Season 2 - 05.mkv', 'Series - 23.mkv'],
  })

  expect(getTakenNames(absoluteOnly)).toEqual([])
  expect(absoluteOnly.changes.needsMappingCheck).toBe(true)
  expect(getCodes(absoluteOnly)).toEqual(['S02E05'])
  expect(getTakenNames(seasonWord)).toEqual(['Series Season 2 - 05.mkv'])
  expect(seasonWord.changes.needsMappingCheck).toBe(false)
  // The number 23 is S02E11 in the fixture 'two seasons'.
  expect(getTakenNames(confirmed)).toEqual(['Series - 23.mkv', 'Series Season 2 - 05.mkv'])
  expect(getCodes(confirmed)).toEqual(['S02E05', 'S02E11'])
})

test('a new file whose season comes only from the single season of an unconfirmed source gives "Mapping needs a check"', () => {
  const oneSeason = createSource({ infoHash: STORED_HASH, seasons: [2], areCodesRead: true })

  const decision = getDecision({ source: oneSeason, names: ['Series - 05.mkv'] })

  expect(getTakenNames(decision)).toEqual([])
  expect(decision.changes.needsMappingCheck).toBe(true)
})

test('a changed torrent with a new unmapped file takes nothing, also not its linked files', () => {
  const decision = getDecision({
    source: createConfirmedSource({ seasons: [2], acceptedUnmappedPaths: ['Series - 00.mkv'] }),
    storedCodes: createCodes([[2, 12]], { isFailed: true }),
    names: ['Series/Series - 12.mkv', 'Series/Series - 13.mkv'],
  })

  // Season 2 has 12 episodes. The covered seasons and the list of accepted unmapped files stay as they were.
  expect(decision).toEqual({
    files: [],
    changes: {
      infoHash: NEW_HASH,
      name: 'Series [new]',
      changedAt: CHECK_TIME,
      needsMappingCheck: true,
      areCodesRead: true,
    },
    storedCodes: createCodes([[2, 12]], { isFailed: false }),
  })
})

test('an unmapped file whose path is in the accepted list sets no mark, and the other files download', () => {
  const decision = getDecision({
    source: createConfirmedSource({ acceptedUnmappedPaths: ['Series - 13.mkv', 'Series - 14.mkv'] }),
    names: ['Renamed top folder/Series - 12.mkv', 'Renamed top folder/Series - 13.mkv'],
  })

  expect(getTakenNames(decision)).toEqual(['Renamed top folder/Series - 12.mkv'])
  expect(decision.changes.needsMappingCheck).toBe(false)
  // The list becomes the unmapped files of the new torrent, so the path of a file that is gone leaves it.
  expect(decision.changes.acceptedUnmappedPaths).toEqual(['Series - 13.mkv'])
})

test('a link made by hand stays after the tracker renamed the top folder', () => {
  const decision = getDecision({
    source: createConfirmedSource({ linksMadeByHand: [{ path: 'Series - Special.mkv', code: 'S00E01' }] }),
    names: ['Renamed top folder/Series - Special.mkv', 'Renamed top folder/Series - 02.mkv'],
    episodes: [...createTwoSeasons(), createEpisode(0, 1, { hasFile: true })],
  })

  expect(getCodes(decision)).toEqual(['S00E01', 'S02E02'])
  expect(getTakenNames(decision)).toEqual(['Renamed top folder/Series - 02.mkv'])
  expect(decision.changes.needsMappingCheck).toBe(false)
})

test('a stored path of a torrent with one file is found again after the topic became a folder', () => {
  const removedByHand = getDecision({
    source: createConfirmedSource({ linksMadeByHand: [{ path: 'Series - 01.mkv', code: '' }] }),
    names: ['Series/Series - 01.mkv', 'Series/Series - 02.mkv'],
  })
  const accepted = getDecision({
    source: createConfirmedSource({ acceptedUnmappedPaths: ['Series - 13.mkv'] }),
    names: ['Series/Series - 13.mkv', 'Series/Series - 02.mkv'],
  })

  expect(getCodes(removedByHand)).toEqual(['S02E02'])
  expect(getTakenNames(removedByHand)).toEqual(['Series/Series - 02.mkv'])
  expect(removedByHand.changes.needsMappingCheck).toBe(false)
  expect(getTakenNames(accepted)).toEqual(['Series/Series - 02.mkv'])
  expect(accepted.changes.needsMappingCheck).toBe(false)
})

test('a link removed by hand stays removed, and the other files download', () => {
  const decision = getDecision({
    source: createConfirmedSource({ linksMadeByHand: [{ path: 'Series - 05.mkv', code: '' }] }),
    names: ['Series/Series - 05.mkv', 'Series/Series - 06.mkv'],
  })

  // S02E05 is monitored and has no file, and the file is still not taken.
  expect(getCodes(decision)).toEqual(['S02E06'])
  expect(getTakenNames(decision)).toEqual(['Series/Series - 06.mkv'])
  expect(decision.changes.needsMappingCheck).toBe(false)
})

test('extras and second versions set no mark', () => {
  const decision = getDecision({
    source: createConfirmedSource(),
    names: ['Series - NCOP.mkv', 'Series - 03.mkv', 'Series - 03v2.mkv'],
  })

  expect(decision.changes.needsMappingCheck).toBe(false)
  expect(decision.changes.acceptedUnmappedPaths).toEqual([])
  expect(getTakenNames(decision)).toEqual(['Series - 03.mkv'])
})

test('the mark ends at a later change whose torrent has no new unmapped file, and that check takes episodes', () => {
  const decision = getDecision({
    source: createConfirmedSource({ needsMappingCheck: true }),
    names: ['Series - 11.mkv', 'Series - 12.mkv'],
  })

  expect(decision.changes.needsMappingCheck).toBe(false)
  expect(getTakenNames(decision)).toEqual(['Series - 11.mkv', 'Series - 12.mkv'])
})

test('a paused source takes nothing and stores nothing, so the check after a resume still finds the change', () => {
  const decision = getDecision({ source: createConfirmedSource({ isPaused: true }), names: ['Series - 11.mkv'] })

  expect(decision).toEqual(NOTHING)
})

test('a source that does not have the episode takes nothing for it from an unchanged torrent', () => {
  const decision = getDecision({
    source: createConfirmedSource(),
    storedCodes: createCodes([[2, 9]]),
    names: ['Series - 08.mkv', 'Series - 09.mkv'],
    infoHash: STORED_HASH,
    jobs: [createJob('failed', [2008])],
  })

  expect(decision).toEqual(NOTHING)
})

test('without a time of the migration every failed newest job counts', () => {
  const decision = getDecision({
    source: createConfirmedSource(),
    storedCodes: createCodes([[2, 8]]),
    names: ['Series - 08.mkv'],
    infoHash: STORED_HASH,
    jobs: [createJob('failed', [2008], '2020-01-01T00:00:00+00:00')],
    migratedAt: null,
  })

  expect(getTakenNames(decision)).toEqual(['Series - 08.mkv'])
})

test('of two jobs with the same creation time the job with the higher id is the newest', () => {
  const setup = {
    source: createConfirmedSource(),
    storedCodes: createCodes([[2, 8]]),
    names: ['Series - 08.mkv'],
    infoHash: STORED_HASH,
  }

  const failedLast = getDecision({
    ...setup,
    jobs: [createJob('failed', [2008], EARLIER_JOB_TIME, 12), createJob('imported', [2008], EARLIER_JOB_TIME, 11)],
  })
  const importedLast = getDecision({
    ...setup,
    jobs: [createJob('failed', [2008], EARLIER_JOB_TIME, 11), createJob('imported', [2008], EARLIER_JOB_TIME, 12)],
  })

  expect(getTakenNames(failedLast)).toEqual(['Series - 08.mkv'])
  expect(importedLast).toEqual(NOTHING)
})

test('at a first reading a file whose link the check does not accept gets no code and becomes accepted', () => {
  const source = createSource({ infoHash: STORED_HASH, seasons: [1, 2] })

  const names = ['Series Season 2 - 05.mkv', 'Series - 23.mkv']

  const decision = getDecision({ source, names, infoHash: STORED_HASH })

  // The number 23 maps only as an absolute number, and the numbering of the source is not confirmed.
  expect(getCodes(decision)).toEqual(['S02E05'])
  expect(decision.changes).toEqual({ areCodesRead: true, acceptedUnmappedPaths: ['Series - 23.mkv'] })
  expect(decision.files).toEqual([])
})

test('a source without a stored info hash gets a first reading that stores the info hash and takes nothing', () => {
  const source = createSource({ infoHash: null, seasons: [2], areCodesRead: true })

  const decision = getDecision({ source, names: ['Series S02E01.mkv'] })

  expect(decision.files).toEqual([])
  expect(decision.changes).toEqual({ infoHash: NEW_HASH, areCodesRead: true, acceptedUnmappedPaths: [] })
  expect(decision.storedCodes).toEqual(createCodes([[2, 1]], { firstSeenAt: CHECK_TIME, isSeenWhenStored: true }))
})

test('the new stored codes belong to the checked source and carry only the kept time and flag of an old code', () => {
  const oldCode = { ...createCodes([[2, 1]], { isSeenWhenStored: true, isFailed: true })[0]!, sourceId: 99 }

  const source = createConfirmedSource({ id: 7 })

  const decision = getDecision({ source, storedCodes: [oldCode], names: ['Series - 01.mkv'] })

  expect(decision.storedCodes).toEqual([
    {
      sourceId: 7,
      seasonNumber: 2,
      episodeNumber: 1,
      firstSeenAt: FIRST_SEEN_TIME,
      isSeenWhenStored: true,
      isFailed: false,
    },
  ])
})

test('a mapping that was made from a copy of the episode list gives the same take', () => {
  const input = {
    source: createConfirmedSource(),
    storedCodes: createCodes([[2, 8]]),
    infoHash: STORED_HASH,
    torrentName: 'Series',
    episodes: createTwoSeasons(),
    jobs: [createJob('failed', [2008])],
    migratedAt: MIGRATION_TIME,
    sources: [],
    nyaaPriority: 0,
    getWatchState: ALL_UNWATCHED,
    isFollowed: true,
    checkedAt: CHECK_TIME,
  }
  const mapping = mapFiles({
    ...getMappingParameters(input.source),
    files: [{ name: 'Series - 08.mkv', size: 1000 }],
    sonarrReadings: {},
    releaseSeason: null,
    torrentName: input.torrentName,
    animeSeason: null,
    episodes: createTwoSeasons(),
    seriesTitles: ['Series'],
  })

  const plan = getCheckPlan(input)

  expect(plan.needsMapping).toBe(true)
  if (plan.needsMapping) expect(plan.decide(mapping).files.map((file) => file.name)).toEqual(['Series - 08.mkv'])
})

/** Season 2 of the fixture 'two seasons', where the episodes with the given numbers share the library file 51. */
function createReplacementCase(episodeNumbers = [1]) {
  const episodes = createTwoSeasons().map((episode) =>
    episode.seasonNumber === 2 && episodeNumbers.includes(episode.episodeNumber)
      ? { ...episode, hasFile: true, episodeFileId: 51 }
      : episode,
  )
  return { episodes, torrentName: 'Series S02 1080p WEB-DL', names: ['Series - 01.mkv', 'Series - 02.mkv'] }
}

/** An imported job of a source, or of the origin given in the fields, that delivered the episode 1 of season 2. */
function createImportedJob(fields: Partial<CheckJob> = {}, episodeIds = [2001]): CheckJob {
  return { ...createJob('imported', episodeIds), ...fields }
}

const OTHER_SOURCE = { id: 2, priority: 1 }

test('a source replaces the file of an episode that has no job, and the job is a replacement', () => {
  const decision = getDecision({ source: createConfirmedSource({ priority: 1 }), ...createReplacementCase() })

  expect(getTakenNames(decision)).toEqual(['Series - 01.mkv', 'Series - 02.mkv'])
  expect(isReplacementDecision(decision)).toBe(true)
})

test('a source of the priority 0 replaces no file, because 0 is not higher than the priority of a file without a job', () => {
  const decision = getDecision({ source: createConfirmedSource({ priority: 0 }), ...createReplacementCase() })

  expect(getTakenNames(decision)).toEqual(['Series - 02.mkv'])
})

test('a source replaces a file of a lower priority and leaves a file of an equal or higher priority', () => {
  const job = createImportedJob({ sourceId: OTHER_SOURCE.id })
  const base = { ...createReplacementCase(), jobs: [job] }

  const higher = getDecision({ ...base, source: createConfirmedSource({ priority: 2 }), sources: [OTHER_SOURCE] })
  const equal = getDecision({ ...base, source: createConfirmedSource({ priority: 1 }), sources: [OTHER_SOURCE] })
  const lower = getDecision({ ...base, source: createConfirmedSource({ priority: 0 }), sources: [OTHER_SOURCE] })

  expect(getTakenNames(higher)).toEqual(['Series - 01.mkv', 'Series - 02.mkv'])
  expect(getTakenNames(equal)).toEqual(['Series - 02.mkv'])
  expect(getTakenNames(lower)).toEqual(['Series - 02.mkv'])
})

test('the priority of a file is the current priority of its source, not the priority at the time of the import', () => {
  const job = createImportedJob({ sourceId: OTHER_SOURCE.id })
  const base = { ...createReplacementCase(), jobs: [job], source: createConfirmedSource({ priority: 5 }) }

  const afterRaise = getDecision({ ...base, sources: [{ id: 2, priority: 9 }] })
  const afterLowering = getDecision({ ...base, sources: [{ id: 2, priority: 4 }] })

  expect(getTakenNames(afterRaise)).toEqual(['Series - 02.mkv'])
  expect(getTakenNames(afterLowering)).toEqual(['Series - 01.mkv', 'Series - 02.mkv'])
})

test.each<[string, Partial<CheckJob>, number, boolean]>([
  ['a source of the priority 1 replaces the file of a deleted source, which keeps its site name', { origin: 'owner', siteName: 'exampletracker' }, 1, true],
  ['a source of the priority 1 leaves the file of a one-off download of the owner', { origin: 'owner' }, 1, false],
  ['a source of the priority 2 replaces the file of a one-off download of the owner', { origin: 'owner' }, 2, true],
  ['a source of the priority 1 replaces the file of an older job without a source', {}, 1, true],
  ['a source of the priority 1 replaces the file of a job of the service without a source', { origin: 'service', siteName: 'exampletracker' }, 1, true],
])('%s', (_name, jobFields, sourcePriority, isReplaced) => {
  const decision = getDecision({
    source: createConfirmedSource({ priority: sourcePriority }),
    ...createReplacementCase(),
    jobs: [createImportedJob(jobFields)],
  })

  expect(getTakenNames(decision).includes('Series - 01.mkv')).toBe(isReplaced)
})

test('a file of a nyaa job has the current nyaa priority of the series', () => {
  const base = { ...createReplacementCase(), jobs: [createImportedJob({ origin: 'nyaa' })] }

  const equal = getDecision({ ...base, source: createConfirmedSource({ priority: 2 }), nyaaPriority: 2 })
  const lower = getDecision({ ...base, source: createConfirmedSource({ priority: 2 }), nyaaPriority: 1 })

  expect(getTakenNames(equal)).toEqual(['Series - 02.mkv'])
  expect(getTakenNames(lower)).toEqual(['Series - 01.mkv', 'Series - 02.mkv'])
})

test('a newer failed or running job does not change who delivered the file', () => {
  const imported = createImportedJob({ sourceId: OTHER_SOURCE.id, createdAt: EARLIER_JOB_TIME, id: 1 })
  const failed = { ...createJob('failed', [2001], LATER_JOB_TIME, 2), infoHash: NEW_HASH }
  const base = { ...createReplacementCase(), jobs: [imported, failed], sources: [OTHER_SOURCE] }

  const decision = getDecision({ ...base, source: createConfirmedSource({ priority: 1 }) })

  expect(getTakenNames(decision)).toEqual(['Series - 02.mkv'])
})

test('a library file with two episodes needs a priority above each of them, also for the episode without a job', () => {
  const jobOfFirst = createImportedJob({ sourceId: OTHER_SOURCE.id })
  const base = { ...createReplacementCase([1, 2]), names: ['Series - 02.mkv'], jobs: [jobOfFirst], sources: [{ id: 2, priority: 2 }] }

  const equalToFirst = getDecision({ ...base, source: createConfirmedSource({ priority: 2 }) })
  const aboveBoth = getDecision({ ...base, source: createConfirmedSource({ priority: 3 }) })

  expect(getTakenNames(equalToFirst)).toEqual([])
  expect(getTakenNames(aboveBoth)).toEqual(['Series - 02.mkv'])
})

const BOTH_EPISODES_FILE = 'Series S02E01-E02.mkv'

test('a file over a missing episode and an episode of an equal priority is refused, and another file is taken', () => {
  const job = createImportedJob({ sourceId: OTHER_SOURCE.id })
  const decision = getDecision({
    source: createConfirmedSource({ priority: 1 }),
    ...createReplacementCase(),
    names: [BOTH_EPISODES_FILE, 'Series S02E02 v2.mkv'],
    jobs: [job],
    sources: [OTHER_SOURCE],
  })

  expect(getTakenNames(decision)).toEqual(['Series S02E02 v2.mkv'])
})

test('a file over two episodes is taken when the library file of the first has a lower priority', () => {
  const job = createImportedJob({ sourceId: OTHER_SOURCE.id })
  const decision = getDecision({
    source: createConfirmedSource({ priority: 2 }),
    ...createReplacementCase(),
    names: [BOTH_EPISODES_FILE],
    jobs: [job],
    sources: [OTHER_SOURCE],
  })

  expect(getTakenNames(decision)).toEqual([BOTH_EPISODES_FILE])
})

test('a library file of an unmonitored episode is not replaced', () => {
  const { episodes, ...others } = createReplacementCase()
  const unmonitored = episodes.map((episode) => (episode.id === 2001 ? { ...episode, monitored: false } : episode))

  const decision = getDecision({ source: createConfirmedSource({ priority: 5 }), episodes: unmonitored, ...others })

  expect(getTakenNames(decision)).toEqual(['Series - 02.mkv'])
})

test('a file of a watched or not known episode is kept, also for a source with a high priority', () => {
  const source = createConfirmedSource({ priority: 5 })
  const states = [ALL_UNKNOWN, (episode: { episodeNumber: number }) => (episode.episodeNumber === 1 ? 'watched' : 'unwatched')] as const

  for (const getWatchState of states) {
    const decision = getDecision({ source, ...createReplacementCase(), getWatchState })
    expect(getTakenNames(decision)).toEqual(['Series - 02.mkv'])
  }
})

test('a library file with two episodes stays when one of them is watched', () => {
  const decision = getDecision({
    source: createConfirmedSource({ priority: 5 }),
    ...createReplacementCase([1, 2]),
    names: ['Series - 01.mkv'],
    getWatchState: (episode) => (episode.episodeNumber === 2 ? 'watched' : 'unwatched'),
  })

  expect(getTakenNames(decision)).toEqual([])
})

// An unchanged torrent: the stored codes hold episodes 1 and 2.

function createUnchangedCase(fields: Partial<CheckSetup> = {}): CheckSetup {
  return {
    source: createConfirmedSource({ priority: 1 }),
    storedCodes: createCodes([[2, 1], [2, 2]]),
    infoHash: STORED_HASH,
    ...createReplacementCase(),
    ...fields,
  }
}

test('an unchanged torrent replaces a file of a lower priority, for example after a change of the priority', () => {
  const decision = getDecision(createUnchangedCase())

  expect(getTakenNames(decision)).toEqual(['Series - 01.mkv'])
  expect(decision.changes).toEqual({})
  expect(decision.storedCodes).toBeNull()
})

test('an unchanged torrent takes no file of an equal priority, no missing episode and no failed code', () => {
  const equal = createUnchangedCase({ source: createConfirmedSource({ priority: 0 }) })
  const failedMark = createUnchangedCase({ storedCodes: createCodes([[2, 1]], { isFailed: true }) })

  expect(getDecision(equal)).toEqual(NOTHING)
  expect(getDecision(failedMark)).toEqual(NOTHING)
})

test('an unchanged torrent takes no file of an episode without a stored code', () => {
  const decision = getDecision(createUnchangedCase({ storedCodes: createCodes([[2, 2]]) }))

  expect(decision).toEqual(NOTHING)
})

test('an unchanged torrent does not try again after a failed job of the same source and torrent, and waits for a running job', () => {
  const failed = { ...createJob('failed', [2001]), sourceId: 1 }
  const running = createJob('downloading', [2001])

  expect(getDecision(createUnchangedCase({ jobs: [failed] }))).toEqual(NOTHING)
  expect(getDecision(createUnchangedCase({ jobs: [running] }))).toEqual(NOTHING)
})

test('an unchanged torrent of a paused source or of a source with a mapping mark takes nothing', () => {
  const paused = createUnchangedCase({ source: createConfirmedSource({ priority: 1, isPaused: true }) })
  const marked = createUnchangedCase({ source: createConfirmedSource({ priority: 1, needsMappingCheck: true }) })

  expect(getDecision(paused)).toEqual(NOTHING)
  expect(getDecision(marked)).toEqual(NOTHING)
})

test('an unchanged torrent needs a mapping only while the watch states can still allow the replacement', () => {
  const hopeful = getCheckPlan({ ...getInputOf(createUnchangedCase()), getWatchState: ALL_UNWATCHED })
  const kept = getCheckPlan({ ...getInputOf(createUnchangedCase()), getWatchState: ALL_UNKNOWN })

  expect(hopeful).toMatchObject({ needsMapping: true, isReplacingFromUnchangedTorrent: true })
  expect(kept).toEqual({ needsMapping: false, decision: NOTHING })
})

test('a failed newest job still gives a missing episode again, and a job from before the migration does not', () => {
  const failed = createJob('failed', [2002], LATER_JOB_TIME)
  const old = createJob('failed', [2002], '2026-09-01T08:00:00+00:00')
  const setup = createUnchangedCase({ source: createConfirmedSource({ priority: 0 }) })

  expect(getTakenNames(getDecision({ ...setup, jobs: [failed] }))).toEqual(['Series - 02.mkv'])
  expect(getDecision({ ...setup, jobs: [old] })).toEqual(NOTHING)
})
