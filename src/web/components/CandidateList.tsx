import './CandidateList.css'
import { useId, useState } from 'react'
import type { Candidate } from '../api'
import { Button } from './Button'
import { CandidateRow } from './CandidateRow'
import { useFocusFallback } from './use-focus-fallback'

/** The count of candidates that a folded list shows. */
const FOLDED_COUNT = 3

type CandidateListProps = {
  candidates: readonly Candidate[]
  /** The sentence under the heading. It names the button of each row. */
  helpText: string
  /** The label of the button that opens the preview. The default is "Preview files". */
  previewLabel?: string
  /** The reason line of a candidate that adds no episode and replaces no file. */
  defaultReason?: string
  onPreview: (candidate: Candidate) => void
  /** Gives false when the service refused the dismiss. */
  onDismissCandidate: (candidateId: number) => Promise<boolean>
  /** The element that gets the focus when a dismissed row takes the focused button away. */
  getFocusFallback: () => HTMLElement | null
}

/**
 * The candidates of a followed series or movie. A list without a candidate shows nothing. The list shows the first
 * FOLDED_COUNT candidates until the owner unfolds it. The page does not store this choice.
 */
export function CandidateList(props: CandidateListProps) {
  const headingId = useId()
  const focusHandlers = useFocusFallback(props.getFocusFallback)
  // A dismissed row leaves at once. It returns when the service refuses the dismiss.
  const [dismissedIds, setDismissedIds] = useState<ReadonlySet<number>>(() => new Set())
  const shownCandidates = props.candidates.filter((candidate) => !dismissedIds.has(candidate.id))
  const [isUnfolded, setIsUnfolded] = useState(false)
  const listedCandidates = isUnfolded ? shownCandidates : shownCandidates.slice(0, FOLDED_COUNT)
  const setDismissed = (candidateId: number, isDismissed: boolean) =>
    setDismissedIds((current) => {
      const next = new Set(current)
      if (isDismissed) next.add(candidateId)
      else next.delete(candidateId)
      return next
    })
  async function dismiss(candidateId: number) {
    setDismissed(candidateId, true)
    if (!(await props.onDismissCandidate(candidateId))) setDismissed(candidateId, false)
  }

  if (shownCandidates.length === 0) return null
  return (
    <section className="candidate-list" aria-labelledby={headingId} {...focusHandlers}>
      <div>
        <h4 id={headingId}>Candidates</h4>
        <p>{props.helpText}</p>
      </div>
      {/* Safari takes the list role away from a list without markers, so the role is written out. */}
      <ol className="candidate-list-rows" role="list">
        {listedCandidates.map((candidate) => (
          <CandidateRow
            key={candidate.id}
            candidate={candidate}
            previewLabel={props.previewLabel}
            defaultReason={props.defaultReason}
            onPreview={() => props.onPreview(candidate)}
            onDismiss={() => void dismiss(candidate.id)}
          />
        ))}
      </ol>
      {shownCandidates.length > FOLDED_COUNT && (
        <Button
          label={isUnfolded ? 'Show fewer' : `Show all ${shownCandidates.length} candidates`}
          variant="quiet"
          size={36}
          isExpanded={isUnfolded}
          onClick={() => setIsUnfolded(!isUnfolded)}
        />
      )}
    </section>
  )
}
