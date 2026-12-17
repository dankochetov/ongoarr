import { getConflicts } from '../shared/conflicts'
import { formatSingleCode } from '../shared/episodes'
import type { PreviewAnswer } from './api'
import { getSeasons } from './episode-grid'
import type { Season } from './episode-grid'
import { getSelectedFiles } from './file-rows'
import type { MapperAction } from './mapper-actions'
import { getMapperFiles } from './mapper-files'
import type { ArmedPort, MappedPreview, PressTarget } from './mapper-files'

/** An episode of the preview answer with the facts of its links. */
export type EpisodeFacts = PreviewAnswer['episodes'][number] & {
  linkedFileCount: number
  selectedFileCount: number
  isConflict: boolean
}

export type ColumnSeason = Season<EpisodeFacts> & {
  /** The number of episodes with the status 'missing'. */
  missingCount: number
  /** The number of these missing episodes that a selected file is linked to. */
  coveredCount: number
}

/**
 * The seasons of the episodes column with the links and the ticks of the moment. The seasons stand in series
 * order with the specials last.
 */
export function getColumnSeasons(mapped: MappedPreview): ColumnSeason[] {
  const files = getMapperFiles(mapped)
  const links = files.flatMap(({ video }) => {
    if (video === null) return []
    return video.episodes.map((episode) => ({ code: formatSingleCode(episode), isSelected: video.isSelected }))
  })
  const linksByCode = Map.groupBy(links, ({ code }) => code)
  const conflictCodes = new Set(getConflicts(getSelectedFiles(files)).map(({ code }) => code))

  return getSeasons(mapped.preview.episodes).map(({ seasonNumber, episodes }) => {
    const columnEpisodes = episodes.map((episode) => {
      const episodeLinks = linksByCode.get(episode.code) ?? []
      return {
        ...episode,
        linkedFileCount: episodeLinks.length,
        selectedFileCount: episodeLinks.filter(({ isSelected }) => isSelected).length,
        isConflict: conflictCodes.has(episode.code),
      }
    })
    const missingEpisodes = columnEpisodes.filter((episode) => episode.status === 'missing')
    return {
      seasonNumber,
      episodes: columnEpisodes,
      missingCount: missingEpisodes.length,
      coveredCount: missingEpisodes.filter((episode) => episode.selectedFileCount > 0).length,
    }
  })
}

/**
 * The action of a port on a row of the episodes column, for a press with the port armed and for a drop of the port.
 * A file on an episode links the file, and with Shift it adds the episode. Every other case is the range action.
 */
export function getActionOfPortOnTarget(port: ArmedPort, target: PressTarget, isShiftHeld: boolean): MapperAction {
  if (port.kind === 'file' && target.kind === 'episode') {
    return { kind: isShiftHeld ? 'addEpisode' : 'linkFile', path: port.id, episode: target.episode }
  }
  return { kind: 'mapFromPort', port, target }
}

/**
 * The action of a press on a row of the episodes column. With nothing armed the press highlights an episode or
 * toggles a season. With an armed port the press runs the action of a drop of that port there.
 */
export function getPressAction(armedPort: ArmedPort | null, target: PressTarget, isShiftHeld: boolean): MapperAction {
  if (armedPort !== null) return getActionOfPortOnTarget(armedPort, target, isShiftHeld)
  return target.kind === 'season'
    ? { kind: 'toggleSeason', seasonNumber: target.seasonNumber }
    : { kind: 'highlightEpisode', code: formatSingleCode(target.episode) }
}
