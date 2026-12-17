import { expect, test } from 'bun:test'
import type { ReleaseFacts, SubtitleLevel } from '../shared/release-facts'
import { buildAnimeLists, EMPTY_ANIME_LISTS } from './anime-lists'
import { createApp, createServiceReleaseSearches } from './app'
import { dismissCandidate, getShownMovieCandidates, loadCandidates } from './candidates'
import { loadFollowedMovies, loadJobs, saveJobResult, saveMovieFollowing, saveMovieUnfollow } from './db'
import { openTestDatabase } from './db.fixture'
import { OwnerError } from './errors'
import { getMovieDownloadPlan, runMovieFollowing } from './movie-following'
import type { Provider, ProviderName, ReleaseRow } from './providers/provider'
import { createProviderRegistry } from './providers/registry'
import type { Movie } from './radarr'
import { checkRecycleBins } from './recycle-bins'
import type { Candidate } from './schema'
import { createInventedJellyfin, createJellyfinOfMovie } from './jellyfin.fixture'
import type { JellyfinClient } from './jellyfin'
import { createInventedQbittorrent, createServices, failTheCase } from './services.fixture'
import type { StateAnswer } from './state'
import type { Torrent, TorrentFile } from './torrent'

const STARTED_AT = '2026-10-01T00:00:00+00:00'
const MOVIE_707 = { itemKind: 'movie', itemId: 707 } as const
const DAY_1 = new Date('2026-10-13T08:00:00Z')
const HOUR_MILLISECONDS = 60 * 60 * 1000

function hoursAfter(time: Date, hours: number): Date {
  return new Date(time.getTime() + hours * HOUR_MILLISECONDS)
}

const DAY_2 = hoursAfter(DAY_1, 24)

function createFacts(subtitleLevel: SubtitleLevel, resolution: number | null = 1080): ReleaseFacts {
  return {
    subtitleLevel: { value: subtitleLevel, state: 'assumed', origin: 'kinozal tag СТ' },
    hasOriginalAudio: { value: true, state: 'assumed', origin: 'kinozal tag СТ' },
    resolution: { value: resolution, state: 'assumed', origin: 'kinozal title' },
    ripKind: 'WEB-DL',
    isDiscImage: false,
    isRaw: false,
    group: null,
    editionWords: [],
  }
}

/** A candidate of the movie 707 that the service first saw after following started. All data is invented. */
function createCandidate(id: number, fields: Partial<Candidate> = {}): Candidate {
  const infoHash = `${id}`.repeat(40).slice(0, 40)
  return {
    id,
    joinedDownloadUrls: null,
    size: null,
    itemKind: 'movie',
    itemId: 707,
    releaseKey: infoHash,
    provider: 'kinozal',
    topicKey: `kinozal:99000${id}`,
    infoHash,
    title: 'Тихая орбита / Quiet Orbit / 2026 / СТ / WEB-DL (1080p)',
    topicUrl: `https://kinozal.tv/details.php?id=99000${id}`,
    downloadUrl: `https://kinozal.tv/download.php?id=99000${id}`,
    seeders: 10,
    anidbId: null,
    facts: createFacts('knownRussian'),
    episodes: [],
    proposedSeasonNumber: null,
    firstSeenAt: '2026-10-12T08:00:00+00:00',
    isFromAddSearch: false,
    failedGateInfoHash: null,
    failedGateReason: null,
    ...fields,
  }
}

const NO_FILE_NO_JOB = { file: null, hasRunningJob: false, needsAttention: false, hasRussianImport: false }
const ENGLISH_FILE = { subtitleLanguages: ['English'], sceneName: 'Quiet.Orbit.2026.2160p.WEB-DL-HarborSubs' }
const FOLLOWING = { startedAt: STARTED_AT }

test('the plan takes the first release of the movie sort', () => {
  const english = createCandidate(1, { facts: createFacts('englishOnly', 2160) })
  const russian = createCandidate(2)
  const russianWithMoreSeeders = createCandidate(3, { seeders: 50 })

  expect(getMovieDownloadPlan(NO_FILE_NO_JOB, FOLLOWING, [english, russian, russianWithMoreSeeders])).toBe(
    russianWithMoreSeeders,
  )
})

test('the plan never takes a release from the add search or from the first daily read', () => {
  // Both kinds of release carry the same mark.
  expect(getMovieDownloadPlan(NO_FILE_NO_JOB, FOLLOWING, [createCandidate(1, { isFromAddSearch: true })])).toBeNull()
})

test('the plan never takes a release that the service first saw before following started', () => {
  const candidate = createCandidate(1, { firstSeenAt: '2026-09-30T08:00:00+00:00' })

  expect(getMovieDownloadPlan(NO_FILE_NO_JOB, FOLLOWING, [candidate])).toBeNull()
})

test('the plan takes nothing for a movie that has a file with Russian subtitles, a running job or a failed newest job', () => {
  const candidates = [createCandidate(1)]
  const russianFile = { ...ENGLISH_FILE, subtitleLanguages: ['Russian'] }

  expect(getMovieDownloadPlan({ ...NO_FILE_NO_JOB, file: russianFile }, FOLLOWING, candidates)).toBeNull()
  expect(getMovieDownloadPlan({ ...NO_FILE_NO_JOB, hasRunningJob: true }, FOLLOWING, candidates)).toBeNull()
  expect(getMovieDownloadPlan({ ...NO_FILE_NO_JOB, needsAttention: true }, FOLLOWING, candidates)).toBeNull()
})

