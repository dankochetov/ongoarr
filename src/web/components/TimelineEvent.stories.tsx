import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, waitFor, within } from 'storybook/test'
import type { EpisodeStatus } from '../api'
import { getEventTexts } from '../cards'
import {
  expectCheckmarkInView,
  expectFocusRing,
  expectWhileHovered,
  getIcon,
  getRealUser,
  getUser,
  queryTooltip,
} from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import { FIXTURE_NOW, atLocalTime, createStripEpisode } from '../stories/state-fixture'
import { TimelineEvent } from './TimelineEvent'
import { Tooltip, useTooltip } from './Tooltip'

type EventStoryProps = {
  code: string
  status: EpisodeStatus
  isWatched?: boolean
  tooltipTitle: string
  tooltipBody: string
  ariaLabel: string
  onJump: () => void
}

/** One event with the tooltip group that the timeline gives it, as wide as a day column of the narrowest timeline. */
function EventStory({ tooltipTitle, tooltipBody, ...event }: EventStoryProps) {
  const { openKey, anchorRect, getTargetProps, tooltipPointerProps } = useTooltip<'event'>()
  return (
    <div style={{ padding: '96px 240px' }}>
      <p>Text outside the event</p>
      <div style={{ width: 46 }}>
        <TimelineEvent {...event} isTooltipOpen={openKey === 'event'} tooltipTargetProps={getTargetProps('event')} />
      </div>
      <Tooltip title={tooltipTitle} body={tooltipBody} anchorRect={anchorRect} pointerProps={tooltipPointerProps} />
    </div>
  )
}

const AIR_TIME = atLocalTime(2026, 10, 9, 17, 30)

function createArgs(
  seasonNumber: number,
  episodeNumber: number,
  status: EpisodeStatus,
  facts: Partial<Omit<ReturnType<typeof createStripEpisode>, 'airTime'>> = {},
) {
  const episode = { ...createStripEpisode(episodeNumber, status, AIR_TIME), airTime: AIR_TIME, ...facts }
  return { ...getEventTexts('Moonlit Harbor', seasonNumber, episode, FIXTURE_NOW), status, isWatched: episode.isWatched }
}

const meta = {
  title: 'Primitives/TimelineEvent',
  component: EventStory,
  args: { ...createArgs(2, 7, 'have'), onJump: fn() },
  beforeEach: async () => {
    // The real pointer rests where the story before left it, and a pointer over the event opens its tooltip.
    await (await getRealUser())?.unhover(document.body)
  },
} satisfies Meta<typeof EventStory>

export default meta
type Story = StoryObj<typeof meta>
type PlayContext = Parameters<NonNullable<Story['play']>>[0]

const page = within(document.body)

function getEvent(canvas: PlayContext['canvas']): HTMLElement {
  return canvas.getByRole('button')
}

function queryEventTooltip(): HTMLElement | null {
  return queryTooltip('Moonlit Harbor S02E07')
}

async function expectOpenTooltip() {
  await waitFor(() => expect(queryEventTooltip()).toBeVisible())
}

export const InSonarr: Story = {
  play: async ({ canvas, globals }) => {
    const style = getComputedStyle(getEvent(canvas))
    if (globals.theme === 'dark') await expect(style.backgroundColor).toBe(DARK_COLORS.have)
    await expect(style.backgroundImage).toBe('none')
  },
}

export const Downloading: Story = {
  args: createArgs(2, 7, 'downloading'),
  play: async ({ canvas }) => {
    await expect(getComputedStyle(getEvent(canvas)).backgroundImage).toContain('repeating-linear-gradient')
    await expect(getComputedStyle(getEvent(canvas)).animationName).toBe('status-stripes')
  },
}

export const Missing: Story = {
  args: createArgs(2, 7, 'missing'),
  play: async ({ canvas, globals }) => {
    // The tint has an inner ring.
    const style = getComputedStyle(getEvent(canvas))
    if (globals.theme === 'dark') await expect(style.backgroundColor).toBe(DARK_COLORS.missingTint)
    await expect(style.boxShadow).toContain('inset')
  },
}

