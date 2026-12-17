import { useState } from 'react'

/**
 * Holds a value from a press until the layer has left the screen, and reports it then. The focus is back on the
 * page at that moment, so a layer that the report opens gets the focus of the page.
 */
export function usePendingValue<Value>(isOpen: boolean, onReport: (value: Value) => void) {
  const [pendingValue, setPendingValue] = useState<Value | null>(null)
  const [wasOpen, setWasOpen] = useState(isOpen)
  // The layer opens without a value that waits for an exit.
  if (wasOpen !== isOpen) {
    setWasOpen(isOpen)
    if (isOpen) setPendingValue(null)
  }

  return {
    setPendingValue,
    onExitEnd: () => {
      if (pendingValue === null) return
      setPendingValue(null)
      onReport(pendingValue)
    },
  }
}
