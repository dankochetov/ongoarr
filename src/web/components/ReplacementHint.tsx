import './ReplacementHint.css'
import type { Candidate } from '../api'
import { Icon } from './Icon'

type ReplacementHintProps = {
  /** The candidates that are better than a file of the library. The hint shows nothing without one. */
  candidates: readonly Candidate[]
  /** The sentence that tells the owner how to start a replacement. */
  nextStep: string
}

/** The hint of a followed series or movie. It has no control, because only the owner starts a replacement. */
export function ReplacementHint({ candidates, nextStep }: ReplacementHintProps) {
  if (candidates.length === 0) return null
  const lead =
    candidates.length === 1
      ? 'A candidate is better than a file in the library.'
      : `${candidates.length} candidates are better than files in the library.`
  return (
    <div className="replacement-hint" role="note">
      <Icon name="swap" />
      <p>
        {lead} {nextStep}
      </p>
    </div>
  )
}
