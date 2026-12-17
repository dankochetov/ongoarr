import { useEffect, useRef } from 'react'
import { getLinkKind } from '../palette'
import { isLetterKey, isTextField } from '../shortcuts'
import { hasOpenDialog } from './TopLayerPortal'

function isFocusInTextField(): boolean {
  return document.activeElement !== null && isTextField(document.activeElement)
}

/**
 * Reports the shortcuts that open the command palette: Cmd+K or Ctrl+K, the slash key outside a text field
 * and a link that is pasted outside a text field. The text for the palette is the pasted link, or an empty text.
 * No shortcut acts while a dialog is open.
 */
export function usePaletteShortcuts(onOpenPalette: (query: string) => void) {
  // The listeners live as long as the page, so they read the newest callback through this box.
  const callback = useRef(onOpenPalette)
  useEffect(() => {
    callback.current = onOpenPalette
  })

  useEffect(() => {
    function openOnKey(event: KeyboardEvent) {
      const hasCommandModifier = event.metaKey || event.ctrlKey
      const isCommandK = hasCommandModifier && isLetterKey(event, 'k')
      const isSlash = event.key === '/' && !hasCommandModifier && !event.altKey && !isFocusInTextField()
      if ((!isCommandK && !isSlash) || hasOpenDialog()) return
      event.preventDefault()
      callback.current('')
    }
    function openOnPaste(event: ClipboardEvent) {
      if (isFocusInTextField() || hasOpenDialog()) return
      const link = (event.clipboardData?.getData('text') ?? '').trim()
      // A link that is not complete opens the palette too, and the palette says that it is not complete.
      if (getLinkKind(link) === null) return
      event.preventDefault()
      callback.current(link)
    }
    document.addEventListener('keydown', openOnKey)
    document.addEventListener('paste', openOnPaste)
    return () => {
      document.removeEventListener('keydown', openOnKey)
      document.removeEventListener('paste', openOnPaste)
    }
  }, [])
}
