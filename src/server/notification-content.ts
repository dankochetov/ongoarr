import { formatSingleCode, parseEpisodeCode } from '../shared/episodes'
import type { SeasonAndEpisodeNumber } from '../shared/episodes'
import type { NotificationData } from './notifications'

const MAX_CAPTION_LENGTH = 1024

const NEW_CONTENT_COLOR = '#3ddc97'
const FAILURE_COLOR = '#ff7466'
const STALLED_COLOR = '#ffb547'
const CANDIDATES_COLOR = '#6cb2ff'

/** What the card shows. A missing title leaves the title line out. */
export type CardContent = { color: string; status: string; secondLine: string | null; title: string | null }

/** The caption as plain text. The first line is bold in the HTML form. */
type CaptionContent = { emoji: string; head: string; details: string[] }

type NotificationContent = { card: CardContent; caption: CaptionContent }

export type NotificationFacts = {
  title: string | null
  /** The episodes of the job as the episode list of Sonarr names them, and the episode count of each season. Null when the list could not be read. */
  episodes: { listed: SeasonAndEpisodeNumber[]; seasonTotals: Map<number, number> } | null
}

type SeasonGroup = { season: number; numbers: number[]; total: number | null }

/** A stored code across a season end. The code does not say how many episodes lie between its ends. */
type CodeSpan = { first: SeasonAndEpisodeNumber; last: SeasonAndEpisodeNumber }

// The fonts of the card cover these scripts. Other scripts would draw as empty boxes.
const DRAWABLE_TEXT = /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Common}\p{Script=Inherited}]*$/u

