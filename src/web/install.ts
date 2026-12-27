import type { ChoiceStorage } from './banner-choice'

/** An iOS device whose browser is not Safari cannot install the app, so it has its own value. */
type Device = 'ios' | 'ios-other-browser' | 'android' | 'other'

export type InstallState = {
  device: Device
  /** The page runs as an installed app. */
  isInstalled: boolean
  isSecureContext: boolean
  /** The browser sent the event that lets the page start the install. */
  canPrompt: boolean
  /** The owner closed the banner, or opened the install steps from it. */
  isBannerHidden: boolean
}

type InstallHelp = {
  steps: readonly string[]
  notes: readonly string[]
}

/** The banner stays hidden in this browser after the owner closes it. */
const INSTALL_BANNER_STORAGE_KEY = 'ongoarr.installBannerHidden'

const IOS_STEPS = ['Tap the Share button. You find it in the bar of Safari.', "Tap 'Add to Home Screen'.", "Tap 'Add'."]
const ANDROID_STEPS = ['Open the menu of the browser (three dots).', "Tap 'Install app' or 'Add to Home screen'."]

export const SAFARI_NOTE = 'Open this page in Safari to install the app.'
export const ANDROID_HTTPS_NOTE = 'Chrome on Android installs the app only from an HTTPS address. Over HTTP it adds only a shortcut.'
export const HTTPS_NOTE = 'The app installs only from an HTTPS address.'
export const DESKTOP_NOTES = [
  'In Chrome and Edge, the menu or the address bar of the browser has an entry to install the app.',
  "In Safari on a Mac, the File menu has 'Add to Dock'.",
  'Firefox on a computer cannot install the app.',
]

/** Browsers on iOS that are not Safari, and the browsers inside other apps. Only Safari can put an app on the home screen. */
const NOT_SAFARI = /FBAN|FBAV|Instagram|Line\/|Telegram|CriOS|FxiOS|EdgiOS/

/** An iPad with the desktop mode of Safari reports a Mac, and only the touch points show the difference. */
export function detectDevice(userAgent: string, maxTouchPoints: number): Device {
  const isIos = /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)
  if (isIos) return NOT_SAFARI.test(userAgent) || !/Safari\//.test(userAgent) ? 'ios-other-browser' : 'ios'
  if (/Android/.test(userAgent)) return 'android'
  return 'other'
}

export function isBannerShown({ device, isInstalled, isBannerHidden }: InstallState): boolean {
  return (device === 'ios' || device === 'android') && !isInstalled && !isBannerHidden
}

export function getInstallHelp({ device, canPrompt, isSecureContext }: InstallState): InstallHelp {
  const httpsNotes = isSecureContext ? [] : [device === 'android' ? ANDROID_HTTPS_NOTE : HTTPS_NOTE]
  if (device === 'ios') return { steps: IOS_STEPS, notes: httpsNotes }
  if (device === 'ios-other-browser') return { steps: [], notes: [SAFARI_NOTE, ...httpsNotes] }
  if (device === 'android') return { steps: canPrompt ? [] : ANDROID_STEPS, notes: httpsNotes }
  return { steps: [], notes: [...httpsNotes, ...(canPrompt ? [] : DESKTOP_NOTES)] }
}

/** A browser can refuse the access to its storage, so the storage is asked for inside this function. */
export function loadIsInstallBannerHidden(getStorage: () => ChoiceStorage): boolean {
  try {
    return getStorage().getItem(INSTALL_BANNER_STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

/** Without a storage the choice lasts for the visit. */
export function saveIsInstallBannerHidden(getStorage: () => ChoiceStorage): void {
  try {
    getStorage().setItem(INSTALL_BANNER_STORAGE_KEY, 'true')
  } catch {
    // The page keeps the choice in its own state.
  }
}
