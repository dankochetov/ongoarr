import { formatSingleCode } from '../shared/episodes'
import { parseMagnetLink } from '../shared/magnet'
import { compareTitles } from '../shared/titles'
import { getTopicKey } from '../shared/topic-key'
import type { FollowedSeries, ListedTorrent, StateAnswer, TorrentListResult } from './api'
import type { IconName } from './components/icons'
import { findSeriesInName } from './dropped-files'
import { formatCodeList, formatSeasonName, formatSize, getSeriesTitle } from './formats'
import type { MapperInput } from './mapper-state'
import { NO_SEASON_REASON, getSearchTitle } from './release-search'
import { getAnswerWithoutHiddenItems } from './removals'
import type { HiddenItems } from './removals'

/** The link row of a magnet link and the loading text of its preview carry this note. */
export const MAGNET_NOTE = 'This can take up to 90 seconds.'

/**
 * The kind of a link. The label stands in the chip of the palette and in the head of the mapper,
 * and the detail is the second line of the link row.
 */
export type LinkKind =
  | { kind: 'jackett' | 'topic' | 'torrent'; label: string; detail: string }
  | { kind: 'magnet'; label: string; detail: string; infoHash: string; name: string | null }
  | { kind: 'incomplete' }

/**
 * Nothing for a text that is no link. A text that starts like an http link or like a magnet link and is no valid
 * link is not complete. An address with white space inside is not valid: the address reader would accept the text
 * after a link as its part.
 */
export function getLinkKind(text: string): LinkKind | null {
  const link = text.trim()
  if (/^magnet:/i.test(link)) {
    const magnet = parseMagnetLink(link)
    if (magnet === null) return { kind: 'incomplete' }
    const nameText = magnet.name === null ? 'The name comes from the swarm.' : `${magnet.name}.`
    return { kind: 'magnet', label: 'Magnet link', detail: `${nameText} ${MAGNET_NOTE}`, ...magnet }
  }
  if (!/^https?:/i.test(link)) return null
  if (!/^https?:\/\/\S+$/i.test(link) || !URL.canParse(link)) return { kind: 'incomplete' }
  const { hostname, pathname } = new URL(link)
  if (pathname.startsWith('/dl/') || hostname.includes('jackett')) {
    return { kind: 'jackett', label: 'Jackett link', detail: hostname }
  }
  const topicKey = getTopicKey(link)
  if (topicKey === null) return { kind: 'torrent', label: 'Torrent link', detail: hostname }
  const [siteName, topicId] = topicKey.split(':')
  return {
    kind: 'topic',
    label: `${siteName} topic`,
    detail: `Topic ${topicId}. It can be followed for new episodes.`,
  }
}

/** The text of the chip of the palette: the kind of a valid link, or nothing. */
export function getChipText(text: string): string | null {
  const linkKind = getLinkKind(text)
  return linkKind === null || linkKind.kind === 'incomplete' ? null : linkKind.label
}

export type PaletteAction =
  | { kind: 'previewLink'; url: string; linkLabel: string }
  | {
      kind: 'previewTorrent'
      input: Extract<MapperInput, { kind: 'magnet' | 'qbittorrent' }>
      /** The info hash and the name help to find the series. A magnet link without a name has an empty name here. */
      infoHash: string
      name: string
    }
  | { kind: 'loadTorrentList' }
  // Opens the release search for one season of a followed series.
  | { kind: 'findRelease'; seriesId: number; seasonNumber: number }
  | { kind: 'chooseFile' }
  | { kind: 'addSeries' }
  | { kind: 'openSettings' }
  | { kind: 'jump'; seriesId: number }

/**
 * The palette of the page. A closed palette keeps its text and its target for the time of its exit animation.
 * The target is the followed series that the palette adds a source to.
 */
export type PaletteState = { isOpen: boolean; query: string; targetSeriesId: number | null }

/** A file that is dropped while the palette is open keeps the target of the palette. */
export function getTargetOfDrop({ isOpen, targetSeriesId }: PaletteState): number | null {
  return isOpen ? targetSeriesId : null
}

/** The bar of the palette that says which followed series gets the new source. */
export type PaletteTarget = { seriesTitle: string; posterUrl: string | null }

export function getPaletteTarget(
  series: FollowedSeries | null,
  getPosterUrl: (seriesId: number) => string,
): PaletteTarget | null {
  if (series === null) return null
  // Sonarr has no poster for a series that it no longer has.
  return {
    seriesTitle: getSeriesTitle(series.title),
    posterUrl: series.title === null ? null : getPosterUrl(series.seriesId),
  }
}

