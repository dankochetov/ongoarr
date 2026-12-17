import { useCallback, useEffect, useRef, useState } from 'react'
import { formatSingleCode, parseEpisodeCode } from '../../shared/episodes'
import { getDragOutcome, getScrollDirection } from '../link-drag'
import type { DragSource } from '../link-drag'
import { LINE_SELECTORS, parseLineRowKey, readLineRowKey } from '../link-lines'
import type { PreviewLine } from '../link-lines'
import type { MapperAction } from '../mapper-actions'
import type { MappedPreview, PressTarget } from '../mapper-files'

type Drag = {
  source: DragSource
  pointerId: number
  x: number
  y: number
  isShiftHeld: boolean
  target: PressTarget | null
}

/** What the screen draws during a drag. */
export type DragView = {
  /** The text of the label next to the pointer. */
  text: string
  /** The place of the pointer in the window at the last change of the target. The label follows later moves. */
  x: number
  y: number
  /** The pointer of the drag, whose moves the label follows. */
  pointerId: number
  isRefused: boolean
  lines: PreviewLine[]
  /** The line whose episode end the drag holds. The lines layer does not draw it. */
  hiddenLine: { path: string; code: string } | null
  /** The episode row or the season header under the pointer. It is the only row that shows a highlight. */
  target: PressTarget | null
}

/** The preview with the folders that the file tree shows expanded. */
type DraggedMapper = MappedPreview & { expandedFolderIds: ReadonlySet<string> }

/** The distance in px that a column scrolls in one frame while the pointer rests at its edge. */
const SCROLL_STEP = 12

/**
 * The episode row or the season header at a place of the window, even when a line lies above it. The place of a
 * season header belongs to the header, also its strip at the top, because that strip covers the rows under it.
 */
function findTarget(x: number, y: number): PressTarget | null {
  for (const element of document.elementsFromPoint(x, y)) {
    const header = element.closest(LINE_SELECTORS.cover)?.querySelector(LINE_SELECTORS.row)
    const key = readLineRowKey(header ?? element.closest(LINE_SELECTORS.row))
    if (key === null) continue
    const row = parseLineRowKey(key)
    if (row.kind === 'season') return { kind: 'season', seasonNumber: row.id }
    const run = row.kind === 'episode' ? parseEpisodeCode(row.id) : null
    if (run !== null) return { kind: 'episode', episode: run.first }
  }
  return null
}

function getTargetKey(target: PressTarget | null): string | null {
  if (target === null) return null
  return target.kind === 'season' ? `season ${target.seasonNumber}` : formatSingleCode(target.episode)
}

/**
 * True when two states of a drag draw the same. The label follows the pointer by itself, so the place is left out.
 */
function isDrawnTheSame(one: Drag, other: Drag): boolean {
  const isSameTarget = getTargetKey(one.target) === getTargetKey(other.target)
  return one.source === other.source && one.isShiftHeld === other.isShiftHeld && isSameTarget
}

function moveTo(drag: Drag, point: Pick<PointerEvent, 'clientX' | 'clientY' | 'shiftKey'>): Drag {
  const { clientX: x, clientY: y } = point
  return { ...drag, x, y, isShiftHeld: point.shiftKey, target: findTarget(x, y) }
}

/** The click that ends a drag on the row where it began belongs to the drag, so no row gets it. */
function stopNextClick() {
  const stop = (event: Event) => {
    event.stopPropagation()
    event.preventDefault()
  }
  window.addEventListener('click', stop, { capture: true, once: true })
  // A release over another row sends no click to the window, so the listener must not wait for a later click.
  setTimeout(() => window.removeEventListener('click', stop, true))
}

/** Scrolls the column under the pointer by one step when the pointer rests within 40 px of its top or bottom. */
function scrollColumnAt(x: number, y: number): boolean {
  const lists = document.querySelectorAll<HTMLElement>(LINE_SELECTORS.list)
  const list = [...lists].find((candidate) => {
    const { left, right } = candidate.getBoundingClientRect()
    return x >= left && x <= right
  })
  if (list === undefined) return false
  const { top, bottom } = list.getBoundingClientRect()
  const before = list.scrollTop
  list.scrollTop += getScrollDirection(y, top, bottom) * SCROLL_STEP
  return list.scrollTop !== before
}

type DragListeners = {
  follow: (event: PointerEvent) => void
  release: (event: PointerEvent) => void
  cancel: (event: PointerEvent) => void
  followShift: (event: KeyboardEvent) => void
  scrollAtEdge: () => void
}

