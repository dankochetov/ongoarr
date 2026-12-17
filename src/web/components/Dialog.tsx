import './Dialog.css'
import { useEffect, useLayoutEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { sendLostFocusToTopDialog, setDialogOpen } from './TopLayerPortal'

type DialogProps = {
  isOpen: boolean
  closesOnBackdrop: boolean
  /**
   * False while the owner of the state refuses to close the dialog. The Escape key and the request of the browser
   * are then not reported. A closing by the browser is always reported.
   */
  closesOnRequest?: boolean
  /** Reports a request to close the dialog. With isClosedByBrowser the browser has already closed it by itself. */
  onClose: (isClosedByBrowser: boolean) => void
  /** Reports that the exit animation ended and that the dialog is closed. The focus is back on the page then. */
  onExitEnd?: () => void
  /** The class gives the layer its place, its size and its own entry and exit animation. */
  className?: string
  /** An alert dialog asks for an answer to a warning. A screen reader reads its description when it opens. */
  role?: 'alertdialog'
  /** The id of the element whose text describes the dialog. */
  ariaDescribedBy?: string
  children: ReactNode
} & ({ ariaLabel: string } | { ariaLabelledBy: string })

/**
 * The dialog stays in the tree, and isOpen opens and closes it.
 * A dialog that is removed from the tree while it is open cannot return the focus.
 */
export function Dialog(props: DialogProps) {
  const { isOpen, closesOnBackdrop, closesOnRequest = true, onClose, onExitEnd, className, children } = props
  const dialogRef = useRef<HTMLDialogElement>(null)
  const hasPressStartedOnBackdrop = useRef(false)
  const hasClosedItself = useRef(false)
  // The exit ends after later renders, so its end reads the newest callback through this box.
  const exitEndCallback = useRef(onExitEnd)
  useEffect(() => {
    exitEndCallback.current = onExitEnd
  })

  // A layout effect opens the dialog before the effects of its content run, so the content can move the focus.
  useLayoutEffect(() => {
    const dialog = dialogRef.current!
    if (isOpen) {
      delete dialog.dataset.closing
      if (!dialog.open) {
        // The page has its scroll bar only while no modal dialog is open, so only the first dialog can measure it.
        if (!document.querySelector('dialog:modal')) {
          const page = document.documentElement
          page.style.setProperty('--page-scrollbar-width', `${window.innerWidth - page.clientWidth}px`)
        }
        // A modal dialog makes the rest of the page inert, and its closing returns the focus to the control that
        // had it.
        dialog.showModal()
      }
      setDialogOpen(dialog, true)
      return
    }
    if (!dialog.open) return

    let isExitCurrent = true
    dialog.dataset.closing = ''
    setDialogOpen(dialog, false)
    // Only the animations of the dialog element count. An animation of the content can loop without an end.
    Promise.all(dialog.getAnimations().map((animation) => animation.finished)).then(
      () => {
        // The exit animation can end in the same frame in which the dialog is opened again.
        if (!isExitCurrent) return
        delete dialog.dataset.closing
        hasClosedItself.current = true
        dialog.close()
        sendLostFocusToTopDialog(dialog)
        exitEndCallback.current?.()
      },
      // The dialog was opened again. That cancels the exit animation, and the dialog stays open.
      () => {},
    )
    return () => {
      isExitCurrent = false
    }
  }, [isOpen])

  // A render can move the dialog to another place in the document. The browser then takes its modal state and
  // leaves it open. Such a dialog closes, and the owner of the state learns it like a closing by the browser.
  useLayoutEffect(() => {
    const dialog = dialogRef.current!
    if (isOpen && dialog.open && !dialog.matches(':modal')) dialog.close()
  })

  useEffect(() => {
    const dialog = dialogRef.current!
    return () => setDialogOpen(dialog, false)
  }, [])

  // A second request during the exit is not reported.
  const requestClose = (isClosedByBrowser = false) => {
    if (isOpen) onClose(isClosedByBrowser)
  }

  return (
    <dialog
      ref={dialogRef}
      className={className === undefined ? 'dialog' : `dialog ${className}`}
      role={props.role}
      aria-label={'ariaLabel' in props ? props.ariaLabel : undefined}
      aria-labelledby={'ariaLabelledBy' in props ? props.ariaLabelledBy : undefined}
      aria-describedby={props.ariaDescribedBy}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        // Without the default action the browser does not close the dialog by itself, so the exit animation can run.
        event.preventDefault()
        // A dialog under this one stays open.
        event.stopPropagation()
        if (closesOnRequest) requestClose()
      }}
      // The browser asks to close the dialog also without the Escape key, for example for a back gesture.
      // React passes this event and the next one up from a dialog or a file field inside this dialog.
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return
        event.preventDefault()
        if (closesOnRequest) requestClose()
      }}
      // The browser can close the dialog although the request was refused. The owner of the state must learn it.
      onClose={(event) => {
        if (event.target !== event.currentTarget) return
        // The event for the closing after the exit arrives late, when the dialog can be open again.
        // Only a closing by the browser is reported.
        if (hasClosedItself.current) {
          hasClosedItself.current = false
          return
        }
        setDialogOpen(event.currentTarget, false)
        requestClose(true)
      }}
      // A click on the backdrop arrives at the dialog element itself. A press that starts inside the dialog
      // and ends on the backdrop, like a text selection, is no click on the backdrop.
      onMouseDown={(event) => {
        hasPressStartedOnBackdrop.current = event.target === event.currentTarget
      }}
      onClick={(event) => {
        if (closesOnBackdrop && hasPressStartedOnBackdrop.current && event.target === event.currentTarget) {
          requestClose()
        }
      }}
    >
      {children}
    </dialog>
  )
}
