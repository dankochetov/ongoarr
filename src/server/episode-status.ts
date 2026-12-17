import type { Episode, EpisodeStatus } from '../shared/episodes'

/** The ids are the episodes that the jobs in the state downloading cover. */
export function getEpisodeStatus(
  episode: Episode,
  now: Date,
  downloadingEpisodeIds: ReadonlySet<number>,
): EpisodeStatus {
  if (episode.hasFile) return 'have'
  if (downloadingEpisodeIds.has(episode.id)) return 'downloading'
  // A text that is no date counts as no air date, so that it never makes an episode missing.
  const airTime = Date.parse(episode.airDateUtc ?? '')
  if (Number.isNaN(airTime) || airTime > now.getTime()) return 'upcoming'
  return episode.monitored ? 'missing' : 'unmonitored'
}
