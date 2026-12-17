import { expect, test } from 'bun:test'
import type { Episode } from '../shared/episodes'
import { createEpisode, createLongSeries, createTwoSeasons } from '../shared/episodes.fixture'
import { saveFoundReleases } from './candidates'
import type { FoundRelease } from './candidates'
import { getMappingParameters } from './checks'
import { openTestDatabase } from './db.fixture'
import { OwnerError, toErrorAnswer } from './errors'
import { createJob } from './jobs.fixture'
import { parseJob } from './jobs'
import type { Numbering } from './mapping'
import {
  buildMoviePreview,
  buildPreviewAnswer,
  getNumberingInUse,
  getReleaseSeason,
  getRequestNumbering,
  getTopicUrl,
  getTorrentOrigin,
  previewRequestSchema,
  runPreview,
} from './preview'
import type { KeptPreviews, PreviewInput, PreviewRequest } from './preview'
import type { Provider } from './providers/provider'
import { createProviderRegistry } from './providers/registry'
import type { KeptRelease, SeriesSearchItem } from './release-search'
import { getWatchedNumbers, keepPageStates } from './page-watch-states.fixture'
import { INVENTED_TVDB_ID, createInventedJellyfin, createJellyfinOfEpisodes, createJellyfinOfEveryEpisode } from './jellyfin.fixture'
import type { InventedUserData } from './jellyfin.fixture'
import type { JellyfinClient } from './jellyfin'
import { createInventedProvider, createServices, failTheCase } from './services.fixture'
import type { Source } from './schema'
import { createSource } from './sources.fixture'
import { parseTitle } from './title-parser'
import { parseTorrent } from './torrent'
import type { Torrent } from './torrent'

const NOW = new Date('2026-10-13T08:00:00Z')
const MB = 1024 * 1024
const FOLDER = 'Moonlit Harbor S01 1080p'
const TOPIC_URL = 'https://exampletracker.org/forum/viewtopic.php?t=640001'
const JACKETT_KEY = 'k9x2m4q8w1z7r5t3v6y0b8n4c2j1h5g3'
const RUTRACKER_TOPIC_URL = 'https://rutracker.org/forum/viewtopic.php?t=6877836'
const DOWNLOAD_URL = `http://jackett:9117/dl/exampletracker/?jackett_apikey=${JACKETT_KEY}&path=aW52ZW50ZWQ`

/** The files stand against name order. The folder is the top folder of the torrent. */
const TORRENT: Torrent = {
  infoHash: 'c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00',
  name: FOLDER,
  comment: TOPIC_URL,
  files: [
    { name: `${FOLDER}/Moonlit Harbor - 02.mkv`, size: 700 * MB },
    { name: `${FOLDER}/Moonlit Harbor - 01.mkv`, size: 650 * MB },
    { name: `${FOLDER}/Moonlit Harbor - 01.rus.ass`, size: 40000 },
    { name: `${FOLDER}/Fonts/Harbor.ttf`, size: 250000 },
    { name: `${FOLDER}/Extras.zip`, size: 200 * MB },
    { name: `${FOLDER}/Moonlit Harbor - 02v2.mkv`, size: 705 * MB },
    { name: `${FOLDER}/Moonlit Harbor - 03.mkv`, size: 710 * MB },
    { name: `${FOLDER}/Moonlit Harbor - 09.mkv`, size: 715 * MB },
  ],
}

/** Season 1 has three aired episodes, and episode 3 has a file. The special has no absolute number. */
const EPISODES = [createEpisode(1, 2), createEpisode(1, 1), createEpisode(1, 3, { hasFile: true }), createEpisode(0, 1)]

function createInput(fields: Partial<PreviewInput> = {}): PreviewInput {
  return {
    torrent: TORRENT,
    kept: { topicUrl: TOPIC_URL, downloadUrl: null },
    seriesTitles: ['Moonlit Harbor'],
    episodes: EPISODES,
    releaseSeason: 1,
    animeSeason: null,
    // The parser of file names lives in Sonarr, so its readings enter every case as fixed values.
    sonarrReadings: {},
    numbering: { kind: 'automatic' },
    numberingOrigin: null,
    source: null,
    jobs: [],
    now: NOW,
    ...fields,
  }
}

function getVideo(answer: ReturnType<typeof buildPreviewAnswer>, fileName: string) {
  return answer.files.find((file) => file.path === `${FOLDER}/${fileName}`)!.video!
}

test('the answer has the facts of the torrent', () => {
  const answer = buildPreviewAnswer(createInput())

  expect(answer).toMatchObject({
    infoHash: 'c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00',
    releaseName: 'Moonlit Harbor S01 1080p',
    topicUrl: TOPIC_URL,
    // 650 + 700 + 705 + 710 + 715 + 200 MB and 290000 bytes.
    totalSize: 3680 * MB + 290000,
    fileCount: 8,
    releaseSeason: 1,
    sourceId: null,
  })
})

test('the answer lists every file in name order with its path, its size and its kind', () => {
  const answer = buildPreviewAnswer(createInput())

  expect(answer.files.map(({ path, size, kind, videoPath }) => ({ path, size, kind, videoPath }))).toEqual([
    // A file of more than 100 MB that belongs to no video never downloads.
    { path: `${FOLDER}/Extras.zip`, size: 200 * MB, kind: 'other', videoPath: null },
    { path: `${FOLDER}/Fonts/Harbor.ttf`, size: 250000, kind: 'shared', videoPath: null },
    { path: `${FOLDER}/Moonlit Harbor - 01.mkv`, size: 650 * MB, kind: 'video', videoPath: null },
    {
      path: `${FOLDER}/Moonlit Harbor - 01.rus.ass`,
      size: 40000,
      kind: 'sidecar',
      videoPath: `${FOLDER}/Moonlit Harbor - 01.mkv`,
    },
    { path: `${FOLDER}/Moonlit Harbor - 02.mkv`, size: 700 * MB, kind: 'video', videoPath: null },
    { path: `${FOLDER}/Moonlit Harbor - 02v2.mkv`, size: 705 * MB, kind: 'video', videoPath: null },
    { path: `${FOLDER}/Moonlit Harbor - 03.mkv`, size: 710 * MB, kind: 'video', videoPath: null },
    { path: `${FOLDER}/Moonlit Harbor - 09.mkv`, size: 715 * MB, kind: 'video', videoPath: null },
  ])
  expect(answer.files.filter((file) => file.kind !== 'video').every((file) => file.video === null)).toBe(true)
})

test('a video has the result of the mapping rules, the code of its link and its place in the default selection', () => {
  const answer = buildPreviewAnswer(createInput())

  expect(getVideo(answer, 'Moonlit Harbor - 01.mkv')).toEqual({
    kind: 'episodeFile',
    extraCause: null,
    firstVersionPath: null,
    bareNumbers: [1],
    numbersOfExplicitCode: [],
    version: null,
    episodes: [{ seasonNumber: 1, episodeNumber: 1 }],
    reading: { way: 'bareNumberWithSeason', seasonNumber: 1, seasonOrigin: 'releaseName' },
    isLinkedThroughNumbering: true,
    nameSeason: null,
    reason: null,
    code: 'S01E01',
    isSelected: true,
  })
})

test('a video without a link has no code, is not selected and carries its reason', () => {
  const video = getVideo(buildPreviewAnswer(createInput()), 'Moonlit Harbor - 09.mkv')

  expect(video).toMatchObject({
    episodes: [],
    code: null,
    isSelected: false,
    reason: { kind: 'noSuchEpisode', seasonNumber: 1, episodeNumber: 9, seasonOrigin: 'releaseName' },
  })
})

test('a file whose episode has a file in Sonarr is not selected', () => {
  const video = getVideo(buildPreviewAnswer(createInput()), 'Moonlit Harbor - 03.mkv')

  expect(video).toMatchObject({ code: 'S01E03', isSelected: false })
})

function createPackTorrent(codes: readonly string[]): Torrent {
  const folder = 'Moonlit Harbor S01-S03 1080p'
  return { ...TORRENT, name: folder, files: codes.map((code) => ({ name: `${folder}/Moonlit Harbor ${code}.mkv`, size: 700 * MB })) }
}

function getSelection(answer: ReturnType<typeof buildPreviewAnswer>) {
  return answer.files.map((file) => [file.video?.code, file.video?.isSelected])
}

test('the preview of a replacement selects every episode of a season with files, and no file of an unmonitored season', () => {
  const torrent = createPackTorrent(['S01E01', 'S01E02', 'S02E01'])
  const episodes = [
    createEpisode(1, 1, { hasFile: true }),
    createEpisode(1, 2, { hasFile: true }),
    createEpisode(2, 1, { hasFile: true, monitored: false }),
  ]

  const answer = buildPreviewAnswer(createInput({ torrent, episodes, releaseSeason: null, replacementSeasons: [1, 2] }))

  expect(getSelection(answer)).toEqual([
    ['S01E01', true],
    ['S01E02', true],
    ['S02E01', false],
  ])
})

