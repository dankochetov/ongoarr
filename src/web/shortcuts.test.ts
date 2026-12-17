import { expect, test } from 'bun:test'
import { getHistoryShortcut, isLetterKey } from './shortcuts'

const NO_MODIFIER = { ctrlKey: false, metaKey: false, shiftKey: false, altKey: false }
const KEY_Z = { key: 'z', code: 'KeyZ' }

test('Ctrl with Z and Cmd with Z undo', () => {
  expect(getHistoryShortcut({ ...NO_MODIFIER, ...KEY_Z, ctrlKey: true })).toBe('undo')
  expect(getHistoryShortcut({ ...NO_MODIFIER, ...KEY_Z, metaKey: true })).toBe('undo')
})

test('Ctrl or Cmd with Shift and Z redo', () => {
  // With Shift the browser reports the capital letter.
  expect(getHistoryShortcut({ ...NO_MODIFIER, key: 'Z', code: 'KeyZ', ctrlKey: true, shiftKey: true })).toBe('redo')
  expect(getHistoryShortcut({ ...NO_MODIFIER, key: 'Z', code: 'KeyZ', metaKey: true, shiftKey: true })).toBe('redo')
})

test('Z without Ctrl and without Cmd is no shortcut of the history', () => {
  expect(getHistoryShortcut({ ...NO_MODIFIER, ...KEY_Z })).toBeNull()
  expect(getHistoryShortcut({ ...NO_MODIFIER, key: 'Z', code: 'KeyZ', shiftKey: true })).toBeNull()
})

test('Z with Alt is no shortcut of the history', () => {
  expect(getHistoryShortcut({ ...NO_MODIFIER, ...KEY_Z, ctrlKey: true, altKey: true })).toBeNull()
})

test('another letter with Ctrl is no shortcut of the history', () => {
  expect(getHistoryShortcut({ ...NO_MODIFIER, key: 'y', code: 'KeyY', ctrlKey: true })).toBeNull()
})

test('with a Cyrillic layout the place of the key Z counts', () => {
  expect(getHistoryShortcut({ ...NO_MODIFIER, key: 'я', code: 'KeyZ', ctrlKey: true })).toBe('undo')
  expect(getHistoryShortcut({ ...NO_MODIFIER, key: 'Я', code: 'KeyZ', ctrlKey: true, shiftKey: true })).toBe('redo')
  expect(getHistoryShortcut({ ...NO_MODIFIER, key: 'н', code: 'KeyY', ctrlKey: true })).toBeNull()
})

test('on a Latin layout with Z at another place the letter counts', () => {
  // The German layout has Z at the place of Y, and Y at the place of Z.
  expect(getHistoryShortcut({ ...NO_MODIFIER, key: 'z', code: 'KeyY', ctrlKey: true })).toBe('undo')
  expect(getHistoryShortcut({ ...NO_MODIFIER, key: 'y', code: 'KeyZ', ctrlKey: true })).toBeNull()
})

test('on a Latin layout with a sign at the place of Z only the letter Z counts', () => {
  // The Dvorak layout has the semicolon at the place of Z, and Z at the place of the slash.
  expect(getHistoryShortcut({ ...NO_MODIFIER, key: ';', code: 'KeyZ', ctrlKey: true })).toBeNull()
  expect(getHistoryShortcut({ ...NO_MODIFIER, key: 'z', code: 'Slash', ctrlKey: true })).toBe('undo')
})

test('a Latin letter that is not Z at the place of Z is no shortcut of the history', () => {
  // The Bépo layout has this letter at the place of Z, and Z at another place.
  expect(getHistoryShortcut({ ...NO_MODIFIER, key: 'à', code: 'KeyZ', ctrlKey: true })).toBeNull()
  expect(getHistoryShortcut({ ...NO_MODIFIER, key: 'À', code: 'KeyZ', ctrlKey: true, shiftKey: true })).toBeNull()
  expect(getHistoryShortcut({ ...NO_MODIFIER, key: 'ü', code: 'KeyZ', ctrlKey: true })).toBeNull()
})

test('a key value that is no letter is no shortcut of the history', () => {
  // An input method reports this value while it composes a text.
  expect(getHistoryShortcut({ ...NO_MODIFIER, key: 'Process', code: 'KeyZ', ctrlKey: true })).toBeNull()
})

test('a letter key is found by its letter in both cases', () => {
  expect(isLetterKey({ key: 'k', code: 'KeyK' }, 'k')).toBe(true)
  expect(isLetterKey({ key: 'K', code: 'KeyK' }, 'k')).toBe(true)
  expect(isLetterKey({ key: 'л', code: 'KeyK' }, 'k')).toBe(true)
  expect(isLetterKey({ key: 'j', code: 'KeyJ' }, 'k')).toBe(false)
  expect(isLetterKey({ key: 'é', code: 'KeyK' }, 'k')).toBe(false)
  expect(isLetterKey({ key: '/', code: 'Slash' }, 'k')).toBe(false)
})
