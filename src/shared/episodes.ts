/** An episode in the form that Sonarr returns. Sonarr can omit a key that has no value. */
export type Episode = {
  id: number
  seasonNumber: number
  episodeNumber: number
  absoluteEpisodeNumber?: number | null
  hasFile: boolean
  /** Sonarr gives 0 for an episode without a file. */
  episodeFileId?: number
  monitored: boolean
  airDateUtc?: string | null
}

export type SeasonAndEpisodeNumber = Pick<Episode, 'seasonNumber' | 'episodeNumber'>

export type EpisodeStatus = 'have' | 'downloading' | 'upcoming' | 'missing' | 'unmonitored'

export type CodeErrorCause = 'notACode' | 'lastNotAfterFirst' | 'noSuchEpisode'

export type CodeResolution<ListedEpisode = Episode> = { episodes: ListedEpisode[] } | { cause: CodeErrorCause }

export function compareBySeasonAndNumber(first: SeasonAndEpisodeNumber, second: SeasonAndEpisodeNumber): number {
  return first.seasonNumber - second.seasonNumber || first.episodeNumber - second.episodeNumber
}

/** Series order holds the episodes of the seasons above 0. The specials of season 0 are not in it. */
export function getSeriesOrder<ListedEpisode extends SeasonAndEpisodeNumber>(
  episodes: readonly ListedEpisode[],
): ListedEpisode[] {
  return episodes.filter((episode) => episode.seasonNumber > 0).sort(compareBySeasonAndNumber)
}

/**
 * The absolute numbers by episode id. An episode without a number from Sonarr gets the number of the previous
 * episode in series order plus 1. A special has no absolute number.
 */
export function getAbsoluteNumbers(episodes: readonly Episode[]): Map<number, number> {
  const absoluteNumbers = new Map<number, number>()
  let previousNumber = 0
  for (const episode of getSeriesOrder(episodes)) {
    previousNumber = episode.absoluteEpisodeNumber ?? previousNumber + 1
    absoluteNumbers.set(episode.id, previousNumber)
  }
  return absoluteNumbers
}

function pad(number: number): string {
  return String(number).padStart(2, '0')
}

/** The code of one episode, for example S02E03. */
export function formatSingleCode(episode: SeasonAndEpisodeNumber): string {
  return `S${pad(episode.seasonNumber)}E${pad(episode.episodeNumber)}`
}

/** A link runs among the specials when it starts with a special, and along series order in every other case. */
export function getOrderForLink<ListedEpisode extends SeasonAndEpisodeNumber>(
  firstSeasonNumber: number,
  episodes: readonly ListedEpisode[],
): ListedEpisode[] {
  if (firstSeasonNumber > 0) return getSeriesOrder(episodes)
  return episodes.filter((episode) => episode.seasonNumber === 0).sort(compareBySeasonAndNumber)
}

/**
 * Prints the code of the episodes of one link: S02E03, S02E03-E04, or S01E20-S02E01 across a season end.
 * Only the list of all episodes shows whether the linked episodes follow each other. A link has no gap.
 */
export function formatEpisodeCode<ListedEpisode extends SeasonAndEpisodeNumber>(
  linkedEpisodes: readonly ListedEpisode[],
  allEpisodes: readonly ListedEpisode[],
): string {
  const uniqueEpisodes = new Map(linkedEpisodes.map((episode) => [formatSingleCode(episode), episode]))
  const linked = [...uniqueEpisodes.values()].sort(compareBySeasonAndNumber)
  const first = linked[0]
  const last = linked.at(-1)
  if (first === undefined || last === undefined) return ''

  const order = getOrderForLink(first.seasonNumber, allEpisodes)
  const start = order.findIndex((episode) => compareBySeasonAndNumber(episode, first) === 0)
  if (start === -1) {
    throw new Error(`The episode ${formatSingleCode(first)} is not in the episode list of the series, so it has no code.`)
  }
  const afterGap = linked.find((episode, index) => {
    const expected = order[start + index]
    return expected === undefined || compareBySeasonAndNumber(episode, expected) !== 0
  })
  if (afterGap !== undefined) {
    const beforeGap = linked[linked.indexOf(afterGap) - 1] ?? first
    throw new Error(
      `The episodes ${formatSingleCode(beforeGap)} and ${formatSingleCode(afterGap)} do not follow each other, so they have no code.`,
    )
  }
  if (linked.length === 1) return formatSingleCode(first)
  const isOneSeason = last.seasonNumber === first.seasonNumber
  return `${formatSingleCode(first)}-${isOneSeason ? `E${pad(last.episodeNumber)}` : formatSingleCode(last)}`
}

export type ParsedCode = { first: SeasonAndEpisodeNumber; last: SeasonAndEpisodeNumber; hasSecondPart: boolean }

// S02E03 with an optional second part -S02E01, -E04 or -04. Any letter case, and leading zeros are optional.
const CODE_PATTERN = /^S(\d+)E(\d+)(?:-(?:S(\d+)E(\d+)|E?(\d+)))?$/i

export function parseEpisodeCode(text: string): ParsedCode | null {
  const match = CODE_PATTERN.exec(text.trim())
  if (match === null) return null
  const first = { seasonNumber: Number(match[1]), episodeNumber: Number(match[2]) }
  const last = {
    seasonNumber: Number(match[3] ?? first.seasonNumber),
    episodeNumber: Number(match[4] ?? match[5] ?? first.episodeNumber),
  }
  return { first, last, hasSecondPart: match[4] !== undefined || match[5] !== undefined }
}

