import { useEffect, useState } from 'react'
import type { MouseEvent } from 'react'

export type Route =
  | { page: 'onAir' }
  | { page: 'library' }
  | { page: 'seriesDetail'; seriesId: number }
  | { page: 'movieDetail'; movieId: number }

export const ON_AIR_PATH = '/'

/** An unknown address gives the main page. A slash at the end of an address changes nothing. */
export function parseRoute(path: string): Route {
  const parts = path.split('/').filter((part) => part !== '')
  if (parts.length === 1 && parts[0] === 'library') return { page: 'library' }
  if (parts.length === 3 && parts[0] === 'library' && /^\d+$/.test(parts[2]!)) {
    const id = Number(parts[2])
    if (parts[1] === 'series') return { page: 'seriesDetail', seriesId: id }
    if (parts[1] === 'movies') return { page: 'movieDetail', movieId: id }
  }
  return { page: 'onAir' }
}

/** A click with a modifier key or with another button keeps its browser action, for example a new tab. */
export function isPlainClick(event: MouseEvent): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey
}

/** The path that was current when the page added this history entry. The back action of the page reads it. */
type HistoryState = { fromPath: string }

/** The page of the address of the window. It changes with each navigation and with the back button. */
export function useRoute() {
  const [path, setPath] = useState(() => location.pathname)
  useEffect(() => {
    const followHistory = () => setPath(location.pathname)
    addEventListener('popstate', followHistory)
    return () => removeEventListener('popstate', followHistory)
  }, [])

  function navigate(newPath: string) {
    if (newPath === location.pathname) return
    history.pushState({ fromPath: location.pathname } satisfies HistoryState, '', newPath)
    setPath(newPath)
    scrollTo(0, 0)
  }

  /**
   * Goes back in the history when the page came to the current entry from the fallback page. Then the browser keeps
   * one entry. Else the fallback page replaces the current entry.
   */
  function goBack(fallbackPath: string) {
    if ((history.state as HistoryState | null)?.fromPath === fallbackPath) history.back()
    else {
      history.replaceState(null, '', fallbackPath)
      setPath(fallbackPath)
    }
  }

  return { route: parseRoute(path), navigate, goBack }
}
