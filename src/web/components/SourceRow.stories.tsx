import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fn, waitFor, within } from 'storybook/test'
import {
  countRunningAnimations,
  expectWhileHovered,
  findAnimation,
  finishAnimationsNamed,
  getIcon,
  getRealUser,
  getUser,
} from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import { FIXTURE_NOW, atLocalTime, createSource } from '../stories/state-fixture'
import { SourceRow } from './SourceRow'

const LONG_NAME =
  'Moonlit Harbor Season 01 Complete 1080p WEB-DL Dual Audio Multiple Subtitles With Extras And Commentary Tracks'
const ERROR_TEXT = 'The torrent of the topic could not be downloaded: the tracker answered 503.'

const meta = {
  title: 'Composites/SourceRow',
  component: SourceRow,
  args: {
    source: createSource(),
    rank: 1,
    sourceCount: 1,
    moves: null,
    isNew: false,
    isExpanded: false,
    isPauseBusy: false,
    isPriorityBusy: false,
    isCheckBusy: false,
    isMoveBusy: false,
    now: FIXTURE_NOW,
    onToggleDetails: fn(),
    onPauseToggle: fn(),
    onSavePriority: fn(async (_priority: number) => true),
    onOpenMapper: fn(),
    onCheck: fn(),
    onMoveUp: fn(),
    onMoveDown: fn(),
    onCopyLink: fn(),
    onRemove: fn(),
  },
  decorators: [(Story) => <ol style={{ width: 720 }}>{Story()}</ol>],
  globals: { viewport: { value: 'width1440', isRotated: false } },
  beforeEach: async () => {
    // The real pointer rests where the story before left it, and a pointer over the release name underlines it.
    await (await getRealUser())?.unhover(document.body)
  },
} satisfies Meta<typeof SourceRow>

export default meta
type Story = StoryObj<typeof meta>

const DISABLED_TEXT = 'Disabled. New episodes from this topic are skipped.'
const NAME = 'Moonlit Harbor S01 1080p WEB-DL'

/** The opacity with which the row draws the element: the product of the opacities from the element up to the row. */
function getDrawnOpacity(canvas: StoryCanvas, element: HTMLElement): number {
  const row = canvas.getAllByRole('listitem')[0]!
  let opacity = 1
  for (let current = element; current !== row; current = current.parentElement!) {
    opacity *= Number(getComputedStyle(current).opacity)
  }
  return opacity
}

export const Normal: Story = {
  play: async ({ canvas }) => {
    // The entry of the row starts with no opacity.
    finishAnimationsNamed('source-row-enter')
    await expect(canvas.getByText('Checked 30 min ago')).toBeVisible()
    await expect(canvas.getByText('Changed 1 d ago')).toBeVisible()
    await expect(canvas.queryByText('The last check failed')).toBeNull()
    await expect(canvas.queryByRole('button', { name: 'Mapping needs a check' })).toBeNull()
    // The details are closed.
    await expect(canvas.getByRole('button', { name: NAME, expanded: false })).toBeVisible()
    await expect(canvas.queryByText(/^Info hash/)).toBeNull()
    await expect(canvas.queryByText('Open the topic page')).toBeNull()
  },
}

export const Disabled: Story = {
  args: { source: createSource({ isPaused: true }) },
  play: async ({ canvas, globals }) => {
    // The entry of the row starts with no opacity.
    finishAnimationsNamed('source-row-enter')
    await expect(canvas.getByText(DISABLED_TEXT)).toBeVisible()
    await expect(canvas.queryByText(/^Checked/)).toBeNull()
    await expect(canvas.queryByText(/^Changed/)).toBeNull()
    // The site tag, the release name, the meta line and the stats are dimmed by the muted text color, which keeps
    // the contrast of a text. No part of the row is drawn with less opacity.
    for (const text of ['exampletracker', NAME, DISABLED_TEXT, 'No episode yet']) {
      const element = canvas.getByText(text)
      await expect(getDrawnOpacity(canvas, element)).toBe(1)
      if (globals.theme === 'dark') await expect(getComputedStyle(element).color).toBe(DARK_COLORS.textMuted)
    }
    const row = canvas.getAllByRole('listitem')[0]!
    if (globals.theme === 'dark') await expect(getComputedStyle(row).backgroundColor).toBe('rgba(0, 0, 0, 0)')
    const button = canvas.getByRole('button', { name: 'Enable the exampletracker source', pressed: true })
    await expect(getDrawnOpacity(canvas, button)).toBe(1)
    const menuButton = canvas.getByRole('button', { name: 'More actions for the exampletracker source' })
    await expect(getDrawnOpacity(canvas, menuButton)).toBe(1)
    await expect(getIcon(button, 'play')).toBeVisible()
    if (globals.theme === 'dark') await expect(getComputedStyle(button).color).toBe(DARK_COLORS.warning)
  },
}

