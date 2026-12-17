import { formatSingleCode } from '../../shared/episodes'
import type { EpisodeStatus, PreviewAnswer, PreviewFile } from '../api'
import type { PickableSeries } from '../components/SeriesPicker'
import { buildFileTree } from '../file-tree'
import type { TreeFile, TreeFolder } from '../file-tree'
import { applyMapperAction } from '../mapper-actions'
import { applyPreviewResult, openMapper } from '../mapper-state'
import type { MapperInput, MapperState } from '../mapper-state'
import { POSTER_URL } from './posters'
import { STATE_ANSWER } from './state-fixture'

type PreviewVideo = NonNullable<PreviewFile['video']>

const FOLDER = 'Moonlit Harbor S01 1080p WEB-DL'

function createVideo(fields: Partial<PreviewVideo>): PreviewVideo {
  return {
    kind: 'episodeFile',
    extraCause: null,
    firstVersionPath: null,
    bareNumbers: [],
    numbersOfExplicitCode: [],
    version: null,
    episodes: [],
    reading: { way: 'explicitCode' },
    isLinkedThroughNumbering: false,
    nameSeason: null,
    reason: null,
    code: null,
    isSelected: false,
    ...fields,
  }
}

export function createVideoFile(path: string, size: number, fields: Partial<PreviewVideo> = {}): PreviewFile {
  return { path, size, kind: 'video', videoPath: null, video: createVideo(fields) }
}

function createEpisodeFile(episodeNumber: number, size: number, isSelected: boolean): PreviewFile {
  const code = `S01E${String(episodeNumber).padStart(2, '0')}`
  const path = `${FOLDER}/Moonlit Harbor - ${code}.mkv`
  const link = { numbersOfExplicitCode: [episodeNumber], episodes: [{ seasonNumber: 1, episodeNumber }], code }
  return createVideoFile(path, size, { ...link, isSelected })
}

/**
 * The preview of a torrent with a top folder, for the followed continuing series with the id 101. It holds a file of
 * every kind, and its comment gave a topic key. All data of the fixture is invented.
 */
export const PREVIEW_ANSWER: PreviewAnswer = {
  infoHash: '89abcdef0123456789abcdef0123456789abcdef',
  releaseName: FOLDER,
  topicUrl: 'https://exampletracker.org/forum/viewtopic.php?t=640001',
  totalSize: 4_325_462_000,
  fileCount: 6,
  numbering: { kind: 'automatic' },
  numberingOrigin: null,
  automatic: { origin: 'releaseName', numbering: { kind: 'season', seasonNumber: 1, isChosenByOwner: false } },
  releaseSeason: 1,
  canBeFollowed: true,
  sourceId: null,
  seriesStatus: 'continuing',
  isSeriesFollowed: true,
  searchRelease: null,
  files: [
    { path: `${FOLDER}/Fonts/Harbor Sans.ttf`, size: 412_000, kind: 'shared', videoPath: null, video: null },
    {
      path: `${FOLDER}/Moonlit Harbor - S01E05.eng.ass`,
      size: 48_000,
      kind: 'sidecar',
      videoPath: `${FOLDER}/Moonlit Harbor - S01E05.mkv`,
      video: null,
    },
    createEpisodeFile(5, 1_400_000_000, false),
    createEpisodeFile(6, 1_500_000_000, true),
    {
      path: `${FOLDER}/Moonlit Harbor - Trailer.mkv`,
      size: 1_425_000_000,
      kind: 'video',
      videoPath: null,
      video: createVideo({ kind: 'extra', extraCause: 'word', reading: null }),
    },
    { path: `${FOLDER}/release.nfo`, size: 2_000, kind: 'shared', videoPath: null, video: null },
  ],
  episodes: [
    { seasonNumber: 1, episodeNumber: 5, code: 'S01E05', status: 'have', absoluteNumber: 5 },
    { seasonNumber: 1, episodeNumber: 6, code: 'S01E06', status: 'missing', absoluteNumber: 6 },
  ],
}

export const TOP_FOLDER = 'Moonlit Harbor [TV-2] [WEB-DL 1080p]'