test('the plan replaces a file with English only by a release with known Russian subtitles', () => {
  const english = createCandidate(1, { facts: createFacts('englishOnly') })
  const russian = createCandidate(2)

  expect(getMovieDownloadPlan({ ...NO_FILE_NO_JOB, file: ENGLISH_FILE }, FOLLOWING, [english, russian])).toBe(russian)
})

test('the plan replaces no file when the newest imported job of the movie had known Russian subtitles', () => {
  const russian = createCandidate(1, { facts: createFacts('knownRussian') })

  expect(getMovieDownloadPlan({ ...NO_FILE_NO_JOB, file: ENGLISH_FILE, hasRussianImport: true }, FOLLOWING, [russian])).toBeNull()
})

test('the plan takes no release that fails the title part of the gate', () => {
  const candidates = [
    createCandidate(1, { facts: createFacts('knownRussian', 720) }),
    createCandidate(2, { facts: createFacts('unseen') }),
    createCandidate(3, { facts: { ...createFacts('knownRussian'), ripKind: 'CAM' } }),
  ]

  expect(getMovieDownloadPlan(NO_FILE_NO_JOB, FOLLOWING, candidates)).toBeNull()
})

test('the plan takes a release with English subtitles only when it passes the gate', () => {
  const english = createCandidate(1, { facts: createFacts('englishOnly') })

  expect(getMovieDownloadPlan(NO_FILE_NO_JOB, FOLLOWING, [english])).toBe(english)
})

test('the plan takes no release that failed with its current info hash', () => {
  const candidate = createCandidate(1)
  const failed = { ...candidate, failedGateInfoHash: candidate.infoHash, failedGateReason: 'The torrent has two movie files.' }

  expect(getMovieDownloadPlan(NO_FILE_NO_JOB, FOLLOWING, [failed])).toBeNull()
})

const MOVIE: Movie = {
  id: 707,
  title: 'Quiet Orbit',
  tmdbId: 9001,
  imdbId: null,
  year: 2026,
  status: 'released',
  isMonitored: true,
  file: null,
  alternateTitles: ['Тихая орбита'],
  overview: null,
  addedAt: null,
  digitalRelease: null,
}

const KINOZAL_RUSSIAN_1080 = 'Тихая орбита / Quiet Orbit / 2026 / СТ / WEB-DL (1080p)'
const KINOZAL_RUSSIAN_720 = 'Тихая орбита / Quiet Orbit / 2026 / СТ / WEB-DL (720p)'
const RUTRACKER_ENGLISH_1080 = 'Тихая орбита / Quiet Orbit [2026, фантастика, WEB-DL 1080p] Sub (Eng) + Original Eng'

/**
 * A release on a tracker: the row of a search and the torrent behind its download link. A row of kinozal often comes
 * without the info hash of its torrent. A refused torrent cannot be downloaded.
 */
type Publication = {
  provider: ProviderName
  topicNumber: number
  title: string
  infoHash: string
  seeders?: number
  size?: number
  isHashInRow?: boolean
  isRefused?: boolean
}

function createTorrentFiles(infoHash: string): TorrentFile[] {
  return [{ name: `Quiet Orbit 2026 ${infoHash.slice(0, 4)}/Quiet Orbit 2026 1080p.mkv`, size: 4_000_000_000 }]
}

/**
 * The trackers, Radarr and qBittorrent of a case. No test calls a tracker: each provider answers with the releases
 * that the case published. A round runs the movie work and lets the title search of the round end.
 */
type MovieCaseFields = {
  movie?: Movie
  nyaa?: Provider
  animeLists?: ReturnType<typeof buildAnimeLists>
  /** The recycle bin path of Radarr. Sonarr always has a path. */
  radarrRecycleBin?: string
  /** Without a value, Jellyfin has the movie, and nobody watched it. */
  jellyfin?: JellyfinClient
}

