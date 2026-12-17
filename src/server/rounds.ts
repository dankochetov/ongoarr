import { formatEpisodeCode } from '../shared/episodes'
import { findAnimeSeasonByAnidbId } from './anime-seasons'
import type { AnimeSeason } from './anime-seasons'
import { getCheckPlan, getMappingParameters, isReplacementDecision } from './checks'
import type { CheckDecision, CheckInput } from './checks'
import {
  loadFollowedSeries,
  loadFollowedSeriesIds,
  loadJobs,
  loadMigrationTime,
  loadSources,
  loadStoredCodes,
  saveCheckedSource,
  saveEmptyForumIds,
} from './db'
import type { Db } from './db'
import { buildStartedJob, formatJobLine } from './download'
import { OwnerError, getErrorText } from './errors'
import { readForumFeeds } from './feeds'
import type { FeedReads } from './feeds'
import { parseJob } from './jobs'
import type { Services } from './jobs'
import type { EpisodeWatchStates } from './jellyfin'
import { mapFiles } from './mapping'
import type { MappingResult } from './mapping'
import { areRecycleBinsSet } from './recycle-bins'
import { NO_ROUND_CANDIDATES } from './round-candidates'
import type { RoundCandidates } from './round-candidates'
import type { Source } from './schema'
import { getSonarrReadings } from './sonarr'
import { compareSources, getSiteName, getSource, getSourceTorrentRequest } from './sources'
import { toStoredTime } from './time'
import { ALL_UNKNOWN, ALL_UNWATCHED, createSeriesWatchRead, decideWithWatchStates } from './watch-states'

/** The result of the check of one source. 'Checked' means that the check succeeded and started no job. */
export type CheckResult = { sourceId: number } & (
  | { outcome: 'checked' }
  | { outcome: 'failed'; error: string }
  | { outcome: 'startedJob'; jobId: number }
)

/** A log line never names the download link, because that link can hold the API key of an indexer. */
function describeSource(source: Source): string {
  return `the source ${source.id} (${source.topicUrl ?? getSiteName(source)})`
}

/** A check that cannot find the anime season of the confirmed mapping fails, so it downloads no wrong episode. */
function getAnimeSeasonOfSource(services: Services, source: Source): AnimeSeason | null {
  if (source.anidbId === null) return null
  const animeSeason = findAnimeSeasonByAnidbId(services.getAnimeLists(), source.anidbId)
  if (animeSeason !== null) return animeSeason
  throw new OwnerError(
    `The anime id lists have no anime season with the AniDB id ${source.anidbId}, so the check cannot map the files. ` +
      'If the next check gives this error again, open the mapper for this source and confirm its mapping again.',
  )
}

/** The hash lists that one round read, by forum. A failed read gives null, so the round reads each forum one time. */
type HashLists = Map<number, Promise<Map<string, string> | null>>

/**
 * The info hash of the topic of a source in the hash list of its forum. A source with no stored forum looks in the
 * hash lists of the configured forums and stores the forum that holds its topic. Null when no hash list has the topic.
 */
async function findListedInfoHash(db: Db, services: Services, source: Source, hashLists: HashLists): Promise<string | null> {
  const provider = services.providers.findProviderOfSource(source)
  const getForumHashes = provider?.capabilities.includes('hashLookup') ? provider.getForumHashes : undefined
  const { topicKey } = source
  const topicId = topicKey?.split(':')[1]
  if (getForumHashes === undefined || topicKey === null || topicId === undefined) return null
  const forumIds = source.forumId === null ? (provider?.forumIds ?? []) : [source.forumId]
  for (const forumId of forumIds) {
    let hashList = hashLists.get(forumId)
    if (hashList === undefined) {
      hashList = getForumHashes(forumId).catch((error: unknown) => {
        services.log.warning(`The hash list of the forum ${forumId} was not read: ${getErrorText(error, services.secrets)}`)
        return null
      })
      hashLists.set(forumId, hashList)
    }
    const infoHash = (await hashList)?.get(topicId)
    if (infoHash === undefined) continue
    if (source.forumId === null) saveEmptyForumIds(db, [{ topicKey, forumId }])
    return infoHash
  }
  return null
}

/**
 * A check that fails stores only its time and its error text, so the next check finds the same change again.
 * When the hash list gives the stored info hash and the check has nothing to take, the check downloads no torrent.
 */