test('the preview of a replacement of one season selects no file of another season that has files', () => {
  const torrent = createPackTorrent(['S01E01', 'S02E01', 'S02E02', 'S03E01'])
  const episodes = [
    createEpisode(1, 1, { hasFile: true }),
    createEpisode(2, 1, { hasFile: true }),
    createEpisode(2, 2, { hasFile: true }),
    createEpisode(3, 1, { hasFile: true }),
  ]

  const answer = buildPreviewAnswer(createInput({ torrent, episodes, releaseSeason: null, replacementSeasons: [2] }))

  expect(getSelection(answer)).toEqual([
    ['S01E01', false],
    ['S02E01', true],
    ['S02E02', true],
    ['S03E01', false],
  ])
})

test('a first version and its second version are never both selected', () => {
  const answer = buildPreviewAnswer(createInput())

  const firstVersion = getVideo(answer, 'Moonlit Harbor - 02.mkv')
  expect(firstVersion).toMatchObject({ kind: 'episodeFile', code: 'S01E02', isSelected: true })
  expect(getVideo(answer, 'Moonlit Harbor - 02v2.mkv')).toMatchObject({
    kind: 'secondVersion',
    firstVersionPath: `${FOLDER}/Moonlit Harbor - 02.mkv`,
    version: 2,
    code: 'S01E02',
    isSelected: false,
  })
})

test('an episode that a downloading job covers has the status downloading, and its file is not selected', () => {
  // The id of an episode in the fixture is its season number times 1000 plus its episode number.
  const jobs = [
    createJob({ id: 1, state: 'downloading', episodeIds: [1002] }),
    createJob({ id: 2, state: 'failed', episodeIds: [1001] }),
  ].map(parseJob)
  const answer = buildPreviewAnswer(createInput({ jobs }))

  expect(answer.episodes.find((episode) => episode.code === 'S01E02')!.status).toBe('downloading')
  expect(answer.episodes.find((episode) => episode.code === 'S01E01')!.status).toBe('missing')
  expect(getVideo(answer, 'Moonlit Harbor - 02.mkv').isSelected).toBe(false)
  expect(getVideo(answer, 'Moonlit Harbor - 02v2.mkv').isSelected).toBe(false)
  expect(getVideo(answer, 'Moonlit Harbor - 01.mkv').isSelected).toBe(true)
})

test('the episode list is sorted and has the code, the status and the absolute number of each episode', () => {
  const answer = buildPreviewAnswer(createInput())

  expect(answer.episodes).toEqual([
    { seasonNumber: 0, episodeNumber: 1, code: 'S00E01', status: 'missing', absoluteNumber: null },
    { seasonNumber: 1, episodeNumber: 1, code: 'S01E01', status: 'missing', absoluteNumber: 1 },
    { seasonNumber: 1, episodeNumber: 2, code: 'S01E02', status: 'missing', absoluteNumber: 2 },
    { seasonNumber: 1, episodeNumber: 3, code: 'S01E03', status: 'have', absoluteNumber: 3 },
  ])
})

test('every link of the answer names an episode of the episode list', () => {
  const answer = buildPreviewAnswer(createInput())
  const listedCodes = new Set(answer.episodes.map((episode) => episode.code))
  const linkedCodes = answer.files.flatMap((file) => (file.video?.code == null ? [] : [file.video.code]))

  expect(linkedCodes).toEqual(['S01E01', 'S01E02', 'S01E02', 'S01E03'])
  expect(linkedCodes.every((code) => listedCodes.has(code))).toBe(true)
})

test('under Automatic the answer says where the season came from and which numbering that gives', () => {
  const answer = buildPreviewAnswer(createInput())

  expect(answer.numbering).toEqual({ kind: 'automatic' })
  expect(answer.automatic).toEqual({
    origin: 'releaseName',
    numbering: { kind: 'season', seasonNumber: 1, isChosenByOwner: false },
  })
})

test('a numbering of the request is the numbering in use, and the answer then reports no origin', () => {
  // Season 1 has no episode 9, and the release name does not count under a chosen season.
  const numbering = { kind: 'season', seasonNumber: 1, isChosenByOwner: true } as const

  const answer = buildPreviewAnswer(createInput({ numbering, releaseSeason: 4 }))

  expect(answer.numbering).toEqual(numbering)
  expect(answer.automatic).toBeNull()
  expect(answer.releaseSeason).toBe(4)
  expect(getVideo(answer, 'Moonlit Harbor - 01.mkv').reading).toEqual({
    way: 'bareNumberWithSeason',
    seasonNumber: 1,
    seasonOrigin: 'numbering',
  })
})

test.each([
  ['Moonlit Harbor S02 1080p', null, 2],
  ['Moonlit Harbor 1080p', 'Moonlit Harbor / S3E1-4 of 12 [JAP+Sub] [2026, WEB-DL] [1080p]', 3],
  ['Moonlit Harbor S02 1080p', 'Moonlit Harbor / S3E1-4 of 12 [JAP+Sub] [2026, WEB-DL] [1080p]', 2],
  ['Moonlit Harbor 2026 1080p', null, null],
  ['Moonlit Harbor S01-S02 1080p', null, null],
])('the torrent name %p and the topic title %p give the release season %p', (torrentName, topicTitle, season) => {
  const topicFacts = topicTitle === null ? null : parseTitle(topicTitle, 'rutracker')

  expect(getReleaseSeason(torrentName, topicFacts)).toBe(season)
})

test('a torrent with a topic link can be followed', () => {
  expect(buildPreviewAnswer(createInput())).toMatchObject({ topicUrl: TOPIC_URL, canBeFollowed: true })
})

test('a torrent without a topic link and without a download link cannot be followed', () => {
  const answer = buildPreviewAnswer(createInput({ kept: { topicUrl: null, downloadUrl: null } }))

  expect(answer).toMatchObject({ topicUrl: null, canBeFollowed: false })
})

test('a torrent that a download link served can be followed, and the answer holds neither the link nor its key', () => {
  const answer = buildPreviewAnswer(createInput({ kept: { topicUrl: null, downloadUrl: DOWNLOAD_URL } }))
  const answerText = JSON.stringify(answer)

  expect(answer.canBeFollowed).toBe(true)
  expect(answerText).not.toContain(JACKETT_KEY)
  expect(answerText).not.toContain('jackett')
  expect(answerText).not.toContain('/dl/')
})

const INFO_HASH = '6df940d4d7a9b2ee26f994fb5a2ada787be46b5c'
const MAGNET_LINK = 'magnet:?xt=urn:btih:6DF940D4D7A9B2EE26F994FB5A2ADA787BE46B5C&dn=Moonlit+Harbor+S01'
const FILE_INPUT = { kind: 'torrentFile', data: 'ZDQ6aW5mb2U=' } as const
const MAGNET_INPUT = { kind: 'magnet', url: MAGNET_LINK } as const
const QBITTORRENT_INPUT = { kind: 'qbittorrent', infoHash: INFO_HASH } as const

test('the topic link is the input link, or else the comment of the file, or else the comment of qBittorrent', () => {
  const inputLink = 'https://exampletracker.org/forum/viewtopic.php?t=1'
  const fileComment = 'https://exampletracker.org/forum/viewtopic.php?t=4'
  const qbittorrentComment = 'https://exampletracker.org/forum/viewtopic.php?t=5'

  expect(getTopicUrl({ kind: 'link', url: inputLink }, fileComment, qbittorrentComment)).toBe(inputLink)
  expect(getTopicUrl(FILE_INPUT, fileComment, qbittorrentComment)).toBe(fileComment)
  expect(getTopicUrl(undefined, fileComment, '')).toBe(fileComment)
  expect(getTopicUrl(QBITTORRENT_INPUT, '', qbittorrentComment)).toBe(qbittorrentComment)
  expect(getTopicUrl(MAGNET_INPUT, '', qbittorrentComment)).toBe(qbittorrentComment)
})

test('a link or a comment without a topic key does not count as the topic link of a preview', () => {
  const noTopic = 'Released by the invented group'
  const forumLink = 'https://exampletracker.org/forum/index.php'

  expect(getTopicUrl({ kind: 'link', url: DOWNLOAD_URL }, TOPIC_URL, '')).toBe(TOPIC_URL)
  expect(getTopicUrl({ kind: 'link', url: forumLink }, TOPIC_URL, '')).toBe(TOPIC_URL)
  expect(getTopicUrl({ kind: 'link', url: DOWNLOAD_URL }, noTopic, TOPIC_URL)).toBe(TOPIC_URL)
  expect(getTopicUrl({ kind: 'link', url: DOWNLOAD_URL }, noTopic, noTopic)).toBeNull()
  expect(getTopicUrl({ kind: 'link', url: DOWNLOAD_URL }, '', '')).toBeNull()
  // A magnet link is no topic link, also when its host and a parameter give a topic key.
  const magnetLinkWithHost = `magnet://exampletracker.org/?xt=urn:btih:${INFO_HASH}&t=640001`
  expect(getTopicUrl({ kind: 'magnet', url: magnetLinkWithHost }, '', '')).toBeNull()
})