function createMovieCase(fields: MovieCaseFields = {}) {
  const db = openTestDatabase()
  saveMovieFollowing(db, 707, STARTED_AT)
  let movie = fields.movie ?? MOVIE
  let time = DAY_1
  const publications = new Map<string, Publication>()
  const torrentFiles: Record<string, TorrentFile[]> = {}
  const queries: string[] = []
  const torrentDownloads: string[] = []
  const monitoredFlags: [number, boolean][] = []
  let isFlagChangeRefused = false
  const getDownloadUrl = ({ provider, topicNumber }: Publication) => `https://${provider}.example/download/${topicNumber}`
  const toRow = (publication: Publication): ReleaseRow => ({
    provider: publication.provider,
    title: publication.title,
    topicUrl: `https://${publication.provider}.example/topic/${publication.topicNumber}`,
    topicKey: `${publication.provider}:${publication.topicNumber}`,
    downloadUrl: getDownloadUrl(publication),
    seeders: publication.seeders ?? 10,
    size: publication.size ?? 4_000_000_000,
    category: null,
    forumId: null,
    infoHash: publication.isHashInRow === false ? null : publication.infoHash,
  })
  const createTracker = (name: ProviderName): Provider => ({
    name,
    capabilities: ['titleSearch', 'torrentDownload'],
    searchTitle: async (query) => {
      queries.push(`${name}: ${query}`)
      return [...publications.values()].filter((publication) => publication.provider === name).map(toRow)
    },
    getTorrent: async (request) => {
      const publication = [...publications.values()].find((item) => getDownloadUrl(item) === request.url)!
      torrentDownloads.push(request.url!)
      if (publication.isRefused === true) throw new OwnerError('The tracker refused the download of the torrent.')
      const { infoHash } = publication
      const torrent: Torrent = { infoHash, name: `Quiet Orbit 2026 ${infoHash.slice(0, 4)}`, comment: '', files: torrentFiles[infoHash]! }
      return { torrentBytes: new Uint8Array([1]), torrent, downloadUrl: request.url! }
    },
  })
  const qbittorrent = createInventedQbittorrent(torrentFiles)
  const { services, logEntries } = createServices({
    sonarr: { getRecycleBin: async () => '/data/recycle', getSeries: async () => [] },
    radarr: {
      getMovies: async () => [movie],
      getMovie: async () => movie,
      getRecycleBin: async () => fields.radarrRecycleBin ?? '/data/recycle',
      setMonitored: async (movieId, isMonitored) => {
        if (isFlagChangeRefused) throw new OwnerError('Radarr answered 503 to the change of the movie.')
        monitoredFlags.push([movieId, isMonitored])
      },
    },
    qbittorrent: qbittorrent.client,
    jellyfin: fields.jellyfin ?? createJellyfinOfMovie(movie.tmdbId).client,
    providers: createProviderRegistry(
      [createTracker('rutracker'), createTracker('kinozal'), ...(fields.nyaa === undefined ? [] : [fields.nyaa])],
      failTheCase,
    ),
    getAnimeLists: () => fields.animeLists ?? EMPTY_ANIME_LISTS,
    now: () => time,
    // The deadline of the file lists never comes, and every file list read ends before it.
    wait: () => new Promise(() => {}),
  })
  const searches = createServiceReleaseSearches(db, services)
  return {
    db,
    services,
    queries,
    torrentDownloads,
    logEntries,
    monitoredFlags,
    setFlagChangeRefused(isRefused: boolean) {
      isFlagChangeRefused = isRefused
    },
    publish(publication: Publication, files = createTorrentFiles(publication.infoHash)) {
      publications.set(`${publication.provider}:${publication.topicNumber}`, publication)
      torrentFiles[publication.infoHash] = files
    },
    setMovie(fields: Partial<Movie>) {
      movie = { ...movie, ...fields }
    },
    async runRound(at: Date) {
      time = at
      await checkRecycleBins(services)
      await runMovieFollowing(db, services, searches, at)
      for (let step = 0; step < 50; step += 1) await Bun.sleep(0)
    },
    getJobHashes: () => loadJobs(db).map((job) => job.infoHash),
  }
}

const FIRST_HASH = 'a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1'
const SECOND_HASH = 'b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2'

test('a release of the first daily read never downloads, and a release that a later read finds first downloads', async () => {
  const movieCase = createMovieCase()
  movieCase.publish({ provider: 'kinozal', topicNumber: 1, title: KINOZAL_RUSSIAN_1080, infoHash: FIRST_HASH })

  await movieCase.runRound(DAY_1)
  await movieCase.runRound(hoursAfter(DAY_1, 1))

  expect(movieCase.getJobHashes()).toEqual([])
  expect(loadFollowedMovies(movieCase.db)[0]!.isFirstReadDone).toBe(true)

  movieCase.publish({ provider: 'kinozal', topicNumber: 2, title: KINOZAL_RUSSIAN_1080, infoHash: SECOND_HASH })
  await movieCase.runRound(DAY_2)
  await movieCase.runRound(hoursAfter(DAY_2, 1))

  expect(movieCase.getJobHashes()).toEqual([SECOND_HASH])
  expect(loadJobs(movieCase.db)[0]).toMatchObject({ movieId: 707, state: 'downloading', subtitleLevel: 'knownRussian' })
  expect(loadCandidates(movieCase.db, MOVIE_707).map((candidate) => candidate.infoHash)).toEqual([FIRST_HASH])
})

test('a topic of the first daily read that changes its torrent is a new release and downloads', async () => {
  const movieCase = createMovieCase()
  movieCase.publish({ provider: 'kinozal', topicNumber: 1, title: KINOZAL_RUSSIAN_1080, infoHash: FIRST_HASH })
  await movieCase.runRound(DAY_1)

  movieCase.publish({ provider: 'kinozal', topicNumber: 1, title: KINOZAL_RUSSIAN_1080, infoHash: SECOND_HASH })
  await movieCase.runRound(DAY_2)

  expect(loadCandidates(movieCase.db, MOVIE_707)).toMatchObject([
    { infoHash: SECOND_HASH, firstSeenAt: '2026-10-14T08:00:00+00:00', isFromAddSearch: false },
  ])

  await movieCase.runRound(hoursAfter(DAY_2, 1))

  expect(movieCase.getJobHashes()).toEqual([SECOND_HASH])
})

test('a dismissed movie topic does not return and does not download after its torrent changes', async () => {
  const movieCase = createMovieCase()
  movieCase.publish({ provider: 'kinozal', topicNumber: 1, title: KINOZAL_RUSSIAN_1080, infoHash: FIRST_HASH })
  await movieCase.runRound(DAY_1)
  dismissCandidate(movieCase.db, loadCandidates(movieCase.db, MOVIE_707)[0]!.id)

  movieCase.publish({ provider: 'kinozal', topicNumber: 1, title: KINOZAL_RUSSIAN_1080, infoHash: SECOND_HASH })
  await movieCase.runRound(DAY_2)
  await movieCase.runRound(hoursAfter(DAY_2, 1))

  expect(loadCandidates(movieCase.db, MOVIE_707)).toEqual([])
  expect(movieCase.getJobHashes()).toEqual([])
})