export const DisabledWithAFailedCheck: Story = {
  args: { source: createSource({ isPaused: true, error: ERROR_TEXT }) },
  play: async ({ canvas }) => {
    // The entry of the row starts with no opacity.
    finishAnimationsNamed('source-row-enter')
    await expect(canvas.getByText(DISABLED_TEXT)).toBeVisible()
    await expect(canvas.queryByText('The last check failed')).toBeNull()
    await expect(canvas.queryByText(/^Checked/)).toBeNull()
    await expect(canvas.getByRole('button', { name: 'Enable the exampletracker source', pressed: true })).toBeVisible()
  },
}

export const NeverChecked: Story = {
  args: { source: createSource({ checkedAt: null }) },
  play: async ({ canvas }) => {
    // The entry of the row starts with no opacity.
    finishAnimationsNamed('source-row-enter')
    await expect(canvas.getByText('Not checked yet')).toBeVisible()
    await expect(canvas.queryByText(/^Changed/)).toBeNull()
  },
}

export const FailedCheck: Story = {
  args: { source: createSource({ error: ERROR_TEXT }) },
  play: async ({ canvas, globals }) => {
    // The entry of the row starts with no opacity.
    finishAnimationsNamed('source-row-enter')
    const warning = canvas.getByText('The last check failed')
    await expect(warning).toBeVisible()
    await expect(canvas.getByText('Checked 30 min ago')).toBeVisible()
    await expect(canvas.queryByText(/^Changed/)).toBeNull()
    if (globals.theme === 'dark') await expect(getComputedStyle(warning).color).toBe(DARK_COLORS.warning)
  },
}

const FOUR_DAYS_AGO = atLocalTime(2026, 10, 8, 19, 5)

export const Stalled: Story = {
  args: { source: createSource({ isStalled: true, changedAt: FOUR_DAYS_AGO }) },
  play: async ({ canvas, globals }) => {
    // The entry of the row starts with no opacity.
    finishAnimationsNamed('source-row-enter')
    const warning = canvas.getByText('No change for 4 days')
    await expect(warning).toBeVisible()
    await expect(canvas.getByText('Checked 30 min ago')).toBeVisible()
    await expect(canvas.queryByText(/^Changed/)).toBeNull()
    await expect(canvas.queryByText('The last check failed')).toBeNull()
    if (globals.theme === 'dark') await expect(getComputedStyle(warning).color).toBe(DARK_COLORS.warning)
  },
}

export const FailedCheckAndStalled: Story = {
  args: { source: createSource({ isStalled: true, error: ERROR_TEXT, changedAt: FOUR_DAYS_AGO }) },
  play: async ({ canvas }) => {
    // The entry of the row starts with no opacity.
    finishAnimationsNamed('source-row-enter')
    await expect(canvas.getByText('The last check failed')).toBeVisible()
    await expect(canvas.getByText('Checked 30 min ago')).toBeVisible()
    await expect(canvas.queryByText(/^No change for/)).toBeNull()
  },
}

const MARK_NAME = 'Mapping needs a check'

export const MarkOnANormalRow: Story = {
  args: { source: createSource({ needsMappingCheck: true }) },
  play: async ({ canvas, userEvent, args }) => {
    // The entry of the row starts with no opacity.
    finishAnimationsNamed('source-row-enter')
    const button = canvas.getByRole('button', { name: MARK_NAME })
    await expect(button).toBeVisible()
    await expect(canvas.getByText('Checked 30 min ago')).toBeVisible()
    await expect(canvas.getByText('Changed 1 d ago')).toBeVisible()
    await expect(canvas.queryByText('The last check failed')).toBeNull()
    const name = canvas.getByRole('button', { name: NAME }).getBoundingClientRect()
    await expect(button.getBoundingClientRect().top).toBeGreaterThanOrEqual(name.bottom)

    await userEvent.click(button)

    await expect(args.onOpenMapper).toHaveBeenCalledTimes(1)
  },
}

