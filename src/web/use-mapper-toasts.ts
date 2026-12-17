import { useEffect } from 'react'
import type { ToastContent } from './components/Toast'
import { getMessageToast } from './mapper-actions'
import type { MapperAction } from './mapper-actions'
import type { MapperMessage } from './mapper-files'
import type { MapperState } from './mapper-state'

const NO_MESSAGES: readonly MapperMessage[] = []

/**
 * Shows each message of the last action of the mapper as a toast. Every action gives the state a new list of
 * messages, so one list is shown one time. The button of a toast names the mapper that made the toast,
 * so it changes nothing in a mapper that was opened after it.
 */
export function useMapperToasts(
  mapper: MapperState | null,
  addToast: (toast: ToastContent) => void,
  applyActionTo: (mapperId: number, action: MapperAction) => void,
) {
  const mapperId = mapper?.id
  const messages = mapper?.step.kind === 'loaded' ? mapper.step.mapping.messages : NO_MESSAGES
  useEffect(() => {
    if (mapperId === undefined) return
    const applyAction = (action: MapperAction) => applyActionTo(mapperId, action)
    for (const message of messages) addToast(getMessageToast(message, applyAction))
    // The callbacks are new on every draw of the page. Only a new list of messages gives new toasts.
  }, [messages])
}
