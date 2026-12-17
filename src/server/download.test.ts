import { expect, test } from 'bun:test'
import type { Episode } from '../shared/episodes'
import { createEpisode, createLongSeries, createTwoSeasons } from '../shared/episodes.fixture'
import { loadJobs, loadSources } from './db'
import { openTestDatabase, readStoredCodes } from './db.fixture'
import {
  buildNewSource,
  downloadRequestSchema,
  getConfirmedMapping,
  getJobFiles,
  getResolvedFiles,
  getSourceMappingUpdate,
  startMovieJob,
  startRequestedJob,
} from './download'
import type { DownloadRequest } from './download'
import { OwnerError } from './errors'
import { runImport, runMovieImport } from './import'
import type { ImportCheckAnswer } from './import'
import { UPGRADE_REJECTIONS } from './import-rejections.fixture'
import { createJob } from './jobs.fixture'
import { runWithKeptPreview } from './preview'
import type { KeptPreview } from './preview'
import type { Movie, MovieFile } from './radarr'
import type { Source, StoredCode } from './schema'
import { createInventedQbittorrent, createServices, getPriorities, toNewEntryFiles } from './services.fixture'
import type { GivenServices, InventedEntry } from './services.fixture'
import { createSource } from './sources.fixture'
import type { TorrentFile } from './torrent'

const INFO_HASH = 'c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00'
const FOLDER = 'Moonlit Harbor S02 1080p'
const FILE_03 = `${FOLDER}/Moonlit Harbor - 03.mkv`
const FILE_04 = `${FOLDER}/Moonlit Harbor - 04.mkv`
const FILE_05 = `${FOLDER}/Moonlit Harbor - 05.mkv`
const SUBTITLE_03 = `${FOLDER}/Moonlit Harbor - 03.rus.ass`
const TORRENT_FILES = [FILE_03, FILE_04, FILE_05, SUBTITLE_03].map((name) => ({ name, size: 700 }))

/** Two seasons of 12 episodes each. The id of an episode is its season number times 1000 plus its episode number. */
const EPISODES = createTwoSeasons()

type RequestFile = DownloadRequest['files'][number]

/** A linked file with a tick, as the preview linked it. */
function select(path: string, code: string): RequestFile {
  return { path, code, isSelected: true, isMadeByHand: false }
}

/** A linked file without a tick, as the preview linked it. */
function link(path: string, code: string): RequestFile {
  return { path, code, isSelected: false, isMadeByHand: false }
}

/** The files that a request with the follow flag off downloads. */
function getFilesToDownload(files: RequestFile[], episodes = EPISODES) {
  return getJobFiles(getResolvedFiles({ files, isFollowOn: false }, TORRENT_FILES, episodes))
}

/** The error text of the refusal, or nothing for a request that is accepted. */
function getRefusal(files: RequestFile[], isFollowOn = false): string | null {
  try {
    getResolvedFiles({ files, isFollowOn }, TORRENT_FILES, EPISODES)
    return null
  } catch (error) {
    if (!(error instanceof OwnerError)) throw error
    return error.message
  }
}

function refuse(problems: string): string {
  return `The download did not start. ${problems} Correct the mapping, then confirm it again.`
}

test('every code is resolved against the episode list, and the job gets the codes in their standard form', () => {
  expect(getFilesToDownload([select(FILE_03, 's2e3'), select(FILE_04, 'S2E4-5')])).toEqual([
    { name: FILE_03, code: 'S02E03', episodeIds: [2003] },
    { name: FILE_04, code: 'S02E04-E05', episodeIds: [2004, 2005] },
  ])
})

test('the job gets only the selected files, and a linked file without a tick is still checked', () => {
  expect(getFilesToDownload([select(FILE_03, 'S02E03'), link(FILE_04, 'S02E04')])).toEqual([
    { name: FILE_03, code: 'S02E03', episodeIds: [2003] },
  ])
  expect(getRefusal([select(FILE_03, 'S02E03'), link(FILE_04, 'S02E13')])).toBe(
    refuse('Moonlit Harbor - 04.mkv has the code "S02E13", which names an episode that Sonarr does not have.'),
  )
})

test('a code that names an episode that the series does not have is refused with the file and the code', () => {
  expect(getRefusal([select(FILE_03, 'S02E12-E14')])).toBe(
    refuse('Moonlit Harbor - 03.mkv has the code "S02E12-E14", which names an episode that Sonarr does not have.'),
  )
})

test('a code across a season end is accepted', () => {
  // Season 1 of this series has 20 episodes.
  const files = getFilesToDownload([select(FILE_03, 'S01E20-S02E01')], createLongSeries())

  expect(files).toEqual([{ name: FILE_03, code: 'S01E20-S02E01', episodeIds: [1020, 2001] }])
})

test.each([
  ['Episode 3', 'which is no episode code'],
  ['S02E05-E03', 'whose last episode does not come after its first episode'],
])('the code %p is refused', (code, cause) => {
  expect(getRefusal([select(FILE_03, code)])).toBe(refuse(`Moonlit Harbor - 03.mkv has the code "${code}", ${cause}.`))
})

const REMOVED_LINK_OF_04: RequestFile = { path: FILE_04, code: '', isSelected: false, isMadeByHand: true }

test('a file with an empty code and the flag made by hand is accepted and gives the job no episode', () => {
  const resolvedFiles = getResolvedFiles(
    { files: [select(FILE_03, 'S02E03'), REMOVED_LINK_OF_04], isFollowOn: false },
    TORRENT_FILES,
    EPISODES,
  )

  expect(resolvedFiles[1]).toEqual({ path: FILE_04, code: '', episodes: [], isSelected: false, isMadeByHand: true })
  expect(getJobFiles(resolvedFiles)).toEqual([{ name: FILE_03, code: 'S02E03', episodeIds: [2003] }])
})

test('a file with an empty code that is selected is refused, and the text names the file', () => {
  expect(getRefusal([select(FILE_03, 'S02E03'), { ...REMOVED_LINK_OF_04, isSelected: true }])).toBe(
    refuse('Moonlit Harbor - 04.mkv is selected and has no episode code.'),
  )
})

test('a file with an empty code and without the flag made by hand is refused, and the text names the file', () => {
  expect(getRefusal([select(FILE_03, 'S02E03'), { ...REMOVED_LINK_OF_04, isMadeByHand: false }])).toBe(
    refuse('Moonlit Harbor - 04.mkv has no episode code, and its link was not removed by hand.'),
  )
})

test('two selected files with the same episode are a conflict, and the text names both files', () => {
  expect(getRefusal([select(FILE_03, 'S02E03'), select(FILE_04, 's2e3')])).toBe(
    refuse('S02E03 has 2 selected files: Moonlit Harbor - 03.mkv, Moonlit Harbor - 04.mkv.'),
  )
})

test('two ranges that overlap in one episode are a conflict for that episode', () => {
  expect(getRefusal([select(FILE_03, 'S02E03-E04'), select(FILE_04, 'S02E04-E05')])).toBe(
    refuse('S02E04 has 2 selected files: Moonlit Harbor - 03.mkv, Moonlit Harbor - 04.mkv.'),
  )
})

test('two files with the same episode are no conflict when only one of them is selected', () => {
  expect(getRefusal([select(FILE_03, 'S02E03'), link(FILE_04, 'S02E03')])).toBeNull()
})

test('one error text names every file with a bad code and every conflict', () => {
  const files = [
    select(FILE_03, 'S02E10'),
    select(FILE_04, 'S02E10'),
    select(FILE_05, 'S02E13'),
    select(SUBTITLE_03, 'S02E03'),
    select(`${FOLDER}/Moonlit Harbor - 99.mkv`, 'S02E09'),
  ]

  expect(getRefusal(files)).toBe(
    refuse(
      [
        'Moonlit Harbor - 05.mkv has the code "S02E13", which names an episode that Sonarr does not have.',
        'Moonlit Harbor - 03.rus.ass is not a video file.',
        `The torrent has no file ${FOLDER}/Moonlit Harbor - 99.mkv.`,
        'S02E10 has 2 selected files: Moonlit Harbor - 03.mkv, Moonlit Harbor - 04.mkv.',
      ].join(' '),
    ),
  )
})