const pad = (number: number) => String(number).padStart(2, '0')

/** The name of a video file of the top folder by its number text, such as '08' or '09v2'. */
export function getNumberedName(numberText: string): string {
  return `Moonlit Harbor - ${numberText} [1080p].mkv`
}

/** The name of a video file of the folder 'Season 1' by the number of its episode. */
export function getSeasonOneName(episodeNumber: number): string {
  return `Moonlit Harbor S01E${pad(episodeNumber)} [1080p].mkv`
}

/** The path of a video file of the top folder by the number text of its name, such as '08' or '09v2'. */
export function getNumberedPath(numberText: string): string {
  return `${TOP_FOLDER}/${getNumberedName(numberText)}`
}

/** A file of the top folder with a bare number. The release name puts the number into season 2. */
function createSeasonTwoFile(numberText: string, episodeNumber: number, fields: Partial<PreviewVideo> = {}) {
  return createVideoFile(getNumberedPath(numberText), 1_400_000_000, {
    bareNumbers: [episodeNumber],
    episodes: [{ seasonNumber: 2, episodeNumber }],
    reading: { way: 'bareNumberWithSeason', seasonNumber: 2, seasonOrigin: 'releaseName' },
    isLinkedThroughNumbering: true,
    code: `S02E${pad(episodeNumber)}`,
    ...fields,
  })
}

const PATH_OF_08 = getNumberedPath('08')
const TWELVE_NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
// Sonarr has the episodes 1 to 5, a running job covers 6 and 7, 8 and 9 are missing, and 10 to 12 air later.
const SEASON_TWO_STATUSES: EpisodeStatus[] = [
  ...Array<EpisodeStatus>(5).fill('have'),
  'downloading',
  'downloading',
  'missing',
  'missing',
  ...Array<EpisodeStatus>(3).fill('upcoming'),
]

/**
 * The fixture of the mapper state: the preview of a torrent with a top folder. The folder 'Season 1' holds
 * 12 files with explicit codes, and Sonarr has their episodes. Nine files carry bare numbers of season 2:
 * Sonarr has the episodes 1 to 5, a running job covers 6 and 7, and 8 and 9 are missing. The torrent also
 * holds the second version '09v2', an extra in the folder 'Extras', a sample, a subtitle file and an audio
 * file of file 08, a font and a large archive. That makes 24 video files and 4 files that are not video.
 */
