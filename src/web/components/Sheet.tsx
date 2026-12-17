import './Sheet.css'
import { useEffect, useId, useRef } from 'react'
import type { ReactNode, Ref } from 'react'
import { Dialog } from './Dialog'
import { IconButton } from './IconButton'
import { Poster } from './Poster'
import { SmallLabel } from './SmallLabel'

type SheetProps = {
  isOpen: boolean
  title: string
  /** The caller uses this ref to move the focus to the title of the sheet. */
  titleRef?: Ref<HTMLHeadingElement>
  smallLabel?: string
  posterUrl?: string
  isNarrow: boolean
  body: ReactNode
  onClose: () => void
  /** Reports that the sheet has left the screen. The focus is back on the page then. */
  onExitEnd?: () => void
}

export function Sheet({
  isOpen,
  title,
  titleRef,
  smallLabel,
  posterUrl,
  isNarrow,
  body,
  onClose,
  onExitEnd,
}: SheetProps) {
  const titleId = useId()
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  // The title can take the focus, and it stands before the close button, so the browser would focus the title.
  useEffect(() => {
    if (isOpen) closeButtonRef.current?.focus()
  }, [isOpen])
  return (
    <Dialog
      isOpen={isOpen}
      ariaLabelledBy={titleId}
      closesOnBackdrop
      onClose={onClose}
      onExitEnd={onExitEnd}
      className={isNarrow ? 'sheet sheet-narrow' : 'sheet'}
    >
      <div className="sheet-head">
        {posterUrl !== undefined && <Poster url={posterUrl} alt="" size="head" />}
        <div className="sheet-titles">
          {smallLabel !== undefined && <SmallLabel text={smallLabel} tone="muted" />}
          <h2 id={titleId} ref={titleRef} tabIndex={-1}>
            {title}
          </h2>
        </div>
        <IconButton ref={closeButtonRef} icon="close" ariaLabel="Close" onClick={onClose} />
      </div>
      <div className="sheet-body">{body}</div>
    </Dialog>
  )
}
