import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import type { CSSProperties } from 'react'
import { expect, fireEvent, fn, waitFor, within } from 'storybook/test'
import type { FollowedSeries } from '../api'
import {
  NO_TORRENT_LIST,
  applyTorrentListResult,
  buildPaletteRows,
  getChipText,
  getPaletteTarget,
  startTorrentsRequest,
} from '../palette'
import type { PaletteAction, PaletteTorrents } from '../palette'
import {
  clickBackdrop,
  expectClosedWithFocusOn,
  findOpenDialog,
  getAnimationNames,
  expectForcedColors,
  getDrawnLook,
  getRealUser,
  getUser,
} from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import { POSTER_URL } from '../stories/posters'
import { STATE_ANSWER, atLocalTime, createFollowedSeries, createListedTorrent } from '../stories/state-fixture'
import { Button } from './Button'
import { CommandPalette } from './CommandPalette'
import { Dialog } from './Dialog'

// The story data holds no API key, so this Jackett link has none.
const JACKETT_LINK = 'http://jackett.example:9117/dl/exampletracker/?path=aW52ZW50ZWQ&file=Moonlit+Harbor'
const TOPIC_LINK = 'https://rutracker.example/forum/viewtopic.php?t=7700001'
const TORRENT_LINK = 'https://files.example/torrents/moonlit-harbor.torrent'
const INFO_HASH = '6df940d4d7a9b2ee26f994fb5a2ada787be46b5c'
const MAGNET_LINK_WITHOUT_NAME = `magnet:?xt=urn:btih:${INFO_HASH}&tr=udp%3A%2F%2Ftracker.example%3A1337`
const MAGNET_LINK = `${MAGNET_LINK_WITHOUT_NAME}&dn=Moonlit+Harbor+S01+%5B1080p%5D`

/** Ten torrents of qBittorrent, the newest first. Each torrent was added one day before the torrent above it. */
const TORRENTS = [
  createListedTorrent({ name: 'Moonlit Harbor S01 1080p WEB-DL', progress: 0.42 }),
  createListedTorrent({ name: 'Paper Lanterns S02 1080p', size: 734003200 }),
  createListedTorrent({ name: 'Glass Orchard 01-12 BDRip', category: '' }),
  createListedTorrent({ name: 'Tin Lighthouse S01' }),
  createListedTorrent({ name: 'Copper Sky S03' }),
  createListedTorrent({ name: 'Winter Atlas S02' }),
  createListedTorrent({ name: 'Amber Tide S01' }),
  createListedTorrent({ name: 'Night Ferry S02' }),
  createListedTorrent({ name: 'Salt Meadow S01' }),
  createListedTorrent({ name: 'Quiet Bridge S04' }),
].map((torrent, index) => ({
  ...torrent,
  infoHash: String(index + 1).padStart(40, '0'),
  addedAt: atLocalTime(2026, 10, 12 - index, 19, 5),
}))

// A followed series without a season strip has no missing episode, so the group 'Find another release' has no row.
const SERIES_WITHOUT_STRIPS = STATE_ANSWER.followedSeries.map((series) => ({ ...series, strips: [] }))

const FIRST_REQUEST = startTorrentsRequest(NO_TORRENT_LIST)
const LOADED_LIST = applyTorrentListResult(FIRST_REQUEST, FIRST_REQUEST.requestNumber, { answer: TORRENTS })
const TORRENT_GROUP = 'Torrents in qBittorrent'
const LOADING_ROW_NAME = 'Loading the torrents of qBittorrent'
const NEWEST_TORRENT_NAME = 'Moonlit Harbor S01 1080p WEB-DL ongoarr, 4.3 GB, 42% downloaded'

type CommandPaletteStoryProps = {
  isOpen: boolean
  query: string
  followedSeries: readonly FollowedSeries[]
  /** The torrent list at the start of the story. */
  torrentList: PaletteTorrents
  /** The id of the followed series that the palette adds a source to at the start of the story. */
  targetSeriesId: number | null
  onRun: (action: PaletteAction) => void
  onClearTarget: () => void
  onClose: () => void
}

/**
 * Holds the text, the open state, the target and the torrent list like the root component of the page, and builds
 * the rows like it. A button stands in for the answer of the request for the torrent list.
 */
function CommandPaletteStory(props: CommandPaletteStoryProps) {
  const { followedSeries, onRun, onClearTarget, onClose } = props
  const [isOpen, setIsOpen] = useState(props.isOpen)
  const [query, setQuery] = useState(props.query)
  const [torrentList, setTorrentList] = useState(props.torrentList)
  const [targetSeriesId, setTargetSeriesId] = useState(props.targetSeriesId)
  const target = followedSeries.find((series) => series.seriesId === targetSeriesId) ?? null
  const answer = () =>
    setTorrentList((list) => applyTorrentListResult(list, list.requestNumber, { answer: TORRENTS }))
  return (
    <>
      <Button label="Open the palette" onClick={() => setIsOpen(true)} />
      <Button label="Control behind the palette" variant="quiet" onClick={() => {}} />
      <Button label="Let the torrent list arrive" onClick={answer} />
      <CommandPalette
        isOpen={isOpen}
        query={query}
        chipText={getChipText(query)}
        // No story sends a request, so every poster is the invented image.
        target={getPaletteTarget(target, () => POSTER_URL)}
        rows={buildPaletteRows(query, followedSeries, () => POSTER_URL, torrentList, target)}
        onQueryChange={setQuery}
        onRun={(action) => {
          onRun(action)
          if (action.kind === 'loadTorrentList') setTorrentList(startTorrentsRequest)
        }}
        onClearTarget={() => {
          onClearTarget()
          setTargetSeriesId(null)
        }}
        onClose={() => {
          onClose()
          setIsOpen(false)
        }}
      />
    </>
  )
}

