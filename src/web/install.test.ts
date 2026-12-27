import { expect, test } from 'bun:test'
import {
  ANDROID_HTTPS_NOTE,
  DESKTOP_NOTES,
  HTTPS_NOTE,
  SAFARI_NOTE,
  detectDevice,
  getInstallHelp,
  isBannerShown,
  loadIsInstallBannerHidden,
  saveIsInstallBannerHidden,
} from './install'
import type { InstallState } from './install'

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'
const IPAD_AS_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15'
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36'
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36'

const STATE: InstallState = { device: 'other', isInstalled: false, isSecureContext: true, canPrompt: false, isBannerHidden: false }

function createStorage(values: Record<string, string> = {}) {
  return {
    getItem: (key: string) => values[key] ?? null,
    setItem: (key: string, value: string) => {
      values[key] = value
    },
  }
}

const BLOCKED_STORAGE = {
  getItem: () => {
    throw new Error('The storage is blocked.')
  },
  setItem: () => {
    throw new Error('The storage is blocked.')
  },
}

test('an iPhone and an iPad in Safari are iOS devices', () => {
  expect(detectDevice(IPHONE, 5)).toBe('ios')
  expect(detectDevice('Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1', 5)).toBe('ios')
})

test('an iPad that reports a Mac is an iOS device, and a Mac without touch is not', () => {
  expect(detectDevice(IPAD_AS_MAC, 5)).toBe('ios')
  expect(detectDevice(IPAD_AS_MAC, 0)).toBe('other')
})

test.each([
  ['Chrome', IPHONE.replace('Version/18.0', 'CriOS/130.0.0.0')],
  ['Firefox', IPHONE.replace('Version/18.0', 'FxiOS/130.0')],
  ['Edge', IPHONE.replace('Version/18.0', 'EdgiOS/130.0.0.0')],
  ['Facebook', `${IPHONE} [FBAN/FBIOS;FBAV/450.0]`],
  ['Instagram', `${IPHONE} Instagram 340.0`],
  ['Line', `${IPHONE} Line/14.0.0`],
  ['Telegram', `${IPHONE} Telegram`],
  ['a web view without the Safari token', IPHONE.replace(' Safari/604.1', '')],
])('%s on iOS is not Safari', (_name, userAgent) => {
  expect(detectDevice(userAgent, 5)).toBe('ios-other-browser')
})

test('an Android phone is Android, and a Windows computer is another device', () => {
  expect(detectDevice(ANDROID, 5)).toBe('android')
  expect(detectDevice(WINDOWS, 0)).toBe('other')
})

test('the banner shows on a phone with a browser that can install, until the app is installed or the banner is closed', () => {
  expect(isBannerShown({ ...STATE, device: 'ios' })).toBe(true)
  expect(isBannerShown({ ...STATE, device: 'android' })).toBe(true)
  expect(isBannerShown({ ...STATE, device: 'ios-other-browser' })).toBe(false)
  expect(isBannerShown({ ...STATE, device: 'other' })).toBe(false)
  expect(isBannerShown({ ...STATE, device: 'ios', isInstalled: true })).toBe(false)
  expect(isBannerShown({ ...STATE, device: 'android', isBannerHidden: true })).toBe(false)
})

test('an iOS device in Safari gets the steps of Safari', () => {
  const help = getInstallHelp({ ...STATE, device: 'ios' })

  expect(help.steps).toEqual(["Tap the Share button. You find it in the bar of Safari.", "Tap 'Add to Home Screen'.", "Tap 'Add'."])
  expect(help.notes).toEqual([])
})

test('an iOS device in another browser is asked to open Safari', () => {
  expect(getInstallHelp({ ...STATE, device: 'ios-other-browser' })).toEqual({ steps: [], notes: [SAFARI_NOTE] })
})

test('an Android browser that sent the install event needs no steps', () => {
  expect(getInstallHelp({ ...STATE, device: 'android', canPrompt: true })).toEqual({ steps: [], notes: [] })
})

test('an Android browser without the install event gets the steps of its menu', () => {
  const help = getInstallHelp({ ...STATE, device: 'android' })

  expect(help.steps).toEqual(['Open the menu of the browser (three dots).', "Tap 'Install app' or 'Add to Home screen'."])
  expect(help.notes).toEqual([])
})

test('Android without a secure context says what Chrome does without HTTPS, also when the install event came', () => {
  expect(getInstallHelp({ ...STATE, device: 'android', isSecureContext: false }).notes).toEqual([ANDROID_HTTPS_NOTE])
  expect(getInstallHelp({ ...STATE, device: 'android', isSecureContext: false, canPrompt: true }).notes).toEqual([ANDROID_HTTPS_NOTE])
})

test('an iPhone without a secure context keeps its steps and adds the HTTPS note', () => {
  const help = getInstallHelp({ ...STATE, device: 'ios', isSecureContext: false })

  expect(help.steps).toHaveLength(3)
  expect(help.notes).toEqual([HTTPS_NOTE])
})

test('a computer without the install event gets the notes about the browsers', () => {
  expect(getInstallHelp(STATE)).toEqual({ steps: [], notes: DESKTOP_NOTES })
})

test('a computer without a secure context gets the HTTPS note before the notes about the browsers', () => {
  expect(getInstallHelp({ ...STATE, isSecureContext: false }).notes).toEqual([HTTPS_NOTE, ...DESKTOP_NOTES])
  expect(getInstallHelp({ ...STATE, isSecureContext: false, canPrompt: true }).notes).toEqual([HTTPS_NOTE])
})

test('a new browser has not hidden the banner', () => {
  expect(loadIsInstallBannerHidden(() => createStorage())).toBe(false)
})

test('a hidden banner stays hidden when the page loads again', () => {
  const storage = createStorage()

  saveIsInstallBannerHidden(() => storage)

  expect(loadIsInstallBannerHidden(() => storage)).toBe(true)
})

test('a blocked storage does not fail the page and keeps the banner visible', () => {
  expect(() => saveIsInstallBannerHidden(() => BLOCKED_STORAGE)).not.toThrow()
  expect(loadIsInstallBannerHidden(() => BLOCKED_STORAGE)).toBe(false)
  expect(
    loadIsInstallBannerHidden(() => {
      throw new Error('The access to the storage is denied.')
    }),
  ).toBe(false)
})
