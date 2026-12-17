import { expect, test } from 'bun:test'
import { loadIsJellyfinKeyBannerDismissed, saveJellyfinKeyBannerDismissed } from './banner-choice'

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
