/** The banner for a missing Jellyfin key stays hidden in this browser after the owner dismisses it. */
const JELLYFIN_KEY_BANNER_STORAGE_KEY = 'ongoarr.jellyfinKeyBannerDismissed'

export type ChoiceStorage = Pick<Storage, 'getItem' | 'setItem'>

/** A browser can refuse the access to its storage, so the storage is asked for inside this function. */
export function loadIsJellyfinKeyBannerDismissed(getStorage: () => ChoiceStorage): boolean {
  try {
    return getStorage().getItem(JELLYFIN_KEY_BANNER_STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

/** Without a storage the choice lasts for the visit. */
export function saveJellyfinKeyBannerDismissed(getStorage: () => ChoiceStorage): void {
  try {
    getStorage().setItem(JELLYFIN_KEY_BANNER_STORAGE_KEY, 'true')
  } catch {
    // The page keeps the choice in its own state.
  }
}

const RELEASE_BANNER_STORAGE_KEY = 'ongoarr.releaseBannerHidden'

/** The stored value is the version whose banner the owner hid, so the next release shows the banner again. */
export function loadHiddenReleaseVersion(getStorage: () => ChoiceStorage): string | null {
  try {
    return getStorage().getItem(RELEASE_BANNER_STORAGE_KEY)
  } catch {
    return null
  }
}

export function saveHiddenReleaseVersion(getStorage: () => ChoiceStorage, version: string): void {
  try {
    getStorage().setItem(RELEASE_BANNER_STORAGE_KEY, version)
  } catch {
    // The page keeps the choice in its own state.
  }
}
