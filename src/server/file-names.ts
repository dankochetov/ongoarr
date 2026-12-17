import { compareBySeasonAndNumber } from '../shared/episodes'
import type { SeasonAndEpisodeNumber } from '../shared/episodes'

export type ExtraCause = 'decimalNumber' | 'folderName' | 'word'

/** What the path of a file says, without a look at the episodes of the series. */
export type FileNameReading = {
  /** The first and the last episode of an explicit code such as S02E03 or S01E20-S02E01. */
  explicitCode: { first: SeasonAndEpisodeNumber; last: SeasonAndEpisodeNumber } | null
  /** Every number of a name without an explicit code, the lowest first. A range gives each of its numbers. */
  bareNumbers: number[]
  /** The season of a 'Season N' word in the base name. */
  wordSeason: number | null
  /**
   * The season of the nearest folder that is named 'Season N', 'SN' or 'S0N'. The top folder that has the name of the
   * torrent is not a season folder.
   */
  folderSeason: number | null
  version: number | null
  /** An extra has no explicit code and no bare number. */
  extraCause: ExtraCause | null
}

// A letter or a digit, also outside ASCII. The patterns use it for the two edges of a word.
export const WORD_CHARACTER = '[\\p{L}\\p{N}]'
const BEFORE_WORD = `(?<!${WORD_CHARACTER})`
const AFTER_WORD = `(?!${WORD_CHARACTER})`

function wordPattern(body: string, flags: string): RegExp {
  return new RegExp(`${BEFORE_WORD}${body}${AFTER_WORD}`, flags)
}

const VIDEO = /\.(?:mkv|mp4|avi|m4v|ts|webm|wmv)$/i
// A last part with digits only, such as the 145 of 'Series.145', is no extension.
const EXTENSION = /\.(?=[a-z0-9]*[a-z])[a-z0-9]{1,5}$/i
const BRACKET_GROUP = /\[[^\]]*\]|\([^)]*\)|\{[^}]*\}/g

// '09v2', '[v2]', '(v2)' and '_v2'.
const VERSION = new RegExp(`(?<=\\d)v([2-9])${AFTER_WORD}|[\\[(]v([2-9])[\\])]|_v([2-9])${AFTER_WORD}`, 'iu')

// S02E03 and S3EP01, with the second parts -S02E01, -E04, E04, E04E05 and -04.
const SEASON_EPISODE_CODE = wordPattern(
  'S(\\d{1,4})EP?(\\d{1,4})(?:-S(\\d{1,4})EP?(\\d{1,4})|((?:-?EP?\\d{1,4})+)|-(\\d{1,4}))?',
  'iu',
)
// 2x03.
const SEASON_X_EPISODE_CODE = wordPattern('(\\d{1,2})x(\\d{1,3})', 'iu')
// 'S2 - 03', also with a second number as in 'S2 - 03-04'.
const SEASON_DASH_EPISODE_CODE = wordPattern('S(\\d{1,2})[\\s._]*-[\\s._]*(\\d{1,4})(?:-(\\d{1,4}))?', 'iu')

// '2nd Season' and 'Season 2'.
const ORDINAL_SEASON_WORD = wordPattern('(\\d{1,2})(?:st|nd|rd|th)[\\s._]+Season', 'iu')
const SEASON_WORD = wordPattern('Season[\\s._]*(\\d{1,2})', 'iu')
const SEASON_FOLDER = /^(?:Season[\s._]*|S)(\d{1,2})$/i
const EXTRAS_FOLDER = /^(?:Samples?|Extras?|Bonus|NC)$/i

// A number after E, EP or Episode is an episode number and no codec token, so only the prefix goes.
const EPISODE_PREFIX = new RegExp(`${BEFORE_WORD}(?:Episode|EP|E)[\\s._]*(?=\\d)`, 'giu')

// Digits can follow a list word directly, as in NCOP1.
const EXTRAS_WORD = wordPattern(
  '(?:NC[\\s._]?OP|NC[\\s._]?ED|OP|ED|PV|CM|Trailer|Teaser|Preview|Menu|Sample|Extras?|Creditless|Bonus)\\d*',
  'giu',
)