export const MarkOnADisabledRow: Story = {
  args: { source: createSource({ isPaused: true, needsMappingCheck: true }) },
  play: async ({ canvas, userEvent, args }) => {
    // The entry of the row starts with no opacity.
    finishAnimationsNamed('source-row-enter')
    await expect(canvas.getByText(DISABLED_TEXT)).toBeVisible()
    const button = canvas.getByRole('button', { name: MARK_NAME })
    // The disabled row is dimmed by its text color only, so the button is drawn in full and the owner can still open
    // the mapper.
    await expect(getDrawnOpacity(canvas, button)).toBe(1)

    await userEvent.click(button)

    await expect(args.onOpenMapper).toHaveBeenCalledTimes(1)
  },
}

export const MarkOnARowWithAFailedCheck: Story = {
  args: { source: createSource({ error: ERROR_TEXT, needsMappingCheck: true }) },
  play: async ({ canvas, userEvent, args }) => {
    // The entry of the row starts with no opacity.
    finishAnimationsNamed('source-row-enter')
    await expect(canvas.getByText('The last check failed')).toBeVisible()
    await expect(canvas.getByText('Checked 30 min ago')).toBeVisible()
    const button = canvas.getByRole('button', { name: MARK_NAME })
    await expect(button).toBeVisible()

    await userEvent.click(button)

    await expect(args.onOpenMapper).toHaveBeenCalledTimes(1)
  },
}