/** Follows the events of the window until the returned function is called. The drag has its own events. */
function followWindow({ follow, release, cancel, followShift, scrollAtEdge }: DragListeners): () => void {
  // A column keeps scrolling for the whole time that the pointer rests at its edge, with no move of the pointer.
  let frame = requestAnimationFrame(function scrollThenWait() {
    scrollAtEdge()
    frame = requestAnimationFrame(scrollThenWait)
  })
  window.addEventListener('pointermove', follow)
  window.addEventListener('pointerup', release)
  window.addEventListener('pointercancel', cancel)
  window.addEventListener('keydown', followShift)
  window.addEventListener('keyup', followShift)
  return () => {
    cancelAnimationFrame(frame)
    window.removeEventListener('pointermove', follow)
    window.removeEventListener('pointerup', release)
    window.removeEventListener('pointercancel', cancel)
    window.removeEventListener('keydown', followShift)
    window.removeEventListener('keyup', followShift)
  }
}

/**
 * The drag of a port or of the episode end of a line in the lines view. A drag starts when a port or the view
 * reports it, and it ends with a release, with a canceled pointer, or with the cancel that the Escape key asks for.
 * The release runs the action of the outcome. The listeners start with the drag, so a release right after the start
 * still ends it.
 */
export function useLinkDrag(mapped: DraggedMapper | null, onAction: (action: MapperAction) => void) {
  const [drag, setDragOnScreen] = useState<Drag | null>(null)
  // The listeners of the window read the drag and the newest props through these boxes.
  const dragRef = useRef<Drag | null>(null)
  const latest = useRef({ mapped, onAction })
  const stopListening = useRef<() => void>(() => {})
  useEffect(() => {
    latest.current = { mapped, onAction }
  })
  useEffect(() => () => stopListening.current(), [])

  // Most moves keep the target, and such a move does not draw the mapper again.
  const setDrag = useCallback((next: Drag | null) => {
    const previous = dragRef.current
    dragRef.current = next
    if (previous === null || next === null || !isDrawnTheSame(previous, next)) setDragOnScreen(next)
  }, [])
  const stopDrag = useCallback(() => {
    stopListening.current()
    setDrag(null)
  }, [setDrag])
  const cancelDrag = useCallback(() => {
    if (dragRef.current === null) return
    stopDrag()
    // The button can still be down. Its release sends a click to the element under the pointer, and that click
    // belongs to the canceled drag.
    window.addEventListener('pointerup', stopNextClick, { once: true })
  }, [stopDrag])

  function startDrag(source: DragSource, move: PointerEvent) {
    stopListening.current()
    setDrag(moveTo({ source, pointerId: move.pointerId, x: 0, y: 0, isShiftHeld: false, target: null }, move))
    const isOfDrag = (event: PointerEvent) => event.pointerId === dragRef.current?.pointerId
    stopListening.current = followWindow({
      follow: (event) => {
        if (!isOfDrag(event)) return
        // A release that the page did not see, for example outside the window, ends the drag without a drop.
        if (event.buttons === 0) stopDrag()
        else setDrag(moveTo(dragRef.current!, event))
      },
      release: (event) => {
        if (!isOfDrag(event)) return
        const { source: released, target, isShiftHeld } = moveTo(dragRef.current!, event)
        const { mapped: dragged, onAction: report } = latest.current
        stopDrag()
        stopNextClick()
        if (dragged === null) return
        const outcome = getDragOutcome(dragged, dragged.expandedFolderIds, released, target, isShiftHeld)
        if (outcome.action !== null) report(outcome.action)
      },
      cancel: (event) => {
        if (isOfDrag(event)) stopDrag()
      },
      followShift: (event) => {
        const current = dragRef.current
        if (current !== null && event.key === 'Shift') setDrag({ ...current, isShiftHeld: event.type === 'keydown' })
      },
      // The rows move under the pointer then, so the target is looked up again.
      scrollAtEdge: () => {
        const current = dragRef.current
        if (current !== null && scrollColumnAt(current.x, current.y)) {
          setDrag({ ...current, target: findTarget(current.x, current.y) })
        }
      },
    })
  }

  let dragView: DragView | null = null
  if (drag !== null && mapped !== null) {
    const { source, target, isShiftHeld, x, y, pointerId } = drag
    const outcome = getDragOutcome(mapped, mapped.expandedFolderIds, source, target, isShiftHeld)
    const hiddenLine = source.kind === 'move' ? { path: source.path, code: formatSingleCode(source.episode) } : null
    const { text, isRefused, lines } = outcome
    dragView = { text, x, y, pointerId, isRefused, lines, hiddenLine, target }
  }
  return { drag: dragView, startDrag, cancelDrag }
}
