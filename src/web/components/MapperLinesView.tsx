import './MapperLinesView.css'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { parseEpisodeCode } from '../../shared/episodes'
import { getLastPathPart } from '../../shared/versions'
import type { DragSource } from '../link-drag'
import {
  LINE_SELECTORS,
  arePlacesEqual,
  findEndMarkerAt,
  getLineRowKey,
  getLinesDrawing,
  getPreviewDrawing,
  readLineRowKey,
} from '../link-lines'
import type { Box, LinePlaces, LineRow, LinkLine } from '../link-lines'
import type { ArmedPort } from '../mapper-files'
import { DragLabel } from './DragLabel'
import { LinkLinesLayer } from './LinkLinesLayer'
import { MoreLinksPill } from './MoreLinksPill'
import { ProgressBar } from './ProgressBar'
import { startDragOnMove } from './start-drag-on-move'
import { useFocusFallback } from './use-focus-fallback'
import type { DragView } from './use-link-drag'

type MapperLinesViewProps = {
  fileTree: ReactNode
  episodesColumn: ReactNode
  /** The lines of the links of the moment. The view measures where each of them starts and ends. */
  lines: readonly LinkLine[]
  /** The code of the episode that the owner highlighted with a press, or nothing. */
  highlightedCode: string | null
  /** The armed row of the file tree, or nothing. The middle column then says what to choose. */
  armedPort: ArmedPort | null
  /** The path of the file whose port gets the focus after the last action, or nothing. */
  portPathToFocus: string | null
  /** True while the preview loads again. The rows of both columns stay visible. */
  isLoading?: boolean
  /** Disables the pills, and no drag starts. */
  isDisabled?: boolean
  /** The running drag, or nothing. The view draws its label, its preview lines and the line that it holds. */
  drag?: DragView | null
  /** Reports the move of the pointer that starts a drag from the episode end of a line. */
  onDragStart?: (source: DragSource, move: PointerEvent) => void
}

const COLUMNS = ['files', 'episodes'] as const
const DIRECTIONS = ['up', 'down'] as const

const LINK_HINT =
  'Press the dot of a file and then an episode to link them. Press the square of a folder and then a season ' +
  'or an episode to map its videos. With Shift a file gets one more episode.'

/** The text of the middle column. The last part of the id of a row is the name of its file or of its folder. */
function getMiddleText(armedPort: ArmedPort | null): string {
  if (armedPort === null) return LINK_HINT
  const name = getLastPathPart(armedPort.id)
  return armedPort.kind === 'file'
    ? `Choose an episode for ${name}. With Shift the file gets one more episode. Escape cancels.`
    : `Choose a season or an episode for the videos in ${name}. Escape cancels.`
}

function findRow(view: HTMLElement, row: LineRow): HTMLElement | undefined {
  const key = getLineRowKey(row)
  return [...view.querySelectorAll<HTMLElement>(LINE_SELECTORS.row)].find((element) => readLineRowKey(element) === key)
}

// The mapper grows while it opens, and the browser reports every place at the size of that moment.
function getViewScale(view: HTMLElement, origin: DOMRect): number {
  return origin.width / view.offsetWidth || 1
}

/** The place of a point of the window in the coordinates of the view, which are those of the measured places. */
function getViewPoint(view: HTMLElement, { clientX, clientY }: { clientX: number; clientY: number }) {
  const origin = view.getBoundingClientRect()
  const scale = getViewScale(view, origin)
  return { x: (clientX - origin.left) / scale, y: (clientY - origin.top) / scale }
}

/** Measures the places of the rows and of the lists, or nothing while a column shows no list. */
function measurePlaces(view: HTMLElement): LinePlaces | null {
  const fileList = view.querySelector(LINE_SELECTORS.fileList)
  const episodeList = view.querySelector(LINE_SELECTORS.episodeList)
  if (fileList === null || episodeList === null) return null
  const origin = view.getBoundingClientRect()
  const scale = getViewScale(view, origin)
  const getDistance = (place: number, start: number) => Math.round(((place - start) / scale) * 10) / 10
  const getBox = (element: Element): Box => {
    const { left, top, right, bottom } = element.getBoundingClientRect()
    return {
      left: getDistance(left, origin.left),
      top: getDistance(top, origin.top),
      right: getDistance(right, origin.left),
      bottom: getDistance(bottom, origin.top),
    }
  }
  const rows = [...view.querySelectorAll(LINE_SELECTORS.row)]
  const ports = rows.map((row) => [readLineRowKey(row), getBox(row.querySelector(LINE_SELECTORS.port) ?? row)])
  return {
    ports: Object.fromEntries(ports),
    fileList: getBox(fileList),
    episodeList: getBox(episodeList),
    seasonHeaders: [...view.querySelectorAll(LINE_SELECTORS.cover)].map(getBox),
  }
}

/**
 * The file tree, the middle column and the episodes column, with the link lines above them. The pills stand in
 * a row of their own under the columns, so that no pill covers a row or a season header.
 */
