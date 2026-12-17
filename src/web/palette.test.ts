import { expect, test } from 'bun:test'
import type { FollowedSeries } from './api'
import {
  NO_TORRENT_LIST,
  applyTorrentListResult,
  buildPaletteRows,
  findSelectedIndex,
  findSeriesForPreview,
  findSeriesOfNewPreview,
  findSeriesOfInfoHash,
  findSeriesOfSource,
  findSeriesOfTopic,
  getActionText,
  getLinkKind,
  getChipText,
  getNextRowIndex,
  getPaletteTarget,
  getTargetOfDrop,
  startTorrentsRequest,
} from './palette'
import type { PaletteRowData, PaletteTorrents } from './palette'
import {
  STATE_ANSWER,
  atLocalTime,
  createFollowedSeries,
  createListedTorrent,
  createSource,
  createStrip,
} from './stories/state-fixture'

const JACKETT_LINK = 'http://jackett:9117/dl/exampletracker/?jackett_apikey=invented-jackett-key&path=aW52ZW50ZWQ&file=x'
const TOPIC_LINK = 'https://rutracker.org/forum/viewtopic.php?t=6877836'
const TORRENT_LINK = 'https://files.example/torrents/moonlit-harbor.torrent'
const INFO_HASH = '6df940d4d7a9b2ee26f994fb5a2ada787be46b5c'
const MAGNET_LINK = `magnet:?xt=urn:btih:${INFO_HASH}&dn=Moonlit+Harbor+S01+%5B1080p%5D&tr=udp%3A%2F%2Ftracker.example%3A1337`
const MAGNET_LINK_WITHOUT_NAME = 'magnet:?xt=urn:btih:NX4UBVGXVGZO4JXZST5VUKW2PB56I224'

test('a text that starts with magnet: and has an info hash is a magnet link with the 90 second note', () => {
  expect(getLinkKind(MAGNET_LINK)).toEqual({
    kind: 'magnet',
    label: 'Magnet link',
    detail: 'Moonlit Harbor S01 [1080p]. This can take up to 90 seconds.',
    infoHash: INFO_HASH,
    name: 'Moonlit Harbor S01 [1080p]',
  })
})

test('a magnet link without a name says that the name comes from the swarm, with the 90 second note', () => {
  expect(getLinkKind(` ${MAGNET_LINK_WITHOUT_NAME}\n`)).toEqual({
    kind: 'magnet',
    label: 'Magnet link',
    detail: 'The name comes from the swarm. This can take up to 90 seconds.',
    infoHash: INFO_HASH,
    name: null,
  })
})

test.each([
  'magnet:',
  'magnet:?',
  'MAGNET:?dn=Moonlit+Harbor',
  'magnet:?xt=urn:btih:6df940d4d7a9b2ee26f994fb5a2ada787be46b5',
  `${MAGNET_LINK_WITHOUT_NAME} and more text`,
])('the text %p starts like a magnet link and is not complete', (text) => {
  expect(getLinkKind(text)).toEqual({ kind: 'incomplete' })
})

test('an address whose path starts with /dl/ is a Jackett link', () => {
  expect(getLinkKind('https://indexers.example/dl/exampletracker/?path=aW52ZW50ZWQ')).toEqual({
    kind: 'jackett',
    label: 'Jackett link',
    detail: 'indexers.example',
  })
})

test('an address whose host name contains jackett is a Jackett link', () => {
  expect(getLinkKind('http://Jackett.home.example:9117/api/file?id=5')).toEqual({
    kind: 'jackett',
    label: 'Jackett link',
    detail: 'jackett.home.example',
  })
  expect(getLinkKind(JACKETT_LINK)).toMatchObject({ kind: 'jackett', detail: 'jackett' })
})

test('an address with a topic key is a topic link, and its label names the site', () => {
  expect(getLinkKind(TOPIC_LINK)).toEqual({
    kind: 'topic',
    label: 'rutracker topic',
    detail: 'Topic 6877836. It can be followed for new episodes.',
  })
  expect(getLinkKind('https://kinozal.guru/details.php?id=2145828')).toMatchObject({ label: 'kinozal topic' })
})

test('every other valid address is a torrent link', () => {
  expect(getLinkKind(TORRENT_LINK)).toEqual({ kind: 'torrent', label: 'Torrent link', detail: 'files.example' })
  // A host with one label gives no topic key.
  expect(getLinkKind('http://tracker/viewtopic.php?t=5')).toMatchObject({ kind: 'torrent', detail: 'tracker' })
})

test('the spaces around a pasted link do not change its kind', () => {
  expect(getLinkKind(`  ${TOPIC_LINK}\n`)).toMatchObject({ kind: 'topic', label: 'rutracker topic' })
})

test('a link with more text after it is not complete', () => {
  expect(getLinkKind(`${TOPIC_LINK} and more text`)).toEqual({ kind: 'incomplete' })
  expect(getLinkKind(`${TOPIC_LINK}\n${TOPIC_LINK}`)).toEqual({ kind: 'incomplete' })
})

test.each(['http:', 'https:', 'https://', 'HTTPS:/', 'http:/files.example/a.torrent'])(
  'the text %p starts like a link and is not complete',
  (text) => {
    expect(getLinkKind(text)).toEqual({ kind: 'incomplete' })
  },
)