test('a listed file that is not a video is refused, and the text names it by its file name', () => {
  expect(getRefusal([select(SUBTITLE_03, 'S02E03')])).toBe(refuse('Moonlit Harbor - 03.rus.ass is not a video file.'))
})

test('a file that the torrent does not contain is refused', () => {
  expect(getRefusal([select('Another release/Moonlit Harbor - 03.mkv', 'S02E03')])).toBe(
    refuse('The torrent has no file Another release/Moonlit Harbor - 03.mkv.'),
  )
})

test.each([
  ['with two different codes', 'S02E04'],
  ['with the same code', 'S02E03'],
])('a request that lists one file two times %s is refused with one sentence for the file', (_description, code) => {
  expect(getRefusal([select(FILE_03, 'S02E03'), select(FILE_03, code), select(FILE_05, 'S02E05')])).toBe(
    refuse('The request lists Moonlit Harbor - 03.mkv more than one time.'),
  )
})

const FILE_LISTS_WITHOUT_A_TICK: [string, RequestFile[]][] = [
  ['an empty file list', []],
  ['files without a tick', [link(FILE_03, 'S02E03')]],
]

test.each(FILE_LISTS_WITHOUT_A_TICK)(
  'a request with %s and the follow flag off is refused with the advice to select a file',
  (_description, files) => {
    expect(getRefusal(files)).toBe('Select at least one file to download.')
  },
)

test.each(FILE_LISTS_WITHOUT_A_TICK)(
  'a request with %s and the follow flag on is accepted and gives the job no file',
  (_description, files) => {
    expect(getJobFiles(getResolvedFiles({ files, isFollowOn: true }, TORRENT_FILES, EPISODES))).toEqual([])
  },
)

test('with the follow flag on a bad code and a conflict are still refused', () => {
  expect(getRefusal([link(FILE_03, 'S02E13')], true)).toBe(
    refuse('Moonlit Harbor - 03.mkv has the code "S02E13", which names an episode that Sonarr does not have.'),
  )
  expect(getRefusal([select(FILE_03, 'S02E03'), select(FILE_04, 'S02E03')], true)).toBe(
    refuse('S02E03 has 2 selected files: Moonlit Harbor - 03.mkv, Moonlit Harbor - 04.mkv.'),
  )
})

const REQUEST: DownloadRequest = {
  seriesId: 101,
  infoHash: INFO_HASH,
  numbering: { kind: 'season', seasonNumber: 2, isChosenByOwner: false },
  isFollowOn: false,
  isNumberingUsed: true,
  files: [select(FILE_03, 'S02E03')],
}

test('a download request names the series, the info hash, the numbering, both flags and the files', () => {
  expect(downloadRequestSchema.parse(REQUEST)).toEqual(REQUEST)
  const startEpisode = { seasonNumber: 1, episodeNumber: 1 }
  const absoluteNumbering = { kind: 'absolute', startEpisode, isChosenByOwner: true }
  expect(downloadRequestSchema.safeParse({ ...REQUEST, numbering: absoluteNumbering }).success).toBe(true)
})

test('a download request can turn on the follow flag and can list a link that the owner removed', () => {
  const request = { ...REQUEST, isFollowOn: true, files: [REMOVED_LINK_OF_04] }

  expect(downloadRequestSchema.parse(request)).toEqual(request)
  expect(downloadRequestSchema.parse({ ...request, files: [] }).files).toEqual([])
})

test.each([
  ['the numbering Automatic', { numbering: { kind: 'automatic' } }],
  ['a numbering without its flag', { numbering: { kind: 'season', seasonNumber: 2 } }],
  ['Absolute numbers without a start episode', { numbering: { kind: 'absolute', isChosenByOwner: true } }],
  ['a series id that is no whole number', { seriesId: '101' }],
  ['an info hash in upper case', { infoHash: INFO_HASH.toUpperCase() }],
  ['no flag for the numbering', { isNumberingUsed: undefined }],
  ['no follow flag', { isFollowOn: undefined }],
  ['a file without a selected flag', { files: [{ path: FILE_03, code: 'S02E03', isMadeByHand: false }] }],
  ['a file without the flag made by hand', { files: [{ path: FILE_03, code: 'S02E03', isSelected: true }] }],
  ['no file list', { files: undefined }],
])('a download request with %s fails validation', (_description, fields) => {
  expect(downloadRequestSchema.safeParse({ ...REQUEST, ...fields }).success).toBe(false)
})

const KEPT_PREVIEW: KeptPreview = {
  torrentBytes: new Uint8Array([100, 101]),
  files: TORRENT_FILES,
  releaseName: FOLDER,
  topicUrl: null,
  downloadUrl: null,
  anidbId: null,
}

test('a download for an info hash without a kept preview is refused, and nothing runs for it', async () => {
  const failTheCase = () => Promise.reject(new Error('The case does not expect a download.'))

  const error = await runWithKeptPreview(new Map(), INFO_HASH, failTheCase).catch((reason: unknown) => reason)

  expect(error).toEqual(
    new OwnerError('The service no longer holds the preview of this torrent. Preview the torrent again.'),
  )
})

test('a download that succeeded drops the kept preview of its info hash and keeps the other previews', async () => {
  const otherInfoHash = '0123456789abcdef0123456789abcdef01234567'
  const keptPreviews = new Map([
    [INFO_HASH, KEPT_PREVIEW],
    [otherInfoHash, KEPT_PREVIEW],
  ])

  const result = await runWithKeptPreview(keptPreviews, INFO_HASH, (kept) => Promise.resolve(kept.releaseName))

  expect(result).toBe(FOLDER)
  expect([...keptPreviews.keys()]).toEqual([otherInfoHash])
})

test('a download that failed keeps the kept preview, so the owner can repeat it without a new preview', async () => {
  const keptPreviews = new Map([[INFO_HASH, KEPT_PREVIEW]])
  const failure = new OwnerError('qBittorrent did not add the torrent. Check the qBittorrent log.')

  const error = await runWithKeptPreview(keptPreviews, INFO_HASH, () => Promise.reject(failure)).catch(
    (reason: unknown) => reason,
  )

  expect(error).toBe(failure)
  expect(keptPreviews.get(INFO_HASH)).toBe(KEPT_PREVIEW)
  expect(await runWithKeptPreview(keptPreviews, INFO_HASH, () => Promise.resolve('started'))).toBe('started')
})

/**
 * The services of the start of a download. Sonarr has the fixture 'two seasons' and the series 101 and 202, and it
 * reads no release name. qBittorrent is the invented qBittorrent, which knows the files of the torrent of the case.
 */
function createDownloadServices(
  given: GivenServices & { torrentFiles?: TorrentFile[]; entries?: Map<string, InventedEntry> } = {},
) {
  const { torrentFiles = TORRENT_FILES, entries, ...givenServices } = given
  const qbittorrent = createInventedQbittorrent({ [INFO_HASH]: torrentFiles }, entries)
  const { services, logEntries } = createServices({
    ...givenServices,
    sonarr: {
      getEpisodes: () => Promise.resolve(EPISODES),
      getTitles: () => Promise.resolve(['Moonlit Harbor']),
      parse: () => Promise.resolve(null),
      getSeries: () =>
        Promise.resolve([
          { id: 101, title: 'Moonlit Harbor' },
          { id: 202, title: 'Paper Lanterns' },
        ]),
      updateSeries: () => Promise.resolve(),
      ...givenServices.sonarr,
    },
    qbittorrent: { ...qbittorrent.client, ...givenServices.qbittorrent },
  })
  const logLines = () => logEntries.map((entry) => entry.message)
  return { services, logLines, qbittorrentEntries: qbittorrent.entries }
}

/** The selected video, its subtitle file and nothing else download. */
const PRIORITIES_FOR_FILE_03 = { [FILE_03]: 1, [FILE_04]: 0, [FILE_05]: 0, [SUBTITLE_03]: 1 }

