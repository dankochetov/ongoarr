import { useEffect, useRef, useState } from 'react'
import {
  NO_DRAFT,
  applyStoredPriority,
  cancelEditing,
  endEditing,
  endSave,
  getShownPriorityText,
  typePriority,
} from '../priority'
import type { SavedPriorityField } from '../priority'

/**
 * The props of a priority field that saves the stored priority of a source.
 * @param onSave Sends the request and returns whether the service accepted it.
 */
export function useSavedPriority(
  storedPriority: number,
  isBusy: boolean,
  onSave: (priority: number) => Promise<boolean>,
) {
  const [field, setFieldState] = useState<SavedPriorityField>(NO_DRAFT)
  // Enter and the loss of the focus can come in one moment, so each of them reads the newest field here.
  const newestField = useRef(field)

  function setField(next: SavedPriorityField) {
    newestField.current = next
    setFieldState(next)
  }

  // A new stored priority ends the wait after an accepted save.
  const earlierStoredPriority = useRef(storedPriority)
  useEffect(() => {
    if (earlierStoredPriority.current === storedPriority) return
    earlierStoredPriority.current = storedPriority
    setField(applyStoredPriority(newestField.current))
  }, [storedPriority])

  return {
    text: getShownPriorityText(field, storedPriority),
    errorText: field.errorText,
    isBusy: isBusy || field.savingPriority !== null,
    onTextChange: (text: string) => setField(typePriority(newestField.current, text)),
    onCancel: () => setField(cancelEditing(newestField.current)),
    onEnd() {
      const { field: ended, priorityToSave } = endEditing(newestField.current, storedPriority)
      setField(ended)
      if (priorityToSave === null) return
      void onSave(priorityToSave).then((isAccepted) => setField(endSave(newestField.current, isAccepted)))
    },
  }
}
