import { expect, test } from 'bun:test'
import type { Episode } from '../shared/episodes'
import { createEpisode } from '../shared/episodes.fixture'
import type { SubtitleLevel } from '../shared/release-facts'
import { FIXTURE_LISTS, TVDB_IDS } from './anime-lists.fixture'
import { createApp, createServiceReleaseSearches } from './app'
import { dismissCandidate, loadCandidates, saveFailedAttempt } from './candidates'
import { loadJobs, saveNyaaSettings } from './db'
import type { Db } from './db'
import { openTestDatabase } from './db.fixture'
import { OwnerError } from './errors'
import { createInventedJellyfin, createJellyfinOfEpisodes } from './jellyfin.fixture'
import { getWatchedNumbers, keepPageStates } from './page-watch-states.fixture'
import type { JellyfinClient } from './jellyfin'
import { createJob } from './jobs.fixture'
import { parseJob } from './jobs'
import { getNyaaJobPlan, runNyaaJobs } from './nyaa-jobs'
import type { NyaaJobSeries, NyaaReadTimes } from './nyaa-jobs'
import type { NetworkCalls } from './providers/jackett'
import { createNyaaProvider, parseList } from './providers/nyaa'
import {
  DAN_DA_DAN_SEASON_2_ANIDB_ID,
  LIST_TEXT,
  LIST_TITLES,
  RECORD_IDS,
  RSS_TEXT,
  TRACK_LIST_TEXTS,
} from './providers/nyaa.fixture'
import type { FetchedTorrent, ReleaseRow, TorrentRequest } from './providers/provider'
import { createProviderRegistry } from './providers/registry'
import { checkRecycleBins } from './recycle-bins'
import { buildReleases, buildSeriesSearchItem } from './release-search'
import type { Job } from './schema'
import type { StateAnswer } from './state'
import { createInventedQbittorrent, createServices, failTheCase } from './services.fixture'
import type { EpisodeFile, SeriesDetails, SonarrSeries } from './sonarr'
import { createSource } from './sources.fixture'
import type { Torrent } from './torrent'

/** The test database starts following on 2026-01-10. */
const STARTED_AT = '2026-01-10T12:00:00+00:00'
const NOW = new Date('2026-10-13T08:00:00Z')
const CONTINUING: NyaaJobSeries = { status: 'continuing', startedAt: STARTED_AT }

/** Episode 1 of season 2 aired before following started, and episode 3 aired after it. Episode 2 has a file. */
const OLD_MISSING = createEpisode(2, 1)
const WITH_FILE = createEpisode(2, 2, { hasFile: true })
const NEW_MISSING = createEpisode(2, 3, { airDateUtc: '2026-10-12T15:00:00Z' })
const EPISODES = [createEpisode(1, 1, { hasFile: true }), OLD_MISSING, WITH_FILE, NEW_MISSING]

/** The anime season 'Bleach: Sennen Kessen Hen - Kashin Tan' starts after episode 40 of TVDB season 17. */
const BLEACH_KASHIN_TAN_ANIDB_ID = 990215
/** The absolute anime season of Bleach has no end in the anime id lists, so it holds every later episode. */
const BLEACH_ABSOLUTE_ANIDB_ID = 990211

const DETAILS: SeriesDetails = { title: 'Dan Da Dan', alternateTitles: [], genres: ['Anime'], year: 2024, tvdbId: TVDB_IDS.danDaDan }

/** The rows of the fixture list by AniDB id, by title. */
const LIST_ROWS = new Map(parseList(LIST_TEXT, DAN_DA_DAN_SEASON_2_ANIDB_ID).map((row) => [row.title, row]))

function getListRow(title: string): ReleaseRow {
  return LIST_ROWS.get(title) ?? failTheCase()
}

/** A row of the list with another title and another link, as a second release of the same episode has. */
function createOtherRow(title: string, recordId: number): ReleaseRow {
  return { ...getListRow(LIST_TITLES.judas), title, downloadUrl: `https://nyaa.si/download/${recordId}.torrent`, trackListId: recordId }
}

/** Judges the rows in the way that the nyaa read does. The levels stand for the track lists, by the row title. */
function judge(rows: readonly ReleaseRow[], levels: Record<string, SubtitleLevel> = {}, episodes = EPISODES) {
  const item = buildSeriesSearchItem({
    seriesId: 101,
    seasonNumber: 2,
    details: DETAILS,
    episodes,
    episodeFiles: [],
    jobs: [],
    now: NOW,
    animeLists: FIXTURE_LISTS,
    ownerTitles: [],
  })
  const trackListLevels = new Map(rows.flatMap((row) => (row.title in levels ? [[row.downloadUrl!, levels[row.title]!]] : [])))
  return buildReleases(item, rows, undefined, trackListLevels)
}

function getPlannedTitles(series: NyaaJobSeries, rows: readonly ReleaseRow[], levels: Record<string, SubtitleLevel>, missing: Episode[]) {
  return getNyaaJobPlan(series, judge(rows, levels), missing).map((choice) => [
    choice.release.title,
    choice.episodesToCover.map((episode) => episode.episodeNumber),
  ])
}

test('a release that covers a missing episode that aired after following started is taken, and an older episode takes nothing', () => {
  const rows = [getListRow(LIST_TITLES.subsPlease1), getListRow(LIST_TITLES.subsPlease3)]

  expect(getPlannedTitles(CONTINUING, rows, {}, [OLD_MISSING, NEW_MISSING])).toEqual([[LIST_TITLES.subsPlease3, [3]]])
  expect(getPlannedTitles(CONTINUING, rows, {}, [OLD_MISSING])).toEqual([])
})

test('of two releases for one episode, the release with a full Russian track is taken over the English one', () => {
  const rows = [getListRow(LIST_TITLES.otherName), getListRow(LIST_TITLES.judas)]
  const levels = { [LIST_TITLES.otherName]: 'englishOnly', [LIST_TITLES.judas]: 'knownRussian' } as const

  expect(getPlannedTitles(CONTINUING, rows, levels, [NEW_MISSING])).toEqual([[LIST_TITLES.judas, [3]]])
})

test('of two releases with the same subtitle level, the release with the higher resolution is taken', () => {
  const ultraTitle = '[Judas] Dan Da Dan - S02E03 [2160p][HEVC x265 10bit][Multi-Subs]'
  const rows = [getListRow(LIST_TITLES.otherName), createOtherRow(ultraTitle, 900201)]
  const levels = { [LIST_TITLES.otherName]: 'englishOnly', [ultraTitle]: 'englishOnly' } as const

  expect(getPlannedTitles(CONTINUING, rows, levels, [NEW_MISSING])).toEqual([[ultraTitle, [3]]])
})