test('a 720p release does not download and stays a candidate', async () => {
  const movieCase = createMovieCase()
  await movieCase.runRound(DAY_1)

  movieCase.publish({ provider: 'kinozal', topicNumber: 1, title: KINOZAL_RUSSIAN_720, infoHash: FIRST_HASH })
  await movieCase.runRound(DAY_2)
  await movieCase.runRound(hoursAfter(DAY_2, 1))

  expect(movieCase.getJobHashes()).toEqual([])
  expect(loadCandidates(movieCase.db, MOVIE_707).map((candidate) => candidate.infoHash)).toEqual([FIRST_HASH])
})

test('a release with English subtitles only that passes the gate downloads', async () => {
  const movieCase = createMovieCase()
  await movieCase.runRound(DAY_1)

  movieCase.publish({ provider: 'rutracker', topicNumber: 1, title: RUTRACKER_ENGLISH_1080, infoHash: FIRST_HASH })
  await movieCase.runRound(DAY_2)
  await movieCase.runRound(hoursAfter(DAY_2, 1))

  expect(movieCase.getJobHashes()).toEqual([FIRST_HASH])
  expect(loadJobs(movieCase.db)[0]!.subtitleLevel).toBe('englishOnly')
})

test('a new release with known Russian subtitles replaces a movie file with English only', async () => {
  const file = { id: 31, movieId: 707, resolution: 2160, releaseGroup: null, edition: null, ...ENGLISH_FILE }
  const movieCase = createMovieCase({ movie: { ...MOVIE, file } })
  await movieCase.runRound(DAY_1)

  movieCase.publish({ provider: 'kinozal', topicNumber: 1, title: KINOZAL_RUSSIAN_1080, infoHash: FIRST_HASH })
  await movieCase.runRound(DAY_2)
  await movieCase.runRound(hoursAfter(DAY_2, 1))

  expect(loadJobs(movieCase.db)).toMatchObject([
    { infoHash: FIRST_HASH, movieId: 707, isReplacement: true, subtitleLevel: 'knownRussian' },
  ])
})

test('a movie file that a user watched is not replaced, and the release gets no failed mark', async () => {
  const file = { id: 31, movieId: 707, resolution: 2160, releaseGroup: null, edition: null, ...ENGLISH_FILE }
  const movieCase = createMovieCase({ movie: { ...MOVIE, file }, jellyfin: createJellyfinOfMovie(MOVIE.tmdbId, true).client })
  await movieCase.runRound(DAY_1)

  movieCase.publish({ provider: 'kinozal', topicNumber: 1, title: KINOZAL_RUSSIAN_1080, infoHash: FIRST_HASH })
  await movieCase.runRound(DAY_2)
  await movieCase.runRound(hoursAfter(DAY_2, 1))

  expect(loadJobs(movieCase.db)).toEqual([])
  expect(loadCandidates(movieCase.db, { itemKind: 'movie', itemId: 707 }).map((candidate) => candidate.failedGateInfoHash)).toEqual([null])
})

test('a movie file that a user only started is replaced, and Jellyfin sent a playback position', async () => {
  const file = { id: 31, movieId: 707, resolution: 2160, releaseGroup: null, edition: null, ...ENGLISH_FILE }
  const started = createInventedJellyfin({
    userIds: ['u'],
    series: [
      { id: 'movie-1', kind: 'Movie', tmdbId: String(MOVIE.tmdbId), items: [{ playbackPositionTicks: 600_000_000, userData: { u: { Played: false } } }] },
    ],
  })
  const movieCase = createMovieCase({ movie: { ...MOVIE, file }, jellyfin: started.client })
  await movieCase.runRound(DAY_1)

  movieCase.publish({ provider: 'kinozal', topicNumber: 1, title: KINOZAL_RUSSIAN_1080, infoHash: FIRST_HASH })
  await movieCase.runRound(DAY_2)
  await movieCase.runRound(hoursAfter(DAY_2, 1))

  expect(loadJobs(movieCase.db)).toMatchObject([{ infoHash: FIRST_HASH, movieId: 707, isReplacement: true, origin: 'service' }])
  expect(started.requests.length).toBeGreaterThan(0)
})

test('a movie file is not replaced while Jellyfin cannot be read, and a later round replaces it when it can', async () => {
  const file = { id: 31, movieId: 707, resolution: 2160, releaseGroup: null, edition: null, ...ENGLISH_FILE }
  const failing = createInventedJellyfin({ userIds: ['u'], series: [], failingEndpoint: 'Users' })
  const movieCase = createMovieCase({ movie: { ...MOVIE, file }, jellyfin: failing.client })
  await movieCase.runRound(DAY_1)

  movieCase.publish({ provider: 'kinozal', topicNumber: 1, title: KINOZAL_RUSSIAN_1080, infoHash: FIRST_HASH })
  await movieCase.runRound(DAY_2)
  await movieCase.runRound(hoursAfter(DAY_2, 1))
  expect(loadJobs(movieCase.db)).toEqual([])

  movieCase.services.jellyfin = createJellyfinOfMovie(MOVIE.tmdbId).client
  await movieCase.runRound(hoursAfter(DAY_2, 2))

  expect(loadJobs(movieCase.db)).toMatchObject([{ infoHash: FIRST_HASH, isReplacement: true, origin: 'service' }])
})

