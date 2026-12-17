import './CloseSettingsConfirm.css'
import { useId } from 'react'
import type { CloseAnswer } from '../settings-close'
import { Button } from './Button'
import { Dialog } from './Dialog'

type CloseSettingsConfirmProps = {
  isOpen: boolean
  /** Reports the press on a button. Escape is 'Keep editing'. */
  onAnswer: (answer: CloseAnswer) => void
  /** Reports that the question has closed. The focus is back in 'Settings' at that moment. */
  onEnd: () => void
}

export function CloseSettingsConfirm({ isOpen, onAnswer, onEnd }: CloseSettingsConfirmProps) {
  const titleId = useId()
  const warningId = useId()
  return (
    <Dialog
      isOpen={isOpen}
      role="alertdialog"
      ariaLabelledBy={titleId}
      ariaDescribedBy={warningId}
      closesOnBackdrop={false}
      // A question that the browser closed by itself has no exit animation, so it ends at once.
      onClose={(isClosedByBrowser) => (isClosedByBrowser ? onEnd() : onAnswer('keepEditing'))}
      onExitEnd={onEnd}
      className="close-settings-confirm"
    >
      <div className="close-settings-confirm-parts">
        <h2 id={titleId}>Close without saving?</h2>
        <p id={warningId}>Your changes to the settings will be lost.</p>
        {/* 'Keep editing' is the first button, so it has the focus when the question opens. */}
        <div className="close-settings-confirm-buttons">
          <Button label="Keep editing" onClick={() => onAnswer('keepEditing')} />
          <Button label="Close" variant="danger" onClick={() => onAnswer('close')} />
        </div>
      </div>
    </Dialog>
  )
}
