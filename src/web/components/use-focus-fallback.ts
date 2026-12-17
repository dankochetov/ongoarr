import { useLayoutEffect, useRef } from 'react'

/**
 * Whether the focus is lost: no element has it, or the page body has it. Each caller adds the places where a focused
 * element counts as lost too, for example a control that is about to leave the page.
 */
export function isFocusLost(isLostAt: (focused: Element) => boolean = () => false): boolean {
  const focused = document.activeElement
  return focused === null || focused === document.body || isLostAt(focused)
}

/**
 * New data can remove or disable the control that has the focus. A browser then sends no blur event and drops
 * the focus to the document. The part of the page that gets the returned handlers watches its focus, and after
 * such a loss the focus goes to the element that the function returns at that moment.
 */
export function useFocusFallback(getFallback: () => HTMLElement | null) {
  const hasFocusInside = useRef(false)

  useLayoutEffect(() => {
    // A disabled control keeps the focus until the browser draws the page the next time.
    if (!hasFocusInside.current || !isFocusLost((focused) => focused.matches(':disabled'))) return
    hasFocusInside.current = false
    getFallback()?.focus({ preventScroll: true })
  })

  return {
    onFocus: () => {
      hasFocusInside.current = true
    },
    onBlur: () => {
      hasFocusInside.current = false
    },
  }
}
