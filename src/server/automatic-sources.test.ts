import { expect, test } from 'bun:test'
import type { Episode } from '../shared/episodes'
import { createEpisode } from '../shared/episodes.fixture'
import type { ReleaseFacts, SubtitleLevel } from '../shared/release-facts'
import { getAutomaticSourcePlan, runAutomaticWork } from './automatic-sources'
import type { AutomaticSourceSeries, DailySearches } from './automatic-sources'
import { loadCandidates, saveFoundReleases } from './candidates'
import type { FoundRelease } from './candidates'
import { loadFollowedSeries, loadJobs, loadSources, saveUnfollow } from './db'
import type { Db } from './db'
import { openTestDatabase } from './db.fixture'
import { parseJob } from './jobs'
import type { Services } from './jobs'
import type { ReleaseRow } from './providers/provider'
import { createProviderRegistry } from './providers/registry'
import { buildSeriesSearchItem, createReleaseSearches } from './release-search'
import type { FinishedRelease, ReleaseSearches } from './release-search'
import { followedSeries } from './schema'
import type { Candidate, Source } from './schema'
import { createJellyfinOfEpisodes, createJellyfinOfEveryEpisode } from './jellyfin.fixture'
import { createInventedProvider, createInventedQbittorrent, createServices, failTheCase } from './services.fixture'
import type { EpisodeFile, SeriesDetails, SonarrSeries } from './sonarr'
import { createSource } from './sources.fixture'
import type { Torrent } from './torrent'

const STARTED_AT = '2026-10-01T00:00:00+00:00'
const NOW = new Date('2026-10-13T08:00:00Z')
const AFTER_START = '2026-10-12T15:00:00Z'
const SERIES_101 = { itemKind: 'series', itemId: 101 } as const

function createFacts(subtitleLevel: SubtitleLevel, resolution: number | null = 1080): ReleaseFacts {
  return {
    subtitleLevel: { value: subtitleLevel, state: 'assumed', origin: 'rutracker tag Sub (Rus)' },
    hasOriginalAudio: { value: true, state: 'assumed', origin: 'rutracker tag Sub (Rus)' },
    resolution: { value: resolution, state: 'assumed', origin: 'rutracker title' },
    ripKind: 'WEB-DL',
    isDiscImage: false,
    isRaw: false,
    group: null,
    editionWords: [],
  }
}

/** A candidate of the series 101 that covers the episodes 1 and 5 of season 2. All data is invented. */
function createCandidate(id: number, fields: Partial<Candidate> = {}): Candidate {
  return {
    id,
    joinedDownloadUrls: null,
    size: null,
    itemKind: 'series',
    itemId: 101,
    releaseKey: `rutracker:6400${id}`,
    provider: 'rutracker',
    topicKey: `rutracker:6400${id}`,
    infoHash: `${id}`.repeat(40).slice(0, 40),
    title: `Moonlit Harbor topic ${id}`,
    topicUrl: `https://rutracker.org/forum/viewtopic.php?t=6400${id}`,
    downloadUrl: `https://rutracker.org/forum/dl.php?t=6400${id}`,
    seeders: 10,
    anidbId: null,
    facts: createFacts('knownRussian'),
    episodes: [
      { seasonNumber: 2, episodeNumber: 1 },
      { seasonNumber: 2, episodeNumber: 5 },
    ],
    proposedSeasonNumber: null,
    firstSeenAt: STARTED_AT,
    isFromAddSearch: false,
    failedGateInfoHash: null,
    failedGateReason: null,
    ...fields,
  }
}

const CONTINUING: AutomaticSourceSeries = {
  status: 'continuing',
  startedAt: STARTED_AT,
  isStalled: false,
  monitoredSeasonNumbers: [1, 2, 3],
  files: [],
}
const STALLED = { ...CONTINUING, isStalled: true }

/** Episode 1 of season 2 aired before following started. Episode 5 aired after it. */
const OLD_MISSING = createEpisode(2, 1)
const NEW_MISSING = createEpisode(2, 5, { airDateUtc: AFTER_START })

/** The active source of season 2 at rank 1. */
function createSeasonSource(subtitleLevel: SubtitleLevel | null, fields: Partial<Source> = {}): Source {
  return createSource({ seasons: [2], subtitleLevel, ...fields })
}

