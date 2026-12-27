import { expect, test } from 'bun:test'
import { loadHiddenReleaseVersion, loadIsJellyfinKeyBannerDismissed, saveHiddenReleaseVersion, saveJellyfinKeyBannerDismissed } from './banner-choice'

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

test('a new browser has not dismissed the banner', () => {
  expect(loadIsJellyfinKeyBannerDismissed(() => createStorage())).toBe(false)
})

test('a dismissed banner stays dismissed when the page loads again', () => {
  const storage = createStorage()

  saveJellyfinKeyBannerDismissed(() => storage)

  expect(loadIsJellyfinKeyBannerDismissed(() => storage)).toBe(true)
})

test('a blocked storage does not fail the page and keeps the banner visible', () => {
  expect(() => saveJellyfinKeyBannerDismissed(() => BLOCKED_STORAGE)).not.toThrow()
  expect(loadIsJellyfinKeyBannerDismissed(() => BLOCKED_STORAGE)).toBe(false)
  expect(
    loadIsJellyfinKeyBannerDismissed(() => {
      throw new Error('The access to the storage is denied.')
    }),
  ).toBe(false)
})

test('a new browser has hidden no release banner', () => {
  expect(loadHiddenReleaseVersion(() => createStorage())).toBeNull()
})

test('a hidden release banner is stored under its version, and a later version replaces it', () => {
  const storage = createStorage()

  saveHiddenReleaseVersion(() => storage, '0.1.3')
  expect(loadHiddenReleaseVersion(() => storage)).toBe('0.1.3')
  expect(storage.getItem('ongoarr.releaseBannerHidden')).toBe('0.1.3')

  saveHiddenReleaseVersion(() => storage, '0.1.4')
  expect(loadHiddenReleaseVersion(() => storage)).toBe('0.1.4')
})

test('a blocked storage does not fail the release banner', () => {
  expect(() => saveHiddenReleaseVersion(() => BLOCKED_STORAGE, '0.1.3')).not.toThrow()
  expect(loadHiddenReleaseVersion(() => BLOCKED_STORAGE)).toBeNull()
})