test.each([
  '',
  '   ',
  'moonlit',
  'httpd',
  // A word that starts like the name of a link kind is a search text.
  'magnetic rose',
  'harbor https://files.example/a.torrent',
  'ftp://files.example/a.torrent',
])('the text %p is no link', (text) => {
  expect(getLinkKind(text)).toBeNull()
})

test('only a valid link gives a text for the chip of the palette', () => {
  expect(getChipText(TOPIC_LINK)).toBe('rutracker topic')
  expect(getChipText(JACKETT_LINK)).toBe('Jackett link')
  expect(getChipText(TORRENT_LINK)).toBe('Torrent link')
  expect(getChipText(MAGNET_LINK)).toBe('Magnet link')
  expect(getChipText('magnet:')).toBeNull()
  expect(getChipText('https://')).toBeNull()
  expect(getChipText('moonlit')).toBeNull()
  expect(getChipText('')).toBeNull()
})

const getPosterUrl = (seriesId: number) => `/api/image/series/${seriesId}/poster`

const FOLLOWED_SERIES = [
  createFollowedSeries({ seriesId: 303, title: 'Paper Lanterns' }),
  createFollowedSeries({ seriesId: 101, title: 'Moonlit Harbor' }),
  createFollowedSeries({ seriesId: 202, title: 'paper Harbor' }),
  // Sonarr no longer has this series, so it has no title and no poster.
  createFollowedSeries({ seriesId: 909, title: null }),
]

const CHOOSE_FILE_ROW: PaletteRowData = {
  group: 'Add',
  label: 'Choose a .torrent file',
  sub: 'Or drop it anywhere on the page',
  icon: 'file',
  action: { kind: 'chooseFile' },
}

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

/** Nine torrents. The number in each name is the day of October 2026 on which the torrent was added. */
const TORRENTS = [3, 11, 9, 1, 7, 5, 10, 2, 8].map((day) =>
  createListedTorrent({
    infoHash: String(day).padStart(40, '0'),
    name: `Glass Orchard ${String(day).padStart(2, '0')}`,
    addedAt: atLocalTime(2026, 10, day),
  }),
)

function createLoadedList(torrents: PaletteTorrents['torrents']): PaletteTorrents {
  return { status: 'loaded', torrents, errorText: null, requestNumber: 1 }
}

const LOADED_LIST = createLoadedList(TORRENTS)
const FIRST_REQUEST: PaletteTorrents = { status: 'loading', torrents: null, errorText: null, requestNumber: 1 }
const TORRENT_GROUP = 'Torrents in qBittorrent'

function getLabels(query: string, torrentList = NO_TORRENT_LIST) {
  const rows = buildPaletteRows(query, FOLLOWED_SERIES, getPosterUrl, torrentList)
  return rows.map((row) => `${row.group}: ${row.label}`)
}

test('with an empty text the list has the row of the group Add, the row that adds a series or a movie and no group Go to', () => {
  expect(buildPaletteRows('', FOLLOWED_SERIES, getPosterUrl, NO_TORRENT_LIST)).toEqual([CHOOSE_FILE_ROW, ADD_SERIES_ROW, SETTINGS_ROW])
  expect(buildPaletteRows('   ', FOLLOWED_SERIES, getPosterUrl, NO_TORRENT_LIST)).toEqual([
    CHOOSE_FILE_ROW,
    ADD_SERIES_ROW,
    SETTINGS_ROW,
  ])
})

test('typed text filters the row that adds a series or a movie, and the row stands last', () => {
  expect(getLabels('ADD A')).toEqual(['Library: Add a series or a movie'])
  expect(getLabels('movie', LOADED_LIST).at(-1)).toBe('Library: Add a series or a movie')
})

test('typed text gives one Go to row for each followed series whose title contains it', () => {
  expect(buildPaletteRows('HARBOR', FOLLOWED_SERIES, getPosterUrl, NO_TORRENT_LIST)).toEqual([
    {
      group: 'Go to',
      label: 'Moonlit Harbor',
      sub: 'Show the followed series',
      posterUrl: '/api/image/series/101/poster',
      action: { kind: 'jump', seriesId: 101 },
    },
    {
      group: 'Go to',
      label: 'paper Harbor',
      sub: 'Show the followed series',
      posterUrl: '/api/image/series/202/poster',
      action: { kind: 'jump', seriesId: 202 },
    },
  ])
})

test('the Go to rows are sorted by title without regard to upper and lower case', () => {
  // A plain sort puts the title with the small letter last.
  expect(getLabels('p')).toEqual(['Go to: paper Harbor', 'Go to: Paper Lanterns'])
})

test.each(['settings', 'keys', 'address', 'check interval'])('the text %p finds the row Settings, which has no second line', (text) => {
  const rows = buildPaletteRows(text, FOLLOWED_SERIES, getPosterUrl, NO_TORRENT_LIST)

  expect(rows).toContainEqual({ group: 'Pages', label: 'Settings', icon: 'gear', action: { kind: 'openSettings' } })
})