test('a stalled series takes the first candidate of the series sort, and the other candidates stay', () => {
  const english = createCandidate(1, { facts: createFacts('englishOnly') })
  const russian = createCandidate(2)
  const russianUltra = createCandidate(3, { facts: createFacts('knownRussian', 2160) })

  const plan = getAutomaticSourcePlan(STALLED, [english, russian, russianUltra], [createSeasonSource('knownRussian')], [
    NEW_MISSING,
  ])

  expect(plan).toEqual([{ candidate: russianUltra, seasonNumber: 2, reason: 'stalled', episodesToCover: [NEW_MISSING] }])
})

test('a season with an active source takes nothing while the series is not stalled', () => {
  const plan = getAutomaticSourcePlan(CONTINUING, [createCandidate(1)], [createSeasonSource('knownRussian')], [NEW_MISSING])

  expect(plan).toEqual([])
})

test('a season without an active source takes a candidate that covers an episode that aired after following started', () => {
  const candidate = createCandidate(1)
  const pausedSource = createSeasonSource('knownRussian', { isPaused: true })

  expect(getAutomaticSourcePlan(CONTINUING, [candidate], [], [NEW_MISSING])).toEqual([
    { candidate, seasonNumber: 2, reason: 'noActiveSource', episodesToCover: [NEW_MISSING] },
  ])
  expect(getAutomaticSourcePlan(CONTINUING, [candidate], [pausedSource], [NEW_MISSING])).toEqual([
    { candidate, seasonNumber: 2, reason: 'noActiveSource', episodesToCover: [NEW_MISSING] },
  ])
})

test('a season without an active source takes nothing when the missing episode aired before following started', () => {
  expect(getAutomaticSourcePlan(CONTINUING, [createCandidate(1)], [], [OLD_MISSING])).toEqual([])
})

test.each(['englishOnly', 'unseen'] as const)(
  'a candidate with known Russian subtitles is taken when the current source has the level %s',
  (level) => {
    const candidate = createCandidate(1)
    const englishCandidate = createCandidate(2, { facts: createFacts('englishOnly', 2160) })
    const sources = [createSeasonSource(level)]

    // No episode is missing, so only the subtitle rule can apply.
    expect(getAutomaticSourcePlan(CONTINUING, [englishCandidate, candidate], sources, [])).toEqual([
      { candidate, seasonNumber: 2, reason: 'russianOverEnglish', episodesToCover: null },
    ])
  },
)

test('a candidate with known Russian subtitles is not taken when the current source has no stored level', () => {
  expect(getAutomaticSourcePlan(CONTINUING, [createCandidate(1)], [createSeasonSource(null)], [])).toEqual([])
})

test('an unmonitored season takes nothing, also for a Russian candidate over an English source', () => {
  const unmonitored = { ...STALLED, monitoredSeasonNumbers: [1, 3] }

  expect(getAutomaticSourcePlan(unmonitored, [createCandidate(1)], [createSeasonSource('englishOnly')], [])).toEqual([])
})

test('a candidate that covers the season of an earlier choice is not taken, so no season gets two new sources', () => {
  const newEpisodeOfSeason3 = createEpisode(3, 1, { airDateUtc: AFTER_START })
  const twoSeasons = createCandidate(1, { episodes: [NEW_MISSING, newEpisodeOfSeason3] })
  const season3 = createCandidate(2, { episodes: [newEpisodeOfSeason3] })

  expect(getAutomaticSourcePlan(CONTINUING, [twoSeasons, season3], [], [NEW_MISSING, newEpisodeOfSeason3])).toEqual([
    { candidate: twoSeasons, seasonNumber: 2, reason: 'noActiveSource', episodesToCover: [NEW_MISSING] },
  ])
})

test('an ended series takes nothing', () => {
  const ended = { ...STALLED, status: 'ended' }

  expect(getAutomaticSourcePlan(ended, [createCandidate(1)], [], [NEW_MISSING])).toEqual([])
})

test.each([
  ['a proposed numbering', { proposedSeasonNumber: 2 }],
  ['the nyaa provider', { provider: 'nyaa' as const }],
  ['a resolution below 1080p', { facts: createFacts('knownRussian', 720) }],
  ['subtitles that are not known', { facts: createFacts('unseen') }],
  ['a failed gate attempt with its current info hash', { failedGateInfoHash: '1'.repeat(40), failedGateReason: 'No.' }],
])('a candidate with %s takes nothing', (_case, fields: Partial<Candidate>) => {
  expect(getAutomaticSourcePlan(STALLED, [createCandidate(1, fields)], [], [NEW_MISSING])).toEqual([])
})

