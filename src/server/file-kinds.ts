import { compareInNameOrder } from '../shared/name-order'
import type { FileWithKind } from '../shared/selection'
import { getFolder } from '../shared/versions'
import { WORD_CHARACTER, isVideo, readFileName } from './file-names'
import type { TorrentFile } from './torrent'

const SHARED_FILE_SIZE_LIMIT = 100 * 1024 * 1024
const STARTS_WITH_LETTER_OR_DIGIT = new RegExp(`^${WORD_CHARACTER}`, 'u')

type Video = {
  name: string
  folder: string
  /** The name without the folder and without the extension, in lower case. */
  baseName: string
  numberKey: string | null
}

function getNameInLowerCase(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1).toLowerCase()
}

/** The explicit code or the bare numbers of a name as one text. Two names with the same key have the same number. */
function getNumberKey(path: string, seriesTitles: readonly string[]): string | null {
  const { explicitCode, bareNumbers } = readFileName(path, seriesTitles)
  if (explicitCode !== null) {
    const { first, last } = explicitCode
    return `S${first.seasonNumber}E${first.episodeNumber}-S${last.seasonNumber}E${last.episodeNumber}`
  }
  return bareNumbers.length === 0 ? null : bareNumbers.join(',')
}

/** The number of folders, from the top folder on, that two folder paths share. The same folder shares the most. */
function countSharedFolders(firstFolder: string, secondFolder: string): number {
  const firstParts = firstFolder.split('/')
  const secondParts = secondFolder.split('/')
  let count = 0
  while (count < firstParts.length && firstParts[count] === secondParts[count]) count += 1
  return count
}

/**
 * The video with the longest base name that starts the name of the file, when no letter and no digit follows it.
 * Of two videos with the same base name the one in the nearest folder wins, and then the first in name order.
 */
function findVideoByBaseName(path: string, videos: readonly Video[]): Video | undefined {
  const fileName = getNameInLowerCase(path)
  const folder = getFolder(path)
  return videos
    .filter(({ baseName }) => baseName !== '' && fileName.startsWith(baseName))
    .filter(({ baseName }) => !STARTS_WITH_LETTER_OR_DIGIT.test(fileName.slice(baseName.length)))
    .toSorted(
      (first, second) =>
        second.baseName.length - first.baseName.length ||
        countSharedFolders(second.folder, folder) - countSharedFolders(first.folder, folder) ||
        compareInNameOrder(first.name, second.name),
    )[0]
}

/** The video in the folder of the file that has the number of the file, when exactly one video there has it. */
function findVideoByNumber(path: string, videos: readonly Video[], seriesTitles: readonly string[]): Video | undefined {
  const numberKey = getNumberKey(path, seriesTitles)
  if (numberKey === null) return undefined
  const folder = getFolder(path)
  const videosWithNumber = videos.filter((video) => video.folder === folder && video.numberKey === numberKey)
  return videosWithNumber.length === 1 ? videosWithNumber[0] : undefined
}

/**
 * Gives every file of a torrent its kind: video, sidecar file with its video, shared file or other.
 * The kinds depend on the names and the sizes only, and not on the links.
 * Each file that is not a video is compared with every video, so the cost grows with the number of files times
 * the number of videos.
 */
export function getFileKinds(files: readonly TorrentFile[], seriesTitles: readonly string[]): FileWithKind[] {
  const videos = files
    .filter((file) => isVideo(file.name))
    .map((file) => ({
      name: file.name,
      folder: getFolder(file.name),
      baseName: getNameInLowerCase(file.name).replace(/\.[^.]*$/, ''),
      numberKey: getNumberKey(file.name, seriesTitles),
    }))
  return files.map((file) => {
    if (isVideo(file.name)) return { ...file, kind: 'video' }
    const video = findVideoByBaseName(file.name, videos) ?? findVideoByNumber(file.name, videos, seriesTitles)
    if (video !== undefined) return { ...file, kind: 'sidecar', videoName: video.name }
    return { ...file, kind: file.size <= SHARED_FILE_SIZE_LIMIT ? 'shared' : 'other' }
  })
}
