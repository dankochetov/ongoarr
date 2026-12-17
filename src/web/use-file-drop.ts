import { useEffect, useRef, useState } from 'react'
import { applyDragEvent } from './dropped-files'

const DRAG_EVENTS = ['dragenter', 'dragover', 'dragleave', 'drop', 'dragend'] as const

/**
 * Follows every drag over the window and reports the files of a drop. Returns whether a drag that carries files
 * is over the window.
 */
export function useFileDrop(onDrop: (files: File[]) => void): boolean {
  const [depth, setDepth] = useState(0)
  // The listeners live as long as the page, so they read the newest callback through this box.
  const callback = useRef(onDrop)
  useEffect(() => {
    callback.current = onDrop
  })

  useEffect(() => {
    function followDrag(event: DragEvent) {
      const type = event.type as (typeof DRAG_EVENTS)[number]
      const hasFiles = event.dataTransfer?.types.includes('Files') ?? false
      // Without this the browser accepts no drop, and it opens a dropped file in place of the page.
      if (hasFiles) event.preventDefault()
      if (type === 'dragover') return
      setDepth((current) => applyDragEvent(current, { type, hasFiles }))
      if (type === 'drop' && hasFiles) callback.current([...event.dataTransfer!.files])
    }
    for (const type of DRAG_EVENTS) window.addEventListener(type, followDrag)
    return () => {
      for (const type of DRAG_EVENTS) window.removeEventListener(type, followDrag)
    }
  }, [])

  return depth > 0
}