export const OneSource: Story = {
  args: { source: createSource({ newestEpisode: { seasonNumber: 1, episodeNumber: 6 }, winCount: 4 }) },
  play: async ({ canvas }) => {
    // The entry of the row starts with no opacity.
    finishAnimationsNamed('source-row-enter')
    // The site tag has no place number, and the stats have no number of wins.
    await expect(canvas.getByRole('listitem')).toHaveTextContent(/^exampletracker(?! #)/)
    await expect(canvas.getAllByRole('term').map((caption) => caption.textContent)).toEqual(['newest'])
  },
}

export const SeveralSources: Story = {
  args: {
    source: createSource({ siteName: 'rutracker', newestEpisode: { seasonNumber: 1, episodeNumber: 6 }, winCount: 4 }),
    rank: 2,
    sourceCount: 3,
  },
  play: async ({ canvas }) => {
    // The entry of the row starts with no opacity.
    finishAnimationsNamed('source-row-enter')
    await expect(canvas.getByText('rutracker #2')).toBeVisible()
    await expect(canvas.getAllByRole('term').map((caption) => caption.textContent)).toEqual(['newest', 'wins'])
    await expect(canvas.getAllByRole('definition').map((value) => value.textContent)).toEqual(['S01E06', '4'])
  },
}

export const NewestEpisodeAsACode: Story = {
  args: { source: createSource({ newestEpisode: { seasonNumber: 2, episodeNumber: 10 } }) },
  play: async ({ canvas }) => {
    // The entry of the row starts with no opacity.
    finishAnimationsNamed('source-row-enter')
    await expect(canvas.getByRole('definition')).toHaveTextContent(/^S02E10$/)
  },
}

export const NoNewestEpisode: Story = {
  args: { source: createSource({ winCount: 1 }), sourceCount: 2 },
  play: async ({ canvas }) => {
    // The entry of the row starts with no opacity.
    finishAnimationsNamed('source-row-enter')
    await expect(canvas.getAllByRole('definition').map((value) => value.textContent)).toEqual(['No episode yet', '1'])
    // The caption of one win is singular.
    await expect(canvas.getAllByRole('term').map((caption) => caption.textContent)).toEqual(['newest', 'win'])
  },
}

export const ReleaseNameAsAButton: Story = {
  args: { source: createSource({ name: LONG_NAME }) },
  play: async ({ canvas, userEvent, args }) => {
    // The entry of the row starts with no opacity.
    finishAnimationsNamed('source-row-enter')
    const button = canvas.getByRole('button', { name: LONG_NAME, expanded: false })
    // The name is cut to one line, and the full name shows on hover.
    await expect(button.scrollWidth).toBeGreaterThan(button.clientWidth)
    await expect(button.getBoundingClientRect().height).toBeLessThan(32)
    await expect(button).toHaveAttribute('title', LONG_NAME)
    await expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(24)

    await userEvent.click(button)

    await expect(args.onToggleDetails).toHaveBeenCalledTimes(1)
  },
}

export const Expanded: Story = {
  args: { source: createSource({ name: LONG_NAME, error: ERROR_TEXT }), isExpanded: true },
  play: async ({ canvas }) => {
    // The entry of the row starts with no opacity.
    finishAnimationsNamed('source-row-enter')
    const row = canvas.getByRole('listitem')
    await expect(canvas.getByRole('button', { name: LONG_NAME, expanded: true })).toBeVisible()
    // The full release name is not cut in the details.
    const fullName = within(row).getAllByText(LONG_NAME).at(-1)!
    await expect(fullName.scrollWidth).toBe(fullName.clientWidth)
    await expect(canvas.getByText('Info hash 0123456789abcdef0123456789abcdef01234567')).toBeVisible()
    await expect(canvas.getByText(ERROR_TEXT)).toBeVisible()
    const link = canvas.getByRole('link', { name: 'Open the topic page' })
    await expect(link).toHaveAttribute('href', 'https://exampletracker.org/forum/viewtopic.php?t=640001')
    await expect(link).toHaveAttribute('target', '_blank')
    await expect(link.getBoundingClientRect().height).toBeGreaterThanOrEqual(24)
  },
}

export const ExpandedWithOnlyTheName: Story = {
  args: { source: createSource({ topicUrl: null, infoHash: null }), isExpanded: true },
  play: async ({ canvas }) => {
    // The entry of the row starts with no opacity.
    finishAnimationsNamed('source-row-enter')
    // The details hold each part only when the source has it.
    await expect(canvas.getAllByText('Moonlit Harbor S01 1080p WEB-DL')).toHaveLength(2)
    await expect(canvas.queryByText(/^Info hash/)).toBeNull()
    await expect(canvas.queryByText('Open the topic page')).toBeNull()
  },
}

export const HoverOnTheReleaseName: Story = {
  play: async ({ canvas, globals }) => {
    // The entry of the row starts with no opacity.
    finishAnimationsNamed('source-row-enter')
    const button = canvas.getByRole('button', { name: 'Moonlit Harbor S01 1080p WEB-DL' })
    await expect(getComputedStyle(button).textDecorationLine).toBe('none')
    await expectWhileHovered(button, async () => {
      await expect(getComputedStyle(button).textDecorationLine).toBe('underline')
      if (globals.theme === 'dark') await expect(getComputedStyle(button).color).toBe(DARK_COLORS.accent)
    })
  },
}

export const EntryAnimationRunsOneTime: Story = {
  args: { isNew: true },
  // The second button gives the row new data, like a refresh of the page does.
  render: (args) => {
    const [checkedAt, setCheckedAt] = useState(args.source.checkedAt)
    return (
      <>
        <SourceRow {...args} source={{ ...args.source, checkedAt }} />
        <li>
          <button type="button" onClick={() => setCheckedAt(atLocalTime(2026, 10, 13, 7, 59))}>
            Refresh the row
          </button>
        </li>
      </>
    )
  },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const row = canvas.getAllByRole('listitem')[0]!
    const entry = findAnimation(row, 'source-row-enter')!
    await expect(entry.effect!.getComputedTiming().iterations).toBe(1)
    entry.finish()
    await waitFor(() => expect(findAnimation(row, 'source-row-enter')).toBeUndefined())

    await user.click(canvas.getByRole('button', { name: 'Refresh the row' }))

    await expect(canvas.getByText('Checked 1 min ago')).toBeVisible()
    await expect(canvas.getAllByRole('listitem')[0]).toBe(row)
    await expect(findAnimation(row, 'source-row-enter')).toBeUndefined()
  },
}

export const ARowThatIsNotNewDoesNotEnter: Story = {
  play: async ({ canvas }) => {
    const row = canvas.getAllByRole('listitem')[0]!
    await expect(findAnimation(row, 'source-row-enter')).toBeUndefined()
    await expect(row).toBeVisible()
  },
}

export const DisableButton: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    // The entry of the row starts with no opacity.
    finishAnimationsNamed('source-row-enter')
    const button = canvas.getByRole('button', { name: 'Disable the exampletracker source', pressed: false })
    await expect(getIcon(button, 'pause')).toBeVisible()

    await user.click(button)

    await expect(args.onPauseToggle).toHaveBeenCalledTimes(1)
    await expect(button).toHaveFocus()
  },
}

