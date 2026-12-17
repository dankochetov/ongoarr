import { compareBySeasonAndNumber, parseEpisodeCode } from '../shared/episodes'
import type { SeasonAndEpisodeNumber } from '../shared/episodes'
import type { StoredJobFile } from './jobs'
import type { StoredCode } from './schema'

/** What a stored code of a source carries besides its episode. */
export type CodeFacts = Pick<StoredCode, 'firstSeenAt' | 'isSeenWhenStored' | 'isFailed'>

/**
 * The step that stores the codes of a source. 'firstReading' is the first reading of the stored torrent by a check,
 * and also the new source of a download request. 'change' is a check that found another torrent. 'confirm' and
 * 'confirmOfNewTorrent' are a confirmed mapping of an existing source, for the stored torrent and for another one.
 */
export type CodeStep = 'firstReading' | 'change' | 'confirm' | 'confirmOfNewTorrent'

/**
 * The first-seen time, the flag 'seen when the source was stored' and the failed mark of a code that a step stores.
 * The kept code is the code of the same episode that the source had before the step. Except at a first reading,
 * a kept code keeps its first-seen time and its flag. A new code gets the time of the step, and it gets the flag
 * unless a check found a change. Only a confirm of the stored torrent keeps a failed mark.
 */
export function getCodeFacts(step: CodeStep, keptCode: CodeFacts | undefined, time: string): CodeFacts {
  if (step === 'firstReading') return { firstSeenAt: time, isSeenWhenStored: true, isFailed: false }
  return {
    firstSeenAt: keptCode?.firstSeenAt ?? time,
    isSeenWhenStored: keptCode?.isSeenWhenStored ?? step !== 'change',
    isFailed: step === 'confirm' && (keptCode?.isFailed ?? false),
  }
}

/** The stored code of the episode, or nothing when the source does not have the episode. */
export function findStoredCode<Code extends SeasonAndEpisodeNumber>(
  codes: readonly Code[],
  episode: SeasonAndEpisodeNumber,
): Code | undefined {
  return codes.find((code) => compareBySeasonAndNumber(code, episode) === 0)
}

/**
 * The stored codes of a source that a job covers. A failed job gives these codes the failed mark. A file of a job
 * carries its code as a text, and a code names every episode from its first one to its last one.
 */
export function getCoveredCodes(storedCodes: readonly StoredCode[], jobCodes: readonly string[]): StoredCode[] {
  const runs = jobCodes.flatMap((code) => parseEpisodeCode(code) ?? [])
  return storedCodes.filter((code) =>
    runs.some(
      ({ first, last }) => compareBySeasonAndNumber(code, first) >= 0 && compareBySeasonAndNumber(code, last) <= 0,
    ),
  )
}

/**
 * The stored codes of a source for the episodes of a job that the import did not deliver. The episodes of a file are in
 * the order of its code, so the place of an episode is the place of its code. When a file lists another number of
 * episodes than the source stores codes for it, every code of the file counts as skipped.
 */
export function getSkippedCodes(
  storedCodes: readonly StoredCode[],
  files: readonly StoredJobFile[],
  importedEpisodeIds: readonly number[],
): StoredCode[] {
  return files.flatMap((file) => {
    const covered = getCoveredCodes(storedCodes, [file.code]).sort(compareBySeasonAndNumber)
    const isSkipped = (episodeId: number) => !importedEpisodeIds.includes(episodeId)
    if (covered.length !== file.episode_ids.length) return file.episode_ids.some(isSkipped) ? covered : []
    return covered.filter((_, place) => isSkipped(file.episode_ids[place]!))
  })
}
