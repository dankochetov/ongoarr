import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, waitFor } from 'storybook/test'
import { applyMapperAction } from '../mapper-actions'
import {
  expectNotCovered,
  getEpisodeList,
  getEpisodeRow,
  getFilePort,
  getOverlap,
  getRealUser,
  getSeasonHeader,
  getUser,
  isInView,
  queryPills,
} from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import { MapperRowsWithState, createLinesStory } from '../stories/MapperRowsWithState'
import { SEASON_FOLDERS_PREVIEW, createLoadedMapper, getSeasonOneName } from '../stories/preview-fixture'
import { MoreLinksPill } from './MoreLinksPill'

const onAction = fn()

const meta = {
  title: 'Primitives/MoreLinksPill',
  component: MoreLinksPill,
  args: { count: 3, column: 'files', direction: 'up', onClick: fn() },
  globals: { viewport: { value: 'width1440', isRotated: false } },
  beforeEach: async () => {
    onAction.mockReset()
    // The real pointer rests where the story before left it, and a pill under the pointer has another background.
    await (await getRealUser())?.unhover(document.body)
  },
} satisfies Meta<typeof MoreLinksPill>

export default meta
type Story = StoryObj<typeof meta>

const SEASON_FOLDERS_MAPPER = createLoadedMapper(SEASON_FOLDERS_PREVIEW)

function getPill(canvas: StoryCanvas, text: string): HTMLElement {
  return canvas.getByRole('button', { name: text })
}

export const HiddenWhenTheCountIs0: Story = {
  args: { count: 0 },
  play: async ({ canvasElement }) => {
    await expect(canvasElement).toBeEmptyDOMElement()
  },
}

export const LinkedFilesAbove: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const pill = getPill(canvas, '3 linked files above')
    await expect(pill.getBoundingClientRect().height).toBe(28)

    await (await getUser(userEvent)).click(pill)

    await expect(args.onClick).toHaveBeenCalledTimes(1)
    await expect(pill).toHaveFocus()
  },
}

export const LinkedFilesBelow: Story = {
  args: { count: 12, direction: 'down' },
  play: async ({ canvas }) => {
    await expect(getPill(canvas, '12 linked files below')).toBeVisible()
  },
}

export const LinkedEpisodesAbove: Story = {
  args: { count: 2, column: 'episodes' },
  play: async ({ canvas }) => {
    await expect(getPill(canvas, '2 linked episodes above')).toBeVisible()
  },
}

export const LinkedEpisodesBelow: Story = {
  args: { count: 24, column: 'episodes', direction: 'down' },
  play: async ({ canvas }) => {
    await expect(getPill(canvas, '24 linked episodes below')).toBeVisible()
  },
}

export const ACountOf1HasTheSingularText: Story = {
  render: (args) => (
    <>
      <MoreLinksPill {...args} count={1} column="files" direction="up" />
      <MoreLinksPill {...args} count={1} column="files" direction="down" />
      <MoreLinksPill {...args} count={1} column="episodes" direction="up" />
      <MoreLinksPill {...args} count={1} column="episodes" direction="down" />
    </>
  ),
  play: async ({ canvas }) => {
    await expect(queryPills(canvas)).toEqual([
      '1 linked file above',
      '1 linked file below',
      '1 linked episode above',
      '1 linked episode below',
    ])
  },
}

export const ThePillCoversNoRowAndNoSeasonHeaderAndTakesNoClickOfThem: Story = {
  ...createLinesStory(SEASON_FOLDERS_MAPPER, onAction),
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const list = getEpisodeList(canvas)
    // Ten files of season 2 and the files 07 to 12 of the folder 'Season 1' stand below the visible part.
    await waitFor(() => expect(queryPills(canvas)).toEqual(['16 linked files below', '9 linked episodes below']))
    // The list moves by 50 px, so that the header of season 2 stands directly above the pills. The row of S01E01
    // is under the sticky header of its season then.
    list.scrollTop = 50
    await waitFor(() =>
      expect(queryPills(canvas)).toEqual([
        '16 linked files below',
        '1 linked episode above',
        '9 linked episodes below',
      ]),
    )

    // A row is drawn only inside the box of its list. A pill outside both lists covers no row and no season header.
    const pills = canvas.getAllByRole('button', { name: /linked (files?|episodes?) (above|below)$/ })
    for (const pill of pills) {
      await expect(getOverlap(pill, list)).toBe(0)
      await expect(getOverlap(pill, canvas.getByRole('list'))).toBe(0)
      await expect(pill.getBoundingClientRect().top - list.getBoundingClientRect().bottom).toBeLessThan(16)
    }

    // The header of season 2 and the row of S01E12 are the last rows of the visible part, next to the pills.
    const seasonTwo = getSeasonHeader(canvas, 'Season 2')
    const rowOfS01E12 = getEpisodeRow(canvas, 'S01E12')
    await expect(list.getBoundingClientRect().bottom - seasonTwo.getBoundingClientRect().bottom).toBeLessThan(16)
    await user.click(seasonTwo)
    await expect(seasonTwo).toHaveAttribute('aria-expanded', 'false')
    await expect(onAction).toHaveBeenLastCalledWith({ kind: 'toggleSeason', seasonNumber: 2 })
    await user.click(rowOfS01E12)
    await expect(rowOfS01E12).toHaveAttribute('aria-pressed', 'true')
    await expect(onAction).toHaveBeenLastCalledWith({ kind: 'highlightEpisode', code: 'S01E12' })
  },
}