export const EnableButton: Story = {
  args: { source: createSource({ isPaused: true }) },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    // The entry of the row starts with no opacity.
    finishAnimationsNamed('source-row-enter')
    const button = canvas.getByRole('button', { name: 'Enable the exampletracker source', pressed: true })

    await user.click(button)

    await expect(args.onPauseToggle).toHaveBeenCalledTimes(1)
    await expect(button).toHaveFocus()
  },
}

export const DisableButtonBusyAndThenEnabledAgain: Story = {
  // The two buttons under the row end the request of the pause button, like an answer of the service does.
  render: (args) => {
    const [isBusy, setIsBusy] = useState(false)
    const [isPaused, setIsPaused] = useState(false)
    const endRequest = (isPausedAfterRequest: boolean) => {
      setIsBusy(false)
      setIsPaused(isPausedAfterRequest)
    }
    return (
      <>
        <SourceRow
          {...args}
          source={{ ...args.source, isPaused }}
          isPauseBusy={isBusy}
          onPauseToggle={() => {
            args.onPauseToggle()
            setIsBusy(true)
          }}
        />
        <li>
          <button type="button" onClick={() => endRequest(false)}>
            Let the request fail
          </button>
          <button type="button" onClick={() => endRequest(true)}>
            Let the request succeed
          </button>
        </li>
      </>
    )
  },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    // The entry of the row starts with no opacity.
    finishAnimationsNamed('source-row-enter')
    const button = canvas.getByRole('button', { name: 'Disable the exampletracker source' })

    await user.click(button)

    await expect(button).toHaveAttribute('aria-busy', 'true')
    await expect(button).toHaveAttribute('aria-disabled', 'true')
    // The one animation that stays is the spinning icon. The hover look of the button ends its transition.
    await waitFor(() => expect(countRunningAnimations(button)).toBe(1))
    await user.keyboard('{Enter}')
    await expect(args.onPauseToggle).toHaveBeenCalledTimes(1)

    // A call without a pointer, so that the focus stays on the pause button.
    canvas.getByRole<HTMLButtonElement>('button', { name: 'Let the request fail' }).click()

    await waitFor(() => expect(button).not.toHaveAttribute('aria-busy'))
    await expect(button).not.toHaveAttribute('aria-disabled')
    await expect(button).toHaveAccessibleName('Disable the exampletracker source')
    await expect(button).toHaveFocus()

    await user.keyboard('{Enter}')
    await expect(args.onPauseToggle).toHaveBeenCalledTimes(2)
    await expect(button).toHaveAttribute('aria-busy', 'true')
    canvas.getByRole<HTMLButtonElement>('button', { name: 'Let the request succeed' }).click()

    await waitFor(() => expect(button).toHaveAccessibleName('Enable the exampletracker source'))
    await expect(button).not.toHaveAttribute('aria-busy')
    await expect(button).toHaveAttribute('aria-pressed', 'true')
    await expect(button).toHaveFocus()
  },
}

const OTHER_SOURCE = createSource({ id: 2, siteName: 'rutracker', label: 'rutracker', name: 'Moonlit Harbor 720p' })

export const FocusOnTheNameButtonAfterAMove: Story = {
  args: { sourceCount: 2, moves: { canMoveUp: true, canMoveDown: true } },
  // The button under the rows gives the list the two rows in the other order, like the state answer after a move.
  render: (args) => {
    const [isMoved, setIsMoved] = useState(false)
    const movedRow = <SourceRow {...args} key="moved" rank={isMoved ? 2 : 1} />
    const otherRow = <SourceRow {...args} key="other" source={OTHER_SOURCE} rank={isMoved ? 1 : 2} />
    return (
      <>
        {isMoved ? [otherRow, movedRow] : [movedRow, otherRow]}
        <li>
          <button type="button" onClick={() => setIsMoved((value) => !value)}>
            Give the next state answer
          </button>
        </li>
      </>
    )
  },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    // The entry of a row starts with no opacity.
    finishAnimationsNamed('source-row-enter')
    const nameButton = canvas.getByRole('button', { name: NAME })
    const menuButton = canvas.getByRole('button', { name: 'More actions for the exampletracker source' })
    const answerButton = canvas.getByRole<HTMLButtonElement>('button', { name: 'Give the next state answer' })

    await user.click(menuButton)
    await user.click(canvas.getByRole('menuitem', { name: 'Move down' }))

    await expect(args.onMoveDown).toHaveBeenCalledTimes(1)
    await expect(nameButton).toHaveFocus()
    // A call without a pointer, so that the focus stays on the name button.
    answerButton.click()
    // The row stands at the second place with its new place number, and its name button still has the focus.
    await waitFor(() => expect(canvas.getByText('exampletracker #2')).toBeVisible())
    await expect(canvas.getAllByRole('listitem')[1]).toContainElement(nameButton)
    await expect(nameButton).toHaveFocus()

    await user.click(menuButton)
    await user.click(canvas.getByRole('menuitem', { name: 'Move up' }))

    await expect(args.onMoveUp).toHaveBeenCalledTimes(1)
    await expect(nameButton).toHaveFocus()
    answerButton.click()
    await waitFor(() => expect(canvas.getByText('exampletracker #1')).toBeVisible())
    await expect(canvas.getAllByRole('listitem')[0]).toContainElement(nameButton)
    await expect(nameButton).toHaveFocus()
  },
}

