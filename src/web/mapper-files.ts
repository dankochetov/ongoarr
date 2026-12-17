import { getConflicts } from '../shared/conflicts'
import { formatSingleCode, mapStoredCode } from '../shared/episodes'
import type { CodeErrorCause, SeasonAndEpisodeNumber } from '../shared/episodes'
import type { RangeMethod } from '../shared/range-plan'
import { getDefaultSelection, getDownloadSize, getNamesWithoutConflict } from '../shared/selection'
import type { FileWithKind, LinkedFile } from '../shared/selection'
import { findFirstVersion, getLastPathPart } from '../shared/versions'
import type { PreviewAnswer, PreviewFile } from './api'
import { getSeasons } from './episode-grid'
import { CODE_ERROR_TEXTS, getReasonText, getSelectedFiles } from './file-rows'
import { formatEpisodeCount } from './formats'
import type { ToastTone } from './toasts'

type PreviewVideo = NonNullable<PreviewFile['video']>

export type MapperFilter = 'all' | 'missing' | 'notMapped' | 'conflicts'

export type MapperView = 'lines' | 'list'

/**
 * The row of the file tree whose port the owner pressed. The id is the path of the file or the id of the folder.
 * The next press on an episode row or on a season header acts on this row.
 */
export type ArmedPort = { kind: 'file' | 'folder'; id: string }

/** The row of the episodes column that a press names: an episode row or a season header. */
export type PressTarget =
  | { kind: 'episode'; episode: SeasonAndEpisodeNumber }
  | { kind: 'season'; seasonNumber: number }

/** The links made by hand and the selection as they were before a step, or after a step that was undone. */
type HistoryStep = {
  id: number
  linksMadeByHand: ReadonlyMap<string, string>
  selectedPaths: ReadonlySet<string>
}

export type WrongCode = { text: string; cause: CodeErrorCause }

type Problem = {
  /** The file that 'Show the file' shows. */
  path: string
  text: string
}

/** A range action that the button of a toast runs again with the other method, in place of the step of that toast. */
export type RangeRetry = {
  /** The history step of the range action of the toast, or nothing when that action changed no link and no tick. */
  stepId: number | null
  /** The request number of the mapper at the time of the range action. A later preview has a higher one. */
  requestNumber: number
  /** The paths of the files of the set. */
  paths: readonly string[]
  target: SeasonAndEpisodeNumber
  /** True when the target is the first episode of the season of a season header. The number 1 then lands on it. */
  isOnSeasonHeader: boolean
  method: RangeMethod
}

export type MapperMessage = {
  text: string
  tone: ToastTone
  /** The history step that the 'Undo' button of the toast takes back. */
  undoStepId: number | null
  /** Only the message of a range action that mapped files carries it. */
  rangeRetry?: RangeRetry
}

/** The parts of the mapper state that the actions of the owner change. Every path is a path inside the torrent. */
export type MappingWork = {
  filter: MapperFilter
  /** The numbers of the seasons whose episode rows the episodes column hides. */
  collapsedSeasons: ReadonlySet<number>
  /** The code of the episode that the owner highlighted with a press, or nothing. */
  highlightedCode: string | null
  /** Nothing while no row is armed. Only the lines view has ports, so a change to the list ends the armed state. */
  armedPort: ArmedPort | null
  /** The path of the file that the last action linked through its armed port. Every other action leaves nothing. */
  portPathToFocus: string | null
  /** The code of each link that the owner made, by the path of the file. An empty code is a removed link. */
  linksMadeByHand: ReadonlyMap<string, string>
  /** The paths of the selected video files. */
  selectedPaths: ReadonlySet<string>
  /** The typed text of each code field that holds a wrong code, by the path of the file. */
  wrongCodes: ReadonlyMap<string, WrongCode>
  undoSteps: readonly HistoryStep[]
  redoSteps: readonly HistoryStep[]
  nextStepId: number
  /** The list that a blocked download shows. It is empty until the owner confirms a mapping with problems. */
  problems: readonly Problem[]
  /** What the last action reports. The page shows each message as a toast. */
  messages: readonly MapperMessage[]
}

