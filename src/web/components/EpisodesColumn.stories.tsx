import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fn, within } from 'storybook/test'
import type { EpisodeStatus, PreviewAnswer } from '../api'
import { getColumnSeasons } from '../episode-rows'
import { applyMapperAction } from '../mapper-actions'
import type { MapperAction } from '../mapper-actions'
import {
  expectFocusRing,
  expectNotCovered,
  expectWhileHovered,
  getEpisodeList,
  getEpisodeRow,
  getRealUser,
  getSeasonHeader,
  getUser,
} from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import {
  SEASON_FOLDERS_PREVIEW,
  SEASON_ONE_CHOSEN_PREVIEW,
  createLoadedMapper,
  getNumberedPath,
} from '../stories/preview-fixture'
import { EpisodesColumn } from './EpisodesColumn'

type EpisodesColumnStoryProps = {
  preview: PreviewAnswer
  /** The actions of the owner before the story starts, like a press on a port of the file tree. */
  earlierActions?: readonly MapperAction[]
  onAction: (action: MapperAction) => void
}

/** The episodes column of a preview with the mapper state behind it, so that a press changes the column. */
function EpisodesColumnStory({ preview, earlierActions = [], onAction }: EpisodesColumnStoryProps) {
  const [state, setState] = useState(() => earlierActions.reduce(applyMapperAction, createLoadedMapper(preview)))
  const { step } = state
  if (step.kind !== 'loaded') return null
  return (
    <div style={{ display: 'grid', width: 440, height: 480 }}>
      <EpisodesColumn
        seriesTitle="Moonlit Harbor"
        seasons={getColumnSeasons(step)}
        collapsedSeasons={step.mapping.collapsedSeasons}
        highlightedCode={step.mapping.highlightedCode}
        armedPort={step.mapping.armedPort}
        onAction={(action) => {
          onAction(action)
          setState((current) => applyMapperAction(current, action))
        }}
      />
    </div>
  )
}

function createEpisodes(seasonNumber: number, count: number, status: EpisodeStatus): PreviewAnswer['episodes'] {
  const pad = (number: number) => String(number).padStart(2, '0')
  return Array.from({ length: count }, (_, index) => ({
    seasonNumber,
    episodeNumber: index + 1,
    code: `S${pad(seasonNumber)}E${pad(index + 1)}`,
    status,
    absoluteNumber: seasonNumber === 0 ? null : index + 1,
  }))
}

/** A preview without files. The mapper opens it with every season collapsed. */
function createPreview(episodes: PreviewAnswer['episodes']): PreviewAnswer {
  return { ...SEASON_FOLDERS_PREVIEW, files: [], episodes }
}

/** Each press toggles a season, so it expands only a season that starts collapsed. */
function expandSeasons(...seasonNumbers: number[]): MapperAction[] {
  return seasonNumbers.map((seasonNumber) => ({ kind: 'toggleSeason', seasonNumber }))
}

const meta = {
  title: 'Composites/EpisodesColumn',
  component: EpisodesColumnStory,
  args: { preview: SEASON_FOLDERS_PREVIEW, onAction: fn() },
  globals: { viewport: { value: 'width1440', isRotated: false } },
  beforeEach: async () => {
    // The real pointer rests where the story before left it, and a row under the pointer has another background.
    await (await getRealUser())?.unhover(document.body)
  },
} satisfies Meta<typeof EpisodesColumnStory>

export default meta
type Story = StoryObj<typeof meta>

/** The titles of the season headers, from top to bottom. */
function getSeasonTitles(canvas: StoryCanvas): string[] {
  const titles = within(getEpisodeList(canvas)).getAllByText(/^(Season \d+|Specials)$/)
  return titles.map((title) => title.textContent)
}

function queryEpisodeRows(canvas: StoryCanvas, seasonCode: string): HTMLElement[] {
  return canvas.queryAllByRole('button', { name: new RegExp(`^${seasonCode}E\\d\\d,`) })
}

export const ColumnHeadSonarrWithTheSeriesTitle: Story = {
  play: async ({ canvas }) => {
    const column = canvas.getByRole('region', { name: 'Sonarr' })
    const head = within(column).getByRole('heading', { name: 'Sonarr Moonlit Harbor' })
    await expect(within(head).getByText('Moonlit Harbor')).toBeVisible()
    await expect(head.getBoundingClientRect().height).toBe(44)
    // The head stays in place, and the seasons scroll under it.
    const list = getEpisodeList(canvas)
    await expect(list.scrollHeight).toBeGreaterThan(list.clientHeight)
    await expect(list.getBoundingClientRect().top).toBe(head.getBoundingClientRect().bottom)
  },
}

