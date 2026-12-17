import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, waitFor, within } from 'storybook/test'
import {
  expectFocusRing,
  expectNotCovered,
  expectWhileHovered,
  getCenter,
  getEpisodeList,
  getEpisodeRow,
  getLineOnScreen,
  getRealUser,
  getSeasonHeader,
  getUser,
  isChevronTurned,
  queryLinkLineTitles,
} from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import { createLinesStory } from '../stories/MapperRowsWithState'
import { DARK_COLORS } from '../stories/dark-colors'
import { SEASON_FOLDERS_PREVIEW, createLoadedMapper, getSeasonOneName } from '../stories/preview-fixture'
import { SeasonHeader } from './SeasonHeader'

const meta = {
  title: 'Composites/SeasonHeader',
  component: SeasonHeader,
  args: { seasonNumber: 2, episodeCount: 12, missingCount: 0, coveredCount: 0, isExpanded: true, onPress: fn() },
  // A story with the whole lines view brings its own box.
  decorators: [
    (Story, { parameters }) => (parameters.isWholeTree ? Story() : <div style={{ width: 420 }}>{Story()}</div>),
  ],
  globals: { viewport: { value: 'width1440', isRotated: false } },
  beforeEach: async () => {
    // The real pointer rests where the story before left it, and a header under the pointer has another background.
    await (await getRealUser())?.unhover(document.body)
  },
} satisfies Meta<typeof SeasonHeader>

export default meta
type Story = StoryObj<typeof meta>

function getHeader(canvas: StoryCanvas): HTMLElement {
  return canvas.getByRole('button')
}

export const Expanded: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const header = getHeader(canvas)
    await expect(header).toHaveAccessibleName('Season 2 12 episodes')
    await expect(header).toHaveAttribute('aria-expanded', 'true')
    await expect(isChevronTurned(header)).toBe(false)
    await expect(header.getBoundingClientRect().height).toBe(44)

    await (await getUser(userEvent)).click(header)

    await expect(args.onPress).toHaveBeenCalledTimes(1)
    await expect(header).toHaveFocus()
  },
}

export const Collapsed: Story = {
  args: { isExpanded: false },
  play: async ({ canvas }) => {
    const header = getHeader(canvas)
    await expect(header).toHaveAttribute('aria-expanded', 'false')
    // The chevron points to the right.
    await expect(isChevronTurned(header)).toBe(true)
  },
}

export const MetaWithTheNumberOfEpisodes: Story = {
  args: { episodeCount: 24 },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('24 episodes')).toBeVisible()
  },
}

export const MetaWithOneEpisode: Story = {
  args: { episodeCount: 1 },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('1 episode')).toBeVisible()
  },
}

export const MetaWithTheMissingEpisodesThatAreCovered: Story = {
  args: { missingCount: 3, coveredCount: 2 },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('12 episodes, 2 of 3 missing covered')).toBeVisible()
    await expect(getHeader(canvas)).toHaveAccessibleName('Season 2 12 episodes, 2 of 3 missing covered')
  },
}

export const TitleSpecials: Story = {
  args: { seasonNumber: 0, episodeCount: 2 },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Specials')).toBeVisible()
    await expect(getHeader(canvas)).toHaveAccessibleName('Specials 2 episodes')
  },
}

const NO_BACKGROUND = 'rgba(0, 0, 0, 0)'

export const DropTarget: Story = {
  render: (args) => (
    <>
      <SeasonHeader {...args} />
      <SeasonHeader {...args} isDropTarget />
    </>
  ),
  play: async ({ canvas, globals }) => {
    const [headerAtRest, header] = canvas.getAllByRole('button')
    await expect(getComputedStyle(headerAtRest!).outlineStyle).toBe('none')
    const style = getComputedStyle(header!)
    await expect([style.outlineStyle, style.outlineWidth, style.outlineOffset]).toEqual(['dashed', '2px', '-2px'])
    await expect(header!.getBoundingClientRect().height).toBe(headerAtRest!.getBoundingClientRect().height)
    if (globals.theme === 'dark') await expect(style.outlineColor).toBe(DARK_COLORS.accent)
    await expect(style.backgroundColor).not.toBe(NO_BACKGROUND)
  },
}

export const AFileOrAFolderIsArmedAndTheNameIsTheLinkAction: Story = {
  render: (args) => (
    <>
      <SeasonHeader {...args} armedKind="file" />
      <SeasonHeader {...args} seasonNumber={0} episodeCount={2} isExpanded={false} armedKind="folder" />
    </>
  ),
  play: async ({ canvas, userEvent, args }) => {
    const [headerForFile, headerForFolder] = canvas.getAllByRole('button')
    // One file on a season header is always mapped by its number.
    await expect(headerForFile).toHaveAccessibleName('Link the file to Season 2 by its number')
    await expect(headerForFolder).toHaveAccessibleName('Map the videos of the folder to Specials')
    await expect(within(headerForFile!).getByText('Season 2')).toBeVisible()
    await expect(within(headerForFile!).getByText('12 episodes')).toBeVisible()
    await expect(headerForFile).toHaveAttribute('aria-expanded', 'true')
    await expect(within(headerForFolder!).getByText('Specials')).toBeVisible()
    await expect(headerForFolder).toHaveAttribute('aria-expanded', 'false')

    await (await getUser(userEvent)).click(headerForFile!)

    await expect(args.onPress).toHaveBeenCalledTimes(1)
    await expect(headerForFile).toHaveFocus()
  },
}

