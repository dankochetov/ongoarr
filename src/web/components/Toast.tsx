import './Toast.css'
import { useRef, useState } from 'react'
import type { CSSProperties, RefObject } from 'react'
import { UNDO_LABEL } from '../toasts'
import type { ToastTone } from '../toasts'
import { Button } from './Button'
import { Icon } from './Icon'
import { IconButton } from './IconButton'

export type ToastContent = {
  message: string
  tone: ToastTone
  icon: 'check' | 'alert' | 'unfollow' | 'download' | 'refresh' | 'copy'
  action?: { label: string; onRun: () => void }
  /** Runs when the time of the toast ends, before the toast leaves. */
  onExpire?: () => void
}

type ToastProps = ToastContent & {
  timeoutMs: 5000 | 6000 | 8000
  /** The control that gets the focus when the toast leaves while the focus is inside it. */
  focusOrigin?: RefObject<HTMLElement | null>
  /** Runs after the toast left the screen, for every way of closing. */
  onClose: () => void
}

/**
 * The timer line is the timer of the toast: the toast expires when the animation of the line ends.
 * The styles stop that animation while the pointer is over the toast or the focus is inside it.
 */
export function Toast({ message, tone, icon, action, timeoutMs, focusOrigin, onClose, onExpire }: ToastProps) {
  const [isLeaving, setIsLeaving] = useState(false)

  // The timer, the action and the close button can come in the same frame, before the state is drawn again.
  // Only the first of them reports.
  const hasReported = useRef(false)
  const toastRef = useRef<HTMLDivElement>(null)
  function leaveAfter(report?: () => void) {
    if (hasReported.current) return
    hasReported.current = true
    // The buttons of the toast leave with it, so the focus goes back to the control that had it before.
    if (toastRef.current?.contains(document.activeElement)) focusOrigin?.current?.focus()
    report?.()
    setIsLeaving(true)
  }

  return (
    <div
      ref={toastRef}
      className="toast"
      data-tone={tone}
      data-leaving={isLeaving || undefined}
      style={{ '--toast-time': `${timeoutMs}ms` } as CSSProperties}
      onAnimationEnd={(event) => {
        if (event.animationName === 'toast-leave') onClose()
        if (event.animationName === 'toast-timer') leaveAfter(onExpire)
      }}
    >
      <Icon name={icon} />
      <span className="toast-message">{message}</span>
      {action !== undefined && (
        <Button
          label={action.label}
          icon={action.label === UNDO_LABEL ? 'undo' : undefined}
          size={36}
          onClick={() => leaveAfter(action.onRun)}
        />
      )}
      <IconButton icon="close" ariaLabel="Close" onClick={() => leaveAfter()} />
      <span className="toast-timer" aria-hidden="true" />
    </div>
  )
}
