import './StatusSwatch.css'
import type { EpisodeStatus } from '../api'
import './status-looks.css'
import { STATUS_LABELS } from '../status-labels'

type StatusSwatchProps = {
  status: EpisodeStatus
  size?: 'legend' | 'mapper'
}

export function StatusSwatch({ status, size = 'legend' }: StatusSwatchProps) {
  return (
    <span
      className="status-swatch status-look"
      data-status={status}
      data-size={size}
      role="img"
      aria-label={STATUS_LABELS[status]}
    />
  )
}
