import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, waitFor, within } from 'storybook/test'
import { getCellTooltip } from '../cards'
import {
  countRunningAnimations,
  expectCheckmarkInView,
  expectFocusRing,
  findAnimation,
  getIcon,
  getUser,
  queryTooltip,
} from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import { FIXTURE_NOW, atLocalTime, createStripEpisode } from '../stories/state-fixture'
import { EpisodeCell } from './EpisodeCell'
import { Tooltip, useTooltip } from './Tooltip'

type CellStoryProps = Omit<Parameters<typeof EpisodeCell>[0], 'tooltipTargetProps'>

/** One cell with the tooltip group that a season strip gives it. */
function CellStory(props: CellStoryProps) {
  const { anchorRect, getTargetProps, tooltipPointerProps } = useTooltip<'cell'>()
  return (
    <div style={{ padding: '96px 240px' }}>
      <p>Text outside the cell</p>
      <EpisodeCell {...props} tooltipTargetProps={getTargetProps('cell')} />
      <Tooltip
        title={props.tooltipTitle}
        body={props.tooltipBody}
        anchorRect={anchorRect}
        pointerProps={tooltipPointerProps}
      />
    </div>
  )
}

/** The texts of the tooltip come from the rule for an episode of season 2, with the facts of the state answer. */
function createArgs(
  number: number,
  status: Parameters<typeof createStripEpisode>[1],
  airTime: string | null,
  facts: Partial<ReturnType<typeof createStripEpisode>> = {},
) {
  const episode = { ...createStripEpisode(number, status, airTime), ...facts }
  const tooltip = getCellTooltip(2, episode, FIXTURE_NOW)
  return { number, status, isWatched: episode.isWatched, tooltipTitle: tooltip.title, tooltipBody: tooltip.body }
}

const AIRED = atLocalTime(2026, 10, 9, 17, 30)

const meta = {
  title: 'Primitives/EpisodeCell',
  component: CellStory,
  args: createArgs(3, 'have', AIRED),
} satisfies Meta<typeof CellStory>

export default meta
type Story = StoryObj<typeof meta>
type PlayContext = Parameters<NonNullable<Story['play']>>[0]

function getCell(canvas: PlayContext['canvas']): HTMLElement {
  return canvas.getByRole('button')
}

async function openByHover({ canvas, userEvent, args }: PlayContext): Promise<HTMLElement> {
  await userEvent.hover(getCell(canvas))
  return waitFor(() => {
    const tooltip = queryTooltip(args.tooltipTitle)
    const isVisible = tooltip !== null && getComputedStyle(tooltip).visibility === 'visible'
    if (!isVisible) throw new Error('No tooltip is visible.')
    return tooltip
  })
}

export const InSonarr: Story = {
  play: async ({ canvas, globals }) => {
    const style = getComputedStyle(getCell(canvas))
    if (globals.theme === 'dark') await expect(style.backgroundColor).toBe(DARK_COLORS.have)
    await expect(style.backgroundImage).toBe('none')
  },
}

export const Downloading: Story = {
  args: createArgs(3, 'downloading', AIRED),
  play: async ({ canvas }) => {
    const cell = getCell(canvas)
    await expect(getComputedStyle(cell).backgroundImage).toContain('repeating-linear-gradient')
    await expect(getComputedStyle(cell).boxShadow).toContain('inset')
    await expect(countRunningAnimations(cell)).toBe(1)
  },
}

export const Missing: Story = {
  args: createArgs(3, 'missing', AIRED),
  play: async ({ canvas }) => {
    const style = getComputedStyle(getCell(canvas))
    // A red tint with an inner ring of 2 px.
    await expect(style.boxShadow).toMatch(/0px 0px 0px 2px inset$/)
    await expect(style.backgroundImage).toBe('none')
  },
}

export const NotAiredYet: Story = {
  args: createArgs(3, 'upcoming', atLocalTime(2026, 10, 16, 17, 30)),
  play: async ({ canvas }) => {
    const style = getComputedStyle(getCell(canvas))
    await expect(style.outlineStyle).toBe('dashed')
    await expect(style.outlineWidth).toBe('1px')
    await expect(style.backgroundColor).toBe('rgba(0, 0, 0, 0)')
  },
}

export const NotMonitored: Story = {
  args: createArgs(3, 'unmonitored', AIRED),
  play: async ({ canvas }) => {
    const style = getComputedStyle(getCell(canvas))
    await expect(style.backgroundImage).toContain('repeating-linear-gradient')
    await expect(style.boxShadow).toBe('none')
  },
}

export const ButtonWithATwoDigitNumber: Story = {
  play: async ({ canvas }) => {
    const box = getCell(canvas).getBoundingClientRect()
    await expect([box.width, box.height]).toEqual([28, 32])
    await expect(getCell(canvas)).toHaveTextContent(/^03$/)
  },
}