/** A mapper that shows rows: the preview answer and what the owner changed in it. */
export type MappedPreview = { preview: PreviewAnswer; mapping: MappingWork }

/**
 * The links that the preview of a source holds as stored: a link made by hand, and a removed link with an empty
 * code. The page counts both as changes made by hand. A stored link to an episode that Sonarr lost gives the file
 * no link, and the file keeps its reason instead.
 */
function getStoredLinks(files: PreviewAnswer['files']): Map<string, string> {
  return new Map(
    files.flatMap(({ path, video }): [string, string][] => {
      if (video?.reading?.way === 'linkRemovedByHand') return [[path, '']]
      if (video?.reading?.way === 'linkMadeByHand' && video.code !== null) return [[path, video.code]]
      return []
    }),
  )
}

/** The seasons of the list in which no file of the preview is linked to an episode. */
function getSeasonsWithoutLinks({ files, episodes }: Pick<PreviewAnswer, 'files' | 'episodes'>): Set<number> {
  const linkedSeasons = files.flatMap(({ video }) => video?.episodes.map((episode) => episode.seasonNumber) ?? [])
  return new Set(episodes.map((episode) => episode.seasonNumber)).difference(new Set(linkedSeasons))
}

function getTicksOfAnswer(files: PreviewAnswer['files']): Set<string> {
  return new Set(files.filter((file) => file.video?.isSelected).map((file) => file.path))
}

/**
 * The mapping work of a preview that just arrived. A later preview of one mapper continues the step ids of the
 * preview before it, so that the 'Undo' of an old toast finds no step with its id. Each season without a link
 * starts collapsed.
 */
export function createMappingWork(preview: Pick<PreviewAnswer, 'files' | 'episodes'>, nextStepId: number): MappingWork {
  return {
    filter: 'all',
    collapsedSeasons: getSeasonsWithoutLinks(preview),
    highlightedCode: null,
    armedPort: null,
    portPathToFocus: null,
    linksMadeByHand: getStoredLinks(preview.files),
    selectedPaths: getTicksOfAnswer(preview.files),
    wrongCodes: new Map(),
    undoSteps: [],
    redoSteps: [],
    nextStepId,
    problems: [],
    messages: [],
  }
}

/**
 * The mapping work after a later preview of the same torrent for the same series. A file whose link the owner
 * set or removed keeps that link and its tick, by its path. Every other file takes its tick from the new answer.
 * The filter, the collapsed seasons, the highlighted episode, the armed port and the history stay, and the load adds
 * no history step.
 */
export function applyLaterPreview(mapping: MappingWork, preview: Pick<PreviewAnswer, 'files'>): MappingWork {
  const pathsChangedByHand = new Set(mapping.linksMadeByHand.keys())
  const ticksOfAnswer = getTicksOfAnswer(preview.files)
  const keptTicks = mapping.selectedPaths.intersection(pathsChangedByHand)
  return {
    ...mapping,
    selectedPaths: ticksOfAnswer.difference(pathsChangedByHand).union(keptTicks),
    wrongCodes: new Map(),
    problems: [],
    messages: [],
  }
}

type LinksAndTicks = Pick<MappingWork, 'linksMadeByHand' | 'selectedPaths'>

/** The paths of the files whose link made by hand or whose tick differs between two mappings of one preview. */
export function getChangedPaths(before: LinksAndTicks, after: LinksAndTicks): Set<string> {
  const linkedPaths = new Set([...before.linksMadeByHand.keys(), ...after.linksMadeByHand.keys()])
  const pathsWithChangedLink = [...linkedPaths].filter(
    (path) => before.linksMadeByHand.get(path) !== after.linksMadeByHand.get(path),
  )
  return before.selectedPaths.symmetricDifference(after.selectedPaths).union(new Set(pathsWithChangedLink))
}