/** Episode 2 of season 2 has a file of a monitored season with the library subtitle list of the case. */
function getReplacementTitles(subtitleLanguages: string[], level: SubtitleLevel) {
  const rows = [getListRow(LIST_TITLES.subsPlease2)]
  const withFile = { episode: WITH_FILE, file: { subtitleLanguages, sceneName: null }, replacement: 'ownFile' as const }
  return getNyaaJobPlan(CONTINUING, judge(rows, { [LIST_TITLES.subsPlease2]: level }), [], [withFile]).map((choice) => [
    choice.release.title,
    choice.episodesToCover.map((episode) => episode.episodeNumber),
  ])
}

test('a release with a full Russian track replaces an episode file with English only', () => {
  expect(getReplacementTitles(['English'], 'knownRussian')).toEqual([[LIST_TITLES.subsPlease2, [2]]])
})

test('a file with an empty library subtitle list is not replaced', () => {
  expect(getReplacementTitles([], 'knownRussian')).toEqual([])
})

test('a release with English subtitles only does not replace an episode file with English only', () => {
  expect(getReplacementTitles(['English'], 'englishOnly')).toEqual([])
})

test('a release without a track list is at the level unseen and is taken', () => {
  const [release] = judge([getListRow(LIST_TITLES.subsPlease3)])

  expect(release!.facts.subtitleLevel.value).toBe('unseen')
  expect(getNyaaJobPlan(CONTINUING, [release!], [NEW_MISSING])).toEqual([
    { release: release!, episodesToCover: [NEW_MISSING] },
  ])
})

test('a raw release without a track list is never taken', () => {
  expect(getPlannedTitles(CONTINUING, [getListRow(LIST_TITLES.rawGroup)], {}, [NEW_MISSING])).toEqual([])
})

test('a release whose track list has no subtitles is not taken', () => {
  const rows = [getListRow(LIST_TITLES.judas), getListRow(LIST_TITLES.otherName)]
  const levels = { [LIST_TITLES.judas]: 'none', [LIST_TITLES.otherName]: 'englishOnly' } as const

  expect(getPlannedTitles(CONTINUING, rows, levels, [NEW_MISSING])).toEqual([[LIST_TITLES.otherName, [3]]])
})

test('an ended series takes nothing', () => {
  const ended = { ...CONTINUING, status: 'ended' }

  expect(getPlannedTitles(ended, [getListRow(LIST_TITLES.subsPlease3)], {}, [NEW_MISSING])).toEqual([])
})

const TRACK_LISTS: Record<number, string> = {
  [RECORD_IDS.judas]: TRACK_LIST_TEXTS.fullRussian,
  [RECORD_IDS.otherName]: TRACK_LIST_TEXTS.englishOnly,
  [RECORD_IDS.subsPlease1]: TRACK_LIST_TEXTS.noSubtitles,
  [RECORD_IDS.subsPlease2]: TRACK_LIST_TEXTS.notRead,
  [RECORD_IDS.subsPlease3]: TRACK_LIST_TEXTS.notRead,
}

/** The releases whose track list the index has not read yet. The provider asks for them at each read. */
const UNREAD_TRACK_LIST_IDS: number[] = [RECORD_IDS.subsPlease2, RECORD_IDS.subsPlease3]

const JUDAS_HASH = RECORD_IDS.judas.toString(16).padStart(40, '0')
const JUDAS_FOLDER = '[Judas] Dan Da Dan S02E03'
const JUDAS_TORRENT: Torrent = {
  infoHash: JUDAS_HASH,
  name: JUDAS_FOLDER,
  comment: '',
  files: [{ name: `${JUDAS_FOLDER}/[Judas] Dan Da Dan - S02E03 [1080p].mkv`, size: 1000 }],
}

type CaseSetup = {
  /** The answer of the list by AniDB id. An error makes the read fail. */
  listAnswer?: string | Error
  status?: string
  episodes?: Episode[]
  episodeFiles?: EpisodeFile[]
  details?: SeriesDetails
  /** The recycle bin path of Sonarr. */
  recycleBin?: string
  /** Without a value, Jellyfin has the episodes of the case, and the user watched none of them. */
  jellyfin?: JellyfinClient
  /** The files of the torrent of the Judas release. */
  torrentFiles?: Torrent['files']
  /** The torrent of the release with the download link of the key. Another release gets the torrent of the Judas release. */
  torrentsByUrl?: Record<string, Torrent>
  /** Runs when the case answers the read of the list by AniDB id. */
  onListRead?: () => void
}

/** No test calls the nyaa index or nyaa. The calls keep each requested address and answer with the text of the case. */
function createCaseServices(setup: CaseSetup = {}) {
  const { listAnswer = LIST_TEXT, status = 'continuing', episodes = EPISODES, episodeFiles = [], details = DETAILS } = setup
  const { recycleBin = '/data/recycle' } = setup
  const { jellyfin = createJellyfinOfEpisodes(details.tvdbId, episodes).client } = setup
  const judasTorrent = { ...JUDAS_TORRENT, files: setup.torrentFiles ?? JUDAS_TORRENT.files }
  let time = NOW.getTime()
  const urls: URL[] = []
  const calls: NetworkCalls = {
    getText: (text) => {
      const url = new URL(text)
      urls.push(url)
      if (url.host === 'nyaa.si') return Promise.resolve(RSS_TEXT)
      if (url.searchParams.has('aid')) setup.onListRead?.()
      if (url.searchParams.has('aid')) return listAnswer instanceof Error ? Promise.reject(listAnswer) : Promise.resolve(listAnswer)
      return Promise.resolve(TRACK_LISTS[Number(url.searchParams.get('id'))] ?? failTheCase())
    },
    getFile: failTheCase,
  }
  const downloadedUrls: (string | null)[] = []
  // A real download needs a .torrent file from nyaa, so the case gives the parsed torrent of the Judas release.
  const getTorrent = (request: TorrentRequest): Promise<FetchedTorrent> => {
    downloadedUrls.push(request.url)
    const torrent = setup.torrentsByUrl?.[request.url!] ?? judasTorrent
    return Promise.resolve({ torrentBytes: new Uint8Array([1]), torrent, downloadUrl: request.url! })
  }
  const torrents = [judasTorrent, ...Object.values(setup.torrentsByUrl ?? {})]
  const qbittorrent = createInventedQbittorrent(Object.fromEntries(torrents.map((torrent) => [torrent.infoHash, torrent.files])))
  const series: SonarrSeries[] = [101, 102].map((id) => ({
    id,
    title: 'Dan Da Dan',
    status,
    seasons: [...new Set(episodes.map((episode) => episode.seasonNumber))].map((seasonNumber) => ({ seasonNumber, monitored: true })),
  }))
  const { services, logEntries } = createServices({
    sonarr: {
      getSeries: () => Promise.resolve(series),
      getEpisodes: () => Promise.resolve(episodes),
      getEpisodeFiles: () => Promise.resolve(episodeFiles),
      getSeriesDetails: () => Promise.resolve(details),
      getTitlesAndStatus: () => Promise.resolve({ titles: ['Dan Da Dan'], status, tvdbId: details.tvdbId }),
      getTitles: () => Promise.resolve(['Dan Da Dan']),
      parse: () => Promise.resolve(null),
      getRecycleBin: () => Promise.resolve(recycleBin),
    },
    qbittorrent: qbittorrent.client,
    jellyfin,
    providers: createProviderRegistry([{ ...createNyaaProvider(calls), getTorrent }], failTheCase),
    getAnimeLists: () => FIXTURE_LISTS,
    now: () => new Date(time),
  })
  const getListAnidbIds = () => urls.flatMap((url) => (url.searchParams.has('aid') ? [Number(url.searchParams.get('aid'))] : []))
  const getListReadCount = () => getListAnidbIds().length
  const getTrackListIds = () => urls.filter((url) => url.searchParams.has('show')).map((url) => Number(url.searchParams.get('id')))
  const moveClockTo = (minutesAfterStart: number) => {
    time = NOW.getTime() + minutesAfterStart * 60 * 1000
  }
  return {
    services,
    logEntries,
    urls,
    downloadedUrls,
    entries: qbittorrent.entries,
    getListAnidbIds,
    getListReadCount,
    getTrackListIds,
    moveClockTo,
  }
}

