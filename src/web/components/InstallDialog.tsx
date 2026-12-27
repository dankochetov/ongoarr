import './InstallDialog.css'
import { useEffect, useId, useRef, useState } from 'react'
import { getInstallHelp } from '../install'
import type { InstallState } from '../install'
import { Button } from './Button'
import { Dialog } from './Dialog'

type InstallDialogProps = {
  isOpen: boolean
  install: InstallState
  onClose: () => void
  /** Starts the install of the browser. The promise resolves with true when the owner chose, and with false when the browser refused. */
  onPrompt: () => Promise<boolean>
}

export function InstallDialog({ isOpen, install, onClose, onPrompt }: InstallDialogProps) {
  const titleId = useId()
  // After the choice the browser event is gone. The dialog keeps what it showed at the press until it is closed.
  const [pressedInstall, setPressedInstall] = useState<InstallState | null>(null)
  const shownInstall = pressedInstall ?? install
  const { steps, notes } = getInstallHelp(shownInstall)
  // The owner can close the dialog while the browser asks.
  const isOpenRef = useRef(isOpen)
  useEffect(() => {
    isOpenRef.current = isOpen
  })

  async function startInstall() {
    setPressedInstall(install)
    if (await onPrompt()) {
      if (isOpenRef.current) onClose()
    } else {
      setPressedInstall(null)
    }
  }

  return (
    <Dialog
      isOpen={isOpen}
      ariaLabelledBy={titleId}
      closesOnBackdrop
      className="install-dialog"
      onClose={onClose}
      onExitEnd={() => setPressedInstall(null)}
    >
      <div className="install-dialog-parts">
        <h2 id={titleId}>Install as app</h2>
        {steps.length > 0 && (
          <ol>
            {steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        )}
        {notes.map((note) => (
          <p key={note}>{note}</p>
        ))}
        <div className="install-dialog-buttons">
          <Button label="Close" onClick={onClose} />
          {shownInstall.canPrompt && <Button label="Install" variant="primary" isBusy={pressedInstall !== null} onClick={startInstall} />}
        </div>
      </div>
    </Dialog>
  )
}