async function runCheckSteps(
  db: Db,
  services: Services,
  source: Source,
  checkedAt: string,
  hashLists: HashLists,
  readStates: () => Promise<EpisodeWatchStates>,
): Promise<CheckResult> {
  const { sonarr, log } = services
  const { id: sourceId, seriesId } = source
  try {
    const episodes = await sonarr.getEpisodes(seriesId)
    const jobsOfSeries = loadJobs(db).filter((job) => job.seriesId === seriesId)
    const following = loadFollowedSeries(db).find((item) => item.seriesId === seriesId)
    const sourcesOfSeries = loadSources(db).filter((item) => item.seriesId === seriesId)
    const getInput = (infoHash: string, torrentName: string, getWatchState: EpisodeWatchStates): CheckInput => ({
      source,
      storedCodes: loadStoredCodes(db, sourceId),
      infoHash,
      torrentName,
      episodes,
      isFollowed: following !== undefined,
      jobs: jobsOfSeries.map(parseJob),
      sources: sourcesOfSeries,
      nyaaPriority: following?.nyaaPriority ?? 0,
      migratedAt: loadMigrationTime(db),
      getWatchState,
      checkedAt,
    })
    // Without the recycle bins no state counts as known, so no library file is replaced.
    const readKnownStates = async () => (areRecycleBinsSet(services) ? readStates() : ALL_UNKNOWN)
    /**
     * The plan of the check. A plan that takes a library file from an unchanged torrent reads the watch states first,
     * so that a file that must stay costs no download and no mapping.
     */
    const getPlan = async (infoHash: string, torrentName: string) => {
      const hopefulPlan = getCheckPlan(getInput(infoHash, torrentName, ALL_UNWATCHED))
      if (!hopefulPlan.needsMapping || !hopefulPlan.isReplacingFromUnchangedTorrent) return hopefulPlan
      return getCheckPlan(getInput(infoHash, torrentName, await readKnownStates()))
    }
    if (source.infoHash !== null && (await findListedInfoHash(db, services, source, hashLists)) === source.infoHash) {
      if (!(await getPlan(source.infoHash, source.name ?? '')).needsMapping) {
        saveCheckedSource(db, sourceId, { checkedAt, error: null }, null)
        return { sourceId, outcome: 'checked' }
      }
    }

    const seriesTitles = await sonarr.getTitles(seriesId)
    const torrentRequest = getSourceTorrentRequest(source, seriesTitles)
    const fetched = await services.providers.getTorrent(source.provider, torrentRequest)
    const { torrent } = fetched
    let mapping: MappingResult | undefined
    const decideWith = async (getWatchState: EpisodeWatchStates): Promise<CheckDecision> => {
      const plan = getCheckPlan(getInput(torrent.infoHash, torrent.name, getWatchState))
      if (!plan.needsMapping) return plan.decision
      // The season in the torrent name is no known path.
      mapping ??= mapFiles({
        ...getMappingParameters(source),
        files: torrent.files,
        sonarrReadings: await getSonarrReadings(sonarr.parse, torrent.files),
        releaseSeason: null,
        torrentName: torrent.name,
        animeSeason: getAnimeSeasonOfSource(services, source),
        episodes,
        seriesTitles,
      })
      return plan.decide(mapping)
    }
    const plan = await getPlan(torrent.infoHash, torrent.name)
    const decision = plan.needsMapping
      ? await decideWithWatchStates(decideWith, isReplacementDecision, readKnownStates)
      : plan.decision

    const files = decision.files.flatMap(({ name, video }) => {
      if (video === null) return []
      const episodeIds = video.episodes.map((episode) => episode.id)
      return [{ name, code: formatEpisodeCode(video.episodes, episodes), episodeIds }]
    })
    const jobInput = {
      infoHash: torrent.infoHash,
      seriesId,
      sourceId,
      siteName: getSiteName(source),
      releaseName: torrent.name,
      torrentBytes: fetched.torrentBytes,
      torrentFiles: torrent.files,
      files,
      seriesTitles,
      isReplacement: isReplacementDecision(decision),
      subtitleLevel: source.subtitleLevel,
      origin: 'service' as const,
    }
    const job = decision.files.length > 0 ? await buildStartedJob(db, services, jobInput) : null
    const fields = { ...decision.changes, checkedAt, downloadUrl: fetched.downloadUrl, error: null }
    const { isStored, jobId } = saveCheckedSource(db, sourceId, fields, decision.storedCodes, job)
    if (jobId !== null) log.info(formatJobLine(jobId, torrent.name, files))
    if (isStored && decision.changes.changedAt !== undefined) {
      log.info(`The torrent of ${describeSource(source)} changed to ${torrent.name}.`)
    }
    return jobId === null ? { sourceId, outcome: 'checked' } : { sourceId, outcome: 'startedJob', jobId }
  } catch (error) {
    const errorText = getErrorText(error, services.secrets)
    log.warning(`The check of ${describeSource(source)} failed: ${errorText}`)
    try {
      saveCheckedSource(db, sourceId, { checkedAt, error: errorText }, null)
    } catch (writeError) {
      log.error(`The error text of the check of ${describeSource(source)} was not stored.`, writeError)
    }
    return { sourceId, outcome: 'failed', error: errorText }
  }
}

