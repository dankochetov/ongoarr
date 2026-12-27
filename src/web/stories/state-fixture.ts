import type {
  Candidate,
  EpisodeStatus,
  FollowedMovie,
  FollowedSeries,
  Job,
  ListedTorrent,
  LookupMovie,
  LookupSeries,
  ProviderStatus,
  Release,
  ReleaseSearchAnswer,
  ReleaseSearchResult,
  Source,
  StateAnswer,
  Strip,
} from '../api'

/**
 * A moment in the time zone of the browser, in the form of the state answer.
 * With such times a story prints the same dates and times in every time zone.
 */
export function atLocalTime(year: number, month: number, day: number, hour = 0, minute = 0, second = 0): string {
  return new Date(year, month - 1, day, hour, minute, second).toISOString()
}

/** The current time of every story that uses this fixture. All data of the fixture is invented. */
export const FIXTURE_NOW = new Date(2026, 9, 13, 8, 0)

export function createStripEpisode(
  number: number,
  status: EpisodeStatus,
  airTime: string | null,
): Strip['episodes'][number] {
  return {
    number,
    status,
    airTime,
    winnerName: null,
    leadHours: null,
    runnerUpName: null,
    sourcesWith: 0,
    sourcesTotal: 0,
  }
}

/** A strip whose episodes count from 1. Every episode aired on the same day. */
export function createStrip(seasonNumber: number, statuses: readonly EpisodeStatus[]): Strip {
  const airTime = atLocalTime(2026, 10, 4, 15)
  return { seasonNumber, episodes: statuses.map((status, index) => createStripEpisode(index + 1, status, airTime)) }
}

/** A source that was checked 30 minutes ago and changed 1 day and 13 hours ago. */
export function createSource(fields: Partial<Source> = {}): Source {
  return {
    id: 1,
    siteName: 'exampletracker',
    label: 'exampletracker',
    name: 'Moonlit Harbor S01 1080p WEB-DL',
    topicUrl: 'https://exampletracker.org/forum/viewtopic.php?t=640001',
    infoHash: '0123456789abcdef0123456789abcdef01234567',
    isPaused: false,
    priority: 1,
    error: null,
    needsMappingCheck: false,
    isStalled: false,
    checkedAt: atLocalTime(2026, 10, 13, 7, 30),
    changedAt: atLocalTime(2026, 10, 11, 19, 5),
    newestEpisode: null,
    winCount: 0,
    addedReason: null,
    ...fields,
  }
}

/** A rutracker candidate with assumed Russian subtitles that covers the missing episode S01E05. */
export function createCandidate(fields: Partial<Candidate> = {}): Candidate {
  return {
    id: 31,
    provider: 'rutracker',
    title: 'Moonlit Harbor / Лунная гавань [S01E01-05 из 08] WEB-DL 1080p Sub',
    topicUrl: 'https://exampletracker.org/forum/viewtopic.php?t=640031',
    seeders: 24,
    proposedSeasonNumber: null,
    facts: {
      subtitleLevel: { value: 'knownRussian', state: 'assumed', origin: 'rutracker tag Sub' },
      hasOriginalAudio: { value: true, state: 'assumed', origin: 'rutracker tag Sub' },
      resolution: { value: 1080, state: 'assumed', origin: 'rutracker title' },
      ripKind: 'WEB-DL',
      isDiscImage: false,
      isRaw: false,
      group: null,
      editionWords: [],
    },
    coveredCodes: ['S01E05'],
    replacements: [],
    isBetterThanFile: false,
    brokenRule: null,
    isMagnet: false,
    ...fields,
  }
}