const meta = {
  title: 'Screens/CommandPalette',
  component: CommandPaletteStory,
  args: {
    isOpen: true,
    query: '',
    followedSeries: STATE_ANSWER.followedSeries,
    torrentList: NO_TORRENT_LIST,
    targetSeriesId: null,
    onRun: fn(),
    onClearTarget: fn(),
    onClose: fn(),
  },
  parameters: { layout: 'fullscreen' },
  beforeEach: async () => {
    // The real pointer rests where the story before left it, and a pointer that moves over a row selects it.
    await (await getRealUser())?.unhover(document.body)
  },
  globals: { viewport: { value: 'width1440', isRotated: false } },
} satisfies Meta<typeof CommandPaletteStory>

export default meta
type Story = StoryObj<typeof meta>

function findPalette(canvas: StoryCanvas) {
  return findOpenDialog(canvas, 'Add or search')
}

function getTextField(canvas: StoryCanvas) {
  return canvas.getByRole('combobox', { name: 'Link or search text' })
}

function getOpener(canvas: StoryCanvas) {
  return canvas.getByRole('button', { name: 'Open the palette' })
}

function getSelectedRow(canvas: StoryCanvas) {
  return canvas.getByRole('option', { selected: true })
}

const CHOOSE_FILE_NAME = 'Choose a .torrent file Or drop it anywhere on the page'
const NOT_COMPLETE_NAME = 'This link is not complete Paste the whole link.'

async function expectLinkRowAlone(canvas: StoryCanvas, chipText: string, rowName: string) {
  const palette = within(await findPalette(canvas))
  await expect(palette.getByText(chipText)).toBeVisible()
  await expect(palette.getByText('Preview')).toBeVisible()
  await expect(palette.getAllByRole('option')).toHaveLength(1)
  await expect(palette.getByRole('option', { name: rowName })).toHaveAttribute('aria-selected', 'true')
  await expect(palette.queryByText('Add')).toBeNull()
  await expect(palette.queryByText(TORRENT_GROUP)).toBeNull()
  await expect(palette.queryByText('Go to')).toBeNull()
}

/**
 * The texts of each row as the owner reads them, from top to bottom: the label and the second line,
 * with a bar between them. The browser puts each part of a row on a line of its own.
 */
function getRowTexts(canvas: StoryCanvas): string[] {
  const rows = canvas.getAllByRole<HTMLElement>('option')
  return rows.map((row) => row.innerText.split('\n').filter(Boolean).join(' | '))
}

const CHOOSE_FILE_TEXTS = 'Choose a .torrent file | Or drop it anywhere on the page'
// The palette without a target ends with this row for an empty text.
const ADD_SERIES_TEXTS = 'Add a series or a movie | Find a series in Sonarr or a movie in Radarr'
const SETTINGS_TEXTS = 'Settings'
const RELEASE_GROUP = 'Find another release'
// One row for each season of a followed series of the fixture that has a missing episode.
const MOONLIT_HARBOR_SEASON_NAME = 'Moonlit Harbor, season 1 1 missing: S01E05'
const MOONLIT_HARBOR_SEASON_TEXTS = 'Moonlit Harbor, season 1 | 1 missing: S01E05'
const PAPER_LANTERNS_SEASON_TEXTS = 'Paper Lanterns, season 2 | 1 missing: S02E03'
const NEWEST_TORRENT_TEXTS = 'Moonlit Harbor S01 1080p WEB-DL | ongoarr, 4.3 GB, 42% downloaded'
const FIVE_NEWEST_TORRENT_TEXTS = [
  NEWEST_TORRENT_TEXTS,
  'Paper Lanterns S02 1080p | ongoarr, 734 MB, 100% downloaded',
  'Glass Orchard 01-12 BDRip | No category, 4.3 GB, 100% downloaded',
  'Tin Lighthouse S01 | ongoarr, 4.3 GB, 100% downloaded',
  'Copper Sky S03 | ongoarr, 4.3 GB, 100% downloaded',
]

export const EmptyText: Story = {
  args: { torrentList: LOADED_LIST },
  play: async ({ canvas }) => {
    const palette = within(await findPalette(canvas))
    for (const group of ['Add', RELEASE_GROUP, TORRENT_GROUP]) await expect(palette.getByText(group)).toBeVisible()
    // The group of the torrents has the 5 newest of the 10 torrents.
    await expect(getRowTexts(canvas)).toEqual([
      CHOOSE_FILE_TEXTS,
      MOONLIT_HARBOR_SEASON_TEXTS,
      PAPER_LANTERNS_SEASON_TEXTS,
      ...FIVE_NEWEST_TORRENT_TEXTS,
      ADD_SERIES_TEXTS,
      SETTINGS_TEXTS,
    ])
    const seasonRow = palette.getByRole('option', { name: MOONLIT_HARBOR_SEASON_NAME })
    await expect(within(seasonRow).getByRole('presentation')).toBeVisible()
    await expect(palette.getByRole('option', { name: CHOOSE_FILE_NAME })).toHaveAttribute('aria-selected', 'true')
    await expect(palette.getByRole('option', { name: NEWEST_TORRENT_NAME })).toBeVisible()
    // The group 'Go to' needs a text, and only a valid link gives the chip.
    await expect(palette.queryByText('Go to')).toBeNull()
    await expect(palette.queryByText(/ link$| topic$/)).toBeNull()
    await expect(getTextField(canvas)).toHaveAttribute('aria-expanded', 'true')
  },
}

export const TheSettingsRowHasOneLineCenteredBesideItsIcon: Story = {
  args: { torrentList: LOADED_LIST },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const palette = within(await findPalette(canvas))
    // Each of these words finds the row.
    for (const word of ['settings', 'keys', 'address']) {
      await user.clear(getTextField(canvas))
      await user.type(getTextField(canvas), word)
      await expect(palette.getByRole('option', { name: 'Settings' })).toBeVisible()
    }

    const row = palette.getByRole('option', { name: 'Settings' })
    const middle = (element: Element) => element.getBoundingClientRect().top + element.getBoundingClientRect().height / 2
    await expect(row.querySelector('.palette-row-sub')).toBeNull()
    await expect(Math.abs(middle(row.querySelector('.palette-row-tile')!) - middle(within(row).getByText('Settings')))).toBeLessThanOrEqual(0.5)
  },
}