test('a candidate that failed the gate is taken again after its info hash changed', () => {
  const candidate = createCandidate(1, { failedGateInfoHash: 'f'.repeat(40), failedGateReason: 'No.' })

  expect(getAutomaticSourcePlan(CONTINUING, [candidate], [], [NEW_MISSING])).toEqual([
    { candidate, seasonNumber: 2, reason: 'noActiveSource', episodesToCover: [NEW_MISSING] },
  ])
})

const TOPIC_URL = 'https://rutracker.org/forum/viewtopic.php?t=640010'
const CODED_FOLDER = 'Moonlit Harbor S02 1080p'
const PASSING_HASH = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
const FAILING_HASH = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
const NEW_FAILING_HASH = 'cccccccccccccccccccccccccccccccccccccccc'

/** The files of this torrent have episode codes, which are a known path. */
const PASSING_TORRENT: Torrent = {
  infoHash: PASSING_HASH,
  name: CODED_FOLDER,
  comment: '',
  files: [
    { name: `${CODED_FOLDER}/Moonlit.Harbor.S02E01.1080p.mkv`, size: 1000 },
    { name: `${CODED_FOLDER}/Moonlit.Harbor.S02E05.1080p.mkv`, size: 1000 },
  ],
}

/** The files of this torrent have bare numbers, and only the torrent name gives their season. */
function createFailingTorrent(infoHash: string): Torrent {
  const folder = 'Moonlit Harbor S02'
  return { infoHash, name: folder, comment: '', files: [{ name: `${folder}/Moonlit Harbor - 05.mkv`, size: 1000 }] }
}

/** A found release of the topic 640010 that covers the episodes 1 and 5 of season 2. */
function createFoundRelease(infoHash: string | null): FoundRelease {
  const { provider, title, downloadUrl, seeders, anidbId, facts, episodes, proposedSeasonNumber } = createCandidate(1)
  return {
    ...{ provider, title, downloadUrl, seeders, anidbId, facts, episodes, proposedSeasonNumber },
    topicKey: 'rutracker:640010',
    topicUrl: TOPIC_URL,
    infoHash,
    size: null,
  }
}

/** A kinozal search row of the same release. A kinozal search row has no info hash. */
function createKinozalRelease(size: number | null): FoundRelease {
  return {
    ...createFoundRelease(null),
    provider: 'kinozal',
    topicKey: 'kinozal:2051234',
    topicUrl: 'https://kinozal.tv/details.php?id=2051234',
    downloadUrl: 'https://kinozal.tv/download.php?id=2051234',
    size,
  }
}

const SERIES: SonarrSeries = {
  id: 101,
  title: 'Moonlit Harbor',
  status: 'continuing',
  seasons: [
    { seasonNumber: 1, monitored: true },
    { seasonNumber: 2, monitored: true },
  ],
}

const DETAILS: SeriesDetails = { title: 'Moonlit Harbor', alternateTitles: [], genres: [], year: 2026, tvdbId: 555 }

type CaseServices = {
  torrents: Torrent[]
  episodes?: Episode[]
  episodeFiles?: EpisodeFile[]
  onTorrentDownload?: () => void
  /** The files that qBittorrent has for the passing hash. */
  files?: Torrent['files']
}

/**
 * Sonarr knows the continuing series 101. Season 2 has episode 1, which aired before following started, and
 * episode 5, which aired one day ago. Both have no file. The provider gives the torrents of the case in order.
 */