export type PaletteRowData = {
  /** The first row of a group prints this heading. */
  group: string
  label: string
  sub?: string
  /** Nothing for a row that cannot run. */
  action: PaletteAction | null
  // A row has an icon or the poster of a series. A poster without an address shows what a failed image shows.
} & ({ icon: IconName } | { posterUrl: string | null })

/** The torrent list of qBittorrent with the status of its last request. */
export type PaletteTorrents = {
  status: 'notLoaded' | 'loading' | 'loaded' | 'failed'
  /** The list of the last request that succeeded. It stays during a later request, and a failed request drops it. */
  torrents: readonly ListedTorrent[] | null
  /** The error text of the last request when it failed. */
  errorText: string | null
  /** Rises with every request, so that the answer of an older request is dropped. */
  requestNumber: number
}

export const NO_TORRENT_LIST: PaletteTorrents = {
  status: 'notLoaded',
  torrents: null,
  errorText: null,
  requestNumber: 0,
}

export function startTorrentsRequest(list: PaletteTorrents): PaletteTorrents {
  return { ...list, status: 'loading', errorText: null, requestNumber: list.requestNumber + 1 }
}

export function applyTorrentListResult(
  list: PaletteTorrents,
  requestNumber: number,
  result: TorrentListResult,
): PaletteTorrents {
  if (requestNumber !== list.requestNumber) return list
  return 'answer' in result
    ? { ...list, status: 'loaded', torrents: result.answer }
    : { ...list, status: 'failed', torrents: null, errorText: result.errorText }
}

const TORRENT_GROUP = 'Torrents in qBittorrent'

function getAddedTime(torrent: ListedTorrent): number {
  return torrent.addedAt === null ? 0 : Date.parse(torrent.addedAt)
}

/**
 * The rows of the group 'Torrents in qBittorrent' for the typed text in lower case. During the first request
 * the group has one loading row, and after a failed request it has one row that requests the list again.
 */
function buildTorrentRows(text: string, list: PaletteTorrents): PaletteRowData[] {
  if (list.status === 'failed') {
    const sub = `${list.errorText} Select this row to try again.`
    const action = { kind: 'loadTorrentList' } as const
    return [{ group: TORRENT_GROUP, label: 'The torrent list did not load', sub, icon: 'alert', action }]
  }
  if (list.torrents === null) {
    const label = 'Loading the torrents of qBittorrent'
    return list.status === 'loading' ? [{ group: TORRENT_GROUP, label, icon: 'layers', action: null }] : []
  }
  return list.torrents
    .filter((torrent) => [torrent.name, torrent.category].some((value) => value.toLowerCase().includes(text)))
    .toSorted((first, second) => getAddedTime(second) - getAddedTime(first))
    .slice(0, text === '' ? 5 : 8)
    .map(({ infoHash, name, category, size, progress }) => ({
      group: TORRENT_GROUP,
      label: name,
      sub: `${category || 'No category'}, ${formatSize(size)}, ${Math.round(progress * 100)}% downloaded`,
      icon: 'layers',
      action: { kind: 'previewTorrent', input: { kind: 'qbittorrent', infoHash }, infoHash, name },
    }))
}

/**
 * The rows of the group 'Find another release' for the typed text in lower case: one row for each season of
 * a followed series that has missing episodes. The series stand by title, and the seasons of one series keep the
 * order of the strips in the state answer.
 */
function buildReleaseRows(
  text: string,
  followedSeries: readonly FollowedSeries[],
  getPosterUrl: (seriesId: number) => string,
): PaletteRowData[] {
  const seriesByTitle = followedSeries.toSorted((first, second) =>
    compareTitles(getSeriesTitle(first.title), getSeriesTitle(second.title)),
  )
  return seriesByTitle.flatMap(({ seriesId, title, strips }) =>
    strips.flatMap(({ seasonNumber, episodes }) => {
      const missingCodes = episodes
        .filter((episode) => episode.status === 'missing')
        .map((episode) => formatSingleCode({ seasonNumber, episodeNumber: episode.number }))
      const label = getSearchTitle(title, seasonNumber)
      if (missingCodes.length === 0 || !label.toLowerCase().includes(text)) return []
      return {
        group: 'Find another release',
        label,
        sub: `${missingCodes.length} missing: ${formatCodeList(missingCodes)}`,
        posterUrl: title === null ? null : getPosterUrl(seriesId),
        action: { kind: 'findRelease', seriesId, seasonNumber },
      }
    }),
  )
}

