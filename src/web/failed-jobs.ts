import type { Job } from './api'
import { formatCodeList, getJobTitle } from './formats'

type FailedStep = NonNullable<Job['failedStep']>

const NO_REASON_TEXTS: Record<FailedStep, string> = {
  download: 'qBittorrent reported no reason.',
  import: 'Sonarr reported no reason.',
}

const NO_MOVIE_IMPORT_REASON_TEXT = 'Radarr reported no reason.'

const RETRY_TOAST_TEXTS: Record<FailedStep, string> = {
  download: 'The download starts again.',
  import: 'The import runs again when the download is complete.',
}

/** The one rule of the badge, of the filter 'Needs attention' and of the banners of a card. */
export function isFailedJobThatNeedsAttention(job: Pick<Job, 'state' | 'needsAttention'>): boolean {
  return job.state === 'failed' && job.needsAttention
}

/** A failed job without a stored step counts as a failed import, like the rule of the server. */
export function getFailedStep(job: Pick<Job, 'failedStep'>): FailedStep {
  return job.failedStep ?? 'import'
}

/** The state line of a failed job row. */
export function getFailedStateText(job: Pick<Job, 'failedStep'>): string {
  return `The ${getFailedStep(job)} failed`
}

export function getFailedBannerTitle(job: Pick<Job, 'failedStep' | 'codes'>): string {
  return `The ${getFailedStep(job)} of ${formatCodeList(job.codes)} failed`
}

/** The message of the job, or a text that names the service of the failed step when the job has no message. */
export function getFailedBannerMessage(job: Pick<Job, 'failedStep' | 'message' | 'movieId'>): string {
  const step = getFailedStep(job)
  const noReasonText = step === 'import' && job.movieId !== null ? NO_MOVIE_IMPORT_REASON_TEXT : NO_REASON_TEXTS[step]
  return job.message || noReasonText
}

export function getRetryLabel(job: Pick<Job, 'failedStep'>): string {
  return `Retry the ${getFailedStep(job)}`
}

export function getRetryToastText(job: Pick<Job, 'failedStep'>): string {
  return RETRY_TOAST_TEXTS[getFailedStep(job)]
}

/** The text names the series or the movie of the job. */
export function getFailedToastText(job: Pick<Job, 'failedStep' | 'seriesTitle' | 'movieId' | 'movieTitle'>): string {
  return `${getJobTitle(job)}: the ${getFailedStep(job)} failed.`
}
