import { useSyncExternalStore } from 'react'

/** The style sheets change the layout at the same width. */
export const NARROW_QUERY = '(max-width: 767px)'

/** The style sheets change the scroll area of the mapper in a narrow window at the same height. */
export const NARROW_LOW_QUERY = '(max-width: 767px) and (max-height: 639px)'

function subscribe(notify: () => void): () => void {
  const query = matchMedia(NARROW_QUERY)
  query.addEventListener('change', notify)
  return () => query.removeEventListener('change', notify)
}

export function useIsNarrow(): boolean {
  return useSyncExternalStore(subscribe, () => matchMedia(NARROW_QUERY).matches)
}
