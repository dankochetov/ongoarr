import { formatSingleCode } from '../shared/episodes'
import type { Candidate, EpisodeStatus, FollowedSeries, Job, MoveDirection, Source, Strip } from './api'
import { countWholeDays, formatDateTime, formatDayCount, formatRelativeTime, formatSeasonName } from './formats'
import { STATUS_LABELS, WATCHED_LABEL } from './status-labels'

/** The callbacks of the actions on the rows of the sources. Each action has a callback of its own. */
export type SourceCallbacks = {
  onToggleDetails: (key: string) => void
  onPauseToggle: (sourceId: number, isPaused: boolean) => void
  /** Saves the priority of a source and returns whether the service accepted it. */
  onSavePriority: (sourceId: number, priority: number) => Promise<boolean>
  /** Saves the priority of the nyaa source of a series and returns whether the service accepted it. */
  onSaveNyaaPriority: (seriesId: number, priority: number) => Promise<boolean>
  onToggleNyaa: (seriesId: number, isEnabled: boolean) => void
  /** Opens the mapper for a source with the mark 'Mapping needs a check'. */
  onOpenMapper: (sourceId: number) => void
  onCheckSource: (sourceId: number) => void
  onMoveSource: (sourceId: number, direction: MoveDirection) => void
  onCopyLink: (topicUrl: string) => void
  onRemoveSource: (sourceId: number) => void
}

/** The callbacks of the actions on the card of a followed series, besides those of its source rows. */
export type SeriesCallbacks = {
  onFlashEnd: () => void
  /** 'Check now': the check of every topic source of the series that is enabled. */
  onCheckNow: (seriesId: number) => void
  onAddSource: (seriesId: number) => void
  onFindMissing: (seriesId: number, seasonNumber: number) => void
  onFindRelease: (seriesId: number) => void
  onUnfollow: (seriesId: number) => void
  onRetryFailedJob: (job: Job) => void
  /** Opens the detail page of the series. */
  onOpenDetail: (seriesId: number) => void
  /** Opens the preview of a candidate of the series. */
  onPreviewCandidate: (seriesId: number, candidate: Candidate) => void
  /** Sends the dismiss of a candidate and returns whether the service accepted it. */
  onDismissCandidate: (candidateId: number) => Promise<boolean>
}

type StripEpisode = Strip['episodes'][number]

/** The air time as a number, or nothing for an episode without an air date. A text that is no date is no air date. */
function getAirTime(episode: StripEpisode): number | null {
  const airTime = Date.parse(episode.airTime ?? '')
  return Number.isNaN(airTime) ? null : airTime
}

/** An episode without an air date has not aired. */
function hasAired(episode: StripEpisode, now: Date): boolean {
  const airTime = getAirTime(episode)
  return airTime !== null && airTime <= now.getTime()
}

/**
 * The place of the mark in a season strip: the index of the first episode that has not aired.
 * A strip has no mark when that episode is its first cell, and when every episode aired.
 */
export function getMarkIndex(episodes: readonly StripEpisode[], now: Date): number | null {
  const index = episodes.findIndex((episode) => !hasAired(episode, now))
  return index > 0 ? index : null
}

/** The summary of a season for assistive technology, for example 'Season 2: 8 in Sonarr, 1 missing'. */
export function getStripSummary(seasonNumber: number, episodes: readonly StripEpisode[]): string {
  const statuses = Object.keys(STATUS_LABELS) as EpisodeStatus[]
  const counts = statuses.flatMap((status) => {
    const count = episodes.filter((episode) => episode.status === status).length
    const label = STATUS_LABELS[status]
    return count === 0 ? [] : [`${count} ${label[0]!.toLowerCase()}${label.slice(1)}`]
  })
  return `${formatSeasonName(seasonNumber)}: ${counts.join(', ') || 'no episodes'}`
}

export function getEpisodeSourceNote(episode: StripEpisode): string {
  const { status, winnerName, runnerUpName, leadHours, sourcesWith, sourcesTotal } = episode
  if (status === 'missing') return sourcesTotal > 1 ? `${sourcesWith} of ${sourcesTotal} sources have it` : ''
  if (winnerName === null || (status !== 'have' && status !== 'downloading')) return ''
  if (runnerUpName === null || leadHours === null) return `from ${winnerName}`
  return `from ${winnerName}, ${leadHours === 0 ? 'same check as' : `${leadHours} h before`} ${runnerUpName}`
}