export const Below768: Story = {
  args: {
    source: createSource({ name: LONG_NAME, siteName: 'rutracker', winCount: 2 }),
    rank: 2,
    sourceCount: 2,
  },
  decorators: [(Story) => <ol style={{ width: 343 }}>{Story()}</ol>],
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas }) => {
    // The entry of the row starts with no opacity.
    finishAnimationsNamed('source-row-enter')
    const row = canvas.getByRole('listitem').getBoundingClientRect()
    const tag = canvas.getByText('rutracker #2').parentElement!.getBoundingClientRect()
    const name = canvas.getByRole('button', { name: LONG_NAME }).getBoundingClientRect()
    const stats = canvas.getAllByRole('definition')[0]!.getBoundingClientRect()
    // The site tag, the release name and the stats stand under each other, each from the left edge of the row.
    await expect(name.top).toBeGreaterThanOrEqual(tag.bottom)
    await expect(stats.top).toBeGreaterThanOrEqual(name.bottom)
    await expect(name.left).toBe(tag.left)
    await expect(stats.left).toBe(name.left)
    await expect(name.height).toBeGreaterThanOrEqual(24)
    // The pause button and the menu stand at the right of the row that holds the stats.
    const pause = canvas.getByRole('button', { name: 'Disable the rutracker source' }).getBoundingClientRect()
    const menu = canvas.getByRole('button', { name: 'More actions for the rutracker source' }).getBoundingClientRect()
    await expect(pause.top).toBeGreaterThanOrEqual(name.bottom)
    await expect(pause.top).toBeLessThan(stats.top)
    await expect(pause.bottom).toBeGreaterThan(stats.bottom)
    await expect(pause.left).toBeGreaterThan(canvas.getAllByRole('definition')[1]!.getBoundingClientRect().right)
    await expect(menu.left).toBe(pause.right)
    await expect(menu.right).toBe(row.right - 8)
    await expect(Math.min(pause.width, pause.height, menu.width, menu.height)).toBeGreaterThanOrEqual(24)
  },
}

export const AddedByTheService: Story = {
  render: (args) => (
    <>
      <SourceRow {...args} source={createSource({ id: 1, addedReason: 'noActiveSource' })} />
      <SourceRow {...args} source={createSource({ id: 2, addedReason: 'stalled' })} />
      <SourceRow {...args} source={createSource({ id: 3, addedReason: 'russianOverEnglish' })} />
      <SourceRow {...args} source={createSource({ id: 4 })} />
    </>
  ),
  play: async ({ canvas }) => {
    // The entry of a row starts with no opacity.
    finishAnimationsNamed('source-row-enter')
    const rows = canvas.getAllByRole('listitem')
    await expect(within(rows[0]!).getByText('Added by the service: no active source for this season.')).toBeVisible()
    await expect(within(rows[1]!).getByText('Added by the service: series stalled.')).toBeVisible()
    await expect(within(rows[2]!).getByText('Added by the service: Russian subtitles over English.')).toBeVisible()
    // A source that the owner added has no reason.
    await expect(within(rows[3]!).queryByText(/^Added by the service/)).toBeNull()
  },
}

const PRIORITY_FIELD = 'Priority of the exampletracker source'
const PRIORITY_MESSAGE = 'Enter a whole number from 0 to 99.'