function runRound(db: Db, services: ReturnType<typeof createCaseServices>['services'], readTimes: NyaaReadTimes = new Map()) {
  services.providers.startRound()
  return runNyaaJobs(db, services, createServiceReleaseSearches(db, services), readTimes)
}

const SERIES_101 = { itemKind: 'series', itemId: 101 } as const

/** A database where series 101 follows and nyaa has the priority. A file without a job has the priority 0. */
function openNyaaDatabase(priority: number, rows: Parameters<typeof openTestDatabase>[0] = {}): Db {
  const db = openTestDatabase({ followedSeriesIds: [101], ...rows })
  saveNyaaSettings(db, 101, { priority })
  return db
}

test('a round starts one job from the first release that passes, also when the season has an active source', async () => {
  const db = openTestDatabase({ sources: [createSource({ seasons: [2] })] })
  const { services, logEntries, downloadedUrls, entries, getTrackListIds } = createCaseServices()

  await runRound(db, services)

  expect(downloadedUrls).toEqual([getListRow(LIST_TITLES.judas).downloadUrl])
  expect(loadJobs(db).map(parseJob)).toMatchObject([{ infoHash: JUDAS_HASH, seriesId: 101, sourceId: null, codes: ['S02E03'] }])
  expect(entries.get(JUDAS_HASH)?.isStarted).toBe(true)
  // Every release that breaks no rule gets a track list. The raw release breaks a rule.
  expect(getTrackListIds().toSorted()).toEqual(Object.keys(TRACK_LISTS).map(Number).toSorted())
  const candidateTitles = loadCandidates(db, SERIES_101).map((candidate) => candidate.title)
  expect(candidateTitles.toSorted()).toEqual(
    [LIST_TITLES.subsPlease1, LIST_TITLES.subsPlease2, LIST_TITLES.subsPlease3, LIST_TITLES.rawGroup, LIST_TITLES.otherName].toSorted(),
  )
  expect(logEntries.filter((entry) => entry.level !== 'info')).toEqual([])
})

test('a round replaces an English-only file that a nyaa job imported by a release with a full Russian track', async () => {
  const db = openTestDatabase({ followedSeriesIds: [101], jobs: [createJob({ id: 5, state: 'imported', episodeIds: [2003], origin: 'nyaa' })] })
  const replaced = createEpisode(2, 3, { hasFile: true, episodeFileId: 77 })
  const englishFile = { id: 77, seasonNumber: 2, releaseGroup: null, resolution: 1080, subtitleLanguages: ['English'], sceneName: null }
  const { services } = createCaseServices({
    episodes: [OLD_MISSING, WITH_FILE, replaced],
    episodeFiles: [englishFile],
  })

  await runRound(db, services)

  expect(loadJobs(db).map(parseJob).slice(1)).toMatchObject([
    { infoHash: JUDAS_HASH, codes: ['S02E03'], isReplacement: true, subtitleLevel: 'knownRussian' },
  ])
})

const ENGLISH_FILE_77 = { id: 77, seasonNumber: 2, releaseGroup: null, resolution: 1080, subtitleLanguages: ['English'], sceneName: null }

test('a nyaa job is marked as a nyaa job, and its replacement of an unwatched file records the request of the service', async () => {
  const db = openNyaaDatabase(1)
  const replaced = createEpisode(2, 3, { hasFile: true, episodeFileId: 77 })
  const { services } = createCaseServices({ episodes: [OLD_MISSING, WITH_FILE, replaced], episodeFiles: [ENGLISH_FILE_77] })

  await runRound(db, services)

  expect(loadJobs(db)).toMatchObject([{ origin: 'nyaa', isReplacement: true }])
})

test('a round replaces a file that a user only started, and Jellyfin sent a playback position', async () => {
  const db = openNyaaDatabase(1)
  const episodes = [OLD_MISSING, WITH_FILE, createEpisode(2, 3, { hasFile: true, episodeFileId: 77 })]
  const jellyfin = createJellyfinOfEpisodes(DETAILS.tvdbId, episodes)
  jellyfin.answers.series[0]!.items.find((item) => item.number === 3)!.playbackPositionTicks = 600_000_000
  const { services } = createCaseServices({ episodes, episodeFiles: [ENGLISH_FILE_77], jellyfin: jellyfin.client })

  await runRound(db, services)

  expect(loadJobs(db)).toMatchObject([{ origin: 'nyaa', isReplacement: true }])
  expect(jellyfin.requests.length).toBeGreaterThan(0)
})

test.each([
  ['the owner watched the file', [2, 3], 'watched'],
  ['another episode of the same library file was watched', [2, 2], 'shared'],
] as const)('a round does not replace a file when %s, and no release gets a failed mark', async (_name, [season, number], kind) => {
  const db = openNyaaDatabase(1)
  const sharedEpisode = createEpisode(2, 2, { hasFile: true, episodeFileId: kind === 'shared' ? 77 : 78 })
  const replaced = createEpisode(2, 3, { hasFile: true, episodeFileId: 77 })
  const episodes = [OLD_MISSING, sharedEpisode, replaced]
  const jellyfin = createJellyfinOfEpisodes(DETAILS.tvdbId, episodes, [{ seasonNumber: season, episodeNumber: number }])
  const { services } = createCaseServices({
    episodes,
    episodeFiles: [ENGLISH_FILE_77, { ...ENGLISH_FILE_77, id: 78 }],
    jellyfin: jellyfin.client,
  })

  await runRound(db, services)

  expect(loadJobs(db)).toEqual([])
  // The torrent of the case holds only the file of episode 3, so a release for another episode fails by itself.
  const failedTitles = loadCandidates(db, SERIES_101).flatMap((candidate) => (candidate.failedGateInfoHash === null ? [] : [candidate.title]))
  expect(failedTitles).not.toContain(LIST_TITLES.judas)
})