export function getMapperMode(preview: Pick<PreviewAnswer, 'sourceId'>): 'newTopic' | 'existingSource' {
  return preview.sourceId === null ? 'newTopic' : 'existingSource'
}

/**
 * Gives the video the link that the owner made or removed by hand, in the form that the preview answer uses for
 * a stored link made by hand.
 */
function getVideoWithLinkMadeByHand(video: PreviewVideo, code: string, allEpisodes: PreviewAnswer['episodes']) {
  const { episodes, reading, reason } = mapStoredCode(code, allEpisodes)
  return {
    ...video,
    kind: 'episodeFile',
    extraCause: null,
    firstVersionPath: null,
    episodes: episodes.map(({ seasonNumber, episodeNumber }) => ({ seasonNumber, episodeNumber })),
    code: episodes.length === 0 ? null : code,
    reading,
    isLinkedThroughNumbering: false,
    reason,
  } satisfies PreviewVideo
}

type VersionedVideo = { path: string; version: number | null; linkKey: string | null }

/** The links of the moment decide which file with a version suffix is a second version. */
function getVideoWithVersionKind(file: VersionedVideo, video: PreviewVideo, videos: VersionedVideo[]): PreviewVideo {
  if (file.version === null || file.linkKey === null) return video
  const firstVersion = findFirstVersion(file, videos)
  if (firstVersion === undefined) return { ...video, kind: 'episodeFile', firstVersionPath: null }
  return { ...video, kind: 'secondVersion', firstVersionPath: firstVersion.path }
}

// Every derived value of one state asks for the same file list, so the list is built one time for each mapping.
const filesOfMapping = new WeakMap<MappingWork, { preview: PreviewAnswer; files: PreviewFile[] }>()

/**
 * The files of the preview with the links and the ticks of the moment, in the form of the preview answer.
 * The link of a video file is its link made by hand when it has one, and the link of the answer in every
 * other case.
 */
export function getMapperFiles({ preview, mapping }: MappedPreview): PreviewFile[] {
  const cached = filesOfMapping.get(mapping)
  if (cached?.preview === preview) return cached.files
  const files = preview.files.map((file) => {
    if (file.video === null) return file
    const code = mapping.linksMadeByHand.get(file.path)
    const video = code === undefined ? file.video : getVideoWithLinkMadeByHand(file.video, code, preview.episodes)
    return { ...file, video: { ...video, isSelected: mapping.selectedPaths.has(file.path) } }
  })
  const videos = files.flatMap(({ path, video }) =>
    video === null ? [] : [{ path, version: video.version, linkKey: video.code }],
  )
  const filesWithVersions = files.map((file) => {
    const versioned = videos.find(({ path }) => path === file.path)
    if (file.video === null || versioned === undefined) return file
    return { ...file, video: getVideoWithVersionKind(versioned, file.video, videos) }
  })
  filesOfMapping.set(mapping, { preview, files: filesWithVersions })
  return filesWithVersions
}

function getLinkedFiles(mapped: MappedPreview): LinkedFile[] {
  const statuses = new Map(mapped.preview.episodes.map((episode) => [episode.code, episode.status]))
  return getMapperFiles(mapped).flatMap(({ path, video }) => {
    if (video === null) return []
    const episodes = video.episodes.map((episode) => ({
      ...episode,
      // No selection rule wants an episode without a status, which is an episode that the list does not hold.
      status: statuses.get(formatSingleCode(episode)) ?? 'unmonitored',
    }))
    return [{ name: path, kind: video.kind, episodes }]
  })
}

/** The missing set: the default selection applied to the links of the moment. */
export function getMissingPaths(mapped: MappedPreview): Set<string> {
  return getDefaultSelection(getLinkedFiles(mapped))
}

/** Every linked file that is no second version, and for each episode only the first file in name order. */
export function getAllLinkedPaths(mapped: MappedPreview): Set<string> {
  return getNamesWithoutConflict(getLinkedFiles(mapped), () => true)
}

