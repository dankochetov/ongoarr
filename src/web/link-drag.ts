import { formatEpisodeCode, formatSingleCode } from '../shared/episodes'
import type { SeasonAndEpisodeNumber } from '../shared/episodes'
import type { SkipCause } from '../shared/range-plan'
import { getActionOfPortOnTarget } from './episode-rows'
import { formatFileCount, formatSeasonName } from './formats'
import { getEndRow, getStartRow } from './link-lines'
import type { LineRow, PreviewLine } from './link-lines'
import { getAddedEpisodes, getMovedEpisodes, getPortRange, planRange } from './mapper-actions'
import type { MapperAction } from './mapper-actions'
import type { ArmedPort, MappedPreview, PressTarget } from './mapper-files'

/** What a drag holds: a file, a folder, or the episode end of a line. The end of a line moves, or it is dropped. */
export type DragSource =
  | { kind: 'file'; path: string }
  | { kind: 'folder'; folderId: string }
  | { kind: 'move'; path: string; episode: SeasonAndEpisodeNumber }

/** What a release of the drag would do at the place of the pointer. */
export type DragOutcome = {
  /** The text of the label next to the pointer. */
  text: string
  /** The preview lines. A refused drop has one line from the dragged row to the row under the pointer. */
  lines: PreviewLine[]
  isRefused: boolean
  /**
   * The action of a release here, or nothing when the release sends no action. A refused drop sends its action too.
   * The mapper then changes nothing and says why in a toast.
   */
  action: MapperAction | null
}

const FILE_HINT = 'Drop on an episode or a season'
const FOLDER_HINT = 'Drop on an episode or a season to map the videos of the folder'

/** Within this distance of the top or the bottom edge of a column, the column scrolls by itself. */
const EDGE_ZONE = 40

/** -1 scrolls up, 1 scrolls down, and 0 does not scroll. A pointer beyond an edge counts as at that edge. */
export function getScrollDirection(pointerY: number, listTop: number, listBottom: number): -1 | 0 | 1 {
  if (pointerY - listTop <= EDGE_ZONE) return -1
  return listBottom - pointerY <= EDGE_ZONE ? 1 : 0
}

function getTargetRow(target: PressTarget): LineRow {
  return target.kind === 'season'
    ? { kind: 'season', id: target.seasonNumber }
    : { kind: 'episode', id: formatSingleCode(target.episode) }
}

function getSourceRow(source: DragSource, expandedFolderIds: ReadonlySet<string>): LineRow {
  return source.kind === 'folder'
    ? { kind: 'folder', id: source.folderId }
    : getStartRow(source.path, expandedFolderIds)
}

function getPort(source: Exclude<DragSource, { kind: 'move' }>): ArmedPort {
  return source.kind === 'file' ? { kind: 'file', id: source.path } : { kind: 'folder', id: source.folderId }
}

function refuse(reason: string, start: LineRow, target: PressTarget, action: MapperAction | null): DragOutcome {
  const lines = [{ start, end: getTargetRow(target) }]
  return { text: `Not possible: ${reason}`, lines, isRefused: true, action }
}

const NOT_FOLLOWING = 'the episodes do not follow each other'

function getSkipReason(cause: SkipCause, target: PressTarget): string {
  if (cause === 'noNumber') return 'the file has no number in its name'
  const isSpecial = target.kind === 'season' ? target.seasonNumber === 0 : target.episode.seasonNumber === 0
  return `the position is past the last ${isSpecial ? 'special' : 'episode'}`
}