test('a state that the page kept as unwatched does not let a round replace a file that was watched since', async () => {
  const db = openNyaaDatabase(1)
  const replaced = createEpisode(2, 3, { hasFile: true, episodeFileId: 77 })
  const episodes = [OLD_MISSING, replaced]
  const unwatched = createJellyfinOfEpisodes(DETAILS.tvdbId, episodes)
  const { services } = createCaseServices({ episodes, episodeFiles: [ENGLISH_FILE_77], jellyfin: unwatched.client })
  const answer = await keepPageStates(services, { id: 101, tvdbId: DETAILS.tvdbId ?? undefined, title: 'Dan Da Dan' })
  expect(getWatchedNumbers(answer)).toEqual([])
  const readsOfThePage = unwatched.requests.length
  expect(readsOfThePage).toBeGreaterThan(0)
  unwatched.setWatched([{ seasonNumber: 2, episodeNumber: 3 }])

  await runRound(db, services)

  expect(loadJobs(db)).toEqual([])
  expect(unwatched.requests.length).toBeGreaterThan(readsOfThePage)
})

test('a round does not take a file for a missing episode when the file also covers a watched episode', async () => {
  const db = openNyaaDatabase(1)
  const watchedEpisode = createEpisode(2, 2, { hasFile: true, episodeFileId: 80 })
  const episodes = [OLD_MISSING, watchedEpisode, NEW_MISSING]
  const jellyfin = createJellyfinOfEpisodes(DETAILS.tvdbId, episodes, [{ seasonNumber: 2, episodeNumber: 2 }])
  const bothEpisodes = [{ name: `${JUDAS_FOLDER}/[Judas] Dan Da Dan - S02E02-E03 [1080p].mkv`, size: 1000 }]
  const { services } = createCaseServices({
    episodes,
    episodeFiles: [{ ...ENGLISH_FILE_77, id: 80 }],
    jellyfin: jellyfin.client,
    torrentFiles: bothEpisodes,
  })

  await runRound(db, services)

  expect(loadJobs(db)).toEqual([])
  expect(loadCandidates(db, SERIES_101).filter((candidate) => candidate.failedGateInfoHash !== null)).toEqual([])
})

test('a round does not read the nyaa list for a file that must stay', async () => {
  const db = openNyaaDatabase(1)
  const replaced = createEpisode(2, 3, { hasFile: true, episodeFileId: 77 })
  const episodes = [WITH_FILE, replaced]
  const jellyfin = createJellyfinOfEpisodes(DETAILS.tvdbId, episodes, [{ seasonNumber: 2, episodeNumber: 3 }])
  const { services, getListReadCount } = createCaseServices({
    episodes,
    episodeFiles: [ENGLISH_FILE_77],
    jellyfin: jellyfin.client,
  })

  await runRound(db, services)

  expect(getListReadCount()).toBe(0)
})

test('a file whose watch state is not known is not replaced, and a later round replaces it when the state is known', async () => {
  const db = openNyaaDatabase(1)
  const replaced = createEpisode(2, 3, { hasFile: true, episodeFileId: 77 })
  const episodes = [OLD_MISSING, WITH_FILE, replaced]
  const failing = createInventedJellyfin({ userIds: ['u'], series: [], failingEndpoint: 'Users' })
  const { services } = createCaseServices({ episodes, episodeFiles: [ENGLISH_FILE_77], jellyfin: failing.client })

  await runRound(db, services)
  expect(loadJobs(db)).toEqual([])

  services.jellyfin = createJellyfinOfEpisodes(DETAILS.tvdbId, episodes).client
  await runRound(db, services)

  expect(loadJobs(db).map(parseJob)).toMatchObject([{ codes: ['S02E03'], isReplacement: true }])
})

test('a round that has no file to replace sends no request to Jellyfin', async () => {
  const db = openTestDatabase({ followedSeriesIds: [101] })
  const jellyfin = createJellyfinOfEpisodes(DETAILS.tvdbId, EPISODES)
  const { services } = createCaseServices({ jellyfin: jellyfin.client })

  await runRound(db, services)

  expect(loadJobs(db).map(parseJob)).toMatchObject([{ codes: ['S02E03'] }])
  expect(jellyfin.requests).toEqual([])
})

test('without a recycle bin path in Sonarr, a round does not replace an episode file', async () => {
  const db = openNyaaDatabase(1)
  const replaced = createEpisode(2, 3, { hasFile: true, episodeFileId: 77 })
  const englishFile = { id: 77, seasonNumber: 2, releaseGroup: null, resolution: 1080, subtitleLanguages: ['English'], sceneName: null }
  const { services } = createCaseServices({
    episodes: [OLD_MISSING, WITH_FILE, replaced],
    episodeFiles: [englishFile],
    recycleBin: '',
  })

  await checkRecycleBins(services)
  await runRound(db, services)

  expect(loadJobs(db)).toEqual([])
})

test('a round does not replace an English-only file of nyaa again after a nyaa job imported a release with a full Russian track', async () => {
  const imported = createJob({ id: 5, state: 'imported', episodeIds: [2003], origin: 'nyaa', subtitleLevel: 'knownRussian' })
  const db = openTestDatabase({ followedSeriesIds: [101], jobs: [imported] })
  const replaced = createEpisode(2, 3, { hasFile: true, episodeFileId: 77 })
  const englishFile = { id: 77, seasonNumber: 2, releaseGroup: null, resolution: 1080, subtitleLanguages: ['English'], sceneName: null }
  const { services } = createCaseServices({
    episodes: [OLD_MISSING, WITH_FILE, replaced],
    episodeFiles: [englishFile],
  })

  await runRound(db, services)

  expect(loadJobs(db).map((job) => job.id)).toEqual([5])
})

test('a round starts no job for a nyaa file with an empty library subtitle list, and the release stays a candidate', async () => {
  const db = openTestDatabase({ followedSeriesIds: [101], jobs: [createJob({ id: 5, state: 'imported', episodeIds: [2003], origin: 'nyaa' })] })
  const replaced = createEpisode(2, 3, { hasFile: true, episodeFileId: 77 })
  const fileWithEmptyList = { id: 77, seasonNumber: 2, releaseGroup: null, resolution: 1080, subtitleLanguages: [], sceneName: null }
  const { services } = createCaseServices({
    episodes: [OLD_MISSING, WITH_FILE, replaced],
    episodeFiles: [fileWithEmptyList],
  })

  await runRound(db, services)

  expect(loadJobs(db).map((job) => job.id)).toEqual([5])
  expect(loadCandidates(db, SERIES_101).map((candidate) => candidate.title)).toContain(LIST_TITLES.judas)
})