export const TypedText: Story = {
  args: { torrentList: LOADED_LIST },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const palette = within(await findPalette(canvas))

    await user.keyboard('or')

    // The text is a part of 'torrent', of 'Harbor', of 'Orchard' and of 'Add a series or a movie'. The title
    // 'Paper Lanterns' does not contain it.
    const goToRow = await palette.findByRole('option', { name: 'Moonlit Harbor Show the followed series' })
    await expect(getRowTexts(canvas)).toEqual([
      CHOOSE_FILE_TEXTS,
      MOONLIT_HARBOR_SEASON_TEXTS,
      NEWEST_TORRENT_TEXTS,
      'Glass Orchard 01-12 BDRip | No category, 4.3 GB, 100% downloaded',
      'Moonlit Harbor | Show the followed series',
      ADD_SERIES_TEXTS,
    ])
    await expect(palette.getByRole('option', { name: CHOOSE_FILE_NAME })).toHaveAttribute('aria-selected', 'true')
    for (const group of ['Add', RELEASE_GROUP, TORRENT_GROUP, 'Go to', 'Library']) {
      await expect(palette.getByText(group)).toBeVisible()
    }
    await expect(within(goToRow).getByRole('presentation')).toBeVisible()

    await user.keyboard('{Backspace}{Backspace}lantern')

    // The typed text filters the group 'Add' too.
    await waitFor(() => expect(palette.getAllByRole('option')).toHaveLength(3))
    await expect(getRowTexts(canvas)).toEqual([
      PAPER_LANTERNS_SEASON_TEXTS,
      'Paper Lanterns S02 1080p | ongoarr, 734 MB, 100% downloaded',
      'Paper Lanterns | Show the followed series',
    ])
    await expect(palette.queryByText('Add')).toBeNull()

    await user.keyboard(`${'{Backspace}'.repeat(7)}ONGOARR`)

    // The text matches the category of 9 torrents. The group holds the 8 newest of them.
    await waitFor(() => expect(palette.getAllByRole('option')).toHaveLength(8))
    await expect(palette.getByRole('option', { name: NEWEST_TORRENT_NAME })).toHaveAttribute('aria-selected', 'true')
    await expect(palette.getByRole('option', { name: /^Salt Meadow S01/ })).toBeVisible()
    await expect(palette.queryByRole('option', { name: /^Quiet Bridge S04/ })).toBeNull()
    await expect(palette.queryByRole('option', { name: /^Glass Orchard/ })).toBeNull()
    await expect(palette.queryByText(RELEASE_GROUP)).toBeNull()
    await expect(palette.queryByText('Go to')).toBeNull()
  },
}

const SEARCH_ROW_NAME = 'Search the providers for Moonlit Harbor Season 1.'
const SEARCH_ROW_TEXTS = 'Search the providers for Moonlit Harbor | Season 1.'
const TARGET_BAR_TEXT = 'Adding a source to Moonlit Harbor'

export const WithATargetSeries: Story = {
  args: { targetSeriesId: 101 },
  play: async ({ canvas }) => {
    const palette = within(await findPalette(canvas))
    const bar = palette.getByText(TARGET_BAR_TEXT).getBoundingClientRect()
    await expect(palette.getByRole('button', { name: 'Search everything' })).toBeVisible()
    // The poster is the only image of the palette, because no row has a poster with a target series.
    const images = palette.getAllByRole('presentation').filter((element) => element.tagName === 'IMG')
    await expect(images).toHaveLength(1)
    await expect(images[0]).toBeVisible()
    await expect(getTextField(canvas).getBoundingClientRect().bottom).toBeLessThanOrEqual(bar.top)
    const list = canvas.getByRole('listbox', { name: 'Actions' })
    await expect(bar.bottom).toBeLessThanOrEqual(list.getBoundingClientRect().top)
    await expect(getTextField(canvas)).toHaveFocus()
  },
}

export const WithATargetSeriesTheGroupAddSearchesTheIndexers: Story = {
  args: { targetSeriesId: 101, torrentList: LOADED_LIST },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const palette = within(await findPalette(canvas))
    await expect(getRowTexts(canvas)).toEqual([SEARCH_ROW_TEXTS, CHOOSE_FILE_TEXTS, ...FIVE_NEWEST_TORRENT_TEXTS])
    await expect(palette.getByText('Add')).toBeVisible()
    await expect(palette.getByText(TORRENT_GROUP)).toBeVisible()
    await expect(palette.queryByText(RELEASE_GROUP)).toBeNull()
    await expect(palette.getByRole('option', { name: SEARCH_ROW_NAME })).toHaveAttribute('aria-selected', 'true')

    await user.keyboard('moonlit')

    // The text is a part of the title of a followed series and of a torrent. The group 'Go to' stays out.
    await waitFor(() => expect(getRowTexts(canvas)).toEqual([SEARCH_ROW_TEXTS, NEWEST_TORRENT_TEXTS]))
    await expect(palette.queryByText('Go to')).toBeNull()

    await user.keyboard('{Enter}')

    const action = { kind: 'findRelease', seriesId: 101, seasonNumber: 1 }
    await waitFor(() => expect(args.onRun).toHaveBeenCalledWith(action))
    await expect(args.onRun).toHaveBeenCalledTimes(1)
  },
}

