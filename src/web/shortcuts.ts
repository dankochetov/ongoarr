type PressedKey = Pick<KeyboardEvent, 'key' | 'code'>

/**
 * True when the pressed key is the key of the Latin letter, which is given in lower case.
 * The key value follows the keyboard layout. With a layout of another script, like a Cyrillic one, the key gives
 * a letter of that script, so the place of the key counts there. On another Latin layout that place belongs to
 * another Latin letter or to a sign, and only the letter counts.
 */
export function isLetterKey({ key, code }: PressedKey, letter: string): boolean {
  if (/^\p{Script=Latin}$/u.test(key)) return key.toLowerCase() === letter
  return /^\p{L}$/u.test(key) && code === `Key${letter.toUpperCase()}`
}

/** True for a field that holds typed text. A check box is an input element that holds none. */
export function isTextField(element: Pick<Element, 'matches'>): boolean {
  return element.matches('input:not([type="checkbox"]), textarea')
}

type PressedModifiers = Pick<KeyboardEvent, 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>

/** What a key press asks of the history of the mapper: Ctrl or Cmd with Z undoes, and the same with Shift redoes. */
export function getHistoryShortcut(event: PressedKey & PressedModifiers): 'undo' | 'redo' | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || !isLetterKey(event, 'z')) return null
  return event.shiftKey ? 'redo' : 'undo'
}