const MOONLIT_HARBOR: FollowedSeries = {
  seriesId: 101,
  title: 'Moonlit Harbor',
  nyaa: null,
  seasons: [1],
  strips: [
    {
      seasonNumber: 1,
      episodes: [
        createStripEpisode(1, 'have', atLocalTime(2026, 9, 6, 15, 0)),
        createStripEpisode(2, 'have', atLocalTime(2026, 9, 13, 15, 0)),
        createStripEpisode(3, 'unmonitored', atLocalTime(2026, 9, 20, 15, 0)),
        createStripEpisode(4, 'have', atLocalTime(2026, 9, 27, 15, 0)),
        createStripEpisode(5, 'missing', atLocalTime(2026, 10, 4, 15, 0)),
        createStripEpisode(6, 'downloading', atLocalTime(2026, 10, 11, 15, 0)),
        createStripEpisode(7, 'upcoming', atLocalTime(2026, 10, 18, 15, 0)),
        createStripEpisode(8, 'upcoming', null),
      ],
    },
  ],
  missingCodes: ['S01E05'],
  isStalled: false,
  stalledSince: null,
  isAllPaused: false,
  failingSourceCount: 0,
  candidates: [],
  checkedAt: atLocalTime(2026, 10, 13, 7, 30),
  sources: [
    createSource({
      id: 1,
      siteName: 'exampletracker',
      label: 'exampletracker',
      name: 'Moonlit Harbor S01 1080p WEB-DL',
      topicUrl: 'https://exampletracker.org/forum/viewtopic.php?t=640001',
      infoHash: '0123456789abcdef0123456789abcdef01234567',
    }),
  ],
}

const PAPER_LANTERNS: FollowedSeries = {
  seriesId: 202,
  title: 'Paper Lanterns',
  nyaa: null,
  seasons: [0, 2],
  strips: [
    { seasonNumber: 0, episodes: [createStripEpisode(1, 'have', atLocalTime(2025, 12, 24, 12, 0))] },
    {
      seasonNumber: 2,
      episodes: [
        createStripEpisode(1, 'have', atLocalTime(2026, 9, 25, 17, 30)),
        createStripEpisode(2, 'have', atLocalTime(2026, 10, 2, 17, 30)),
        createStripEpisode(3, 'missing', atLocalTime(2026, 10, 9, 17, 30)),
        createStripEpisode(4, 'upcoming', atLocalTime(2026, 10, 16, 17, 30)),
      ],
    },
  ],
  missingCodes: ['S02E03'],
  isStalled: false,
  stalledSince: null,
  isAllPaused: false,
  failingSourceCount: 1,
  candidates: [],
  checkedAt: atLocalTime(2026, 10, 13, 7, 31),
  sources: [
    {
      ...createSource({
        id: 2,
        siteName: 'rutracker',
        label: 'rutracker #1',
        name: 'Paper Lanterns S02 1080p',
        topicUrl: 'https://rutracker.example/forum/viewtopic.php?t=7700001',
        infoHash: '89abcdef0123456789abcdef0123456789abcdef',
      }),
      checkedAt: atLocalTime(2026, 10, 13, 7, 31),
      error: 'The torrent of the topic could not be downloaded: the tracker answered 503.',
    },
    {
      ...createSource({
        id: 3,
        siteName: 'rutracker',
        label: 'rutracker #2',
        name: 'Paper Lanterns Season 2 720p + Specials',
        topicUrl: 'https://rutracker.example/forum/viewtopic.php?t=7700002',
        infoHash: 'fedcba9876543210fedcba9876543210fedcba98',
      }),
      isPaused: true,
      checkedAt: atLocalTime(2026, 10, 10, 7, 30),
    },
  ],
}

/** Sonarr no longer has this series, so it has no title and no episodes. */
const UNKNOWN_SERIES: FollowedSeries = {
  seriesId: 909,
  title: null,
  nyaa: null,
  seasons: [1],
  strips: [{ seasonNumber: 1, episodes: [] }],
  missingCodes: [],
  isStalled: false,
  stalledSince: null,
  isAllPaused: false,
  failingSourceCount: 0,
  candidates: [],
  checkedAt: null,
  sources: [
    {
      ...createSource({
        id: 4,
        siteName: 'files',
        label: 'files',
        name: 'Glass Orchard',
        topicUrl: null,
        infoHash: '5555555555555555555555555555555555555555',
      }),
      checkedAt: null,
      changedAt: atLocalTime(2026, 9, 1, 10, 0),
    },
  ],
}