/**
 * A check of a followed series: one check for each active source, by priority and then by rank, the highest first. Each check
 * of a source runs under the lock, so it sees the jobs that the checks and the downloads before it started.
 * A source that was removed or paused after this function began is skipped.
 */
async function runFollowedSeriesCheck(
  db: Db,
  services: Services,
  seriesId: number,
  hashLists: HashLists = new Map(),
): Promise<CheckResult[]> {
  // All sources of this check get one time value, so two sources that get an episode now have equal first-seen times.
  const checkedAt = toStoredTime(services.now())
  const sourceIds = loadSources(db)
    .filter((source) => source.seriesId === seriesId && !source.isPaused)
    .sort(compareSources)
    .map((source) => source.id)
  const results: CheckResult[] = []
  // One read serves every source of this check. The next check reads again.
  const readStates = createSeriesWatchRead(services, seriesId)
  for (const sourceId of sourceIds) {
    const result = await services.runLocked(async () => {
      const source = loadSources(db).find((item) => item.id === sourceId)
      return source === undefined || source.isPaused ? null : runCheckSteps(db, services, source, checkedAt, hashLists, readStates)
    })
    if (result !== null) results.push(result)
  }
  return results
}

/**
 * A round reads the forum feeds first, then checks the followed series. An error in the feed step never stops the
 * checks. An error in the check of one followed series never stops the checks of the other followed series. One hash
 * list read serves every source of its forum. The loop gives every round the same feed reads, so that the round reads
 * each forum feed about one time each hour.
 */
export async function runRound(
  db: Db,
  services: Services,
  feedReads: FeedReads = new Map(),
  roundCandidates: RoundCandidates = NO_ROUND_CANDIDATES,
): Promise<void> {
  try {
    await readForumFeeds(db, services, feedReads, roundCandidates)
  } catch (error) {
    services.log.error('The forum feeds were not read.', error)
  }
  const hashLists: HashLists = new Map()
  for (const seriesId of loadFollowedSeriesIds(db)) {
    try {
      await runFollowedSeriesCheck(db, services, seriesId, hashLists)
    } catch (error) {
      services.log.error(`The check of the series ${seriesId} failed.`, error)
    }
  }
}

/** Checks every active source of one followed series by hand. */
export async function runCheckNow(db: Db, services: Services, seriesId: number): Promise<CheckResult[]> {
  if (!loadFollowedSeriesIds(db).includes(seriesId)) {
    throw new OwnerError(`The series ${seriesId} is not followed. Reload the page and try again.`, 404)
  }
  const sources = loadSources(db).filter((source) => source.seriesId === seriesId)
  if (sources.length === 0) throw new OwnerError('This series has no topic sources. Add a topic source, then check again.')
  if (sources.every((source) => source.isPaused)) {
    throw new OwnerError('Every source of this series is disabled. Enable a source, then check again.')
  }
  return runFollowedSeriesCheck(db, services, seriesId)
}

/** Checks one source by hand. The rank of the source plays no role. */
export function runSourceCheckByHand(db: Db, services: Services, sourceId: number): Promise<CheckResult[]> {
  return services.runLocked(async () => {
    const source = getSource(loadSources(db), sourceId)
    if (source.isPaused) throw new OwnerError('The source is disabled. Enable the source first.')
    return [await runCheckSteps(db, services, source, toStoredTime(services.now()), new Map(), createSeriesWatchRead(services, source.seriesId))]
  })
}