test('a movie without a file downloads without any request to Jellyfin', async () => {
  const jellyfin = createJellyfinOfMovie(MOVIE.tmdbId)
  const movieCase = createMovieCase({ jellyfin: jellyfin.client })
  await movieCase.runRound(DAY_1)

  movieCase.publish({ provider: 'kinozal', topicNumber: 1, title: KINOZAL_RUSSIAN_1080, infoHash: FIRST_HASH })
  await movieCase.runRound(DAY_2)
  await movieCase.runRound(hoursAfter(DAY_2, 1))

  expect(loadJobs(movieCase.db)).toMatchObject([{ infoHash: FIRST_HASH }])
  expect(jellyfin.requests).toEqual([])
})

test('a failed replacement from a row without an info hash does not start again at the next daily reads', async () => {
  const file = { id: 31, movieId: 707, resolution: 2160, releaseGroup: null, edition: null, ...ENGLISH_FILE }
  const movieCase = createMovieCase({ movie: { ...MOVIE, file } })
  await movieCase.runRound(DAY_1)

  movieCase.publish({ provider: 'kinozal', topicNumber: 1, title: KINOZAL_RUSSIAN_1080, infoHash: FIRST_HASH, isHashInRow: false })
  await movieCase.runRound(DAY_2)
  await movieCase.runRound(hoursAfter(DAY_2, 1))
  const failure = { state: 'failed', message: 'Radarr did not import the file.', failedStep: 'import' } as const
  saveJobResult(movieCase.db, loadJobs(movieCase.db)[0]!.id, { ...failure, updatedAt: '2026-10-14T10:00:00+00:00' })
  const DAY_3 = hoursAfter(DAY_2, 24)
  const DAY_4 = hoursAfter(DAY_3, 24)
  for (const at of [DAY_3, hoursAfter(DAY_3, 1), DAY_4, hoursAfter(DAY_4, 1)]) await movieCase.runRound(at)

  expect(movieCase.getJobHashes()).toEqual([FIRST_HASH])
})

/**
 * A followed movie with an English-only file gets a replacement job with known Russian subtitles. The job imports,
 * but Radarr refuses the end of following, so the library still shows the English-only file and the movie is followed.
 */
async function createRefusedEndOfFollowingCase() {
  const file = { id: 31, movieId: 707, resolution: 2160, releaseGroup: null, edition: null, ...ENGLISH_FILE }
  const movieCase = createMovieCase({ movie: { ...MOVIE, file } })
  await movieCase.runRound(DAY_1)
  movieCase.publish({ provider: 'kinozal', topicNumber: 1, title: KINOZAL_RUSSIAN_1080, infoHash: FIRST_HASH })
  await movieCase.runRound(DAY_2)
  await movieCase.runRound(hoursAfter(DAY_2, 1))
  const imported = { state: 'imported', message: 'Imported the movie file.', failedStep: null } as const
  saveJobResult(movieCase.db, loadJobs(movieCase.db)[0]!.id, { ...imported, updatedAt: '2026-10-14T10:00:00+00:00' })
  movieCase.setFlagChangeRefused(true)
  return movieCase
}

test('after an import with known Russian subtitles and a refused end of following, a changed release starts no replacement', async () => {
  const movieCase = await createRefusedEndOfFollowingCase()

  movieCase.publish({ provider: 'kinozal', topicNumber: 1, title: KINOZAL_RUSSIAN_1080, infoHash: SECOND_HASH })
  const DAY_3 = hoursAfter(DAY_2, 24)
  await movieCase.runRound(DAY_3)
  await movieCase.runRound(hoursAfter(DAY_3, 1))

  expect(movieCase.getJobHashes()).toEqual([FIRST_HASH])
  expect(loadCandidates(movieCase.db, MOVIE_707).map((candidate) => candidate.infoHash)).toEqual([SECOND_HASH])
  expect(loadFollowedMovies(movieCase.db).map((following) => following.movieId)).toEqual([707])
})

test('the next round ends the following when Radarr accepts the change again', async () => {
  const movieCase = await createRefusedEndOfFollowingCase()
  await movieCase.runRound(hoursAfter(DAY_2, 2))
  expect(loadFollowedMovies(movieCase.db).map((following) => following.movieId)).toEqual([707])

  movieCase.setFlagChangeRefused(false)
  await movieCase.runRound(hoursAfter(DAY_2, 3))

  expect(loadFollowedMovies(movieCase.db)).toEqual([])
  expect(movieCase.monitoredFlags).toEqual([[707, false]])
  expect(loadJobs(movieCase.db)[0]).toMatchObject({
    state: 'imported',
    message: 'Imported the movie file. Following ended: imported with Russian subtitles.',
  })
})

test('an import with known Russian subtitles before the owner follows the movie again neither ends the new following nor stops a replacement', async () => {
  const movieCase = await createRefusedEndOfFollowingCase()
  movieCase.setFlagChangeRefused(false)
  saveMovieUnfollow(movieCase.db, 707)
  saveMovieFollowing(movieCase.db, 707, '2026-10-15T00:00:00+00:00')
  const DAY_3 = hoursAfter(DAY_2, 24)
  await movieCase.runRound(DAY_3)

  movieCase.publish({ provider: 'kinozal', topicNumber: 2, title: KINOZAL_RUSSIAN_1080, infoHash: SECOND_HASH })
  const DAY_4 = hoursAfter(DAY_3, 24)
  await movieCase.runRound(DAY_4)
  await movieCase.runRound(hoursAfter(DAY_4, 1))

  expect(loadFollowedMovies(movieCase.db).map((following) => following.movieId)).toEqual([707])
  expect(movieCase.monitoredFlags).toEqual([])
  expect(movieCase.getJobHashes()).toEqual([FIRST_HASH, SECOND_HASH])
})

