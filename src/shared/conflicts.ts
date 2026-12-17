import { compareEpisodeCodes, formatSingleCode } from './episodes'
import type { SeasonAndEpisodeNumber } from './episodes'
import { getLastPathPart } from './versions'

/** One episode with two or more selected files. */
export type Conflict = {
  code: string
  /** The paths of the selected files that share the episode, in the order of the given files. */
  paths: string[]
}

type SelectedFile = {
  /** The full path inside the torrent. */
  path: string
  episodes: readonly SeasonAndEpisodeNumber[]
}

/** The conflicts among the selected files, in the order of their episodes. */
export function getConflicts(selectedFiles: readonly SelectedFile[]): Conflict[] {
  const selectedLinks = selectedFiles.flatMap(({ path, episodes }) =>
    episodes.map((episode) => ({ code: formatSingleCode(episode), path })),
  )
  return [...Map.groupBy(selectedLinks, ({ code }) => code)]
    .filter(([, links]) => links.length > 1)
    .map(([code, links]) => ({ code, paths: links.map(({ path }) => path) }))
    .sort((first, second) => compareEpisodeCodes(first.code, second.code))
}

/** The sentence that names a conflict to the owner, in a toast of the mapper and in the text of a refused download. */
export function formatConflict({ code, paths }: Conflict): string {
  return `${code} has ${paths.length} selected files: ${paths.map(getLastPathPart).join(', ')}.`
}