export const SeasonsInSeriesOrderWithTheSpecialsLast: Story = {
  args: {
    preview: createPreview([
      ...createEpisodes(10, 2, 'upcoming'),
      ...createEpisodes(0, 1, 'have'),
      ...createEpisodes(9, 2, 'missing'),
    ]),
    earlierActions: expandSeasons(9, 10, 0),
  },
  play: async ({ canvas }) => {
    await expect(getSeasonTitles(canvas)).toEqual(['Season 9', 'Season 10', 'Specials'])
    const rows = within(getEpisodeList(canvas)).getAllByRole('button', { name: /^S\d\dE\d\d,/ })
    await expect(rows.map((row) => row.getAttribute('aria-label'))).toEqual([
      'S09E01, #1, Missing',
      'S09E02, #2, Missing',
      'S10E01, #1, Not aired yet',
      'S10E02, #2, Not aired yet',
      'S00E01, In Sonarr',
    ])
    // The season has two missing episodes, and no file is linked to them.
    await expect(getSeasonHeader(canvas, 'Season 9')).toHaveTextContent('2 episodes, 0 of 2 missing covered')
    await expect(getSeasonHeader(canvas, 'Specials')).toHaveTextContent(/1 episode$/)
  },
}

export const OneSeasonCollapsed: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const seasonOne = getSeasonHeader(canvas, 'Season 1')
    await expect(queryEpisodeRows(canvas, 'S01')).toHaveLength(12)

    await user.click(seasonOne)

    await expect(args.onAction).toHaveBeenLastCalledWith({ kind: 'toggleSeason', seasonNumber: 1 })
    await expect(seasonOne).toHaveAttribute('aria-expanded', 'false')
    await expect(queryEpisodeRows(canvas, 'S01')).toHaveLength(0)
    await expect(queryEpisodeRows(canvas, 'S02')).toHaveLength(12)
    await expect(seasonOne).toHaveTextContent('12 episodes')
    // The header of the next season stands directly under the collapsed header.
    const seasonTwoTop = getSeasonHeader(canvas, 'Season 2').getBoundingClientRect().top
    await expect(seasonTwoTop - seasonOne.getBoundingClientRect().bottom).toBe(12)
    await expect(seasonOne).toHaveFocus()

    await user.click(seasonOne)
    await expect(seasonOne).toHaveAttribute('aria-expanded', 'true')
    await expect(queryEpisodeRows(canvas, 'S01')).toHaveLength(12)
    await expect(seasonOne).toHaveFocus()
  },
}

export const TheSeasonsWithoutLinksStartCollapsed: Story = {
  args: { preview: SEASON_ONE_CHOSEN_PREVIEW },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const seasonTwo = getSeasonHeader(canvas, 'Season 2')
    // Under the numbering 'Season 1' no file is linked to an episode of season 2.
    await expect(getSeasonHeader(canvas, 'Season 1')).toHaveAttribute('aria-expanded', 'true')
    await expect(queryEpisodeRows(canvas, 'S01')).toHaveLength(12)
    await expect(seasonTwo).toHaveAttribute('aria-expanded', 'false')
    await expect(queryEpisodeRows(canvas, 'S02')).toHaveLength(0)

    await user.click(seasonTwo)

    await expect(args.onAction).toHaveBeenLastCalledWith({ kind: 'toggleSeason', seasonNumber: 2 })
    await expect(seasonTwo).toHaveAttribute('aria-expanded', 'true')
    await expect(queryEpisodeRows(canvas, 'S02')).toHaveLength(12)
  },
}

const PATH_OF_07 = getNumberedPath('07')