test('without a recycle bin path in Radarr, a new release does not replace a movie file, and the state answer names Radarr', async () => {
  const file = { id: 31, movieId: 707, resolution: 2160, releaseGroup: null, edition: null, ...ENGLISH_FILE }
  const movieCase = createMovieCase({ movie: { ...MOVIE, file }, radarrRecycleBin: '' })
  await movieCase.runRound(DAY_1)

  movieCase.publish({ provider: 'kinozal', topicNumber: 1, title: KINOZAL_RUSSIAN_1080, infoHash: FIRST_HASH })
  await movieCase.runRound(DAY_2)
  await movieCase.runRound(hoursAfter(DAY_2, 1))

  expect(movieCase.getJobHashes()).toEqual([])
  const app = createApp({
    db: movieCase.db,
    services: movieCase.services,
    checkIntervalMinutes: 60,
    releaseSearches: createServiceReleaseSearches(movieCase.db, movieCase.services),
  })
  const answer = (await (await app.request('/api/state')).json()) as StateAnswer
  expect(answer.librariesWithoutRecycleBin).toEqual(['Radarr'])
})

test('a new release with English subtitles only does not replace a movie file with English only', async () => {
  const file = { id: 31, movieId: 707, resolution: 1080, releaseGroup: null, edition: null, ...ENGLISH_FILE }
  const movieCase = createMovieCase({ movie: { ...MOVIE, file } })
  await movieCase.runRound(DAY_1)

  movieCase.publish({ provider: 'rutracker', topicNumber: 1, title: RUTRACKER_ENGLISH_1080, infoHash: FIRST_HASH })
  await movieCase.runRound(DAY_2)
  await movieCase.runRound(hoursAfter(DAY_2, 1))

  expect(movieCase.getJobHashes()).toEqual([])
})

test('a Russian subtitle file in the torrent of a candidate gives the job the level known Russian', async () => {
  const movieCase = createMovieCase()
  await movieCase.runRound(DAY_1)

  const subtitleFile = { name: 'Quiet Orbit 2026 a1a1/Subs/Quiet Orbit 2026.rus.srt', size: 80_000 }
  const files = [...createTorrentFiles(FIRST_HASH), subtitleFile]
  const publication = { provider: 'rutracker', topicNumber: 1, title: RUTRACKER_ENGLISH_1080, infoHash: FIRST_HASH } as const
  // The tracker refuses the torrent during the search, so the candidate keeps the level of its title.
  movieCase.publish({ ...publication, isRefused: true }, files)
  await movieCase.runRound(DAY_2)
  movieCase.publish(publication, files)
  await movieCase.runRound(hoursAfter(DAY_2, 1))

  expect(loadJobs(movieCase.db)).toMatchObject([{ infoHash: FIRST_HASH, subtitleLevel: 'knownRussian' }])
})

test('a row without an info hash downloads one time, and its failed job starts no second job', async () => {
  const movieCase = createMovieCase()
  await movieCase.runRound(DAY_1)

  const publication = { provider: 'kinozal', topicNumber: 1, title: KINOZAL_RUSSIAN_1080, infoHash: FIRST_HASH } as const
  movieCase.publish({ ...publication, isHashInRow: false })
  await movieCase.runRound(DAY_2)
  await movieCase.runRound(hoursAfter(DAY_2, 1))

  expect(movieCase.getJobHashes()).toEqual([FIRST_HASH])
  expect(loadCandidates(movieCase.db, MOVIE_707)).toEqual([])

  const failure = { state: 'failed', message: 'The torrent has the state error.', failedStep: 'download' } as const
  saveJobResult(movieCase.db, loadJobs(movieCase.db)[0]!.id, { ...failure, updatedAt: '2026-10-14T10:00:00+00:00' })
  const DAY_3 = hoursAfter(DAY_2, 24)
  for (const at of [hoursAfter(DAY_2, 2), DAY_3, hoursAfter(DAY_3, 1)]) await movieCase.runRound(at)

  expect(movieCase.getJobHashes()).toEqual([FIRST_HASH])
})

test('a torrent that the tracker refuses does not download again on the same day, and the next release downloads', async () => {
  const movieCase = createMovieCase()
  await movieCase.runRound(DAY_1)

  const refused = { provider: 'kinozal', topicNumber: 1, title: KINOZAL_RUSSIAN_1080, infoHash: FIRST_HASH } as const
  movieCase.publish({ ...refused, seeders: 50, isHashInRow: false, isRefused: true })
  movieCase.publish({ provider: 'kinozal', topicNumber: 2, title: KINOZAL_RUSSIAN_1080, infoHash: SECOND_HASH })
  for (const hours of [0, 1, 2, 3]) await movieCase.runRound(hoursAfter(DAY_2, hours))

  expect(movieCase.getJobHashes()).toEqual([SECOND_HASH])
  expect(movieCase.torrentDownloads).toEqual(['https://kinozal.example/download/1', 'https://kinozal.example/download/2'])
  expect(loadCandidates(movieCase.db, MOVIE_707)).toMatchObject([
    { topicKey: 'kinozal:1', failedGateReason: 'The tracker refused the download of the torrent.' },
  ])
})

