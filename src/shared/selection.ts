import type { EpisodeStatus, SeasonAndEpisodeNumber } from './episodes'
import { compareInNameOrder } from './name-order'

type FileWithEpisodes<LinkedEpisode> = {
  /** The full path inside the torrent. */
  name: string
  kind: 'episodeFile' | 'extra' | 'secondVersion'
  /** The link: the episodes of the file. A file without a link has none. */
  episodes: readonly LinkedEpisode[]
}

/** A video file with its link, in the form that the mapping result and the preview answer have. */
export type LinkedFile = FileWithEpisodes<SeasonAndEpisodeNumber & { status: EpisodeStatus }>

/**
 * The names of the files that are no second version and have a wanted episode.
 * The files are taken in name order, and a file that shares an episode with a taken file is left out,
 * so the result holds no conflict.
 */
export function getNamesWithoutConflict<LinkedEpisode extends SeasonAndEpisodeNumber>(
  files: readonly FileWithEpisodes<LinkedEpisode>[],
  isWanted: (episode: LinkedEpisode) => boolean,
): Set<string> {
  const names = new Set<string>()
  const takenEpisodes = new Set<string>()
  for (const file of files.toSorted((first, second) => compareInNameOrder(first.name, second.name))) {
    const episodeKeys = file.episodes.map((episode) => `${episode.seasonNumber}:${episode.episodeNumber}`)
    const hasTakenEpisode = episodeKeys.some((key) => takenEpisodes.has(key))
    if (file.kind === 'secondVersion' || !file.episodes.some(isWanted) || hasTakenEpisode) continue
    names.add(file.name)
    for (const key of episodeKeys) takenEpisodes.add(key)
  }
  return names
}

/** The names of the video files that a preview marks as selected: one file for each missing episode. */
export function getDefaultSelection(files: readonly LinkedFile[]): Set<string> {
  return getNamesWithoutConflict(files, (episode) => episode.status === 'missing')
}

/**
 * The names of the files that are selected after an action of the owner changed their links.
 * A changed file whose name is not in the result loses its tick.
 */
export function getSelectionAfterLinkChange(changedFiles: readonly LinkedFile[]): Set<string> {
  return getNamesWithoutConflict(changedFiles, ({ status }) => status === 'missing' || status === 'upcoming')
}

/** A file of a torrent with its kind. A file of the kind 'other' never downloads. */
export type FileWithKind = {
  /** The full path inside the torrent. */
  name: string
  /** The size in bytes. */
  size: number
} & ({ kind: 'video' | 'shared' | 'other' } | { kind: 'sidecar'; videoName: string })

/**
 * The files that the server downloads for a selection: the selected videos, their sidecar files and,
 * with at least one selected video, every shared file. Only a video can be selected.
 */
export function getDownloadFiles(files: readonly FileWithKind[], selectedNames: ReadonlySet<string>): FileWithKind[] {
  const videoNames = new Set(
    files.filter((file) => file.kind === 'video' && selectedNames.has(file.name)).map((file) => file.name),
  )
  if (videoNames.size === 0) return []
  return files.filter(
    (file) => file.kind === 'shared' || videoNames.has(file.kind === 'sidecar' ? file.videoName : file.name),
  )
}

export function getDownloadSize(files: readonly FileWithKind[], selectedNames: ReadonlySet<string>): number {
  return getDownloadFiles(files, selectedNames).reduce((size, file) => size + file.size, 0)
}