test('a followed series without a title is found as Unknown series and gets no poster address', () => {
  expect(buildPaletteRows('unknown', FOLLOWED_SERIES, getPosterUrl, NO_TORRENT_LIST)).toEqual([
    {
      group: 'Go to',
      label: 'Unknown series',
      sub: 'Show the followed series',
      posterUrl: null,
      action: { kind: 'jump', seriesId: 909 },
    },
  ])
})

test('typed text filters the group Add too', () => {
  expect(getLabels('torrent')).toEqual(['Add: Choose a .torrent file'])
  expect(getLabels('or')).toEqual([
    'Add: Choose a .torrent file',
    'Go to: Moonlit Harbor',
    'Go to: paper Harbor',
    'Library: Add a series or a movie',
  ])
})

test("the text settings finds the row that opens 'Settings'", () => {
  expect(buildPaletteRows('SETTINGS', FOLLOWED_SERIES, getPosterUrl, NO_TORRENT_LIST)).toEqual([SETTINGS_ROW])
})

test('a text that matches nothing gives no row', () => {
  expect(buildPaletteRows('winter atlas', FOLLOWED_SERIES, getPosterUrl, NO_TORRENT_LIST)).toEqual([])
})

test.each([
  [JACKETT_LINK, 'Preview the Jackett link', 'jackett', 'Jackett link'],
  [TOPIC_LINK, 'Preview the rutracker topic', 'Topic 6877836. It can be followed for new episodes.', 'rutracker topic'],
  [TORRENT_LINK, 'Preview the torrent link', 'files.example', 'Torrent link'],
])('the valid link %p gives the link row alone', (link, label, sub, linkLabel) => {
  // The title of a followed series is a part of this link. With a valid link the list has no other group.
  const followedSeries = [createFollowedSeries({ title: 'files' }), createFollowedSeries({ seriesId: 5, title: 'e' })]

  expect(buildPaletteRows(` ${link} `, followedSeries, getPosterUrl, LOADED_LIST)).toEqual([
    {
      group: 'Preview',
      label,
      sub,
      icon: 'link',
      action: { kind: 'previewLink', url: link, linkLabel },
    },
  ])
})

test.each([
  [MAGNET_LINK, 'Moonlit Harbor S01 [1080p]. This can take up to 90 seconds.', 'Moonlit Harbor S01 [1080p]'],
  [MAGNET_LINK_WITHOUT_NAME, 'The name comes from the swarm. This can take up to 90 seconds.', ''],
])('the magnet link %p gives the link row alone, with the 90 second note', (link, sub, name) => {
  expect(buildPaletteRows(` ${link} `, FOLLOWED_SERIES, getPosterUrl, LOADED_LIST)).toEqual([
    {
      group: 'Preview',
      label: 'Preview the magnet link',
      sub,
      icon: 'magnet',
      action: { kind: 'previewTorrent', input: { kind: 'magnet', url: link }, infoHash: INFO_HASH, name },
    },
  ])
})

const LABELS_FOR_AN_EMPTY_TEXT = [
  'Add: Choose a .torrent file',
  `${TORRENT_GROUP}: Glass Orchard 11`,
  `${TORRENT_GROUP}: Glass Orchard 10`,
  `${TORRENT_GROUP}: Glass Orchard 09`,
  `${TORRENT_GROUP}: Glass Orchard 08`,
  `${TORRENT_GROUP}: Glass Orchard 07`,
  'Library: Add a series or a movie',
  'Pages: Settings',
]

test('with an empty text the group of the torrents has the 5 newest torrents, the newest first', () => {
  expect(getLabels('', LOADED_LIST)).toEqual(LABELS_FOR_AN_EMPTY_TEXT)
})

test('with typed text at most 8 torrent rows stay, the newest first', () => {
  expect(getLabels('ORCHARD', LOADED_LIST)).toEqual(
    ['11', '10', '09', '08', '07', '05', '03', '02'].map((day) => `${TORRENT_GROUP}: Glass Orchard ${day}`),
  )
})

test('typed text matches the name and the category of a torrent, and the torrents stand before the group Go to', () => {
  const list = createLoadedList([
    createListedTorrent({ infoHash: 'a'.repeat(40), name: 'Moonlit Harbor S01', category: 'Anime' }),
    createListedTorrent({ infoHash: 'b'.repeat(40), name: 'Tin Lighthouse', category: '' }),
    createListedTorrent({ infoHash: 'c'.repeat(40), name: 'Copper Sky', category: 'anime movies' }),
  ])

  expect(getLabels('anime', list)).toEqual([`${TORRENT_GROUP}: Moonlit Harbor S01`, `${TORRENT_GROUP}: Copper Sky`])
  expect(getLabels('moonlit', list)).toEqual([`${TORRENT_GROUP}: Moonlit Harbor S01`, 'Go to: Moonlit Harbor'])
  expect(getLabels('winter atlas', list)).toEqual([])
})