export const SearchEverythingRemovesTheTargetAndPutsTheFocusIntoTheTextField: Story = {
  args: { targetSeriesId: 101 },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const palette = within(await findPalette(canvas))
    await expect(palette.getByRole('option', { name: SEARCH_ROW_NAME })).toHaveAttribute('aria-selected', 'true')

    await user.click(palette.getByRole('button', { name: 'Search everything' }))

    await expect(args.onClearTarget).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(palette.queryByText(TARGET_BAR_TEXT)).toBeNull())
    await expect(palette.queryByRole('button', { name: 'Search everything' })).toBeNull()
    await expect(getTextField(canvas)).toHaveFocus()
    const textsWithoutTarget = [
      CHOOSE_FILE_TEXTS,
      MOONLIT_HARBOR_SEASON_TEXTS,
      PAPER_LANTERNS_SEASON_TEXTS,
      ADD_SERIES_TEXTS,
      SETTINGS_TEXTS,
    ]
    await expect(getRowTexts(canvas)).toEqual(textsWithoutTarget)
    // The row 'Moonlit Harbor, season 1' runs the same action as the row that was selected before.
    await expect(palette.getByRole('option', { name: CHOOSE_FILE_NAME })).toHaveAttribute('aria-selected', 'true')
    await expect(palette.getByRole('option', { name: MOONLIT_HARBOR_SEASON_NAME })).toHaveAttribute(
      'aria-selected',
      'false',
    )
    await expect(args.onRun).not.toHaveBeenCalled()
    await expect(args.onClose).not.toHaveBeenCalled()
  },
}

export const ValidJackettLink: Story = {
  args: { query: JACKETT_LINK },
  play: async ({ canvas }) => {
    await expectLinkRowAlone(canvas, 'Jackett link', 'Preview the Jackett link jackett.example')
  },
}

export const ValidTopicLink: Story = {
  args: { query: TOPIC_LINK },
  play: async ({ canvas }) => {
    await expectLinkRowAlone(
      canvas,
      'rutracker topic',
      'Preview the rutracker topic Topic 7700001. It can be followed for new episodes.',
    )
  },
}

export const ValidTorrentLink: Story = {
  args: { query: TORRENT_LINK },
  play: async ({ canvas }) => {
    await expectLinkRowAlone(canvas, 'Torrent link', 'Preview the torrent link files.example')
  },
}

export const ValidMagnetLinkWithAName: Story = {
  // The name inside the link is the title of a followed series, and qBittorrent has torrents.
  // With a valid link the list has no other group.
  args: { query: MAGNET_LINK, torrentList: LOADED_LIST },
  play: async ({ canvas, userEvent, args }) => {
    await expectLinkRowAlone(
      canvas,
      'Magnet link',
      'Preview the magnet link Moonlit Harbor S01 [1080p]. This can take up to 90 seconds.',
    )

    await (await getUser(userEvent)).keyboard('{Enter}')

    const input = { kind: 'magnet', url: MAGNET_LINK }
    const action = { kind: 'previewTorrent', input, infoHash: INFO_HASH, name: 'Moonlit Harbor S01 [1080p]' }
    await waitFor(() => expect(args.onRun).toHaveBeenCalledWith(action))
  },
}

export const ValidMagnetLinkWithoutAName: Story = {
  args: { query: MAGNET_LINK_WITHOUT_NAME },
  play: async ({ canvas }) => {
    await expectLinkRowAlone(
      canvas,
      'Magnet link',
      'Preview the magnet link The name comes from the swarm. This can take up to 90 seconds.',
    )
  },
}

/**
 * The second line of a row wraps, so the owner can read the words at its end. A text that is cut is wider
 * than its box.
 */
async function expectSecondLineInFull(palette: HTMLElement, row: HTMLElement, lastWords: RegExp) {
  const line = within(row).getByText(lastWords)
  await expect(line).toBeVisible()
  await expect(line.scrollWidth).toBeLessThanOrEqual(line.clientWidth)
  await expect(line.scrollHeight).toBeLessThanOrEqual(line.clientHeight)
  const lineBox = line.getBoundingClientRect()
  const rowBox = row.getBoundingClientRect()
  await expect(lineBox.right).toBeLessThanOrEqual(rowBox.right)
  await expect(lineBox.bottom).toBeLessThanOrEqual(rowBox.bottom)
  await expect(palette.scrollWidth).toBeLessThanOrEqual(palette.clientWidth)
}

// The name has no place where a line can break.
const LONG_NAME = 'Moonlit.Harbor.S01.1080p.DualAudio.MultipleSubtitles.InventedGroup'

export const TheNoteOfAMagnetLinkWithALongNameIsNotCutAt375: Story = {
  args: { query: `${MAGNET_LINK_WITHOUT_NAME}&dn=${LONG_NAME}` },
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas }) => {
    const palette = await findPalette(canvas)
    await expect(window.innerWidth).toBe(375)
    const rowName = `Preview the magnet link ${LONG_NAME}. This can take up to 90 seconds.`

    await expectSecondLineInFull(palette, canvas.getByRole('option', { name: rowName }), /90 seconds\.$/)
  },
}

/** The button that stands in for the page is behind the open palette, where only a script click reaches it. */
function letTheTorrentListArrive(canvas: StoryCanvas) {
  canvas.getByRole<HTMLButtonElement>('button', { name: 'Let the torrent list arrive' }).click()
}