function getPriorityField(canvas: StoryCanvas) {
  return canvas.getByRole<HTMLInputElement>('spinbutton', { name: PRIORITY_FIELD })
}

export const ThePriorityFieldShowsTheStoredPriority: Story = {
  args: { source: createSource({ priority: 12 }) },
  play: async ({ canvas }) => {
    const field = getPriorityField(canvas)
    await expect(field).toHaveValue(12)
    await expect(field).toHaveAttribute('min', '0')
    await expect(field).toHaveAttribute('max', '99')
    await expect(field).toHaveAttribute('step', '1')
    await expect(field).not.toHaveAccessibleDescription()
  },
}

export const EnterSavesAChangedPriorityOneTime: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const field = getPriorityField(canvas)

    await user.clear(field)
    await user.type(field, '7')
    await user.keyboard('{Enter}')
    await waitFor(() => expect(field).not.toHaveAttribute('aria-busy'))
    // The focus leaves the field after the save. The same value is not saved again.
    await user.tab()

    await expect(args.onSavePriority).toHaveBeenCalledTimes(1)
    await expect(args.onSavePriority).toHaveBeenCalledWith(7)
    await expect(field).toHaveValue(7)
  },
}

export const TheLossOfTheFocusSavesAChangedPriority: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const field = getPriorityField(canvas)

    await user.clear(field)
    await user.type(field, '9')
    await user.tab()

    await expect(args.onSavePriority).toHaveBeenCalledTimes(1)
    await expect(args.onSavePriority).toHaveBeenCalledWith(9)
  },
}

export const AnUnchangedPriorityIsNotSaved: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const field = getPriorityField(canvas)

    await user.click(field)
    await user.keyboard('{Enter}')
    await user.clear(field)
    await user.type(field, '1')
    await user.tab()

    await expect(args.onSavePriority).not.toHaveBeenCalled()
    await expect(field).toHaveValue(1)
  },
}

export const EscapeGivesTheStoredPriorityBack: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const field = getPriorityField(canvas)

    await user.clear(field)
    await user.type(field, '55')
    await user.keyboard('{Escape}')
    await user.tab()

    await expect(field).toHaveValue(1)
    await expect(args.onSavePriority).not.toHaveBeenCalled()
  },
}

export const EachInvalidPriorityShowsAMessageAndSavesNothing: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const field = getPriorityField(canvas)

    for (const text of ['', '1.5', '1e1', '-1', '100']) {
      await user.clear(field)
      if (text !== '') await user.type(field, text)
      await user.keyboard('{Enter}')

      await expect(field).toHaveAttribute('aria-invalid', 'true')
      await expect(field).toHaveAccessibleDescription(PRIORITY_MESSAGE)
      await expect(canvas.getByText(PRIORITY_MESSAGE)).toBeVisible()
      await expect(args.onSavePriority).not.toHaveBeenCalled()
    }

    // The loss of the focus sends nothing either, and Escape gives the stored value back and ends the message.
    await user.tab()
    await expect(args.onSavePriority).not.toHaveBeenCalled()
    await user.click(field)
    await user.keyboard('{Escape}')
    await expect(field).toHaveValue(1)
    await expect(field).not.toHaveAttribute('aria-invalid')
    await expect(canvas.queryByText(PRIORITY_MESSAGE)).toBeNull()
  },
}

export const TypingEndsTheMessage: Story = {
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const field = getPriorityField(canvas)
    await user.clear(field)
    await user.keyboard('{Enter}')
    await expect(canvas.getByText(PRIORITY_MESSAGE)).toBeVisible()

    await user.type(field, '3')

    await expect(canvas.queryByText(PRIORITY_MESSAGE)).toBeNull()
  },
}

export const ANewStateAnswerDoesNotOverwriteTheTypedText: Story = {
  render: (args) => {
    const [priority, setPriority] = useState(1)
    return (
      <>
        <SourceRow {...args} source={createSource({ priority })} />
        <li>
          <button type="button" onClick={() => setPriority(5)}>
            Give the next state answer
          </button>
          <p>The answer holds the priority {priority}.</p>
        </li>
      </>
    )
  },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const field = getPriorityField(canvas)
    const answerButton = canvas.getByRole<HTMLButtonElement>('button', { name: 'Give the next state answer' })
    await user.clear(field)
    await user.type(field, '7')

    // A call without a pointer, so that the focus stays in the field.
    answerButton.click()

    // The field keeps the text of the owner while the answer holds the new stored priority 5.
    await expect(await canvas.findByText('The answer holds the priority 5.')).toBeVisible()
    await new Promise((resolve) => requestAnimationFrame(resolve))
    await expect(field).toHaveFocus()
    await expect(field).toHaveValue(7)
    await user.keyboard('{Escape}')
    await expect(field).toHaveValue(5)
    await expect(args.onSavePriority).not.toHaveBeenCalled()
  },
}

