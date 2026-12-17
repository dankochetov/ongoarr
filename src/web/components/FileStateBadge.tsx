import './FileStateBadge.css'
import { FILE_STATE_LABELS } from '../file-rows'
import type { FileState } from '../file-rows'

type FileStateBadgeProps = {
  state: FileState
}

export function FileStateBadge({ state }: FileStateBadgeProps) {
  return (
    <span className="file-state-badge" data-state={state}>
      {FILE_STATE_LABELS[state]}
    </span>
  )
}