/**
 * The row of the group 'Add' that searches the providers for the last season of the target series. A series
 * without a season has nothing to search, and its row cannot run.
 */
function buildProviderSearchRow(text: string, target: FollowedSeries): PaletteRowData[] {
  const label = `Search the providers for ${getSeriesTitle(target.title)}`
  if (!label.toLowerCase().includes(text)) return []
  const seasonNumber = target.strips.at(-1)?.seasonNumber
  if (seasonNumber === undefined) {
    const sub = `No season to search, because ${NO_SEASON_REASON}.`
    return [{ group: 'Add', label, sub, icon: 'search', action: null }]
  }
  const sub = `${formatSeasonName(seasonNumber)}.`
  const action = { kind: 'findRelease', seriesId: target.seriesId, seasonNumber } as const
  return [{ group: 'Add', label, sub, icon: 'search', action }]
}

/** The last row of the palette without a target. It opens the add modal. */
const ADD_SERIES_ROW: PaletteRowData = {
  group: 'Library',
  label: 'Add a series or a movie',
  sub: 'Find a series in Sonarr or a movie in Radarr',
  icon: 'plus',
  action: { kind: 'addSeries' },
}

const SETTINGS_ROW: PaletteRowData = {
  group: 'Pages',
  label: 'Settings',
  icon: 'gear',
  action: { kind: 'openSettings' },
}

/** Words that find a row although its label lacks them. */
const EXTRA_SEARCH_WORDS = new Map<PaletteRowData, string>([[SETTINGS_ROW, 'keys address addresses check interval']])

/**
 * The rows of the palette for the text of its field. A link gives one row alone. Every other text filters
 * the groups, and the group 'Go to' needs a text. With a target series the group 'Add' searches the providers
 * for that series, and the groups 'Find another release' and 'Go to' are left out.
 */
export function buildPaletteRows(
  query: string,
  followedSeries: readonly FollowedSeries[],
  getPosterUrl: (seriesId: number) => string,
  torrentList: PaletteTorrents,
  target: FollowedSeries | null = null,
): PaletteRowData[] {
  const linkKind = getLinkKind(query)
  if (linkKind?.kind === 'incomplete') {
    const label = 'This link is not complete'
    return [{ group: 'Preview', label, sub: 'Paste the whole link.', icon: 'alert', action: null }]
  }
  if (linkKind?.kind === 'magnet') {
    const { detail, infoHash, name } = linkKind
    const input = { kind: 'magnet', url: query.trim() } as const
    const action = { kind: 'previewTorrent', input, infoHash, name: name ?? '' } as const
    return [{ group: 'Preview', label: 'Preview the magnet link', sub: detail, icon: 'magnet', action }]
  }
  if (linkKind !== null) {
    // A proper name keeps its capital letter inside the sentence.
    const label = `Preview the ${linkKind.kind === 'torrent' ? 'torrent link' : linkKind.label}`
    const action = { kind: 'previewLink', url: query.trim(), linkLabel: linkKind.label } as const
    return [{ group: 'Preview', label, sub: linkKind.detail, icon: 'link', action }]
  }

  const text = query.trim().toLowerCase()
  const rows: PaletteRowData[] = target === null ? [] : buildProviderSearchRow(text, target)
  const chooseFileLabel = 'Choose a .torrent file'
  if (chooseFileLabel.toLowerCase().includes(text)) {
    const sub = 'Or drop it anywhere on the page'
    rows.push({ group: 'Add', label: chooseFileLabel, sub, icon: 'file', action: { kind: 'chooseFile' } })
  }
  if (target === null) rows.push(...buildReleaseRows(text, followedSeries, getPosterUrl))
  rows.push(...buildTorrentRows(text, torrentList))
  if (target !== null) return rows
  if (text === '') return [...rows, ADD_SERIES_ROW, SETTINGS_ROW]
  const matches = followedSeries
    .map((series) => ({ series, label: getSeriesTitle(series.title) }))
    .filter(({ label }) => label.toLowerCase().includes(text))
    .toSorted((first, second) => compareTitles(first.label, second.label))
  for (const { series, label } of matches) {
    rows.push({
      group: 'Go to',
      label,
      sub: 'Show the followed series',
      posterUrl: series.title === null ? null : getPosterUrl(series.seriesId),
      action: { kind: 'jump', seriesId: series.seriesId },
    })
  }
  for (const row of [ADD_SERIES_ROW, SETTINGS_ROW]) {
    if (`${row.label} ${EXTRA_SEARCH_WORDS.get(row) ?? ''}`.toLowerCase().includes(text)) rows.push(row)
  }
  return rows
}

