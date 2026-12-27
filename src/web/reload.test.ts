import { expect, test } from 'bun:test'
import { canReloadAt, shouldReload } from './reload'

const IDLE = { isOutdated: true, isDialogOpen: false, isBusy: false, hasUnsavedText: false, hasBecomeVisible: false }

test('a page that is not outdated never reloads', () => {
  expect(shouldReload({ ...IDLE, isOutdated: false })).toBe(false)
  expect(shouldReload({ ...IDLE, isOutdated: false, hasBecomeVisible: true })).toBe(false)
})

test('an outdated page reloads at once when nothing is open, busy or unsaved', () => {
  expect(shouldReload(IDLE)).toBe(true)
})

test('an open dialog, a busy action or unsaved text holds the reload back', () => {
  expect(shouldReload({ ...IDLE, isDialogOpen: true })).toBe(false)
  expect(shouldReload({ ...IDLE, isBusy: true })).toBe(false)
  expect(shouldReload({ ...IDLE, hasUnsavedText: true })).toBe(false)
})

test('returning to the foreground reloads an outdated page in every case', () => {
  expect(shouldReload({ isOutdated: true, isDialogOpen: true, isBusy: true, hasUnsavedText: true, hasBecomeVisible: true })).toBe(true)
})

test('the page reloads at most one time in 60 seconds', () => {
  expect(canReloadAt('1000000', 1_059_999)).toBe(false)
  expect(canReloadAt('1000000', 1_060_000)).toBe(true)
})

test('a missing or unreadable stored time allows the reload', () => {
  expect(canReloadAt(null, 1_000_000)).toBe(true)
  expect(canReloadAt('soon', 1_000_000)).toBe(true)
})
