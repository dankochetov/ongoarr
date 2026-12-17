import './JobRow.css'
import { getJobStateText } from '../activity'
import type { Job } from '../api'
import { getRetryLabel } from '../failed-jobs'
import { formatCodeList, formatRelativeTime, getJobTitle } from '../formats'
import { Button } from './Button'
import { Icon } from './Icon'
import { ProgressBar } from './ProgressBar'

const STATE_ICONS = { downloading: 'download', imported: 'check', failed: 'alert' } as const

type JobRowProps = {
  job: Job
  now: Date
  isRetryBusy: boolean
  onRetry: () => void
}

export function JobRow({ job, now, isRetryBusy, onRetry }: JobRowProps) {
  const title = getJobTitle(job)
  const isMovieJob = job.movieId !== null
  const downloadName = isMovieJob ? title : formatCodeList(job.codes)
  return (
    <li className="job-row" data-state={job.state}>
      <span className="job-row-tile">
        <Icon name={STATE_ICONS[job.state]} size="small" />
      </span>
      <div className="job-row-body">
        <p className="job-row-head">
          <b>{title}</b>
          <span>{formatRelativeTime(job.updatedAt, now)}</span>
        </p>
        <p className="job-row-name">
          {job.name !== null && <span>{job.name}</span>}
          <span>started {formatRelativeTime(job.createdAt, now)}</span>
        </p>
        {!isMovieJob && <p className="job-row-codes">{downloadName}</p>}
        {job.state === 'downloading' && (
          <ProgressBar fraction={job.progress} ariaLabel={`Download of ${downloadName}`} />
        )}
        <p className="job-row-state">{getJobStateText(job)}</p>
        {job.state === 'failed' && job.message && <p>{job.message}</p>}
        {job.state === 'failed' && (
          <Button label={getRetryLabel(job)} icon="refresh" size={36} isBusy={isRetryBusy} onClick={onRetry} />
        )}
      </div>
    </li>
  )
}