test('a preview request needs a series and accepts a torrent file as base64 text', () => {
  const request = { seriesId: 101, input: FILE_INPUT }

  expect(previewRequestSchema.parse(request)).toEqual(request)
  expect(previewRequestSchema.safeParse({ input: FILE_INPUT }).success).toBe(false)
  expect(previewRequestSchema.safeParse({ seriesId: '101', input: FILE_INPUT }).success).toBe(false)
  const withInput = (input: unknown) => previewRequestSchema.safeParse({ seriesId: 101, input })
  expect(withInput({ kind: 'link', url: TOPIC_URL }).success).toBe(true)
  expect(withInput({ kind: 'link' }).success).toBe(false)
  expect(withInput({ kind: 'torrentFile', data: 'not base64!' }).success).toBe(false)
  expect(withInput({ kind: 'unknownKind', data: 'ZA==' }).success).toBe(false)
  expect(previewRequestSchema.safeParse({ seriesId: 101, input: FILE_INPUT, infoHash: 'C0FFEE' }).success).toBe(false)
})

test('a preview request accepts a magnet link and the info hash of a torrent in qBittorrent', () => {
  const withInput = (input: unknown) => previewRequestSchema.safeParse({ seriesId: 101, input })

  expect(withInput(MAGNET_INPUT).success).toBe(true)
  expect(withInput(QBITTORRENT_INPUT).success).toBe(true)
  expect(withInput({ kind: 'magnet' }).success).toBe(false)
  expect(withInput({ kind: 'qbittorrent', infoHash: 'C0FFEE' }).success).toBe(false)
  expect(withInput({ kind: 'qbittorrent', infoHash: INFO_HASH.toUpperCase() }).success).toBe(false)
})

test('a request without an input is refused with the ways to give one', () => {
  const request = previewRequestSchema.parse({ seriesId: 101 })

  expect(() => getTorrentOrigin(request, undefined)).toThrow(
    'Paste a magnet link or a link, choose a .torrent file or pick a torrent from qBittorrent.',
  )
})

/** The bytes that the server has for the request, as text. */
function getOriginText(...parameters: Parameters<typeof getTorrentOrigin>): string {
  const origin = getTorrentOrigin(...parameters)
  if (origin.kind !== 'bytes') throw new Error('The server has no bytes for this request.')
  return new TextDecoder().decode(origin.torrentBytes)
}

test('the bytes of a torrent file come from the base64 text of the request, and no link served them', () => {
  const request = previewRequestSchema.parse({ seriesId: 101, input: FILE_INPUT })

  expect(getOriginText(request, undefined)).toBe('d4:infoe')
  expect(getTorrentOrigin(request, undefined)).toMatchObject({ kind: 'bytes', downloadUrl: null })
})

test('an empty file gives no bytes, so the parser of torrent files refuses it', () => {
  const request = previewRequestSchema.parse({ seriesId: 101, input: { kind: 'torrentFile', data: '' } })
  const origin = getTorrentOrigin(request, undefined)

  expect(origin.kind).toBe('bytes')
  expect(() => parseTorrent((origin as { torrentBytes: Uint8Array }).torrentBytes)).toThrow(
    'The data is not a valid .torrent file.',
  )
})

test('a later preview uses the bytes that the server kept, and reads the input again when it kept none', () => {
  const request = previewRequestSchema.parse({ seriesId: 101, input: FILE_INPUT, infoHash: TORRENT.infoHash })
  const keptBytes = new TextEncoder().encode('d4:infod4:name4:kepte')
  const kept = { torrentBytes: keptBytes, releaseName: 'kept', topicUrl: null, downloadUrl: null }

  expect(getTorrentOrigin(request, kept)).toEqual({ kind: 'bytes', torrentBytes: keptBytes, downloadUrl: null })
  expect(getOriginText(request, { ...kept, torrentBytes: null })).toBe('d4:infoe')
})

const LINK_INPUT = { kind: 'link', url: TOPIC_URL } as const

test('the torrent of a link is downloaded from that link', () => {
  const request = previewRequestSchema.parse({ seriesId: 101, input: LINK_INPUT })

  expect(getTorrentOrigin(request, undefined)).toEqual({ kind: 'link', url: TOPIC_URL })
})

test('a later preview of a link uses the kept bytes with the link that served them, and downloads nothing', () => {
  const request = previewRequestSchema.parse({ seriesId: 101, input: LINK_INPUT, infoHash: TORRENT.infoHash })
  const keptBytes = new TextEncoder().encode('d4:infod4:name4:kepte')
  const kept = { torrentBytes: keptBytes, releaseName: 'kept', topicUrl: TOPIC_URL, downloadUrl: DOWNLOAD_URL }

  expect(getTorrentOrigin(request, kept)).toEqual({ kind: 'bytes', torrentBytes: keptBytes, downloadUrl: DOWNLOAD_URL })
})

test('a later preview of a link downloads from the same link again when the server kept no preview', () => {
  const request = previewRequestSchema.parse({ seriesId: 101, input: LINK_INPUT, infoHash: TORRENT.infoHash })

  expect(getTorrentOrigin(request, undefined)).toEqual({ kind: 'link', url: TOPIC_URL })
})

test('the torrent of a magnet link is asked from qBittorrent under the info hash of the link', () => {
  const request = previewRequestSchema.parse({ seriesId: 101, input: MAGNET_INPUT })

  expect(getTorrentOrigin(request, undefined)).toEqual({ kind: 'magnet', url: MAGNET_LINK, infoHash: INFO_HASH })
})

test('a magnet link without a BitTorrent v1 info hash is refused', () => {
  const input = { kind: 'magnet', url: 'magnet:?dn=Moonlit+Harbor+S01' }
  const request = previewRequestSchema.parse({ seriesId: 101, input })

  expect(() => getTorrentOrigin(request, undefined)).toThrow('The magnet link has no BitTorrent v1 info hash.')
})

test('a torrent in qBittorrent is read there under the info hash of the input', () => {
  const request = previewRequestSchema.parse({ seriesId: 101, input: QBITTORRENT_INPUT })

  expect(getTorrentOrigin(request, undefined)).toEqual({ kind: 'qbittorrent', infoHash: INFO_HASH })
})

test('a later preview of a magnet link uses the kept bytes, so it works when qBittorrent has no such torrent', () => {
  const request = previewRequestSchema.parse({ seriesId: 101, input: MAGNET_INPUT, infoHash: INFO_HASH })
  const keptBytes = new TextEncoder().encode('d4:infod4:name4:kepte')
  const kept = { torrentBytes: keptBytes, releaseName: 'kept', topicUrl: null, downloadUrl: null }

  expect(getTorrentOrigin(request, kept)).toEqual({ kind: 'bytes', torrentBytes: keptBytes, downloadUrl: null })
})

test('a later preview without kept bytes reads the first input again and never the info hash of the request', () => {
  // The preview of an entry of qBittorrent keeps no bytes. After a restart the server keeps no preview at all.
  const keptEntry = { torrentBytes: null, releaseName: 'kept', topicUrl: null, downloadUrl: null }
  const withInput = (input: unknown) => previewRequestSchema.parse({ seriesId: 101, input, infoHash: TORRENT.infoHash })
  const magnetOrigin = { kind: 'magnet', url: MAGNET_LINK, infoHash: INFO_HASH } as const

  expect(getTorrentOrigin(withInput(MAGNET_INPUT), keptEntry)).toEqual(magnetOrigin)
  expect(getTorrentOrigin(withInput(MAGNET_INPUT), undefined)).toEqual(magnetOrigin)
  expect(getTorrentOrigin(withInput(QBITTORRENT_INPUT), keptEntry)).toEqual(QBITTORRENT_INPUT)
  expect(getTorrentOrigin(withInput(QBITTORRENT_INPUT), undefined)).toEqual(QBITTORRENT_INPUT)
  expect(getTorrentOrigin(withInput(LINK_INPUT), keptEntry)).toEqual({ kind: 'link', url: TOPIC_URL })
})

test.each([
  [{}, { kind: 'automatic' }],
  [{ numbering: { kind: 'automatic' }, isNumberingChosenByOwner: true }, { kind: 'automatic' }],
  [
    { numbering: { kind: 'season', seasonNumber: 2 }, isNumberingChosenByOwner: true },
    { kind: 'season', seasonNumber: 2, isChosenByOwner: true },
  ],
  // A numbering without the flag is a default, for example the season of a release search.
  [
    { numbering: { kind: 'season', seasonNumber: 2 } },
    { kind: 'season', seasonNumber: 2, isChosenByOwner: false },
  ],
  [
    {
      numbering: { kind: 'absolute', startEpisode: { seasonNumber: 17, episodeNumber: 14 } },
      isNumberingChosenByOwner: true,
    },
    { kind: 'absolute', startEpisode: { seasonNumber: 17, episodeNumber: 14 }, isChosenByOwner: true },
  ],
] as const)('the request fields %p give the numbering %p', (fields, numbering) => {
  const request = previewRequestSchema.parse({ seriesId: 101, input: FILE_INPUT, ...fields })

  expect(getRequestNumbering(request)).toEqual(numbering)
})

