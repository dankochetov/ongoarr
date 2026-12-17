import { compareBySeasonAndNumber, formatSingleCode, parseEpisodeCode } from './episodes'
import type { SeasonAndEpisodeNumber } from './episodes'
import type { SubtitleLevel } from './release-facts'

/** The subtitle level and the resolution of a library file or of a release. */
export type FileValues = { subtitleLevel: SubtitleLevel; resolution: number | null }

/**
 * A library file that a candidate covers, with the values before and after. The episode is null for the file of a
 * movie. isBetter is true if the candidate is better than the file.
 */
export type Replacement = { episode: SeasonAndEpisodeNumber | null; isBetter: boolean; from: FileValues; to: FileValues }

const SUBTITLE_TEXTS: Record<SubtitleLevel, string> = {
  knownRussian: 'Russian subtitles',
  unseen: 'unseen subtitles',
  englishOnly: 'English subtitles',
  none: 'no subtitles',
}

/** The count of runs that a reason names in all its sentences. The text gives only the count of the other episodes. */
const NAMED_RUN_LIMIT = 3

type Run = { text: string; episodeCount: number }

function formatResolution(resolution: number | null): string {
  return resolution === null ? 'unknown resolution' : `${resolution}p`
}

/** Names each value that changes, so that the owner also sees a lower resolution. */
function getChangeText(from: FileValues, to: FileValues): string {
  const parts: string[] = []
  if (from.subtitleLevel !== to.subtitleLevel) {
    parts.push(`${SUBTITLE_TEXTS[from.subtitleLevel]} to ${SUBTITLE_TEXTS[to.subtitleLevel]}`)
  }
  if (from.resolution !== to.resolution) parts.push(`${formatResolution(from.resolution)} to ${formatResolution(to.resolution)}`)
  return parts.join(', ')
}

/** The episodes as runs, such as "S03E04 to S03E06". A run is a list of episodes of one season that follow each other. */
function getRuns(episodes: readonly SeasonAndEpisodeNumber[]): Run[] {
  const runs: SeasonAndEpisodeNumber[][] = []
  for (const episode of episodes.toSorted(compareBySeasonAndNumber)) {
    const run = runs.at(-1)
    const last = run?.at(-1)
    if (run === undefined || last === undefined || last.seasonNumber !== episode.seasonNumber) runs.push([episode])
    else if (last.episodeNumber + 1 === episode.episodeNumber) run.push(episode)
    else if (last.episodeNumber !== episode.episodeNumber) runs.push([episode])
  }
  return runs.map((run) => {
    const first = formatSingleCode(run[0]!)
    return { text: run.length === 1 ? first : `${first} to ${formatSingleCode(run.at(-1)!)}`, episodeCount: run.length }
  })
}

/** A code that does not parse stays in the text as it is, so that the reason names each episode. */
function getRunsOfCodes(codes: readonly string[]): Run[] {
  const unparsedRuns = codes.filter((code) => parseEpisodeCode(code) === null).map((code) => ({ text: code, episodeCount: 1 }))
  return [...getRuns(codes.flatMap((code) => parseEpisodeCode(code)?.first ?? [])), ...unparsedRuns]
}

/**
 * The reason why the page shows a candidate, such as "Adds S03E10 to S03E12. Replaces S03E09: English subtitles to
 * Russian subtitles." A series reason names only the files that the candidate is better than. A movie reason always
 * names the file, because a movie candidate shows while it has a higher value than the file. The text is empty when the
 * candidate adds no missing episode and replaces no file.
 */
export function getCandidateReason(candidate: { coveredCodes: readonly string[]; replacements: readonly Replacement[] }): string {
  const groups: { verb: string; runs: Run[]; change: string | null }[] = []
  if (candidate.coveredCodes.length > 0) groups.push({ verb: 'Adds', runs: getRunsOfCodes(candidate.coveredCodes), change: null })
  const episodesByChange = new Map<string, SeasonAndEpisodeNumber[]>()
  const movieSentences: string[] = []
  for (const { episode, isBetter, from, to } of candidate.replacements) {
    const change = getChangeText(from, to)
    if (episode === null) movieSentences.push(`Replaces the file: ${change}.`)
    else if (isBetter) episodesByChange.set(change, [...(episodesByChange.get(change) ?? []), episode])
  }
  for (const [change, episodes] of episodesByChange) groups.push({ verb: 'Replaces', runs: getRuns(episodes), change })

  const sentences: string[] = []
  let namedRunCount = 0
  let droppedCount = 0
  for (const { verb, runs, change } of groups) {
    const named = runs.slice(0, NAMED_RUN_LIMIT - namedRunCount)
    namedRunCount += named.length
    const otherCount = runs.slice(named.length).reduce((count, run) => count + run.episodeCount, 0)
    if (named.length === 0) {
      droppedCount += otherCount
      continue
    }
    const more = otherCount === 0 ? '' : ` and ${otherCount} more`
    sentences.push(`${verb} ${named.map((run) => run.text).join(', ')}${more}${change === null ? '' : `: ${change}`}.`)
  }
  if (droppedCount > 0) sentences.push(`Also replaces ${droppedCount} more ${droppedCount === 1 ? 'episode' : 'episodes'}.`)
  return [...sentences, ...movieSentences].join(' ')
}