test('a good request starts its files in qBittorrent, stores the job, writes the log line and answers', async () => {
  const db = openTestDatabase()
  const keptPreviews = new Map([[INFO_HASH, KEPT_PREVIEW]])
  const { services, logLines, qbittorrentEntries } = createDownloadServices()
  const request = { ...REQUEST, files: [select(FILE_03, 's2e3'), link(FILE_04, 'S02E04')] }

  const answer = await startRequestedJob(db, services, request, keptPreviews, 'owner')

  expect(answer).toEqual({ jobId: 1, seriesId: 101, sourceId: null, following: 'notFollowed' })
  expect(loadSources(db)).toEqual([])
  expect(getPriorities(qbittorrentEntries.get(INFO_HASH))).toEqual(PRIORITIES_FOR_FILE_03)
  expect(qbittorrentEntries.get(INFO_HASH)?.isStarted).toBe(true)
  expect(loadJobs(db)).toEqual([
    {
      id: 1,
      infoHash: INFO_HASH,
      seriesId: 101,
      name: 'Moonlit Harbor S02 1080p',
      // The torrent holds three videos, so the release type is 'multiEpisode' also for a job with one file.
      files:
        '[{"name":"Moonlit Harbor S02 1080p/Moonlit Harbor - 03.mkv","code":"S02E03","episode_ids":[2003],"release_type":"multiEpisode"}]',
      state: 'downloading',
      message: null,
      sourceId: null,
      siteName: null,
      failedStep: null,
      movieId: null,
      origin: 'owner',
      isReplacement: false,
      isRetriedByOwner: false,
      importedEpisodeIds: null,
      subtitleLevel: null,
      createdAt: '2026-10-13T08:00:00+00:00',
      updatedAt: '2026-10-13T08:00:00+00:00',
    },
  ])
  expect(logLines()).toEqual(['Job 1 downloads S02E03 from Moonlit Harbor S02 1080p.'])
  expect(keptPreviews.has(INFO_HASH)).toBe(false)
})

/** An answer of an import check that says that the new file is not an upgrade of the library file. */
function rejectAsNoUpgrade(reason: string): ImportCheckAnswer {
  return {
    quality: { quality: { id: 3, name: 'WEBDL-1080p' } },
    languages: [{ id: 11, name: 'Russian' }],
    rejections: [{ reason }],
  }
}

test('the job of an episode that the owner replaces is a replacement, and its import keeps the file that is no upgrade', async () => {
  const db = openTestDatabase()
  const episodeWithFile = createEpisode(2, 3, { hasFile: true, episodeFileId: 50 })
  const episodes = EPISODES.map((episode) => (episode.id === episodeWithFile.id ? episodeWithFile : episode))
  const { services } = createDownloadServices({ sonarr: { getEpisodes: () => Promise.resolve(episodes) } })

  await startRequestedJob(db, services, REQUEST, new Map([[INFO_HASH, KEPT_PREVIEW]]), 'owner')

  const [job] = loadJobs(db)
  expect(job).toMatchObject({ seriesId: 101, isReplacement: true })
  // Sonarr does not run in tests, so the calls give the answers of a rejected upgrade and a completed import.
  const result = await runImport({ ...job!, seriesId: 101 }, '/downloads/ongoarr', {
    sendImportCheck: () => Promise.resolve(rejectAsNoUpgrade(UPGRADE_REJECTIONS.sonarr[0])),
    runCommand: () => {
      episodeWithFile.episodeFileId = 51
      return Promise.resolve({ id: 7, status: 'completed' })
    },
    getEpisodesByIds: () => Promise.resolve([{ ...episodeWithFile }]),
  })
  expect(result).toEqual({ state: 'imported', message: 'Imported S02E03.', importedEpisodeIds: [2003] })
})

const MOVIE_FOLDER = 'Quiet Orbit 2026 1080p'
const MOVIE_VIDEO = `${MOVIE_FOLDER}/Quiet Orbit 2026 1080p.mkv`
const MOVIE_FILE: MovieFile = {
  id: 31,
  movieId: 707,
  resolution: 1080,
  subtitleLanguages: ['English'],
  releaseGroup: null,
  edition: null,
  sceneName: null,
}
const MOVIE_WITH_FILE: Movie = {
  id: 707,
  title: 'Quiet Orbit',
  tmdbId: 9001,
  imdbId: null,
  year: 2026,
  status: 'released',
  isMonitored: true,
  file: MOVIE_FILE,
  alternateTitles: [],
  overview: null,
  addedAt: null,
  digitalRelease: null,
}

test('the job of a movie that the owner replaces is a replacement, and its import keeps the file that is no upgrade', async () => {
  const db = openTestDatabase()
  const torrentFiles = [{ name: MOVIE_VIDEO, size: 700 }]
  const { services } = createDownloadServices({ torrentFiles, radarr: { getMovie: () => Promise.resolve(MOVIE_WITH_FILE) } })
  const keptPreviews = new Map([[INFO_HASH, { ...KEPT_PREVIEW, files: torrentFiles, releaseName: MOVIE_FOLDER }]])

  await startMovieJob(db, services, services.radarr!, { movieId: 707, infoHash: INFO_HASH, paths: [MOVIE_VIDEO] }, keptPreviews, 'owner')

  const [job] = loadJobs(db)
  expect(job).toMatchObject({ movieId: 707, isReplacement: true })
  // Radarr does not run in tests, so the calls give the answers of a rejected upgrade and a completed import.
  const filesInOrder = [MOVIE_FILE, { ...MOVIE_FILE, id: 32 }]
  const result = await runMovieImport({ ...job!, movieId: 707 }, '/downloads/ongoarr', {
    sendImportCheck: () => Promise.resolve(rejectAsNoUpgrade(UPGRADE_REJECTIONS.radarr[0])),
    runCommand: () => Promise.resolve({ id: 8, status: 'completed' }),
    getMovieFile: () => Promise.resolve(filesInOrder.shift()!),
  })
  expect(result).toEqual({ state: 'imported', message: 'Imported the movie file.', importedEpisodeIds: null })
})

const ONE_VIDEO = [FILE_03, SUBTITLE_03].map((name) => ({ name, size: 700 }))

test.each([
  ['one video', ONE_VIDEO, 'singleEpisode'],
  ['several videos', TORRENT_FILES, 'multiEpisode'],
] as const)('a torrent with %s gives the files of the job the release type %p', async (_text, files, releaseType) => {
  const db = openTestDatabase()
  const keptPreviews = new Map([[INFO_HASH, { ...KEPT_PREVIEW, files }]])
  const parsedNames: string[] = []
  const { services } = createDownloadServices({
    torrentFiles: [...files],
    sonarr: {
      parse: (title) => {
        parsedNames.push(title)
        return Promise.resolve(null)
      },
    },
  })

  await startRequestedJob(db, services, REQUEST, keptPreviews, 'owner')

  expect(loadJobs(db).map((job) => job.files)).toEqual([
    `[{"name":"Moonlit Harbor S02 1080p/Moonlit Harbor - 03.mkv","code":"S02E03","episode_ids":[2003],"release_type":"${releaseType}"}]`,
  ])
  expect(parsedNames).not.toContain(KEPT_PREVIEW.releaseName)
})

test('a refused request reaches neither qBittorrent nor the jobs table, and the kept preview stays', async () => {
  const db = openTestDatabase()
  const keptPreviews = new Map([[INFO_HASH, KEPT_PREVIEW]])
  const { services, logLines, qbittorrentEntries } = createDownloadServices()
  const request = { ...REQUEST, files: [select(FILE_03, 'S02E13')] }

  const error = await startRequestedJob(db, services, request, keptPreviews, 'owner').catch((reason: unknown) => reason)

  expect(error).toEqual(
    new OwnerError(
      refuse('Moonlit Harbor - 03.mkv has the code "S02E13", which names an episode that Sonarr does not have.'),
    ),
  )
  expect(qbittorrentEntries.size).toBe(0)
  expect(loadJobs(db)).toEqual([])
  expect(logLines()).toEqual([])
  expect(keptPreviews.get(INFO_HASH)).toBe(KEPT_PREVIEW)
})