test('a refused row without an info hash downloads after the next daily read when the tracker allows the download', async () => {
  const movieCase = createMovieCase()
  await movieCase.runRound(DAY_1)

  const publication = { provider: 'kinozal', topicNumber: 1, title: KINOZAL_RUSSIAN_1080, infoHash: FIRST_HASH } as const
  movieCase.publish({ ...publication, isHashInRow: false, isRefused: true })
  for (const hours of [0, 1]) await movieCase.runRound(hoursAfter(DAY_2, hours))
  movieCase.publish({ ...publication, isHashInRow: false })
  await movieCase.runRound(hoursAfter(DAY_2, 2))

  expect(movieCase.getJobHashes()).toEqual([])
  expect(movieCase.torrentDownloads).toEqual(['https://kinozal.example/download/1'])

  const DAY_3 = hoursAfter(DAY_2, 24)
  for (const hours of [0, 1]) await movieCase.runRound(hoursAfter(DAY_3, hours))

  expect(movieCase.getJobHashes()).toEqual([FIRST_HASH])
})

test('a kinozal row without an info hash is the same release with the same size and a new release with a new size', async () => {
  const movieCase = createMovieCase()
  const publication = { provider: 'kinozal', topicNumber: 1, title: KINOZAL_RUSSIAN_1080, isHashInRow: false } as const
  movieCase.publish({ ...publication, infoHash: FIRST_HASH, size: 4_000_000_000 })
  await movieCase.runRound(DAY_1)
  await movieCase.runRound(DAY_2)
  await movieCase.runRound(hoursAfter(DAY_2, 1))

  expect(movieCase.getJobHashes()).toEqual([])
  expect(loadCandidates(movieCase.db, MOVIE_707)).toMatchObject([
    { topicKey: 'kinozal:1', firstSeenAt: '2026-10-13T08:00:00+00:00', isFromAddSearch: true },
  ])

  const DAY_3 = hoursAfter(DAY_2, 24)
  movieCase.publish({ ...publication, infoHash: SECOND_HASH, size: 4_500_000_000 })
  await movieCase.runRound(DAY_3)

  expect(loadCandidates(movieCase.db, MOVIE_707)).toMatchObject([
    { topicKey: 'kinozal:1', firstSeenAt: '2026-10-15T08:00:00+00:00', isFromAddSearch: false },
  ])

  await movieCase.runRound(hoursAfter(DAY_3, 1))

  expect(movieCase.getJobHashes()).toEqual([SECOND_HASH])
})

test('an announced movie gets no search, and a movie in cinemas gets one search in 24 hours', async () => {
  const movieCase = createMovieCase({ movie: { ...MOVIE, status: 'announced' } })

  await movieCase.runRound(DAY_1)
  expect(movieCase.queries).toEqual([])

  movieCase.setMovie({ status: 'inCinemas' })
  await movieCase.runRound(hoursAfter(DAY_1, 1))
  await movieCase.runRound(hoursAfter(DAY_1, 24))
  const searchedQueries = ['Тихая орбита', 'Quiet Orbit'].flatMap((title) => [`rutracker: ${title}`, `kinozal: ${title}`])
  expect(movieCase.queries.toSorted()).toEqual(searchedQueries.toSorted())

  await movieCase.runRound(hoursAfter(DAY_1, 25))
  expect(movieCase.queries).toHaveLength(searchedQueries.length * 2)
})

const ANIME_MOVIE_ANIDB_ID = 18000
const ANIME_MOVIE_LISTS = buildAnimeLists(
  [
    {
      anidbId: ANIME_MOVIE_ANIDB_ID,
      malId: null,
      tvdbId: null,
      tvdbSeason: null,
      episodeOffset: 0,
      tmdbMovieIds: [MOVIE.tmdbId!],
      imdbIds: [],
    },
  ],
  [],
)

const ANIME_MOVIE_TITLE = '[Lantern] Gekijouban Shizuka na Kidou (1080p)'

/** The nyaa provider of a case. It reads lists and track lists only. */
function createNyaaMovieProvider(reads: Pick<Provider, 'searchById' | 'getTrackList'>): Provider {
  return { name: 'nyaa', capabilities: ['idSearch', 'titleSearch', 'torrentDownload'], searchTitle: failTheCase, getTorrent: failTheCase, ...reads }
}

function createNyaaRow(trackListId: number, title: string): ReleaseRow {
  return {
    provider: 'nyaa',
    title,
    topicUrl: `https://nyaa.si/view/${trackListId}`,
    topicKey: null,
    downloadUrl: `https://nyaa.si/download/${trackListId}.torrent`,
    seeders: 30,
    size: 4_000_000_000,
    category: null,
    forumId: null,
    infoHash: `${trackListId}`.repeat(10).slice(0, 40),
    anidbId: ANIME_MOVIE_ANIDB_ID,
    trackListId,
  }
}

test('each record of the nyaa list by the AniDB id of an anime movie is a candidate that breaks no rule, with any title', async () => {
  const listReads: number[] = []
  const nyaa: Provider = {
    name: 'nyaa',
    capabilities: ['idSearch', 'titleSearch', 'torrentDownload'],
    searchTitle: failTheCase,
    getTorrent: failTheCase,
    searchById: async (anidbId) => {
      listReads.push(anidbId)
      return [
        createNyaaRow(2300001, '[Lantern] Gekijouban Shizuka na Kidou (1080p)'),
        createNyaaRow(2300002, '[Lantern] Quiet Orbit (720p)'),
      ]
    },
    // The index has not read the files of the releases yet.
    getTrackList: async () => null,
  }
  const movieCase = createMovieCase({ nyaa, animeLists: ANIME_MOVIE_LISTS })

  await movieCase.runRound(DAY_1)

  expect(listReads).toEqual([ANIME_MOVIE_ANIDB_ID])
  const candidates = loadCandidates(movieCase.db, MOVIE_707)
  expect(candidates.map((candidate) => candidate.title).toSorted()).toEqual([
    '[Lantern] Gekijouban Shizuka na Kidou (1080p)',
    '[Lantern] Quiet Orbit (720p)',
  ])
  expect(getShownMovieCandidates(candidates, null)).toMatchObject([
    { provider: 'nyaa', brokenRule: null },
    { provider: 'nyaa', brokenRule: null },
  ])
})

