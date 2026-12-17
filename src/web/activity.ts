import type { Job } from './api'
import { getFailedStateText, isFailedJobThatNeedsAttention } from './failed-jobs'

export function getDownloadingCount(jobs: readonly Job[]): number {
  return jobs.filter((job) => job.state === 'downloading').length
}

/** The failed jobs that need attention. A failed job that needs no attention is not counted. */
export function getFailedCount(jobs: readonly Job[]): number {
  return jobs.filter(isFailedJobThatNeedsAttention).length
}

/** The state line of a job row. A failed job prints its message under this line. */
export function getJobStateText(job: Pick<Job, 'state' | 'progress' | 'message' | 'failedStep'>): string {
  if (job.state === 'failed') return getFailedStateText(job)
  if (job.state === 'imported') return job.message || 'Imported'
  return job.progress === null ? 'Waiting for qBittorrent' : `Downloading · ${Math.round(job.progress * 100)}%`
}