const SEASON_TWO_OF_A_SEARCH = { numbering: { kind: 'season', seasonNumber: 2 } } as const
const STORED_ABSOLUTE_NUMBERS: Numbering = {
  kind: 'absolute',
  startEpisode: { seasonNumber: 1, episodeNumber: 1 },
  isChosenByOwner: false,
}

const AUTOMATIC: Numbering = { kind: 'automatic' }

function parseRequest(fields: object) {
  return previewRequestSchema.parse({ seriesId: 101, input: FILE_INPUT, ...fields })
}

test('the choice of the owner wins over the stored numbering of a source', () => {
  const seasonOne = parseRequest({ numbering: { kind: 'season', seasonNumber: 1 }, isNumberingChosenByOwner: true })
  const automatic = parseRequest({ numbering: { kind: 'automatic' }, isNumberingChosenByOwner: true })

  expect(getNumberingInUse(seasonOne, STORED_ABSOLUTE_NUMBERS)).toEqual({
    numbering: { kind: 'season', seasonNumber: 1, isChosenByOwner: true },
    origin: null,
  })
  expect(getNumberingInUse(automatic, STORED_ABSOLUTE_NUMBERS)).toEqual({ numbering: AUTOMATIC, origin: null })
})

test('a confirmed stored numbering wins over the default of a release search and has the origin source', () => {
  const { numbering, origin } = getNumberingInUse(parseRequest(SEASON_TWO_OF_A_SEARCH), STORED_ABSOLUTE_NUMBERS)

  expect(numbering).toEqual(STORED_ABSOLUTE_NUMBERS)
  expect(origin).toBe('source')
  // The series has no season 2, so only an absolute number gives the file its episode.
  const answer = buildPreviewAnswer(createInput({ numbering, releaseSeason: null }))
  const video = getVideo(answer, 'Moonlit Harbor - 02.mkv')
  expect(video).toMatchObject({ code: 'S01E02', reading: { way: 'absoluteNumber' } })
})

test('a stored numbering wins over a request that names no numbering', () => {
  expect(getNumberingInUse(parseRequest({}), STORED_ABSOLUTE_NUMBERS)).toEqual({
    numbering: STORED_ABSOLUTE_NUMBERS,
    origin: 'source',
  })
})

test('the default of the request wins without a source and for a source with an unconfirmed numbering', () => {
  const seasonTwo = { numbering: { kind: 'season', seasonNumber: 2, isChosenByOwner: false }, origin: null } as const

  expect(getNumberingInUse(parseRequest(SEASON_TWO_OF_A_SEARCH), null)).toEqual(seasonTwo)
  // A source with an unconfirmed numbering stores 'Automatic'.
  expect(getNumberingInUse(parseRequest(SEASON_TWO_OF_A_SEARCH), AUTOMATIC)).toEqual(seasonTwo)
})

test('without a choice, a stored numbering and a default the numbering is Automatic', () => {
  expect(getNumberingInUse(parseRequest({}), null)).toEqual({ numbering: AUTOMATIC, origin: null })
  expect(getNumberingInUse(parseRequest({}), AUTOMATIC)).toEqual({ numbering: AUTOMATIC, origin: null })
})

test('the default of a request never wins over a season folder, and the choice of the owner does', () => {
  const torrent: Torrent = {
    ...TORRENT,
    files: [
      { name: `${FOLDER}/Season 1/Moonlit Harbor - 02.mkv`, size: 700 * MB },
      { name: `${FOLDER}/Moonlit Harbor - 02.mkv`, size: 700 * MB },
    ],
  }
  const episodes = [createEpisode(1, 1), createEpisode(1, 2), createEpisode(2, 1), createEpisode(2, 2)]
  const getCodes = (fields: object) => {
    const { numbering } = getNumberingInUse(parseRequest(fields), null)
    const answer = buildPreviewAnswer(createInput({ torrent, episodes, numbering, releaseSeason: null }))
    return Object.fromEntries(answer.files.map((file) => [file.path.slice(FOLDER.length + 1), file.video!.code]))
  }

  expect(getCodes(SEASON_TWO_OF_A_SEARCH)).toEqual({
    'Moonlit Harbor - 02.mkv': 'S02E02',
    'Season 1/Moonlit Harbor - 02.mkv': 'S01E02',
  })
  expect(getCodes({ ...SEASON_TWO_OF_A_SEARCH, isNumberingChosenByOwner: true })).toEqual({
    'Moonlit Harbor - 02.mkv': 'S02E02',
    'Season 1/Moonlit Harbor - 02.mkv': 'S02E02',
  })
})

const SEARCH_RESULT_INPUT = { kind: 'searchResult', id: 7 } as const

test('the topic link of a search result counts after an input link and before the comments', () => {
  const resultTopic = 'https://exampletracker.org/forum/viewtopic.php?t=2'
  const fileComment = 'https://exampletracker.org/forum/viewtopic.php?t=4'
  const infoLink = 'https://exampletracker.org/details/640001'

  expect(getTopicUrl(SEARCH_RESULT_INPUT, fileComment, '', resultTopic)).toBe(resultTopic)
  expect(getTopicUrl({ kind: 'link', url: TOPIC_URL }, fileComment, '', resultTopic)).toBe(TOPIC_URL)
  // A topic link without a topic key does not count, for example the info link of an indexer.
  expect(getTopicUrl(SEARCH_RESULT_INPUT, fileComment, '', infoLink)).toBe(fileComment)
  expect(getTopicUrl(SEARCH_RESULT_INPUT, '', '', null)).toBeNull()
})

test('the torrent of a search result comes from its kept link, and the request names no link', () => {
  const request = previewRequestSchema.parse({ seriesId: 101, input: SEARCH_RESULT_INPUT })
  const withDownloadLink = { row: { downloadUrl: DOWNLOAD_URL } }
  const withMagnetLink = { row: { downloadUrl: MAGNET_LINK } }

  expect(getTorrentOrigin(request, undefined, withDownloadLink)).toEqual({ kind: 'link', url: DOWNLOAD_URL })
  expect(getTorrentOrigin(request, undefined, withMagnetLink)).toEqual({
    kind: 'magnet',
    url: MAGNET_LINK,
    infoHash: INFO_HASH,
  })
})

const KEPT_BYTES = new TextEncoder().encode('d4:infod4:name4:kepte')
const KEPT_PREVIEW = { torrentBytes: KEPT_BYTES, releaseName: 'kept', topicUrl: null, downloadUrl: null }

test('a later preview of a search result uses the bytes that the server kept', () => {
  const request = previewRequestSchema.parse({ seriesId: 101, input: SEARCH_RESULT_INPUT, infoHash: INFO_HASH })
  const keptRelease = { row: { downloadUrl: MAGNET_LINK } }

  expect(getTorrentOrigin(request, KEPT_PREVIEW, keptRelease)).toEqual({
    kind: 'bytes',
    torrentBytes: KEPT_BYTES,
    downloadUrl: null,
  })
})

test('the preview of a search result that the server no longer keeps is refused with status 400', () => {
  const request = previewRequestSchema.parse({ seriesId: 101, input: SEARCH_RESULT_INPUT, infoHash: INFO_HASH })
  let refusal: unknown
  try {
    // The server kept the bytes of the torrent, and the result is still refused.
    getTorrentOrigin(request, KEPT_PREVIEW, undefined)
  } catch (error) {
    refusal = error
  }

  expect(toErrorAnswer(refusal, [])).toEqual({
    status: 400,
    body: { error: 'The service no longer holds this search result. Search again, then preview a release.' },
  })
})

test('the default of a release search gives Season N with the flag chosen by the owner off', () => {
  const request = parseRequest({ input: SEARCH_RESULT_INPUT, ...SEASON_TWO_OF_A_SEARCH })
  const { numbering } = getNumberingInUse(request, null)
  const episodes = [createEpisode(1, 1), createEpisode(1, 2), createEpisode(2, 1), createEpisode(2, 2)]

  // The release name gives season 1. The default of the search takes the place of that season.
  const answer = buildPreviewAnswer(createInput({ episodes, numbering, releaseSeason: 1 }))

  expect(answer.numbering).toEqual({ kind: 'season', seasonNumber: 2, isChosenByOwner: false })
  expect(answer.automatic).toBeNull()
  expect(getVideo(answer, 'Moonlit Harbor - 02.mkv').code).toBe('S02E02')
})

const SOURCE_INPUT = { kind: 'source', sourceId: 5 } as const

test('a preview request accepts the id of a source as its input', () => {
  const withInput = (input: unknown) => previewRequestSchema.safeParse({ seriesId: 101, input })

  expect(withInput(SOURCE_INPUT).success).toBe(true)
  expect(withInput({ kind: 'source' }).success).toBe(false)
  expect(withInput({ kind: 'source', sourceId: '5' }).success).toBe(false)
  expect(withInput({ kind: 'source', sourceId: 5.5 }).success).toBe(false)
})

test('the torrent of a source is fetched again, and a later preview uses the bytes that the server kept', () => {
  const request = previewRequestSchema.parse({ seriesId: 101, input: SOURCE_INPUT, infoHash: INFO_HASH })

  expect(getTorrentOrigin(request, undefined)).toEqual({ kind: 'source', sourceId: 5 })
  const origin = getTorrentOrigin(request, KEPT_PREVIEW)
  expect(origin).toEqual({ kind: 'bytes', torrentBytes: KEPT_BYTES, downloadUrl: null })
})

