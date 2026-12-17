import './Legend.css'
import type { EpisodeStatus } from '../api'
import { STATUS_LABELS } from '../status-labels'
import { StatusSwatch } from './StatusSwatch'

export function Legend() {
  return (
    <ul className="legend" role="list" aria-label="Episode colors">
      {(Object.keys(STATUS_LABELS) as EpisodeStatus[]).map((status) => (
        <li key={status}>
          {/* The text beside the swatch names the status, so the swatch itself is hidden from assistive technology. */}
          <span aria-hidden="true">
            <StatusSwatch status={status} />
          </span>
          <span>{STATUS_LABELS[status]}</span>
        </li>
      ))}
    </ul>
  )
}