export const APortIsArmedWithTheCopyCursorAndAnAccentHover: Story = {
  args: { earlierActions: [{ kind: 'togglePort', port: { kind: 'file', id: PATH_OF_07 } }] },
  play: async ({ canvas, userEvent, args, globals }) => {
    const user = await getUser(userEvent)
    const header = canvas.getByRole('button', { name: 'Link the file to Season 1 by its number' })
    const row = canvas.getByRole('button', { name: 'Link to S01E03, #3, In Sonarr, 1 linked file' })
    await expect(canvas.getAllByRole('button', { name: /^Link to S\d\dE\d\d,/ })).toHaveLength(24)
    const getBackground = (target: HTMLElement) => getComputedStyle(target).backgroundColor

    for (const target of [header, row]) {
      await expect(getComputedStyle(target).cursor).toBe('copy')
      const backgroundAtRest = getBackground(target)
      await expectWhileHovered(target, async () => {
        await expect(getBackground(target)).not.toBe(backgroundAtRest)
        // The hover differs from the hover of a row while nothing is armed.
        if (globals.theme === 'dark') await expect(getBackground(target)).not.toBe(DARK_COLORS.surfaceRaised)
      })
    }

    await user.click(row)
    const episode = { seasonNumber: 1, episodeNumber: 3 }
    await expect(args.onAction).toHaveBeenLastCalledWith({ kind: 'linkFile', path: PATH_OF_07, episode })
    await expect(row).toHaveAccessibleName('S01E03, #3, In Sonarr, 2 linked files')
    await expect(row).toHaveAttribute('aria-pressed', 'false')
    await expect(header).toHaveAccessibleName('Season 1 12 episodes')
    for (const target of [header, row]) await expect(getComputedStyle(target).cursor).not.toBe('copy')
  },
}

export const APressOnASeasonHeaderWithAnArmedFileReportsTheRangeAction: Story = {
  args: { earlierActions: [{ kind: 'togglePort', port: { kind: 'file', id: PATH_OF_07 } }] },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const header = canvas.getByRole('button', { name: 'Link the file to Season 1 by its number' })

    await user.click(header)

    await expect(args.onAction).toHaveBeenLastCalledWith({
      kind: 'mapFromPort',
      port: { kind: 'file', id: PATH_OF_07 },
      target: { kind: 'season', seasonNumber: 1 },
    })
    await expect(header).toHaveAttribute('aria-expanded', 'true')
    // The file is mapped by its number and no longer armed, so the rows have their usual names.
    await expect(canvas.getByRole('button', { name: 'S01E07, #7, In Sonarr, 2 linked files' })).toBeVisible()
    await expect(header).toHaveAccessibleName('Season 1 12 episodes')
  },
}

export const TheArrowKeysMoveTheFocusBetweenTheSeasonHeadersAndTheEpisodeRows: Story = {
  args: {
    preview: createPreview([...createEpisodes(1, 3, 'have'), ...createEpisodes(2, 2, 'missing')]),
    earlierActions: expandSeasons(1, 2),
  },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const seasonOne = getSeasonHeader(canvas, 'Season 1')
    const seasonTwo = getSeasonHeader(canvas, 'Season 2')
    await user.tab()
    await expect(seasonOne).toHaveFocus()

    await user.keyboard('{ArrowDown}')
    await expect(getEpisodeRow(canvas, 'S01E01')).toHaveFocus()
    await user.keyboard('{ArrowDown}{ArrowDown}')
    await expect(getEpisodeRow(canvas, 'S01E03')).toHaveFocus()
    // The key goes on from the last row of a season to the header of the next season.
    await user.keyboard('{ArrowDown}')
    await expect(seasonTwo).toHaveFocus()
    await user.keyboard('{ArrowDown}{ArrowDown}')
    await expect(getEpisodeRow(canvas, 'S02E02')).toHaveFocus()
    // The last row has no row below it.
    await user.keyboard('{ArrowDown}')
    await expect(getEpisodeRow(canvas, 'S02E02')).toHaveFocus()

    await user.keyboard('{ArrowUp}{ArrowUp}')
    await expect(seasonTwo).toHaveFocus()
    // Enter collapses the season, and the arrow keys then pass over its rows.
    await user.keyboard('{ArrowUp}{ArrowUp}{ArrowUp}{ArrowUp}')
    await expect(seasonOne).toHaveFocus()
    await user.keyboard('{Enter}')
    await expect(seasonOne).toHaveAttribute('aria-expanded', 'false')
    await user.keyboard('{ArrowDown}')
    await expect(seasonTwo).toHaveFocus()
    await user.keyboard('{ArrowUp}{ArrowUp}')
    await expect(seasonOne).toHaveFocus()
  },
}