function createCaseServices({
  torrents,
  episodes = [OLD_MISSING, NEW_MISSING],
  episodeFiles = [],
  onTorrentDownload,
  files = PASSING_TORRENT.files,
}: CaseServices) {
  const fetchedHashes: string[] = []
  const getTorrent = () => {
    const torrent = torrents.shift() ?? failTheCase()
    fetchedHashes.push(torrent.infoHash)
    onTorrentDownload?.()
    return Promise.resolve({ torrentBytes: new Uint8Array([1]), torrent, downloadUrl: 'https://rutracker.org/forum/dl.php?t=640010' })
  }
  const qbittorrent = createInventedQbittorrent({ [PASSING_HASH]: files })
  const { services, logEntries } = createServices({
    sonarr: {
      getSeries: () => Promise.resolve([SERIES]),
      getEpisodes: () => Promise.resolve(episodes),
      getEpisodeFiles: () => Promise.resolve(episodeFiles),
      getTitlesAndStatus: () => Promise.resolve({ titles: ['Moonlit Harbor'], status: 'continuing', tvdbId: null }),
      getTitles: () => Promise.resolve(['Moonlit Harbor']),
      getSeriesDetails: () => Promise.resolve(DETAILS),
      parse: () => Promise.resolve(null),
    },
    qbittorrent: qbittorrent.client,
    jellyfin: createJellyfinOfEveryEpisode(DETAILS.tvdbId).client,
    providers: createProviderRegistry(
      [createInventedProvider('rutracker', getTorrent), createInventedProvider('kinozal', getTorrent)],
      failTheCase,
    ),
    now: () => NOW,
  })
  return { services, logEntries, fetchedHashes, entries: qbittorrent.entries }
}

/** The daily search of these cases ran in the same round, so no new search starts. */
const NO_SEARCHES: DailySearches = { start: failTheCase, addFinishedListener: failTheCase }

/** A database in which following of the series 101 started on 2026-10-01, with the time of its last daily search. */
function openFollowedDatabase(sources: Source[] = [], searchedAt: string | null = '2026-10-13T08:00:00+00:00'): Db {
  const db = openTestDatabase({ sources, followedSeriesIds: [101] })
  db.update(followedSeries).set({ startedAt: STARTED_AT, searchedAt }).run()
  return db
}

function saveFound(db: Db, infoHash: string | null): void {
  saveFoundReleases(db, SERIES_101, [createFoundRelease(infoHash)], { foundAt: STARTED_AT, isFromAddSearch: false })
}

test('a candidate that fails the gate starts no job, stays a candidate and is downloaded again only with a new info hash', async () => {
  const db = openFollowedDatabase()
  saveFound(db, FAILING_HASH)
  const torrents = [createFailingTorrent(FAILING_HASH), createFailingTorrent(NEW_FAILING_HASH)]
  const { services, fetchedHashes, logEntries } = createCaseServices({ torrents })

  await runAutomaticWork(db, services, NO_SEARCHES, NOW)
  await runAutomaticWork(db, services, NO_SEARCHES, NOW)

  expect(fetchedHashes).toEqual([FAILING_HASH])
  expect(loadJobs(db)).toEqual([])
  expect(loadSources(db)).toEqual([])
  const reason = 'The file Moonlit Harbor S02/Moonlit Harbor - 05.mkv has no known path to an episode.'
  expect(loadCandidates(db, SERIES_101)).toMatchObject([{ failedGateInfoHash: FAILING_HASH, failedGateReason: reason }])

  saveFound(db, NEW_FAILING_HASH)
  await runAutomaticWork(db, services, NO_SEARCHES, NOW)

  expect(fetchedHashes).toEqual([FAILING_HASH, NEW_FAILING_HASH])
  expect(logEntries.filter((entry) => entry.level !== 'info')).toEqual([])
  expect(loadCandidates(db, SERIES_101)).toMatchObject([{ infoHash: NEW_FAILING_HASH, failedGateInfoHash: NEW_FAILING_HASH }])
})

test('a failed candidate without an info hash is downloaded again only after the title of its topic changed', async () => {
  const db = openFollowedDatabase()
  // A kinozal search row has no info hash.
  saveFound(db, null)
  const torrents = [createFailingTorrent(FAILING_HASH), createFailingTorrent(NEW_FAILING_HASH)]
  const { services, fetchedHashes } = createCaseServices({ torrents })

  await runAutomaticWork(db, services, NO_SEARCHES, NOW)
  saveFound(db, null)
  await runAutomaticWork(db, services, NO_SEARCHES, NOW)

  expect(fetchedHashes).toEqual([FAILING_HASH])

  const changedRelease = { ...createFoundRelease(null), title: 'Moonlit Harbor topic 1, episodes 1-6' }
  saveFoundReleases(db, SERIES_101, [changedRelease], { foundAt: STARTED_AT, isFromAddSearch: false })
  await runAutomaticWork(db, services, NO_SEARCHES, NOW)

  expect(fetchedHashes).toEqual([FAILING_HASH, NEW_FAILING_HASH])
  expect(loadCandidates(db, SERIES_101)).toMatchObject([{ failedGateInfoHash: NEW_FAILING_HASH }])
})