/** The notice shows when at least one file is linked and every linked episode already has a file. */
export function hasFileForEveryLinkedEpisode(mapped: MappedPreview): boolean {
  const statuses = getLinkedFiles(mapped).flatMap((file) => file.episodes.map((episode) => episode.status))
  return statuses.length > 0 && statuses.every((status) => status === 'have')
}

/**
 * The episode at which the picker of the range control starts: the first missing episode, or the first episode
 * when none is missing. The order is that of the picker, with the specials last.
 */
export function getDefaultRangeTarget(
  episodes: PreviewAnswer['episodes'],
): PreviewAnswer['episodes'][number] | undefined {
  const pickerOrder = getSeasons(episodes).flatMap((season) => season.episodes)
  return pickerOrder.find((episode) => episode.status === 'missing') ?? pickerOrder[0]
}

function isUnmapped({ video }: PreviewFile): boolean {
  return video !== null && video.episodes.length === 0 && video.kind !== 'extra'
}

/** The paths of the files whose rows a filter shows. Without a filter it is the filter of the state. */
export function getShownPaths(mapped: MappedPreview, filter: MapperFilter = mapped.mapping.filter): Set<string> {
  const files = getMapperFiles(mapped)
  if (filter === 'missing') return getMissingPaths(mapped)
  if (filter === 'conflicts') {
    return new Set(getConflicts(getSelectedFiles(files)).flatMap((conflict) => conflict.paths))
  }
  return new Set((filter === 'all' ? files : files.filter(isUnmapped)).map((file) => file.path))
}

/** The video files below a folder, at any depth, that the filter of the state shows. */
export function getFolderVideoPaths(mapped: MappedPreview, folderId: string): Set<string> {
  const shownPaths = getShownPaths(mapped)
  const videos = mapped.preview.files.filter((file) => file.video !== null && file.path.startsWith(`${folderId}/`))
  return new Set(videos.map((file) => file.path)).intersection(shownPaths)
}

/**
 * The video files directly in a folder that a folder action takes. A folder action takes no extra, also not an extra
 * that has a link made by hand, so the kind comes from the preview answer.
 */
export function getFolderActionPaths(preview: Pick<PreviewAnswer, 'files'>, folderId: string): string[] {
  return preview.files
    .filter(({ path, video }) => {
      const nameInFolder = path.startsWith(`${folderId}/`) ? path.slice(folderId.length + 1) : ''
      return video !== null && video.kind !== 'extra' && nameInFolder !== '' && !nameInFolder.includes('/')
    })
    .map((file) => file.path)
}

export type FolderCheck = 'checked' | 'mixed' | 'unchecked' | 'disabled'

export function getFolderCheck(mapped: MappedPreview, folderId: string): FolderCheck {
  const paths = getFolderVideoPaths(mapped, folderId)
  const selectedCount = paths.intersection(mapped.mapping.selectedPaths).size
  if (paths.size === 0) return 'disabled'
  if (selectedCount === 0) return 'unchecked'
  return selectedCount === paths.size ? 'checked' : 'mixed'
}

/**
 * The count of each filter. 'All', 'Missing' and 'Not mapped' count the video rows that the filter shows,
 * and 'Conflicts' counts episodes.
 */
export function getMapperCounts(mapped: MappedPreview): Record<MapperFilter, number> {
  const files = getMapperFiles(mapped)
  const videoPaths = new Set(files.filter((file) => file.video !== null).map((file) => file.path))
  const countVideos = (filter: MapperFilter) => getShownPaths(mapped, filter).intersection(videoPaths).size
  return {
    all: countVideos('all'),
    missing: countVideos('missing'),
    notMapped: countVideos('notMapped'),
    conflicts: getConflicts(getSelectedFiles(files)).length,
  }
}

function getFileWithKind({ path: name, size, kind, videoPath }: PreviewFile): FileWithKind {
  return kind === 'sidecar' ? { name, size, kind, videoName: videoPath ?? '' } : { name, size, kind }
}

