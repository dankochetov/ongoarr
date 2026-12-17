import './CandidateRow.css'
import { getCandidateReason } from '../../shared/candidate-reasons'
import type { Candidate } from '../api'
import { Button } from './Button'
import { FactList } from './FactList'
import { getSeedersFact, ReleaseHead } from './ReleaseResultCard'

type CandidateRowProps = {
  candidate: Candidate
  /** The label of the button that opens the preview. The default is "Preview files". */
  previewLabel?: string
  /** The reason line of a candidate that adds no episode and replaces no file. */
  defaultReason?: string
  onPreview: () => void
  onDismiss: () => void
}

export function CandidateRow({ candidate, previewLabel = 'Preview files', defaultReason, onPreview, onDismiss }: CandidateRowProps) {
  const { proposedSeasonNumber } = candidate
  const reason = getCandidateReason(candidate) || defaultReason
  return (
    <li className="candidate-row">
      <ReleaseHead release={candidate} />
      {reason && <p className="candidate-row-reason">{reason}</p>}
      {proposedSeasonNumber !== null && (
        <p className="candidate-row-numbering">
          Proposed numbering: bare numbers are episodes of season {proposedSeasonNumber}. You confirm it in the
          preview.
        </p>
      )}
      <div className="candidate-row-foot">
        <FactList items={[getSeedersFact(candidate.seeders)]} />
        <div className="candidate-row-actions">
          <Button label={previewLabel} icon="arrow" size={36} onClick={onPreview} />
          <Button label="Dismiss" variant="quiet" size={36} onClick={onDismiss} />
        </div>
      </div>
    </li>
  )
}