const KINOZAL_SIZE = 4_000_000_000

/** Saves a kinozal search row with the size, then runs the automatic work. */
async function saveKinozalAndRun(db: Db, services: Services, size: number | null): Promise<void> {
  saveFoundReleases(db, SERIES_101, [createKinozalRelease(size)], { foundAt: STARTED_AT, isFromAddSearch: false })
  await runAutomaticWork(db, services, NO_SEARCHES, NOW)
}

test('a failed kinozal candidate is downloaded again when its size changes and its title stays the same', async () => {
  const db = openFollowedDatabase()
  const torrents = [createFailingTorrent(FAILING_HASH), createFailingTorrent(NEW_FAILING_HASH)]
  const { services, fetchedHashes } = createCaseServices({ torrents })

  await saveKinozalAndRun(db, services, KINOZAL_SIZE)
  await saveKinozalAndRun(db, services, KINOZAL_SIZE + 1_000_000)

  expect(fetchedHashes).toEqual([FAILING_HASH, NEW_FAILING_HASH])
  expect(loadCandidates(db, SERIES_101)).toMatchObject([{ failedGateInfoHash: NEW_FAILING_HASH }])
})

test('a failed kinozal candidate is not downloaded again with the same title and the same size', async () => {
  const db = openFollowedDatabase()
  const torrents = [createFailingTorrent(FAILING_HASH), createFailingTorrent(NEW_FAILING_HASH)]
  const { services, fetchedHashes } = createCaseServices({ torrents })

  await saveKinozalAndRun(db, services, KINOZAL_SIZE)
  await saveKinozalAndRun(db, services, KINOZAL_SIZE)

  expect(fetchedHashes).toEqual([FAILING_HASH])
  expect(loadCandidates(db, SERIES_101)).toMatchObject([{ failedGateInfoHash: FAILING_HASH }])
})

test('a failed kinozal candidate is downloaded again when its size changes after a search row without a size', async () => {
  const db = openFollowedDatabase()
  const torrents = [createFailingTorrent(FAILING_HASH), createFailingTorrent(NEW_FAILING_HASH)]
  const { services, fetchedHashes } = createCaseServices({ torrents })

  await saveKinozalAndRun(db, services, KINOZAL_SIZE)
  await saveKinozalAndRun(db, services, null)
  await saveKinozalAndRun(db, services, KINOZAL_SIZE + 1_000_000)

  expect(fetchedHashes).toEqual([FAILING_HASH, NEW_FAILING_HASH])
  expect(loadCandidates(db, SERIES_101)).toMatchObject([{ failedGateInfoHash: NEW_FAILING_HASH }])
})

test('a candidate that passes the gate becomes a source, and its job also gets an older missing episode', async () => {
  const db = openFollowedDatabase()
  saveFound(db, PASSING_HASH)
  const { services, entries, logEntries } = createCaseServices({ torrents: [PASSING_TORRENT] })

  await runAutomaticWork(db, services, NO_SEARCHES, NOW)

  expect(loadSources(db)).toMatchObject([
    {
      topicKey: 'rutracker:640010',
      provider: 'rutracker',
      infoHash: PASSING_HASH,
      rank: 1,
      seasons: [2],
      subtitleLevel: 'knownRussian',
      isAddedByService: true,
      addedReason: 'noActiveSource',
    },
  ])
  expect(loadJobs(db).map(parseJob)).toMatchObject([{ infoHash: PASSING_HASH, sourceId: 1, codes: ['S02E01', 'S02E05'] }])
  expect(entries.get(PASSING_HASH)?.isStarted).toBe(true)
  expect(loadCandidates(db, SERIES_101)).toEqual([])
  expect(logEntries.filter((entry) => entry.level !== 'info')).toEqual([])
})

