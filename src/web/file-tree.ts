import { getConflicts } from '../shared/conflicts'
import type { Conflict } from '../shared/conflicts'
import { formatSingleCode } from '../shared/episodes'
import { getLastPathPart } from '../shared/versions'
import type { PreviewAnswer, PreviewFile } from './api'
import { getFileState, getSelectedFiles } from './file-rows'
import type { FileState, RowReason } from './file-rows'

type PreviewVideo = NonNullable<PreviewFile['video']>
type PreviewEpisode = PreviewAnswer['episodes'][number]

type TreeVideo = {
  state: FileState
  isSelected: boolean
  /** The file names of the other selected files that share an episode with this file. */
  conflictNames: string[]
  /** The episode code of the link, or nothing for a file without a link. */
  code: string | null
  readNumbers: number[]
  /** The number of digits with which a read number of this torrent is printed. */
  readDigitCount: number
  /** The absolute numbers of the linked episodes. A special has none. */
  absoluteNumbers: number[]
  reason: RowReason | null
  extraCause: PreviewVideo['extraCause']
  /** The file name of the first version, for a second version only. */
  firstVersionName: string | null
}

export type TreeFile = {
  /** The full path inside the torrent. */
  path: string
  name: string
  size: number
  kind: PreviewFile['kind']
  /** The file name of the video that a sidecar file belongs to. */
  videoName: string | null
  video: TreeVideo | null
}

export type TreeFolder = {
  /** The path of the folder inside the torrent. The root of the tree has an empty id and no row. */
  id: string
  name: string
  folders: TreeFolder[]
  /** The files directly in the folder, in name order. */
  files: TreeFile[]
  /** The number of video files directly in the folder and below it. */
  videoCount: number
  /** The size of these video files in bytes. */
  videoSize: number
  /** The number of these video files that are selected. */
  selectedCount: number
  /** True when a video file lies directly in the folder. A filter that hides the file changes nothing in it. */
  hasDirectVideo: boolean
}

export type TreeRow =
  | { kind: 'folder'; depth: number; folder: TreeFolder }
  | { kind: 'file'; depth: number; file: TreeFile }

/** The ids of the folders above a file, from the top folder down. */
export function getFolderIds(path: string): string[] {
  const names = path.split('/').slice(0, -1)
  return names.map((_, index) => names.slice(0, index + 1).join('/'))
}

function getTreeVideo(
  path: string,
  video: PreviewVideo,
  episodesByCode: ReadonlyMap<string, PreviewEpisode>,
  readDigitCount: number,
  conflicts: readonly Conflict[],
): TreeVideo {
  const linkCodes = video.episodes.map(formatSingleCode)
  const linkedEpisodes = linkCodes.map((code) => episodesByCode.get(code))
  const conflictPaths = new Set(conflicts.flatMap(({ paths }) => (paths.includes(path) ? paths : [])))
  conflictPaths.delete(path)
  return {
    state: getFileState(
      video,
      linkedEpisodes.map((episode) => episode?.status),
      conflicts.some(({ code }) => linkCodes.includes(code)),
    ),
    isSelected: video.isSelected,
    conflictNames: [...conflictPaths].map(getLastPathPart),
    code: video.code,
    readNumbers: video.bareNumbers,
    readDigitCount,
    absoluteNumbers: linkedEpisodes.flatMap((episode) => episode?.absoluteNumber ?? []),
    // The server sends no reason for a link that the owner removed.
    reason: video.reason ?? (video.reading?.way === 'linkRemovedByHand' ? { kind: 'linkRemovedByHand' } : null),
    extraCause: video.extraCause,
    firstVersionName: video.firstVersionPath === null ? null : getLastPathPart(video.firstVersionPath),
  }
}

/**
 * The number of digits with which a read number of the torrent is printed. The page reads no digits from a file
 * name. It uses the digits of the highest read number of the torrent and two digits at least, which is how most
 * releases write their numbers.
 */
