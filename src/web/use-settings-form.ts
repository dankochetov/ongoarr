import { useEffect, useRef, useState } from 'react'
import { sendSaveSettingsRequest } from './api'
import type { SaveSettingsAnswer, SaveSettingsRequest, SettingsAnswer } from './api'
import { buildSettingsRequest, hasFormChanges, setEdit } from './settings-form'
import type { Edits, SaveFailure } from './settings-form'

/** A refusal with a number, so that the modal moves the focus again for a second refusal of the same field. */
export type NumberedFailure = SaveFailure & { number: number }

/** What a call of save did: it stored the form, the server refused it, or nothing was sent. */
export type SaveResult =
  | { status: 'saved'; answer: SaveSettingsAnswer; request: SaveSettingsRequest }
  | { status: 'refused' }
  | { status: 'skipped' }

/**
 * The form of 'Settings'. It lives above the modal, so the typed texts stay while the modal draws again and after a
 * refused save. The owner of the modal calls reset when the exit of the modal has ended, so the content does not
 * change while it fades. The form is also clean at each open.
 */
export function useSettingsForm(
  answer: SettingsAnswer | null,
  isOpen: boolean,
  startSave: () => (answer: SaveSettingsAnswer, request: SaveSettingsRequest) => void,
) {
  const [edits, setEdits] = useState<Edits>({})
  const [removedSecrets, setRemovedSecrets] = useState<string[]>([])
  const [isSaving, setIsSaving] = useState(false)
  const [failure, setFailure] = useState<NumberedFailure | null>(null)
  const [isSaved, setIsSaved] = useState(false)
  const failureCount = useRef(0)
  // Rises each time the modal closes, so that a refusal of a save for a closed modal is dropped.
  const closeCount = useRef(0)

  function reset() {
    setEdits({})
    setRemovedSecrets([])
    setFailure(null)
    setIsSaved(false)
  }

  useEffect(() => {
    if (isOpen) reset()
    else closeCount.current += 1
  }, [isOpen])

  const hasChanges = isOpen && answer !== null && hasFormChanges(answer, edits, removedSecrets)

  async function save(): Promise<SaveResult> {
    if (answer === null || isSaving || !hasChanges) return { status: 'skipped' }
    const sent = edits
    const sentRemovals = removedSecrets
    const startCloseCount = closeCount.current
    const onSaved = startSave()
    setIsSaving(true)
    setFailure(null)
    setIsSaved(false)
    const request = buildSettingsRequest(answer, sent, sentRemovals)
    const result = await sendSaveSettingsRequest(request)
    setIsSaving(false)
    if ('answer' in result) onSaved(result.answer, request)
    const outcome: SaveResult = 'answer' in result ? { status: 'saved', answer: result.answer, request } : { status: 'refused' }
    if (closeCount.current !== startCloseCount) return outcome
    if ('answer' in result) {
      setIsSaved(true)
      // A text that the owner typed while the save ran stays.
      setEdits((current) => Object.fromEntries(Object.entries(current).filter(([name, text]) => sent[name] !== text)))
      setRemovedSecrets((current) => current.filter((name) => !sentRemovals.includes(name)))
    } else {
      failureCount.current += 1
      setFailure({ errorText: result.errorText, setting: result.setting ?? null, number: failureCount.current })
    }
    return outcome
  }

  return {
    edits,
    removedSecrets,
    failure,
    isSaving,
    isSaved,
    hasChanges,
    save,
    reset,
    /** Shows a message at a field, or in the foot when setting is null. A new number moves the focus again. */
    showFailure(setting: string | null, errorText: string) {
      failureCount.current += 1
      setFailure({ errorText, setting, number: failureCount.current })
    },
    clearFailure: () => setFailure(null),
    /** Drops the typed texts and the removals of the named settings. */
    discard(names: readonly string[]) {
      setEdits((current) => Object.fromEntries(Object.entries(current).filter(([name]) => !names.includes(name))))
      setRemovedSecrets((current) => current.filter((name) => !names.includes(name)))
      setFailure(null)
      setIsSaved(false)
    },
    edit(name: string, text: string) {
      if (answer === null) return
      setEdits((current) => setEdit(answer, current, name, text))
      if (text !== '') setRemovedSecrets((current) => current.filter((removed) => removed !== name))
      setIsSaved(false)
      setFailure((current) => (current?.setting === name ? null : current))
    },
    setSecretRemoval(name: string, isRemoved: boolean) {
      setEdits(({ [name]: _typed, ...others }) => others)
      setRemovedSecrets((current) => [...current.filter((removed) => removed !== name), ...(isRemoved ? [name] : [])])
      setIsSaved(false)
      setFailure((current) => (current?.setting === name ? null : current))
    },
  }
}