export const JustImported: Story = {
  args: { isJustImported: true, onLandingEnd: fn() },
  play: async ({ canvas, args }) => {
    const landing = await waitFor(() => {
      const animation = findAnimation(getCell(canvas), 'episode-cell-land')
      if (animation === undefined) throw new Error('The cell does not land.')
      return animation
    })
    landing.pause()
    const timing = landing.effect!.getComputedTiming()
    await expect([timing.duration, timing.iterations]).toEqual([900, 1])
    await expect(args.onLandingEnd).not.toHaveBeenCalled()

    landing.finish()

    await waitFor(() => expect(args.onLandingEnd).toHaveBeenCalledTimes(1))
  },
}

export const HoverOpensTheTooltip: Story = {
  args: createArgs(3, 'missing', AIRED),
  play: async (context) => {
    const tooltip = await openByHover(context)
    await expect(tooltip).toHaveTextContent('S02E03')
    // The tooltip stands 8 px above the cell.
    const cell = getCell(context.canvas).getBoundingClientRect()
    await expect(tooltip.getBoundingClientRect().bottom).toBeCloseTo(cell.top - 8, 3)
  },
}

export const KeyboardFocus: Story = {
  args: createArgs(3, 'upcoming', atLocalTime(2026, 10, 16, 17, 30)),
  play: async ({ canvas, userEvent, globals, args }) => {
    const user = await getUser(userEvent)
    await user.tab()
    // The full focus ring shows also on the look with the dashed line.
    await expectFocusRing(getCell(canvas), globals.theme)
    await waitFor(() => expect(queryTooltip(args.tooltipTitle)).toBeVisible())
  },
}

export const TapOpensAndASecondTapCloses: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.pointer({ keys: '[TouchA]', target: getCell(canvas) })
    await waitFor(() => expect(queryTooltip(args.tooltipTitle)).toBeVisible())

    await userEvent.pointer({ keys: '[TouchA]', target: getCell(canvas) })
    await waitFor(() => expect(queryTooltip(args.tooltipTitle)).toBeNull())

    // A tap outside closes an open tooltip too.
    await userEvent.pointer({ keys: '[TouchA]', target: getCell(canvas) })
    await waitFor(() => expect(queryTooltip(args.tooltipTitle)).toBeVisible())
    await userEvent.pointer({ keys: '[TouchA]', target: canvas.getByText('Text outside the cell') })
    await waitFor(() => expect(queryTooltip(args.tooltipTitle)).toBeNull())
  },
}

export const AClickHasNoOtherActionThanTheTooltip: Story = {
  play: async (context) => {
    await openByHover(context)

    // A click and the Enter key change nothing: the tooltip that the hover opened stays open.
    await context.userEvent.click(getCell(context.canvas))
    await context.userEvent.keyboard('{Enter}')

    await expect(queryTooltip(context.args.tooltipTitle)).toBeVisible()
    await expect(getCell(context.canvas)).toHaveTextContent(/^03$/)
  },
}

export const NoAirDate: Story = {
  args: createArgs(8, 'upcoming', null),
  play: async (context) => {
    await expect(getComputedStyle(getCell(context.canvas)).outlineStyle).toBe('dashed')
    const tooltip = await openByHover(context)
    await expect(tooltip).toHaveTextContent('S02E08')
    await expect(tooltip).toHaveTextContent('No air date yet. Not aired yet')
    await expect(tooltip).not.toHaveTextContent('1970')
  },
}

export const TooltipOfAnAiredEpisode: Story = {
  args: createArgs(3, 'missing', AIRED),
  play: async (context) => {
    const tooltip = within(await openByHover(context))
    // The code is the first line, and the air time with the status label is the second line.
    const title = tooltip.getByText('S02E03').getBoundingClientRect()
    const body = tooltip.getByText('Aired Fri 9 Oct, 17:30. Missing').getBoundingClientRect()
    await expect(body.top).toBeGreaterThanOrEqual(title.bottom)
  },
}

export const TooltipOfALaterEpisode: Story = {
  args: createArgs(4, 'upcoming', atLocalTime(2026, 10, 16, 17, 30)),
  play: async (context) => {
    const tooltip = within(await openByHover(context))
    await expect(tooltip.getByText('Airs Fri 16 Oct, 17:30. Not aired yet')).toBeVisible()
  },
}

export const SourceNoteWithAWinner: Story = {
  args: createArgs(3, 'have', AIRED, { winnerName: 'rutracker' }),
  play: async (context) => {
    await expect(await openByHover(context)).toHaveTextContent('Aired Fri 9 Oct, 17:30. In Sonarr. From rutracker')
  },
}

export const SourceNoteWithALead: Story = {
  args: createArgs(3, 'have', AIRED, { winnerName: 'rutracker', runnerUpName: 'exampletracker', leadHours: 3 }),
  play: async (context) => {
    await expect(await openByHover(context)).toHaveTextContent('From rutracker, 3 h before exampletracker')
  },
}

export const SourceNoteWithALeadOfZero: Story = {
  args: createArgs(3, 'have', AIRED, { winnerName: 'rutracker', runnerUpName: 'exampletracker', leadHours: 0 }),
  play: async (context) => {
    await expect(await openByHover(context)).toHaveTextContent('From rutracker, same check as exampletracker')
  },
}