export const ARowWithTheKeyboardFocusStaysUnderTheStickySeasonHeader: Story = {
  play: async ({ canvas, userEvent, globals }) => {
    const user = await getUser(userEvent)
    const list = getEpisodeList(canvas)
    const header = getSeasonHeader(canvas, 'Season 1')
    const getTop = (element: HTMLElement) => element.getBoundingClientRect().top
    await user.tab()
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}')
    const row = getEpisodeRow(canvas, 'S01E03')
    await expectFocusRing(row, globals.theme)

    // The list moves until the focused row stands at the place of the header. The header stays on top of it.
    list.scrollTop += getTop(row) - getTop(header)
    await expect(getTop(row)).toBe(getTop(header))
    await expectNotCovered(header)

    // The ring of the first row reaches 4 px above the row. The header ends there, so it covers no part of the ring.
    list.scrollTop = 0
    await user.keyboard('{ArrowUp}{ArrowUp}')
    const firstRow = getEpisodeRow(canvas, 'S01E01')
    await expectFocusRing(firstRow, globals.theme)
    await expect(getTop(firstRow) - header.getBoundingClientRect().bottom).toBe(4)
  },
}

export const TheColumnIsOneStopOfTheTabKeyFor12AndFor200Episodes: Story = {
  render: (args) => (
    <div style={{ display: 'flex', alignItems: 'start', gap: 16 }}>
      <button type="button">Before the columns</button>
      <EpisodesColumnStory
        {...args}
        preview={createPreview(createEpisodes(1, 12, 'have'))}
        earlierActions={expandSeasons(1)}
      />
      <button type="button">Between the columns</button>
      <EpisodesColumnStory
        {...args}
        preview={createPreview([...createEpisodes(1, 100, 'have'), ...createEpisodes(2, 100, 'missing')])}
        earlierActions={expandSeasons(1, 2)}
      />
      <button type="button">After the columns</button>
    </div>
  ),
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const [shortList, longList] = canvas.getAllByRole('group', { name: 'Episodes' })
    await expect(within(shortList!).getAllByRole('button')).toHaveLength(13)
    await expect(within(longList!).getAllByRole('button')).toHaveLength(202)

    await user.tab()
    await expect(canvas.getByRole('button', { name: 'Before the columns' })).toHaveFocus()
    await user.tab()
    await expect(within(shortList!).getByRole('button', { name: /^Season 1 / })).toHaveFocus()
    await user.tab()
    await expect(canvas.getByRole('button', { name: 'Between the columns' })).toHaveFocus()
    await user.tab()
    await expect(within(longList!).getByRole('button', { name: /^Season 1 / })).toHaveFocus()
    // The arrow keys reach every row, and the Tab key leaves the column from any of them.
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}')
    const thirdRow = within(longList!).getByRole('button', { name: /^S01E03,/ })
    await expect(thirdRow).toHaveFocus()
    await user.tab()
    await expect(canvas.getByRole('button', { name: 'After the columns' })).toHaveFocus()
    // The Tab key comes back to the row that had the focus last.
    await user.tab({ shift: true })
    await expect(thirdRow).toHaveFocus()
  },
}

export const ASeriesWithoutEpisodes: Story = {
  args: { preview: createPreview([]) },
  play: async ({ canvas }) => {
    const column = canvas.getByRole('region', { name: 'Sonarr' })
    await expect(within(column).getByText('Sonarr has no episodes for this series.')).toBeVisible()
    await expect(within(column).getByRole('heading', { name: 'Sonarr Moonlit Harbor' })).toBeVisible()
    await expect(canvas.queryByRole('group', { name: 'Episodes' })).toBeNull()
    await expect(within(column).queryByRole('button')).toBeNull()
  },
}

export const TheScrollPositionStaysAfterARedraw: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const list = getEpisodeList(canvas)
    list.scrollTop = 300
    const rowOfS01E12 = getEpisodeRow(canvas, 'S01E12')
    await expectNotCovered(rowOfS01E12)

    // The press highlights the row, which draws the column again.
    await user.click(rowOfS01E12)
    await expect(args.onAction).toHaveBeenLastCalledWith({ kind: 'highlightEpisode', code: 'S01E12' })
    await expect(rowOfS01E12).toHaveAttribute('aria-pressed', 'true')
    await expect(list.scrollTop).toBe(300)

    await user.click(rowOfS01E12)
    await expect(rowOfS01E12).toHaveAttribute('aria-pressed', 'false')
    await expect(list.scrollTop).toBe(300)
  },
}