test('a torrent row gives the name, the category or No category, the size and the percent', () => {
  const otherInfoHash = '89abcdef0123456789abcdef0123456789abcdef'
  // A torrent without an added time stands after every other torrent.
  const otherFields = { infoHash: otherInfoHash, name: 'Paper Lanterns S02', category: '', addedAt: null }
  const list = createLoadedList([
    createListedTorrent({ ...otherFields, size: 734003200 }),
    createListedTorrent({ progress: 0.424 }),
  ])
  const infoHash = '0123456789abcdef0123456789abcdef01234567'

  expect(buildPaletteRows('', [], getPosterUrl, list).slice(1, -2)).toEqual([
    {
      group: TORRENT_GROUP,
      label: 'Moonlit Harbor S01 1080p WEB-DL',
      sub: 'ongoarr, 4.3 GB, 42% downloaded',
      icon: 'layers',
      action: {
        kind: 'previewTorrent',
        input: { kind: 'qbittorrent', infoHash },
        infoHash,
        name: 'Moonlit Harbor S01 1080p WEB-DL',
      },
    },
    {
      group: TORRENT_GROUP,
      label: 'Paper Lanterns S02',
      sub: 'No category, 734 MB, 100% downloaded',
      icon: 'layers',
      action: {
        kind: 'previewTorrent',
        input: { kind: 'qbittorrent', infoHash: otherInfoHash },
        infoHash: otherInfoHash,
        name: 'Paper Lanterns S02',
      },
    },
  ])
})

test('during the first request the group of the torrents has one loading row that cannot run', () => {
  const label = 'Loading the torrents of qBittorrent'
  const loadingRow: PaletteRowData = { group: TORRENT_GROUP, label, icon: 'layers', action: null }

  expect(buildPaletteRows('', FOLLOWED_SERIES, getPosterUrl, FIRST_REQUEST)).toEqual([
    CHOOSE_FILE_ROW,
    loadingRow,
    ADD_SERIES_ROW,
    SETTINGS_ROW,
  ])
  // The list is not known yet, so the row stays also for a text that matches no other row.
  expect(buildPaletteRows('winter atlas', FOLLOWED_SERIES, getPosterUrl, FIRST_REQUEST)).toEqual([loadingRow])
})

test('a failed request gives one row with the error text, and that row requests the list again', () => {
  const errorText = 'qBittorrent cannot be reached (ECONNREFUSED). Check that qBittorrent is running.'
  const list: PaletteTorrents = { status: 'failed', torrents: null, errorText, requestNumber: 1 }

  expect(buildPaletteRows('', FOLLOWED_SERIES, getPosterUrl, list)).toEqual([
    CHOOSE_FILE_ROW,
    {
      group: TORRENT_GROUP,
      label: 'The torrent list did not load',
      sub: `${errorText} Select this row to try again.`,
      icon: 'alert',
      action: { kind: 'loadTorrentList' },
    },
    ADD_SERIES_ROW,
    SETTINGS_ROW,
  ])
})

test('a loaded torrent list stays visible during a later request', () => {
  const laterRequest = startTorrentsRequest(LOADED_LIST)

  expect(laterRequest.status).toBe('loading')
  expect(getLabels('', laterRequest)).toEqual(LABELS_FOR_AN_EMPTY_TEXT)
})

test('a started request has the status loading, and its answer gives the loaded list', () => {
  const firstRequest = startTorrentsRequest(NO_TORRENT_LIST)
  expect(firstRequest).toMatchObject({ status: 'loading', torrents: null })

  const loaded = applyTorrentListResult(firstRequest, firstRequest.requestNumber, { answer: TORRENTS })
  expect(loaded).toMatchObject({ status: 'loaded', torrents: TORRENTS, errorText: null })
})

test('a failed request keeps its error text, and the next request starts without it', () => {
  const laterRequest = startTorrentsRequest(LOADED_LIST)

  const failed = applyTorrentListResult(laterRequest, laterRequest.requestNumber, { errorText: 'No answer.' })
  expect(failed).toMatchObject({ status: 'failed', torrents: null, errorText: 'No answer.' })
  expect(startTorrentsRequest(failed)).toMatchObject({ status: 'loading', torrents: null, errorText: null })
})

test('an answer that belongs to an older request for the torrent list changes nothing', () => {
  const firstRequest = startTorrentsRequest(NO_TORRENT_LIST)
  const secondRequest = startTorrentsRequest(firstRequest)

  expect(applyTorrentListResult(secondRequest, firstRequest.requestNumber, { answer: TORRENTS })).toBe(secondRequest)
  expect(applyTorrentListResult(secondRequest, firstRequest.requestNumber, { errorText: 'No answer.' })).toBe(
    secondRequest,
  )
})

test('the selected row stays selected when the torrent list arrives before it', () => {
  const rowsDuringTheRequest = buildPaletteRows('harbor', FOLLOWED_SERIES, getPosterUrl, FIRST_REQUEST)
  // The loading row cannot run, so the first Go to row is selected.
  expect(findSelectedIndex(rowsDuringTheRequest, null)).toBe(1)
  expect(rowsDuringTheRequest[1]).toMatchObject({ group: 'Go to', label: 'Moonlit Harbor' })
  const actionText = getActionText(rowsDuringTheRequest[1]!.action!)

  const list = createLoadedList([
    createListedTorrent({ infoHash: 'a'.repeat(40), name: 'Moonlit Harbor S01' }),
    createListedTorrent({ infoHash: 'b'.repeat(40), name: 'Paper Harbor S02' }),
  ])
  const rowsWithTheList = buildPaletteRows('harbor', FOLLOWED_SERIES, getPosterUrl, list)

  expect(findSelectedIndex(rowsWithTheList, actionText)).toBe(2)
  expect(rowsWithTheList[2]).toMatchObject({ group: 'Go to', label: 'Moonlit Harbor' })
})