function cutText(text: string, excess: number): string | null {
  if (text.length <= excess + 1) return null
  let cut = text.slice(0, text.length - excess - 1)
  // A cut inside a surrogate pair would leave half of a character.
  if (/[\ud800-\udbff]$/.test(cut)) cut = cut.slice(0, -1)
  return `${cut}…`
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** The numbers 4, 5, 6 and 9 give "4-6, 9". */
function formatNumbers(numbers: readonly number[]): string {
  const runs: string[] = []
  for (let start = 0; start < numbers.length; ) {
    let end = start
    while (numbers[end + 1] === numbers[end]! + 1) end += 1
    runs.push(end === start ? String(numbers[start]) : `${numbers[start]}-${numbers[end]}`)
    start = end + 1
  }
  return runs.join(', ')
}

function isOneRun(numbers: readonly number[]): boolean {
  return numbers.at(-1)! - numbers[0]! + 1 === numbers.length
}

function formatEpisodes(numbers: readonly number[]): string {
  return `${numbers.length === 1 ? 'Episode' : 'Episodes'} ${formatNumbers(numbers)}`
}

function formatSeasons(seasons: readonly number[]): string {
  const regular = seasons.filter((season) => season > 0)
  const parts: string[] = []
  if (seasons.includes(0)) parts.push('Specials')
  if (regular.length > 0) parts.push(`${regular.length === 1 ? 'Season' : 'Seasons'} ${formatNumbers(regular)}`)
  return parts.join(', ')
}

/** The words after "of": "season 17", "seasons 1-2" or "the specials". */
function formatSeasonsAfterOf(seasons: readonly number[]): string {
  const regular = seasons.filter((season) => season > 0)
  const parts: string[] = []
  if (seasons.includes(0)) parts.push('the specials')
  if (regular.length > 0) parts.push(`${regular.length === 1 ? 'season' : 'seasons'} ${formatNumbers(regular)}`)
  return parts.join(' and ')
}

function groupBySeason(episodes: readonly SeasonAndEpisodeNumber[], totals: Map<number, number> | null): SeasonGroup[] {
  const numbersBySeason = new Map<number, Set<number>>()
  for (const { seasonNumber, episodeNumber } of episodes) {
    numbersBySeason.set(seasonNumber, (numbersBySeason.get(seasonNumber) ?? new Set()).add(episodeNumber))
  }
  return [...numbersBySeason]
    .sort(([first], [second]) => first - second)
    .map(([season, numbers]) => ({ season, numbers: [...numbers].sort((first, second) => first - second), total: totals?.get(season) ?? null }))
}

function readCodes(codes: readonly string[]): { groups: SeasonGroup[]; spans: CodeSpan[] } {
  const episodes: SeasonAndEpisodeNumber[] = []
  const spans: CodeSpan[] = []
  for (const code of codes) {
    const parsed = parseEpisodeCode(code)
    if (parsed === null) continue
    const { first, last } = parsed
    if (first.seasonNumber !== last.seasonNumber) {
      spans.push({ first, last })
      continue
    }
    for (let episodeNumber = first.episodeNumber; episodeNumber <= last.episodeNumber; episodeNumber += 1) {
      episodes.push({ seasonNumber: first.seasonNumber, episodeNumber })
    }
  }
  return { groups: groupBySeason(episodes, null), spans }
}

function countEpisodes(groups: readonly SeasonGroup[]): number {
  return groups.reduce((sum, group) => sum + group.numbers.length, 0)
}

function describeSpan({ first, last }: CodeSpan, isShort: boolean): string {
  if (isShort) return `${formatSingleCode(first)} to ${formatSingleCode(last)}`
  const place = (end: SeasonAndEpisodeNumber) => `episode ${end.episodeNumber} of ${formatSeasonsAfterOf([end.seasonNumber])}`
  return `episodes from ${place(first)} to ${place(last)}`
}

/**
 * "Episodes 51-52, season 17" or, with " of " as the joint, "Episodes 51-52 of season 17". A code across a season end
 * names its two ends, because it has no episode count. Null when no episode is known.
 */
function locate(groups: readonly SeasonGroup[], spans: readonly CodeSpan[], joint: ', ' | ' of ', isShort = false): string | null {
  const parts: string[] = []
  const [only] = groups
  if (only !== undefined) {
    const seasons = groups.map((group) => group.season)
    const place = joint === ' of ' ? formatSeasonsAfterOf(seasons) : formatSeasons(seasons).toLowerCase()
    parts.push(`${groups.length === 1 ? formatEpisodes(only.numbers) : `${countEpisodes(groups)} episodes`}${joint}${place}`)
  }
  for (const span of spans) parts.push(describeSpan(span, isShort))
  const text = parts.join(' and ')
  return text === '' ? null : `${text.charAt(0).toUpperCase()}${text.slice(1)}`
}

function formatTotal(group: SeasonGroup): string {
  return group.total === null ? '' : ` of ${group.total}`
}

function formatSeasonName(season: number): string {
  return season === 0 ? 'Specials' : `Season ${season}`
}

type NewSeriesContent = { status: string; secondLine: string | null; label: string; details: string[] }

function buildNewSeriesContent(groups: readonly SeasonGroup[], spans: readonly CodeSpan[], isCollapsed: boolean): NewSeriesContent {
  const [only] = groups
  if (spans.length > 0) {
    return { status: 'Episodes', secondLine: locate(groups, spans, ', ', true), label: 'New episodes', details: [locate(groups, spans, ' of ')!] }
  }
  if (only === undefined) return { status: 'Imported', secondLine: null, label: 'New content', details: [] }
  const count = countEpisodes(groups)
  const label = count === 1 ? 'New episode' : 'New episodes'
  const secondLine = formatSeasons(groups.map((group) => group.season))
  if (groups.length > 1) {
    const details = isCollapsed
      ? [`${count} episodes in ${groups.length} seasons`]
      : groups.map((group) => `• ${formatSeasonName(group.season)}: ${formatEpisodes(group.numbers)}${formatTotal(group)}`)
    return { status: `${count} episodes`, secondLine, label, details }
  }
  const status = isOneRun(only.numbers) ? formatEpisodes(only.numbers) : `${count} episodes`
  return { status, secondLine, label, details: [`${formatEpisodes(only.numbers)}${formatTotal(only)} · ${formatSeasonName(only.season)}`] }
}

type CuttableFields = { reason: string | null; title: string | null; isCollapsed: boolean }

function compose(notification: NotificationData, facts: NotificationFacts, fields: CuttableFields): NotificationContent {
  const isMovie = notification.item.kind === 'movie'
  const withTitle = (label: string) => (fields.title === null || fields.title === '' ? label : `${label}: ${fields.title}`)
  const hasCardTitle = facts.title !== null && facts.title !== '' && DRAWABLE_TEXT.test(facts.title)
  const cardTitle = hasCardTitle ? facts.title : null
  const card = (color: string, status: string, secondLine: string | null): CardContent => ({ color, status, secondLine, title: cardTitle })

  if (notification.kind === 'newContent') {
    const details: string[] = []
    let content: NotificationContent
    if (isMovie) {
      content = { card: card(NEW_CONTENT_COLOR, 'Imported', null), caption: { emoji: '🎬', head: withTitle('Release'), details } }
    } else {
      const episodes = facts.episodes?.listed.length ? facts.episodes : null
      const read = episodes === null ? readCodes(notification.codes) : { groups: groupBySeason(episodes.listed, episodes.seasonTotals), spans: [] }
      const built = buildNewSeriesContent(read.groups, read.spans, fields.isCollapsed)
      details.push(...built.details)
      content = { card: card(NEW_CONTENT_COLOR, built.status, built.secondLine), caption: { emoji: '📺', head: withTitle(built.label), details } }
    }
    if (notification.isReplacement) details.push('The file was replaced.')
    return content
  }

  if (notification.kind === 'failedJobs') {
    const step = notification.failedStep
    const { groups, spans } = isMovie ? { groups: [], spans: [] } : readCodes(notification.codes)
    const where = locate(groups, spans, ', ', true)
    const sentence = `The ${step} failed${fields.reason === null ? '.' : `: ${fields.reason}`}`
    const affected = locate(groups, spans, ', ')
    return {
      card: card(FAILURE_COLOR, `${step.charAt(0).toUpperCase()}${step.slice(1)} failed`, where),
      caption: { emoji: '❌', head: withTitle('Failed job'), details: affected === null ? [sentence] : [sentence, `Affected: ${affected}`] },
    }
  }

  if (notification.kind === 'stalledSeries') {
    const { groups, spans } = readCodes(notification.codes)
    const missing = locate(groups, spans, ' of ')
    const isPlural = spans.length > 0 || countEpisodes(groups) > 1
    const reason = notification.hasSources ? 'no source changed in that time.' : 'the series has no sources.'
    const aired = isPlural ? 'At least one of them' : 'It'
    const first = missing === null ? 'An episode is missing.' : `${missing} ${isPlural ? 'are' : 'is'} missing.`
    return {
      card: card(STALLED_COLOR, 'Stalled', locate(groups, spans, ', ', true)),
      caption: { emoji: '⚠️', head: withTitle('Stalled series'), details: [`${first} ${aired} aired more than three days ago, and ${reason}`] },
    }
  }

  const { count } = notification
  return {
    card: card(CANDIDATES_COLOR, `${count} ${count === 1 ? 'candidate' : 'candidates'}`, null),
    caption: {
      emoji: '🔎',
      head: withTitle('New candidates'),
      details: [`${count} new ${count === 1 ? 'candidate' : 'candidates'}. Pick ${count === 1 ? 'it' : 'one'} on the page.`],
    },
  }
}

/** The text of the caption after Telegram parsed its tags and entities. The limit of Telegram counts this text. */
function getCaptionText({ emoji, head, details }: CaptionContent): string {
  return `${emoji} ${head}${details.length === 0 ? '' : `\n\n${details.join('\n')}`}`
}

/**
 * The content of one notification. A caption above the limit loses the end of the failure text first, then the
 * title, then the lines of the seasons, which become one line. The cuts happen on the raw text, before the escape for
 * HTML. The reserved length is room for a line that the caller adds below the caption.
 */
export function buildNotificationContent(notification: NotificationData, facts: NotificationFacts, reservedLength = 0): NotificationContent {
  const fields: CuttableFields = { reason: notification.kind === 'failedJobs' ? notification.failureText : null, title: facts.title, isCollapsed: false }
  const getExcess = () => getCaptionText(compose(notification, facts, fields).caption).length + reservedLength - MAX_CAPTION_LENGTH
  for (const key of ['reason', 'title'] as const) {
    const value = fields[key]
    if (value !== null && getExcess() > 0) fields[key] = cutText(value, getExcess())
  }
  if (getExcess() > 0) fields.isCollapsed = true
  return compose(notification, facts, fields)
}

export function buildCaptionHtml({ emoji, head, details }: CaptionContent): string {
  return `${emoji} <b>${escapeHtml(head)}</b>${details.length === 0 ? '' : `\n\n${details.map(escapeHtml).join('\n')}`}`
}

/** The text message for the case that the card cannot be sent. */
export function buildPlainText(caption: CaptionContent, link: string | null): string {
  return link === null ? getCaptionText(caption) : `${getCaptionText(caption)}\n${link}`
}
