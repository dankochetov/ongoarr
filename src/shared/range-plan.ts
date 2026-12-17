import { compareBySeasonAndNumber, getOrderForLink } from './episodes'
import type { SeasonAndEpisodeNumber } from './episodes'
import { compareInNameOrder } from './name-order'

export type RangeMethod = 'byNumber' | 'inNameOrder'

/** A video file of the set of a range action. */
export type RangeFile = {
  /** The full path inside the torrent. */
  name: string
  /** The read numbers of the file, or the episode numbers of its explicit code. A file without a number has none. */
  numbers: readonly number[]
  /** For a second version, the name of its first version. Every other file has none. */
  firstVersionName: string | null
}

export type SkipCause = 'noNumber' | 'pastLastEpisode'

/** What a range action does. The number of mapped files and of skipped files is the length of each list. */
export type RangePlan<ListedEpisode> = {
  /** The new link of each file that the action maps, in name order. */
  links: { name: string; episodes: ListedEpisode[] }[]
  /** The files that keep their links, in name order. */
  skipped: { name: string; cause: SkipCause }[]
}

export function getRangeMethod(files: readonly Pick<RangeFile, 'numbers'>[]): RangeMethod {
  return files.every((file) => file.numbers.length > 0) ? 'byNumber' : 'inNameOrder'
}

/**
 * The plan of the action 'map a set of files from an episode'. It changes nothing, so a caller can show it first.
 * The walk starts at the target and follows series order over season ends. From a special it follows season 0 alone.
 * By number the lowest number of the set lands on the target. A given number lands there in its place, which is
 * what a season header does with the number 1.
 */
export function buildRangePlan<ListedEpisode extends SeasonAndEpisodeNumber>(
  files: readonly RangeFile[],
  target: SeasonAndEpisodeNumber,
  method: RangeMethod,
  allEpisodes: readonly ListedEpisode[],
  numberOnTarget?: number,
): RangePlan<ListedEpisode> {
  const order = getOrderForLink(target.seasonNumber, allEpisodes)
  const start = order.findIndex((episode) => compareBySeasonAndNumber(episode, target) === 0)
  const walk = start === -1 ? [] : order.slice(start)
  const sortedFiles = files.toSorted((first, second) => compareInNameOrder(first.name, second.name))
  const names = new Set(files.map((file) => file.name))
  const hasFirstVersionInSet = ({ firstVersionName }: RangeFile) =>
    firstVersionName !== null && names.has(firstVersionName)
  const filesWithPosition = sortedFiles.filter((file) => !hasFirstVersionInSet(file))
  const targetNumber = numberOnTarget ?? Math.min(...filesWithPosition.flatMap((file) => file.numbers.slice(0, 1)))

  const results = new Map<string, ListedEpisode[] | SkipCause>()
  let nextPosition = 0
  for (const { name, numbers } of filesWithPosition) {
    const firstNumber = numbers[0]
    if (method === 'byNumber' && firstNumber === undefined) {
      results.set(name, 'noNumber')
      continue
    }
    const length = Math.max(numbers.length, 1)
    const position = method === 'byNumber' ? firstNumber! - targetNumber : nextPosition
    nextPosition += length
    const episodes = walk.slice(position, position + length)
    results.set(name, episodes.length === length ? episodes : 'pastLastEpisode')
  }

  const plan: RangePlan<ListedEpisode> = { links: [], skipped: [] }
  for (const file of sortedFiles) {
    const result = results.get(hasFirstVersionInSet(file) ? file.firstVersionName! : file.name)!
    if (typeof result === 'string') plan.skipped.push({ name: file.name, cause: result })
    else plan.links.push({ name: file.name, episodes: result })
  }
  return plan
}
