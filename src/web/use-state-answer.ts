import { useEffect, useRef, useState } from 'react'
import { client } from './api'
import { NOTHING_LOADED, applyResult, getNextRequestDelay } from './polling'
import type { PolledState } from './polling'
import { sendRequest } from './request-errors'

type StateAnswerHook = PolledState & {
  /** The current time of the page. It is renewed with every request for the state, also with a failed one. */
  now: Date
  /** Requests the state immediately and restarts the timer. The promise gives the state after that request. */
  refresh: () => Promise<PolledState>
  /** Gives the number of the newest state request that has started. */
  getLastRequestNumber: () => number
}

/** Requests the state again and again while the tab is visible. */
export function useStateAnswer(): StateAnswerHook {
  const [state, setState] = useState(NOTHING_LOADED)
  const [now, setNow] = useState(() => new Date())
  // The request number and the applied results outlive a second run of the effect, so no result is dropped after it.
  const lastRequestNumber = useRef(0)
  const applied = useRef(NOTHING_LOADED)
  const refreshRef = useRef(async () => NOTHING_LOADED)

  useEffect(() => {
    let runningRequestCount = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    let isStopped = false

    async function requestState(): Promise<PolledState> {
      clearTimeout(timer)
      lastRequestNumber.current += 1
      const requestNumber = lastRequestNumber.current
      runningRequestCount += 1
      const result = await sendRequest(() => client.api.state.$get())
      runningRequestCount -= 1
      if (isStopped) return applied.current

      applied.current = applyResult(applied.current, requestNumber, result)
      setState(applied.current)
      setNow(new Date())
      // A request of the timer starts only after every running request ended.
      if (runningRequestCount > 0) return applied.current
      const delay = getNextRequestDelay(applied.current, document.visibilityState === 'visible')
      if (delay !== null) timer = setTimeout(() => void requestState(), delay)
      return applied.current
    }

    function followVisibility(): void {
      if (document.visibilityState !== 'visible') clearTimeout(timer)
      else if (runningRequestCount === 0) void requestState()
    }

    refreshRef.current = requestState
    document.addEventListener('visibilitychange', followVisibility)
    if (document.visibilityState === 'visible') void requestState()
    return () => {
      isStopped = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', followVisibility)
    }
  }, [])

  return { ...state, now, refresh: () => refreshRef.current(), getLastRequestNumber: () => lastRequestNumber.current }
}