test('a selected torrent row stays selected when a later request puts a newer torrent before it', () => {
  const rows = buildPaletteRows('', [], getPosterUrl, LOADED_LIST)
  expect(rows[2]!.label).toBe('Glass Orchard 10')
  const actionText = getActionText(rows[2]!.action!)
  const newTorrent = createListedTorrent({ infoHash: 'd'.repeat(40), addedAt: atLocalTime(2026, 10, 12) })

  const newRows = buildPaletteRows('', [], getPosterUrl, createLoadedList([...TORRENTS, newTorrent]))

  expect(findSelectedIndex(newRows, actionText)).toBe(3)
  expect(newRows[3]!.label).toBe('Glass Orchard 10')
})

test('the first row that can run is selected when the selected row is gone', () => {
  const rows = buildPaletteRows('', [], getPosterUrl, LOADED_LIST)
  const actionText = getActionText(rows[5]!.action!)
  expect(rows[5]!.label).toBe('Glass Orchard 07')

  // A torrent that is newer than every other torrent pushes the sixth row out of the group.
  const newTorrent = createListedTorrent({ infoHash: 'd'.repeat(40), addedAt: atLocalTime(2026, 10, 12) })
  const newRows = buildPaletteRows('', [], getPosterUrl, createLoadedList([...TORRENTS, newTorrent]))

  expect(findSelectedIndex(newRows, actionText)).toBe(0)
})

const FAILED_LIST: PaletteTorrents = { status: 'failed', torrents: null, errorText: 'No answer.', requestNumber: 1 }
const ERROR_ROW_LABEL = `${TORRENT_GROUP}: The torrent list did not load`

test('with a failed torrent list the Go to row of a typed title is selected, and not the error row', () => {
  expect(getLabels('moon', FAILED_LIST)).toEqual([ERROR_ROW_LABEL, 'Go to: Moonlit Harbor'])
  const rows = buildPaletteRows('moon', FOLLOWED_SERIES, getPosterUrl, FAILED_LIST)

  expect(findSelectedIndex(rows, null)).toBe(1)
})

test('the error row of the torrent list is selected when no other row can run', () => {
  expect(getLabels('winter atlas', FAILED_LIST)).toEqual([ERROR_ROW_LABEL])
  const rows = buildPaletteRows('winter atlas', FOLLOWED_SERIES, getPosterUrl, FAILED_LIST)

  expect(findSelectedIndex(rows, null)).toBe(0)
})

test('the error row of the torrent list stays selected after the owner selected it', () => {
  const rows = buildPaletteRows('moon', FOLLOWED_SERIES, getPosterUrl, FAILED_LIST)

  expect(findSelectedIndex(rows, getActionText({ kind: 'loadTorrentList' }))).toBe(0)
})

test('a link that is not complete gives one row that cannot run', () => {
  expect(buildPaletteRows('https://', FOLLOWED_SERIES, getPosterUrl, NO_TORRENT_LIST)).toEqual([
    {
      group: 'Preview',
      label: 'This link is not complete',
      sub: 'Paste the whole link.',
      icon: 'alert',
      action: null,
    },
  ])
})

const CAN_RUN = { action: { kind: 'chooseFile' } } as const
const CANNOT_RUN = { action: null }
const ROWS = [CAN_RUN, CANNOT_RUN, CAN_RUN]

test('the first row that can run is selected when the palette opens', () => {
  expect(getNextRowIndex(ROWS, null, 1)).toBe(0)
  expect(getNextRowIndex([CANNOT_RUN, ...ROWS], null, 1)).toBe(1)
})

test('the down and up keys move the selection, skip a row that cannot run and wrap at the ends', () => {
  expect(getNextRowIndex(ROWS, 0, 1)).toBe(2)
  expect(getNextRowIndex(ROWS, 2, 1)).toBe(0)
  expect(getNextRowIndex(ROWS, 0, -1)).toBe(2)
  expect(getNextRowIndex(ROWS, 2, -1)).toBe(0)
})

test('a list with one row that can run keeps its selection', () => {
  expect(getNextRowIndex([CAN_RUN], 0, 1)).toBe(0)
  expect(getNextRowIndex([CAN_RUN], 0, -1)).toBe(0)
})

test('a list without a row that can run has no selection', () => {
  expect(getNextRowIndex([CANNOT_RUN], null, 1)).toBeNull()
  expect(getNextRowIndex([CANNOT_RUN, CANNOT_RUN], 0, -1)).toBeNull()
  expect(getNextRowIndex([], null, 1)).toBeNull()
  expect(getNextRowIndex([], null, -1)).toBeNull()
})

const SOURCE_TOPIC = 'https://rutracker.org/forum/viewtopic.php?t=6877836'

const OTHER_SOURCE = createSource({ id: 2, topicUrl: 'https://kinozal.tv/details.php?id=5' })

const SERIES_WITH_SOURCES = [
  createFollowedSeries({ seriesId: 101, sources: [createSource({ topicUrl: null })] }),
  createFollowedSeries({ seriesId: 202, sources: [OTHER_SOURCE, createSource({ id: 3, topicUrl: SOURCE_TOPIC })] }),
]