test('a Russian candidate becomes a source above the English source, and the English source stays active', async () => {
  const englishSource = createSeasonSource('englishOnly', { changedAt: '2026-10-12T00:00:00+00:00' })
  const db = openFollowedDatabase([englishSource])
  saveFound(db, PASSING_HASH)
  // Every episode of season 2 has a file, so the new source starts no job.
  const episodes = [createEpisode(2, 1, { hasFile: true }), createEpisode(2, 5, { hasFile: true, airDateUtc: AFTER_START })]
  const { services, logEntries } = createCaseServices({ torrents: [PASSING_TORRENT], episodes })

  await runAutomaticWork(db, services, NO_SEARCHES, NOW)

  const sources = loadSources(db).toSorted((first, second) => first.rank - second.rank)
  expect(sources).toMatchObject([
    { id: 2, rank: 1, isAddedByService: true, addedReason: 'russianOverEnglish', isPaused: false },
    { id: 1, rank: 2, isAddedByService: false, addedReason: null, isPaused: false },
  ])
  expect(loadJobs(db)).toEqual([])
  expect(logEntries.filter((entry) => entry.level !== 'info')).toEqual([])
})

/** The episodes 1 and 5 of season 2 have files with English subtitles only. */
const EPISODES_WITH_ENGLISH_FILES = [
  createEpisode(2, 1, { hasFile: true, episodeFileId: 71 }),
  createEpisode(2, 5, { hasFile: true, episodeFileId: 75, airDateUtc: AFTER_START }),
]
const ENGLISH_FILES: EpisodeFile[] = [71, 75].map((id) => ({
  id,
  seasonNumber: 2,
  releaseGroup: null,
  resolution: 1080,
  subtitleLanguages: ['English'],
  sceneName: null,
}))

test('a Russian candidate that becomes a source over the English source starts at the priority 0 and replaces no file', async () => {
  const englishSource = createSeasonSource('englishOnly', { changedAt: '2026-10-12T00:00:00+00:00' })
  const db = openFollowedDatabase([englishSource])
  saveFound(db, PASSING_HASH)
  const jellyfin = createJellyfinOfEpisodes(DETAILS.tvdbId, EPISODES_WITH_ENGLISH_FILES)
  const { services, logEntries, entries } = createCaseServices({
    torrents: [PASSING_TORRENT],
    episodes: EPISODES_WITH_ENGLISH_FILES,
    episodeFiles: ENGLISH_FILES,
  })
  services.jellyfin = jellyfin.client

  await runAutomaticWork(db, services, NO_SEARCHES, NOW)

  expect(loadSources(db)).toMatchObject([{ id: 1, priority: 1 }, { id: 2, priority: 0, addedReason: 'russianOverEnglish' }])
  expect(loadJobs(db)).toEqual([])
  expect(entries.get(PASSING_HASH)?.isStarted).not.toBe(true)
  // Nothing can be replaced, so the service asks Jellyfin nothing.
  expect(jellyfin.requests).toEqual([])
  expect(logEntries.filter((entry) => entry.level !== 'info')).toEqual([])
})

test('a new source takes the missing episode of its torrent and leaves the library file of another episode', async () => {
  const db = openFollowedDatabase()
  const files = [1, 4].map((number) => ({ name: `${CODED_FOLDER}/Moonlit.Harbor.S02E0${number}.1080p.mkv`, size: 1000 }))
  const episodesOfTopic = [1, 4].map((episodeNumber) => ({ seasonNumber: 2, episodeNumber }))
  saveFoundReleases(db, SERIES_101, [{ ...createFoundRelease(PASSING_HASH), episodes: episodesOfTopic }], {
    foundAt: STARTED_AT,
    isFromAddSearch: false,
  })
  const episodes = [
    createEpisode(2, 1, { hasFile: true, episodeFileId: 71 }),
    createEpisode(2, 4, { airDateUtc: AFTER_START }),
  ]
  const { services } = createCaseServices({ torrents: [{ ...PASSING_TORRENT, files }], episodes, files })

  await runAutomaticWork(db, services, NO_SEARCHES, NOW)

  expect(loadSources(db)).toMatchObject([{ priority: 0, addedReason: 'noActiveSource' }])
  expect(loadJobs(db).map(parseJob)).toMatchObject([{ sourceId: 1, codes: ['S02E04'], isReplacement: false, origin: 'service' }])
})