export const SEASON_FOLDERS_PREVIEW: PreviewAnswer = {
  infoHash: '89abcdef0123456789abcdef0123456789abcdef',
  releaseName: TOP_FOLDER,
  topicUrl: 'https://exampletracker.org/forum/viewtopic.php?t=640001',
  // The 24 video files have 29 814 000 000 bytes, and the four other files have 406 460 000 bytes.
  totalSize: 30_220_460_000,
  fileCount: 28,
  numbering: { kind: 'automatic' },
  numberingOrigin: null,
  automatic: { origin: 'releaseName', numbering: { kind: 'season', seasonNumber: 2, isChosenByOwner: false } },
  releaseSeason: 2,
  canBeFollowed: true,
  sourceId: null,
  seriesStatus: 'continuing',
  isSeriesFollowed: true,
  searchRelease: null,
  files: [
    createVideoFile(`${TOP_FOLDER}/Extras/Moonlit Harbor - NCOP [1080p].mkv`, 190_000_000, {
      kind: 'extra',
      extraCause: 'folderName',
      reading: null,
    }),
    { path: `${TOP_FOLDER}/Fonts/Harbor Sans.ttf`, size: 412_000, kind: 'shared', videoPath: null, video: null },
    ...[1, 2, 3, 4, 5, 6, 7].map((number) => createSeasonTwoFile(pad(number), number)),
    {
      path: `${TOP_FOLDER}/Moonlit Harbor - 08 [1080p].eng.ass`,
      size: 48_000,
      kind: 'sidecar',
      videoPath: PATH_OF_08,
      video: null,
    },
    {
      path: `${TOP_FOLDER}/Moonlit Harbor - 08 [1080p].jpn.mka`,
      size: 96_000_000,
      kind: 'sidecar',
      videoPath: PATH_OF_08,
      video: null,
    },
    createSeasonTwoFile('08', 8, { isSelected: true }),
    createSeasonTwoFile('09', 9, { isSelected: true }),
    createSeasonTwoFile('09v2', 9, {
      kind: 'secondVersion',
      firstVersionPath: getNumberedPath('09'),
      version: 2,
    }),
    {
      path: `${TOP_FOLDER}/Moonlit Harbor - Soundtrack.zip`,
      size: 310_000_000,
      kind: 'other',
      videoPath: null,
      video: null,
    },
    createVideoFile(`${TOP_FOLDER}/sample.mkv`, 24_000_000, { kind: 'extra', extraCause: 'word', reading: null }),
    ...TWELVE_NUMBERS.map((episodeNumber) =>
      createVideoFile(`${TOP_FOLDER}/Season 1/${getSeasonOneName(episodeNumber)}`, 1_300_000_000, {
        numbersOfExplicitCode: [episodeNumber],
        episodes: [{ seasonNumber: 1, episodeNumber }],
        nameSeason: 1,
        code: `S01E${pad(episodeNumber)}`,
      }),
    ),
  ],
  episodes: [1, 2].flatMap((seasonNumber) =>
    TWELVE_NUMBERS.map((episodeNumber) => ({
      seasonNumber,
      episodeNumber,
      code: `S${pad(seasonNumber)}E${pad(episodeNumber)}`,
      status: seasonNumber === 1 ? 'have' : SEASON_TWO_STATUSES[episodeNumber - 1]!,
      absoluteNumber: (seasonNumber - 1) * 12 + episodeNumber,
    })),
  ),
}

/** The files of this preview as the server maps them after the owner chose a 'Season N' for the bare numbers. */
function getFilesOfChosenSeason(seasonNumber: 1 | 2): PreviewFile[] {
  return SEASON_FOLDERS_PREVIEW.files.map((file) => {
    const episodeNumber = file.video?.bareNumbers[0]
    if (file.video === null || episodeNumber === undefined) return file
    const video: PreviewVideo = {
      ...file.video,
      episodes: [{ seasonNumber, episodeNumber }],
      reading: { way: 'bareNumberWithSeason', seasonNumber, seasonOrigin: 'numbering' },
      code: `S${pad(seasonNumber)}E${pad(episodeNumber)}`,
      // Sonarr has every episode of season 1. In season 2 the selection is the one of the release name.
      isSelected: seasonNumber === 2 && file.video.isSelected,
    }
    return { ...file, video }
  })
}

/**
 * The answer for the same torrent after the owner chose the numbering 'Season 1': each bare number is an episode
 * of season 1, and the answer selects no file.
 */
export const SEASON_ONE_CHOSEN_PREVIEW: PreviewAnswer = {
  ...SEASON_FOLDERS_PREVIEW,
  numbering: { kind: 'season', seasonNumber: 1, isChosenByOwner: true },
  automatic: null,
  files: getFilesOfChosenSeason(1),
}

export const NAME_OF_FILE_13 = 'The Moonlit Harbor - 13 [1080p].mkv'

/**
 * The answer for a torrent with one more file after the owner chose the numbering 'Season 2'. Season 2 has
 * 12 episodes, so the file with the bare number 13 is an unmapped file. The file is the last one in name order.
 */
export const SEASON_TWO_CHOSEN_PREVIEW: PreviewAnswer = {
  ...SEASON_FOLDERS_PREVIEW,
  totalSize: 31_620_460_000,
  fileCount: 29,
  numbering: { kind: 'season', seasonNumber: 2, isChosenByOwner: true },
  automatic: null,
  files: [
    ...getFilesOfChosenSeason(2),
    createVideoFile(`${TOP_FOLDER}/${NAME_OF_FILE_13}`, 1_400_000_000, {
      bareNumbers: [13],
      reading: { way: 'bareNumberWithSeason', seasonNumber: 2, seasonOrigin: 'numbering' },
      reason: { kind: 'noSuchEpisode', seasonNumber: 2, episodeNumber: 13, seasonOrigin: 'numbering' },
    }),
  ],
}

