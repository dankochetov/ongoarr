import { expect, test } from 'bun:test'
import { getToastTime } from './toasts'

test('a toast closes after 5 seconds', () => {
  expect(getToastTime('neutral')).toBe(5000)
  expect(getToastTime('good')).toBe(5000)
})

test('a toast with Undo closes after 6 seconds', () => {
  expect(getToastTime('neutral', 'Undo')).toBe(6000)
  expect(getToastTime('good', 'Undo')).toBe(6000)
})

test('a toast with another action closes after 5 seconds', () => {
  expect(getToastTime('good', 'Map in name order')).toBe(5000)
})

test('every toast in the bad tone closes after 8 seconds, also with an action', () => {
  expect(getToastTime('bad')).toBe(8000)
  expect(getToastTime('bad', 'Undo')).toBe(8000)
  expect(getToastTime('bad', 'Map in name order')).toBe(8000)
})
