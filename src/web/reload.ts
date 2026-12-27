const MINIMUM_RELOAD_GAP_MILLISECONDS = 60_000

type ReloadInput = {
  isOutdated: boolean
  isDialogOpen: boolean
  /** True while an action runs or an Undo toast waits. */
  isBusy: boolean
  hasUnsavedText: boolean
  /** True when the app returned to the foreground a short time ago. */
  hasBecomeVisible: boolean
}

/** An outdated page reloads when nothing would be lost, or when the owner just came back to it. */
export function shouldReload(input: ReloadInput): boolean {
  if (!input.isOutdated) return false
  return input.hasBecomeVisible || (!input.isDialogOpen && !input.isBusy && !input.hasUnsavedText)
}

/**
 * The page reloads at most one time in a minute, whatever the build id says. The text is the stored time of the last
 * reload. A missing or unreadable value allows the reload.
 */
export function canReloadAt(lastReloadText: string | null, now: number): boolean {
  const lastReload = Number(lastReloadText)
  if (lastReloadText === null || !Number.isFinite(lastReload)) return true
  return now - lastReload >= MINIMUM_RELOAD_GAP_MILLISECONDS
}