test('a link whose topic key matches a source gives the series of that source', () => {
  expect(findSeriesOfTopic(SOURCE_TOPIC, SERIES_WITH_SOURCES)).toBe(202)
  // The download link of the topic and the topic on another domain ending give the same topic key.
  expect(findSeriesOfTopic('https://rutracker.org/forum/dl.php?t=6877836', SERIES_WITH_SOURCES)).toBe(202)
  expect(findSeriesOfTopic('https://rutracker.net/forum/viewtopic.php?t=6877836', SERIES_WITH_SOURCES)).toBe(202)
})

test('a link whose topic key matches no source gives no series', () => {
  expect(findSeriesOfTopic('https://rutracker.org/forum/viewtopic.php?t=6877837', SERIES_WITH_SOURCES)).toBeNull()
  expect(findSeriesOfTopic(SOURCE_TOPIC, [])).toBeNull()
})

test('a link without a topic key gives no series, also beside a source without a topic link', () => {
  expect(findSeriesOfTopic(TORRENT_LINK, SERIES_WITH_SOURCES)).toBeNull()
  expect(findSeriesOfTopic(JACKETT_LINK, SERIES_WITH_SOURCES)).toBeNull()
})

const SERIES_WITH_INFO_HASHES = [
  createFollowedSeries({ seriesId: 101, sources: [createSource({ infoHash: null })] }),
  createFollowedSeries({
    seriesId: 202,
    // A source without a topic link is found by its info hash too.
    sources: [OTHER_SOURCE, createSource({ id: 3, topicUrl: null, infoHash: INFO_HASH })],
  }),
]

test('an input whose info hash matches a source gives the series of that source', () => {
  expect(findSeriesOfInfoHash(INFO_HASH, SERIES_WITH_INFO_HASHES)).toBe(202)
})

test('an info hash that matches no source gives no series', () => {
  expect(findSeriesOfInfoHash('89abcdef0123456789abcdef0123456789abcdef', SERIES_WITH_INFO_HASHES)).toBeNull()
  expect(findSeriesOfInfoHash(INFO_HASH, [])).toBeNull()
})

const SERIES_WITH_STRIPS = [
  createFollowedSeries({
    seriesId: 303,
    title: 'Paper Lanterns',
    strips: [createStrip(2, ['have', 'missing']), createStrip(10, ['missing'])],
  }),
  createFollowedSeries({
    seriesId: 101,
    title: 'Moonlit Harbor',
    strips: [
      createStrip(0, ['missing']),
      createStrip(1, ['have', 'downloading', 'upcoming', 'unmonitored']),
      createStrip(2, ['have', 'have', 'missing', 'missing']),
    ],
  }),
  // Sonarr no longer has this series, so it has no title and no poster.
  createFollowedSeries({ seriesId: 909, title: null, strips: [createStrip(1, ['missing'])] }),
]
const RELEASE_GROUP = 'Find another release'

function getLabelsWithStrips(query: string, torrentList = NO_TORRENT_LIST) {
  const rows = buildPaletteRows(query, SERIES_WITH_STRIPS, getPosterUrl, torrentList)
  return rows.map((row) => `${row.group}: ${row.label}`)
}

test('the group Find another release has one row for each season with missing episodes, with count and codes', () => {
  const rows = buildPaletteRows('', SERIES_WITH_STRIPS, getPosterUrl, NO_TORRENT_LIST)

  expect(rows.filter((row) => row.group === RELEASE_GROUP)).toEqual([
    {
      group: RELEASE_GROUP,
      label: 'Moonlit Harbor, specials',
      sub: '1 missing: S00E01',
      posterUrl: '/api/image/series/101/poster',
      action: { kind: 'findRelease', seriesId: 101, seasonNumber: 0 },
    },
    {
      group: RELEASE_GROUP,
      label: 'Moonlit Harbor, season 2',
      sub: '2 missing: S02E03, S02E04',
      posterUrl: '/api/image/series/101/poster',
      action: { kind: 'findRelease', seriesId: 101, seasonNumber: 2 },
    },
    {
      group: RELEASE_GROUP,
      label: 'Paper Lanterns, season 2',
      sub: '1 missing: S02E02',
      posterUrl: '/api/image/series/303/poster',
      action: { kind: 'findRelease', seriesId: 303, seasonNumber: 2 },
    },
    {
      group: RELEASE_GROUP,
      label: 'Paper Lanterns, season 10',
      sub: '1 missing: S10E01',
      posterUrl: '/api/image/series/303/poster',
      action: { kind: 'findRelease', seriesId: 303, seasonNumber: 10 },
    },
    {
      group: RELEASE_GROUP,
      label: 'Unknown series, season 1',
      sub: '1 missing: S01E01',
      posterUrl: null,
      action: { kind: 'findRelease', seriesId: 909, seasonNumber: 1 },
    },
  ])
})