export const NotAiredYet: Story = {
  args: createArgs(2, 7, 'upcoming'),
  play: async ({ canvas }) => {
    const style = getComputedStyle(getEvent(canvas))
    await expect(style.backgroundColor).toBe('rgba(0, 0, 0, 0)')
    await expect(style.outlineStyle).toBe('dashed')
  },
}

export const NotMonitored: Story = {
  args: createArgs(2, 7, 'unmonitored'),
  play: async ({ canvas }) => {
    await expect(getComputedStyle(getEvent(canvas)).backgroundImage).toContain('repeating-linear-gradient')
    await expect(getComputedStyle(getEvent(canvas)).animationName).toBe('none')
  },
}

export const ButtonWithTheFullEpisodeCode: Story = {
  play: async ({ canvas }) => {
    const event = getEvent(canvas)
    await expect(event).toHaveTextContent(/^S02E07$/)
    await expect(event.getBoundingClientRect().height).toBe(28)
    await expect(event.getBoundingClientRect().width).toBe(46)
    await expect(event.scrollWidth).toBeLessThanOrEqual(event.clientWidth)
    await expect(getComputedStyle(event).fontFamily).toContain('JetBrains Mono')
  },
}

export const ACodeWithThreeEpisodeDigits: Story = {
  args: createArgs(1, 100, 'have'),
  play: async ({ canvas }) => {
    const event = getEvent(canvas)
    await expect(event).toHaveTextContent(/^S01E100$/)
    await expect(event.scrollWidth).toBeLessThanOrEqual(event.clientWidth)
  },
}

export const ASpecial: Story = {
  args: createArgs(0, 3, 'have'),
  play: async ({ canvas }) => {
    await expect(getEvent(canvas)).toHaveTextContent(/^S00E03$/)
  },
}

export const Hover: Story = {
  play: async ({ canvas, userEvent }) => {
    const event = getEvent(canvas)
    const top = event.getBoundingClientRect().top
    await expectWhileHovered(event, async () => {
      await waitFor(() => expect(event.getBoundingClientRect().top).toBe(top - 1))
    })

    await userEvent.hover(event)
    await expectOpenTooltip()
    await userEvent.unhover(event)
    await waitFor(() => expect(queryEventTooltip()).toBeNull())
  },
}

export const KeyboardFocus: Story = {
  args: createArgs(2, 7, 'upcoming'),
  play: async ({ canvas, userEvent, globals, args }) => {
    await (await getUser(userEvent)).tab()
    // The full focus ring shows also on the look with the dashed line.
    await expectFocusRing(getEvent(canvas), globals.theme)
    await expectOpenTooltip()
    await expect(args.onJump).not.toHaveBeenCalled()
  },
}

export const AClickWithTheMouseJumps: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await (await getUser(userEvent)).click(getEvent(canvas))
    await expect(args.onJump).toHaveBeenCalledTimes(1)
  },
}

export const EnterJumps: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await user.tab()
    await expect(getEvent(canvas)).toHaveFocus()
    await user.keyboard('{Enter}')
    await expect(args.onJump).toHaveBeenCalledTimes(1)
  },
}

export const TheFirstTapOpensTheTooltipAndTheSecondTapJumps: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.pointer({ keys: '[TouchA]', target: getEvent(canvas) })
    await expectOpenTooltip()
    await expect(args.onJump).not.toHaveBeenCalled()

    await userEvent.pointer({ keys: '[TouchA]', target: getEvent(canvas) })
    await expect(args.onJump).toHaveBeenCalledTimes(1)
  },
}

