import { expect, test } from 'bun:test'
import {
  NO_DRAFT,
  applyStoredPriority,
  cancelEditing,
  endEditing,
  endSave,
  getPriorityError,
  getShownPriorityText,
  parsePriority,
  typePriority,
} from './priority'
import type { SavedPriorityField } from './priority'

test.each(['0', '1', '42', '99', '007', ' 5 '])('%j is a valid priority', (text) => {
  expect(getPriorityError(text)).toBeNull()
})

test.each(['', ' ', '1.5', '1e1', '-1', '100', '1000', 'abc', '+5', '5%', '0x10'])('%j is no valid priority', (text) => {
  expect(getPriorityError(text)).toBe('Enter a whole number from 0 to 99.')
  expect(parsePriority(text)).toEqual({ errorText: 'Enter a whole number from 0 to 99.' })
})

function type(field: SavedPriorityField, text: string) {
  return typePriority(field, text)
}

test('the field shows the stored priority until the owner types, and a new stored priority shows at once', () => {
  expect(getShownPriorityText(NO_DRAFT, 3)).toBe('3')
  expect(getShownPriorityText(NO_DRAFT, 7)).toBe('7')
})

test('a stored priority that arrives while the owner types does not change the text', () => {
  const typing = type(NO_DRAFT, '5')

  // A new answer with the stored priority 8 arrives. The field stays as typed.
  expect(getShownPriorityText(applyStoredPriority(typing), 8)).toBe('5')
})

test('Enter with a changed valid text saves it one time, and the loss of the focus after it saves nothing', () => {
  const typed = type(NO_DRAFT, '7')

  const enter = endEditing(typed, 1)
  expect(enter.priorityToSave).toBe(7)
  // The request still runs when the focus leaves the field.
  const blurWhileSaving = endEditing(enter.field, 1)
  expect(blurWhileSaving.priorityToSave).toBeNull()
  // The request ended. The stored priority has not arrived yet, and the focus leaves the field.
  const accepted = endSave(enter.field, true)
  expect(getShownPriorityText(accepted, 1)).toBe('7')
  expect(endEditing(accepted, 1).priorityToSave).toBeNull()
})

test('the stored priority that arrives after an accepted save ends the wait', () => {
  const accepted = endSave(endEditing(type(NO_DRAFT, '7'), 1).field, true)

  expect(applyStoredPriority(accepted)).toEqual(NO_DRAFT)
})

test('a text that the owner types after an accepted save is kept when the stored priority arrives', () => {
  const accepted = endSave(endEditing(type(NO_DRAFT, '7'), 1).field, true)
  const typing = type(accepted, '9')

  expect(applyStoredPriority(typing).draft).toBe('9')
  expect(endEditing(typing, 7).priorityToSave).toBe(9)
})

test('a text equal to the stored priority saves nothing and gives the field back to the stored value', () => {
  const result = endEditing(type(NO_DRAFT, '4'), 4)

  expect(result.priorityToSave).toBeNull()
  expect(result.field).toEqual(NO_DRAFT)
})

test.each(['', '1.5', '1e1', '-1', '100'])('the text %j gives an error, keeps the text and saves nothing', (text) => {
  const result = endEditing(type(NO_DRAFT, text), 1)

  expect(result.priorityToSave).toBeNull()
  expect(result.field.errorText).toBe('Enter a whole number from 0 to 99.')
  expect(result.field.draft).toBe(text)
  expect(typePriority(result.field, '5').errorText).toBeNull()
})

test('Escape gives the stored priority back and ends the editing without a request', () => {
  const typed = type(NO_DRAFT, '12')

  expect(cancelEditing(typed)).toEqual(NO_DRAFT)
  expect(endEditing(cancelEditing(typed), 1).priorityToSave).toBeNull()
})

test('a failed save shows the stored priority again', () => {
  const saving = endEditing(type(NO_DRAFT, '7'), 1).field

  const failed = endSave(saving, false)

  expect(getShownPriorityText(failed, 1)).toBe('1')
  expect(failed).toEqual(NO_DRAFT)
})

test('typing and Escape change nothing while a save runs', () => {
  const saving = endEditing(type(NO_DRAFT, '7'), 1).field

  expect(typePriority(saving, '8')).toBe(saving)
  expect(cancelEditing(saving)).toBe(saving)
})