test('the group Find another release stands after the group Add and before the torrents', () => {
  const list = createLoadedList([createListedTorrent({ name: 'Glass Orchard 01' })])

  expect(getLabelsWithStrips('', list)).toEqual([
    'Add: Choose a .torrent file',
    `${RELEASE_GROUP}: Moonlit Harbor, specials`,
    `${RELEASE_GROUP}: Moonlit Harbor, season 2`,
    `${RELEASE_GROUP}: Paper Lanterns, season 2`,
    `${RELEASE_GROUP}: Paper Lanterns, season 10`,
    `${RELEASE_GROUP}: Unknown series, season 1`,
    `${TORRENT_GROUP}: Glass Orchard 01`,
    'Library: Add a series or a movie',
    'Pages: Settings',
  ])
})

test('typed text filters the group Find another release by the title and by the season', () => {
  expect(getLabelsWithStrips('LANTERNS')).toEqual([
    `${RELEASE_GROUP}: Paper Lanterns, season 2`,
    `${RELEASE_GROUP}: Paper Lanterns, season 10`,
    'Go to: Paper Lanterns',
  ])
  expect(getLabelsWithStrips('season 2')).toEqual([
    `${RELEASE_GROUP}: Moonlit Harbor, season 2`,
    `${RELEASE_GROUP}: Paper Lanterns, season 2`,
  ])
  expect(getLabelsWithStrips('winter atlas')).toEqual([])
})

test('a list of more than six missing codes is printed in the short form', () => {
  const strips = [createStrip(1, ['missing', 'missing', 'missing', 'missing', 'missing', 'missing', 'missing'])]
  const rows = buildPaletteRows('season', [createFollowedSeries({ strips })], getPosterUrl, NO_TORRENT_LIST)

  expect(rows.map((row) => row.sub)).toEqual(['7 missing: 7 episodes, S01E01 to S01E07'])
})

test('a valid link gives the link row alone, also when a followed series has missing episodes', () => {
  const rows = buildPaletteRows(TOPIC_LINK, SERIES_WITH_STRIPS, getPosterUrl, NO_TORRENT_LIST)

  expect(rows.map((row) => row.group)).toEqual(['Preview'])
})

const MOONLIT_HARBOR = SERIES_WITH_STRIPS[1]!
const SEARCH_ROW: PaletteRowData = {
  group: 'Add',
  label: 'Search the providers for Moonlit Harbor',
  sub: 'Season 2.',
  icon: 'search',
  action: { kind: 'findRelease', seriesId: 101, seasonNumber: 2 },
}

function getRowsOfTarget(query: string, target: FollowedSeries, torrentList = NO_TORRENT_LIST) {
  return buildPaletteRows(query, SERIES_WITH_STRIPS, getPosterUrl, torrentList, target)
}

function getLabelsOfTarget(query: string, torrentList = NO_TORRENT_LIST) {
  return getRowsOfTarget(query, MOONLIT_HARBOR, torrentList).map((row) => `${row.group}: ${row.label}`)
}

test('with a target series the group Add starts with the row that searches the providers for its last season', () => {
  expect(getRowsOfTarget('', MOONLIT_HARBOR)).toEqual([SEARCH_ROW, CHOOSE_FILE_ROW])
  expect(getRowsOfTarget('', SERIES_WITH_STRIPS[0]!)[0]).toMatchObject({
    sub: 'Season 10.',
    action: { kind: 'findRelease', seriesId: 303, seasonNumber: 10 },
  })
})

test('the row that searches the providers names the specials when they are the last season', () => {
  const strips = [createStrip(0, ['have'])]
  const onlySpecials = createFollowedSeries({ seriesId: 404, title: 'Glass Orchard', strips })

  expect(getRowsOfTarget('', onlySpecials)[0]).toMatchObject({
    label: 'Search the providers for Glass Orchard',
    sub: 'Specials.',
    action: { kind: 'findRelease', seriesId: 404, seasonNumber: 0 },
  })
})

test('with a target series the groups Find another release and Go to are left out', () => {
  const list = createLoadedList([createListedTorrent({ name: 'Moonlit Harbor S01' })])

  expect(getLabelsOfTarget('', list)).toEqual([
    'Add: Search the providers for Moonlit Harbor',
    'Add: Choose a .torrent file',
    `${TORRENT_GROUP}: Moonlit Harbor S01`,
  ])
  // The text is a part of the title of the target series and of the name of the torrent.
  expect(getLabelsOfTarget('harbor', list)).toEqual([
    'Add: Search the providers for Moonlit Harbor',
    `${TORRENT_GROUP}: Moonlit Harbor S01`,
  ])
})

test('with a target series typed text filters the row that searches the providers too', () => {
  expect(getLabelsOfTarget('torrent')).toEqual(['Add: Choose a .torrent file'])
  expect(getLabelsOfTarget('PROVIDERS')).toEqual(['Add: Search the providers for Moonlit Harbor'])
  expect(getLabelsOfTarget('winter atlas')).toEqual([])
})

test('a target series that Sonarr no longer has is searched as Unknown series', () => {
  const unknownSeries = SERIES_WITH_STRIPS[2]!

  expect(getRowsOfTarget('', unknownSeries)[0]).toMatchObject({ label: 'Search the providers for Unknown series' })
})

test('the row that searches the providers cannot run for a target series without a season', () => {
  const withoutSeason = createFollowedSeries({ seriesId: 404, title: 'Glass Orchard', strips: [] })

  expect(getRowsOfTarget('', withoutSeason)[0]).toEqual({
    group: 'Add',
    label: 'Search the providers for Glass Orchard',
    sub: 'No season to search, because no episode of its sources is mapped yet.',
    icon: 'search',
    action: null,
  })
})

