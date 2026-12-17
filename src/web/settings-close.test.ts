import { expect, test } from 'bun:test'
import { answerCloseQuestion, getCloseStep } from './settings-close'

test('a close without changes closes at once', () => {
  expect(getCloseStep({ hasChanges: false, isClosedByBrowser: false, question: null })).toBe('close')
})

test('a close with changes asks the question', () => {
  expect(getCloseStep({ hasChanges: true, isClosedByBrowser: false, question: null })).toBe('ask')
})

test('a close that the browser has already done never asks', () => {
  expect(getCloseStep({ hasChanges: true, isClosedByBrowser: true, question: null })).toBe('close')
  expect(getCloseStep({ hasChanges: true, isClosedByBrowser: true, question: 'asking' })).toBe('close')
})

test('a request while the question is open or on its way out changes nothing', () => {
  for (const question of ['asking', 'keepEditing', 'close'] as const) {
    expect(getCloseStep({ hasChanges: true, isClosedByBrowser: false, question })).toBe('wait')
  }
})

test('only the open question takes an answer', () => {
  expect(answerCloseQuestion('asking', 'close')).toBe('close')
  expect(answerCloseQuestion('asking', 'keepEditing')).toBe('keepEditing')
  expect(answerCloseQuestion('keepEditing', 'close')).toBe('keepEditing')
  expect(answerCloseQuestion('close', 'keepEditing')).toBe('close')
  expect(answerCloseQuestion(null, 'close')).toBeNull()
})
