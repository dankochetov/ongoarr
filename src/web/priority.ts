export const MIN_PRIORITY = 0
export const MAX_PRIORITY = 99

/** The priority of a new source that the owner adds. */
export const DEFAULT_SOURCE_PRIORITY = 1
/** The priority of the nyaa source when following starts. */
export const DEFAULT_NYAA_PRIORITY = 0

export const PRIORITY_HELP_TEXT = 'A higher priority replaces unwatched episodes. Equal priorities do not replace each other.'

const PRIORITY_ERROR_TEXT = `Enter a whole number from ${MIN_PRIORITY} to ${MAX_PRIORITY}.`

/**
 * Reads the text of a priority field. Only digits are valid, so an empty text, 1.5, 1e1 and -1 give an error, and
 * a number outside the range gives an error too.
 */
export function parsePriority(text: string): { priority: number } | { errorText: string } {
  if (!/^\d{1,3}$/.test(text.trim())) return { errorText: PRIORITY_ERROR_TEXT }
  const priority = Number(text.trim())
  return priority > MAX_PRIORITY ? { errorText: PRIORITY_ERROR_TEXT } : { priority }
}

/** The error text of a field, or nothing for a valid text. */
export function getPriorityError(text: string): string | null {
  const result = parsePriority(text)
  return 'errorText' in result ? result.errorText : null
}

/**
 * The state of a field that saves a stored priority. The field shows the draft while the owner has one, and else
 * the stored priority. A draft is kept while a save runs, and after an accepted save until the stored priority
 * changes. The accepted value stops a second save of the same value.
 */
export type SavedPriorityField = {
  /** The text of the owner, or nothing while the field shows the stored priority. */
  draft: string | null
  errorText: string | null
  /** The priority of the save that runs. */
  savingPriority: number | null
  /** The priority of the last accepted save. */
  savedPriority: number | null
}

export const NO_DRAFT: SavedPriorityField = { draft: null, errorText: null, savingPriority: null, savedPriority: null }

export function getShownPriorityText(field: SavedPriorityField, storedPriority: number): string {
  return field.draft ?? String(storedPriority)
}

export function typePriority(field: SavedPriorityField, text: string): SavedPriorityField {
  return field.savingPriority === null ? { ...field, draft: text, errorText: null, savedPriority: null } : field
}

/**
 * Enter and the loss of the focus end the editing. An invalid text gives an error and keeps the draft. The stored
 * value, a running save and the value of the last accepted save need no request. The result names the priority to save.
 */
export function endEditing(
  field: SavedPriorityField,
  storedPriority: number,
): { field: SavedPriorityField; priorityToSave: number | null } {
  if (field.draft === null || field.savingPriority !== null) return { field, priorityToSave: null }
  const result = parsePriority(field.draft)
  if ('errorText' in result) return { field: { ...field, errorText: result.errorText }, priorityToSave: null }
  if (result.priority === storedPriority) return { field: NO_DRAFT, priorityToSave: null }
  if (result.priority === field.savedPriority) return { field, priorityToSave: null }
  return { field: { ...field, errorText: null, savingPriority: result.priority }, priorityToSave: result.priority }
}

/** Escape gives the stored priority back. */
export function cancelEditing(field: SavedPriorityField): SavedPriorityField {
  return field.savingPriority === null ? NO_DRAFT : field
}

/** A failed save shows the stored priority again. An accepted save keeps the draft until the stored priority changes. */
export function endSave(field: SavedPriorityField, isAccepted: boolean): SavedPriorityField {
  if (!isAccepted) return NO_DRAFT
  return { ...field, savingPriority: null, savedPriority: field.savingPriority }
}

/** A new stored priority ends the wait after an accepted save. A draft that the owner is typing stays. */
export function applyStoredPriority(field: SavedPriorityField): SavedPriorityField {
  return field.savedPriority !== null && field.savingPriority === null ? NO_DRAFT : field
}
