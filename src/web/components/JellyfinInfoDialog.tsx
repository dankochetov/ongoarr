import './JellyfinInfoDialog.css'
import { useId } from 'react'
import { Button } from './Button'
import { Dialog } from './Dialog'

type JellyfinInfoDialogProps = {
  isOpen: boolean
  /** The page of Jellyfin where an administrator creates a key, or nothing when a browser cannot open the address of Jellyfin. */
  keyPageUrl: string | null
  onClose: () => void
  /** Closes the dialog and opens 'Settings'. */
  onOpenSettings: () => void
}

export function JellyfinInfoDialog({ isOpen, keyPageUrl, onClose, onOpenSettings }: JellyfinInfoDialogProps) {
  const titleId = useId()
  return (
    <Dialog isOpen={isOpen} ariaLabelledBy={titleId} closesOnBackdrop className="jellyfin-info" onClose={onClose}>
      <div className="jellyfin-info-parts">
        <h2 id={titleId}>What Jellyfin adds</h2>
        <h3>Without Jellyfin</h3>
        <p>Without Jellyfin, Ongoarr still finds and downloads new and missing episodes and movies.</p>
        <h3>Replacing a file</h3>
        <p>
          Ongoarr can also replace a file that you already have. This happens when a source with a higher priority has the same episode,
          or when a release with Russian subtitles appears for a file that has only English ones.
        </p>
        <p>
          Before it replaces a file, Ongoarr asks Jellyfin if somebody watched it. A watched file always stays. Without an answer from
          Jellyfin, Ongoarr replaces no file by itself. You can still replace a file by hand.
        </p>
        <h3>Watched episodes</h3>
        <p>With Jellyfin, the page also shows a checkmark on each watched episode.</p>
        <h3>How to connect it</h3>
        <ol>
          <li>
            {keyPageUrl === null ? (
              'Create an API key'
            ) : (
              <a href={keyPageUrl} target="_blank" rel="noreferrer">
                Create an API key
              </a>
            )}{' '}
            in Jellyfin as an administrator. You find the keys under Dashboard &gt; API Keys.
          </li>
          <li>Enter the address of Jellyfin and the key in 'Settings'.</li>
        </ol>
        <div className="jellyfin-info-buttons">
          <Button label="Close" onClick={onClose} />
          <Button label="Open Settings" variant="primary" onClick={onOpenSettings} />
        </div>
      </div>
    </Dialog>
  )
}
