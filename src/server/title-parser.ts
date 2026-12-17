import { parseTorrentTitle } from '@viren070/parse-torrent-title'

export type Tracker = 'rutracker' | 'kinozal' | 'nyaa'

export type NumberRange = { first: number; last: number }

/**
 * What one release title says. An unknown fact is null or an empty list.
 * For the tag lists, only null is unknown. An empty tag list means that the title has no tag of that kind.
 */
export type TitleFacts = {
  /** The names of the release. A title that joins names with ' / ' gives each name. */
  titles: string[]
  /** One year gives a range with the same first and last year. */
  years: NumberRange | null
  /** The seasons that a season mark states, such as S02, 'Season 2', '3 сезон' or 'Сезон: 3'. */
  seasons: number[]
  /** The N of the rutracker mark (ТВ-N). The tracker counts these seasons itself. */
  tvSeasons: number[]
  /** The M of the rutracker mark (ТВ-N, часть M). */
  part: number | null
  episodes: NumberRange | null
  /** The episode count of the season. A total such as XX, ?, 1000+ or >45 is unknown. */
  total: number | null
  /** The height of the picture in lines, such as 1080. */
  resolution: number | null
  ripKind: string | null
  /** Null if the title has no audio or subtitle tag, or if the end of the title is cut. */
  audioTags: string[] | null
  /** Null if the title has no audio or subtitle tag, or if the end of the title is cut. */
  subtitleTags: string[] | null
  /** The release group of a nyaa title. Rutracker and kinozal titles carry no group. */
  group: string | null
  editionWords: string[]
  /** True if the title names a full disc, such as 'Blu-ray disc', BDMV, DVD9 or ISO. */
  isDiscImage: boolean
  /** True if the title has the word RAW or Raws. The letter case must match. */
  hasRawWord: boolean
}

type SeasonFacts = Pick<TitleFacts, 'seasons' | 'tvSeasons' | 'part' | 'episodes' | 'total'>
type TagFacts = Pick<TitleFacts, 'audioTags' | 'subtitleTags'>

const NO_TAGS: TagFacts = { audioTags: null, subtitleTags: null }

// The forum feed adds the mark at the start of a title and the size at its end.
const UPDATED_MARK = /\[Обновлено\]\s*/giu
const FEED_SIZE = /\s*\[\d+(?:\.\d+)?\s*[KMGT]B\]\s*$/
const ENTITIES: Record<string, string> = { '&quot;': '"', '&#039;': "'", '&#39;': "'", '&amp;': '&', '&lt;': '<', '&gt;': '>' }

const YEAR = /(?:19|20)\d\d/g
const YEAR_ITEM = /^(?:19|20)\d\d(?:\s*-\s*(?:19|20)\d\d)?(?:\s*\((?:19|20)\d\d\))?$/
const YEAR_PIECE = /^(?:19|20)\d\d(?:\s*-\s*(?:19|20)\d\d)?$/

// [01-08 из 12], [12 из 12], [серия 10 из 24], [39+2 из 39+2] and the forms without 'из' that the indexer writes: [1-100 XX], [148 >148].
const PROGRESS =
  /\[\s*(серия\s+)?(\d{1,4})(?:\s*-\s*(\d{1,4}))?((?:\s*\+\s*\d{1,4})*)\s+(?:из\s+)?(XX|ХХ|\?{1,2}|>\s*\d{1,4}|\d{1,4}\+|\d{1,4}(?:\s*\+\s*\d{1,4})*)\s*\]/giu