export const TorrentListDuringItsFirstRequest: Story = {
  args: { torrentList: FIRST_REQUEST, followedSeries: SERIES_WITHOUT_STRIPS },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const palette = within(await findPalette(canvas))
    await expect(palette.getByText(TORRENT_GROUP)).toBeVisible()
    await expect(getRowTexts(canvas)).toEqual([CHOOSE_FILE_TEXTS, LOADING_ROW_NAME, ADD_SERIES_TEXTS, SETTINGS_TEXTS])
    const loadingRow = palette.getByRole('option', { name: LOADING_ROW_NAME })
    await expect(loadingRow).toHaveAttribute('aria-disabled', 'true')

    // The arrow keys skip the loading row, and a click does nothing on it.
    await user.keyboard('{ArrowDown}')
    await user.click(loadingRow, { force: true })

    const addSeriesName = 'Add a series or a movie Find a series in Sonarr or a movie in Radarr'
    await expect(palette.getByRole('option', { name: addSeriesName })).toHaveAttribute('aria-selected', 'true')
    await expect(getTextField(canvas)).toHaveFocus()
    await expect(args.onRun).not.toHaveBeenCalled()
    await expect(args.onClose).not.toHaveBeenCalled()

    letTheTorrentListArrive(canvas)

    await waitFor(() =>
      expect(getRowTexts(canvas)).toEqual([CHOOSE_FILE_TEXTS, ...FIVE_NEWEST_TORRENT_TEXTS, ADD_SERIES_TEXTS, SETTINGS_TEXTS]),
    )
  },
}

const QBITTORRENT_ERROR_TEXT =
  'qBittorrent cannot be reached (ECONNREFUSED). Check that qBittorrent is running and that its address is correct.'
const ERROR_ROW_NAME = `The torrent list did not load ${QBITTORRENT_ERROR_TEXT} Select this row to try again.`
const FAILED_REQUEST = { errorText: QBITTORRENT_ERROR_TEXT }
const FAILED_LIST = applyTorrentListResult(FIRST_REQUEST, FIRST_REQUEST.requestNumber, FAILED_REQUEST)

export const TorrentListFailed: Story = {
  args: { torrentList: FAILED_LIST, followedSeries: SERIES_WITHOUT_STRIPS },
  play: async ({ canvas, userEvent, args }) => {
    const palette = within(await findPalette(canvas))
    await expect(palette.getByText(TORRENT_GROUP)).toBeVisible()
    await expect(palette.getAllByRole('option')).toHaveLength(4)
    const errorRow = palette.getByRole('option', { name: ERROR_ROW_NAME })
    await expect(errorRow).not.toHaveAttribute('aria-disabled')

    await (await getUser(userEvent)).click(errorRow)

    // The row requests the list again. The palette stays open and shows the loading row of the new request.
    await expect(args.onRun).toHaveBeenCalledWith({ kind: 'loadTorrentList' })
    await expect(args.onRun).toHaveBeenCalledTimes(1)
    await expect(args.onClose).not.toHaveBeenCalled()
    await expect(await palette.findByRole('option', { name: LOADING_ROW_NAME })).toBeVisible()
    await expect(palette.queryByRole('option', { name: ERROR_ROW_NAME })).toBeNull()
    await expect(getTextField(canvas)).toHaveFocus()

    letTheTorrentListArrive(canvas)

    await waitFor(() =>
      expect(getRowTexts(canvas)).toEqual([CHOOSE_FILE_TEXTS, ...FIVE_NEWEST_TORRENT_TEXTS, ADD_SERIES_TEXTS, SETTINGS_TEXTS]),
    )
  },
}

export const TheRetryHintOfALongErrorTextIsNotCutAt375: Story = {
  args: { torrentList: FAILED_LIST },
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas }) => {
    const palette = await findPalette(canvas)
    await expect(window.innerWidth).toBe(375)

    await expectSecondLineInFull(palette, canvas.getByRole('option', { name: ERROR_ROW_NAME }), /to try again\.$/)
  },
}

export const ALoadedTorrentListStaysVisibleDuringALaterRequest: Story = {
  // On the page every opening of the palette starts such a request.
  args: { torrentList: startTorrentsRequest(LOADED_LIST), followedSeries: SERIES_WITHOUT_STRIPS },
  play: async ({ canvas, userEvent, args }) => {
    const palette = within(await findPalette(canvas))
    await expect(getRowTexts(canvas)).toEqual([CHOOSE_FILE_TEXTS, ...FIVE_NEWEST_TORRENT_TEXTS, ADD_SERIES_TEXTS, SETTINGS_TEXTS])
    await expect(palette.queryByRole('option', { name: LOADING_ROW_NAME })).toBeNull()

    // A row of the list of the earlier request runs during the later request.
    await (await getUser(userEvent)).keyboard('{ArrowDown}{Enter}')

    const infoHash = '0000000000000000000000000000000000000001'
    const input = { kind: 'qbittorrent', infoHash }
    const action = { kind: 'previewTorrent', input, infoHash, name: 'Moonlit Harbor S01 1080p WEB-DL' }
    await waitFor(() => expect(args.onRun).toHaveBeenCalledWith(action))
  },
}

export const TheSelectedRowStaysSelectedWhenTheTorrentListArrives: Story = {
  // The text is a part of the names of five torrents, of the titles of two followed series and of 'Add a series or a movie'.
  args: { query: 'er', torrentList: FIRST_REQUEST, followedSeries: SERIES_WITHOUT_STRIPS },
  play: async ({ canvas, userEvent, args }) => {
    await findPalette(canvas)
    const goToRowTexts = [
      'Paper Lanterns | Show the followed series',
      'Unknown series | Show the followed series',
      ADD_SERIES_TEXTS,
      SETTINGS_TEXTS,
    ]
    // The loading row cannot run, so the row of the first followed series is selected.
    await expect(getRowTexts(canvas)).toEqual([LOADING_ROW_NAME, ...goToRowTexts])
    const goToRowName = 'Paper Lanterns Show the followed series'
    await expect(canvas.getByRole('option', { name: goToRowName })).toHaveAttribute('aria-selected', 'true')

    letTheTorrentListArrive(canvas)

    // Five torrent rows now stand before the selected row, so the row has another place in the list.
    await waitFor(() =>
      expect(getRowTexts(canvas)).toEqual([
        'Paper Lanterns S02 1080p | ongoarr, 734 MB, 100% downloaded',
        'Copper Sky S03 | ongoarr, 4.3 GB, 100% downloaded',
        'Winter Atlas S02 | ongoarr, 4.3 GB, 100% downloaded',
        'Amber Tide S01 | ongoarr, 4.3 GB, 100% downloaded',
        'Night Ferry S02 | ongoarr, 4.3 GB, 100% downloaded',
        ...goToRowTexts,
      ]),
    )
    const goToRow = canvas.getByRole('option', { name: goToRowName })
    await expect(getSelectedRow(canvas)).toBe(goToRow)
    await expect(getTextField(canvas)).toHaveAttribute('aria-activedescendant', goToRow.id)

    await (await getUser(userEvent)).keyboard('{Enter}')

    await waitFor(() => expect(args.onRun).toHaveBeenCalledWith({ kind: 'jump', seriesId: 202 }))
  },
}