test('a new source takes no file of one file over a missing episode and a library file', async () => {
  const db = openFollowedDatabase()
  const episodesOfTopic = [
    { seasonNumber: 2, episodeNumber: 4 },
    { seasonNumber: 2, episodeNumber: 5 },
  ]
  saveFoundReleases(db, SERIES_101, [{ ...createFoundRelease(PASSING_HASH), episodes: episodesOfTopic }], {
    foundAt: STARTED_AT,
    isFromAddSearch: false,
  })
  const files = [{ name: `${CODED_FOLDER}/Moonlit.Harbor.S02E04-E05.1080p.mkv`, size: 1000 }]
  const episodes = [
    createEpisode(2, 4, { airDateUtc: AFTER_START }),
    createEpisode(2, 5, { hasFile: true, episodeFileId: 75, airDateUtc: AFTER_START }),
  ]
  const { services, entries } = createCaseServices({ torrents: [{ ...PASSING_TORRENT, files }], episodes, files })

  await runAutomaticWork(db, services, NO_SEARCHES, NOW)

  expect(loadSources(db)).toMatchObject([{ addedReason: 'noActiveSource' }])
  expect(loadJobs(db)).toEqual([])
  expect(entries.get(PASSING_HASH)?.isStarted).not.toBe(true)
})

test('the current source of a season is the active source with the highest priority, and then the lowest rank', () => {
  const candidate = createCandidate(1)
  const english = createSeasonSource('englishOnly', { id: 1, rank: 1, priority: 0 })
  const russian = createSeasonSource('knownRussian', { id: 2, rank: 2, priority: 1 })
  const reasons = (sources: Source[]) => getAutomaticSourcePlan(CONTINUING, [candidate], sources, []).map((choice) => choice.reason)

  // The Russian source has the higher priority, so it is current although its rank is lower.
  expect(reasons([english, russian])).toEqual([])
  expect(reasons([english, { ...russian, priority: 0 }])).toEqual(['russianOverEnglish'])
  expect(reasons([english, { ...russian, isPaused: true }])).toEqual(['russianOverEnglish'])
})

/** The title of the topic names the episodes 1 and 5 of season 2, but the torrent has a file of episode 1 only. */
const OLD_EPISODE_TORRENT: Torrent = {
  ...PASSING_TORRENT,
  files: [{ name: `${CODED_FOLDER}/Moonlit.Harbor.S02E01.1080p.mkv`, size: 1000 }],
}

test('a candidate whose files cover only an episode that aired before following started does not become a source', async () => {
  const db = openFollowedDatabase()
  saveFound(db, PASSING_HASH)
  const { services, fetchedHashes, entries, logEntries } = createCaseServices({ torrents: [OLD_EPISODE_TORRENT] })

  await runAutomaticWork(db, services, NO_SEARCHES, NOW)
  await runAutomaticWork(db, services, NO_SEARCHES, NOW)

  expect(fetchedHashes).toEqual([PASSING_HASH])
  expect(loadSources(db)).toEqual([])
  expect(loadJobs(db)).toEqual([])
  expect(entries.size).toBe(0)
  expect(loadCandidates(db, SERIES_101)).toMatchObject([{ failedGateInfoHash: PASSING_HASH }])
  expect(logEntries.filter((entry) => entry.level !== 'info')).toEqual([])
})

test('a candidate whose torrent is already a source is downloaded one time only', async () => {
  // The English source has the same torrent under another topic, as a copy of a torrent on a second tracker has.
  const englishSource = createSeasonSource('englishOnly', { infoHash: PASSING_HASH, changedAt: '2026-10-12T00:00:00+00:00' })
  const db = openFollowedDatabase([englishSource])
  // A kinozal search row has no info hash, so the service sees the same torrent only after the download.
  saveFound(db, null)
  const episodes = [createEpisode(2, 1, { hasFile: true }), createEpisode(2, 5, { hasFile: true, airDateUtc: AFTER_START })]
  const { services, fetchedHashes, logEntries } = createCaseServices({ torrents: [PASSING_TORRENT], episodes })

  await runAutomaticWork(db, services, NO_SEARCHES, NOW)
  await runAutomaticWork(db, services, NO_SEARCHES, NOW)

  expect(fetchedHashes).toEqual([PASSING_HASH])
  expect(loadSources(db)).toMatchObject([{ id: 1, isAddedByService: false }])
  const reason = 'The torrent of the candidate is already a source. Dismiss the candidate on the page.'
  expect(loadCandidates(db, SERIES_101)).toMatchObject([{ failedGateInfoHash: PASSING_HASH, failedGateReason: reason }])
  expect(logEntries.filter((entry) => entry.level !== 'info')).toEqual([])
})