const START_FAILURE = new OwnerError('qBittorrent did not add the torrent. Check the qBittorrent log.')
const FAILED_START: GivenServices = { qbittorrent: { startWantedFiles: () => Promise.reject(START_FAILURE) } }

test('a start that fails in qBittorrent stores no job, and the kept preview stays', async () => {
  const db = openTestDatabase()
  const keptPreviews = new Map([[INFO_HASH, KEPT_PREVIEW]])
  const { services, logLines } = createDownloadServices(FAILED_START)

  const error = await startRequestedJob(db, services, REQUEST, keptPreviews, 'owner').catch((reason: unknown) => reason)

  expect(error).toBe(START_FAILURE)
  expect(loadJobs(db)).toEqual([])
  expect(logLines()).toEqual([])
  expect(keptPreviews.get(INFO_HASH)).toBe(KEPT_PREVIEW)
})

test('a file whose episode a running job covers is accepted, and a job of the torrent keeps its files', async () => {
  const fileOfRunningJob = { name: FILE_05, code: 'S02E05', episode_ids: [2005] }
  const runningJobs = [
    createJob({ id: 7, state: 'downloading', infoHash: INFO_HASH, files: JSON.stringify([fileOfRunningJob]) }),
    // A job of another torrent covers episode 3.
    createJob({ id: 8, state: 'downloading', episodeIds: [2003] }),
  ]
  const db = openTestDatabase({ jobs: runningJobs })
  // qBittorrent downloads only the file of job 7, and no file has data yet.
  const entryFiles = toNewEntryFiles(TORRENT_FILES).map((file) => ({
    ...file,
    priority: file.name === FILE_05 ? 1 : 0,
  }))
  const entries = new Map([[INFO_HASH, { files: entryFiles, isStarted: true }]])
  const keptPreviews = new Map([[INFO_HASH, KEPT_PREVIEW]])
  const { services, qbittorrentEntries } = createDownloadServices({ entries })
  const request = { ...REQUEST, files: [select(FILE_03, 'S02E03'), select(FILE_04, 'S02E04')] }

  const answer = await startRequestedJob(db, services, request, keptPreviews, 'owner')

  expect(answer.jobId).toBe(9)
  expect(loadJobs(db).map((job) => [job.id, job.state])).toEqual([
    [7, 'downloading'],
    [8, 'downloading'],
    [9, 'downloading'],
  ])
  expect(getPriorities(qbittorrentEntries.get(INFO_HASH))).toEqual({
    [FILE_03]: 1,
    [FILE_04]: 1,
    [FILE_05]: 1,
    [SUBTITLE_03]: 1,
  })
})

const TOPIC_URL = 'https://exampletracker.org/forum/viewtopic.php?t=640002'
const JACKETT_LINK = 'http://jackett:9117/dl/exampletracker/?jackett_apikey=invented-jackett-key&path=aW52ZW50ZWQ'
const KEPT_TOPIC_PREVIEW: KeptPreview = { ...KEPT_PREVIEW, topicUrl: TOPIC_URL, downloadUrl: JACKETT_LINK }
const FOLLOW_REQUEST: DownloadRequest = { ...REQUEST, isFollowOn: true }
const STORED_TIME = '2026-10-13T08:00:00+00:00'
/** The series 101 of the requests is followed and has no sources. */
const FOLLOWING_OF_101 = { followedSeriesIds: [101] }

test('a follow request starts its job and stores the new source with its codes and the job', async () => {
  const db = openTestDatabase(FOLLOWING_OF_101)
  const keptPreviews = new Map([[INFO_HASH, KEPT_TOPIC_PREVIEW]])
  const { services, logLines, qbittorrentEntries } = createDownloadServices()
  const request = { ...FOLLOW_REQUEST, files: [select(FILE_03, 'S02E03'), link(FILE_04, 'S02E04-E05')] }

  const answer = await startRequestedJob(db, services, request, keptPreviews, 'owner')

  expect(answer).toEqual({ jobId: 1, seriesId: 101, sourceId: 1, following: 'sourceAdded' })
  expect(getPriorities(qbittorrentEntries.get(INFO_HASH))).toEqual(PRIORITIES_FOR_FILE_03)
  expect(loadSources(db)).toEqual([
    {
      id: 1,
      seriesId: 101,
      topicUrl: TOPIC_URL,
      topicKey: 'exampletracker:640002',
      downloadUrl: JACKETT_LINK,
      name: 'Moonlit Harbor S02 1080p',
      infoHash: INFO_HASH,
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
      // File 05 is a video of the torrent that the request does not list.
      acceptedUnmappedPaths: ['Moonlit Harbor - 05.mkv'],
      linksMadeByHand: [],
      anidbId: null,
      // No check has run for the new source, so it has no check time.
      checkedAt: null,
      changedAt: STORED_TIME,
      error: null,
      createdAt: STORED_TIME,
      provider: null,
      forumId: null,
      subtitleLevel: null,
      isAddedByService: false,
      addedReason: null,
    },
  ])
  // The source stores the codes of both linked files, and the job holds only the selected file.
  expect(readStoredCodes(db).map((code) => [code.sourceId, code.seasonNumber, code.episodeNumber])).toEqual([
    [1, 2, 3],
    [1, 2, 4],
    [1, 2, 5],
  ])
  const jobs = loadJobs(db)
  expect(jobs).toHaveLength(1)
  expect(jobs[0]).toMatchObject({ id: 1, sourceId: 1, siteName: 'exampletracker', state: 'downloading' })
  expect(jobs[0]!.files).toContain('"code":"S02E03"')
  expect(jobs[0]!.files).not.toContain('S02E04')
  expect(logLines()).toEqual([
    'Source 1 follows Moonlit Harbor S02 1080p for the series 101.',
    'Job 1 downloads S02E03 from Moonlit Harbor S02 1080p.',
  ])
  expect(keptPreviews.has(INFO_HASH)).toBe(false)
})

test('each code of a source that was just stored gets the time of storing, the flag and no failed mark', async () => {
  const db = openTestDatabase(FOLLOWING_OF_101)
  const { services } = createDownloadServices()

  await startRequestedJob(db, services, FOLLOW_REQUEST, new Map([[INFO_HASH, KEPT_TOPIC_PREVIEW]]), 'owner')

  const flags = { isSeenWhenStored: true, isFailed: false }
  expect(readStoredCodes(db)).toEqual([
    { sourceId: 1, seasonNumber: 2, episodeNumber: 3, firstSeenAt: STORED_TIME, ...flags },
  ])
})

test.each(FILE_LISTS_WITHOUT_A_TICK)(
  'a request with %s and the follow flag on stores the source and starts no job',
  async (_description, files) => {
    const db = openTestDatabase(FOLLOWING_OF_101)
    const keptPreviews = new Map([[INFO_HASH, KEPT_TOPIC_PREVIEW]])
    const { services, logLines, qbittorrentEntries } = createDownloadServices()

    const answer = await startRequestedJob(db, services, { ...FOLLOW_REQUEST, files }, keptPreviews, 'owner')

    expect(answer).toEqual({ jobId: null, seriesId: 101, sourceId: 1, following: 'sourceAdded' })
    expect(loadSources(db).map((source) => source.topicKey)).toEqual(['exampletracker:640002'])
    expect(loadJobs(db)).toEqual([])
    expect(qbittorrentEntries.size).toBe(0)
    expect(logLines()).toEqual(['Source 1 follows Moonlit Harbor S02 1080p for the series 101.'])
    // A request that succeeded drops the kept preview, also without a job.
    expect(keptPreviews.has(INFO_HASH)).toBe(false)
  },
)

