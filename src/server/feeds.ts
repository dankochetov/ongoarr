import { findAnimeSeason } from './anime-seasons'
import { getFoundReleases, getKnownSubtitleLevels, loadCandidates, saveFoundReleases } from './candidates'
import type { FoundRelease } from './candidates'
import { loadFollowedSeriesIds, loadJobs, loadOwnerSearchTitles, loadSources, saveEmptyForumIds, saveEmptySubtitleLevels } from './db'
import type { Db } from './db'
import { getErrorText } from './errors'
import { parseJob } from './jobs'
import type { Services } from './jobs'
import type { ReleaseRow } from './providers/provider'
import { buildReleases, buildSeriesSearchItem, dropRepeatedRows } from './release-search'
import { NO_ROUND_CANDIDATES } from './round-candidates'
import type { RoundCandidates } from './round-candidates'
import type { SeriesSearchItem } from './release-search'
import { getReleaseKey } from './sources'
import { toStoredTime } from './time'
import { parseTitle } from './title-parser'

/** A topic with the tag [Movie] is a movie, so it never becomes a candidate of a series. */
const MOVIE_TAG = /\[Movie\]/i

// The time of a read comes a little after the start of its round, so a full hour would skip the round one hour later.
const FEED_READ_PAUSE_MILLISECONDS = 55 * 60 * 1000

/** The time and the entries of the last successful read of each forum feed, by forum. */
export type FeedReads = Map<number, { readAt: number; entryKeys: Set<string> }>

/** An entry is new when its topic, its info hash or its title changed since the last read of its feed. */
function getEntryKey(row: ReleaseRow): string {
  return [row.topicKey, row.infoHash, row.title].join(' ')
}

/**
 * A title that names an anime season of the series gives the row the AniDB id of that season. The row then counts as
 * a row for the series, and its episodes are read through that anime season.
 */
function withAnimeSeason(item: SeriesSearchItem, row: ReleaseRow): ReleaseRow {
  if (!item.isAnime) return row
  const anidbId = findAnimeSeason(parseTitle(row.title, row.provider), item.animeSeasons)?.anidbId
  return anidbId == null ? row : { ...row, anidbId }
}

/**
 * A feed entry has no seeders, and its subtitle level comes from its title only. A stored candidate keeps its seeders
 * and a subtitle level that the service detected from the file list.
 */
function keepStoredValues(db: Db, seriesId: number, releases: readonly FoundRelease[]): FoundRelease[] {
  const candidates = loadCandidates(db, { itemKind: 'series', itemId: seriesId })
  const stored = new Map(candidates.map((candidate) => [candidate.releaseKey, candidate]))
  return releases.map((release) => {
    const candidate = stored.get(getReleaseKey(release) ?? '')
    if (candidate === undefined) return release
    const isLevelDetected = candidate.facts.subtitleLevel.state === 'detected'
    const subtitleLevel = isLevelDetected ? candidate.facts.subtitleLevel : release.facts.subtitleLevel
    return { ...release, seeders: release.seeders ?? candidate.seeders, facts: { ...release.facts, subtitleLevel } }
  })
}

/**
 * Stores the rows that are for the followed series as its candidates. A row of a source of the series gives its level
 * to that source when the source has no stored level.
 */
async function saveFeedCandidates(
  db: Db,
  services: Services,
  seriesId: number,
  rows: readonly ReleaseRow[],
  roundCandidates: RoundCandidates,
): Promise<void> {
  const { sonarr } = services
  const [details, episodes] = await Promise.all([sonarr.getSeriesDetails(seriesId), sonarr.getEpisodes(seriesId)])
  // A title without a season counts in the last season, which is the airing season of an ongoing series.
  const lastSeason = Math.max(0, ...episodes.map((episode) => episode.seasonNumber))
  const item = buildSeriesSearchItem({
    seriesId,
    seasonNumber: lastSeason,
    details,
    episodes,
    episodeFiles: [],
    jobs: loadJobs(db).map(parseJob),
    now: services.now(),
    animeLists: services.getAnimeLists(),
    ownerTitles: loadOwnerSearchTitles(db, 'series', seriesId),
  })
  const judged = buildReleases(item, rows.map((row) => withAnimeSeason(item, row))).map((release) => ({
    release,
    kept: release.kept,
  }))
  const foundAt = toStoredTime(services.now())
  const releases = keepStoredValues(db, seriesId, getFoundReleases(judged))
  roundCandidates.add(saveFoundReleases(db, { itemKind: 'series', itemId: seriesId }, releases, { foundAt, isFromAddSearch: false }))
  const sourceTopicKeys = new Set(loadSources(db).flatMap((source) => (source.seriesId === seriesId ? [source.topicKey] : [])))
  saveEmptySubtitleLevels(db, getKnownSubtitleLevels(judged).filter(({ topicKey }) => sourceTopicKeys.has(topicKey)))
}

/**
 * Reads the forum feeds of the configured forums and of the forums of sources, about one time each hour, and matches
 * their new entries to each followed series. A failed read or a failed match is logged and stops nothing. The forum
 * of a failed read is read again in the next round.
 */
export async function readForumFeeds(
  db: Db,
  services: Services,
  feedReads: FeedReads,
  roundCandidates: RoundCandidates = NO_ROUND_CANDIDATES,
): Promise<void> {
  const { log, secrets } = services
  const provider = services.providers.providers.find((item) => item.capabilities.includes('forumFeed'))
  if (provider?.readForumFeed === undefined) return
  const now = services.now().getTime()
  const sourceForumIds = loadSources(db).flatMap((source) =>
    source.provider === provider.name && source.forumId !== null ? [source.forumId] : [],
  )
  const readRows: ReleaseRow[] = []
  const newRows: ReleaseRow[] = []
  for (const forumId of new Set([...(provider.forumIds ?? []), ...sourceForumIds])) {
    const lastRead = feedReads.get(forumId)
    if (lastRead !== undefined && now - lastRead.readAt < FEED_READ_PAUSE_MILLISECONDS) continue
    try {
      const rows = await provider.readForumFeed(forumId)
      feedReads.set(forumId, { readAt: now, entryKeys: new Set(rows.map(getEntryKey)) })
      readRows.push(...rows)
      newRows.push(...rows.filter((row) => lastRead?.entryKeys.has(getEntryKey(row)) !== true))
    } catch (error) {
      log.warning(`The forum feed of the ${provider.name} forum ${forumId} was not read: ${getErrorText(error, secrets)}`)
    }
  }
  saveEmptyForumIds(
    db,
    readRows.flatMap(({ topicKey, forumId }) => (topicKey === null || forumId === null ? [] : [{ topicKey, forumId }])),
  )
  const seriesRows = dropRepeatedRows(newRows).filter((row) => !MOVIE_TAG.test(row.title))
  if (seriesRows.length === 0) return
  for (const seriesId of loadFollowedSeriesIds(db)) {
    try {
      await saveFeedCandidates(db, services, seriesId, seriesRows, roundCandidates)
    } catch (error) {
      log.warning(`The forum feed rows were not matched to the series ${seriesId}: ${getErrorText(error, secrets)}`)
    }
  }
}