export const STATE_ANSWER: StateAnswer = {
  buildId: '',
  version: '0.1.2',
  newerRelease: null,
  checkIntervalMinutes: 60,
  missingSettings: [],
  followedSeries: [MOONLIT_HARBOR, PAPER_LANTERNS, UNKNOWN_SERIES],
  jobs: [
    {
      id: 5,
      seriesId: 101,
      seriesTitle: 'Moonlit Harbor',
      movieId: null,
      movieTitle: null,
      name: 'Moonlit Harbor S01 1080p WEB-DL',
      codes: ['S01E06'],
      state: 'downloading',
      failedStep: null,
      message: null,
      progress: 0.42,
      createdAt: atLocalTime(2026, 10, 13, 7, 30, 5),
      updatedAt: atLocalTime(2026, 10, 13, 7, 30, 5),
      needsAttention: false,
    },
    {
      id: 4,
      seriesId: 202,
      seriesTitle: 'Paper Lanterns',
      movieId: null,
      movieTitle: null,
      name: 'Paper Lanterns S02 1080p',
      codes: ['S02E03'],
      state: 'failed',
      failedStep: 'import',
      message: 'Sonarr imported nothing.',
      progress: null,
      createdAt: atLocalTime(2026, 10, 11, 19, 5, 10),
      updatedAt: atLocalTime(2026, 10, 11, 19, 40),
      needsAttention: true,
    },
    {
      id: 3,
      seriesId: 202,
      seriesTitle: 'Paper Lanterns',
      movieId: null,
      movieTitle: null,
      name: 'Paper Lanterns S02 1080p',
      codes: ['S02E01', 'S02E02'],
      state: 'imported',
      failedStep: null,
      message: 'Imported S02E01, S02E02.',
      progress: null,
      createdAt: atLocalTime(2026, 10, 4, 18, 0),
      updatedAt: atLocalTime(2026, 10, 4, 18, 25),
      needsAttention: false,
    },
  ],
  series: [
    { id: 606, title: 'Amber Tide' },
    { id: 505, title: 'Copper Sky' },
    { id: 101, title: 'Moonlit Harbor' },
    { id: 202, title: 'Paper Lanterns' },
    { id: 404, title: 'Tin Lighthouse' },
    { id: 303, title: 'Winter Atlas' },
  ],
  failedReads: [],
  librariesWithoutRecycleBin: [],
  jellyfinProblem: null,
}

export function createJob(fields: Partial<Job> = {}): Job {
  return {
    id: 1,
    seriesId: 101,
    seriesTitle: 'Moonlit Harbor',
    movieId: null,
    movieTitle: null,
    name: 'Moonlit Harbor S01 1080p WEB-DL',
    codes: ['S01E05'],
    state: 'imported',
    failedStep: null,
    message: null,
    progress: null,
    createdAt: atLocalTime(2026, 10, 12, 19, 0),
    updatedAt: atLocalTime(2026, 10, 12, 19, 40),
    needsAttention: false,
    ...fields,
  }
}

export const FAILED_IN_DOWNLOAD = createJob({
  id: 5,
  state: 'failed',
  failedStep: 'download',
  codes: ['S01E06'],
  message: 'The torrent was removed from qBittorrent.',
  needsAttention: true,
})

export const FAILED_IN_IMPORT = createJob({
  id: 4,
  state: 'failed',
  failedStep: 'import',
  codes: ['S01E04', 'S01E05'],
  message: 'Sonarr imported nothing.',
  needsAttention: true,
})

// More than 160 characters.
export const LONG_IMPORT_MESSAGE =
  'Sonarr answered: The file Moonlit Harbor - 06 [1080p].mkv was rejected, because it is a sample, and the quality of the file is below the quality of the existing file. No other file of the job was imported.'

/** A complete torrent in qBittorrent that was added 1 day and 13 hours ago, in the category of the service. */
export function createListedTorrent(fields: Partial<ListedTorrent> = {}): ListedTorrent {
  return {
    infoHash: '0123456789abcdef0123456789abcdef01234567',
    name: 'Moonlit Harbor S01 1080p WEB-DL',
    category: 'ongoarr',
    progress: 1,
    size: 4325462000,
    state: 'stalledUP',
    addedAt: atLocalTime(2026, 10, 11, 19, 5),
    seedCount: 12,
    savePath: '/downloads/ongoarr',
    tracker: 'bt.exampletracker.org',
    ...fields,
  }
}

