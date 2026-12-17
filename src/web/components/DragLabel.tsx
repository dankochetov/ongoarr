import './DragLabel.css'
import { useEffect, useState } from 'react'
import type { CSSProperties } from 'react'

type DragLabelProps = {
  /** What a release would do, or why it is not possible. */
  text: string
  /** The place of the pointer in the window, in px. The label stands beside it. */
  x: number
  y: number
  /** The pointer of a drag. The label follows its moves by itself, and a new place from the props wins. */
  pointerId?: number
  isHidden: boolean
}

/**
 * The label next to the pointer during a drag. A drag is a gesture of the pointer, and the keyboard has its own
 * way to link, so the label is hidden from assistive technology.
 */
export function DragLabel({ text, x, y, pointerId, isHidden }: DragLabelProps) {
  const [place, setPlace] = useState({ x, y })
  const [placeOfProps, setPlaceOfProps] = useState({ x, y })
  if (placeOfProps.x !== x || placeOfProps.y !== y) {
    setPlaceOfProps({ x, y })
    setPlace({ x, y })
  }

  useEffect(() => {
    if (isHidden || pointerId === undefined) return
    const follow = (event: PointerEvent) => {
      if (event.pointerId === pointerId) setPlace({ x: event.clientX, y: event.clientY })
    }
    window.addEventListener('pointermove', follow)
    return () => window.removeEventListener('pointermove', follow)
  }, [isHidden, pointerId])

  if (isHidden) return null
  const style = { '--drag-x': `${place.x}px`, '--drag-y': `${place.y}px` } as CSSProperties
  return (
    <div className="drag-label" style={style} aria-hidden="true">
      {text}
    </div>
  )
}