export const SourceNoteOfAMissingEpisode: Story = {
  args: createArgs(3, 'missing', AIRED, { sourcesWith: 1, sourcesTotal: 2 }),
  play: async (context) => {
    const tooltip = await openByHover(context)
    await expect(tooltip).toHaveTextContent('Aired Fri 9 Oct, 17:30. Missing. 1 of 2 sources have it')
  },
}

export const SourceNoteForTwoSourcesOfOneSite: Story = {
  args: createArgs(3, 'have', AIRED, { winnerName: 'rutracker #2' }),
  play: async (context) => {
    await expect(await openByHover(context)).toHaveTextContent('From rutracker #2')
  },
}

export const AccessibleNameHasTheTooltipText: Story = {
  args: createArgs(3, 'missing', AIRED),
  play: async (context) => {
    const tooltip = within(await openByHover(context))
    await expect(tooltip.getByText('S02E03')).toBeVisible()
    await expect(tooltip.getByText('Aired Fri 9 Oct, 17:30. Missing')).toBeVisible()
    await expect(getCell(context.canvas)).toHaveAccessibleName('S02E03, Aired Fri 9 Oct, 17:30. Missing')
  },
}

/**
 * The checkmark of a finished episode and the digits of the cell must not touch. The digits stand in the middle of the
 * cell, and their height is about 0.72 of the font size.
 */
async function expectCheckmarkClearOfTheNumber(cell: HTMLElement) {
  const checkmark = getIcon(cell, 'check').querySelector('path')!.getBoundingClientRect()
  const box = cell.getBoundingClientRect()
  const digitsTop = box.top + box.height / 2 - parseFloat(getComputedStyle(cell).fontSize) * 0.36
  await expect(checkmark.bottom + 1).toBeLessThanOrEqual(digitsTop)
  await expect(checkmark.top).toBeGreaterThanOrEqual(box.top)
  await expect(checkmark.right).toBeLessThanOrEqual(box.right)
}

async function expectWatchedCell(canvas: PlayContext['canvas'], numberText: string) {
  const cell = getCell(canvas)
  const box = cell.getBoundingClientRect()
  await expect([box.width, box.height]).toEqual([28, 32])
  await expect(cell).toHaveTextContent(new RegExp(`^${numberText}$`))
  await expect(cell.getAttribute('aria-label')?.match(/Watched/g)).toHaveLength(1)
  await expectCheckmarkInView(cell)
  await expectCheckmarkClearOfTheNumber(cell)
}

export const WatchedEpisodeShowsACheckmark: Story = {
  args: createArgs(3, 'have', AIRED, { isWatched: true }),
  play: async ({ canvas }) => {
    await expectWatchedCell(canvas, '03')
    await expect(getCell(canvas)).toHaveAccessibleName('S02E03, Aired Fri 9 Oct, 17:30. In Sonarr. Watched')
  },
}

export const WatchedEpisodeInTheLightTheme: Story = {
  ...WatchedEpisodeShowsACheckmark,
  globals: { theme: 'light' },
}

export const WatchedEpisodeWithThreeDigits: Story = {
  args: createArgs(100, 'have', AIRED, { isWatched: true }),
  play: async ({ canvas }) => {
    await expectWatchedCell(canvas, '100')
  },
}

export const WatchedEpisodeWithThreeDigitsInTheLightTheme: Story = {
  ...WatchedEpisodeWithThreeDigits,
  globals: { theme: 'light' },
}

export const UnwatchedEpisodeShowsNothing: Story = {
  play: async ({ canvas }) => {
    const cell = getCell(canvas)
    await expect(cell.querySelector('.watched-check')).toBeNull()
    await expect(cell.getAttribute('aria-label')).not.toMatch(/atched/)
  },
}

export const WatchedEpisodeStillLands: Story = {
  args: { ...createArgs(3, 'have', AIRED, { isWatched: true }), isJustImported: true, onLandingEnd: fn() },
  play: async ({ canvas, args }) => {
    const landing = await waitFor(() => {
      const animation = findAnimation(getCell(canvas), 'episode-cell-land')
      if (animation === undefined) throw new Error('The cell does not land.')
      return animation
    })
    landing.finish()
    await waitFor(() => expect(args.onLandingEnd).toHaveBeenCalledTimes(1))
    await expect(getIcon(getCell(canvas), 'check')).toBeVisible()
  },
}

export const WatchedEpisodeShowsTheFocusRingAndTheTooltip: Story = {
  args: createArgs(3, 'have', AIRED, { isWatched: true }),
  play: async ({ canvas, userEvent, globals, args }) => {
    const user = await getUser(userEvent)
    await user.tab()
    await expectFocusRing(getCell(canvas), globals.theme)
    const tooltip = await waitFor(() => {
      const found = queryTooltip(args.tooltipTitle)
      if (found === null) throw new Error('No tooltip is open.')
      return found
    })
    await expect(tooltip).toHaveTextContent('Aired Fri 9 Oct, 17:30. In Sonarr. Watched')
    await expect(tooltip.textContent?.match(/Watched/g)).toHaveLength(1)
  },
}