const COUNTING_FOLDER = 'Moonlit Harbor Second Voyage [WEB-DL 1080p]'

/** The name of a file of the torrent that counts from 1 again, by its bare number. */
export function getCountingName(bareNumber: number): string {
  return `Moonlit Harbor Second Voyage - ${pad(bareNumber)} [1080p].mkv`
}

/**
 * The preview of a torrent whose three files count from 1 again, for the series with the two seasons. No name
 * gives a season. Under 'Automatic' the bare numbers count from the first episode of the series, and under
 * 'Absolute numbers' from the start episode. With a start episode that the series does not have, no file has a link.
 */
export function createCountingPreview(
  numbering: Extract<PreviewAnswer['numbering'], { kind: 'automatic' | 'absolute' }>,
): PreviewAnswer {
  const { episodes } = SEASON_FOLDERS_PREVIEW
  const firstOfSeries = { seasonNumber: 1, episodeNumber: 1 }
  const startEpisode = numbering.kind === 'absolute' ? numbering.startEpisode : firstOfSeries
  const startIndex = episodes.findIndex((episode) => episode.code === formatSingleCode(startEpisode))
  const numberingOfAutomatic = { kind: 'absolute', startEpisode: firstOfSeries, isChosenByOwner: false } as const
  return {
    infoHash: 'c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00',
    releaseName: COUNTING_FOLDER,
    topicUrl: null,
    totalSize: 4_200_000_000,
    fileCount: 3,
    numbering,
    numberingOrigin: null,
    automatic: numbering.kind === 'automatic' ? { origin: 'noSeasonFound', numbering: numberingOfAutomatic } : null,
    releaseSeason: null,
    canBeFollowed: false,
    sourceId: null,
    seriesStatus: 'continuing',
    isSeriesFollowed: true,
    searchRelease: null,
    files: [1, 2, 3].map((bareNumber) => {
      const episode = startIndex === -1 ? undefined : episodes[startIndex + bareNumber - 1]
      const link =
        episode === undefined
          ? { reason: { kind: 'noSuchStartEpisode', startEpisode } as const }
          : {
              episodes: [{ seasonNumber: episode.seasonNumber, episodeNumber: episode.episodeNumber }],
              isLinkedThroughNumbering: true,
              code: episode.code,
              isSelected: episode.status === 'missing',
            }
      return createVideoFile(`${COUNTING_FOLDER}/${getCountingName(bareNumber)}`, 1_400_000_000, {
        bareNumbers: [bareNumber],
        reading: { way: 'absoluteNumber' },
        ...link,
      })
    }),
    episodes,
  }
}

/** The rows of the file tree of this preview when every folder is expanded: the depth and the name of each row. */
export const SEASON_FOLDERS_ROWS: readonly (readonly [number, string])[] = [
  [0, TOP_FOLDER],
  [1, 'Extras'],
  [2, 'Moonlit Harbor - NCOP [1080p].mkv'],
  [1, 'Fonts'],
  [2, 'Harbor Sans.ttf'],
  [1, 'Season 1'],
  ...TWELVE_NUMBERS.map((number) => [2, getSeasonOneName(number)] as const),
  [1, 'Moonlit Harbor - 01 [1080p].mkv'],
  [1, 'Moonlit Harbor - 02 [1080p].mkv'],
  [1, 'Moonlit Harbor - 03 [1080p].mkv'],
  [1, 'Moonlit Harbor - 04 [1080p].mkv'],
  [1, 'Moonlit Harbor - 05 [1080p].mkv'],
  [1, 'Moonlit Harbor - 06 [1080p].mkv'],
  [1, 'Moonlit Harbor - 07 [1080p].mkv'],
  [1, 'Moonlit Harbor - 08 [1080p].eng.ass'],
  [1, 'Moonlit Harbor - 08 [1080p].jpn.mka'],
  [1, 'Moonlit Harbor - 08 [1080p].mkv'],
  [1, 'Moonlit Harbor - 09 [1080p].mkv'],
  [1, 'Moonlit Harbor - 09v2 [1080p].mkv'],
  [1, 'Moonlit Harbor - Soundtrack.zip'],
  [1, 'sample.mkv'],
]