/**
 * The index of the next row that can run, in the direction of the step. The search wraps at the ends.
 * Without a selected row it starts before the first row.
 */
export function getNextRowIndex(
  rows: readonly Pick<PaletteRowData, 'action'>[],
  selectedIndex: number | null,
  step: 1 | -1,
): number | null {
  const fromIndex = selectedIndex ?? -1
  for (let distance = 1; distance <= rows.length; distance += 1) {
    const index = (((fromIndex + step * distance) % rows.length) + rows.length) % rows.length
    if (rows[index]!.action !== null) return index
  }
  return null
}

/** A text that names the action of a row. Two rows of one list never run the same action. */
export function getActionText(action: PaletteAction): string {
  return JSON.stringify(action)
}

/**
 * The index of the selected row: the row that runs the action with the kept text, or else the first row that can run.
 * A row is found by its action and not by its place, so it stays selected when the torrent list arrives.
 * The row that requests the torrent list again is selected by default only when no other row can run.
 * Enter after a typed title then runs the row of that title, also when the torrent list failed.
 */
export function findSelectedIndex(
  rows: readonly Pick<PaletteRowData, 'action'>[],
  actionText: string | null,
): number | null {
  const keptIndex = rows.findIndex((row) => row.action !== null && getActionText(row.action) === actionText)
  if (keptIndex !== -1) return keptIndex
  const otherIndex = rows.findIndex((row) => row.action !== null && row.action.kind !== 'loadTorrentList')
  return otherIndex === -1 ? getNextRowIndex(rows, null, 1) : otherIndex
}

/** The id of the followed series that has a source with the topic key of the link. */
export function findSeriesOfTopic(link: string, followedSeries: readonly FollowedSeries[]): number | null {
  const topicKey = getTopicKey(link)
  if (topicKey === null) return null
  const hasTopic = (series: FollowedSeries) =>
    series.sources.some((source) => getTopicKey(source.topicUrl) === topicKey)
  return followedSeries.find(hasTopic)?.seriesId ?? null
}

/** The id of the followed series that has a source with the info hash. Such a torrent belongs to that source. */
export function findSeriesOfInfoHash(infoHash: string, followedSeries: readonly FollowedSeries[]): number | null {
  const hasTorrent = (series: FollowedSeries) => series.sources.some((source) => source.infoHash === infoHash)
  return followedSeries.find(hasTorrent)?.seriesId ?? null
}

/** The id of the followed series that has the source. A source carries its series. */
export function findSeriesOfSource(sourceId: number, followedSeries: readonly FollowedSeries[]): number | null {
  const hasSource = (series: FollowedSeries) => series.sources.some((source) => source.id === sourceId)
  return followedSeries.find(hasSource)?.seriesId ?? null
}

/** What a preview starts from, for the choice of its series. */
export type PreviewSubject =
  | { kind: 'link'; url: string }
  | { kind: 'torrentFile'; name: string }
  | { kind: 'qbittorrent'; infoHash: string; name: string }

/**
 * The id of the series that a preview of a link, of a file or of a torrent in qBittorrent is for, or nothing
 * when the mapper must ask. The target series of the palette decides first, when the page still shows that
 * series. Then come the topic key and the info hash of a source, and last the full title of exactly one series
 * in the name.
 */
export function findSeriesForPreview(
  subject: PreviewSubject,
  targetSeriesId: number | null,
  followedSeries: readonly FollowedSeries[],
  allSeries: readonly { id: number; title: string }[],
): number | null {
  if (followedSeries.some((series) => series.seriesId === targetSeriesId)) return targetSeriesId
  if (subject.kind === 'link') return findSeriesOfTopic(subject.url, followedSeries)
  if (subject.kind === 'torrentFile') return findSeriesInName(subject.name, allSeries)
  return findSeriesOfInfoHash(subject.infoHash, followedSeries) ?? findSeriesInName(subject.name, allSeries)
}

/** The series of a new preview among the cards of the page. A hidden followed series or source is no match. */
export function findSeriesOfNewPreview(
  subject: PreviewSubject,
  targetSeriesId: number | null,
  answer: StateAnswer,
  hiddenItems: HiddenItems,
): number | null {
  const { followedSeries } = getAnswerWithoutHiddenItems(answer, hiddenItems)
  return findSeriesForPreview(subject, targetSeriesId, followedSeries, answer.series)
}
