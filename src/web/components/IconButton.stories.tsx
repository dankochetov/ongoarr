import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, waitFor } from 'storybook/test'
import { countRunningAnimations, expectFocusRing, expectWhileHovered } from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import { CountBadge } from './CountBadge'
import { IconButton } from './IconButton'

const meta = {
  title: 'Primitives/IconButton',
  component: IconButton,
  args: { icon: 'activity', ariaLabel: 'Downloads and imports', onClick: fn() },
} satisfies Meta<typeof IconButton>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const button = canvas.getByRole('button', { name: 'Downloads and imports' })
    const box = button.getBoundingClientRect()
    await expect(box.width).toBe(44)
    await expect(box.height).toBe(44)
    await userEvent.click(button)
    await expect(args.onClick).toHaveBeenCalledTimes(1)
  },
}

export const Hover: Story = {
  play: async ({ canvas, userEvent }) => {
    const button = canvas.getByRole('button', { name: 'Downloads and imports' })
    await userEvent.hover(button)
    await expectWhileHovered(button, () =>
      waitFor(() => expect(getComputedStyle(button).backgroundColor).toBe(DARK_COLORS.surfaceRaised)),
    )
  },
}

export const PressedToggle: Story = {
  args: { icon: 'play', ariaLabel: 'Enable the exampletracker source', isPressed: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('button', { name: 'Enable the exampletracker source', pressed: true })).toBeVisible()
  },
}

export const KeyboardFocus: Story = {
  play: async ({ canvas, userEvent, globals }) => {
    await userEvent.tab()
    await expectFocusRing(canvas.getByRole('button', { name: 'Downloads and imports' }), globals.theme)
  },
}

export const Disabled: Story = {
  args: { icon: 'undo', ariaLabel: 'Undo', isDisabled: true },
  play: async ({ canvas, userEvent, args }) => {
    const button = canvas.getByRole('button', { name: 'Undo' })
    await expect(button).toBeDisabled()
    await userEvent.click(button)
    await expect(args.onClick).not.toHaveBeenCalled()
    await expectWhileHovered(button, async () => {
      // A hover look would start a transition of the background.
      await expect(button.getAnimations()).toHaveLength(0)
      await expect(getComputedStyle(button).backgroundColor).toBe('rgba(0, 0, 0, 0)')
    })
  },
}

export const WithACountBadge: Story = {
  args: {
    ariaLabel: 'Downloads and imports: 2 downloading, 1 failed',
    badge: <CountBadge count={3} />,
  },
  play: async ({ canvas }) => {
    const button = canvas.getByRole('button', { name: 'Downloads and imports: 2 downloading, 1 failed' })
    const buttonBox = button.getBoundingClientRect()
    const badgeBox = canvas.getByText('3').getBoundingClientRect()
    // The badge stands in the corner of the button, inside its border of 1 px.
    await expect(badgeBox.right).toBe(buttonBox.right - 1)
    await expect(badgeBox.top).toBe(buttonBox.top + 1)
  },
}

export const Busy: Story = {
  args: { isBusy: true },
  play: async ({ canvas, userEvent, args }) => {
    const button = canvas.getByRole('button', { name: 'Downloads and imports' })
    await expect(button).toHaveAttribute('aria-disabled', 'true')
    await expect(button).toHaveAttribute('aria-busy', 'true')
    await expect(countRunningAnimations(button)).toBe(1)
    await userEvent.click(button)
    await expect(args.onClick).not.toHaveBeenCalled()
  },
}