export const ListViewWithoutAPill: Story = {
  render: () => (
    <div style={{ display: 'grid', height: 300 }}>
      <MapperRowsWithState state={SEASON_FOLDERS_MAPPER} hasTools={false} onAction={onAction} onOpenPicker={fn()} />
    </div>
  ),
  parameters: { layout: 'fullscreen' },
  play: async ({ canvas }) => {
    // Most linked files stand below the visible part of the list, and the list view counts none of them.
    const list = canvas.getByRole('list')
    await expect(list.scrollHeight).toBeGreaterThan(2 * list.clientHeight)
    await expect(queryPills(canvas)).toEqual([])
  },
}

export const APressScrollsToTheNearestLinkedRowInThatDirection: Story = {
  ...createLinesStory(SEASON_FOLDERS_MAPPER, onAction),
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const episodeList = getEpisodeList(canvas)
    const fileList = canvas.getByRole('list')
    const rowOfS02E01 = getEpisodeRow(canvas, 'S02E01')
    await expect(isInView(rowOfS02E01, episodeList)).toBe(false)

    // The nearest linked episode below the visible part is the first episode of season 2.
    await user.click(await canvas.findByRole('button', { name: '9 linked episodes below' }))

    // That row stands in the middle of the list now. The rows up to S01E08 are above the visible part or under
    // the sticky header of season 1. The rows of S02E08 and S02E09 are still below the visible part, and the end
    // of the list cuts the row of S02E07, so its end marker has no room.
    await waitFor(() => expectNotCovered(rowOfS02E01))
    await waitFor(() =>
      expect(queryPills(canvas)).toEqual([
        '16 linked files below',
        '8 linked episodes above',
        '3 linked episodes below',
      ]),
    )
    // The file list did not move, and the pill kept the focus.
    await expect(fileList.scrollTop).toBe(0)
    await expect(getPill(canvas, '3 linked episodes below')).toHaveFocus()

    // The nearest linked episode above the visible part is S01E08.
    await expect(isInView(getEpisodeRow(canvas, 'S01E09'), episodeList)).toBe(true)
    await user.click(getPill(canvas, '8 linked episodes above'))
    await waitFor(() => expectNotCovered(getEpisodeRow(canvas, 'S01E08')))

    // The file column has its own pills, and a press on one of them moves the file list alone.
    const scrollTopOfEpisodes = episodeList.scrollTop
    await user.click(getPill(canvas, '16 linked files below'))
    await waitFor(() => expect(isInView(getFilePort(canvas, getSeasonOneName(7)), fileList)).toBe(true))
    await expect(fileList.scrollTop).toBeGreaterThan(0)
    await expect(episodeList.scrollTop).toBe(scrollTopOfEpisodes)
  },
}

export const TheFocusGoesToTheShownRowWhenThePillLeaves: Story = {
  // Under the filter 'Missing' the files 08 and 09 are the only rows, and their episodes stand below the visible part.
  ...createLinesStory(applyMapperAction(SEASON_FOLDERS_MAPPER, { kind: 'setFilter', filter: 'missing' }), onAction),
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const pill = await canvas.findByRole('button', { name: '2 linked episodes below' })
    await expect(queryPills(canvas)).toEqual(['2 linked episodes below'])

    await user.click(pill)

    // Both episodes are in view now, so no pill is left. The focus is on the row that the press showed.
    await waitFor(() => expect(queryPills(canvas)).toEqual([]))
    await expect(getEpisodeRow(canvas, 'S02E08')).toHaveFocus()
    await expect(isInView(getEpisodeRow(canvas, 'S02E09'), getEpisodeList(canvas))).toBe(true)
  },
}
