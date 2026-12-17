export type ToastTone = 'neutral' | 'good' | 'bad'

/** The label of the one action that gives a toast more time and the undo icon. */
export const UNDO_LABEL = 'Undo'

/**
 * A toast closes after 5 seconds, a toast with 'Undo' after 6 seconds and every toast in the bad tone
 * after 8 seconds. No other toast time exists.
 */
export function getToastTime(tone: ToastTone, actionLabel?: string): 5000 | 6000 | 8000 {
  if (tone === 'bad') return 8000
  return actionLabel === UNDO_LABEL ? 6000 : 5000
}
