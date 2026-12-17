import { getConflicts } from '../shared/conflicts'
import { formatSingleCode } from '../shared/episodes'
import { getLinkedFileState, getSelectedFiles } from './file-rows'
import type { LinkedFileState } from './file-rows'
import { getFolderIds } from './file-tree'
import { getMapperFiles, getShownPaths } from './mapper-files'
import type { MappedPreview } from './mapper-files'

/**
 * A row at which a line starts or ends: the row of a file or of a folder in the file tree, and the row of
 * an episode or the header of a season in the episodes column. The id is the path, the folder id, the episode
 * code or the season number.
 */
export type LineRow = { kind: 'file' | 'folder' | 'episode'; id: string } | { kind: 'season'; id: number }

/** The text under which the page finds the row among its elements. */
export function getLineRowKey({ kind, id }: LineRow): string {
  return `${kind}:${id}`
}

/** The row that a key names. The kind stands before the first colon, and the rest of the key is the id. */
export function parseLineRowKey(key: string): LineRow {
  const colon = key.indexOf(':')
  const kind = key.slice(0, colon)
  const id = key.slice(colon + 1)
  if (kind === 'season') return { kind, id: Number(id) }
  if (kind === 'file' || kind === 'folder' || kind === 'episode') return { kind, id }
  throw new Error(`The key "${key}" names no row of the lines view.`)
}

// The lines view finds its rows, ports, season headers and lists through these attributes. FolderRow.css also
// selects the port attribute.
const ROW_ATTRIBUTE = 'data-line-row'
const PORT_ATTRIBUTE = 'data-line-port'
const COVER_ATTRIBUTE = 'data-line-cover'
const LIST_ATTRIBUTE = 'data-line-list'

export const LINE_SELECTORS = {
  row: `[${ROW_ATTRIBUTE}]`,
  port: `[${PORT_ATTRIBUTE}]`,
  /** A season header with its strip at the top, which covers the rows under it. */
  cover: `[${COVER_ATTRIBUTE}]`,
  list: `[${LIST_ATTRIBUTE}]`,
  fileList: `[${LIST_ATTRIBUTE}="files"]`,
  episodeList: `[${LIST_ATTRIBUTE}="episodes"]`,
} as const

/** The attribute of the element of a row. */
export function getLineRowAttributes(row: LineRow) {
  return { [ROW_ATTRIBUTE]: getLineRowKey(row) }
}

/** The attribute of the place where the lines of a row start or end. Without it they meet the row itself. */
export const LINE_PORT_ATTRIBUTES = { [PORT_ATTRIBUTE]: '' }

export const LINE_COVER_ATTRIBUTES = { [COVER_ATTRIBUTE]: '' }

export function getLineListAttributes(list: 'files' | 'episodes') {
  return { [LIST_ATTRIBUTE]: list }
}

/** The key of the row that the element is, or nothing for another element. */
export function readLineRowKey(element: Element | null | undefined): string | null {
  return element?.getAttribute(ROW_ATTRIBUTE) ?? null
}

/** The row of a file, or the row of the collapsed folder that hides it. */
export function getStartRow(path: string, expandedFolderIds: ReadonlySet<string>): LineRow {
  const collapsedFolderId = getFolderIds(path).find((id) => !expandedFolderIds.has(id))
  return collapsedFolderId === undefined ? { kind: 'file', id: path } : { kind: 'folder', id: collapsedFolderId }
}

/** The row of an episode, or the header of its collapsed season. */
export function getEndRow(code: string, seasonNumber: number, collapsedSeasons: ReadonlySet<number>): LineRow {
  return collapsedSeasons.has(seasonNumber) ? { kind: 'season', id: seasonNumber } : { kind: 'episode', id: code }
}

/** One line of a link: the file and one episode of its link. */
export type LinkLine = {
  path: string
  code: string
  /** The state of the file for this episode. */
  state: LinkedFileState
  start: LineRow
  end: LineRow
}

/**
 * The lines of the links of the moment, in the name order of their files. A file that the filter hides has no
 * line, and a link to an episode that the episode list does not hold has none.
 */