const LINES_STORY = createLinesStory(createLoadedMapper(SEASON_FOLDERS_PREVIEW), fn())

export const StickyAtTheTopOfTheScrollingColumn: Story = {
  ...LINES_STORY,
  play: async ({ canvas }) => {
    const list = getEpisodeList(canvas)
    const seasonOne = getSeasonHeader(canvas, 'Season 1')
    const seasonTwo = getSeasonHeader(canvas, 'Season 2')
    const getTop = (element: HTMLElement) => element.getBoundingClientRect().top - list.getBoundingClientRect().top
    await expect(getTop(seasonOne)).toBe(4)

    // The rows of season 1 move under the header of their season, which stays at the top of the list.
    list.scrollTop = 200
    await expect(getTop(seasonOne)).toBe(4)
    await expectNotCovered(seasonOne)
    await expect(getTop(getEpisodeRow(canvas, 'S01E01'))).toBeLessThan(0)

    // The header of the next season takes the place when the rows of season 1 are gone.
    list.scrollTop = 560
    await expect(getTop(seasonOne)).toBeLessThan(0)
    await expect(getTop(seasonTwo)).toBe(4)
    await expectNotCovered(seasonTwo)
  },
}

export const Hover: Story = {
  play: async ({ canvas, globals }) => {
    const header = getHeader(canvas)
    await expectWhileHovered(header, async () => {
      if (globals.theme === 'dark') await expect(getComputedStyle(header).backgroundColor).toBe(DARK_COLORS.surfaceRaised)
    })
    await expect(getComputedStyle(header).backgroundColor).toBe('rgba(0, 0, 0, 0)')
  },
}

export const KeyboardFocusRing: Story = {
  play: async ({ canvas, userEvent, globals }) => {
    await (await getUser(userEvent)).tab()
    await expectFocusRing(getHeader(canvas), globals.theme)
  },
}

/** True when the place lies inside the box, with 1 px around it for the width of a line. */
function isInsideBox({ x, y }: { x: number; y: number }, box: DOMRect): boolean {
  return x >= box.left - 1 && x <= box.right + 1 && y >= box.top - 1 && y <= box.bottom + 1
}

/** How far the drawn end marker reaches from its center: its radius and half of the width of its line. */
function getReach(endMarker: SVGCircleElement): number {
  return endMarker.r.baseVal.value + Number.parseFloat(getComputedStyle(endMarker).strokeWidth) / 2
}

/** No line runs through the header of season 1, and no end marker shares a pixel with it. */
async function expectNothingDrawnOverTheHeader(canvas: StoryCanvas) {
  const header = getSeasonHeader(canvas, 'Season 1').getBoundingClientRect()
  for (const title of queryLinkLineTitles(canvas)) {
    const [name, code] = title.split(' to ') as [string, string]
    const { curve, endMarker } = getLineOnScreen(canvas, name, code)
    // Twenty places along the line stand for the whole line.
    const toScreen = curve.getScreenCTM()!
    for (let step = 0; step <= 20; step += 1) {
      const place = curve.getPointAtLength((curve.getTotalLength() * step) / 20).matrixTransform(toScreen)
      await expect(isInsideBox(place, header)).toBe(false)
    }
    if (endMarker === null) continue
    const [{ y }, reach] = [getCenter(endMarker), getReach(endMarker)]
    const isAwayFromHeader = y + reach <= header.top || y - reach >= header.bottom
    await expect(isAwayFromHeader).toBe(true)
  }
}

export const NoLineAndNoEndMarkerIsDrawnOverTheStickyHeader: Story = {
  ...LINES_STORY,
  play: async ({ canvas }) => {
    const list = getEpisodeList(canvas)
    const hasEndMarker = (episodeNumber: number) =>
      getLineOnScreen(canvas, getSeasonOneName(episodeNumber), `S01E0${episodeNumber}`).endMarker !== null
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    // The rows of S01E01 and S01E02 are above the visible part now, and the row of S01E03 stands under the
    // sticky header of season 1.
    list.scrollTop = 110
    await waitFor(() => expect(hasEndMarker(2)).toBe(false))

    await expectNothingDrawnOverTheHeader(canvas)
    // The line of the covered row ends at the edge of the column, and the first row below the header keeps its
    // end marker.
    await expect([hasEndMarker(3), hasEndMarker(4)]).toEqual([false, true])

    // The list moves until the middle of the row of S01E04 stands 2 px below the header. An end marker there
    // would reach into the header.
    const header = getSeasonHeader(canvas, 'Season 1').getBoundingClientRect()
    const rowOfS01E05 = getEpisodeRow(canvas, 'S01E05')
    list.scrollTop += getCenter(getEpisodeRow(canvas, 'S01E04')).y - (header.bottom + 2)
    // The lines follow the scroll: the line of the next row ends at the middle of that row again.
    await waitFor(() =>
      expect(getLineOnScreen(canvas, getSeasonOneName(5), 'S01E05').end.y).toBeCloseTo(getCenter(rowOfS01E05).y, 0),
    )

    await expectNothingDrawnOverTheHeader(canvas)
    await expect([hasEndMarker(4), hasEndMarker(5)]).toEqual([false, true])
  },
}
