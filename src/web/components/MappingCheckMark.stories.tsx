import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, waitFor } from 'storybook/test'
import { expectFocusRing, expectWhileHovered, finishAnimationsNamed, getRealUser } from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import { FIXTURE_NOW, createSource } from '../stories/state-fixture'
import { MappingCheckMark } from './MappingCheckMark'
import { SourceRow } from './SourceRow'

const NAME = 'Mapping needs a check'
const LONG_NAME = 'Moonlit Harbor Season 01 Complete 1080p WEB-DL Dual Audio'

const meta = {
  title: 'Primitives/MappingCheckMark',
  component: MappingCheckMark,
  args: { onOpen: fn() },
  beforeEach: async () => {
    // The real pointer rests where the story before left it, and a pointer over the button changes its look.
    await (await getRealUser())?.unhover(document.body)
  },
} satisfies Meta<typeof MappingCheckMark>

export default meta
type Story = StoryObj<typeof meta>

export const WarningButton: Story = {
  play: async ({ canvas, globals }) => {
    const button = canvas.getByRole('button', { name: NAME })
    await expect(button).toBeVisible()
    await expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(24)
    if (globals.theme === 'dark') await expect(getComputedStyle(button).color).toBe(DARK_COLORS.warning)
  },
}

export const Hover: Story = {
  play: async ({ canvas, globals }) => {
    const button = canvas.getByRole('button', { name: NAME })
    const backgroundAtRest = getComputedStyle(button).backgroundColor
    // The browser reports the mix of the warning color and the warning tint of the dark theme in the form oklab.
    await expectWhileHovered(button, () =>
      waitFor(() => {
        const background = getComputedStyle(button).backgroundColor
        if (globals.theme === 'dark') expect(background).toBe('oklab(0.387541 0.0149691 0.0564265)')
        else expect(background).not.toBe(backgroundAtRest)
      }),
    )
  },
}

export const KeyboardFocus: Story = {
  play: async ({ canvas, userEvent, globals }) => {
    await userEvent.tab()
    await expectFocusRing(canvas.getByRole('button', { name: NAME }), globals.theme)
  },
}

export const PressOpensTheMapper: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const button = canvas.getByRole('button', { name: NAME })

    await userEvent.click(button)
    await expect(args.onOpen).toHaveBeenCalledTimes(1)

    button.focus()
    await userEvent.keyboard('{Enter}')
    await expect(args.onOpen).toHaveBeenCalledTimes(2)
  },
}

export const Below768: Story = {
  // The button stands in the row of a source, which sets its place.
  render: (args) => (
    <ol style={{ width: 343 }}>
      <SourceRow
        source={createSource({ name: LONG_NAME, needsMappingCheck: true })}
        rank={1}
        sourceCount={1}
        moves={null}
        isNew={false}
        isExpanded={false}
        isPauseBusy={false}
        isPriorityBusy={false}
        isCheckBusy={false}
        isMoveBusy={false}
        now={FIXTURE_NOW}
        onToggleDetails={fn()}
        onPauseToggle={fn()}
        onSavePriority={fn(async () => true)}
        onOpenMapper={args.onOpen}
        onCheck={fn()}
        onMoveUp={fn()}
        onMoveDown={fn()}
        onCopyLink={fn()}
        onRemove={fn()}
      />
    </ol>
  ),
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas }) => {
    // The entry of the row starts with no opacity.
    finishAnimationsNamed('source-row-enter')
    const name = canvas.getByRole('button', { name: LONG_NAME }).getBoundingClientRect()
    const button = canvas.getByRole('button', { name: NAME }).getBoundingClientRect()
    const stats = canvas.getAllByRole('definition')[0]!.getBoundingClientRect()
    await expect(button.top).toBeGreaterThanOrEqual(name.bottom)
    await expect(button.left).toBe(name.left)
    await expect(stats.top).toBeGreaterThanOrEqual(button.bottom)
    await expect(button.height).toBeGreaterThanOrEqual(24)
    await expect(button.right).toBeLessThanOrEqual(359)
  },
}
