import type { EpisodeStatus, StateAnswer } from './api'
import { getCellKey } from './cards'
import type { ToastContent } from './components/Toast'
import { getFailedToastText } from './failed-jobs'
import { getJobTitle } from './formats'

/**
 * The toasts for the jobs that changed from downloading to imported or to failed between two applied state
 * answers. The first applied answer has no earlier answer, so it gives no toast.
 */
export function getJobToasts(earlier: StateAnswer | null, applied: StateAnswer): ToastContent[] {
  if (earlier === null) return []
  const earlierStates = new Map(earlier.jobs.map((job) => [job.id, job.state]))
  return applied.jobs.flatMap((job): ToastContent[] => {
    if (earlierStates.get(job.id) !== 'downloading') return []
    if (job.state === 'imported') {
      const message = `${getJobTitle(job)}: ${job.message ?? 'Imported.'}`
      return [{ message, tone: 'good', icon: 'check' }]
    }
    return job.state === 'failed' ? [{ message: getFailedToastText(job), tone: 'bad', icon: 'alert' }] : []
  })
}

function getCellStatuses(answer: StateAnswer): Map<string, EpisodeStatus> {
  const statuses = new Map<string, EpisodeStatus>()
  for (const { seriesId, strips } of answer.followedSeries) {
    for (const { seasonNumber, episodes } of strips) {
      for (const episode of episodes) statuses.set(getCellKey(seriesId, seasonNumber, episode.number), episode.status)
    }
  }
  return statuses
}

/**
 * The keys of the episode cells whose status changed to 'In Sonarr' between two applied state answers.
 * A cell that the earlier answer did not hold did not change.
 */
export function getImportedCellKeys(earlier: StateAnswer | null, applied: StateAnswer): Set<string> {
  if (earlier === null) return new Set()
  const earlierStatuses = getCellStatuses(earlier)
  const importedKeys = new Set<string>()
  for (const [key, status] of getCellStatuses(applied)) {
    const earlierStatus = earlierStatuses.get(key)
    if (status === 'have' && earlierStatus !== undefined && earlierStatus !== 'have') importedKeys.add(key)
  }
  return importedKeys
}

/**
 * The keys of the cells that play the landing animation after an applied state answer. An answer only adds
 * the keys of its imported cells. It removes no key, because it can arrive while an earlier landing still runs.
 * The key of a cell is removed when its landing ends.
 */
export function addCellKeys(landingKeys: ReadonlySet<string>, importedKeys: ReadonlySet<string>): ReadonlySet<string> {
  // The same set tells React that nothing changed, so the page is not drawn again.
  return importedKeys.size === 0 ? landingKeys : new Set([...landingKeys, ...importedKeys])
}

export function removeCellKey(landingKeys: ReadonlySet<string>, cellKey: string): ReadonlySet<string> {
  return new Set([...landingKeys].filter((key) => key !== cellKey))
}

/**
 * The ids of the sources whose rows the page has shown, after an applied state answer. The rows of the first answer
 * count as shown, so they play no entry animation. A source of a later answer that is missing from the set is new.
 * The answer adds its ids after its render, so a new row starts its entry in that render.
 */
export function addShownSourceIds(shown: ReadonlySet<number> | null, applied: StateAnswer): ReadonlySet<number> {
  const ids = applied.followedSeries.flatMap((series) => series.sources.map((source) => source.id))
  const newIds = ids.filter((id) => !shown?.has(id))
  // The same set tells React that nothing changed, so the page is not drawn again.
  return shown !== null && newIds.length === 0 ? shown : new Set([...(shown ?? []), ...newIds])
}

/** A source row plays the entry animation when the page shows its source for the first time after the first answer. */
export function isNewSource(shown: ReadonlySet<number> | null, sourceId: number): boolean {
  return shown !== null && !shown.has(sourceId)
}