export const ALinkThatIsNotComplete: Story = {
  args: { query: 'https://' },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const palette = await findPalette(canvas)
    const row = canvas.getByRole('option', { name: NOT_COMPLETE_NAME })
    await expect(canvas.getAllByRole('option')).toHaveLength(1)
    await expect(row).toHaveAttribute('aria-disabled', 'true')
    await expect(getComputedStyle(row).opacity).toBe('0.5')
    await expect(row).toHaveAttribute('aria-selected', 'false')

    // The arrow keys skip the row, and Enter and a click do nothing on it.
    await user.keyboard('{ArrowDown}{ArrowUp}{Enter}')
    await user.click(row, { force: true })

    await expect(row).toHaveAttribute('aria-selected', 'false')
    await expect(getTextField(canvas)).not.toHaveAttribute('aria-activedescendant')
    // The keys act only in the text field, so the press on the row leaves the focus there.
    await expect(getTextField(canvas)).toHaveFocus()
    await expect(args.onClose).not.toHaveBeenCalled()
    await expect(args.onRun).not.toHaveBeenCalled()
    await expect(palette).toBeVisible()
  },
}

const NO_MATCH_TEXT =
  'Nothing matches “winter atlas”. Paste a link, or search by the name of a series or of a torrent.'

export const NoMatch: Story = {
  args: { query: 'winter atlas' },
  play: async ({ canvas }) => {
    const palette = within(await findPalette(canvas))
    await expect(palette.getByText(NO_MATCH_TEXT)).toBeVisible()
    // The text stands in a status region, so assistive technology reads it.
    await expect(palette.getByRole('status')).toHaveTextContent(NO_MATCH_TEXT)
    await expect(palette.queryByRole('option')).toBeNull()
    const textField = getTextField(canvas)
    await expect(textField).toHaveAttribute('aria-expanded', 'false')
    await expect(textField).not.toHaveAttribute('aria-activedescendant')
  },
}

export const TheStatusRegionTellsTheNumberOfRowsOrThatNothingMatches: Story = {
  args: { torrentList: LOADED_LIST },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const palette = within(await findPalette(canvas))
    // The region exists before the owner types, and it says nothing while the text is empty.
    const region = palette.getByRole('status')
    await expect(region).toHaveTextContent('')

    await user.keyboard('or')

    await waitFor(() => expect(region).toHaveTextContent('6 results'))

    await user.keyboard('{Backspace}{Backspace}quiet zebra')

    await waitFor(() => expect(region).toHaveTextContent(/^Nothing matches “quiet zebra”/))
    await expect(palette.getByRole('status')).toBe(region)
  },
}

export const EachGroupIsNamedByItsHeading: Story = {
  args: { torrentList: LOADED_LIST },
  play: async ({ canvas }) => {
    const palette = within(await findPalette(canvas))
    const getGroupRows = (name: string) => within(palette.getByRole('group', { name })).getAllByRole('option')
    await expect(getGroupRows('Add')).toEqual([palette.getByRole('option', { name: CHOOSE_FILE_NAME })])
    await expect(getGroupRows(RELEASE_GROUP)).toHaveLength(2)
    await expect(getGroupRows(TORRENT_GROUP)).toHaveLength(5)
    await expect(getGroupRows('Library')).toHaveLength(1)
    await expect(getGroupRows('Pages')).toHaveLength(1)
    await expect(palette.getAllByRole('option')).toHaveLength(10)
  },
}

export const TheFirstRowIsSelectedOnOpen: Story = {
  args: { isOpen: false, query: 'or' },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await user.click(getOpener(canvas))
    await findPalette(canvas)
    const [firstRow, secondRow] = canvas.getAllByRole('option')
    await expect(firstRow).toHaveAttribute('aria-selected', 'true')
    await expect(getTextField(canvas)).toHaveAttribute('aria-activedescendant', firstRow!.id)

    await user.keyboard('{ArrowDown}')
    await expect(secondRow).toHaveAttribute('aria-selected', 'true')
    await user.keyboard('{Escape}')
    await expectClosedWithFocusOn(canvas, getOpener(canvas))
    await user.click(getOpener(canvas))

    // The palette opens again with its first row selected.
    await findPalette(canvas)
    await expect(canvas.getAllByRole('option')[0]).toHaveAttribute('aria-selected', 'true')
  },
}

const MANY_SERIES = Array.from({ length: 14 }, (_, index) =>
  createFollowedSeries({ seriesId: index + 1, title: `Glass Orchard ${String(index + 1).padStart(2, '0')}` }),
)