export function getLinkLines(mapped: MappedPreview, expandedFolderIds: ReadonlySet<string>): LinkLine[] {
  const files = getMapperFiles(mapped)
  const shownPaths = getShownPaths(mapped)
  const conflictCodes = new Set(getConflicts(getSelectedFiles(files)).map(({ code }) => code))
  const episodesByCode = new Map(mapped.preview.episodes.map((episode) => [episode.code, episode]))

  return files.flatMap(({ path, video }) => {
    if (video === null || !shownPaths.has(path)) return []
    const start = getStartRow(path, expandedFolderIds)
    return video.episodes.flatMap((linkedEpisode): LinkLine[] => {
      const episode = episodesByCode.get(formatSingleCode(linkedEpisode))
      if (episode === undefined) return []
      const { code, seasonNumber } = episode
      const state = getLinkedFileState(video.isSelected, [episode.status], conflictCodes.has(code))
      const end = getEndRow(code, seasonNumber, mapped.mapping.collapsedSeasons)
      return [{ path, code, state, start, end }]
    })
  })
}

export type Box = { left: number; top: number; right: number; bottom: number }

type Point = { x: number; y: number }

/** What the lines view measures on the screen. Every box is measured from the top left corner of the view. */
export type LinePlaces = {
  /** The box of the port of each row that the view shows, by the key of the row. */
  ports: Readonly<Record<string, Box>>
  /** The visible part of the scrolling list of each column. */
  fileList: Box
  episodeList: Box
  /** The boxes of the season headers. A header that sticks to the top of the list covers episode rows. */
  seasonHeaders: readonly Box[]
}

function isSameBox(one: Box, other: Box): boolean {
  return one.left === other.left && one.top === other.top && one.right === other.right && one.bottom === other.bottom
}

/** True when two measurements found every row, both lists and every season header at the same place. */
export function arePlacesEqual(one: LinePlaces | null, other: LinePlaces | null): boolean {
  if (one === null || other === null) return one === other
  const keys = Object.keys(one.ports)
  return (
    keys.length === Object.keys(other.ports).length &&
    keys.every((key) => other.ports[key] !== undefined && isSameBox(one.ports[key]!, other.ports[key])) &&
    isSameBox(one.fileList, other.fileList) &&
    isSameBox(one.episodeList, other.episodeList) &&
    one.seasonHeaders.length === other.seasonHeaders.length &&
    one.seasonHeaders.every((box, index) => isSameBox(box, other.seasonHeaders[index]!))
  )
}

export type DrawnLine = Pick<LinkLine, 'path' | 'code' | 'state'> & {
  from: Point
  to: Point
  /** True when an end of the line is outside the visible part of its column. */
  isCut: boolean
  /** True when the row at the episode end is visible. Only such a line has an end marker. */
  hasEndMarker: boolean
  isHighlighted: boolean
}

type Direction = 'up' | 'down'

/** The linked rows of one column that lie outside its visible part in one direction. */
export type HiddenRows = {
  /** The number of files in the file column, and the number of episodes in the episodes column. */
  count: number
  /** The hidden row that is nearest to the visible part. */
  nearestRow: LineRow | null
}

export type LinesDrawing = {
  lines: DrawnLine[]
  hiddenRows: Record<'files' | 'episodes', Record<Direction, HiddenRows>>
}

/** A cut line ends this far inside the visible part of the list, so that its round end is drawn in full. */
const EDGE_INSET = 4

/** The radius of the circle at the episode end of a line. The layer draws the circle with a line of 2 px. */
export const END_MARKER_RADIUS = 6

/** An end marker reaches this far from its center: its radius and half of the width of its line. */
const END_MARKER_REACH = END_MARKER_RADIUS + 1

/** A press within this distance of the center of an end marker can drag it. The target is 24 px wide. */
const END_MARKER_TARGET_RADIUS = 12

function getCenter(box: Box): Point {
  return { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 }
}

/**
 * The direction in which a row lies outside the visible part of its list, or nothing for a visible row. A row
 * is visible when the square with the given reach around the center of its port stays between the top and the
 * bottom of the list and shares no area with a cover.
 */
function getHiddenDirection(center: Point, reach: number, list: Box, covers: readonly Box[]): Direction | null {
  const [left, top, right, bottom] = [center.x - reach, center.y - reach, center.x + reach, center.y + reach]
  if (bottom > list.bottom) return 'down'
  const isCovered = covers.some(
    (cover) => right > cover.left && left < cover.right && bottom > cover.top && top < cover.bottom,
  )
  return top < list.top || isCovered ? 'up' : null
}