test('the topic link of a source counts after an input link and before the comments', () => {
  const sourceTopic = 'https://exampletracker.org/forum/viewtopic.php?t=2'
  const fileComment = 'https://exampletracker.org/forum/viewtopic.php?t=4'
  const linkWithoutTopic = 'https://exampletracker.org/forum/index.php'

  expect(getTopicUrl(SOURCE_INPUT, fileComment, '', sourceTopic)).toBe(sourceTopic)
  expect(getTopicUrl({ kind: 'link', url: TOPIC_URL }, fileComment, '', sourceTopic)).toBe(TOPIC_URL)
  expect(getTopicUrl(SOURCE_INPUT, fileComment, '', linkWithoutTopic)).toBe(fileComment)
  expect(getTopicUrl(SOURCE_INPUT, '', '', null)).toBeNull()
})

const CONFIRMED_ABSOLUTE_FROM_FIRST_EPISODE: Partial<Source> = {
  isNumberingConfirmed: true,
  isNumberingUsed: true,
  numberingKind: 'absolute',
  startSeasonNumber: 1,
  startEpisodeNumber: 1,
}

function createConfirmedSeason(seasonNumber: number, isChosenByOwner: boolean): Partial<Source> {
  return {
    isNumberingConfirmed: true,
    isNumberingUsed: true,
    numberingKind: 'season',
    numberingSeasonNumber: seasonNumber,
    isNumberingChosenByOwner: isChosenByOwner,
    seasons: [seasonNumber],
  }
}

/** The answer for a torrent with the files in the top folder. The numbering comes from the source and the request. */
function buildPreviewForSource(
  source: Source,
  names: readonly string[],
  episodes: Episode[],
  requestFields: object = {},
) {
  const { numbering, origin } = getNumberingInUse(parseRequest(requestFields), getMappingParameters(source).numbering)
  const files = names.map((name) => ({ name: `${FOLDER}/${name}`, size: MB }))
  return buildPreviewAnswer(
    createInput({
      torrent: { ...TORRENT, files },
      episodes,
      releaseSeason: null,
      source,
      numbering,
      numberingOrigin: origin,
    }),
  )
}

function getCodesByName(answer: ReturnType<typeof buildPreviewAnswer>): Record<string, string | null> {
  return Object.fromEntries(answer.files.map((file) => [file.path.slice(FOLDER.length + 1), file.video!.code]))
}

test('the answer names the source of the chosen series that the torrent belongs to', () => {
  const answer = buildPreviewForSource(createSource({ id: 5 }), ['Series - 01.mkv'], createTwoSeasons())

  expect(answer.sourceId).toBe(5)
})

test('a source with an unconfirmed numbering and one covered season gives that season to the rules', () => {
  const answer = buildPreviewForSource(createSource({ seasons: [2] }), ['Series - 03.mkv'], createTwoSeasons())

  expect(answer.numberingOrigin).toBeNull()
  expect(answer.automatic?.origin).toBe('source')
  expect(getCodesByName(answer)).toEqual({ 'Series - 03.mkv': 'S02E03' })
})

test('a source with two covered seasons gives no single season', () => {
  const answer = buildPreviewForSource(createSource({ seasons: [1, 2] }), ['Series - 03.mkv'], createTwoSeasons())

  expect(answer.automatic?.origin).toBe('noSeasonFound')
  expect(getCodesByName(answer)).toEqual({ 'Series - 03.mkv': 'S01E03' })
})

test('a source with a confirmed numbering gives no single season, also when the owner picks Automatic', () => {
  const source = createSource(createConfirmedSeason(2, false))
  const request = { numbering: { kind: 'automatic' }, isNumberingChosenByOwner: true }
  const answer = buildPreviewForSource(source, ['Series - 03.mkv'], createTwoSeasons(), request)

  expect(answer.automatic?.origin).toBe('noSeasonFound')
  expect(getCodesByName(answer)).toEqual({ 'Series - 03.mkv': 'S01E03' })
})

test('the preview of a source with a confirmed numbering opens with the stored numbering and the origin source', () => {
  const stored = createConfirmedSeason(2, false)
  const season = buildPreviewForSource(createSource(stored), ['Series - 03.mkv'], createTwoSeasons())
  const absolute = buildPreviewForSource(
    createSource({ ...CONFIRMED_ABSOLUTE_FROM_FIRST_EPISODE, startSeasonNumber: 2, isNumberingChosenByOwner: true }),
    ['Series - 03.mkv'],
    createTwoSeasons(),
  )

  expect(season.numbering).toEqual({ kind: 'season', seasonNumber: 2, isChosenByOwner: false })
  expect(season).toMatchObject({ numberingOrigin: 'source', automatic: null })
  expect(absolute.numbering).toEqual({
    kind: 'absolute',
    startEpisode: { seasonNumber: 2, episodeNumber: 1 },
    isChosenByOwner: true,
  })
  expect(absolute.numberingOrigin).toBe('source')
})

const STORED_NUMBERINGS: [Partial<Source>, Numbering][] = [
  [createConfirmedSeason(2, true), { kind: 'season', seasonNumber: 2, isChosenByOwner: true }],
  [
    CONFIRMED_ABSOLUTE_FROM_FIRST_EPISODE,
    { kind: 'absolute', startEpisode: { seasonNumber: 1, episodeNumber: 1 }, isChosenByOwner: false },
  ],
]

test.each(STORED_NUMBERINGS)(
  'the stored numbering %# of a confirmed source is a season or Absolute numbers, with the origin source',
  (fields, stored) => {
    const source = createSource(fields)

    const inUse = getNumberingInUse(parseRequest({}), getMappingParameters(source).numbering)

    expect(inUse).toEqual({ numbering: stored, origin: 'source' })
  },
)

test('the choice of the owner in the numbering control wins over the stored numbering and has no origin', () => {
  const source = createSource(createConfirmedSeason(2, false))
  const request = { numbering: { kind: 'season', seasonNumber: 1 }, isNumberingChosenByOwner: true }
  const answer = buildPreviewForSource(source, ['Series - 03.mkv'], createTwoSeasons(), request)

  expect(answer.numbering).toEqual({ kind: 'season', seasonNumber: 1, isChosenByOwner: true })
  expect(answer.numberingOrigin).toBeNull()
  expect(getCodesByName(answer)).toEqual({ 'Series - 03.mkv': 'S01E03' })
})

test('with the flag numbering used off, the preview still links a file through the stored numbering', () => {
  const source = createSource({
    ...CONFIRMED_ABSOLUTE_FROM_FIRST_EPISODE,
    isNumberingUsed: false,
    seasons: [2],
    linksMadeByHand: [{ path: 'Series - 01.mkv', code: 'S02E01' }],
  })
  const answer = buildPreviewForSource(source, ['Series - 01.mkv', 'Series - 06.mkv'], createTwoSeasons())

  expect(getVideo(answer, 'Series - 06.mkv')).toMatchObject({
    code: 'S01E06',
    reading: { way: 'absoluteNumber' },
    isLinkedThroughNumbering: true,
  })
  expect(getVideo(answer, 'Series - 01.mkv')).toMatchObject({
    code: 'S02E01',
    reading: { way: 'linkMadeByHand' },
    isLinkedThroughNumbering: false,
  })
})

test('a season folder against a Season N that the owner chose: the preview links the file to the chosen season', () => {
  const source = createSource(createConfirmedSeason(2, true))
  const names = ['Series - 03.mkv', 'Season 1/Series - 02.mkv', 'Season 3/Series - 01.mkv']
  const answer = buildPreviewForSource(source, names, createTwoSeasons())

  expect(getCodesByName(answer)).toEqual({
    'Season 1/Series - 02.mkv': 'S02E02',
    'Season 3/Series - 01.mkv': 'S02E01',
    'Series - 03.mkv': 'S02E03',
  })
})

test('a season folder against Absolute numbers that the owner chose: the preview links the file by its number', () => {
  const source = createSource({
    ...CONFIRMED_ABSOLUTE_FROM_FIRST_EPISODE,
    startSeasonNumber: 16,
    startEpisodeNumber: 10,
    isNumberingChosenByOwner: true,
  })
  const answer = buildPreviewForSource(source, ['Season 17/Series - 01.mkv'], createLongSeries())

  expect(getCodesByName(answer)).toEqual({ 'Season 17/Series - 01.mkv': 'S16E10' })
})

test('a file with a stored link made by hand comes with that link, also when the top folder has another name', () => {
  const source = createSource({ linksMadeByHand: [{ path: 'Series - 09.mkv', code: 'S02E01-E02' }] })
  const answer = buildPreviewForSource(source, ['Series - 09.mkv'], createTwoSeasons())

  expect(getVideo(answer, 'Series - 09.mkv')).toMatchObject({
    code: 'S02E01-E02',
    reading: { way: 'linkMadeByHand' },
    reason: null,
  })
})