/** The error of a follow request on a database with the given sources. The request must store nothing. */
async function getErrorOfFollowRequest(
  kept: KeptPreview,
  sources: Source[] = [],
  given: GivenServices = {},
  request: DownloadRequest = FOLLOW_REQUEST,
): Promise<unknown> {
  const db = openTestDatabase({ sources, followedSeriesIds: [...new Set([101, ...sources.map((item) => item.seriesId)])] })
  const keptPreviews = new Map([[INFO_HASH, kept]])
  const { services, qbittorrentEntries } = createDownloadServices(given)
  const error = await startRequestedJob(db, services, request, keptPreviews, 'owner').catch((reason: unknown) => reason)
  expect(keptPreviews.get(INFO_HASH)).toBe(kept)
  expect(loadSources(db)).toEqual(sources)
  expect(loadJobs(db)).toEqual([])
  expect(qbittorrentEntries.size).toBe(0)
  return error
}

test('a torrent without a topic key and without a download link is refused before anything is stored', async () => {
  const text =
    'The service cannot check this torrent for new episodes, because it has no topic link and no download link. ' +
    'Turn off "Add as a source", then confirm the mapping again.'

  expect(await getErrorOfFollowRequest(KEPT_PREVIEW)).toEqual(new OwnerError(text))
  // A magnet link gives no download link, and this topic link gives no topic key.
  const withoutTopicId = { ...KEPT_PREVIEW, topicUrl: 'https://exampletracker.org/forum/index.php' }
  expect(await getErrorOfFollowRequest(withoutTopicId)).toEqual(new OwnerError(text))
})

const FILE_LINK = 'https://files.example/moonlit-harbor.torrent'

test.each([
  ['a source of the chosen series', KEPT_TOPIC_PREVIEW, { seriesId: 101 }, 'Moonlit Harbor'],
  ['a source of another followed series', KEPT_TOPIC_PREVIEW, { seriesId: 202 }, 'Paper Lanterns'],
  ['a source of a series that Sonarr no longer has', KEPT_TOPIC_PREVIEW, { seriesId: 909 }, 'Unknown series'],
  [
    'a source on another domain',
    { ...KEPT_TOPIC_PREVIEW, topicUrl: 'https://exampletracker.net/forum/viewtopic.php?t=640002' },
    { seriesId: 202 },
    'Paper Lanterns',
  ],
  [
    'a source by its equal download link',
    { ...KEPT_PREVIEW, downloadUrl: FILE_LINK },
    { seriesId: 202, topicUrl: null, topicKey: null, downloadUrl: FILE_LINK },
    'Paper Lanterns',
  ],
  [
    'a source of the chosen series by its equal info hash, also when the download links differ',
    { ...KEPT_PREVIEW, downloadUrl: FILE_LINK },
    {
      seriesId: 101,
      topicUrl: null,
      topicKey: null,
      downloadUrl: 'https://files.example/other.torrent',
      infoHash: INFO_HASH,
    },
    'Moonlit Harbor',
  ],
])('a topic that is already %s is refused with the title of that series', async (_description, kept, fields, title) => {
  const source = createSource({ topicUrl: TOPIC_URL, topicKey: 'exampletracker:640002', ...fields })

  const error = await getErrorOfFollowRequest(kept, [source])

  expect(error).toEqual(
    new OwnerError(`This topic is already a source of ${title}. Turn off "Add as a source" to download from it.`),
  )
})

test('a source of another series with the same info hash does not refuse a follow request', async () => {
  const sourceOfAnotherSeries = createSource({ seriesId: 202, topicUrl: null, topicKey: null, infoHash: INFO_HASH })
  const db = openTestDatabase({ sources: [sourceOfAnotherSeries], followedSeriesIds: [101, 202] })
  const { services } = createDownloadServices()

  const answer = await startRequestedJob(db, services, FOLLOW_REQUEST, new Map([[INFO_HASH, KEPT_TOPIC_PREVIEW]]), 'owner')

  expect(answer).toEqual({ jobId: 1, seriesId: 101, sourceId: 2, following: 'sourceAdded' })
  expect(loadSources(db).map((source) => [source.id, source.seriesId])).toEqual([
    [1, 202],
    [2, 101],
  ])
})

test('a follow request whose job cannot start fails with the error text and creates no source', async () => {
  expect(await getErrorOfFollowRequest(KEPT_TOPIC_PREVIEW, [], FAILED_START)).toBe(START_FAILURE)
})

test('a follow request with a bad code is refused for the code, also for a topic that is a source', async () => {
  const source = createSource({ topicUrl: TOPIC_URL, topicKey: 'exampletracker:640002' })
  const request = { ...FOLLOW_REQUEST, files: [link(FILE_03, 'S02E13')] }

  const error = await getErrorOfFollowRequest(KEPT_TOPIC_PREVIEW, [source], {}, request)

  expect(error).toEqual(
    new OwnerError(
      refuse('Moonlit Harbor - 03.mkv has the code "S02E13", which names an episode that Sonarr does not have.'),
    ),
  )
})

test('a source without a topic key stores no topic link and keeps its download link', () => {
  const kept = { releaseName: FOLDER, topicUrl: 'https://exampletracker.org/forum/index.php', downloadUrl: FILE_LINK }
  const confirmed = getConfirmedMapping(REQUEST, [], KEPT_PREVIEW, ['Moonlit Harbor'])

  const { source } = buildNewSource({ seriesId: 101, infoHash: INFO_HASH, kept }, confirmed, new Date(STORED_TIME))

  expect(source).toMatchObject({ topicUrl: null, topicKey: null, downloadUrl: FILE_LINK })
})

test('a new source stores the subtitle level of the release of its preview, and no level when the preview knows none', () => {
  const kept = { releaseName: FOLDER, topicUrl: TOPIC_URL, downloadUrl: FILE_LINK }
  const confirmed = getConfirmedMapping(REQUEST, [], KEPT_PREVIEW, ['Moonlit Harbor'])
  const build = (subtitleLevel?: 'englishOnly') =>
    buildNewSource({ seriesId: 101, infoHash: INFO_HASH, kept: { ...kept, subtitleLevel } }, confirmed, new Date(STORED_TIME))

  expect(build('englishOnly').source).toMatchObject({ subtitleLevel: 'englishOnly', isAddedByService: false, addedReason: null })
  expect(build().source.subtitleLevel).toBeNull()
})

test('a new source stores the forum of the search row of its preview, and no forum when the preview knows none', () => {
  const kept = { releaseName: FOLDER, topicUrl: TOPIC_URL, downloadUrl: FILE_LINK }
  const confirmed = getConfirmedMapping(REQUEST, [], KEPT_PREVIEW, ['Moonlit Harbor'])
  const build = (forumId?: number) =>
    buildNewSource({ seriesId: 101, infoHash: INFO_HASH, kept: { ...kept, forumId } }, confirmed, new Date(STORED_TIME))

  expect(build(1106).source.forumId).toBe(1106)
  expect(build().source.forumId).toBeNull()
})

const TOP_FOLDER = 'Series [1080p]'
type Numbering = DownloadRequest['numbering']
const ABSOLUTE_FROM_S01E01: Numbering = {
  kind: 'absolute',
  startEpisode: { seasonNumber: 1, episodeNumber: 1 },
  isChosenByOwner: false,
}
const ABSOLUTE_FROM_S17E14: Numbering = {
  kind: 'absolute',
  startEpisode: { seasonNumber: 17, episodeNumber: 14 },
  isChosenByOwner: true,
}
const CHOSEN_SEASON_2: Numbering = { kind: 'season', seasonNumber: 2, isChosenByOwner: true }

type ConfirmedCase = {
  numbering: Numbering
  isNumberingUsed: boolean
  /** The videos of the torrent, each as a path below the top folder. */
  videos: string[]
  /** The path below the top folder and the code of each listed file. */
  links: [path: string, code: string][]
  /** The paths below the top folder of the listed files that carry the flag 'made by hand'. */
  madeByHand?: string[]
  episodes: Episode[]
}

/**
 * What a confirm stores for a request of the mapper. The torrent has a top folder, and no listed file is selected,
 * because the tick of a file plays no role in what the source stores.
 */