// The parts of a name that hold a number and are never the episode number. Their sequence matters:
// 'Part 2.1' is a part number and no channel layout, and 'AAC2.0' is one token and no decimal number.
const NUMBER_TOKENS_TO_REMOVE = [
  wordPattern('Part[\\s._]*\\d+', 'giu'),
  wordPattern('[HX][\\s._-]?26[45]', 'giu'),
  wordPattern('(?:(?:8|10|12)-bits?|(?:E-?)?AC-3)', 'giu'),
  // Letters together with digits, as in 1080p, x265, 10bit or Hi10P. One digit can follow a point, as in AAC2.0.
  wordPattern(`(?=${WORD_CHARACTER}*\\p{L})(?=${WORD_CHARACTER}*\\d)${WORD_CHARACTER}+(?:\\.\\d(?!\\d))?`, 'gu'),
  // The channel layouts from 1.0 to 7.1.
  /(?<!\d)[1-7]\.[01](?!\d)/g,
  // The video heights count also without a letter.
  new RegExp(`(?<!${WORD_CHARACTER}|\\.)(?:360|480|540|576|720|1080|1440|2160)${AFTER_WORD}`, 'gu'),
]

// A whole number, a decimal number, or two whole numbers that a hyphen joins.
const NUMBER = new RegExp(
  `(?<!${WORD_CHARACTER}|\\.)(\\d+)(?:\\.(\\d+)|-(\\d+)(?!${WORD_CHARACTER}|\\.))?${AFTER_WORD}`,
  'gu',
)

const MAX_FREE_NUMBER = 1899

export function isVideo(path: string): boolean {
  return VIDEO.test(path)
}

/** Replaces every match with spaces, so that the places of the other characters stay the same. */
function blank(text: string, pattern: RegExp): string {
  return text.replace(pattern, (match) => ' '.repeat(match.length))
}

type ExplicitCodeMatch = { code: NonNullable<FileNameReading['explicitCode']>; index: number; end: number }

function toExplicitCodeMatch(
  match: RegExpExecArray,
  first: SeasonAndEpisodeNumber,
  last: SeasonAndEpisodeNumber,
): ExplicitCodeMatch {
  // A link never mixes a special with an episode of another season, so such a second part is not read.
  const isSpecialWithOtherSeason = first.seasonNumber === 0 && last.seasonNumber > 0
  const isLastAfterFirst = compareBySeasonAndNumber(last, first) > 0 && !isSpecialWithOtherSeason
  return {
    code: { first, last: isLastAfterFirst ? last : first },
    index: match.index,
    end: match.index + match[0].length,
  }
}

function readSeasonEpisodeCode(text: string): ExplicitCodeMatch | null {
  const match = SEASON_EPISODE_CODE.exec(text)
  if (match === null) return null
  const first = { seasonNumber: Number(match[1]), episodeNumber: Number(match[2]) }
  const lastNumberOfChain = match[5]?.match(/\d+/g)?.at(-1)
  return toExplicitCodeMatch(match, first, {
    seasonNumber: Number(match[3] ?? first.seasonNumber),
    episodeNumber: Number(match[4] ?? lastNumberOfChain ?? match[6] ?? first.episodeNumber),
  })
}

function readShortCode(text: string): ExplicitCodeMatch | null {
  const match = SEASON_X_EPISODE_CODE.exec(text) ?? SEASON_DASH_EPISODE_CODE.exec(text)
  if (match === null) return null
  const first = { seasonNumber: Number(match[1]), episodeNumber: Number(match[2]) }
  return toExplicitCodeMatch(match, first, {
    seasonNumber: first.seasonNumber,
    episodeNumber: Number(match[3] ?? first.episodeNumber),
  })
}

function blankSeriesTitles(text: string, seriesTitles: readonly string[]): string {
  const titles = [...seriesTitles].sort((first, second) => second.length - first.length)
  return titles.reduce((result, title) => {
    const words = title.split(/[^\p{L}\p{N}]+/u).filter((word) => word !== '')
    if (words.length === 0) return result
    // Only the first place is removed, because a series whose title is a number also has an episode with that number.
    return blank(result, wordPattern(words.join('[^\\p{L}\\p{N}]*'), 'iu'))
  }, text)
}

type NumberMatch = { index: number; low: number; high: number; isDecimal: boolean }

