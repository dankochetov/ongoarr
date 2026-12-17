import './ToastStack.css'
import { useRef } from 'react'
import { getToastTime } from '../toasts'
import { Toast } from './Toast'
import type { ToastContent } from './Toast'
import { TopLayerPortal } from './TopLayerPortal'

export type ToastData = ToastContent & { id: number }

type ToastStackProps = {
  toasts: readonly ToastData[]
  /** Reports the id of a toast that left the screen. */
  onDismiss: (id: number) => void
}

export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  // The last focused control outside the stack. The Tab key can enter a toast from another toast,
  // and that other toast can leave first, so the toasts share this one origin.
  const focusOrigin = useRef<HTMLElement>(null)
  return (
    <TopLayerPortal>
      {/* Without aria-atomic a status region reads all its toasts again for every new toast. */}
      <div
        className="toast-stack"
        role="status"
        aria-label="Messages"
        aria-live="polite"
        aria-atomic="false"
        onFocus={({ currentTarget, relatedTarget }) => {
          const isFromOutside = relatedTarget instanceof HTMLElement && !currentTarget.contains(relatedTarget)
          if (isFromOutside) focusOrigin.current = relatedTarget
        }}
        // The focus left the stack for a control of the page, so a later visit has another origin, or none.
        onBlur={({ currentTarget, relatedTarget }) => {
          const isToOutside = relatedTarget instanceof HTMLElement && !currentTarget.contains(relatedTarget)
          if (isToOutside) focusOrigin.current = null
        }}
      >
        {toasts.map(({ id, ...toast }) => (
          <Toast
            key={id}
            {...toast}
            timeoutMs={getToastTime(toast.tone, toast.action?.label)}
            focusOrigin={focusOrigin}
            onClose={() => onDismiss(id)}
          />
        ))}
      </div>
    </TopLayerPortal>
  )
}