test('a round does not replace an episode file that a running job downloads', async () => {
  const running = createJob({ id: 5, state: 'downloading', episodeIds: [2003], isReplacement: true })
  const db = openNyaaDatabase(1, { jobs: [running] })
  const replaced = createEpisode(2, 3, { hasFile: true, episodeFileId: 77 })
  const englishFile = { id: 77, seasonNumber: 2, releaseGroup: null, resolution: 1080, subtitleLanguages: ['English'], sceneName: null }
  const { services } = createCaseServices({
    episodes: [OLD_MISSING, WITH_FILE, replaced],
    episodeFiles: [englishFile],
  })

  await runRound(db, services)

  expect(loadJobs(db).map((job) => job.id)).toEqual([5])
})

test('a round in the same hour reads no list, and a later round asks no track list that it already has', async () => {
  const db = openTestDatabase({ followedSeriesIds: [101] })
  const { services, getListReadCount, getTrackListIds, moveClockTo } = createCaseServices({ status: 'ended' })
  const readTimes: NyaaReadTimes = new Map()

  await runRound(db, services, readTimes)
  moveClockTo(30)
  await runRound(db, services, readTimes)

  expect(getListReadCount()).toBe(1)

  moveClockTo(60)
  await runRound(db, services, readTimes)

  expect(getListReadCount()).toBe(2)
  // The releases without a track list are asked again. The other releases keep their track lists.
  const readIds = getTrackListIds()
  expect(readIds.filter((id) => !UNREAD_TRACK_LIST_IDS.includes(id)).toSorted()).toEqual(
    [RECORD_IDS.subsPlease1, RECORD_IDS.judas, RECORD_IDS.otherName].toSorted(),
  )
  expect(readIds.filter((id) => UNREAD_TRACK_LIST_IDS.includes(id))).toHaveLength(2 * UNREAD_TRACK_LIST_IDS.length)
})

test('an ended series gets candidates only, with the subtitle levels of their track lists', async () => {
  const db = openTestDatabase({ followedSeriesIds: [101] })
  const { services, downloadedUrls } = createCaseServices({ status: 'ended' })

  await runRound(db, services)

  expect(downloadedUrls).toEqual([])
  expect(loadJobs(db)).toEqual([])
  const levels = new Map(loadCandidates(db, SERIES_101).map((candidate) => [candidate.title, candidate.facts.subtitleLevel.value]))
  expect(levels.get(LIST_TITLES.judas)).toBe('knownRussian')
  expect(levels.get(LIST_TITLES.otherName)).toBe('englishOnly')
  // The release of episode 1 can start no job, because episode 1 aired before following started.
  expect(levels.get(LIST_TITLES.subsPlease1)).toBe('none')
  expect(levels.get(LIST_TITLES.subsPlease3)).toBe('unseen')
})

test('only the anime seasons that hold a missing episode get a list read', async () => {
  const db = openTestDatabase({ followedSeriesIds: [101] })
  // TVDB season 17 of Bleach holds four anime seasons. Episode 45 is in the anime season with the offset 40.
  const episodes = [createEpisode(17, 44, { hasFile: true }), createEpisode(17, 45, { airDateUtc: '2026-10-12T15:00:00Z' })]
  const details = { ...DETAILS, title: 'Bleach', tvdbId: TVDB_IDS.bleach }
  const { services, getListAnidbIds } = createCaseServices({ status: 'ended', episodes, details })

  await runRound(db, services)

  expect(getListAnidbIds()).toEqual([BLEACH_KASHIN_TAN_ANIDB_ID, BLEACH_ABSOLUTE_ANIDB_ID])
})

test('a season with no missing episode causes no read', async () => {
  const db = openTestDatabase({ followedSeriesIds: [101] })
  const episodes = [WITH_FILE, createEpisode(2, 3, { hasFile: true, airDateUtc: '2026-10-12T15:00:00Z' })]
  const { services, urls } = createCaseServices({ episodes })

  await runRound(db, services)

  expect(urls).toEqual([])
  expect(loadCandidates(db, SERIES_101)).toEqual([])
})

/** Episode 3 of season 2 aired one day before the round. Its file has English subtitles and no Russian ones. */
const ENGLISH_ONLY = createEpisode(2, 3, { hasFile: true, episodeFileId: 77, airDateUtc: '2026-10-12T15:00:00Z' })
const ENGLISH_FILE: EpisodeFile = {
  id: 77,
  seasonNumber: 2,
  releaseGroup: null,
  resolution: 1080,
  subtitleLanguages: ['English'],
  sceneName: null,
}

test('a later release with a full Russian track replaces an English-only nyaa file, also when the season has no missing episode', async () => {
  const imported = createJob({ id: 5, state: 'imported', episodeIds: [2003], origin: 'nyaa' })
  const db = openTestDatabase({ followedSeriesIds: [101], jobs: [imported] })
  const { services } = createCaseServices({ episodes: [WITH_FILE, ENGLISH_ONLY], episodeFiles: [ENGLISH_FILE] })

  await runRound(db, services)

  expect(loadJobs(db).map(parseJob).slice(1)).toMatchObject([
    { infoHash: JUDAS_HASH, codes: ['S02E03'], isReplacement: true, subtitleLevel: 'knownRussian' },
  ])
})

const IMPORTED_NYAA = createJob({ id: 5, state: 'imported', episodeIds: [2003], origin: 'nyaa' })
const IMPORTED_RUSSIAN = { ...IMPORTED_NYAA, subtitleLevel: 'knownRussian' as const }

test.each<[string, CaseSetup, Job[]]>([
  ['the file has Russian subtitles', { episodeFiles: [{ ...ENGLISH_FILE, subtitleLanguages: ['English', 'Russian'] }] }, [IMPORTED_NYAA]],
  ['the episode aired more than 14 days ago', { episodes: [{ ...ENGLISH_ONLY, airDateUtc: '2026-09-29T07:00:00Z' }] }, [IMPORTED_NYAA]],
  ['a release with Russian subtitles was imported', {}, [IMPORTED_RUSSIAN]],
  ['Sonarr has no recycle bin path', { recycleBin: '' }, [IMPORTED_NYAA]],
  ['the file has no job, so its priority equals the priority of nyaa', {}, []],
])('a season with no missing episode causes no read when %s', async (_case, setup, jobs) => {
  const db = openTestDatabase({ followedSeriesIds: [101], jobs })
  const { services, urls } = createCaseServices({ episodes: [ENGLISH_ONLY], episodeFiles: [ENGLISH_FILE], ...setup })

  await checkRecycleBins(services)
  await runRound(db, services)

  expect(urls).toEqual([])
  expect(loadJobs(db)).toHaveLength(jobs.length)
})

