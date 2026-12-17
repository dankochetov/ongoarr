import { useEffect, useRef, useState } from 'react'
import { createActionRunner } from './actions'

/**
 * The busy flags of the page and the one way to run an action. A failed action reports its error text,
 * and every action ends with a state request.
 */
export function useActions(onError: (errorText: string) => void, refresh: () => Promise<unknown>) {
  const [busyKeys, setBusyKeys] = useState<ReadonlySet<string>>(() => new Set())
  // The runner lives as long as the page, so it reads the newest callbacks through this box.
  const callbacks = useRef({ onError, refresh })
  useEffect(() => {
    callbacks.current = { onError, refresh }
  })
  const [runner] = useState(() =>
    createActionRunner({
      onBusyChange: setBusyKeys,
      onError: (errorText) => callbacks.current.onError(errorText),
      onEnd: () => void callbacks.current.refresh(),
    }),
  )
  return { busyKeys, runAction: runner.run }
}