/** The episodes that a typed code names, or the cause why the code names none. */
export function resolveEpisodeCode<ListedEpisode extends SeasonAndEpisodeNumber>(
  text: string,
  allEpisodes: readonly ListedEpisode[],
): CodeResolution<ListedEpisode> {
  const code = parseEpisodeCode(text)
  if (code === null) return { cause: 'notACode' }
  const { first, last } = code
  // Nothing comes after a special in series order, so a code cannot start with a special and end in another season.
  const isSpecialWithOtherSeason = first.seasonNumber === 0 && last.seasonNumber > 0
  if (code.hasSecondPart && (compareBySeasonAndNumber(last, first) <= 0 || isSpecialWithOtherSeason)) {
    return { cause: 'lastNotAfterFirst' }
  }
  const run = findEpisodeRun(first, last, allEpisodes)
  return 'episodes' in run ? run : { cause: 'noSuchEpisode' }
}

/**
 * The episodes from the first to the last one, with every episode between them in the order of a link.
 * When the series has no first or no last episode, the answer names the missing one.
 */
export function findEpisodeRun<ListedEpisode extends SeasonAndEpisodeNumber>(
  first: SeasonAndEpisodeNumber,
  last: SeasonAndEpisodeNumber,
  allEpisodes: readonly ListedEpisode[],
): { episodes: ListedEpisode[] } | { missing: SeasonAndEpisodeNumber } {
  const order = getOrderForLink(first.seasonNumber, allEpisodes)
  const start = order.findIndex((episode) => compareBySeasonAndNumber(episode, first) === 0)
  if (start === -1) return { missing: first }
  const end = order.findIndex((episode) => compareBySeasonAndNumber(episode, last) === 0)
  if (end === -1) return { missing: last }
  return { episodes: order.slice(start, end + 1) }
}

export type StoredCodeLink<ListedEpisode> = {
  episodes: ListedEpisode[]
  reading: { way: 'linkMadeByHand' } | { way: 'linkRemovedByHand' }
  reason:
    | { kind: 'noNumber' }
    | { kind: 'noSuchEpisode'; seasonNumber: number; episodeNumber: number; seasonOrigin: 'code' }
    | null
}

/**
 * The link of a stored code of a link made by hand. An empty code is a link that the owner removed. A code that
 * names no episode stays a link made by hand with a reason, because the series can lose an episode after the
 * owner stored the code.
 */
export function mapStoredCode<ListedEpisode extends SeasonAndEpisodeNumber>(
  code: string,
  allEpisodes: readonly ListedEpisode[],
): StoredCodeLink<ListedEpisode> {
  if (code === '') return { episodes: [], reading: { way: 'linkRemovedByHand' }, reason: null }
  const reading = { way: 'linkMadeByHand' } as const
  const resolution = resolveEpisodeCode(code, allEpisodes)
  if ('episodes' in resolution) return { episodes: resolution.episodes, reading, reason: null }
  const parsedCode = parseEpisodeCode(code)
  const run = parsedCode === null ? null : findEpisodeRun(parsedCode.first, parsedCode.last, allEpisodes)
  const reason =
    run !== null && 'missing' in run
      ? { kind: 'noSuchEpisode' as const, ...run.missing, seasonOrigin: 'code' as const }
      : { kind: 'noNumber' as const }
  return { episodes: [], reading, reason }
}

const NO_CODE = { seasonNumber: -1, episodeNumber: 0 }

/** Compares two codes by their first episodes. A text without a code comes before every code. */
export function compareEpisodeCodes(firstText: string, secondText: string): number {
  const first = parseEpisodeCode(firstText)?.first ?? NO_CODE
  const second = parseEpisodeCode(secondText)?.first ?? NO_CODE
  return compareBySeasonAndNumber(first, second)
}

/** Season 0 is a season. A code across a season end names two seasons, and a text without a code names none. */
export function getCodeSeasons(text: string): number[] {
  const code = parseEpisodeCode(text)
  if (code === null) return []
  const { first, last } = code
  return first.seasonNumber === last.seasonNumber ? [first.seasonNumber] : [first.seasonNumber, last.seasonNumber]
}

/**
 * A list of up to six episode codes is printed in full. A longer list names the number of its episodes, its first
 * episode and its last episode. One code can hold several episodes. The text of a code across a season end
 * does not say how many, so a list with such a code is printed without a number.
 */
export function formatCodeList(codes: readonly string[]): string {
  if (codes.length <= 6) return codes.join(', ')
  const parsedCodes = codes.flatMap((code) => parseEpisodeCode(code) ?? [])
  const firstCode = parsedCodes[0]
  const lastCode = parsedCodes.at(-1)
  // A text that is no code has no episode to count or to name.
  if (parsedCodes.length < codes.length || firstCode === undefined || lastCode === undefined) {
    return `${codes[0]} to ${codes.at(-1)}`
  }
  const ends = `${formatSingleCode(firstCode.first)} to ${formatSingleCode(lastCode.last)}`
  if (parsedCodes.some(({ first, last }) => first.seasonNumber !== last.seasonNumber)) return ends
  const counts = parsedCodes.map(({ first, last }) => last.episodeNumber - first.episodeNumber + 1)
  return `${counts.reduce((sum, count) => sum + count)} episodes, ${ends}`
}
