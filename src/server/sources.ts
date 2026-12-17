import { z } from 'zod'
import { compareSubtitleLevels } from '../shared/release-facts'
import type { SubtitleLevel } from '../shared/release-facts'
import { getTopicKey } from '../shared/topic-key'
import { OwnerError } from './errors'
import { getIndexerName, getSearchQueries } from './providers/provider'
import type { TorrentRequest } from './providers/provider'
import type { Source } from './schema'

export const pauseRequestSchema = z.object({ sourceId: z.int(), isPaused: z.boolean() })
/** A priority is a whole number from 0 to 99. */
export const prioritySchema = z.int().min(0).max(99)

export const priorityRequestSchema = z.object({ sourceId: z.int(), priority: prioritySchema })
export const nyaaRequestSchema = z
  .object({ seriesId: z.int(), priority: prioritySchema.optional(), isEnabled: z.boolean().optional() })
  .refine((request) => request.priority !== undefined || request.isEnabled !== undefined, {
    message: 'Give the priority, the enabled flag or both',
  })
export const moveRequestSchema = z.object({ sourceId: z.int(), direction: z.enum(['up', 'down']) })
export const removeRequestSchema = z.object({ sourceId: z.int() })
export const followRequestSchema = z.union([
  z.object({ seriesId: z.int(), isFollowed: z.boolean() }),
  z.object({ movieId: z.int(), isFollowed: z.boolean() }),
])
export const sourceCheckRequestSchema = z.object({ sourceId: z.int() })
export const checkNowRequestSchema = z.object({ seriesId: z.int() })

export type MoveDirection = z.infer<typeof moveRequestSchema>['direction']

/**
 * The site name is the host label inside the topic key. A source without a topic key takes the indexer name
 * from a download link of an indexer, or else the first label of the host name of its download link without 'www',
 * or else 'link'.
 */
export function getSiteName({ topicKey, downloadUrl }: Pick<Source, 'topicKey' | 'downloadUrl'>): string {
  if (topicKey) return topicKey.split(':')[0]!
  if (!downloadUrl || !URL.canParse(downloadUrl)) return 'link'
  const url = new URL(downloadUrl)
  return getIndexerName(url) || url.hostname.replace(/^www\./, '').split('.')[0] || 'link'
}

/** The two links of a previewed torrent: its topic link, and the link that served it. */
type TorrentLinks = { topicUrl: string | null; downloadUrl: string | null }

/** A source needs a topic key or a download link. A magnet link is no download link, so it does not count here. */
export function canBeFollowed({ topicUrl, downloadUrl }: TorrentLinks): boolean {
  return getTopicKey(topicUrl) !== null || downloadUrl !== null
}

/**
 * The source that a torrent belongs to. A torrent with a topic key belongs to the source with that key, so the
 * domain ending of the topic link plays no role. A torrent without a topic key belongs to the source without
 * a topic key that has its download link.
 */
export function findSourceOfTorrent(sources: readonly Source[], torrent: TorrentLinks): Source | undefined {
  const topicKey = getTopicKey(torrent.topicUrl)
  if (topicKey !== null) return sources.find((source) => source.topicKey === topicKey)
  if (torrent.downloadUrl === null) return undefined
  return sources.find((source) => !source.topicKey && source.downloadUrl === torrent.downloadUrl)
}

/**
 * The source of the chosen series that stores the info hash. A torrent in qBittorrent without a comment has
 * no topic link, so its info hash is the only way to see that it belongs to a source. Another series can hold
 * the same torrent as its own source, so only the chosen series counts.
 */
export function findSourceWithInfoHash(
  sources: readonly Source[],
  seriesId: number,
  infoHash: string,
): Source | undefined {
  return sources.find((source) => source.seriesId === seriesId && source.infoHash === infoHash)
}

/**
 * The source that keeps a torrent from becoming a new source of the chosen series: the source of its topic or of
 * its download link in any followed series, or the source of the chosen series that stores its info hash.
 */
export function findSourceOfNewTorrent(
  sources: readonly Source[],
  seriesId: number,
  torrent: TorrentLinks & { infoHash: string | null },
): Source | undefined {
  const source = findSourceOfTorrent(sources, torrent)
  if (source !== undefined || torrent.infoHash === null) return source
  return findSourceWithInfoHash(sources, seriesId, torrent.infoHash)
}

/**
 * The source of the chosen series that a torrent belongs to, by its topic key, by its download link or by its
 * info hash alone. A torrent that belongs to a source of another series names no source here.
 */
export function findSourceOfTorrentInSeries(
  sources: readonly Source[],
  seriesId: number,
  torrent: TorrentLinks & { infoHash: string },
): Source | undefined {
  const sourcesOfSeries = sources.filter((source) => source.seriesId === seriesId)
  return (
    findSourceOfTorrent(sourcesOfSeries, torrent) ?? findSourceWithInfoHash(sourcesOfSeries, seriesId, torrent.infoHash)
  )
}