function getStoredByConfirm({ numbering, isNumberingUsed, videos, links, madeByHand = [], episodes }: ConfirmedCase) {
  const torrentFiles = videos.map((path) => ({ name: `${TOP_FOLDER}/${path}`, size: 700 }))
  const files = links.map(([path, code]) => ({
    path: `${TOP_FOLDER}/${path}`,
    code,
    isSelected: false,
    isMadeByHand: madeByHand.includes(path),
  }))
  const resolvedFiles = getResolvedFiles({ files, isFollowOn: true }, torrentFiles, episodes)
  const confirmed = getConfirmedMapping({ numbering, isNumberingUsed }, resolvedFiles, { ...KEPT_PREVIEW, files: torrentFiles }, ['Series'])
  return {
    fields: confirmed.fields,
    codes: confirmed.episodes.map(({ seasonNumber, episodeNumber }) => `${seasonNumber}x${episodeNumber}`),
  }
}

/** Season 1 has 12 episodes, and season 2 has 24 episodes. */
function createSeriesWithLongSecondSeason(): Episode[] {
  return [
    ...Array.from({ length: 12 }, (_, index) => createEpisode(1, index + 1)),
    ...Array.from({ length: 24 }, (_, index) => createEpisode(2, index + 1)),
  ]
}

/** The fixture 'long series' with season 17 made 26 episodes long. */
function createLongSeriesWithLongLastSeason(): Episode[] {
  const added = Array.from({ length: 13 }, (_, index) =>
    createEpisode(17, 14 + index, { absoluteEpisodeNumber: 380 + index }),
  )
  return [...createLongSeries(), ...added]
}

const FILES_01_TO_05 = ['Series - 01.mkv', 'Series - 02.mkv', 'Series - 03.mkv', 'Series - 04.mkv', 'Series - 05.mkv']
const LINKS_FROM_S17E14: [string, string][] = FILES_01_TO_05.map((path, index) => [path, `S17E${14 + index}`])
const NOTHING_BY_HAND = { acceptedUnmappedPaths: [], linksMadeByHand: [] }

test("a confirm under 'Automatic' that found no season stores 'Absolute numbers' from S01E01 that nobody chose", () => {
  // No name gives a season, so the preview read the bare numbers 13 to 20 as absolute numbers.
  const videos = [13, 14, 15, 16, 17, 18, 19, 20].map((number) => `Series - ${number}.mkv`)
  const stored = getStoredByConfirm({
    numbering: ABSOLUTE_FROM_S01E01,
    isNumberingUsed: true,
    videos,
    links: videos.map((path, index) => [path, `S02E0${index + 1}`]),
    episodes: createSeriesWithLongSecondSeason(),
  })

  expect(stored.fields).toEqual({
    numberingKind: 'absolute',
    numberingSeasonNumber: null,
    startSeasonNumber: 1,
    startEpisodeNumber: 1,
    isNumberingConfirmed: true,
    isNumberingChosenByOwner: false,
    isNumberingUsed: true,
    seasons: [2],
    ...NOTHING_BY_HAND,
    anidbId: null,
  })
  expect(stored.codes).toEqual(['2x1', '2x2', '2x3', '2x4', '2x5', '2x6', '2x7', '2x8'])
})

test('a confirm after a range action from S17E14 stores the five links made by hand and numbering used off', () => {
  const stored = getStoredByConfirm({
    numbering: ABSOLUTE_FROM_S01E01,
    isNumberingUsed: false,
    videos: FILES_01_TO_05,
    links: LINKS_FROM_S17E14,
    madeByHand: FILES_01_TO_05,
    episodes: createLongSeriesWithLongLastSeason(),
  })

  expect(stored.fields).toMatchObject({
    numberingKind: 'absolute',
    startSeasonNumber: 1,
    startEpisodeNumber: 1,
    isNumberingChosenByOwner: false,
    isNumberingUsed: false,
    seasons: [17],
    acceptedUnmappedPaths: [],
    linksMadeByHand: [
      { path: 'Series - 01.mkv', code: 'S17E14' },
      { path: 'Series - 02.mkv', code: 'S17E15' },
      { path: 'Series - 03.mkv', code: 'S17E16' },
      { path: 'Series - 04.mkv', code: 'S17E17' },
      { path: 'Series - 05.mkv', code: 'S17E18' },
    ],
  })
})

test("a confirm with 'Absolute numbers' from S17E14 that the owner chose stores it with both flags on", () => {
  const stored = getStoredByConfirm({
    numbering: ABSOLUTE_FROM_S17E14,
    isNumberingUsed: true,
    videos: FILES_01_TO_05,
    links: LINKS_FROM_S17E14,
    episodes: createLongSeriesWithLongLastSeason(),
  })

  expect(stored.fields).toEqual({
    numberingKind: 'absolute',
    numberingSeasonNumber: null,
    startSeasonNumber: 17,
    startEpisodeNumber: 14,
    isNumberingConfirmed: true,
    isNumberingChosenByOwner: true,
    isNumberingUsed: true,
    seasons: [17],
    ...NOTHING_BY_HAND,
    anidbId: null,
  })
})

test('a confirm of a torrent with explicit codes stores the numbering of the request and numbering used off', () => {
  const videos = [1, 2, 3, 4, 5, 6, 7, 8].map((number) => `Series S02E0${number}.mkv`)
  const stored = getStoredByConfirm({
    numbering: ABSOLUTE_FROM_S01E01,
    isNumberingUsed: false,
    videos,
    links: videos.map((path, index) => [path, `S02E0${index + 1}`]),
    episodes: createSeriesWithLongSecondSeason(),
  })

  expect(stored.fields).toMatchObject({
    numberingKind: 'absolute',
    startSeasonNumber: 1,
    startEpisodeNumber: 1,
    isNumberingChosenByOwner: false,
    isNumberingUsed: false,
    seasons: [2],
    ...NOTHING_BY_HAND,
    anidbId: null,
  })
})

test("a confirm under 'Automatic' with a release name that gives season 2 stores 'Season 2' that nobody chose", () => {
  const stored = getStoredByConfirm({
    numbering: { kind: 'season', seasonNumber: 2, isChosenByOwner: false },
    isNumberingUsed: true,
    videos: ['Series - 05.mkv'],
    links: [['Series - 05.mkv', 'S02E05']],
    episodes: EPISODES,
  })

  expect(stored.fields).toEqual({
    numberingKind: 'season',
    numberingSeasonNumber: 2,
    startSeasonNumber: null,
    startEpisodeNumber: null,
    isNumberingConfirmed: true,
    isNumberingChosenByOwner: false,
    isNumberingUsed: true,
    seasons: [2],
    ...NOTHING_BY_HAND,
    anidbId: null,
  })
})

test.each([['Season 1/Series - 02.mkv'], ['Series Season 1 - 02.mkv']])(
  "a confirm with a 'Season 2' that the owner chose stores the link of %p to S02E02 as a link made by hand",
  (pathAgainstTheSeason) => {
    const videos = ['Series - 01.mkv', pathAgainstTheSeason]
    const links: [string, string][] = [
      ['Series - 01.mkv', 'S02E01'],
      [pathAgainstTheSeason, 'S02E02'],
    ]
    const numbering = CHOSEN_SEASON_2
    const stored = getStoredByConfirm({ numbering, isNumberingUsed: true, videos, links, episodes: EPISODES })

    expect(stored.fields).toMatchObject({
      numberingKind: 'season',
      numberingSeasonNumber: 2,
      isNumberingChosenByOwner: true,
      isNumberingUsed: true,
      linksMadeByHand: [{ path: pathAgainstTheSeason, code: 'S02E02' }],
    })
  },
)

test("a confirm with 'Absolute numbers' that the owner chose stores a link whose folder names another season", () => {
  const videos = ['Season 18/Series - 01.mkv', 'Season 17/Series - 06.mkv']
  const links: [string, string][] = [
    ['Season 18/Series - 01.mkv', 'S17E14'],
    ['Season 17/Series - 06.mkv', 'S17E19'],
  ]
  const episodes = createLongSeriesWithLongLastSeason()

  const stored = getStoredByConfirm({ numbering: ABSOLUTE_FROM_S17E14, isNumberingUsed: true, videos, links, episodes })

  // The folder 'Season 17' names the season of S17E19, so that link needs no entry.
  expect(stored.fields.linksMadeByHand).toEqual([{ path: 'Season 18/Series - 01.mkv', code: 'S17E14' }])
})

