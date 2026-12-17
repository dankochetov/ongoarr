import { compareBySeasonAndNumber } from '../shared/episodes'
import type { Episode, EpisodeStatus, SeasonAndEpisodeNumber } from '../shared/episodes'
import { getLabels } from '../shared/labels'
import { getDeliveringJobs, getNewestJobs } from './jobs'
import type { ParsedJob } from './jobs'
import type { Source, StoredCode } from './schema'
import { compareSources, getLastChange, getSiteName } from './sources'

const MILLISECONDS_PER_HOUR = 3_600_000
/** An episode is old and a source is quiet after more than three days. */
const AGE_LIMIT_MILLISECONDS = 3 * 24 * MILLISECONDS_PER_HOUR

export type StatisticsInput = {
  /** The list holds every source of one followed series and no source of another series. */
  sources: readonly Source[]
  /** The stored codes belong to these sources. */
  storedCodes: readonly StoredCode[]
  /** The list holds every stored job of the series. */
  jobs: readonly ParsedJob[]
  episodes: readonly Episode[]
  /** The key is the id of an episode. */
  statuses: ReadonlyMap<number, EpisodeStatus>
  now: Date
}

export type EpisodeStatistics = {
  /** Counts the active sources that cover the season of the episode and have the episode. */
  sourcesWith: number
  /** Counts the active sources that cover the season of the episode. */
  sourcesTotal: number
  winnerName: string | null
  runnerUpName: string | null
  leadHours: number | null
}

export type SourceStatistics = {
  isStalled: boolean
  winCount: number
  newestEpisode: SeasonAndEpisodeNumber | null
}

export type FollowedSeriesStatistics = {
  isStalled: boolean
  stalledSince: string | null
  stalledEpisodes: Episode[]
  /** The key is the id of an episode. */
  episodes: Map<number, EpisodeStatistics>
  /** The key is the id of a source. */
  sources: Map<number, SourceStatistics>
}

function coversSeasonOf(source: Source, episode: SeasonAndEpisodeNumber): boolean {
  return source.seasons.includes(episode.seasonNumber)
}

/** The stored code with the highest season and episode number of each source, by the id of the source. */
function getNewestCodes(storedCodes: readonly StoredCode[]): Map<number, StoredCode> {
  const newestCodes = new Map<number, StoredCode>()
  for (const code of storedCodes) {
    const newest = newestCodes.get(code.sourceId)
    if (newest === undefined || compareBySeasonAndNumber(code, newest) > 0) newestCodes.set(code.sourceId, code)
  }
  return newestCodes
}

/**
 * The stalled facts and the winner statistics of one followed series. A paused source is no active source.
 * It still gets its wins and its newest episode, and it can be a winner.
 */