test('a file whose link the owner removed comes without a link, and no rule links it again', () => {
  const linksMadeByHand = [{ path: 'Series - 05.mkv', code: '' }]
  const source = createSource({ ...createConfirmedSeason(2, false), linksMadeByHand })
  const answer = buildPreviewForSource(source, ['Series - 05.mkv', 'Series - 06.mkv'], createTwoSeasons())

  expect(getVideo(answer, 'Series - 05.mkv')).toMatchObject({
    episodes: [],
    code: null,
    reading: { way: 'linkRemovedByHand' },
    reason: null,
    isSelected: false,
  })
  expect(getVideo(answer, 'Series - 06.mkv').code).toBe('S02E06')
})

test('a stored link to an episode that Sonarr no longer has gives the file no link', () => {
  const source = createSource({ linksMadeByHand: [{ path: 'Series - 09.mkv', code: 'S05E01' }] })
  const answer = buildPreviewForSource(source, ['Series - 09.mkv'], createTwoSeasons())

  expect(getVideo(answer, 'Series - 09.mkv')).toMatchObject({
    episodes: [],
    code: null,
    reason: { kind: 'noSuchEpisode', seasonNumber: 5, episodeNumber: 1, seasonOrigin: 'code' },
  })
})

test('an extra with a stored link made by hand is selected when its episode is missing', () => {
  const source = createSource({ linksMadeByHand: [{ path: 'Series - NCOP.mkv', code: 'S00E01' }] })
  const getIsSelected = (episodes: Episode[]) =>
    getVideo(buildPreviewForSource(source, ['Series - NCOP.mkv'], episodes), 'Series - NCOP.mkv').isSelected

  expect(getIsSelected([createEpisode(0, 1), createEpisode(1, 1)])).toBe(true)
  expect(getIsSelected([createEpisode(0, 1, { hasFile: true }), createEpisode(1, 1)])).toBe(false)
})

const encoder = new TextEncoder()
const toBencodeText = (text: string) => `${encoder.encode(text).length}:${text}`
const FILE_ONE = 'Moonlit Harbor - 01.mkv'
const FILE_TWO = 'Moonlit Harbor - 02.mkv'
const FILE_LIST = [FILE_ONE, FILE_TWO].map((name) => `d6:lengthi700e4:pathl${toBencodeText(name)}ee`).join('')
/** A real .torrent file with two videos in a folder and the topic link as its comment. */
const TORRENT_BYTES = encoder.encode(
  `d7:comment${toBencodeText(TOPIC_URL)}4:infod5:filesl${FILE_LIST}e4:name${toBencodeText(FOLDER)}ee`,
)
const TORRENT_OF_BYTES = parseTorrent(TORRENT_BYTES)
const NO_RELEASES = { findRelease: () => undefined }
const KEPT_TORRENT_FILE = {
  torrentBytes: TORRENT_BYTES,
  files: [],
  releaseName: FOLDER,
  topicUrl: null,
  downloadUrl: null,
  anidbId: null,
}

/** Sonarr knows the continuing series 101 with two seasons and reads no name. */
function createPreviewServices(getTorrent?: Provider['getTorrent'], jellyfin?: JellyfinClient) {
  const providers = getTorrent === undefined ? [] : [createInventedProvider('rutracker', getTorrent)]
  return createServices({
    sonarr: {
      getTitlesAndStatus: () => Promise.resolve({ titles: ['Moonlit Harbor'], status: 'continuing', tvdbId: INVENTED_TVDB_ID }),
      getEpisodes: () => Promise.resolve(createTwoSeasons()),
      parse: () => Promise.resolve(null),
    },
    jellyfin: jellyfin ?? createJellyfinOfEveryEpisode().client,
    providers: createProviderRegistry(providers, failTheCase),
    now: () => NOW,
  }).services
}

/** A rutracker release that a search for a season of series 101 kept. */
function createSeriesKeptRelease(
  id: number,
  item: Partial<SeriesSearchItem>,
  row: { title?: string; forumId?: number } = {},
): KeptRelease {
  return {
    id,
    row: {
      provider: 'rutracker',
      title: row.title ?? 'Moonlit Harbor',
      topicUrl: RUTRACKER_TOPIC_URL,
      topicKey: null,
      downloadUrl: DOWNLOAD_URL,
      seeders: null,
      size: null,
      category: null,
      forumId: row.forumId ?? null,
      infoHash: null,
    },
    item: {
      seriesId: 101,
      seasonNumber: 1,
      episodes: [],
      missingEpisodes: [],
      isAnime: false,
      animeMalId: null,
      ownerTitles: [],
      searchTitles: ['Moonlit Harbor'],
      years: null,
      libraryGroups: [],
      animeSeasons: [],
      ...item,
    },
  }
}

test('a preview of a .torrent file keeps the torrent under its info hash with the topic of its comment', async () => {
  const keptPreviews: KeptPreviews = new Map()
  const request: PreviewRequest = {
    seriesId: 101,
    input: { kind: 'torrentFile', data: Buffer.from(TORRENT_BYTES).toString('base64') },
  }

  const answer = await runPreview(openTestDatabase(), createPreviewServices(), request, keptPreviews, NO_RELEASES)

  expect(answer).toMatchObject({ infoHash: TORRENT_OF_BYTES.infoHash, topicUrl: TOPIC_URL, canBeFollowed: true })
  expect(answer).toMatchObject({ seriesStatus: 'continuing', isSeriesFollowed: false })
  expect(answer.files.map((file) => file.path)).toEqual([`${FOLDER}/${FILE_ONE}`, `${FOLDER}/${FILE_TWO}`])
  expect(keptPreviews.get(TORRENT_OF_BYTES.infoHash)).toEqual({
    torrentBytes: TORRENT_BYTES,
    files: TORRENT_OF_BYTES.files,
    releaseName: FOLDER,
    topicUrl: TOPIC_URL,
    downloadUrl: null,
    anidbId: null,
  })
})

test('a later preview reads the kept bytes and keeps the download link, so the link is not fetched again', async () => {
  const kept = { ...KEPT_TORRENT_FILE, downloadUrl: DOWNLOAD_URL }
  const keptPreviews: KeptPreviews = new Map([[TORRENT_OF_BYTES.infoHash, kept]])
  // The provider refuses every fetch, so only the kept bytes can give this answer.
  const refusal = new OwnerError('Jackett did not answer.')
  const services = createPreviewServices(() => Promise.reject(refusal))
  const request: PreviewRequest = {
    seriesId: 101,
    input: { kind: 'link', url: TOPIC_URL },
    infoHash: TORRENT_OF_BYTES.infoHash,
    numbering: { kind: 'season', seasonNumber: 2 },
    isNumberingChosenByOwner: true,
  }

  const answer = await runPreview(openTestDatabase(), services, request, keptPreviews, NO_RELEASES)

  expect(answer).toMatchObject({ infoHash: TORRENT_OF_BYTES.infoHash, numbering: { kind: 'season', seasonNumber: 2 } })
  expect(keptPreviews.get(TORRENT_OF_BYTES.infoHash)?.downloadUrl).toBe(DOWNLOAD_URL)
})

test('a preview of a source fetches its torrent through its provider and uses its stored numbering', async () => {
  const source = createSource({
    id: 4,
    provider: 'rutracker',
    infoHash: TORRENT_OF_BYTES.infoHash,
    numberingKind: 'season',
    numberingSeasonNumber: 1,
    isNumberingConfirmed: true,
  })
  const fetched = { torrentBytes: TORRENT_BYTES, torrent: TORRENT_OF_BYTES, downloadUrl: DOWNLOAD_URL }
  const services = createPreviewServices(() => Promise.resolve(fetched))
  const request: PreviewRequest = { seriesId: 101, input: { kind: 'source', sourceId: 4 } }

  const answer = await runPreview(openTestDatabase({ sources: [source] }), services, request, new Map(), NO_RELEASES)

  expect(answer).toMatchObject({ sourceId: 4, numberingOrigin: 'source', topicUrl: TOPIC_URL, isSeriesFollowed: true })
  expect(answer.numbering).toMatchObject({ kind: 'season', seasonNumber: 1 })
})

test('a preview of an id that no source has is refused, also when the server kept the bytes', async () => {
  const keptPreviews: KeptPreviews = new Map([[TORRENT_OF_BYTES.infoHash, KEPT_TORRENT_FILE]])
  const request: PreviewRequest = {
    seriesId: 101,
    input: { kind: 'source', sourceId: 99 },
    infoHash: TORRENT_OF_BYTES.infoHash,
  }

  const error = await runPreview(openTestDatabase(), createPreviewServices(), request, keptPreviews, NO_RELEASES).catch(
    (reason: unknown) => reason,
  )

  expect(error).toEqual(new OwnerError('No source has the id 99. Reload the page and try again.', 404))
})

