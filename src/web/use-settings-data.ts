import { useEffect, useRef, useState } from 'react'
import { sendSettingsRequest } from './api'
import type { SettingsAnswer } from './api'

type Loaded = { answer: SettingsAnswer | null; errorText: string | null }

/**
 * The answer of 'Settings'. The modal asks again each time it opens. The last answer stays when a later
 * request fails, so the error text shows only in a modal without an answer.
 */
export function useSettingsData(isOpen: boolean) {
  const [loaded, setLoaded] = useState<Loaded>({ answer: null, errorText: null })
  const [reloadCount, setReloadCount] = useState(0)
  const [isReloading, setIsReloading] = useState(false)
  // A read that started before a save holds older values than the answer of that save.
  const answerNumber = useRef(0)

  useEffect(() => {
    if (!isOpen) return
    let isCurrent = true
    const startNumber = answerNumber.current
    void sendSettingsRequest().then((result) => {
      if (!isCurrent) return
      setIsReloading(false)
      if (answerNumber.current !== startNumber) return
      setLoaded((current) => ('answer' in result ? { answer: result.answer, errorText: null } : { ...current, errorText: result.errorText }))
    })
    return () => {
      isCurrent = false
    }
  }, [isOpen, reloadCount])

  return {
    ...loaded,
    replaceAnswer: (answer: SettingsAnswer) => {
      answerNumber.current += 1
      setLoaded({ answer, errorText: null })
    },
    isReloading,
    reload: () => {
      setIsReloading(true)
      setReloadCount((count) => count + 1)
    },
  }
}