export function getReadDigitCount(files: readonly Pick<PreviewFile, 'video'>[]): number {
  const highestReadNumber = files.reduce((highest, file) => Math.max(highest, ...(file.video?.bareNumbers ?? [])), 0)
  return Math.max(2, String(highestReadNumber).length)
}

/**
 * Puts every file of a preview at its place in the folder tree. The files of the answer are in name order,
 * and the tree keeps that order inside each folder.
 */
export function buildFileTree({ files, episodes }: Pick<PreviewAnswer, 'files' | 'episodes'>): TreeFolder {
  const episodesByCode = new Map(episodes.map((episode) => [episode.code, episode]))
  const readDigitCount = getReadDigitCount(files)
  const conflicts = getConflicts(getSelectedFiles(files))

  const createFolder = (id: string): TreeFolder => ({
    id,
    name: getLastPathPart(id),
    folders: [],
    files: [],
    videoCount: 0,
    videoSize: 0,
    selectedCount: 0,
    hasDirectVideo: false,
  })
  const root = createFolder('')
  const foldersById = new Map([[root.id, root]])
  for (const file of files) {
    const { path, video } = file
    const foldersAbove = [root]
    for (const id of getFolderIds(path)) {
      let folder = foldersById.get(id)
      if (folder === undefined) {
        folder = createFolder(id)
        foldersById.set(id, folder)
        foldersAbove.at(-1)!.folders.push(folder)
      }
      foldersAbove.push(folder)
    }
    foldersAbove.at(-1)!.files.push({
      path,
      name: getLastPathPart(path),
      size: file.size,
      kind: file.kind,
      videoName: file.videoPath === null ? null : getLastPathPart(file.videoPath),
      video: video === null ? null : getTreeVideo(path, video, episodesByCode, readDigitCount, conflicts),
    })
    if (file.kind !== 'video') continue
    foldersAbove.at(-1)!.hasDirectVideo = true
    for (const folder of foldersAbove) {
      folder.videoCount += 1
      folder.videoSize += file.size
      if (video?.isSelected) folder.selectedCount += 1
    }
  }
  return root
}

/**
 * The folders that start expanded: those that hold an auto-mapped file at any depth, and every folder when
 * no file is auto-mapped. A file is auto-mapped when the mapping rules gave it a link, also when Sonarr
 * already has the episode. A stored link made by hand does not make a file auto-mapped.
 */
export function getDefaultExpandedFolderIds(files: readonly PreviewFile[]): Set<string> {
  const autoMappedFiles = files.filter(
    ({ video }) => video !== null && video.episodes.length > 0 && video.reading?.way !== 'linkMadeByHand',
  )
  const filesToShow = autoMappedFiles.length > 0 ? autoMappedFiles : files
  return new Set(filesToShow.flatMap((file) => getFolderIds(file.path)))
}

/**
 * The tree with the files that a filter shows. A folder without a shown file at any depth is left out,
 * and a folder that stays keeps the counts of all its video files.
 */
export function filterFileTree(folder: TreeFolder, shownPaths: ReadonlySet<string>): TreeFolder {
  const folders = folder.folders.map((child) => filterFileTree(child, shownPaths))
  return {
    ...folder,
    folders: folders.filter((child) => child.folders.length + child.files.length > 0),
    files: folder.files.filter((file) => shownPaths.has(file.path)),
  }
}

/** The rows of the tree from top to bottom. A collapsed folder has its own row and no row below it. */
export function getTreeRows(root: TreeFolder, expandedFolderIds: ReadonlySet<string>): TreeRow[] {
  const rows: TreeRow[] = []
  const addRowsOf = (folder: TreeFolder, depth: number) => {
    for (const child of folder.folders) {
      rows.push({ kind: 'folder', depth, folder: child })
      if (expandedFolderIds.has(child.id)) addRowsOf(child, depth + 1)
    }
    for (const file of folder.files) rows.push({ kind: 'file', depth, file })
  }
  addRowsOf(root, 0)
  return rows
}