/**
 * The request that fetches the current torrent of a source. A check and a preview for the source use it.
 * The queries are the titles of the series and the stored name of the source.
 */
export function getSourceTorrentRequest(
  source: Pick<Source, 'downloadUrl' | 'topicUrl' | 'name'>,
  seriesTitles: readonly string[],
): TorrentRequest {
  return {
    url: source.downloadUrl,
    topicUrl: source.topicUrl,
    queries: getSearchQueries([...seriesTitles, source.name]),
  }
}

/**
 * A source before it is stored. The database gives the id, the sources of its series give the rank, and the topic
 * key gives the provider.
 */
export type NewSource = Omit<Source, 'id' | 'rank' | 'provider'>

/**
 * The rank of a new source and the new ranks of the sources that move down for it. A new source goes directly above
 * the first source of its series that has a lower subtitle level, or else to the last rank. A source with no stored
 * subtitle level never counts as lower, and a new source with no subtitle level goes to the last rank.
 */
export function getFollowPlan(
  sources: readonly Source[],
  seriesId: number,
  subtitleLevel: SubtitleLevel | null,
): { rank: number; ranks: { id: number; rank: number }[] } {
  const sourcesOfSeries = sources.filter((source) => source.seriesId === seriesId).sort((first, second) => first.rank - second.rank)
  const lowerSource = sourcesOfSeries.find(
    (source) =>
      subtitleLevel !== null && source.subtitleLevel !== null && compareSubtitleLevels(subtitleLevel, source.subtitleLevel) > 0,
  )
  if (lowerSource === undefined) return { rank: Math.max(0, ...sourcesOfSeries.map((source) => source.rank)) + 1, ranks: [] }
  const ranks = sourcesOfSeries
    .filter((source) => source.rank >= lowerSource.rank)
    .map((source) => ({ id: source.id, rank: source.rank + 1 }))
  return { rank: lowerSource.rank, ranks }
}

/**
 * The identity of a release for candidates and dismissed releases: the topic key, or else the info hash.
 * A topic keeps its key when its torrent changes. A release with neither has no identity.
 */
export function getReleaseKey(release: Pick<Source, 'topicKey' | 'infoHash'>): string | null {
  return release.topicKey ?? release.infoHash
}

/** The last change is the change time, or the time when the source was added when no change time is stored. */
export function getLastChange(source: Pick<Source, 'changedAt' | 'createdAt'>): string {
  return source.changedAt || source.createdAt
}

/** Throws the error with the status 404 for an id that no source has. */
export function getSource(sources: readonly Source[], sourceId: number): Source {
  const source = sources.find((item) => item.id === sourceId)
  if (source === undefined) {
    throw new OwnerError(`No source has the id ${sourceId}. Reload the page and try again.`, 404)
  }
  return source
}

/** The order of the sources of one series: the highest priority first, then the lowest rank. */
export function compareSources(first: Pick<Source, 'priority' | 'rank'>, second: Pick<Source, 'priority' | 'rank'>): number {
  return second.priority - first.priority || first.rank - second.rank
}

/**
 * The two ranks that a move changes: the source and its neighbor in the direction swap their ranks. The neighbor is
 * the next source of the series with the same priority, because a source with another priority never changes places.
 */
export function getMovedRanks(
  sources: readonly Source[],
  sourceId: number,
  direction: MoveDirection,
): { id: number; rank: number }[] {
  const source = getSource(sources, sourceId)
  const samePriority = sources
    .filter((item) => item.seriesId === source.seriesId && item.priority === source.priority)
    .sort((first, second) => first.rank - second.rank)
  const neighbor = samePriority[samePriority.indexOf(source) + (direction === 'up' ? -1 : 1)]
  if (neighbor === undefined) throw new OwnerError('This source is already at the end of the list.')
  return [
    { id: source.id, rank: neighbor.rank },
    { id: neighbor.id, rank: source.rank },
  ]
}

/**
 * What the removal of the picked sources changes. Every source below a removed source moves up, so the ranks
 * of its series stay 1 to n without a gap. A pick that matches no source changes nothing.
 */
export function getRemovalPlan(
  sources: readonly Source[],
  isRemoved: (source: Source) => boolean,
): { removedIds: number[]; ranks: { id: number; rank: number }[] } {
  const removed = sources.filter(isRemoved)
  const kept = sources.filter((source) => !removed.includes(source))
  const ranks = kept.flatMap((source) => {
    const removedAbove = removed.filter((item) => item.seriesId === source.seriesId && item.rank < source.rank)
    return removedAbove.length === 0 ? [] : [{ id: source.id, rank: source.rank - removedAbove.length }]
  })
  return { removedIds: removed.map((source) => source.id), ranks }
}
