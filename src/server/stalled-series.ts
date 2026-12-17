import { formatSingleCode } from '../shared/episodes'
import { loadSeriesState } from './automatic-sources'
import { loadFollowedSeries, saveSeriesStalled } from './db'
import type { Db } from './db'
import { getErrorText } from './errors'
import type { Services } from './jobs'
import type { SonarrSeries } from './sonarr'

/**
 * Stores for each followed series whether it is stalled after the work of the round, also while the kind is off.
 * A message goes out only for the change from a stored 'not stalled' to 'stalled'. A series without a stored value
 * gets its first value and sends nothing. A failed read keeps the stored value. The value is stored before the message
 * goes out, so a restart cannot send it twice.
 */
export async function runStalledCheck(db: Db, services: Services): Promise<void> {
  let sonarrSeries: Promise<SonarrSeries[]> | undefined
  const getSonarrSeries = () => (sonarrSeries ??= services.sonarr.getSeries())
  for (const following of loadFollowedSeries(db)) {
    const { seriesId } = following
    try {
      const state = await loadSeriesState(db, services, following, getSonarrSeries)
      saveSeriesStalled(db, seriesId, state.isStalled)
      if (following.wasStalled !== false || !state.isStalled) continue
      services.sendNotification({
        kind: 'stalledSeries',
        item: { kind: 'series', id: seriesId },
        codes: state.stalledEpisodes.map(formatSingleCode),
        hasSources: state.sourcesOfSeries.length > 0,
      })
    } catch (error) {
      services.log.warning(`The stalled state of the series ${seriesId} was not read: ${getErrorText(error, services.secrets)}`)
    }
  }
}