test('the read covers the absolute anime season of a file with English only, also when an earlier episode is missing', async () => {
  const db = openNyaaDatabase(1)
  const episodes = [
    createEpisode(17, 1, { absoluteEpisodeNumber: 367, airDateUtc: '2026-10-11T15:00:00Z' }),
    { ...ENGLISH_ONLY, id: 17045, seasonNumber: 17, episodeNumber: 45, absoluteEpisodeNumber: 411 },
  ]
  const details = { ...DETAILS, title: 'Bleach', tvdbId: TVDB_IDS.bleach }
  const episodeFiles = [{ ...ENGLISH_FILE, seasonNumber: 17 }]
  const { services, getListAnidbIds } = createCaseServices({ status: 'ended', episodes, episodeFiles, details })

  await runRound(db, services)

  expect(getListAnidbIds()).toContain(BLEACH_KASHIN_TAN_ANIDB_ID)
})

test('a release that failed the gate with its current info hash is not downloaded again', async () => {
  const db = openTestDatabase({ followedSeriesIds: [101] })
  await runRound(db, createCaseServices({ status: 'ended' }).services)
  const judas = loadCandidates(db, SERIES_101).find((candidate) => candidate.title === LIST_TITLES.judas)!
  saveFailedAttempt(db, judas.id, JUDAS_HASH, 'The file has no known path to an episode.')
  const { services, downloadedUrls } = createCaseServices()

  await runRound(db, services)

  // The next release in the series sort is downloaded in place of the release that failed.
  expect(downloadedUrls).toEqual([getListRow(LIST_TITLES.subsPlease3).downloadUrl])
})

test('a release that failed the gate with an older torrent is downloaded when its torrent changed', async () => {
  const db = openTestDatabase({ followedSeriesIds: [101] })
  await runRound(db, createCaseServices({ status: 'ended' }).services)
  const judas = loadCandidates(db, SERIES_101).find((candidate) => candidate.title === LIST_TITLES.judas)!
  saveFailedAttempt(db, judas.id, 'a'.repeat(40), 'The file has no known path to an episode.')
  const { services, downloadedUrls } = createCaseServices()

  await runRound(db, services)

  expect(downloadedUrls).toEqual([getListRow(LIST_TITLES.judas).downloadUrl])
})

test('a release that the owner dismissed is not downloaded', async () => {
  const db = openTestDatabase({ followedSeriesIds: [101] })
  await runRound(db, createCaseServices({ status: 'ended' }).services)
  const judas = loadCandidates(db, SERIES_101).find((candidate) => candidate.title === LIST_TITLES.judas)!
  dismissCandidate(db, judas.id)
  const { services, downloadedUrls } = createCaseServices()

  await runRound(db, services)

  expect(downloadedUrls).toEqual([getListRow(LIST_TITLES.subsPlease3).downloadUrl])
})

test('a failed list read gives one failure in the state answer and no second list read in the round', async () => {
  // Both series ended, so the releases of the RSS feed start no download.
  const db = openTestDatabase({ followedSeriesIds: [101, 102] })
  const failure = new OwnerError('feed.animetosho.net answered with the status 503. Try the search again later.')
  const { services, urls, getListReadCount } = createCaseServices({ listAnswer: failure, status: 'ended' })
  const app = createApp({
    db,
    services,
    checkIntervalMinutes: 60,
    releaseSearches: createServiceReleaseSearches(db, services),
  })

  await runRound(db, services)

  expect(getListReadCount()).toBe(1)
  expect(urls.filter((url) => url.host === 'nyaa.si')).toHaveLength(2)
  expect(loadCandidates(db, SERIES_101).length).toBeGreaterThan(0)
  const answer = (await (await app.request('/api/state')).json()) as StateAnswer
  expect(answer.failedReads).toEqual([{ provider: 'nyaa', readName: 'list by AniDB id', errorText: failure.message }])
})

test('after a failed list read, the next round reads the list again also within the hour', async () => {
  const db = openTestDatabase({ followedSeriesIds: [101] })
  const failure = new OwnerError('feed.animetosho.net answered with the status 503.')
  const { services, getListReadCount, moveClockTo } = createCaseServices({ listAnswer: failure, status: 'ended' })
  const readTimes: NyaaReadTimes = new Map()

  await runRound(db, services, readTimes)
  moveClockTo(15)
  await runRound(db, services, readTimes)

  expect(getListReadCount()).toBe(2)
})

// Priorities. The file of the episode 3 has the library file 77. Its newest imported job decides its priority.

/** Episode 3 of season 2 aired 30 days before the round and has a file with English and Russian subtitles. */
const OLD_RUSSIAN_FILE = { ...ENGLISH_ONLY, airDateUtc: '2026-09-13T15:00:00Z' }
const RUSSIAN_FILE_77: EpisodeFile = { ...ENGLISH_FILE, subtitleLanguages: ['English', 'Russian'] }

function createJobOfEpisode3(fields: Partial<Job>): Job {
  return createJob({ id: 5, state: 'imported', episodeIds: [2003], ...fields })
}

test('nyaa replaces a file of a lower priority by a release that passes the gate, without the rules for subtitles and age', async () => {
  const db = openNyaaDatabase(1)
  const { services } = createCaseServices({ episodes: [WITH_FILE, OLD_RUSSIAN_FILE], episodeFiles: [RUSSIAN_FILE_77] })

  await runRound(db, services)

  expect(loadJobs(db).map(parseJob)).toMatchObject([{ infoHash: JUDAS_HASH, codes: ['S02E03'], isReplacement: true, origin: 'nyaa' }])
})

test('nyaa replaces no file of an equal priority and reads no list for it, when a source delivered the file', async () => {
  const source = createSource({ id: 1, priority: 1, seasons: [2] })
  const job = createJobOfEpisode3({ sourceId: 1 })
  const db = openNyaaDatabase(1, { sources: [source], jobs: [job] })
  const { services, urls } = createCaseServices({ episodes: [WITH_FILE, OLD_RUSSIAN_FILE], episodeFiles: [RUSSIAN_FILE_77] })

  await runRound(db, services)

  expect(urls).toEqual([])
  expect(loadJobs(db)).toHaveLength(1)
})

test('a disabled source still protects its file with its priority, and a higher nyaa priority replaces it', async () => {
  const source = createSource({ id: 1, priority: 2, seasons: [2], isPaused: true })
  const job = createJobOfEpisode3({ sourceId: 1 })
  const equal = openNyaaDatabase(2, { sources: [source], jobs: [job] })
  const higher = openNyaaDatabase(3, { sources: [source], jobs: [job] })
  const setup = { episodes: [WITH_FILE, OLD_RUSSIAN_FILE], episodeFiles: [RUSSIAN_FILE_77] }

  await runRound(equal, createCaseServices(setup).services)
  await runRound(higher, createCaseServices(setup).services)

  expect(loadJobs(equal)).toHaveLength(1)
  expect(loadJobs(higher).map((row) => row.origin)).toEqual([null, 'nyaa'])
})

