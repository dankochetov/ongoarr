/** A drag starts when the pointer has moved this far from the place of the press. */
const DRAG_DISTANCE = 5

/**
 * Follows the pointer after a press of the main button. When it moves at least 5 px before the release, the
 * callback gets that move and the following ends. A release or a cancel ends it without a call.
 */
export function startDragOnMove(press: PointerEvent, onStart: (move: PointerEvent) => void): void {
  if (press.button !== 0) return
  const stop = () => {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', stop)
    window.removeEventListener('pointercancel', stop)
  }
  function onMove(move: PointerEvent) {
    if (move.pointerId !== press.pointerId) return
    if (Math.hypot(move.clientX - press.clientX, move.clientY - press.clientY) < DRAG_DISTANCE) return
    stop()
    onStart(move)
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', stop)
  window.addEventListener('pointercancel', stop)
}
