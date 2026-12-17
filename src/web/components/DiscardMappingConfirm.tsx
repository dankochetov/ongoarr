import './DiscardMappingConfirm.css'
import { useId } from 'react'
import type { DiscardAnswer } from '../mapper-state'
import { Button } from './Button'
import { Dialog } from './Dialog'

type DiscardMappingConfirmProps = {
  isOpen: boolean
  /** Reports the press on a button. Escape is 'Keep editing'. */
  onAnswer: (answer: DiscardAnswer) => void
  /**
   * Reports that the question has closed. The focus is back in the mapper at that moment, so the answer can close
   * the mapper or change its content with the focus inside it.
   */
  onEnd: () => void
}

export function DiscardMappingConfirm({ isOpen, onAnswer, onEnd }: DiscardMappingConfirmProps) {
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
      className="discard-mapping-confirm"
    >
      <div className="discard-mapping-confirm-parts">
        <h2 id={titleId}>Discard the mapping?</h2>
        <p id={warningId}>Your changes to the links and to the selected files will be lost.</p>
        {/* 'Keep editing' is the first button, so it has the focus when the question opens. */}
        <div className="discard-mapping-confirm-buttons">
          <Button label="Keep editing" onClick={() => onAnswer('keepEditing')} />
          <Button label="Discard" variant="danger" onClick={() => onAnswer('discard')} />
        </div>
      </div>
    </Dialog>
  )
}