test('an announced anime movie gets the nyaa read one time each day and no title search', async () => {
  let listReadCount = 0
  const nyaa = createNyaaMovieProvider({
    searchById: async () => {
      listReadCount += 1
      return []
    },
  })
  const movieCase = createMovieCase({ movie: { ...MOVIE, status: 'announced' }, nyaa, animeLists: ANIME_MOVIE_LISTS })

  for (const hours of [0, 1, 24]) await movieCase.runRound(hoursAfter(DAY_1, hours))

  expect(listReadCount).toBe(2)
  expect(movieCase.queries).toEqual([])
})

test('an anime movie whose AniDB entry has the TMDB ids of more than one movie gets no nyaa read and no nyaa candidates', async () => {
  const sharedLists = buildAnimeLists(
    [{ anidbId: ANIME_MOVIE_ANIDB_ID, malId: null, tvdbId: null, tvdbSeason: null, episodeOffset: 0, tmdbMovieIds: [MOVIE.tmdbId!, 4400001], imdbIds: [] }],
    [],
  )
  for (const tmdbId of [MOVIE.tmdbId!, 4400001]) {
    const listReads: number[] = []
    const nyaa = createNyaaMovieProvider({
      searchById: async (anidbId) => {
        listReads.push(anidbId)
        return [createNyaaRow(2300001, ANIME_MOVIE_TITLE)]
      },
    })
    const movieCase = createMovieCase({ movie: { ...MOVIE, tmdbId, status: 'announced' }, nyaa, animeLists: sharedLists })

    await movieCase.runRound(DAY_1)

    expect(listReads).toEqual([])
    expect(loadCandidates(movieCase.db, MOVIE_707)).toEqual([])
  }
})

test('for an announced anime movie, a nyaa release of a later daily read does not get the mark of the first read', async () => {
  let rows: ReleaseRow[] = []
  const nyaa = createNyaaMovieProvider({
    searchById: async () => rows,
    getTrackList: async () => [{ languageCode: 'eng', isForced: false, name: null }],
  })
  const movieCase = createMovieCase({ movie: { ...MOVIE, status: 'announced' }, nyaa, animeLists: ANIME_MOVIE_LISTS })

  await movieCase.runRound(DAY_1)
  rows = [createNyaaRow(2300001, ANIME_MOVIE_TITLE)]
  await movieCase.runRound(DAY_2)

  expect(loadCandidates(movieCase.db, MOVIE_707)).toMatchObject([{ title: ANIME_MOVIE_TITLE, isFromAddSearch: false }])
})

test('a nyaa release of the first read whose track list read failed never downloads on its own', async () => {
  let isTrackListReadable = false
  const nyaa = createNyaaMovieProvider({
    searchById: async () => [createNyaaRow(2300001, ANIME_MOVIE_TITLE)],
    getTrackList: async () => {
      if (!isTrackListReadable) throw new Error('nyaa.si cannot be reached.')
      return [{ languageCode: 'eng', isForced: false, name: null }]
    },
  })
  const movieCase = createMovieCase({ nyaa, animeLists: ANIME_MOVIE_LISTS })

  await movieCase.runRound(DAY_1)
  isTrackListReadable = true
  await movieCase.runRound(DAY_2)
  await movieCase.runRound(hoursAfter(DAY_2, 1))

  expect(movieCase.getJobHashes()).toEqual([])
  expect(loadCandidates(movieCase.db, MOVIE_707)).toMatchObject([
    { title: ANIME_MOVIE_TITLE, isFromAddSearch: true, facts: { subtitleLevel: { value: 'englishOnly' } } },
  ])
})

test('a first read whose nyaa read failed is not done, so the next read marks its releases', async () => {
  let isListReadable = false
  const nyaa = createNyaaMovieProvider({
    searchById: async () => {
      if (!isListReadable) throw new Error('nyaa.si cannot be reached.')
      return [createNyaaRow(2300001, ANIME_MOVIE_TITLE)]
    },
    getTrackList: async () => [{ languageCode: 'eng', isForced: false, name: null }],
  })
  const movieCase = createMovieCase({ nyaa, animeLists: ANIME_MOVIE_LISTS })

  await movieCase.runRound(DAY_1)

  expect(loadFollowedMovies(movieCase.db)[0]!.isFirstReadDone).toBe(false)

  isListReadable = true
  await movieCase.runRound(DAY_2)
  await movieCase.runRound(hoursAfter(DAY_2, 1))

  expect(movieCase.getJobHashes()).toEqual([])
  expect(loadCandidates(movieCase.db, MOVIE_707)).toMatchObject([{ title: ANIME_MOVIE_TITLE, isFromAddSearch: true }])
  expect(loadFollowedMovies(movieCase.db)[0]!.isFirstReadDone).toBe(true)
})
