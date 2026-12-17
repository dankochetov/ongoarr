import { useRef } from 'react'
import type { ComponentProps } from 'react'
import type { Job } from '../api'
import { EmptyState } from './EmptyState'
import { JobRow } from './JobRow'
import { PlaceholderBlock } from './PlaceholderBlock'
import { Sheet } from './Sheet'
import { useFocusFallback } from './use-focus-fallback'

type ActivitySheetProps = {
  isOpen: boolean
  /** The jobs of the state answer, which lists the newest job first. Nothing before the first state answer. */
  jobs: readonly Job[] | null
  now: Date
  /** The id of the job whose retry runs, or nothing. */
  retryBusyJobId: number | null
  onRetry: (job: Job) => void
  onClose: () => void
}

type ListProps = Pick<ActivitySheetProps, 'jobs' | 'now' | 'retryBusyJobId' | 'onRetry'> &
  Pick<ComponentProps<'ul'>, 'onFocus' | 'onBlur'>

function getBody({ jobs, now, retryBusyJobId, onRetry, onFocus, onBlur }: ListProps) {
  if (jobs === null) {
    return (
      <section aria-label="Jobs" aria-busy="true">
        <PlaceholderBlock height={96} count={3} />
      </section>
    )
  }
  if (jobs.length === 0) {
    return <EmptyState title="No downloads yet" text="A job appears here when a download starts." />
  }
  return (
    <ul role="list" onFocus={onFocus} onBlur={onBlur}>
      {jobs.map((job) => (
        <JobRow
          key={job.id}
          job={job}
          now={now}
          isRetryBusy={job.id === retryBusyJobId}
          onRetry={() => onRetry(job)}
        />
      ))}
    </ul>
  )
}

export function ActivitySheet({ isOpen, jobs, now, retryBusyJobId, onRetry, onClose }: ActivitySheetProps) {
  // When new data removes the control that has the focus, the focus goes to the title of the sheet.
  const titleRef = useRef<HTMLHeadingElement>(null)
  const focusHandlers = useFocusFallback(() => titleRef.current)
  return (
    <Sheet
      isOpen={isOpen}
      title="Downloads and imports"
      titleRef={titleRef}
      isNarrow
      body={getBody({ jobs, now, retryBusyJobId, onRetry, ...focusHandlers })}
      onClose={onClose}
    />
  )
}