export function getFollowedSeriesStatistics(input: StatisticsInput): FollowedSeriesStatistics {
  const { sources, storedCodes, jobs, episodes, statuses, now } = input
  const getCodeKey = (sourceId: number, episode: SeasonAndEpisodeNumber) =>
    `${sourceId}:${episode.seasonNumber}:${episode.episodeNumber}`
  const codes = new Map(storedCodes.map((code) => [getCodeKey(code.sourceId, code), code]))
  const hasEpisode = (source: Source, episode: Episode) => codes.has(getCodeKey(source.id, episode))
  const sourcesById = new Map(sources.map((source) => [source.id, source]))
  // The page numbers the rows by their places in the order of priority and rank.
  const labels = getLabels(
    sources.toSorted(compareSources).map((source, index) => ({ ...source, siteName: getSiteName(source), rank: index + 1 })),
  )

  // A text that is no time is never before the limit.
  const isOld = (time: string | null | undefined) => Date.parse(time ?? '') < now.getTime() - AGE_LIMIT_MILLISECONDS
  const isQuiet = (source: Source) => isOld(getLastChange(source))
  const getActiveSources = (episode: Episode) =>
    sources.filter((source) => !source.isPaused && coversSeasonOf(source, episode))
  const oldMissingEpisodes = episodes.filter(
    (episode) => statuses.get(episode.id) === 'missing' && isOld(episode.airDateUtc),
  )

  /**
   * The time from which the episode makes the followed series stalled, or nothing when it does not. When no active
   * source covers the season of the episode, that time is the air time of the episode.
   */
  function getStalledTime(episode: Episode): string | null {
    const activeSources = getActiveSources(episode)
    if (activeSources.length === 0) return episode.airDateUtc ?? null
    if (activeSources.some((source) => !isQuiet(source) || hasEpisode(source, episode))) return null
    // Stored times have one form, so the last one in text order is the newest.
    return activeSources.map(getLastChange).sort().at(-1) ?? null
  }
  const stalled = oldMissingEpisodes.flatMap((episode) => {
    const time = getStalledTime(episode)
    return time === null ? [] : [{ episode, time }]
  })
  const stalledTimes = stalled.map(({ time }) => time)

  const deliveringJobs = getDeliveringJobs(jobs)
  const runningJobs = getNewestJobs(jobs.filter((job) => job.state === 'downloading'))
  const getWinningJob = (episode: Episode): ParsedJob | undefined => {
    const status = statuses.get(episode.id)
    if (status === 'have') return deliveringJobs.get(episode.id)
    return status === 'downloading' ? runningJobs.get(episode.id) : undefined
  }

  function getRunnerUp(winner: Source, episode: Episode): { name: string; leadHours: number } | null {
    const winnerCode = codes.get(getCodeKey(winner.id, episode))
    if (winnerCode === undefined) return null
    const winnerTime = Date.parse(winnerCode.firstSeenAt)
    const [first] = getActiveSources(episode)
      .filter((source) => source.id !== winner.id)
      .flatMap((source) => {
        const code = codes.get(getCodeKey(source.id, episode))
        const time = Date.parse(code?.firstSeenAt ?? '')
        return code !== undefined && time >= winnerTime ? [{ source, code, time }] : []
      })
      .sort((one, other) => one.time - other.time || compareSources(one.source, other.source))
    // A time from the moment when a source was stored says nothing about which source had the episode first.
    if (first === undefined || winnerCode.isSeenWhenStored || first.code.isSeenWhenStored) return null
    const leadHours = Math.round((first.time - winnerTime) / MILLISECONDS_PER_HOUR)
    return { name: labels.get(first.source.id)!, leadHours }
  }

  const winCounts = new Map<number, number>()
  const episodeStatistics = new Map<number, EpisodeStatistics>()
  for (const episode of episodes) {
    const activeSources = getActiveSources(episode)
    const job = getWinningJob(episode)
    const winnerId = job?.sourceId ?? null
    const winner = winnerId === null ? undefined : sourcesById.get(winnerId)
    const runnerUp = winner === undefined ? null : getRunnerUp(winner, episode)
    if (winner !== undefined && statuses.get(episode.id) === 'have') {
      winCounts.set(winner.id, (winCounts.get(winner.id) ?? 0) + 1)
    }
    episodeStatistics.set(episode.id, {
      sourcesWith: activeSources.filter((source) => hasEpisode(source, episode)).length,
      sourcesTotal: activeSources.length,
      // The removal of a source empties the source id of its jobs and keeps their site name.
      winnerName: winner === undefined ? (job?.siteName ?? null) : labels.get(winner.id)!,
      runnerUpName: runnerUp?.name ?? null,
      leadHours: runnerUp?.leadHours ?? null,
    })
  }

  const newestCodes = getNewestCodes(storedCodes)
  const sourceStatistics = new Map<number, SourceStatistics>()
  for (const source of sources) {
    const newestCode = newestCodes.get(source.id)
    sourceStatistics.set(source.id, {
      isStalled:
        !source.isPaused &&
        isQuiet(source) &&
        oldMissingEpisodes.some((episode) => coversSeasonOf(source, episode) && !hasEpisode(source, episode)),
      winCount: winCounts.get(source.id) ?? 0,
      newestEpisode:
        newestCode === undefined
          ? null
          : { seasonNumber: newestCode.seasonNumber, episodeNumber: newestCode.episodeNumber },
    })
  }

  return {
    isStalled: stalledTimes.length > 0,
    stalledSince: stalledTimes.sort()[0] ?? null,
    stalledEpisodes: stalled.map(({ episode }) => episode),
    episodes: episodeStatistics,
    sources: sourceStatistics,
  }
}