function findTreeFile(folder: TreeFolder, name: string): TreeFile | undefined {
  const file = folder.files.find((candidate) => candidate.name === name)
  return file ?? folder.folders.map((child) => findTreeFile(child, name)).find((found) => found !== undefined)
}

/** What the row of one file of a preview shows, as the file tree builds it. */
export function getTreeFile(preview: Pick<PreviewAnswer, 'files' | 'episodes'>, name: string): TreeFile {
  const file = findTreeFile(buildFileTree(preview), name)
  if (file === undefined) throw new Error(`The preview holds no file with the name ${name}.`)
  return file
}

/** Every series of the state fixture with the invented poster, so that no story sends a request. */
export const SERIES_LIST: PickableSeries[] = STATE_ANSWER.series.map((series) => ({ ...series, posterUrl: POSTER_URL }))

/** Fields of a video file for the cases of the tree: a link, a name without a number and an extra. */
export const LINK_TO_S01E01 = { episodes: [{ seasonNumber: 1, episodeNumber: 1 }], code: 'S01E01' }
export const NO_NUMBER = { reading: null, reason: { kind: 'noNumber' } } as const
export const EXTRA = { kind: 'extra', extraCause: 'word', reading: null } as const

export function createSharedFile(path: string): PreviewFile {
  return { path, size: 2_000, kind: 'shared', videoPath: null, video: null }
}

export const UNMAPPED_PATH = `${TOP_FOLDER}/Staff talk [1080p].mkv`

/** The preview with the season folders and one more video, which has no number in its name and no link. */
export const PREVIEW_WITH_UNMAPPED_FILE: PreviewAnswer = {
  ...SEASON_FOLDERS_PREVIEW,
  totalSize: 30_920_460_000,
  fileCount: 29,
  // In name order the file stands after the files of the folder 'Season 1'.
  files: [...SEASON_FOLDERS_PREVIEW.files, createVideoFile(UNMAPPED_PATH, 700_000_000, NO_NUMBER)],
}

export const UNMAPPED_FOLDER = `${TOP_FOLDER}/Season 2`

/** A file of the folder 'Season 2' with a bare number that season 2 does not have, so the file has no link. */
function createFileOfUnmappedFolder(bareNumber: number): PreviewFile {
  return createVideoFile(`${UNMAPPED_FOLDER}/${getNumberedName(String(bareNumber))}`, 1_400_000_000, {
    bareNumbers: [bareNumber],
    reading: { way: 'bareNumberWithSeason', seasonNumber: 2, seasonOrigin: 'folder' },
    nameSeason: 2,
    reason: { kind: 'noSuchEpisode', seasonNumber: 2, episodeNumber: bareNumber, seasonOrigin: 'folder' },
  })
}

/**
 * The preview of a torrent whose bare numbers count through both seasons. Sonarr has the 12 episodes of the folder
 * 'Season 1'. The folder 'Season 2' holds the files 13 to 16, and season 2 has no such episodes, so they are
 * unmapped. The torrent also holds the extra of the folder 'Extras' and one video without a number.
 * No file is selected, because no linked episode is missing.
 */