test('the bar of the palette names the target series and carries its poster', () => {
  expect(getPaletteTarget(MOONLIT_HARBOR, getPosterUrl)).toEqual({
    seriesTitle: 'Moonlit Harbor',
    posterUrl: '/api/image/series/101/poster',
  })
  expect(getPaletteTarget(null, getPosterUrl)).toBeNull()
})

test('the bar of a target series that Sonarr no longer has says Unknown series and has no poster', () => {
  const unknownSeries = SERIES_WITH_STRIPS[2]!

  expect(getPaletteTarget(unknownSeries, getPosterUrl)).toEqual({ seriesTitle: 'Unknown series', posterUrl: null })
})

test('a valid link gives the link row alone, also with a target series', () => {
  const rows = getRowsOfTarget(TOPIC_LINK, MOONLIT_HARBOR)

  expect(rows.map((row) => row.group)).toEqual(['Preview'])
})

const SERIES_OF_PREVIEWS = [
  createFollowedSeries({ seriesId: 101, sources: [] }),
  createFollowedSeries({
    seriesId: 202,
    sources: [createSource({ topicUrl: SOURCE_TOPIC, infoHash: INFO_HASH })],
  }),
]
const SERIES_BY_TITLE = [
  { id: 101, title: 'Moonlit Harbor' },
  { id: 202, title: 'Paper Lanterns' },
]
const PREVIEW_SUBJECTS = [
  // The topic and the info hash match a source of series 202, and the name holds the title of series 202.
  { kind: 'link', url: SOURCE_TOPIC },
  { kind: 'torrentFile', name: 'Paper Lanterns S02.torrent' },
  { kind: 'qbittorrent', infoHash: INFO_HASH, name: 'Paper Lanterns S02' },
] as const

test('a source carries its series, and an id that no card has gives no series', () => {
  expect(findSeriesOfSource(1, SERIES_OF_PREVIEWS)).toBe(202)
  expect(findSeriesOfSource(99, SERIES_OF_PREVIEWS)).toBeNull()
  expect(findSeriesOfSource(1, [])).toBeNull()
})

test('a palette with a target series gives the target for a link, a file and a torrent', () => {
  for (const subject of PREVIEW_SUBJECTS) {
    expect(findSeriesForPreview(subject, 101, SERIES_OF_PREVIEWS, SERIES_BY_TITLE)).toBe(101)
  }
})

test('a target series that the page no longer shows is no target, and the preview finds its own series', () => {
  for (const subject of PREVIEW_SUBJECTS) {
    expect(findSeriesForPreview(subject, 909, SERIES_OF_PREVIEWS, SERIES_BY_TITLE)).toBe(202)
  }
})

test('without a target series a link, a file and a torrent find their series', () => {
  for (const subject of PREVIEW_SUBJECTS) {
    expect(findSeriesForPreview(subject, null, SERIES_OF_PREVIEWS, SERIES_BY_TITLE)).toBe(202)
  }
  const nameOnly = {
    kind: 'qbittorrent',
    infoHash: '89abcdef0123456789abcdef0123456789abcdef',
    name: 'Moonlit Harbor S01',
  } as const
  expect(findSeriesForPreview(nameOnly, null, SERIES_OF_PREVIEWS, SERIES_BY_TITLE)).toBe(101)
})

test('without a target series an input that matches nothing gives no series', () => {
  const subjects = [
    { kind: 'link', url: TORRENT_LINK },
    { kind: 'torrentFile', name: 'Glass Orchard S01.torrent' },
    { kind: 'qbittorrent', infoHash: '89abcdef0123456789abcdef0123456789abcdef', name: '' },
  ] as const

  for (const subject of subjects) {
    expect(findSeriesForPreview(subject, null, SERIES_OF_PREVIEWS, SERIES_BY_TITLE)).toBeNull()
  }
})

test('a new preview finds no series through a hidden followed series or a hidden source', () => {
  const answer = { ...STATE_ANSWER, followedSeries: SERIES_OF_PREVIEWS }
  const link = PREVIEW_SUBJECTS[0]
  const nothingHidden = { seriesIds: new Set<number>(), sourceIds: new Set<number>(), movieIds: new Set<number>() }

  expect(findSeriesOfNewPreview(link, null, answer, nothingHidden)).toBe(202)
  expect(findSeriesOfNewPreview(link, 202, answer, { ...nothingHidden, seriesIds: new Set([202]) })).toBeNull()
  expect(findSeriesOfNewPreview(link, null, answer, { ...nothingHidden, sourceIds: new Set([1]) })).toBeNull()
})

test('a dropped file keeps the target series of an open palette, and a closed palette keeps none', () => {
  expect(getTargetOfDrop({ isOpen: true, query: '', targetSeriesId: 101 })).toBe(101)
  expect(getTargetOfDrop({ isOpen: true, query: 'harbor', targetSeriesId: null })).toBeNull()
  // A closed palette keeps its text and its target only for the time of its exit animation.
  expect(getTargetOfDrop({ isOpen: false, query: '', targetSeriesId: 101 })).toBeNull()
})