test('a season folder and an explicit code add no link made by hand when no rule of a check refuses the link', () => {
  // Under a numbering that nobody chose, the season folder wins in the preview and in a check.
  const folderWins = getStoredByConfirm({
    numbering: { kind: 'season', seasonNumber: 2, isChosenByOwner: false },
    isNumberingUsed: false,
    videos: ['Season 1/Series - 02.mkv'],
    links: [['Season 1/Series - 02.mkv', 'S01E02']],
    episodes: EPISODES,
  })
  // No numbering moves an explicit code.
  const explicitCode = getStoredByConfirm({
    numbering: CHOSEN_SEASON_2,
    isNumberingUsed: false,
    videos: ['Season 3/Series S01E03.mkv'],
    links: [['Season 3/Series S01E03.mkv', 'S01E03']],
    episodes: EPISODES,
  })

  expect(folderWins.fields.linksMadeByHand).toEqual([])
  expect(explicitCode.fields.linksMadeByHand).toEqual([])
})

test('a confirm stores a removed link with an empty code and accepts every video without a link', () => {
  const stored = getStoredByConfirm({
    numbering: CHOSEN_SEASON_2,
    isNumberingUsed: true,
    videos: ['Series - 01.mkv', 'Series - 02.mkv', 'Series - 10.mkv', 'Series - 9.mkv', 'Extras/Series - NCOP.mkv'],
    links: [
      ['Series - 01.mkv', 's2e1'],
      ['Series - 02.mkv', ''],
    ],
    madeByHand: ['Series - 02.mkv'],
    episodes: EPISODES,
  })

  expect(stored.fields).toMatchObject({
    seasons: [2],
    // The paths have no top folder and stand in name order, in which 9 comes before 10.
    acceptedUnmappedPaths: ['Extras/Series - NCOP.mkv', 'Series - 02.mkv', 'Series - 9.mkv', 'Series - 10.mkv'],
    linksMadeByHand: [{ path: 'Series - 02.mkv', code: '' }],
  })
  expect(stored.codes).toEqual(['2x1'])
})

test('the stored path of a torrent with one file is its file name', () => {
  const torrentFiles = [{ name: 'Series - 01.mkv', size: 700 }]
  const files = [{ path: 'Series - 01.mkv', code: '', isSelected: false, isMadeByHand: true }]
  const resolvedFiles = getResolvedFiles({ files, isFollowOn: true }, torrentFiles, EPISODES)

  const { fields } = getConfirmedMapping(REQUEST, resolvedFiles, { ...KEPT_PREVIEW, files: torrentFiles }, ['Series'])

  expect(fields.linksMadeByHand).toEqual([{ path: 'Series - 01.mkv', code: '' }])
  expect(fields.acceptedUnmappedPaths).toEqual(['Series - 01.mkv'])
})

test('under a numbering that the owner chose, the top folder with the name of the torrent names no season', () => {
  const torrentFiles = [{ name: 'Season 1/Series - 03.mkv', size: 700 }]
  const files = [{ path: 'Season 1/Series - 03.mkv', code: 'S02E03', isSelected: true, isMadeByHand: false }]
  const resolvedFiles = getResolvedFiles({ files, isFollowOn: true }, torrentFiles, EPISODES)
  const request = { ...REQUEST, numbering: { kind: 'season', seasonNumber: 2, isChosenByOwner: true } } as const

  const kept = { ...KEPT_PREVIEW, files: torrentFiles }
  const { fields } = getConfirmedMapping(request, resolvedFiles, { ...kept, releaseName: 'Season 1' }, ['Series'])
  const inPack = getConfirmedMapping(request, resolvedFiles, { ...kept, releaseName: 'Pack' }, ['Series'])

  expect(fields.linksMadeByHand).toEqual([])
  expect(inPack.fields.linksMadeByHand).toEqual([{ path: 'Series - 03.mkv', code: 'S02E03' }])
})

test('a confirm stores the anime season of the preview only with a numbering that the owner did not choose', () => {
  const kept = { ...KEPT_PREVIEW, anidbId: 990215 }
  const chosen = { ...REQUEST, numbering: { kind: 'season', seasonNumber: 2, isChosenByOwner: true } } as const

  expect(getConfirmedMapping(REQUEST, [], kept, ['Series']).fields.anidbId).toBe(990215)
  expect(getConfirmedMapping(chosen, [], kept, ['Series']).fields.anidbId).toBeNull()
})

const OTHER_HASH = '89abcdef0123456789abcdef0123456789abcdef'
const FIRST_SEEN_TIME = '2026-10-05T08:00:00+00:00'

/** A source of series 101 with the mark, which stores another torrent of the topic. It is paused and has rank 2. */
const SOURCE_OF_TOPIC = createSource({
  id: 41,
  seriesId: 101,
  topicUrl: TOPIC_URL,
  topicKey: 'exampletracker:640002',
  downloadUrl: JACKETT_LINK,
  name: 'Moonlit Harbor S02 720p',
  infoHash: OTHER_HASH,
  rank: 2,
  isPaused: true,
  needsMappingCheck: true,
  changedAt: '2026-10-01T08:00:00+00:00',
})

test('a request without a ticked file saves the mapping of a source of the series and starts no job', async () => {
  const db = openTestDatabase({ sources: [SOURCE_OF_TOPIC] })
  const keptPreviews = new Map([[INFO_HASH, KEPT_TOPIC_PREVIEW]])
  const { services, logLines, qbittorrentEntries } = createDownloadServices()
  const request = { ...REQUEST, files: [link(FILE_03, 'S02E03')] }

  const answer = await startRequestedJob(db, services, request, keptPreviews, 'owner')

  expect(answer).toEqual({ jobId: null, seriesId: 101, sourceId: 41, following: 'notFollowed' })
  expect(loadSources(db)[0]).toMatchObject({ id: 41, infoHash: INFO_HASH, needsMappingCheck: false })
  expect(loadJobs(db)).toEqual([])
  expect(qbittorrentEntries.size).toBe(0)
  expect(logLines()).toEqual([])
  expect(keptPreviews.has(INFO_HASH)).toBe(false)
})

test('a request with a ticked file for a source of the series starts the download of the ticked file', async () => {
  const db = openTestDatabase({ sources: [SOURCE_OF_TOPIC] })
  const keptPreviews = new Map([[INFO_HASH, KEPT_TOPIC_PREVIEW]])
  const { services, logLines, qbittorrentEntries } = createDownloadServices()
  const request = { ...REQUEST, files: [select(FILE_03, 'S02E03'), link(FILE_04, 'S02E04')] }

  const answer = await startRequestedJob(db, services, request, keptPreviews, 'owner')

  expect(answer).toEqual({ jobId: 1, seriesId: 101, sourceId: 41, following: 'notFollowed' })
  expect(getPriorities(qbittorrentEntries.get(INFO_HASH))).toEqual(PRIORITIES_FOR_FILE_03)
  expect(loadJobs(db).map((job) => [job.id, job.sourceId])).toEqual([[1, 41]])
  expect(logLines()).toEqual(['Job 1 downloads S02E03 from Moonlit Harbor S02 1080p.'])
})

test('a torrent that belongs to a source of another series saves no mapping and names no source', async () => {
  const sourceOfOtherSeries = { ...SOURCE_OF_TOPIC, seriesId: 202 }
  const db = openTestDatabase({ sources: [sourceOfOtherSeries] })
  const { services } = createDownloadServices()

  const answer = await startRequestedJob(db, services, REQUEST, new Map([[INFO_HASH, KEPT_TOPIC_PREVIEW]]), 'owner')

  expect(answer).toEqual({ jobId: 1, seriesId: 101, sourceId: null, following: 'notFollowed' })
  expect(loadSources(db)).toEqual([sourceOfOtherSeries])
})

