import './ActivityButton.css'
import { CountBadge } from './CountBadge'
import { IconButton } from './IconButton'

type ActivityButtonProps = {
  downloadingCount: number
  /** The number of the failed jobs that need attention. */
  failedCount: number
  onOpen: () => void
}

export function ActivityButton({ downloadingCount, failedCount, onOpen }: ActivityButtonProps) {
  return (
    <IconButton
      icon="activity"
      ariaLabel={`Downloads and imports: ${downloadingCount} downloading, ${failedCount} failed`}
      badge={failedCount === 0 ? undefined : <CountBadge count={failedCount} />}
      indicator={
        downloadingCount === 0 ? undefined : <span className="activity-dot" data-has-badge={failedCount > 0 || undefined} aria-hidden="true" />
      }
      onClick={onOpen}
    />
  )
}