test('a preview of a search result carries the topic link of the kept release and the followed flag', async () => {
  const torrent = { ...TORRENT_OF_BYTES, comment: '' }
  const fetched = { torrentBytes: TORRENT_BYTES, torrent, downloadUrl: DOWNLOAD_URL }
  const services = createPreviewServices(() => Promise.resolve(fetched))
  const keptRelease: KeptRelease = {
    id: 30,
    row: {
      provider: 'rutracker',
      title: 'Moonlit Harbor',
      topicUrl: RUTRACKER_TOPIC_URL,
      topicKey: null,
      downloadUrl: DOWNLOAD_URL,
      seeders: null,
      size: null,
      category: null,
      forumId: 1106,
      infoHash: null,
    },
    item: {
      movieId: 707,
      isAnime: false,
      anidbId: null,
      animeMalId: null,
      ownerTitles: [],
      searchTitles: ['Moonlit Harbor'],
      years: null,
      hasFile: false,
    },
  }
  const keptReleases = { findRelease: () => keptRelease }
  const request: PreviewRequest = { seriesId: 101, input: { kind: 'searchResult', id: 30 } }

  // The series is followed and has no sources.
  const db = openTestDatabase({ followedSeriesIds: [101] })

  const answer = await runPreview(db, services, request, new Map(), keptReleases)

  expect(answer.topicUrl).toBe(RUTRACKER_TOPIC_URL)
  expect(answer.isSeriesFollowed).toBe(true)
})

test("a preview of a series search result asks the provider with the search titles of the search, the owner's title first", async () => {
  const torrent = { ...TORRENT_OF_BYTES, comment: '' }
  const fetched = { torrentBytes: TORRENT_BYTES, torrent, downloadUrl: DOWNLOAD_URL }
  const queries: string[][] = []
  // Like a Jackett provider, the provider finds the topic again only through the queries.
  const services = createPreviewServices((request) => {
    queries.push([...request.queries])
    if (request.queries[0] === 'Gavan Luny') return Promise.resolve(fetched)
    return Promise.reject(new OwnerError('Jackett found no release for the topic.'))
  })
  const keptRelease = createSeriesKeptRelease(
    31,
    { seasonNumber: 2, ownerTitles: ['Gavan Luny'], searchTitles: ['Gavan Luny', 'Moonlit Harbor'] },
    { title: 'Gavan Luny', forumId: 1106 },
  )
  const request: PreviewRequest = { seriesId: 101, input: { kind: 'searchResult', id: 31 } }

  const keptPreviews: KeptPreviews = new Map()

  const answer = await runPreview(openTestDatabase(), services, request, keptPreviews, { findRelease: () => keptRelease })

  expect(answer.infoHash).toBe(TORRENT_OF_BYTES.infoHash)
  expect(queries).toEqual([['Gavan Luny', 'Moonlit Harbor']])
  expect(keptPreviews.get(TORRENT_OF_BYTES.infoHash)?.forumId).toBe(1106)
})

test('a preview of a replacement from a search result of season 1 selects the episodes of season 1 that have files', async () => {
  const torrent = { ...TORRENT_OF_BYTES, comment: '' }
  const fetched = { torrentBytes: TORRENT_BYTES, torrent, downloadUrl: DOWNLOAD_URL }
  const services = createPreviewServices(() => Promise.resolve(fetched))
  const keptRelease = createSeriesKeptRelease(32, { seasonNumber: 1 })
  const request: PreviewRequest = { seriesId: 101, input: { kind: 'searchResult', id: 32 }, isReplacement: true }

  const answer = await runPreview(openTestDatabase(), services, request, new Map(), { findRelease: () => keptRelease })

  expect(getSelection(answer)).toEqual([
    ['S01E01', true],
    ['S01E02', true],
  ])
})

test('a preview of a replacement shows the watch state of each episode with a file, and starts watched and unknown ones unselected', async () => {
  const torrent = { ...TORRENT_OF_BYTES, comment: '' }
  const fetched = { torrentBytes: TORRENT_BYTES, torrent, downloadUrl: DOWNLOAD_URL }
  // Episode 1 is watched, episode 2 is unwatched, and Jellyfin does not have episode 3.
  const jellyfin = createJellyfinOfEpisodes(
    INVENTED_TVDB_ID,
    [1, 2].map((episodeNumber) => ({ seasonNumber: 1, episodeNumber })),
    [{ seasonNumber: 1, episodeNumber: 1 }],
  )
  const services = createPreviewServices(() => Promise.resolve(fetched), jellyfin.client)
  const keptRelease = createSeriesKeptRelease(32, { seasonNumber: 1 })
  const request: PreviewRequest = { seriesId: 101, input: { kind: 'searchResult', id: 32 }, isReplacement: true }

  const answer = await runPreview(openTestDatabase(), services, request, new Map(), { findRelease: () => keptRelease })

  expect(answer.episodes.filter((episode) => episode.seasonNumber === 1).slice(0, 3).map((episode) => episode.watchState)).toEqual([
    'watched',
    'unwatched',
    'unknown',
  ])
  expect(getSelection(answer)).toEqual([
    ['S01E01', false],
    ['S01E02', true],
  ])
})

test('a preview of a replacement shows the state of Jellyfin now, and not the state that the page kept', async () => {
  const torrent = { ...TORRENT_OF_BYTES, comment: '' }
  const fetched = { torrentBytes: TORRENT_BYTES, torrent, downloadUrl: DOWNLOAD_URL }
  const episodes = [1, 2].map((episodeNumber) => ({ seasonNumber: 1, episodeNumber }))
  const unwatched = createJellyfinOfEpisodes(INVENTED_TVDB_ID, episodes)
  const services = createPreviewServices(() => Promise.resolve(fetched), unwatched.client)
  const pageAnswer = await keepPageStates(services, { id: 101, tvdbId: INVENTED_TVDB_ID, title: 'Moonlit Harbor' })
  expect(getWatchedNumbers(pageAnswer)).toEqual([])
  const readsOfThePage = unwatched.requests.length
  expect(readsOfThePage).toBeGreaterThan(0)
  unwatched.setWatched([{ seasonNumber: 1, episodeNumber: 1 }])
  const keptRelease = createSeriesKeptRelease(32, { seasonNumber: 1 })
  const request: PreviewRequest = { seriesId: 101, input: { kind: 'searchResult', id: 32 }, isReplacement: true }

  const answer = await runPreview(openTestDatabase(), services, request, new Map(), { findRelease: () => keptRelease })

  expect(answer.episodes.filter((episode) => episode.seasonNumber === 1).slice(0, 2).map((episode) => episode.watchState)).toEqual([
    'watched',
    'unwatched',
  ])
  expect(unwatched.requests.length).toBeGreaterThan(readsOfThePage)
})

/** A preview of a replacement for season 1. Its torrent has the episodes 1 and 2, and both have a file. */
function runReplacementPreview(jellyfin: JellyfinClient) {
  const torrent = { ...TORRENT_OF_BYTES, comment: '' }
  const fetched = { torrentBytes: TORRENT_BYTES, torrent, downloadUrl: DOWNLOAD_URL }
  const services = createPreviewServices(() => Promise.resolve(fetched), jellyfin)
  const keptRelease = createSeriesKeptRelease(32, { seasonNumber: 1 })
  const request: PreviewRequest = { seriesId: 101, input: { kind: 'searchResult', id: 32 }, isReplacement: true }
  return runPreview(openTestDatabase(), services, request, new Map(), { findRelease: () => keptRelease })
}

function getWatchStates(answer: Awaited<ReturnType<typeof runReplacementPreview>>) {
  return answer.episodes.filter((episode) => episode.seasonNumber === 1).slice(0, 2).map((episode) => episode.watchState)
}

test('a preview of a replacement shows an episode that a user only started as unwatched, with no note, and selects it', async () => {
  const started = createInventedJellyfin({
    userIds: ['user-1'],
    series: [
      {
        id: 'series-1',
        tvdbId: String(INVENTED_TVDB_ID),
        items: [1, 2].map((number) => ({
          season: 1,
          number,
          playbackPositionTicks: number === 1 ? 600_000_000 : undefined,
          userData: { 'user-1': { Played: false } },
        })),
      },
    ],
  })
  const answer = await runReplacementPreview(started.client)

  expect(getWatchStates(answer)).toEqual(['unwatched', 'unwatched'])
  expect(getSelection(answer)).toEqual([
    ['S01E01', true],
    ['S01E02', true],
  ])
})

test('each preview of a replacement reads Jellyfin again with the same client', async () => {
  const jellyfin = createJellyfinOfEpisodes(INVENTED_TVDB_ID, [1, 2].map((episodeNumber) => ({ seasonNumber: 1, episodeNumber })))

  const first = await runReplacementPreview(jellyfin.client)
  jellyfin.setWatched([{ seasonNumber: 1, episodeNumber: 1 }])
  const second = await runReplacementPreview(jellyfin.client)
  jellyfin.setWatched([])
  const third = await runReplacementPreview(jellyfin.client)

  expect(getWatchStates(first)).toEqual(['unwatched', 'unwatched'])
  expect(getWatchStates(second)).toEqual(['watched', 'unwatched'])
  expect(getSelection(second)).toEqual([
    ['S01E01', false],
    ['S01E02', true],
  ])
  expect(getWatchStates(third)).toEqual(['unwatched', 'unwatched'])
})

