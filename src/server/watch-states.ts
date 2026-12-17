import type { Episode, SeasonAndEpisodeNumber } from '../shared/episodes'
import type { EpisodeWatchStates } from './jellyfin'
import type { Services } from './jobs'

type EpisodeOfFile = Pick<Episode, 'seasonNumber' | 'episodeNumber' | 'hasFile' | 'episodeFileId'>

export const ALL_UNWATCHED: EpisodeWatchStates = () => 'unwatched'

export const ALL_UNKNOWN: EpisodeWatchStates = () => 'unknown'

/**
 * Gives a check that says if the library file of an episode must stay. A file stays when one of its episodes is not
 * unwatched, because one library file can hold several episodes. An episode without a file has nothing to keep.
 */
export function buildIsKept(
  episodes: readonly EpisodeOfFile[],
  getState: EpisodeWatchStates,
): (episode: SeasonAndEpisodeNumber) => boolean {
  const keptFileIds = new Set<number>()
  const keptCodes = new Set<string>()
  const getCode = (episode: SeasonAndEpisodeNumber) => `${episode.seasonNumber}:${episode.episodeNumber}`
  for (const episode of episodes) {
    if (!episode.hasFile || getState(episode) === 'unwatched') continue
    // Sonarr gives 0 as the file id of an episode without a file, and many episodes share it.
    if (episode.episodeFileId) keptFileIds.add(episode.episodeFileId)
    else keptCodes.add(getCode(episode))
  }
  const fileIdsByCode = new Map(
    episodes.flatMap((episode) => (episode.hasFile && episode.episodeFileId ? [[getCode(episode), episode.episodeFileId]] : [])),
  )
  return (episode) => {
    const fileId = fileIdsByCode.get(getCode(episode))
    return fileId === undefined ? keptCodes.has(getCode(episode)) : keptFileIds.has(fileId)
  }
}

/** Runs the read at the first call only. Each later call gets the same answer. */
function createLazyRead<Value>(read: () => Promise<Value>): () => Promise<Value> {
  let answer: Promise<Value> | undefined
  return () => (answer ??= read())
}

/** One lazy read of the watch states of a series. A series that Jellyfin cannot match gives 'unknown'. */
export function createSeriesWatchRead(
  services: Pick<Services, 'jellyfin' | 'sonarr'>,
  seriesId: number,
): () => Promise<EpisodeWatchStates> {
  return createLazyRead(async () => {
    const { tvdbId } = await services.sonarr.getSeriesDetails(seriesId)
    return services.jellyfin.readEpisodeStates(tvdbId)
  })
}

/**
 * Decides as if every episode were unwatched. Only when that decision replaces a library file does it read the watch
 * states and decide again, so Jellyfin is called only when a replacement is possible.
 */
export async function decideWithWatchStates<Decision>(
  decide: (getState: EpisodeWatchStates) => Decision | Promise<Decision>,
  isReplacement: (decision: Decision) => boolean,
  readStates: () => Promise<EpisodeWatchStates>,
): Promise<Decision> {
  const hopeful = await decide(ALL_UNWATCHED)
  return isReplacement(hopeful) ? decide(await readStates()) : hopeful
}
