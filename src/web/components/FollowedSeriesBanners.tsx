import type { Job } from '../api'
import { getFailedJobKey } from '../cards'
import { getFailedBannerMessage, getFailedBannerTitle, getRetryLabel } from '../failed-jobs'
import { formatDayCount } from '../formats'
import { Banner } from './Banner'

type FollowedSeriesBannersProps = {
  /** True when every topic source is disabled. */
  isAllPaused: boolean
  /** The enabled nyaa source still reads the series. */
  isNyaaEnabled: boolean
  /** True when the series has a topic source. */
  hasSources: boolean
  /** The days of the stalled banner, or nothing for a series that is not stalled. */
  stalledDays: number | null
  /** The failed jobs of the series that need attention, newest first. */
  failedJobs: readonly Job[]
  /** The keys of the banners whose long message is expanded. */
  expandedKeys: ReadonlySet<string>
  /** The id of the job whose retry runs, or nothing. */
  retryBusyJobId: number | null
  onAddSource: () => void
  onFindRelease: () => void
  onToggleMessage: (key: string) => void
  onRetry: (job: Job) => void
}

export function FollowedSeriesBanners(props: FollowedSeriesBannersProps) {
  const { isAllPaused, stalledDays, failedJobs, expandedKeys, retryBusyJobId } = props
  return (
    <>
      {isAllPaused && (
        <Banner
          tone="warn"
          icon="pause"
          title={props.isNyaaEnabled ? 'Every topic source is disabled' : 'Every source is disabled'}
          message={
            props.isNyaaEnabled
              ? 'Only the nyaa source gets new episodes. Enable a topic source to use it again.'
              : 'Ongoarr does not check this series. Enable a source to get new episodes.'
          }
          role="note"
          // The message has at most 160 characters, so the banner shows no button that expands it.
          isExpanded={false}
          onToggle={() => {}}
        />
      )}
      {stalledDays !== null && (
        <Banner
          tone="warn"
          icon="alert"
          title={`Stalled for ${formatDayCount(stalledDays)}`}
          message={
            props.hasSources
              ? 'Aired episodes are missing, and no source for their season has changed in that time.'
              : 'Aired episodes are missing, and the series has no topic source.'
          }
          actions={[
            { label: 'Add a source', icon: 'plus', onClick: props.onAddSource },
            props.hasSources
              ? { label: 'Find another release', icon: 'swap', onClick: props.onFindRelease }
              : { label: 'Find a release', icon: 'search', onClick: props.onFindRelease },
          ]}
          role="note"
          // The message has at most 160 characters, so the banner shows no button that expands it.
          isExpanded={false}
          onToggle={() => {}}
        />
      )}
      {failedJobs.map((job) => {
        const key = getFailedJobKey(job.id)
        return (
          <Banner
            key={job.id}
            tone="bad"
            icon="alert"
            title={getFailedBannerTitle(job)}
            message={getFailedBannerMessage(job)}
            actions={[
              {
                label: getRetryLabel(job),
                icon: 'refresh',
                isBusy: retryBusyJobId === job.id,
                onClick: () => props.onRetry(job),
              },
            ]}
            role="note"
            isExpanded={expandedKeys.has(key)}
            onToggle={() => props.onToggleMessage(key)}
          />
        )
      })}
    </>
  )
}