export const ATapOutsideClosesTheTooltipWithoutAJump: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.pointer({ keys: '[TouchA]', target: getEvent(canvas) })
    await expectOpenTooltip()
    await userEvent.pointer({ keys: '[TouchA]', target: canvas.getByText('Text outside the event') })
    await waitFor(() => expect(queryEventTooltip()).toBeNull())

    // The tooltip is closed, so the next tap on the event is a first tap again.
    await userEvent.pointer({ keys: '[TouchA]', target: getEvent(canvas) })
    await expectOpenTooltip()
    await expect(args.onJump).not.toHaveBeenCalled()
  },
}

export const TooltipText: Story = {
  args: createArgs(2, 7, 'missing'),
  play: async ({ canvas, userEvent }) => {
    await userEvent.hover(getEvent(canvas))
    await expectOpenTooltip()
    await expect(page.getByText('Moonlit Harbor S02E07')).toBeVisible()
    await expect(page.getByText('Fri 9 Oct, 17:30. Missing')).toBeVisible()
  },
}

export const AccessibleName: Story = {
  args: createArgs(2, 7, 'missing'),
  play: async ({ canvas }) => {
    await expect(getEvent(canvas)).toHaveAccessibleName('Moonlit Harbor S02E07, Fri 9 Oct, 17:30. Missing')
  },
}

export const SourceNoteInTheTooltipAndTheAccessibleName: Story = {
  args: createArgs(2, 7, 'have', { winnerName: 'rutracker #2', runnerUpName: 'rutracker #1', leadHours: 3 }),
  play: async ({ canvas, userEvent }) => {
    const body = 'Fri 9 Oct, 17:30. In Sonarr. From rutracker #2, 3 h before rutracker #1'

    await userEvent.hover(getEvent(canvas))

    await expectOpenTooltip()
    await expect(page.getByText(body)).toBeVisible()
    await expect(getEvent(canvas)).toHaveAccessibleName(`Moonlit Harbor S02E07, ${body}`)
  },
}

/** The checkmark stands above the code and inside the event, and it can be seen. */
async function expectWatchedEvent(canvas: PlayContext['canvas'], codeText: string) {
  const event = getEvent(canvas)
  const box = event.getBoundingClientRect()
  await expect([box.width, box.height]).toEqual([46, 28])
  await expect(event).toHaveTextContent(new RegExp(`^${codeText}$`))
  await expect(event.getAttribute('aria-label')?.match(/Watched/g)).toHaveLength(1)
  await expectCheckmarkInView(event)
  const checkmark = getIcon(event, 'check').querySelector('path')!.getBoundingClientRect()
  const digitsTop = box.top + box.height / 2 - parseFloat(getComputedStyle(event).fontSize) * 0.36
  await expect(checkmark.bottom + 1).toBeLessThanOrEqual(digitsTop)
  await expect(checkmark.top).toBeGreaterThanOrEqual(box.top)
  await expect(checkmark.right).toBeLessThanOrEqual(box.right)
}

export const WatchedEventShowsACheckmark: Story = {
  args: createArgs(2, 7, 'have', { isWatched: true }),
  play: async ({ canvas }) => {
    await expectWatchedEvent(canvas, 'S02E07')
    await expect(getEvent(canvas)).toHaveAccessibleName(/In Sonarr\. Watched$/)
  },
}

export const WatchedEventInTheLightTheme: Story = {
  ...WatchedEventShowsACheckmark,
  globals: { theme: 'light' },
}

export const WatchedEventWithThreeEpisodeDigits: Story = {
  args: createArgs(1, 100, 'have', { isWatched: true }),
  play: async ({ canvas }) => {
    await expectWatchedEvent(canvas, 'S01E100')
  },
}

export const WatchedEventKeepsTheFocusRing: Story = {
  args: createArgs(2, 7, 'have', { isWatched: true }),
  play: async ({ canvas, userEvent, globals }) => {
    const user = await getUser(userEvent)
    await user.tab()
    await expectFocusRing(getEvent(canvas), globals.theme)
    await expectOpenTooltip()
    await expect(queryEventTooltip()).toHaveTextContent('Watched')
  },
}