function getMoveOutcome(
  mapped: MappedPreview,
  source: Extract<DragSource, { kind: 'move' }>,
  target: PressTarget | null,
): DragOutcome {
  const { path, episode: from } = source
  const start: LineRow = { kind: 'file', id: path }
  if (target === null) {
    const text = `Drop on empty space to remove the link to ${formatSingleCode(from)}`
    return { text, lines: [], isRefused: false, action: { kind: 'removeEnd', path, episode: from } }
  }
  // A season header is no empty space, so a drop there removes nothing and sends no action.
  if (target.kind === 'season') return refuse('a season takes no end of a line', start, target, null)
  const action: MapperAction = { kind: 'moveEnd', path, from, to: target.episode }
  const episodes = getMovedEpisodes(mapped, path, from, target.episode)
  if (episodes === null) return refuse(NOT_FOLLOWING, start, target, action)
  return {
    text: `Move the link to ${formatEpisodeCode(episodes, mapped.preview.episodes)}`,
    lines: [{ start, end: getTargetRow(target) }],
    isRefused: false,
    action,
  }
}

function getRangeOutcome(
  mapped: MappedPreview,
  expandedFolderIds: ReadonlySet<string>,
  source: Exclude<DragSource, { kind: 'move' }>,
  target: PressTarget,
): DragOutcome {
  const port = getPort(source)
  const start = getSourceRow(source, expandedFolderIds)
  const action: MapperAction = { kind: 'mapFromPort', port, target }
  const range = getPortRange(mapped, port, target)
  if (range.paths.length === 0) return refuse('no video of the folder takes part', start, target, action)
  const { method, plan } = planRange(mapped, range)
  if (plan.links.length === 0) return refuse(getSkipReason(plan.skipped[0]!.cause, target), start, target, action)

  const { collapsedSeasons } = mapped.mapping
  const lines = plan.links.flatMap(({ name, episodes }) =>
    episodes.map((listed) => ({
      start: getStartRow(name, expandedFolderIds),
      end: getEndRow(listed.code, listed.seasonNumber, collapsedSeasons),
    })),
  )
  if (source.kind === 'file') {
    const code = formatEpisodeCode(plan.links[0]!.episodes, mapped.preview.episodes)
    return { text: `Link to ${code}`, lines, isRefused: false, action }
  }
  const targetText =
    target.kind === 'season'
      ? `to ${formatSeasonName(target.seasonNumber)}`
      : `from ${formatSingleCode(target.episode)}`
  const methodText = method === 'byNumber' ? 'by number' : 'in name order'
  const skippedText = plan.skipped.length === 0 ? '' : `, ${plan.skipped.length} skipped`
  const text = `Map ${formatFileCount(plan.links.length)} ${targetText} ${methodText}${skippedText}`
  return { text, lines, isRefused: false, action }
}

/**
 * What a release of the drag does at the place of the pointer, and what the label next to the pointer says.
 * The target is the episode row or the season header under the pointer, or nothing over empty space.
 * The Alt key is no input: it changes nothing.
 */
export function getDragOutcome(
  mapped: MappedPreview,
  expandedFolderIds: ReadonlySet<string>,
  source: DragSource,
  target: PressTarget | null,
  isShiftHeld: boolean,
): DragOutcome {
  if (source.kind === 'move') return getMoveOutcome(mapped, source, target)
  if (target === null) {
    return { text: source.kind === 'file' ? FILE_HINT : FOLDER_HINT, lines: [], isRefused: false, action: null }
  }
  const action = getActionOfPortOnTarget(getPort(source), target, isShiftHeld)
  if (action.kind !== 'linkFile' && action.kind !== 'addEpisode') {
    return getRangeOutcome(mapped, expandedFolderIds, source, target)
  }
  const start = getSourceRow(source, expandedFolderIds)
  if (action.kind === 'linkFile') {
    const lines = [{ start, end: getTargetRow(target) }]
    return { text: `Link to ${formatSingleCode(action.episode)}`, lines, isRefused: false, action }
  }
  const episodes = getAddedEpisodes(mapped, action.path, action.episode)
  if (episodes === null) return refuse(NOT_FOLLOWING, start, target, action)
  const text = `Add: ${formatEpisodeCode(episodes, mapped.preview.episodes)}`
  return { text, lines: [{ start, end: getTargetRow(target) }], isRefused: false, action }
}