export const TheArrowKeysMoveTheSelection: Story = {
  args: { query: 'glass', followedSeries: MANY_SERIES },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await findPalette(canvas)
    const list = canvas.getByRole('listbox', { name: 'Actions' })
    const rows = canvas.getAllByRole('option')
    await expect(rows).toHaveLength(14)
    // The list is longer than its box, so the last row is out of view.
    await expect(rows[13]!.getBoundingClientRect().top).toBeGreaterThan(list.getBoundingClientRect().bottom)

    await user.keyboard('{ArrowDown}')
    await expect(getSelectedRow(canvas)).toBe(rows[1])
    await expect(getTextField(canvas)).toHaveAttribute('aria-activedescendant', rows[1]!.id)

    // The selection wraps at both ends, and the selected row scrolls into view.
    await user.keyboard('{ArrowUp}{ArrowUp}')
    await expect(getSelectedRow(canvas)).toBe(rows[13])
    await waitFor(() =>
      expect(rows[13]!.getBoundingClientRect().bottom).toBeLessThanOrEqual(list.getBoundingClientRect().bottom),
    )
    await user.keyboard('{ArrowDown}')
    await expect(getSelectedRow(canvas)).toBe(rows[0])
    // The first row comes back together with the heading of its group.
    await waitFor(() =>
      expect(canvas.getByText('Go to').getBoundingClientRect().top).toBeGreaterThanOrEqual(
        list.getBoundingClientRect().top,
      ),
    )
    await expect(getTextField(canvas)).toHaveFocus()
  },
}

export const EnterRunsTheSelectedRow: Story = {
  args: { query: 'or' },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await findPalette(canvas)

    await user.keyboard('{ArrowDown}{Enter}')

    // The second row is the row of season 1 of 'Moonlit Harbor' in the group 'Find another release'.
    const action = { kind: 'findRelease', seriesId: 101, seasonNumber: 1 }
    await waitFor(() => expect(args.onRun).toHaveBeenCalledWith(action))
    await expect(args.onRun).toHaveBeenCalledTimes(1)
    await expect(args.onClose).toHaveBeenCalledTimes(1)
    await expect(canvas.queryByRole('dialog')).toBeNull()
  },
}

export const EnterRunsTheRowOfALink: Story = {
  args: { query: ` ${TOPIC_LINK} ` },
  play: async ({ canvas, userEvent, args }) => {
    await findPalette(canvas)

    await (await getUser(userEvent)).keyboard('{Enter}')

    const action = { kind: 'previewLink', url: TOPIC_LINK, linkLabel: 'rutracker topic' }
    await waitFor(() => expect(args.onRun).toHaveBeenCalledWith(action))
  },
}

export const APointerMoveSelectsARow: Story = {
  args: { query: 'or' },
  play: async ({ canvas, userEvent, args }) => {
    await findPalette(canvas)
    const [firstRow, secondRow] = canvas.getAllByRole('option')
    await expect(firstRow).toHaveAttribute('aria-selected', 'true')

    await userEvent.hover(secondRow!)

    await expect(secondRow).toHaveAttribute('aria-selected', 'true')
    await expect(firstRow).toHaveAttribute('aria-selected', 'false')
    await expect(getTextField(canvas)).toHaveAttribute('aria-activedescendant', secondRow!.id)
    // The text field keeps the focus, so the arrow keys continue from the row under the pointer.
    await expect(getTextField(canvas)).toHaveFocus()
    await expect(args.onRun).not.toHaveBeenCalled()
  },
}

export const ARestingPointerSelectsNoRow: Story = {
  args: { query: 'or' },
  play: async ({ canvas }) => {
    await findPalette(canvas)
    const [firstRow, secondRow] = canvas.getAllByRole('option')
    const place = { screenX: 400, screenY: 300 }

    await fireEvent.mouseMove(secondRow!, place)
    await expect(secondRow).toHaveAttribute('aria-selected', 'true')

    // Safari sends a mousemove with the same place to the row that a scroll moved under a resting pointer.
    // Chromium sends no such event, so the story sends it itself.
    await fireEvent.mouseMove(firstRow!, place)
    await expect(secondRow).toHaveAttribute('aria-selected', 'true')

    await fireEvent.mouseMove(firstRow!, { screenX: 400, screenY: 250 })
    await expect(firstRow).toHaveAttribute('aria-selected', 'true')
  },
}

export const AClickRunsTheRowAfterThePaletteLeft: Story = {
  args: { isOpen: false, query: 'or' },
  // The exit takes long here, so that it still runs when the story looks at it.
  decorators: [
    (Story) => (
      <div style={{ '--duration-fast': '5000ms' } as CSSProperties}>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvas, userEvent, args }) => {
    await (await getUser(userEvent)).click(getOpener(canvas))
    const palette = await findPalette(canvas)

    canvas.getByRole<HTMLElement>('option', { name: 'Moonlit Harbor Show the followed series' }).click()

    await waitFor(() => expect(getAnimationNames(palette)).toEqual(['command-palette-leave']))
    const exit = palette.getAnimations()[0]!
    await expect(getAnimationNames(palette, '::backdrop')).toEqual(['dialog-fade-out'])
    await expect(args.onClose).toHaveBeenCalledTimes(1)
    // The row runs only when the palette is closed, so the layer that it opens gets the focus of the page.
    await expect(args.onRun).not.toHaveBeenCalled()
    await expect(palette.open).toBe(true)

    exit.finish()

    await waitFor(() => expect(args.onRun).toHaveBeenCalledWith({ kind: 'jump', seriesId: 101 }))
    await expectClosedWithFocusOn(canvas, getOpener(canvas))
  },
}

export const TheFileChooserRowRunsDuringThePress: Story = {
  args: { isOpen: false },
  play: async ({ canvas, userEvent, args }) => {
    await (await getUser(userEvent)).click(getOpener(canvas))
    const palette = await findPalette(canvas)

    // A call without a pointer returns when the press is handled. The exit animation cannot have ended by then.
    canvas.getByRole<HTMLElement>('option', { name: CHOOSE_FILE_NAME }).click()
    const hasRunDuringThePress = palette.open && args.onRun.mock.calls.length === 1

    // A browser opens its file chooser only during the press, so this row does not wait for the exit.
    await expect(hasRunDuringThePress).toBe(true)
    await expect(args.onRun).toHaveBeenCalledWith({ kind: 'chooseFile' })
    await expect(args.onClose).toHaveBeenCalledTimes(1)
    await expectClosedWithFocusOn(canvas, getOpener(canvas))
    await expect(args.onRun).toHaveBeenCalledTimes(1)
  },
}

