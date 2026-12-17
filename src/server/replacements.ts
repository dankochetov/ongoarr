import type { Episode } from '../shared/episodes'
import type { ReleaseFacts } from '../shared/release-facts'
import { AUTOMATIC_RESOLUTION_FLOOR } from './gate'
import { getDeliveringJobs, getNewestJobs } from './jobs'
import type { ParsedJob } from './jobs'
import { getLibraryLevel, isSameVersion } from './release-rules'
import type { Source } from './schema'
import { parseTitle } from './title-parser'

/** The facts of an episode file of Sonarr or a movie file of Radarr that decide a replacement. */
export type ReplaceableFile = { subtitleLanguages: readonly string[]; sceneName: string | null; edition?: string | null }

export type ReplacementItem = { isFollowed: boolean; isMonitored: boolean }

export type ReplacementFacts = Pick<ReleaseFacts, 'subtitleLevel' | 'resolution' | 'editionWords'>

/** Sonarr has no edition of a file, so the edition words come from the release name and from the edition of Radarr. */
function getLibraryEditionWords(file: ReplaceableFile): string[] {
  return parseTitle([file.sceneName, file.edition].filter(Boolean).join(' '), 'rutracker').editionWords
}

/**
 * True when the service can replace the library file with the release by the rules of subtitles, resolution and
 * version. Only a nyaa release that replaces its own file and a release for a movie use these rules. The item is followed and
 * monitored. The library subtitle list shows English and no Russian. The release has known Russian subtitles, an
 * assumed value is enough. The release is the same version as the file, and its resolution is at least the floor of
 * automatic work, also when the file has a higher resolution. The caller applies the other conditions of the gate.
 */
export function canReplaceOnItsOwn(libraryFile: ReplaceableFile, facts: ReplacementFacts, item: ReplacementItem): boolean {
  return (
    item.isFollowed &&
    item.isMonitored &&
    getLibraryLevel(libraryFile.subtitleLanguages) === 'englishOnly' &&
    facts.subtitleLevel.value === 'knownRussian' &&
    (facts.resolution.value ?? 0) >= AUTOMATIC_RESOLUTION_FLOOR &&
    isSameVersion(getLibraryEditionWords(libraryFile), facts.editionWords)
  )
}

export type ReplacementJob = Pick<ParsedJob, 'id' | 'state' | 'createdAt' | 'subtitleLevel'> & {
  episodeIds: readonly number[]
}

/** True when a running job covers the episode. */
export function isCoveredByRunningJob(episodeId: number, jobs: readonly Pick<ReplacementJob, 'state' | 'episodeIds'>[]): boolean {
  return jobs.some((job) => job.state === 'downloading' && job.episodeIds.includes(episodeId))
}

/**
 * True when a job of the series stops the nyaa replacement of its own file. This is the case when a running job
 * covers the episode. It is also the case when the newest job of the episode imported a release with known Russian
 * subtitles. The library subtitle list then still shows no Russian, and a new replacement would download the episode
 * again at each change of the release.
 */
export function isReplacementStoppedByJob(episodeId: number, jobs: readonly ReplacementJob[]): boolean {
  if (isCoveredByRunningJob(episodeId, jobs)) return true
  const newestJob = getNewestJobs(jobs).get(episodeId)
  return newestJob?.state === 'imported' && newestJob.subtitleLevel === 'knownRussian'
}

export type PriorityJob = Pick<
  ParsedJob,
  'id' | 'state' | 'updatedAt' | 'importedEpisodeIds' | 'sourceId' | 'siteName' | 'origin'
> & { episodeIds: readonly number[] }

/**
 * Gives the priority of the library file of an episode. It comes from the job that delivered each episode in the
 * file, and the highest of these priorities counts, because one file can hold several episodes. The priority of a
 * job is:
 * - the current nyaa priority of the series, for a job of the nyaa source, also when the job has a source id
 * - the current priority of its source, also while the source is disabled
 * - 1 for a job that the owner started without a source and without a site name
 * - 0 for a job of a deleted source (it keeps its site name), for any other job, and for a file without a job
 */
export function buildGetFilePriority(
  episodes: readonly Pick<Episode, 'id' | 'episodeFileId'>[],
  jobs: readonly PriorityJob[],
  sources: readonly Pick<Source, 'id' | 'priority'>[],
  nyaaPriority: number,
): (episode: Pick<Episode, 'id' | 'episodeFileId'>) => number {
  const deliveringJobs = getDeliveringJobs(jobs)
  const sourcePriorities = new Map(sources.map((source) => [source.id, source.priority]))
  const getEpisodePriority = (episodeId: number): number => {
    const job = deliveringJobs.get(episodeId)
    if (job === undefined) return 0
    if (job.origin === 'nyaa') return nyaaPriority
    if (job.sourceId !== null) return sourcePriorities.get(job.sourceId) ?? 0
    return job.origin === 'owner' && job.siteName === null ? 1 : 0
  }
  const episodeIdsByFile = Map.groupBy(
    episodes.filter((episode) => episode.episodeFileId),
    (episode) => episode.episodeFileId,
  )
  return (episode) => {
    const sharing = episode.episodeFileId ? episodeIdsByFile.get(episode.episodeFileId) : undefined
    return Math.max(...(sharing ?? [episode]).map((item) => getEpisodePriority(item.id)))
  }
}

/** True when an automatic nyaa job delivered the file of the episode. Only such a file can be replaced at an equal priority. */
export function isDeliveredByNyaa(episodeId: number, jobs: readonly PriorityJob[]): boolean {
  return getDeliveringJobs(jobs).get(episodeId)?.origin === 'nyaa'
}
