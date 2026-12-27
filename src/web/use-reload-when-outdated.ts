import { useEffect, useRef } from 'react'
import { hasOpenDialog } from './components/TopLayerPortal'
import { canReloadAt, shouldReload } from './reload'

const RELOADED_AT_KEY = 'ongoarr.reloaded-at'
const VISIBLE_MILLISECONDS = 20_000

const TEXT_FIELD = 'input:not([type=checkbox],[type=radio],[type=button],[type=submit],[type=reset],[type=range],[type=color],[type=file])'

function hasUnsavedText(): boolean {
  const element = document.activeElement
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    return element.matches(`${TEXT_FIELD}, textarea`) && element.value !== ''
  }
  return element instanceof HTMLElement && element.isContentEditable
}

/**
 * Stores the time of this reload and gives true when the last one is at least a minute old. A browser that refuses the
 * storage gets false, so the page never loops. A reload that the leave-page prompt cancels only delays the next try.
 */
function claimReload(): boolean {
  try {
    const now = Date.now()
    if (!canReloadAt(sessionStorage.getItem(RELOADED_AT_KEY), now)) return false
    sessionStorage.setItem(RELOADED_AT_KEY, String(now))
    return true
  } catch {
    return false
  }
}

/**
 * Reloads the page when the server reports another build id than the first one that this page saw. The check runs with
 * each applied answer and when the app returns to the foreground. The busy flag is true while an action runs or an Undo
 * toast waits.
 */
export function useReloadWhenOutdated(buildId: string, answerNumber: number, isBusy: boolean): void {
  const firstBuildId = useRef('')
  const isOutdated = useRef(false)
  const visibleAt = useRef(0)
  const isBusyNow = useRef(isBusy)
  isBusyNow.current = isBusy

  function reloadIfAllowed(): void {
    const input = {
      isOutdated: isOutdated.current,
      isDialogOpen: hasOpenDialog(),
      isBusy: isBusyNow.current,
      hasUnsavedText: hasUnsavedText(),
      hasBecomeVisible: Date.now() - visibleAt.current < VISIBLE_MILLISECONDS,
    }
    if (shouldReload(input) && claimReload()) location.reload()
  }

  useEffect(() => {
    if (buildId === '') return
    if (firstBuildId.current === '') firstBuildId.current = buildId
    isOutdated.current = buildId !== firstBuildId.current
    reloadIfAllowed()
  }, [answerNumber, isBusy])

  useEffect(() => {
    // The state polling is paused in a hidden tab, and one request starts on the return. The answer of that request
    // still counts as a return, so the reload follows even over an open dialog.
    const followVisibility = () => {
      if (document.visibilityState !== 'visible') return
      visibleAt.current = Date.now()
      reloadIfAllowed()
    }
    document.addEventListener('visibilitychange', followVisibility)
    return () => document.removeEventListener('visibilitychange', followVisibility)
  }, [])
}
