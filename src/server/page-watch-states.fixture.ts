import { createApp, createServiceReleaseSearches } from './app'
import { openTestDatabase } from './db.fixture'
import type { PageStatesRead } from './jellyfin'
import type { Services } from './jobs'
import type { SonarrSeries } from './sonarr'
import type { StateAnswer } from './state'

/**
 * Records the reads of Jellyfin for the page, so that a test waits for the end of a read and not for a fixed time.
 * The Jellyfin client of the services stays the same, and its answers are not changed.
 */
export function trackPageReads(services: Pick<Services, 'jellyfin'>) {
  const reads: Promise<PageStatesRead>[] = []
  let activeCount = 0
  let maxActiveCount = 0
  const { readPageStates } = services.jellyfin
  services.jellyfin.readPageStates = (tvdbId) => {
    activeCount += 1
    maxActiveCount = Math.max(maxActiveCount, activeCount)
    const read = readPageStates(tvdbId)
    reads.push(read)
    void read.then(() => {
      activeCount -= 1
    })
    return read
  }
  return {
    getStartedCount: () => reads.length,
    /** The most reads that ran at the same time. */
    getMaxActiveCount: () => maxActiveCount,
    /** Waits until the given number of reads has started. A read that is held has started and has not ended. */
    async waitForStarts(count: number) {
      while (reads.length < count) await Bun.sleep(0)
    },
    /** Waits until every started read has ended, also a read that a page request queued behind another read. */
    async settle() {
      let count = -1
      while (count !== reads.length) {
        count = reads.length
        await Promise.all(reads)
        // One turn of the event loop lets the store use the result and start the next queued read.
        await Bun.sleep(0)
      }
    },
    stop() {
      services.jellyfin.readPageStates = readPageStates
    },
  }
}

/**
 * Makes the page ask for the state, and waits until the read of Jellyfin for the page has ended. Then the service
 * keeps the watch states for the page, and the answer of the page is the one with the kept states. The page
 * has its own app and database, and it shares the services (and so the one Jellyfin client) with the case. The
 * services need `getEpisodes` with at least one file. The page shows each season that has an episode.
 */
export async function keepPageStates(services: Services, series: SonarrSeries): Promise<StateAnswer> {
  const { getSeries } = services.sonarr
  const reads = trackPageReads(services)
  const episodes = await services.sonarr.getEpisodes(series.id)
  const seasons = [...new Set(episodes.map((episode) => episode.seasonNumber))].map((seasonNumber) => ({
    seasonNumber,
    monitored: true,
  }))
  services.sonarr.getSeries = () => Promise.resolve([{ ...series, seasons }])
  const db = openTestDatabase({ followedSeriesIds: [series.id] })
  const app = createApp({
    db,
    services,
    checkIntervalMinutes: 15,
    releaseSearches: createServiceReleaseSearches(db, services),
  })
  await app.request('/api/state')
  if (reads.getStartedCount() === 0) {
    throw new Error('The page did not start a read of Jellyfin. Give the series an episode with a file.')
  }
  await reads.settle()
  const answer = (await (await app.request('/api/state')).json()) as StateAnswer
  services.sonarr.getSeries = getSeries
  reads.stop()
  return answer
}

/** The numbers of the episodes that the state answer shows as watched. */
export function getWatchedNumbers(answer: StateAnswer): number[] {
  return answer.followedSeries.flatMap((series) =>
    series.strips.flatMap((strip) => strip.episodes.filter((episode) => episode.isWatched).map((episode) => episode.number)),
  )
}