test.each<[string, Partial<Job>, number, boolean]>([
  ['a one-off download of the owner has the priority 1', { origin: 'owner' }, 1, false],
  ['a one-off download of the owner is below the priority 2', { origin: 'owner' }, 2, true],
  ['the job of a deleted source has the priority 0', { origin: 'owner', siteName: 'exampletracker' }, 1, true],
  ['a nyaa job has the current priority of nyaa', { origin: 'nyaa' }, 1, false],
  ['an older job without a source has the priority 0', {}, 1, true],
])('nyaa: %s', async (_name, jobFields, nyaaPriority, isReplaced) => {
  const db = openNyaaDatabase(nyaaPriority, { jobs: [createJobOfEpisode3(jobFields)] })
  const { services } = createCaseServices({ episodes: [WITH_FILE, OLD_RUSSIAN_FILE], episodeFiles: [RUSSIAN_FILE_77] })

  await runRound(db, services)

  expect(loadJobs(db)).toHaveLength(isReplaced ? 2 : 1)
})

test('a newer failed job does not change who delivered the file', async () => {
  const imported = createJobOfEpisode3({ origin: 'owner' })
  const failed = createJob({ id: 6, state: 'failed', episodeIds: [2003], origin: 'nyaa', createdAt: '2026-10-11T08:00:00+00:00' })
  const db = openNyaaDatabase(1, { jobs: [imported, failed] })
  const { services } = createCaseServices({ episodes: [WITH_FILE, OLD_RUSSIAN_FILE], episodeFiles: [RUSSIAN_FILE_77] })

  await runRound(db, services)

  expect(loadJobs(db)).toHaveLength(2)
})

test('a library file with two episodes needs a lower priority than nyaa for each of them', async () => {
  const shared = [createEpisode(2, 2, { hasFile: true, episodeFileId: 77 }), createEpisode(2, 3, { hasFile: true, episodeFileId: 77 })]
  const jobOfFirst = createJob({ id: 5, state: 'imported', episodeIds: [2002], sourceId: 1 })
  const source = createSource({ id: 1, priority: 2, seasons: [2] })
  const equal = openNyaaDatabase(2, { sources: [source], jobs: [jobOfFirst] })
  const higher = openNyaaDatabase(3, { sources: [source], jobs: [jobOfFirst] })
  const setup = { episodes: shared, episodeFiles: [RUSSIAN_FILE_77] }

  const equalCase = createCaseServices(setup)
  await runRound(equal, equalCase.services)
  await runRound(higher, createCaseServices(setup).services)

  expect(equalCase.urls).toEqual([])
  expect(loadJobs(equal)).toHaveLength(1)
  expect(loadJobs(higher)).toHaveLength(2)
})

test('a file of the release over a missing episode and a file of an equal priority is not taken, and the release gets no failed mark', async () => {
  const db = openTestDatabase({ followedSeriesIds: [101] })
  const episodes = [OLD_MISSING, createEpisode(2, 2, { hasFile: true, episodeFileId: 80 }), NEW_MISSING]
  const bothEpisodes = [{ name: `${JUDAS_FOLDER}/[Judas] Dan Da Dan - S02E02-E03 [1080p].mkv`, size: 1000 }]
  const { services } = createCaseServices({ episodes, episodeFiles: [{ ...ENGLISH_FILE_77, id: 80 }], torrentFiles: bothEpisodes })

  await runRound(db, services)

  expect(loadJobs(db)).toEqual([])
  const failedTitles = loadCandidates(db, SERIES_101).flatMap((candidate) => (candidate.failedGateInfoHash === null ? [] : [candidate.title]))
  expect(failedTitles).not.toContain(LIST_TITLES.judas)
})

test('a disabled nyaa source gets no read and no job, also for a missing episode, and an enabled one reads and starts the job', async () => {
  const db = openNyaaDatabase(0)
  saveNyaaSettings(db, 101, { isEnabled: false })
  const { services, urls, downloadedUrls, moveClockTo } = createCaseServices()
  const readTimes: NyaaReadTimes = new Map()

  await runRound(db, services, readTimes)

  expect(urls).toEqual([])
  expect(loadJobs(db)).toEqual([])
  saveNyaaSettings(db, 101, { isEnabled: true })
  moveClockTo(1)
  await runRound(db, services, readTimes)
  expect(downloadedUrls).toHaveLength(1)
  expect(loadJobs(db)).toHaveLength(1)
})

test('nyaa started no job when the owner disabled it between the read and the start', async () => {
  const db = openNyaaDatabase(0)
  const { services, getListReadCount, downloadedUrls } = createCaseServices({
    onListRead: () => saveNyaaSettings(db, 101, { isEnabled: false }),
  })

  await runRound(db, services)

  expect(getListReadCount()).toBe(1)
  expect(downloadedUrls).toEqual([])
  expect(loadJobs(db)).toEqual([])
})

test('a change of the nyaa priority replaces a file at the next read, without a change of the release', async () => {
  const db = openNyaaDatabase(0)
  const { services, urls, moveClockTo } = createCaseServices({ episodes: [WITH_FILE, OLD_RUSSIAN_FILE], episodeFiles: [RUSSIAN_FILE_77] })
  const readTimes: NyaaReadTimes = new Map()

  await runRound(db, services, readTimes)
  expect(urls).toEqual([])
  saveNyaaSettings(db, 101, { priority: 1 })
  moveClockTo(60)
  await runRound(db, services, readTimes)

  expect(loadJobs(db)).toHaveLength(1)
  expect(loadJobs(db)[0]).toMatchObject({ origin: 'nyaa', isReplacement: true })
})

test('nyaa reads and replaces nothing for a higher priority when the watch state of the file is not unwatched', async () => {
  const db = openNyaaDatabase(1)
  const jellyfin = createJellyfinOfEpisodes(DETAILS.tvdbId, [WITH_FILE, OLD_RUSSIAN_FILE], [{ seasonNumber: 2, episodeNumber: 3 }])
  const { services, urls } = createCaseServices({ episodes: [OLD_RUSSIAN_FILE], episodeFiles: [RUSSIAN_FILE_77], jellyfin: jellyfin.client })

  await runRound(db, services)

  expect(urls).toEqual([])
  expect(loadJobs(db)).toEqual([])
})

test('a series that the owner disabled while the round works on another series gets no read', async () => {
  const db = openTestDatabase({ followedSeriesIds: [101, 102] })
  const { services, getListReadCount } = createCaseServices({
    status: 'ended',
    onListRead: () => saveNyaaSettings(db, 102, { isEnabled: false }),
  })

  await runRound(db, services)

  expect(getListReadCount()).toBe(1)
})

// A release that a library file blocks leaves its episodes to the next release of the same round.