export const TheFocusReturnsToTheOpenerAfterALayerThatARowOpened: Story = {
  args: { isOpen: false, query: 'or' },
  // The dialog stands in for the mapper, which a row of the palette opens on the page.
  render: (args) => {
    const [isLayerOpen, setIsLayerOpen] = useState(false)
    return (
      <>
        <CommandPaletteStory
          {...args}
          onRun={(action) => {
            args.onRun(action)
            setIsLayerOpen(true)
          }}
        />
        <Dialog
          isOpen={isLayerOpen}
          ariaLabel="A layer that the row opened"
          closesOnBackdrop
          onClose={() => setIsLayerOpen(false)}
        >
          <Button label="Control of the layer" onClick={() => {}} />
        </Dialog>
      </>
    )
  },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const opener = getOpener(canvas)
    await user.click(opener)
    await findPalette(canvas)

    await user.keyboard('{ArrowDown}{Enter}')

    // The palette is closed before the layer opens, so at most one layer is open.
    const layer = await findOpenDialog(canvas, 'A layer that the row opened')
    await expect(canvas.getAllByRole('dialog')).toHaveLength(1)
    await expect(layer).toContainElement(document.activeElement as HTMLElement)

    await user.keyboard('{Escape}')

    await expectClosedWithFocusOn(canvas, opener)
  },
}

export const LabelAndFocusSignOfTheTextField: Story = {
  play: async ({ canvas, globals }) => {
    await findPalette(canvas)
    const textField = getTextField(canvas)
    await expect(textField).toHaveFocus()
    await expect(textField).toHaveAttribute('placeholder', 'Paste a link or type a series title')
    // An accent line under the field stands in for the focus ring of the page. The ring has no color here.
    const style = getComputedStyle(textField)
    await expect(style.outlineColor).toBe('rgba(0, 0, 0, 0)')
    if (globals.theme === 'dark') await expect(style.boxShadow).toBe(`${DARK_COLORS.accent} 0px 2px 0px 0px`)

    canvas.getByRole('button', { name: 'Close' }).focus()

    await expect(getComputedStyle(textField).boxShadow).toBe('none')
  },
}

export const FootWithTheKeyHints: Story = {
  play: async ({ canvas }) => {
    const palette = await findPalette(canvas)
    for (const text of ['↑', '↓', 'Move', 'Enter', 'Open', 'Drop a .torrent file anywhere on the page']) {
      await expect(within(palette).getByText(text)).toBeVisible()
    }
    const foot = within(palette).getByText('Drop a .torrent file anywhere on the page').getBoundingClientRect()
    const list = canvas.getByRole('listbox', { name: 'Actions' }).getBoundingClientRect()
    await expect(foot.top).toBeGreaterThanOrEqual(list.bottom)
    await expect(foot.bottom).toBeLessThanOrEqual(palette.getBoundingClientRect().bottom)
  },
}

export const WidthAndPlace: Story = {
  play: async ({ canvas }) => {
    const box = (await findPalette(canvas)).getBoundingClientRect()
    await expect([window.innerWidth, window.innerHeight]).toEqual([1440, 900])
    await expect(box.width).toBe(680)
    // 12 percent of the window height of 900 px, and the same space at the left and at the right.
    await expect(box.top).toBe(108)
    await expect(box.left).toBe(380)
  },
}

export const Below768: Story = {
  globals: { viewport: { value: 'width767', isRotated: false } },
  play: async ({ canvas }) => {
    const box = (await findPalette(canvas)).getBoundingClientRect()
    await expect(window.innerWidth).toBe(767)
    await expect(box.top).toBe(16)
    await expect(box.width).toBe(680)
  },
}

export const NothingLeavesTheWindowAt320: Story = {
  args: { query: TOPIC_LINK },
  globals: { viewport: { value: 'width320', isRotated: false } },
  play: async ({ canvas }) => {
    const palette = await findPalette(canvas)
    const box = palette.getBoundingClientRect()
    await expect([box.left, box.width, box.top]).toEqual([16, 288, 16])
    await expect(palette.scrollWidth).toBeLessThanOrEqual(palette.clientWidth)
    await expect(canvas.getByText('rutracker topic')).toBeVisible()
    const closeButton = canvas.getByRole('button', { name: 'Close' }).getBoundingClientRect()
    await expect(closeButton.right).toBeLessThanOrEqual(box.right)
  },
}

export const EscapeTheBackdropAndTheCloseButtonCloseIt: Story = {
  args: { isOpen: false },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const opener = getOpener(canvas)

    await user.click(opener)
    await findPalette(canvas)
    await user.keyboard('{Escape}')
    await expectClosedWithFocusOn(canvas, opener)
    await expect(args.onClose).toHaveBeenCalledTimes(1)

    await user.click(opener)
    const palette = await findPalette(canvas)
    await clickBackdrop(palette, canvas.getByRole('button', { name: 'Control behind the palette' }), userEvent)
    await expectClosedWithFocusOn(canvas, opener)
    await expect(args.onClose).toHaveBeenCalledTimes(2)

    await user.click(opener)
    await findPalette(canvas)
    await user.click(canvas.getByRole('button', { name: 'Close' }))
    await expectClosedWithFocusOn(canvas, opener)
    await expect(args.onClose).toHaveBeenCalledTimes(3)
    await expect(args.onRun).not.toHaveBeenCalled()
  },
}

export const TheTextFieldShowsTheFocusInForcedColors: Story = {
  tags: ['forced-colors'],
  play: async ({ canvas }) => {
    await findPalette(canvas)
    if (!(await expectForcedColors())) return
    const textField = getTextField(canvas)
    await expect(textField).toHaveFocus()
    const focusedLook = getDrawnLook(textField)

    canvas.getByRole('button', { name: 'Close' }).focus()

    await expect(getDrawnLook(textField)).not.toBe(focusedLook)
  },
}
