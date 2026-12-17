const DISTANCE = 8

type Rectangle = { left: number; right: number; top: number; bottom: number }
type Size = { width: number; height: number }

/**
 * The tooltip stands above the middle of its target, or below when the space above is too small.
 * It keeps 8 px distance to the target and to the left and right edges of the window.
 */
export function getTooltipPlace(target: Rectangle, tooltip: Size, windowWidth: number): { left: number; top: number } {
  const centered = (target.left + target.right) / 2 - tooltip.width / 2
  const left = Math.max(DISTANCE, Math.min(centered, windowWidth - tooltip.width - DISTANCE))
  const topAbove = target.top - tooltip.height - DISTANCE
  return { left, top: topAbove < DISTANCE ? target.bottom + DISTANCE : topAbove }
}