/** Joins the parts that are not empty into sentences, for example 'Missing. From rutracker'. */
function joinSentences(parts: string[]): string {
  return parts
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('. ')
}

/** The label of a watched episode, or an empty text for any other episode. */
function getWatchLabel(episode: StripEpisode): string {
  return episode.isWatched === true ? WATCHED_LABEL : ''
}

/** The two lines of the tooltip of an episode cell. The accessible name of the cell has the same text. */
export function getCellTooltip(
  seasonNumber: number,
  episode: StripEpisode,
  now: Date,
): { title: string; body: string } {
  const airTime = getAirTime(episode)
  const airText =
    airTime === null || episode.airTime === null
      ? 'No air date yet'
      : `${airTime <= now.getTime() ? 'Aired' : 'Airs'} ${formatDateTime(episode.airTime, now)}`
  return {
    title: formatSingleCode({ seasonNumber, episodeNumber: episode.number }),
    body: joinSentences([airText, STATUS_LABELS[episode.status], getWatchLabel(episode), getEpisodeSourceNote(episode)]),
  }
}

/** Without a time zone the texts use the time zone of the browser. */
export function getEventTexts(
  seriesTitle: string,
  seasonNumber: number,
  episode: StripEpisode & { airTime: string },
  now: Date,
  timeZone?: string,
) {
  const code = formatSingleCode({ seasonNumber, episodeNumber: episode.number })
  const tooltipTitle = `${seriesTitle} ${code}`
  const tooltipBody = joinSentences([
    formatDateTime(episode.airTime, now, timeZone),
    STATUS_LABELS[episode.status],
    getWatchLabel(episode),
    getEpisodeSourceNote(episode),
  ])
  return { code, tooltipTitle, tooltipBody, ariaLabel: `${tooltipTitle}, ${tooltipBody}` }
}

/** The days of the stalled banner, counted from the time that the state answer reports. */
export function getStalledDays(series: FollowedSeries, now: Date): number | null {
  return series.isStalled && series.stalledSince !== null ? countWholeDays(series.stalledSince, now) : null
}

/** The parts of the meta line of a card: the season names, the number of topic sources and the newest check. */
export function getCardMeta(series: FollowedSeries, now: Date): string[] {
  const seasonNames = series.seasons.map(formatSeasonName).join(', ')
  const sourceCount = series.sources.length === 1 ? '1 topic source' : `${series.sources.length} topic sources`
  const check = series.checkedAt === null ? 'Not checked yet' : `Checked ${formatRelativeTime(series.checkedAt, now)}`
  return [...(seasonNames === '' ? [] : [seasonNames]), sourceCount, check]
}

/** The sourceCount is the number of topic sources. The nyaa source is no topic source. */
export function getSourcesHelperText(sourceCount: number): string {
  if (sourceCount === 0) return 'The series has no topic source. Add a topic to download new episodes automatically.'
  return sourceCount > 1
    ? 'Each new episode downloads from the source that has it first. A tie goes to the source with the higher priority, and then to the source with the higher rank.'
    : 'Add a second topic to get each new episode from the tracker that has it first.'
}

/** A series with sources shows the seasons of its sources. A series with no sources shows its monitored seasons. */
export function getEmptyStripsText(sourceCount: number): string {
  return sourceCount === 0
    ? 'The series has no monitored seasons in Sonarr.'
    : 'No episode of the sources could be mapped to the series yet.'
}

/**
 * The meta line of a source row. The first match wins: disabled, then a failed check, then stalled.
 * A failed check and a stalled source give a warning in place of the change time.
 */