export function getFooterFacts(mapped: MappedPreview): {
  selectedFileCount: number
  /** The size in bytes that the server downloads for the selection. */
  downloadSize: number
  /** The number of episodes with a conflict. */
  conflictCount: number
} {
  const files = getMapperFiles(mapped)
  const selectedPaths = new Set(files.filter((file) => file.video?.isSelected).map((file) => file.path))
  return {
    selectedFileCount: selectedPaths.size,
    downloadSize: getDownloadSize(files.map(getFileWithKind), selectedPaths),
    conflictCount: getConflicts(getSelectedFiles(files)).length,
  }
}

export type ConfirmFacts = {
  labelKind: 'download' | 'addSource' | 'saveMapping' | 'selectFiles'
  /** The number of different episodes of the selected files. */
  episodeCount: number
  /** The number of unmapped videos. Extras are not in it. */
  unmappedVideoCount: number
}

/**
 * What the confirm button says. Without a selected file that has an episode, the label depends on the mode
 * and, in the mode for a new topic, on the follow switch. The switch counts only for a followed series.
 */
export function getConfirmFacts(mapped: MappedPreview, isFollowOn: boolean): ConfirmFacts {
  const selectedVideos = getMapperFiles(mapped).flatMap(({ video }) => (video?.isSelected ? [video] : []))
  const episodeCount = new Set(selectedVideos.flatMap((video) => video.episodes.map(formatSingleCode))).size
  const getLabelKind = () => {
    if (episodeCount > 0) return 'download'
    if (getMapperMode(mapped.preview) === 'existingSource') return 'saveMapping'
    return isFollowOn && mapped.preview.isSeriesFollowed ? 'addSource' : 'selectFiles'
  }
  return { labelKind: getLabelKind(), episodeCount, unmappedVideoCount: getMapperCounts(mapped).notMapped }
}

export function getConfirmLabel({ labelKind, episodeCount, unmappedVideoCount }: ConfirmFacts): string {
  if (labelKind === 'addSource') return 'Add as a source'
  if (labelKind === 'saveMapping') return 'Save the mapping'
  if (labelKind === 'selectFiles') return 'Select files to download'
  const label = `Download ${formatEpisodeCount(episodeCount)}`
  return unmappedVideoCount === 0 ? label : `${label}, ${unmappedVideoCount} not mapped`
}

/**
 * What stops a download: each link made by hand that names no episode, each selected video without a link,
 * each conflict as one problem for its episode with its first file in name order, and each wrong code.
 */
export function getProblems(mapped: MappedPreview): Problem[] {
  const files = getMapperFiles(mapped)
  return [
    ...files.flatMap(({ path, video }) => {
      const name = getLastPathPart(path)
      if (video?.reading?.way === 'linkMadeByHand' && video.reason !== null) {
        const text = `${name} has a link made by hand, and ${getReasonText(video.reason)}.`
        return [{ path, text: `${text} Link it to another episode or remove the link.` }]
      }
      if (!video?.isSelected || video.episodes.length > 0) return []
      return [{ path, text: `${name} is selected and has no episode. Link it to an episode or clear its tick.` }]
    }),
    ...getConflicts(getSelectedFiles(files)).map(({ code, paths }) => ({
      path: paths[0]!,
      text: `${code} has ${paths.length} selected files. Keep one of them.`,
    })),
    ...files.flatMap(({ path }) => {
      const wrongCode = mapped.mapping.wrongCodes.get(path)
      if (wrongCode === undefined) return []
      return [{ path, text: `${getLastPathPart(path)}: ${CODE_ERROR_TEXTS[wrongCode.cause]}` }]
    }),
  ]
}

export function hasUnsavedWork(mapping: Pick<MappingWork, 'undoSteps' | 'wrongCodes'>): boolean {
  return mapping.undoSteps.length > 0 || mapping.wrongCodes.size > 0
}