/** The y at which a cut line ends: the y of its hidden row, kept inside the visible part of the list. */
function getCutY(y: number, list: Box): number {
  return Math.min(Math.max(y, list.top + EDGE_INSET), list.bottom - EDGE_INSET)
}

function isOfSelectedFile({ state }: DrawnLine): boolean {
  return state === 'downloads' || state === 'conflict' || state === 'notAired'
}

/** A line that a drag plans: the row where it starts and the row where it ends. */
export type PreviewLine = Pick<LinkLine, 'start' | 'end'>

/**
 * Turns the measured places into the lines that the layer draws and into the counts of the pills. A line
 * whose end is not visible ends at the edge of the middle column. A line stands out when the row with the
 * given key is its file, its episode, or the row where it starts or ends.
 */
export function getLinesDrawing(
  lines: readonly LinkLine[],
  places: LinePlaces,
  standOutKey: string | null,
): LinesDrawing {
  const { ports, fileList, episodeList } = places
  const drawnLines: DrawnLine[] = []
  const hiddenEnds: { column: 'files' | 'episodes'; direction: Direction; id: string; row: LineRow; y: number }[] = []

  for (const { path, code, state, start, end } of lines) {
    const startPort = ports[getLineRowKey(start)]
    const endPort = ports[getLineRowKey(end)]
    if (startPort === undefined || endPort === undefined) continue
    const from = getCenter(startPort)
    const to = getCenter(endPort)
    // A line has no marker at its file end, so the center of the port decides alone.
    const startDirection = getHiddenDirection(from, 0, fileList, [])
    // The header of a collapsed season is the row itself, so no header covers it.
    const covers = end.kind === 'season' ? [] : places.seasonHeaders
    const endDirection = getHiddenDirection(to, END_MARKER_REACH, episodeList, covers)
    if (startDirection !== null) {
      hiddenEnds.push({ column: 'files', direction: startDirection, id: path, row: start, y: from.y })
    }
    if (endDirection !== null) {
      hiddenEnds.push({ column: 'episodes', direction: endDirection, id: code, row: end, y: to.y })
    }
    const rowsOfLine: LineRow[] = [{ kind: 'file', id: path }, { kind: 'episode', id: code }, start, end]
    drawnLines.push({
      path,
      code,
      state,
      from: startDirection === null ? from : { x: fileList.right, y: getCutY(from.y, fileList) },
      to: endDirection === null ? to : { x: episodeList.left, y: getCutY(to.y, episodeList) },
      isCut: startDirection !== null || endDirection !== null,
      hasEndMarker: endDirection === null,
      isHighlighted: rowsOfLine.some((row) => getLineRowKey(row) === standOutKey),
    })
  }

  const getHiddenRows = (column: 'files' | 'episodes', direction: Direction): HiddenRows => {
    const ends = hiddenEnds.filter((hiddenEnd) => hiddenEnd.column === column && hiddenEnd.direction === direction)
    // Above the visible part the nearest row is the lowest one, and below it the nearest row is the highest one.
    const [nearest] = ends.toSorted((first, second) => (direction === 'up' ? second.y - first.y : first.y - second.y))
    return { count: new Set(ends.map(({ id }) => id)).size, nearestRow: nearest?.row ?? null }
  }
  return {
    lines: drawnLines.toSorted((first, second) => Number(isOfSelectedFile(first)) - Number(isOfSelectedFile(second))),
    hiddenRows: {
      files: { up: getHiddenRows('files', 'up'), down: getHiddenRows('files', 'down') },
      episodes: { up: getHiddenRows('episodes', 'up'), down: getHiddenRows('episodes', 'down') },
    },
  }
}

/** The places of the preview lines of a drag. A row out of view cuts a preview line like it cuts a line. */
export function getPreviewDrawing(previewLines: readonly PreviewLine[], places: LinePlaces): DrawnLine[] {
  const lines = previewLines.map((line) => ({ path: '', code: '', state: 'notSelected' as const, ...line }))
  return getLinesDrawing(lines, places, null).lines
}

/** The line whose end marker lies at a point of the view. A later line lies on top, so it wins. */
export function findEndMarkerAt(lines: readonly DrawnLine[], point: Point): DrawnLine | undefined {
  return lines.findLast(
    (line) => line.hasEndMarker && Math.hypot(line.to.x - point.x, line.to.y - point.y) <= END_MARKER_TARGET_RADIUS,
  )
}