/** A torrent with one folder and the given video files. The info hash comes from the record id. */
function createTorrentOfFiles(recordId: number, fileNames: string[]): Torrent {
  const folder = `Dan Da Dan ${recordId}`
  return {
    infoHash: recordId.toString(16).padStart(40, '0'),
    name: folder,
    comment: '',
    files: fileNames.map((name) => ({ name: `${folder}/${name}`, size: 1000 })),
  }
}

const FILE_OF_EPISODE_2 = 'Dan Da Dan - S02E02 [1080p].mkv'
const FILE_OF_EPISODE_3 = 'Dan Da Dan - S02E03 [1080p].mkv'
const FILE_OF_EPISODES_1_TO_3 = 'Dan Da Dan - S02E01-E03 [1080p].mkv'
const BOTH_EPISODES_23 = [{ name: `${JUDAS_FOLDER}/[Judas] Dan Da Dan - S02E02-E03 [1080p].mkv`, size: 1000 }]
const SUBS_PLEASE_3_URL = getListRow(LIST_TITLES.subsPlease3).downloadUrl!
const SUBS_PLEASE_2_URL = getListRow(LIST_TITLES.subsPlease2).downloadUrl!
const JUDAS_URL = getListRow(LIST_TITLES.judas).downloadUrl!
const OTHER_NAME_URL = getListRow(LIST_TITLES.otherName).downloadUrl!

function getJudasCandidate(db: Db) {
  return loadCandidates(db, SERIES_101).find((candidate) => candidate.title === LIST_TITLES.judas)
}

test.each([
  ['the library file has the priority of nyaa', 0, []],
  ['the owner watched the library file', 1, [{ seasonNumber: 2, episodeNumber: 2 }]],
] as const)('a release over a missing episode and a file that must stay, because %s, leaves the missing episode to the next release', async (_name, priority, watched) => {
  const db = openNyaaDatabase(priority)
  const episodes = [OLD_MISSING, createEpisode(2, 2, { hasFile: true, episodeFileId: 80 }), NEW_MISSING]
  const jellyfin = createJellyfinOfEpisodes(DETAILS.tvdbId, episodes, [...watched])
  const secondTorrent = createTorrentOfFiles(RECORD_IDS.subsPlease3, [FILE_OF_EPISODE_3])
  const { services, downloadedUrls } = createCaseServices({
    episodes,
    episodeFiles: [{ ...ENGLISH_FILE_77, id: 80 }],
    jellyfin: jellyfin.client,
    torrentFiles: BOTH_EPISODES_23,
    torrentsByUrl: { [SUBS_PLEASE_3_URL]: secondTorrent },
  })

  await runRound(db, services)

  expect(loadJobs(db).map(parseJob)).toMatchObject([{ infoHash: secondTorrent.infoHash, codes: ['S02E03'] }])
  expect(downloadedUrls).toEqual([JUDAS_URL, SUBS_PLEASE_3_URL])
  // The refused release gets no failed mark and stays a candidate.
  expect(getJudasCandidate(db)).toMatchObject({ failedGateInfoHash: null })
})

test('a round where every release is refused starts no job, and downloads each torrent one time', async () => {
  const db = openNyaaDatabase(0)
  const episodes = [OLD_MISSING, createEpisode(2, 2, { hasFile: true, episodeFileId: 80 }), NEW_MISSING]
  const { services, downloadedUrls } = createCaseServices({
    episodes,
    episodeFiles: [{ ...ENGLISH_FILE_77, id: 80 }],
    torrentFiles: BOTH_EPISODES_23,
  })

  await runRound(db, services)

  expect(loadJobs(db)).toEqual([])
  expect(downloadedUrls.toSorted()).toEqual([JUDAS_URL, SUBS_PLEASE_3_URL, OTHER_NAME_URL].toSorted())
  expect(loadCandidates(db, SERIES_101).filter((candidate) => candidate.failedGateInfoHash !== null)).toEqual([])
})

test('a refused release does not stop the job of another episode of the plan, and no episode gets two jobs', async () => {
  const db = openNyaaDatabase(0)
  // Episode 1 has a file that must stay. The first release for episode 3 holds the file of episodes 1 to 3.
  const episodes = [
    createEpisode(2, 1, { hasFile: true, episodeFileId: 80 }),
    createEpisode(2, 2, { airDateUtc: '2026-10-12T14:00:00Z' }),
    NEW_MISSING,
  ]
  const episodeTwoTorrent = createTorrentOfFiles(RECORD_IDS.subsPlease2, [FILE_OF_EPISODE_2])
  const episodeThreeTorrent = createTorrentOfFiles(RECORD_IDS.subsPlease3, [FILE_OF_EPISODE_3])
  const { services, downloadedUrls } = createCaseServices({
    episodes,
    episodeFiles: [{ ...ENGLISH_FILE_77, id: 80 }],
    torrentFiles: [{ name: `${JUDAS_FOLDER}/${FILE_OF_EPISODES_1_TO_3}`, size: 1000 }],
    torrentsByUrl: { [SUBS_PLEASE_2_URL]: episodeTwoTorrent, [SUBS_PLEASE_3_URL]: episodeThreeTorrent },
  })

  await runRound(db, services)

  expect(loadJobs(db).map(parseJob).map((job) => [job.infoHash, job.codes])).toEqual([
    [episodeTwoTorrent.infoHash, ['S02E02']],
    [episodeThreeTorrent.infoHash, ['S02E03']],
  ])
  expect(downloadedUrls).toEqual([SUBS_PLEASE_2_URL, JUDAS_URL, SUBS_PLEASE_3_URL])
})

// A nyaa job has the nyaa priority, also when its release belongs to a source without a topic.

/** A source with only a download link. The link is the link of the Judas release. */
const LINK_SOURCE = createSource({
  id: 1,
  priority: 5,
  seasons: [2],
  topicUrl: null,
  topicKey: null,
  downloadUrl: JUDAS_URL,
  infoHash: null,
})

test('a nyaa release that belongs to a source without a topic starts a job with the origin nyaa and the id of that source', async () => {
  const db = openNyaaDatabase(1, { sources: [LINK_SOURCE] })
  const { services } = createCaseServices()

  await runRound(db, services)

  expect(loadJobs(db)).toMatchObject([{ infoHash: JUDAS_HASH, origin: 'nyaa', sourceId: 1 }])
})

test('a file that a nyaa job with a source id delivered has the nyaa priority, so a release with a full Russian track replaces its English-only file', async () => {
  const imported = createJob({ id: 5, state: 'imported', episodeIds: [2003], origin: 'nyaa', sourceId: 1 })
  const db = openNyaaDatabase(1, { sources: [LINK_SOURCE], jobs: [imported] })
  const { services } = createCaseServices({ episodes: [WITH_FILE, ENGLISH_ONLY], episodeFiles: [ENGLISH_FILE] })

  await runRound(db, services)

  expect(loadJobs(db).map(parseJob).slice(1)).toMatchObject([{ infoHash: JUDAS_HASH, codes: ['S02E03'], isReplacement: true }])
})
