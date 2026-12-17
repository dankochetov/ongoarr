import './UnmappedReason.css'
import { getReasonText } from '../file-rows'
import type { RowReason } from '../file-rows'

type UnmappedReasonProps = {
  reason: RowReason
}

export function UnmappedReason({ reason }: UnmappedReasonProps) {
  return <span className="unmapped-reason">{getReasonText(reason)}</span>
}
