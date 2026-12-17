import { useEffect } from 'react'
import type { RefObject } from 'react'
import type { NumberedFailure } from './use-settings-form'

/** Moves the focus to the field of a refusal. The focus scrolls the field into view inside the body. */
export function useFocusFailedField(bodyRef: RefObject<HTMLElement | null>, failure: NumberedFailure | null) {
  useEffect(() => {
    if (failure?.setting == null) return
    bodyRef.current?.querySelector<HTMLElement>(`[data-setting="${failure.setting}"] :is(input, select)`)?.focus()
  }, [failure])
}
