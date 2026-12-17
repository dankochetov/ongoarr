export type Theme = 'dark' | 'light'

/** The script in index.html reads the same key before the first paint. */
const THEME_STORAGE_KEY = 'ongoarr.theme'

type ThemeStorage = Pick<Storage, 'getItem' | 'setItem'>

export function parseTheme(value: string | null): Theme {
  return value === 'light' ? 'light' : 'dark'
}

/** A browser can refuse the access to its storage, so the storage is asked for inside this function. */
export function loadTheme(getStorage: () => ThemeStorage): Theme {
  try {
    return parseTheme(getStorage().getItem(THEME_STORAGE_KEY))
  } catch {
    return 'dark'
  }
}

/** Without a storage the choice lasts for the visit. */
export function saveTheme(getStorage: () => ThemeStorage, theme: Theme): void {
  try {
    getStorage().setItem(THEME_STORAGE_KEY, theme)
  } catch {
    // The page keeps the choice in its own state.
  }
}