test('a request without a ticked file for a torrent that belongs to no source of the series is refused', async () => {
  const sourceOfOtherSeries = { ...SOURCE_OF_TOPIC, seriesId: 202 }
  const db = openTestDatabase({ sources: [sourceOfOtherSeries] })
  const keptPreviews = new Map([[INFO_HASH, KEPT_TOPIC_PREVIEW]])
  const { services } = createDownloadServices()

  const request = { ...REQUEST, files: [] }
  const error = await startRequestedJob(db, services, request, keptPreviews, 'owner').catch((reason: unknown) => reason)

  expect(error).toEqual(new OwnerError('Select at least one file to download.'))
  expect(loadSources(db)).toEqual([sourceOfOtherSeries])
  expect(keptPreviews.get(INFO_HASH)).toBe(KEPT_TOPIC_PREVIEW)
})

test('a job of a source that cannot start leaves the source as it was, and the kept preview stays', async () => {
  const db = openTestDatabase({ sources: [SOURCE_OF_TOPIC] })
  const keptPreviews = new Map([[INFO_HASH, KEPT_TOPIC_PREVIEW]])
  const { services } = createDownloadServices(FAILED_START)

  const error = await startRequestedJob(db, services, REQUEST, keptPreviews, 'owner').catch((reason: unknown) => reason)

  expect(error).toBe(START_FAILURE)
  expect(loadSources(db)).toEqual([SOURCE_OF_TOPIC])
  expect(loadJobs(db)).toEqual([])
  expect(keptPreviews.get(INFO_HASH)).toBe(KEPT_TOPIC_PREVIEW)
})

test('a request for a source with a bad code is refused, and the source is not changed', async () => {
  const db = openTestDatabase({ sources: [SOURCE_OF_TOPIC] })
  const { services } = createDownloadServices()

  const request = { ...REQUEST, files: [link(FILE_03, 'S02E13')] }
  const keptPreviews = new Map([[INFO_HASH, KEPT_TOPIC_PREVIEW]])
  const error = await startRequestedJob(db, services, request, keptPreviews, 'owner').catch((reason: unknown) => reason)

  expect(error).toEqual(
    new OwnerError(
      refuse('Moonlit Harbor - 03.mkv has the code "S02E13", which names an episode that Sonarr does not have.'),
    ),
  )
  expect(loadSources(db)).toEqual([SOURCE_OF_TOPIC])
})

test('a follow request for a topic that is a source of the series is still refused', async () => {
  const error = await getErrorOfFollowRequest(KEPT_TOPIC_PREVIEW, [SOURCE_OF_TOPIC])

  expect(error).toEqual(
    new OwnerError('This topic is already a source of Moonlit Harbor. Turn off "Add as a source" to download from it.'),
  )
})

function createStoredCode(episodeNumber: number, fields: Partial<StoredCode>): StoredCode {
  return {
    sourceId: 41,
    seasonNumber: 2,
    episodeNumber,
    firstSeenAt: FIRST_SEEN_TIME,
    isSeenWhenStored: false,
    isFailed: false,
    ...fields,
  }
}

/**
 * The confirm of a source that stores the info hash: the files 03 and 04-05 have links, and the stored codes hold
 * 03 and 09. The torrent of the confirm has the info hash INFO_HASH.
 */
function getUpdateOfSource(storedInfoHash: string) {
  const files = [link(FILE_03, 'S02E03'), link(FILE_04, 'S02E04-E05')]
  const resolvedFiles = getResolvedFiles({ files, isFollowOn: false }, TORRENT_FILES, EPISODES, true)
  const confirmed = getConfirmedMapping(REQUEST, resolvedFiles, KEPT_PREVIEW, ['Moonlit Harbor'])
  const currentCodes = [
    createStoredCode(3, { isSeenWhenStored: false, isFailed: true }),
    createStoredCode(9, { isSeenWhenStored: true }),
  ]
  const source = { ...SOURCE_OF_TOPIC, infoHash: storedInfoHash }
  const kept = { releaseName: FOLDER }
  return getSourceMappingUpdate(source, currentCodes, INFO_HASH, kept, confirmed, new Date(STORED_TIME))
}

test('a saved mapping keeps the first-seen time and the flag of a code that the source had', () => {
  const { storedCodes } = getUpdateOfSource(INFO_HASH)

  expect(storedCodes[0]).toEqual(createStoredCode(3, { isSeenWhenStored: false, isFailed: true }))
})

test('a saved mapping gives a new code the current time and the flag seen when the source was stored', () => {
  const { storedCodes } = getUpdateOfSource(INFO_HASH)

  expect(storedCodes.slice(1)).toEqual([
    createStoredCode(4, { firstSeenAt: STORED_TIME, isSeenWhenStored: true }),
    createStoredCode(5, { firstSeenAt: STORED_TIME, isSeenWhenStored: true }),
  ])
})

test('a saved mapping drops a stored code that no file with a link has, and ends the mark', () => {
  const { fields, storedCodes } = getUpdateOfSource(INFO_HASH)

  expect(storedCodes.map((code) => code.episodeNumber)).toEqual([3, 4, 5])
  expect(fields).toMatchObject({ needsMappingCheck: false, areCodesRead: true, infoHash: INFO_HASH, name: FOLDER })
})

test('a saved mapping with the stored info hash keeps the change time and the failed marks', () => {
  const { fields, storedCodes } = getUpdateOfSource(INFO_HASH)

  expect(fields.changedAt).toBeUndefined()
  expect(storedCodes[0]!.isFailed).toBe(true)
})

test('a saved mapping with a new info hash sets the change time and removes the failed marks', () => {
  const { fields, storedCodes } = getUpdateOfSource(OTHER_HASH)

  expect(fields.changedAt).toBe(STORED_TIME)
  expect(storedCodes.every((code) => !code.isFailed)).toBe(true)
  expect(storedCodes[0]!.firstSeenAt).toBe(FIRST_SEEN_TIME)
})

test('the covered seasons and the codes come from every file with a link, with season 0 and without repeats', () => {
  const stored = getStoredByConfirm({
    numbering: ABSOLUTE_FROM_S01E01,
    isNumberingUsed: true,
    videos: ['Series - 20-21.mkv', 'Series - 20-21v2.mkv', 'Series - Special.mkv', 'Series - 22.mkv'],
    links: [
      ['Series - 20-21.mkv', 'S01E20-S02E01'],
      ['Series - 20-21v2.mkv', 'S01E20-S02E01'],
      ['Series - Special.mkv', 'S00E01'],
    ],
    madeByHand: ['Series - Special.mkv'],
    episodes: createLongSeries(),
  })

  expect(stored.fields.seasons).toEqual([0, 1, 2])
  expect(stored.codes).toEqual(['0x1', '1x20', '2x1'])
  expect(stored.fields.acceptedUnmappedPaths).toEqual(['Series - 22.mkv'])
})

test('a follow request gives the new source the priority of the request, and 1 without a priority', async () => {
  const request = { ...FOLLOW_REQUEST, files: [select(FILE_03, 'S02E03')] }
  const priorities: number[] = []
  for (const priority of [undefined, 0, 7]) {
    const db = openTestDatabase(FOLLOWING_OF_101)
    const keptPreviews = new Map([[INFO_HASH, KEPT_TOPIC_PREVIEW]])
    const { services } = createDownloadServices()

    await startRequestedJob(db, services, priority === undefined ? request : { ...request, priority }, keptPreviews, 'owner')

    priorities.push(loadSources(db)[0]!.priority)
  }

  expect(priorities).toEqual([1, 0, 7])
})

test('a source that the service adds starts at the priority 0, whatever the request holds', async () => {
  const db = openTestDatabase(FOLLOWING_OF_101)
  const keptPreviews = new Map([[INFO_HASH, KEPT_TOPIC_PREVIEW]])
  const { services } = createDownloadServices()
  const request = { ...FOLLOW_REQUEST, files: [select(FILE_03, 'S02E03')], priority: 9 }

  await startRequestedJob(db, services, request, keptPreviews, 'service', 'noActiveSource')

  expect(loadSources(db)).toMatchObject([{ priority: 0, isAddedByService: true }])
})