export function MapperLinesView(props: MapperLinesViewProps) {
  const { fileTree, episodesColumn, lines, highlightedCode, armedPort, portPathToFocus } = props
  const { isLoading = false, isDisabled, drag = null, onDragStart } = props
  const viewRef = useRef<HTMLDivElement>(null)
  const [places, setPlaces] = useState<LinePlaces | null>(null)
  const [pointedKey, setPointedKey] = useState<string | null>(null)
  // The row that the last press on a pill showed.
  const shownRowRef = useRef<HTMLElement | null>(null)
  // A measurement that finds every place where it was draws nothing again.
  const measure = () => {
    const measured = measurePlaces(viewRef.current!)
    setPlaces((current) => (arePlacesEqual(current, measured) ? current : measured))
  }

  // The rows can stand at new places after every draw of the columns or of the lines. The pills under the columns
  // change with the places, and they can move the rows too.
  useLayoutEffect(measure, [fileTree, episodesColumn, lines, places])

  useEffect(() => {
    const observer = new ResizeObserver(measure)
    observer.observe(viewRef.current!)
    return () => observer.disconnect()
  }, [])

  // A press on an episode shows the first file that is linked to it. The lines stand in the name order of the files.
  // A view that appears with a highlighted episode leaves the file list where it is.
  const codeOfLastPress = useRef(highlightedCode)
  useEffect(() => {
    if (codeOfLastPress.current === highlightedCode) return
    codeOfLastPress.current = highlightedCode
    const firstLine = lines.find((line) => line.code === highlightedCode)
    if (firstLine !== undefined) findRow(viewRef.current!, firstLine.start)?.scrollIntoView({ block: 'nearest' })
  }, [highlightedCode])

  // The press that links an armed file puts the focus on the port of that file.
  // A view that appears with a named port, for example after a change of the width, leaves the focus where it is.
  const portPathOfLastLink = useRef(portPathToFocus)
  useEffect(() => {
    const isNewLink = portPathToFocus !== null && portPathToFocus !== portPathOfLastLink.current
    portPathOfLastLink.current = portPathToFocus
    if (!isNewLink) return
    const row = findRow(viewRef.current!, { kind: 'file', id: portPathToFocus })
    row?.querySelector<HTMLElement>(LINE_SELECTORS.port)?.focus()
  }, [portPathToFocus])

  // A pill leaves the page when its count reaches 0. The focus then goes to the row that its press showed.
  const pillFocusHandlers = useFocusFallback(() => {
    const row = shownRowRef.current?.isConnected ? shownRowRef.current : viewRef.current!
    return row.querySelector<HTMLElement>('input, button') ?? row
  })

  const highlightedKey = highlightedCode === null ? null : getLineRowKey({ kind: 'episode', id: highlightedCode })
  const drawing = places === null ? null : getLinesDrawing(lines, places, pointedKey ?? highlightedKey)
  const previewLines =
    places === null || drag === null
      ? []
      : getPreviewDrawing(drag.lines, places).map(({ from, to }) => ({ from, to, isRefused: drag.isRefused }))

  // The end marker of a line takes no pointer event, so a press on its place reaches the row under it. A move of
  // the pointer from that place drags the end, and a press without a move is the click of the row.
  function startMoveFromMarker(event: ReactPointerEvent<HTMLDivElement>) {
    if (isDisabled || onDragStart === undefined || drawing === null) return
    const line = findEndMarkerAt(drawing.lines, getViewPoint(viewRef.current!, event))
    if (line === undefined) return
    const episode = parseEpisodeCode(line.code)!.first
    startDragOnMove(event.nativeEvent, (move) => onDragStart({ kind: 'move', path: line.path, episode }, move))
  }

  function notePointedRow(event: ReactPointerEvent<HTMLDivElement>) {
    // A finger does not rest on a row, so only a mouse points.
    if (event.pointerType !== 'mouse') return
    setPointedKey(readLineRowKey((event.target as Element).closest(LINE_SELECTORS.row)))
  }

  function showHiddenRow(row: LineRow | null) {
    const element = row === null ? undefined : findRow(viewRef.current!, row)
    if (element === undefined) return
    element.scrollIntoView({ block: 'center' })
    shownRowRef.current = element
  }

  return (
    <div
      ref={viewRef}
      className="mapper-lines-view"
      aria-busy={isLoading || undefined}
      data-dragging={drag !== null || undefined}
      onPointerDown={startMoveFromMarker}
      onPointerOver={notePointedRow}
      onPointerLeave={() => setPointedKey(null)}
      onScrollCapture={measure}
    >
      {fileTree}
      <div className="mapper-lines-middle">
        <div className="mapper-lines-middle-head" />
        <p className="mapper-lines-hint" data-armed={armedPort !== null || undefined}>
          {getMiddleText(armedPort)}
        </p>
      </div>
      {episodesColumn}
      <div className="mapper-lines-foot" {...pillFocusHandlers}>
        {COLUMNS.map((column) => (
          <div key={column} className="mapper-lines-pills">
            {DIRECTIONS.map((direction) => {
              const hiddenRows = drawing?.hiddenRows[column][direction]
              return (
                <MoreLinksPill
                  key={direction}
                  count={hiddenRows?.count ?? 0}
                  column={column}
                  direction={direction}
                  isDisabled={isDisabled}
                  onClick={() => showHiddenRow(hiddenRows?.nearestRow ?? null)}
                />
              )
            })}
          </div>
        ))}
      </div>
      <LinkLinesLayer
        lines={drawing?.lines ?? []}
        previewLines={previewLines}
        hiddenLine={drag?.hiddenLine}
      />
      <DragLabel
        isHidden={drag === null}
        text={drag?.text ?? ''}
        x={drag?.x ?? 0}
        y={drag?.y ?? 0}
        pointerId={drag?.pointerId}
      />
      {isLoading && <ProgressBar fraction={null} ariaLabel="Loading the preview again" />}
    </div>
  )
}