test('a candidate starts no download when following ends while the service previews its torrent', async () => {
  const db = openFollowedDatabase()
  saveFound(db, PASSING_HASH)
  const onTorrentDownload = () => saveUnfollow(db, 101)
  const { services, entries, logEntries } = createCaseServices({ torrents: [PASSING_TORRENT], onTorrentDownload })

  await runAutomaticWork(db, services, NO_SEARCHES, NOW)

  expect(loadSources(db)).toEqual([])
  expect(loadJobs(db)).toEqual([])
  expect(entries.size).toBe(0)
  const message =
    'The candidate "Moonlit Harbor topic 1" did not become a source of the series 101: ' +
    'Following of the series ended, so the service did not add the topic as a source.'
  expect(logEntries.filter((entry) => entry.level !== 'info')).toEqual([{ level: 'warning', message }])
})

/** A kinozal provider that gives one row for each query. The title of the row names the number of the read. */
function createSearchProvider() {
  const titles: string[] = []
  const searchTitle = (): Promise<ReleaseRow[]> => {
    const title = `Лунная гавань / Moonlit Harbor / 2026 / СТ / WEB-DL (1080p) read ${titles.length + 1}`
    titles.push(title)
    const row: ReleaseRow = {
      provider: 'kinozal',
      title,
      topicUrl: `https://kinozal.tv/details.php?id=${titles.length}`,
      topicKey: `kinozal:${titles.length}`,
      downloadUrl: `https://kinozal.tv/download.php?id=${titles.length}`,
      seeders: 5,
      size: null,
      category: null,
      forumId: null,
      infoHash: null,
    }
    return Promise.resolve([row])
  }
  return { titles, provider: { ...createInventedProvider('kinozal', failTheCase), searchTitle } }
}

function waitForSearch(searches: ReleaseSearches, searchNumber: number): Promise<readonly FinishedRelease[]> {
  return new Promise((resolve) => searches.addFinishedListener(searchNumber, resolve))
}

test('the daily search reads the provider although a kept result exists, and its result replaces the kept result', async () => {
  // Episode 5 of season 2 aired five days ago, so the series without sources is stalled.
  const stalledEpisode = createEpisode(2, 5, { airDateUtc: '2026-10-08T15:00:00Z' })
  const db = openFollowedDatabase([], null)
  const { titles, provider } = createSearchProvider()
  const { services } = createCaseServices({ torrents: [], episodes: [stalledEpisode] })
  const searches = createReleaseSearches({
    providers: [provider],
    now: () => NOW,
    secrets: [],
    firstId: 1,
    wait: failTheCase,
    writeWarning: failTheCase,
  })
  const startedNumbers: number[] = []
  const dailySearches: DailySearches = {
    start: (item, isFresh) => {
      const searchNumber = searches.start(item, isFresh)
      startedNumbers.push(searchNumber)
      return searchNumber
    },
    addFinishedListener: searches.addFinishedListener,
  }
  const pageItem = buildSeriesSearchItem({
    seriesId: 101,
    seasonNumber: 2,
    details: DETAILS,
    episodes: [stalledEpisode],
    episodeFiles: [],
    jobs: [],
    now: NOW,
    animeLists: services.getAnimeLists(),
    ownerTitles: [],
  })
  await waitForSearch(searches, searches.start(pageItem, false))

  await runAutomaticWork(db, services, dailySearches, NOW)
  await waitForSearch(searches, startedNumbers[0]!)
  const laterPage = await waitForSearch(searches, searches.start(pageItem, false))

  expect(titles).toHaveLength(2)
  expect(laterPage.map(({ release }) => release.title)).toEqual([titles[1]!])
  expect(loadCandidates(db, SERIES_101)).toMatchObject([{ title: titles[1], isFromAddSearch: false }])
  expect(loadFollowedSeries(db)).toMatchObject([{ seriesId: 101, searchedAt: '2026-10-13T08:00:00+00:00' }])
})