/** A followed series with season 1, without a strip, and with one source. */
export function createFollowedSeries(fields: Partial<FollowedSeries> = {}): FollowedSeries {
  return {
    seriesId: 101,
    title: 'Moonlit Harbor',
    nyaa: null,
    seasons: [1],
    strips: [],
    missingCodes: [],
    isStalled: false,
    stalledSince: null,
    isAllPaused: false,
    failingSourceCount: 0,
    candidates: [],
    checkedAt: atLocalTime(2026, 10, 13, 7, 30),
    sources: [createSource()],
    ...fields,
  }
}

/** A result of a release search for a season in which S02E05 and S02E06 are missing. It covers both. */
export function createRelease(fields: Partial<Release> = {}): Release {
  return {
    id: 31,
    provider: 'rutracker',
    title: 'Moonlit Harbor S02 1080p WEB-DL',
    topicUrl: 'https://exampletracker.org/forum/viewtopic.php?t=640001',
    size: 4325462000,
    seeders: 12,
    isMagnet: false,
    facts: {
      subtitleLevel: { value: 'knownRussian', state: 'assumed', origin: 'rutracker tag Sub (Rus)' },
      hasOriginalAudio: { value: true, state: 'assumed', origin: 'rutracker tag Sub (Rus)' },
      resolution: { value: 1080, state: 'assumed', origin: 'rutracker title' },
      ripKind: 'WEB-DL',
      isDiscImage: false,
      isRaw: false,
      group: null,
      editionWords: [],
    },
    coveredCodes: ['S02E05', 'S02E06'],
    coveredSeasons: { value: [2], state: 'assumed', origin: 'rutracker title' },
    brokenRule: null,
    ...fields,
  }
}

/** The answer of a search in which every provider ended. */
export function createSearchResult(
  answer: Partial<ReleaseSearchAnswer> = {},
  providers: ProviderStatus[] = [{ provider: 'rutracker', state: 'done', count: answer.releases?.length ?? 0 }],
): ReleaseSearchResult {
  const releases = answer.releases ?? []
  const result = {
    missingCodes: [],
    searchTitles: ['Moonlit Harbor'],
    ownerTitles: [],
    hasMovieFile: false,
    recommendedId: null,
    releases,
    ...answer,
  }
  return { answer: { providers, result } }
}

/** A series of the add search that the library does not have: a continuing series with two seasons. */
export function createLookupSeries(fields: Partial<LookupSeries> = {}): LookupSeries {
  return {
    tvdbId: 81189,
    title: 'Moonlit Harbor',
    year: 2024,
    status: 'continuing',
    posterUrl: null,
    seriesId: null,
    seasonNumbers: [1, 2],
    isAnime: false,
    ...fields,
  }
}

/** A movie of the add search that the library does not have: an announced movie. */
export function createLookupMovie(fields: Partial<LookupMovie> = {}): LookupMovie {
  return {
    tmdbId: 9001,
    title: 'Quiet Orbit',
    year: 2026,
    status: 'announced',
    posterUrl: null,
    movieId: null,
    ...fields,
  }
}

/** A movie release from rutracker with Russian subtitles. It covers no season. */
export function createMovieRelease(fields: Partial<Release> = {}): Release {
  return createRelease({
    id: 51,
    title: 'Тихая орбита / Quiet Orbit [2026, фантастика, WEB-DL 1080p] Sub (Rus, Eng) + Original Eng',
    coveredCodes: [],
    coveredSeasons: null,
    ...fields,
  })
}

/** A followed movie that is released, has no file and was searched 2 hours ago. */
export function createFollowedMovie(fields: Partial<FollowedMovie> = {}): FollowedMovie {
  return {
    movieId: 707,
    title: 'Quiet Orbit',
    year: 2026,
    status: 'released',
    digitalRelease: '2026-09-29T00:00:00Z',
    searchedAt: atLocalTime(2026, 10, 13, 6, 0),
    file: null,
    state: 'waiting',
    needsAttention: false,
    jobs: [],
    candidates: [],
    ...fields,
  }
}

/** A file of a movie at 1080p with English subtitles and no Russian subtitles. */
export const ENGLISH_MOVIE_FILE: NonNullable<FollowedMovie['file']> = {
  resolution: 1080,
  subtitleLevel: 'englishOnly',
  releaseGroup: 'HarborSubs',
  edition: null,
  sceneName: 'Quiet.Orbit.2026.1080p.WEB-DL-HarborSubs',
}