function readNumbers(text: string): NumberMatch[] {
  return [...text.matchAll(NUMBER)].map((match) => {
    const low = Number(match[1])
    const high = match[3] === undefined ? low : Number(match[3])
    return { index: match.index, low, high: high > low ? high : low, isDecimal: match[2] !== undefined }
  })
}

function isFreeNumber(number: NumberMatch): boolean {
  return !number.isDecimal && number.low >= 1 && number.high <= MAX_FREE_NUMBER
}

/** The number at the place of the episode number: the first one directly after ' - ', or else the last one. */
function findEpisodeNumber(text: string): NumberMatch | undefined {
  const candidates = readNumbers(text).filter((number) => number.isDecimal || isFreeNumber(number))
  return candidates.find((number) => /\s-\s*$/.test(text.slice(0, number.index))) ?? candidates.at(-1)
}

function toSeason(digits: string | undefined): number | null {
  const season = Number(digits ?? 0)
  return season > 0 ? season : null
}

export function readFileName(
  path: string,
  seriesTitles: readonly string[],
  torrentName: string | null = null,
): FileNameReading {
  const folders = path.split('/')
  const name = (folders.pop() ?? '').replace(EXTENSION, '')
  // In a name without a space and without an underscore, the points separate the words.
  // In every other name a point between two digits makes a decimal number.
  const arePointsSeparators = !/[\s_]/.test(name.replace(BRACKET_GROUP, '').trim())

  const versionMatch = VERSION.exec(name)
  const version = versionMatch === null ? null : Number(versionMatch[1] ?? versionMatch[2] ?? versionMatch[3])
  // '09v2' would count as a codec token, so the version suffix is removed first.
  let text = blank(name, VERSION)

  // A code can stand inside brackets, as in '[S02E03]', so it is read before the brackets are removed.
  let explicit = readSeasonEpisodeCode(text)
  text = blank(text, BRACKET_GROUP)

  // An alternate title can hold a season word, as in 'Series Season 2', so the word is read before the titles.
  const seasonWord = ORDINAL_SEASON_WORD.exec(text) ?? SEASON_WORD.exec(text)
  text = blank(blank(text, ORDINAL_SEASON_WORD), SEASON_WORD)
  text = blankSeriesTitles(text, seriesTitles)

  // '16x9' inside brackets and the '3x3' of a title are no codes, so the short forms are read only now.
  explicit ??= readShortCode(text)
  const hasDecimalAfterCode = explicit !== null && !arePointsSeparators && /^\.\d/.test(text.slice(explicit.end))

  text = blank(text, EPISODE_PREFIX)
  const extrasWords = [...text.matchAll(EXTRAS_WORD)].map((match) => ({ index: match.index, text: match[0] }))
  text = [EXTRAS_WORD, ...NUMBER_TOKENS_TO_REMOVE].reduce(blank, text).replaceAll('_', ' ')
  if (arePointsSeparators) text = text.replaceAll('.', ' ')

  const episodeNumber = explicit === null ? findEpisodeNumber(text) : undefined
  const episodePlace = explicit?.index ?? episodeNumber?.index
  const hasWordBeforeEpisode = extrasWords.some((word) => episodePlace === undefined || word.index < episodePlace)
  const isLastWordSample = extrasWords.some(
    (word) => /^sample$/i.test(word.text) && !/[\p{L}\p{N}]/u.test(text.slice(word.index + word.text.length)),
  )

  let extraCause: ExtraCause | null = null
  if (episodeNumber?.isDecimal || hasDecimalAfterCode) extraCause = 'decimalNumber'
  else if (folders.some((folder) => EXTRAS_FOLDER.test(folder))) extraCause = 'folderName'
  else if (hasWordBeforeEpisode || isLastWordSample) extraCause = 'word'

  const bareNumbers: number[] = []
  if (extraCause === null && episodeNumber !== undefined) {
    for (let number = episodeNumber.low; number <= episodeNumber.high; number += 1) bareNumbers.push(number)
  }
  const folderSeasons = folders.map((folder, index) =>
    index === 0 && folder === torrentName ? null : toSeason(SEASON_FOLDER.exec(folder)?.[1]),
  )
  return {
    explicitCode: extraCause === null ? (explicit?.code ?? null) : null,
    bareNumbers,
    wordSeason: toSeason(seasonWord?.[1]),
    folderSeason: folderSeasons.findLast((season) => season !== null) ?? null,
    version,
    extraCause,
  }
}