// [1], [01-04]: a count or a range without a total, as in '[OVA] [1] [RUS(int), JAP, Sub]'.
// The bracket must follow a space or another bracket, because in 'ep01-10[29]' a bracket right after the range holds the total.
const EPISODE_COUNT = /(?<=^|[\s\]])\[\s*(\d{1,3})(?:\s*-\s*(\d{1,3}))?\s*\]/u
// S2E1-4 of 10, S1-3E1-49, S1E88. The indexer of rutracker and kinozal writes this code into their titles.
const INDEXER_CODE = /(?<![\p{L}\p{N}])S(\d{1,2})(?:-S?(\d{1,2}))?E(\d{1,4})(?:-E?(\d{1,4}))?(?:\s+of\s+([^\s\]]+))?/u
const TV_MARK = /\((?:ТВ|TV)-(\d{1,2}(?:\s*,\s*\d{1,2})*)(?:\s*,\s*часть\s+(\d{1,2}))?\)/iu
const SERIES_SECTION_SEASON = /Сезон:\s*(\d{1,2})(?:\s*-\s*(\d{1,2}))?/u
const SERIES_SECTION_EPISODES = /Серии:\s*(\d{1,4})(?:\s*-\s*(\d{1,4}))?\s+из\s+([^\s/[]+)/u
const KINOZAL_SEASON = /\((\d{1,2})(?:\s*-\s*(\d{1,2}))?\s+сезон[а-я]*/iu
const KINOZAL_EPISODES = /(\d{1,4})(?:\s*-\s*(\d{1,4}))?\s+сери[а-я]*(?:\s+из\s+([^\s)]+))?/iu

const LANGUAGE_CODES = new Set(['RUS', 'ENG', 'JAP', 'JPN', 'CHI', 'KOR', 'UKR', 'KAZ', 'GER', 'FRE', 'ITA', 'SPA'])
const LANGUAGE_TOKEN = /^(?:([A-Z]{3})(?:\s*\([a-z/]+\))?|Sub(?:\s*\([^)]*\))?)$/
const HARDSUB = /^(?:русский\s+)?(?:полу)?хардсаб$/iu
// A count can stand before a voice kind without a space, such as '2xMVO'.
const VOICE_TOKEN = /(?:\b|\d\s*[xх])(?:Dub|MVO|DVO|AVO|VO|Original)\b/
const TAG_WORDS = ['SUB', 'DUB', 'MVO', 'DVO', 'AVO', 'VO', 'ORIGINAL', ...LANGUAGE_CODES]
const KINOZAL_SUBTITLE_CODES = new Set(['СТ'])
const KINOZAL_AUDIO_CODES = new Set(['БП', 'НК', 'РУ', 'ЛО', 'ЛД', 'ЛМ', 'ПО', 'ПД', 'ПМ', 'ДБ', 'АП'])
// A count can stand before the voice kind, as in '4 x MVO'.
const REWRITTEN_KINOZAL_VOICE = /^(?:\d+\s*[xх]\s*)?(?:DUB|MVO|DVO|AVO|VO)\b/

const TITLE_MARKS = [
  /\s*\((?:ТВ|TV|ОВА|OVA|ONA)(?:-[^)]*)?\)/giu,
  /\s*\((?:фильм|спешл)[^)]*\)/giu,
  /\s*\([^)]*(?:сезон|сери)[^)]*\)/giu,
  /\s*\((?:19|20)\d\d\)/g,
]
const CYRILLIC = /\p{Script=Cyrillic}/u
// The names of the directors can hold ' / ', as in '(Энди Вачовски / Andy Wachowski)'.
const NAME_SEPARATOR = / \/ (?![^()]*\))/
// A rutracker title can end its last name with the names of the directors in Russian.
const TRAILING_CYRILLIC_PARENTHESES = /\s*\([^)]*\p{Script=Cyrillic}[^)]*\)$/u
// A name can be a number, such as 2012 or 86.
const NO_NAME_PIECE = /^(?:(?!\d+$)[^\p{L}]*|[XХ]+|S\d.*|Сезон:.*|Серии:.*)$/u