export function getSourceMeta(source: Source, now: Date): { warning: string | null; texts: string[] } {
  if (source.isPaused) return { warning: null, texts: ['Disabled. New episodes from this topic are skipped.'] }
  const check = source.checkedAt === null ? 'Not checked yet' : `Checked ${formatRelativeTime(source.checkedAt, now)}`
  if (source.error !== null) return { warning: 'The last check failed', texts: [check] }
  if (source.isStalled) {
    const days = formatDayCount(countWholeDays(source.changedAt, now))
    return { warning: `No change for ${days}`, texts: [check] }
  }
  if (source.checkedAt === null) return { warning: null, texts: [check] }
  return { warning: null, texts: [check, `Changed ${formatRelativeTime(source.changedAt, now)}`] }
}

/** The stats of a source row. The number of wins counts only among several sources. */
export function getSourceFacts(source: Source, sourceCount: number): { value: string; caption: string }[] {
  const newestCode = source.newestEpisode === null ? 'No episode yet' : formatSingleCode(source.newestEpisode)
  const facts = [{ value: newestCode, caption: 'newest' }]
  if (sourceCount > 1) facts.push({ value: String(source.winCount), caption: source.winCount === 1 ? 'win' : 'wins' })
  return facts
}

/**
 * The place of the nyaa row among the topic sources: after every source with the same or a higher priority and
 * before every source with a lower priority. The sources are in the order of the API.
 */
export function getNyaaIndex(sources: readonly Pick<Source, 'priority'>[], nyaaPriority: number): number {
  const lowerIndex = sources.findIndex((source) => source.priority < nyaaPriority)
  return lowerIndex === -1 ? sources.length : lowerIndex
}

/**
 * The move actions of one topic source, or nothing when no other topic source has its priority. A move swaps
 * the source with its neighbor of the same priority, so the first and the last source of the group cannot go further.
 * The nyaa source never counts.
 */
export function getSourceMoves(
  sources: readonly Pick<Source, 'priority'>[],
  index: number,
): { canMoveUp: boolean; canMoveDown: boolean } | null {
  const { priority } = sources[index]!
  const canMoveUp = sources[index - 1]?.priority === priority
  const canMoveDown = sources[index + 1]?.priority === priority
  return canMoveUp || canMoveDown ? { canMoveUp, canMoveDown } : null
}

/** The key under which the page keeps the open details of a source row. */
export function getSourceDetailsKey(sourceId: number): string {
  return `source-${sourceId}`
}

/** The key under which the page keeps the expanded message of the failed job banner of a job. */
export function getFailedJobKey(jobId: number): string {
  return `failed-job-${jobId}`
}

/** The id of the title of a card. The card list finds the title of another card by it and moves the focus there. */
export function getCardTitleId(seriesId: number): string {
  return `card-title-${seriesId}`
}

/** The id of the name button of a source row. After 'Undo' the page finds the button of the returned row by it. */
export function getSourceNameId(sourceId: number): string {
  return `source-name-${sourceId}`
}

/** The key of an episode cell among the cells of all cards: the id of the series and the code of the episode. */
export function getCellKey(seriesId: number, seasonNumber: number, episodeNumber: number): string {
  return `${seriesId}:${formatSingleCode({ seasonNumber, episodeNumber })}`
}

export function isCellKeyOfSeries(cellKey: string, seriesId: number): boolean {
  return cellKey.startsWith(`${seriesId}:`)
}

/**
 * What a season strip shows for one strip of the state answer at the given time.
 * The last argument tells for the number of an episode whether its cell plays the landing animation.
 */
export function getStripView(
  seasonNumber: number,
  episodes: readonly StripEpisode[],
  now: Date,
  isJustImported: (episodeNumber: number) => boolean = () => false,
) {
  return {
    seasonNumber,
    episodes: episodes.map((episode) => {
      const tooltip = getCellTooltip(seasonNumber, episode, now)
      return {
        number: episode.number,
        status: episode.status,
        isWatched: episode.isWatched,
        isJustImported: isJustImported(episode.number),
        tooltipTitle: tooltip.title,
        tooltipBody: tooltip.body,
      }
    }),
    markIndex: getMarkIndex(episodes, now),
    haveCount: episodes.filter((episode) => episode.status === 'have').length,
    missingCount: episodes.filter((episode) => episode.status === 'missing').length,
    summary: getStripSummary(seasonNumber, episodes),
  }
}