export const ANewStateAnswerUpdatesAFieldThatNobodyEdits: Story = {
  render: (args) => {
    const [priority, setPriority] = useState(1)
    return (
      <>
        <SourceRow {...args} source={createSource({ priority })} />
        <li>
          <button type="button" onClick={() => setPriority(5)}>
            Give the next state answer
          </button>
        </li>
      </>
    )
  },
  play: async ({ canvas }) => {
    const field = getPriorityField(canvas)

    canvas.getByRole<HTMLButtonElement>('button', { name: 'Give the next state answer' }).click()

    await waitFor(() => expect(field).toHaveValue(5))
  },
}

export const WhileASaveRunsTheFieldIsBusyAndSavesNothingElse: Story = {
  render: (args) => {
    const [resolveSave, setResolveSave] = useState<(isAccepted: boolean) => void>()
    return (
      <>
        <SourceRow
          {...args}
          onSavePriority={(priority) => {
            void args.onSavePriority(priority)
            return new Promise<boolean>((resolve) => setResolveSave(() => resolve))
          }}
        />
        <li>
          <button type="button" onClick={() => resolveSave?.(true)}>
            End the request
          </button>
        </li>
      </>
    )
  },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const field = getPriorityField(canvas)
    await user.clear(field)
    await user.type(field, '7')

    await user.keyboard('{Enter}')

    await expect(field).toHaveAttribute('aria-busy', 'true')
    await expect(field).toHaveAttribute('readonly')
    await expect(field).toHaveFocus()
    // Enter, the loss of the focus and typing start no second save.
    await user.keyboard('{Enter}8{Enter}')
    await user.tab()
    await expect(args.onSavePriority).toHaveBeenCalledTimes(1)
    await expect(field).toHaveValue(7)

    canvas.getByRole<HTMLButtonElement>('button', { name: 'End the request' }).click()

    await waitFor(() => expect(field).not.toHaveAttribute('aria-busy'))
    await expect(args.onSavePriority).toHaveBeenCalledTimes(1)
  },
}

export const ABusyActionOfTheSourceMakesTheFieldBusy: Story = {
  args: { isPriorityBusy: true },
  play: async ({ canvas }) => {
    await expect(getPriorityField(canvas)).toHaveAttribute('aria-busy', 'true')
    await expect(getPriorityField(canvas)).toHaveAttribute('readonly')
  },
}

export const AFailedSaveShowsTheStoredPriorityAgain: Story = {
  args: { onSavePriority: fn(async (_priority: number) => false) },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const field = getPriorityField(canvas)
    await user.clear(field)
    await user.type(field, '7')

    await user.keyboard('{Enter}')

    await waitFor(() => expect(field).toHaveValue(1))
    await expect(args.onSavePriority).toHaveBeenCalledTimes(1)
    await expect(field).not.toHaveAttribute('aria-busy')
    await expect(field).toHaveFocus()
  },
}

export const ThePriorityFieldOnANarrowScreen: Story = {
  args: { source: createSource({ name: LONG_NAME, priority: 3 }) },
  decorators: [(Story) => <ol style={{ width: 343 }}>{Story()}</ol>],
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    finishAnimationsNamed('source-row-enter')
    const field = getPriorityField(canvas)
    await user.clear(field)
    await user.keyboard('{Enter}')
    const row = canvas.getByRole('listitem')
    const stats = canvas.getAllByRole('definition')[0]!.getBoundingClientRect()
    const message = canvas.getByText(PRIORITY_MESSAGE).getBoundingClientRect()

    // The field has a row of its own under the stats, and nothing scrolls sideways.
    await expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth)
    await expect(field.getBoundingClientRect().top).toBeGreaterThanOrEqual(stats.bottom)
    await expect(message.right).toBeLessThanOrEqual(row.getBoundingClientRect().right)
    await expect(field.getBoundingClientRect().height).toBeGreaterThanOrEqual(40)
  },
}