test('a failed read in a preview of a replacement selects no episode with a file and sets the banner', async () => {
  const jellyfin = createJellyfinOfEpisodes(INVENTED_TVDB_ID, [1, 2].map((episodeNumber) => ({ seasonNumber: 1, episodeNumber })))
  jellyfin.answers.failingEndpoint = 'Users'

  const answer = await runReplacementPreview(jellyfin.client)

  expect(getWatchStates(answer)).toEqual(['unknown', 'unknown'])
  expect(getSelection(answer)).toEqual([
    ['S01E01', false],
    ['S01E02', false],
  ])
  expect(jellyfin.client.getProblem()).toMatchObject({ kind: 'readFailed' })
})

test.each([
  ['one user finished it and another user started it', { 'user-1': { Played: true }, 'user-2': { Played: false } }, 'watched', false],
  ['both users started it', { 'user-1': { Played: false }, 'user-2': { Played: false } }, 'unwatched', true],
  ['one user started it and another user has no data', { 'user-1': { Played: false } }, 'unknown', false],
] as const)('a preview of a replacement joins the users: %s', async (_name, userData, watchState, isSelected) => {
  const started = createInventedJellyfin({
    userIds: ['user-1', 'user-2'],
    series: [
      {
        id: 'series-1',
        tvdbId: String(INVENTED_TVDB_ID),
        items: [{ season: 1, number: 1, playbackPositionTicks: 600_000_000, userData: userData as Record<string, InventedUserData> }],
      },
    ],
  })
  const answer = await runReplacementPreview(started.client)

  expect(getWatchStates(answer)[0]).toBe(watchState)
  expect(getSelection(answer)[0]).toEqual(['S01E01', isSelected])
})

test('a preview that is no replacement reads no watch state and sends no request to Jellyfin', async () => {
  const torrent = { ...TORRENT_OF_BYTES, comment: '' }
  const fetched = { torrentBytes: TORRENT_BYTES, torrent, downloadUrl: DOWNLOAD_URL }
  const jellyfin = createJellyfinOfEveryEpisode()
  const services = createPreviewServices(() => Promise.resolve(fetched), jellyfin.client)
  const keptRelease = createSeriesKeptRelease(32, { seasonNumber: 1 })
  const request: PreviewRequest = { seriesId: 101, input: { kind: 'searchResult', id: 32 } }

  const answer = await runPreview(openTestDatabase(), services, request, new Map(), { findRelease: () => keptRelease })

  expect(answer.episodes.some((episode) => episode.watchState !== undefined)).toBe(false)
  expect(jellyfin.requests).toEqual([])
})

test('a preview of a candidate fetches its link, uses its proposed numbering and keeps its subtitle level', async () => {
  const torrent = { ...TORRENT_OF_BYTES, comment: '' }
  const fetchedUrls: (string | null)[] = []
  const services = createPreviewServices((request) => {
    fetchedUrls.push(request.url)
    return Promise.resolve({ torrentBytes: TORRENT_BYTES, torrent, downloadUrl: DOWNLOAD_URL })
  })
  const db = openTestDatabase({ followedSeriesIds: [101] })
  const level = { value: 'knownRussian', state: 'assumed', origin: 'rutracker tag Sub' } as const
  const unknown = { value: null, state: 'unknown', origin: null } as const
  const facts = {
    subtitleLevel: level,
    hasOriginalAudio: unknown,
    resolution: unknown,
    ripKind: null,
    isDiscImage: false,
    isRaw: false,
    group: null,
    editionWords: [],
  }
  const release: FoundRelease = {
    provider: 'rutracker',
    topicKey: 'rutracker:640010',
    infoHash: null,
    title: 'Moonlit Harbor',
    topicUrl: RUTRACKER_TOPIC_URL,
    downloadUrl: DOWNLOAD_URL,
    seeders: null,
    anidbId: null,
    facts,
    episodes: [],
    proposedSeasonNumber: 2,
    size: null,
  }
  const foundAt = '2026-10-13T08:00:00+00:00'
  saveFoundReleases(db, { itemKind: 'series', itemId: 101 }, [release], { foundAt, isFromAddSearch: false })
  const keptPreviews: KeptPreviews = new Map()
  const request: PreviewRequest = { seriesId: 101, input: { kind: 'candidate', id: 1 } }

  const answer = await runPreview(db, services, request, keptPreviews, NO_RELEASES)

  expect(fetchedUrls).toEqual([DOWNLOAD_URL])
  expect(answer).toMatchObject({
    topicUrl: RUTRACKER_TOPIC_URL,
    numbering: { kind: 'season', seasonNumber: 2 },
    numberingOrigin: 'proposed',
  })
  expect(answer.files.map((file) => file.video?.code)).toEqual(['S02E01', 'S02E02'])
  expect(keptPreviews.get(TORRENT_OF_BYTES.infoHash)?.subtitleLevel).toBe('knownRussian')
})

test('a preview of an id that no candidate of the series has is refused with the status 404', async () => {
  const request: PreviewRequest = { seriesId: 101, input: { kind: 'candidate', id: 99 } }

  const error = await runPreview(openTestDatabase(), createPreviewServices(), request, new Map(), NO_RELEASES).catch(
    (reason: unknown) => reason,
  )

  expect(error).toEqual(new OwnerError('The series has no candidate with the id 99. Reload the page and try again.', 404))
})

const MOVIE_TITLES = ['Quiet Orbit', 'Тихая орбита']

function createMovieTorrent(names: readonly string[]): Torrent {
  const files = names.map((name) => ({ name, size: name.endsWith('.mkv') ? 4000 * MB : 1 * MB }))
  return { infoHash: INFO_HASH, name: 'Quiet Orbit 2026 1080p', comment: '', files }
}

function getSelectedNames(answer: ReturnType<typeof buildMoviePreview>): string[] {
  return answer.files.filter((file) => file.isSelected).map((file) => file.name)
}

test('a movie preview selects the one video that is not an extra, and its subtitle file goes with it', () => {
  const torrent = createMovieTorrent([
    'Quiet Orbit 2026 1080p/Quiet Orbit 2026 1080p.mkv',
    'Quiet Orbit 2026 1080p/Quiet Orbit 2026 1080p.rus.srt',
    'Quiet Orbit 2026 1080p/Quiet Orbit 2026 1080p.sample.mkv',
  ])

  const answer = buildMoviePreview(torrent, { topicUrl: null }, MOVIE_TITLES)

  expect(getSelectedNames(answer)).toEqual(['Quiet Orbit 2026 1080p/Quiet Orbit 2026 1080p.mkv'])
  expect(answer.files.map((file) => [file.kind, file.isExtra])).toEqual([
    ['video', false],
    ['sidecar', false],
    ['video', true],
  ])
  expect(answer.files[1]).toMatchObject({ videoName: 'Quiet Orbit 2026 1080p/Quiet Orbit 2026 1080p.mkv' })
})

test('a movie preview of a torrent with two movies selects no file', () => {
  const torrent = createMovieTorrent([
    'Quiet Orbit Duology/Quiet Orbit (2026).mkv',
    'Quiet Orbit Duology/Quiet Orbit Returns (2028).mkv',
  ])

  const answer = buildMoviePreview(torrent, { topicUrl: null }, MOVIE_TITLES)

  expect(getSelectedNames(answer)).toEqual([])
  expect(answer.files.map((file) => file.isExtra)).toEqual([false, false])
})

const KEPT_FILE = 'Moonlit Harbor S01E01-E02.mkv'

function getReplacementSelection(files: readonly string[], watchedCodes: readonly string[]) {
  const folder = 'Moonlit Harbor S01 1080p'
  const torrent = { ...TORRENT, name: folder, files: files.map((name) => ({ name: `${folder}/${name}`, size: 700 * MB })) }
  // Episode 1 has no file, and episode 2 has one.
  const episodes = [createEpisode(1, 1), createEpisode(1, 2, { hasFile: true })]
  const getWatchState = (episode: { seasonNumber: number; episodeNumber: number }) =>
    watchedCodes.includes(`S01E0${episode.episodeNumber}`) ? ('watched' as const) : ('unwatched' as const)
  const answer = buildPreviewAnswer(
    createInput({ torrent, episodes, releaseSeason: 1, replacementSeasons: [1], getWatchState }),
  )
  return answer.files.map((file) => [file.path.slice(folder.length + 1), file.video?.isSelected])
}

test('in a replacement preview, a file over a missing and a watched episode starts unselected', () => {
  expect(getReplacementSelection([KEPT_FILE], ['S01E02'])).toEqual([[KEPT_FILE, false]])
})

test('in a replacement preview, a file over a missing and an unwatched episode starts selected', () => {
  expect(getReplacementSelection([KEPT_FILE], [])).toEqual([[KEPT_FILE, true]])
})

test('in a replacement preview, a second file can still give the missing episode of a file that stays', () => {
  const otherFile = 'Moonlit Harbor S01E01.mkv'

  expect(getReplacementSelection([KEPT_FILE, otherFile], ['S01E02'])).toEqual([
    [KEPT_FILE, false],
    [otherFile, true],
  ])
})