export const PREVIEW_WITH_UNMAPPED_FOLDER: PreviewAnswer = {
  ...SEASON_FOLDERS_PREVIEW,
  // The extra has 190 000 000 bytes, the 12 files 15 600 000 000, the 4 files 5 600 000 000 and the last 700 000 000.
  totalSize: 22_090_000_000,
  fileCount: 18,
  files: [
    ...SEASON_FOLDERS_PREVIEW.files.filter(({ path }) => /\/(Extras|Season 1)\//.test(path)),
    ...[13, 14, 15, 16].map(createFileOfUnmappedFolder),
    createVideoFile(UNMAPPED_PATH, 700_000_000, NO_NUMBER),
  ],
}

/** The numbering that the source 4 stores: 'Season 2', which nobody chose. */
const STORED_NUMBERING = { kind: 'season', seasonNumber: 2, isChosenByOwner: false } as const

/**
 * The preview of the current torrent of the source 4 of the series 101, which stores 'Season 2'. The torrent holds
 * the files of PREVIEW_WITH_UNMAPPED_FOLDER, so season 2 has no episodes for four files and the source needs
 * a check. No file is selected, because no linked episode is missing.
 */
export const PREVIEW_OF_A_SOURCE: PreviewAnswer = {
  ...PREVIEW_WITH_UNMAPPED_FOLDER,
  numbering: STORED_NUMBERING,
  numberingOrigin: 'source',
  automatic: null,
  sourceId: 4,
}

/**
 * The preview of the source 4 for a torrent with the season folders. The owner removed the link of file 08 in
 * the mapping that the source stores, so the file comes without a link, and no rule links it again.
 */
export const PREVIEW_OF_A_SOURCE_WITH_A_REMOVED_LINK: PreviewAnswer = {
  ...SEASON_FOLDERS_PREVIEW,
  numbering: STORED_NUMBERING,
  numberingOrigin: 'source',
  automatic: null,
  sourceId: 4,
  files: SEASON_FOLDERS_PREVIEW.files.map((file) =>
    file.path === PATH_OF_08
      ? createVideoFile(file.path, file.size, { bareNumbers: [8], reading: { way: 'linkRemovedByHand' } })
      : file,
  ),
}

export const NESTED_UNMAPPED_PATH = `${TOP_FOLDER}/Season 1/Recaps/Moonlit Harbor - Recap [1080p].mkv`

/**
 * The preview with two unmapped videos at different depths: one in the top folder, and one in the folder
 * 'Recaps' inside the folder 'Season 1'. No file of 'Recaps' is auto-mapped, so that folder starts collapsed.
 */
export const PREVIEW_WITH_NESTED_UNMAPPED_FILE: PreviewAnswer = {
  ...PREVIEW_WITH_UNMAPPED_FILE,
  totalSize: 31_620_460_000,
  fileCount: 30,
  files: [...PREVIEW_WITH_UNMAPPED_FILE.files, createVideoFile(NESTED_UNMAPPED_PATH, 700_000_000, NO_NUMBER)],
}

export const TORRENT_FILE_INPUT: MapperInput = {
  kind: 'torrentFile',
  fileName: 'Moonlit Harbor S01.torrent',
  data: 'ZDQ6aW5mb2U=',
}

const MAPPER_ID = 1

/** The mappers of this fixture show the list, which the mapper has at every width. */
function openListMapper(seriesId: number | null, input: MapperInput = TORRENT_FILE_INPUT): MapperState {
  return applyMapperAction(openMapper(MAPPER_ID, input, seriesId), { kind: 'setView', view: 'list' })
}

/** The input of the mapper that the mark 'Mapping needs a check' of the source 4 opens. */
export const SOURCE_INPUT: MapperInput = { kind: 'source', sourceId: 4 }

/** A mapper for the dropped .torrent file that asks for the series. */
export const MAPPER_WITH_SERIES_PICKER: MapperState = openListMapper(null)

/** A mapper that loads its first preview for the series with the id 101. */
export const MAPPER_LOADING: MapperState = openListMapper(101)

export function createFailedMapper(errorText: string): MapperState {
  return applyPreviewResult(MAPPER_LOADING, MAPPER_ID, MAPPER_LOADING.requestNumber, { errorText })!
}

export function createLoadedMapper(preview: PreviewAnswer, input: MapperInput = TORRENT_FILE_INPUT): MapperState {
  const loading = openListMapper(101, input)
  return applyPreviewResult(loading, MAPPER_ID, loading.requestNumber, { answer: preview })!
}

export const MAPPER_LOADED: MapperState = createLoadedMapper(PREVIEW_ANSWER)

/** Changes a mapper of this fixture to the lines view, in which a mapper of the page opens from 768 px. */
export function showLinesView(state: MapperState): MapperState {
  return applyMapperAction(state, { kind: 'setView', view: 'lines' })
}