// Rutracker writes 'Blu-ray disc' for a full disc and 'Blu-ray' alone for other rips.
const DISC_IMAGE = /\b(?:[Bb]lu-?[Rr]ay\s+[Dd]isc|BDMV|DVD-?[59]|BD(?:25|50|66|100)|BR-?DISK|ISO)\b/
// 'Erai-raws' is a group of subtitled releases, so the lower-case 'raws' does not count.
const RAW_WORD = /\b(?:RAW|Raws)\b/
const COLOR_VERSION = /\bcolou?r[ ._-]?ver(?:sion)?\b/i
const LEADING_GROUP = /^\[([^\]]+)\]/
const NYAA_YEAR_GROUP = /\((?:19|20)\d\d\b[^)]*\)/
const NYAA_BATCH = /\s-\s(\d{1,4})\s*[-~]\s*(\d{1,4})(?=\s|\[|\(|$)/
// The base parser reads 'S01-S03' but not 'S01>S03'.
const NYAA_SEASON_SPAN = /(?<![\p{L}\p{N}])(S\d{1,2})\s*>\s*(S\d{1,2})/gu
// The base parser reads ' - 02' but not 'EP1157' or 'Ep_02'.
const NYAA_EPISODE_MARK = /(?<![\p{L}\p{N}])EP[ ._]?(\d{1,4})(?![\p{L}\p{N}])/giu
// The base parser reads the chroma subsampling '4:2:0' as episode 4.
const CHROMA_SUBSAMPLING = /\b4:[24]:[024]\b/g

export function parseTitle(rawTitle: string, tracker: Tracker): TitleFacts {
  const { text: cutText, isCut } = removeCutEnd(cleanTitle(rawTitle))
  const text = tracker === 'nyaa' ? rewriteNyaaMarks(cutText) : cutText
  const base = parseTorrentTitle(text)
  const common = {
    resolution: readResolution(base.resolution),
    ripKind: base.quality ?? null,
    editionWords: [...(base.editions ?? []), ...(COLOR_VERSION.test(text) ? ['COLOR.VER'] : [])],
    isDiscImage: DISC_IMAGE.test(text),
    hasRawWord: RAW_WORD.test(text),
  }
  if (tracker === 'nyaa') {
    // The base parser reads '(1999 + 2011 + Movies)' as episode 1999.
    const yearsInTitle = new Set((text.match(YEAR) ?? []).map(Number))
    // With a leading '[Group]', the base parser gives an empty name for a title with a station such as '(BS8 TV 1080p)'.
    const name = base.title || parseTorrentTitle(text.replace(LEADING_GROUP, '')).title
    const yearGroup = readYears(NYAA_YEAR_GROUP.exec(text)?.[0])
    const episodes = rangeOf((base.episodes ?? []).filter((episode) => !yearsInTitle.has(episode)))
    // The base parser reads the batch 'S2 - 01-12' as episode 1.
    const batch = NYAA_BATCH.exec(text)
    const isBatch = batch && !yearsInTitle.has(Number(batch[1])) && (!episodes || episodes.first === episodes.last)
    return {
      titles: splitNames(name),
      years: yearGroup && yearGroup.first !== yearGroup.last ? yearGroup : readYears(base.year),
      seasons: base.seasons ?? [],
      tvSeasons: [],
      part: null,
      episodes: isBatch ? { first: Number(batch[1]), last: Number(batch[2]) } : episodes,
      total: null,
      ...NO_TAGS,
      // The base parser takes a word after the last hyphen, such as 'tan' of 'Kashin-tan', before the leading '[Group]'.
      group: LEADING_GROUP.exec(text)?.[1]?.trim() || base.group?.trim() || null,
      ...common,
    }
  }
  const pieces = text.split(' / ')
  // A movie such as '2012 / 2012 / 2009 / ДБ / BDRip' has a name that looks like a year.
  const yearIndex = pieces.findLastIndex((piece) => YEAR_PIECE.test(piece.trim()))
  if (tracker === 'kinozal' && yearIndex > 0) {
    return {
      titles: cleanNames(pieces.slice(0, yearIndex)),
      years: readYears(pieces[yearIndex]),
      ...readKinozalSeason(pieces[0]!),
      ...readKinozalTags(pieces[yearIndex + 1]),
      group: null,
      ...common,
    }
  }
  if (tracker === 'kinozal') {
    return {
      titles: splitNames(base.title),
      years: readYears(base.year),
      ...readSeasonCodes(text),
      ...readRewrittenKinozalTags(text),
      group: null,
      ...common,
    }
  }
  const bracketStart = text.indexOf('[')
  const head = bracketStart < 0 ? text : text.slice(0, bracketStart)
  const yearBracket = findYearBracket(text)
  return {
    titles: bracketStart === 0 ? splitNames(base.title) : cleanNames(head.split(NAME_SEPARATOR)),
    years: yearBracket?.years ?? null,
    ...readSeasonCodes(text),
    ...(isCut ? NO_TAGS : readRutrackerTags(text, yearBracket?.end ?? text.length)),
    group: null,
    ...common,
  }
}

function rewriteNyaaMarks(title: string): string {
  return title.replace(NYAA_SEASON_SPAN, '$1-$2').replace(NYAA_EPISODE_MARK, ' - $1 ').replace(CHROMA_SUBSAMPLING, '')
}

function cleanTitle(title: string): string {
  return title
    .replace(/&(?:quot|#0?39|amp|lt|gt);/g, (entity) => ENTITIES[entity] ?? entity)
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(UPDATED_MARK, '')
    .replace(FEED_SIZE, '')
    .trim()
}

// A cut title can end inside a bracket, after the '&' that joins two tag groups, or inside a multibyte letter.
function removeCutEnd(title: string): { text: string; isCut: boolean } {
  let text = title.replace(/�+$/, '')
  for (;;) {
    const openSquare = text.lastIndexOf('[')
    const openRound = text.lastIndexOf('(')
    const cutAt = Math.max(
      openSquare > text.lastIndexOf(']') ? openSquare : -1,
      openRound > text.lastIndexOf(')') ? openRound : -1,
    )
    if (cutAt < 0) break
    text = text.slice(0, cutAt)
  }
  text = text.replace(/[\s&/+,]+$/, (end) => (/[&/+,]/.test(end) ? '' : end))
  const isCut = text !== title
  return { text: text.trim(), isCut }
}

function readSeasonCodes(text: string): SeasonFacts {
  const facts: SeasonFacts = { seasons: [], tvSeasons: [], part: null, episodes: null, total: null }
  const tvMark = TV_MARK.exec(text)
  if (tvMark) {
    facts.tvSeasons = tvMark[1]!.split(',').map(Number)
    facts.part = tvMark[2] ? Number(tvMark[2]) : null
  }
  const code = INDEXER_CODE.exec(text)
  if (code) {
    facts.seasons = seasonList(code[1]!, code[2])
    facts.episodes = { first: Number(code[3]), last: Number(code[4] ?? code[3]) }
    facts.total = code[5] ? readTotal(code[5]) : null
    return facts
  }
  const sectionSeason = SERIES_SECTION_SEASON.exec(text)
  if (sectionSeason) facts.seasons = seasonList(sectionSeason[1]!, sectionSeason[2])
  const sectionEpisodes = SERIES_SECTION_EPISODES.exec(text)
  if (sectionEpisodes) {
    facts.episodes = { first: Number(sectionEpisodes[1]), last: Number(sectionEpisodes[2] ?? sectionEpisodes[1]) }
    facts.total = readTotal(sectionEpisodes[3]!)
    return facts
  }
  // The second progress tag of 'JAP+Sub] & [1-3 из 4] [RUS(int)]' counts the episodes of one track, so the union is the release.
  for (const progress of text.matchAll(PROGRESS)) {
    const [, singleEpisodeWord, start, end, moreSummands, totalText] = progress
    const summands = [start, ...moreSummands!.split('+').slice(1)].map(Number)
    // Under the mark (ТВ-1,2), '[26+26 из 26+26]' counts the episodes of each season.
    // Under '[TV+Special]', '[39+2 из 39+2]' adds the specials to the episodes.
    const isSeasonSum = !end && summands.length > 1 && summands.length === facts.tvSeasons.length
    const episodes = singleEpisodeWord
      ? { first: Number(start), last: Number(start) }
      : end
        ? { first: Number(start), last: Number(end) }
        : { first: 1, last: isSeasonSum ? sum(summands) : Number(start) }
    facts.episodes = facts.episodes
      ? { first: Math.min(facts.episodes.first, episodes.first), last: Math.max(facts.episodes.last, episodes.last) }
      : episodes
    facts.total ??= readTotal(totalText!, isSeasonSum)
  }
  const count = facts.episodes ? null : EPISODE_COUNT.exec(text)
  if (count) facts.episodes = { first: count[2] ? Number(count[1]) : 1, last: Number(count[2] ?? count[1]) }
  return facts
}

function readKinozalSeason(firstPiece: string): SeasonFacts {
  const season = KINOZAL_SEASON.exec(firstPiece)
  const episodes = KINOZAL_EPISODES.exec(firstPiece)
  return {
    seasons: season ? seasonList(season[1]!, season[2]) : [],
    tvSeasons: [],
    part: null,
    // A kinozal topic collects the episodes, so '(104 серия)' holds the episodes up to 104.
    episodes: episodes ? { first: episodes[2] ? Number(episodes[1]) : 1, last: Number(episodes[2] ?? episodes[1]) } : null,
    total: episodes?.[3] ? readTotal(episodes[3]) : null,
  }
}

function readTotal(text: string, isSeasonSum = false): number | null {
  if (!/^\(?\d+(?:\s*\+\s*\d+)*\)?$/.test(text.trim())) return null
  const summands = text.match(/\d+/g)!.map(Number)
  return isSeasonSum ? sum(summands) : summands[0]!
}

function sum(numbers: number[]): number {
  return numbers.reduce((total, number) => total + number, 0)
}

function seasonList(first: string, last: string | undefined): number[] {
  const seasons: number[] = []
  for (let season = Number(first); season <= Number(last ?? first); season++) seasons.push(season)
  return seasons
}

function rangeOf(numbers: number[]): NumberRange | null {
  return numbers.length ? { first: Math.min(...numbers), last: Math.max(...numbers) } : null
}

function readYears(text: string | undefined): NumberRange | null {
  return rangeOf((text?.match(YEAR) ?? []).map(Number))
}

// The year tag of a rutracker title is the first bracket that starts with a year: [2026, фэнтези, WEB-DL], [2018, 2019, ...], [2025 (2024), ...].
function findYearBracket(text: string): { years: NumberRange; end: number } | null {
  for (const bracket of text.matchAll(/\[([^\]]*)\]/g)) {
    const years: number[] = []
    for (const item of bracket[1]!.split(',')) {
      if (!YEAR_ITEM.test(item.trim())) break
      years.push(...(item.match(YEAR) ?? []).map(Number))
    }
    const range = rangeOf(years)
    if (range) return { years: range, end: bracket.index + bracket[0].length }
  }
  return null
}

function readRutrackerTags(text: string, yearBracketEnd: number): TagFacts {
  const audioTags: string[] = []
  const subtitleTags: string[] = []
  for (const bracket of text.slice(0, yearBracketEnd).matchAll(/\[([^\]]*)\]/g)) {
    const content = bracket[1]!.trim()
    if (HARDSUB.test(content)) {
      subtitleTags.push(content)
      continue
    }
    const tokens = splitTopLevel(content)
    const isTagBracket =
      tokens.every((token) => LANGUAGE_TOKEN.test(token)) &&
      tokens.some((token) => token.startsWith('Sub') || LANGUAGE_CODES.has(LANGUAGE_TOKEN.exec(token)?.[1] ?? ''))
    if (!isTagBracket) continue
    for (const token of tokens) (token.startsWith('Sub') ? subtitleTags : audioTags).push(token)
  }
  // The series and movie sections write the tags as free text after the year tag, such as 'Dub + MVO + Sub (Rus, Eng)'.
  const freeText = text.slice(yearBracketEnd).replace(/\[[^\]]*\]/g, ' ')
  // A cut inside the last word leaves a part of a tag word, such as 'Su' of 'Sub' or 'Origi' of 'Original'.
  const lastWord = freeText.trim().split(/\s+/).at(-1)!.toUpperCase()
  if (lastWord && !TAG_WORDS.includes(lastWord) && TAG_WORDS.some((word) => word.startsWith(lastWord))) return NO_TAGS
  let isAfterSubtitleTag = false
  for (const token of splitTopLevel(freeText)) {
    // A comma list after Sub, such as 'Sub Eng, Rus', splits into a Sub token and bare language tokens.
    if (isAfterSubtitleTag && LANGUAGE_CODES.has(token.toUpperCase())) {
      subtitleTags.push(`${subtitleTags.pop()!}, ${token}`)
      continue
    }
    isAfterSubtitleTag = /^Sub\b/.test(token)
    if (isAfterSubtitleTag) subtitleTags.push(token)
    else if (VOICE_TOKEN.test(token)) audioTags.push(token)
  }
  return audioTags.length || subtitleTags.length ? { audioTags, subtitleTags } : NO_TAGS
}

function readKinozalTags(piece: string | undefined): TagFacts {
  const audioTags: string[] = []
  const subtitleTags: string[] = []
  for (const token of splitTopLevel(piece ?? '')) {
    const code = token.split(/\s/)[0]!
    if (KINOZAL_SUBTITLE_CODES.has(code)) subtitleTags.push(token)
    else if (KINOZAL_AUDIO_CODES.has(code)) audioTags.push(token)
  }
  return audioTags.length || subtitleTags.length ? { audioTags, subtitleTags } : NO_TAGS
}

/**
 * Jackett writes the kinozal tags in English: 'ДБ' becomes 'DUB', 'ПМ' becomes 'MVO', 'СТ' becomes 'Sub'. It also
 * removes the ' / ' between the pieces, so the tags are the tokens after the last year.
 */
function readRewrittenKinozalTags(text: string): TagFacts {
  const lastYear = [...text.matchAll(YEAR)].at(-1)
  if (lastYear === undefined) return NO_TAGS
  const audioTags: string[] = []
  const subtitleTags: string[] = []
  for (const token of splitTopLevel(text.slice(lastYear.index + lastYear[0].length))) {
    const voice = REWRITTEN_KINOZAL_VOICE.exec(token)
    if (voice) audioTags.push(voice[0])
    else if (/^Sub\b/.test(token)) subtitleTags.push('Sub')
  }
  return audioTags.length || subtitleTags.length ? { audioTags, subtitleTags } : NO_TAGS
}

// Splits at a comma or a plus sign outside parentheses, so that 'Sub (Rus, Eng)' stays one token.
function splitTopLevel(text: string): string[] {
  const tokens: string[] = []
  let depth = 0
  let current = ''
  for (const character of text) {
    if (character === '(') depth++
    if (character === ')') depth = Math.max(0, depth - 1)
    if (depth === 0 && (character === ',' || character === '+')) {
      tokens.push(current)
      current = ''
    } else current += character
  }
  tokens.push(current)
  return tokens.map((token) => token.trim()).filter(Boolean)
}

function splitNames(title: string | undefined): string[] {
  return cleanNames((title ?? '').split(NAME_SEPARATOR))
}

function cleanNames(pieces: string[]): string[] {
  return pieces
    .map((piece, index) => {
      let name = piece.trim()
      for (const mark of TITLE_MARKS) name = name.replace(mark, '')
      const withoutParentheses = name.replace(TRAILING_CYRILLIC_PARENTHESES, '')
      if (index === pieces.length - 1 && !CYRILLIC.test(withoutParentheses)) name = withoutParentheses
      return name.replace(/\s+/g, ' ').trim()
    })
    .filter((name) => !NO_NAME_PIECE.test(name))
}

function readResolution(resolution: string | undefined): number | null {
  if (!resolution) return null
  const lines = /^(\d{3,4})[pi]$/i.exec(resolution)
  if (lines) return Number(lines[1])
  return { '4k': 2160, '8k': 4320 }[resolution.toLowerCase()] ?? null
}
