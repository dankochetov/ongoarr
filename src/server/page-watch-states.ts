import type { Episode } from '../shared/episodes'
import type { EpisodeWatchStates } from './jellyfin'
import type { Services } from './jobs'

const READ_INTERVAL_MILLISECONDS = 5 * 60 * 1000
// Kept states end this long after the last good read. An entry ends when nobody asks for it for this long.
const MAX_AGE_MILLISECONDS = 60 * 60 * 1000

/** The field of the answer that gives an episode its checkmark. Only a watched episode with a file has it. */
export function getWatchedField(
  episode: Pick<Episode, 'seasonNumber' | 'episodeNumber' | 'hasFile'>,
  getState: EpisodeWatchStates | undefined,
): { isWatched?: true } {
  return episode.hasFile && getState?.(episode) === 'watched' ? { isWatched: true } : {}
}

type Entry = {
  seriesId: number
  /** The TVDB id that the states are for. A series with another id gets a new entry. */
  tvdbId: number
  getState: EpisodeWatchStates | null
  /** The time of the last good read. */
  readAt: number
  /** The time when the last read started. A read starts at most one time in the read interval. */
  startedAt: number | null
  isPending: boolean
  requestedAt: number
  /** The error text of the last failed read, without the item id. A good read clears it. */
  lastProblem: string | null
}

// The episode list of a Jellyfin item is in the error texts of a failed read. The item id can change between reads.
const EPISODE_LIST_PATH = /Shows\/[^/\s]+\/Episodes/g

/**
 * The watch states of series for the page only. The page asks for a series and gets the kept states at once, or
 * nothing. A read of Jellyfin runs in the background, so a slow or failed Jellyfin never delays an answer of the
 * page. Each series is read at most one time in the read interval, also after a failed read, and one read runs at a
 * time. A failed read keeps the last good states for a while. An entry ends when nobody asks for it for that time.
 *
 * Only the code that builds the answers of the page creates and uses this store. Decisions about files never get it,
 * and they read Jellyfin themselves each time.
 */
export function createPageWatchStates(services: Pick<Services, 'jellyfin' | 'now' | 'log'>) {
  const entries = new Map<number, Entry>()
  let queue: Promise<void> = Promise.resolve()

  async function read(entry: Entry): Promise<void> {
    // A read that waited in the queue is not needed when the entry ended or got another TVDB id in the meantime.
    if (entries.get(entry.seriesId) !== entry) {
      entry.isPending = false
      return
    }
    entry.startedAt = services.now().getTime()
    const result = await services.jellyfin.readPageStates(entry.tvdbId)
    entry.isPending = false
    if (result.kind === 'failed') {
      // The same problem is logged one time, so a down Jellyfin does not fill the log.
      const problem = result.errorText.replace(EPISODE_LIST_PATH, 'Shows/<id>/Episodes')
      if (problem !== entry.lastProblem) {
        services.log.warning(
          `Jellyfin could not be read for the checkmarks of the series with the TVDB id ${entry.tvdbId}, so the page keeps its last checkmarks of it: ${result.errorText}`,
        )
      }
      entry.lastProblem = problem
      return
    }
    entry.lastProblem = null
    entry.getState = result.getState
    entry.readAt = services.now().getTime()
  }

  return {
    /**
     * The states of the series from the last good read, or nothing. It starts a read in the background when the
     * series has none that is newer than the read interval.
     */
    get(seriesId: number, tvdbId: number | null): EpisodeWatchStates | undefined {
      const time = services.now().getTime()
      for (const [key, entry] of entries) {
        if (time - entry.requestedAt >= MAX_AGE_MILLISECONDS) entries.delete(key)
      }
      if (tvdbId === null) {
        entries.delete(seriesId)
        return undefined
      }
      const kept = entries.get(seriesId)
      const entry: Entry =
        kept?.tvdbId === tvdbId
          ? kept
          : {
              seriesId,
              tvdbId,
              getState: null,
              readAt: 0,
              startedAt: null,
              isPending: false,
              requestedAt: time,
              lastProblem: null,
            }
      entries.set(seriesId, entry)
      entry.requestedAt = time
      if (!entry.isPending && (entry.startedAt === null || time - entry.startedAt >= READ_INTERVAL_MILLISECONDS)) {
        entry.isPending = true
        queue = queue.then(() => read(entry)).catch((error: unknown) => {
          entry.isPending = false
          services.log.error('The checkmarks of the page could not be read because of an unexpected error. Report this error.', error)
        })
      }
      if (entry.getState !== null && time - entry.readAt >= MAX_AGE_MILLISECONDS) entry.getState = null
      return entry.getState ?? undefined
    },
  }
}
