import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'
import type { StoryCanvas } from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import { FileStateBadge } from './FileStateBadge'

const meta = {
  title: 'Primitives/FileStateBadge',
  component: FileStateBadge,
  args: { state: 'downloads' },
} satisfies Meta<typeof FileStateBadge>

export default meta
type Story = StoryObj<typeof meta>

/** The fill color of the dot that stands before the label. */
function getDotColor(canvas: StoryCanvas, label: string): string {
  return getComputedStyle(canvas.getByText(label), '::before').backgroundColor
}

export const Downloads: Story = {
  play: async ({ canvas, canvasElement, globals }) => {
    await expect(canvas.getByText('Downloads')).toBeVisible()
    // The label holds no episode code.
    await expect(canvasElement).toHaveTextContent(/^Downloads$/)
    if (globals.theme === 'dark') await expect(getDotColor(canvas, 'Downloads')).toBe(DARK_COLORS.accent)
  },
}

export const AlreadyInSonarr: Story = {
  args: { state: 'inSonarr' },
  play: async ({ canvas, globals }) => {
    await expect(canvas.getByText('Already in Sonarr')).toBeVisible()
    if (globals.theme === 'dark') await expect(getDotColor(canvas, 'Already in Sonarr')).toBe(DARK_COLORS.have)
  },
}

export const LinkedNotSelected: Story = {
  args: { state: 'notSelected' },
  play: async ({ canvas, globals }) => {
    await expect(canvas.getByText('Linked, not selected')).toBeVisible()
    // The stories of the other states show that no other dot has this color.
    if (globals.theme === 'dark') await expect(getDotColor(canvas, 'Linked, not selected')).toBe(DARK_COLORS.textMuted)
  },
}

export const Conflict: Story = {
  args: { state: 'conflict' },
  play: async ({ canvas, globals }) => {
    const badge = canvas.getByText('Conflict')
    await expect(badge).toBeVisible()
    if (globals.theme !== 'dark') return
    await expect(getDotColor(canvas, 'Conflict')).toBe(DARK_COLORS.missing)
    await expect(getComputedStyle(badge).color).toBe(DARK_COLORS.missing)
  },
}

export const NotAiredYet: Story = {
  args: { state: 'notAired' },
  play: async ({ canvas, globals }) => {
    await expect(canvas.getByText('Not aired yet')).toBeVisible()
    if (globals.theme === 'dark') await expect(getDotColor(canvas, 'Not aired yet')).toBe(DARK_COLORS.warning)
  },
}

export const NotMapped: Story = {
  args: { state: 'notMapped' },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Not mapped')).toBeVisible()
    // The dot is a ring without a fill.
    await expect(getDotColor(canvas, 'Not mapped')).toBe('rgba(0, 0, 0, 0)')
  },
}

export const Extra: Story = {
  args: { state: 'extra' },
  play: async ({ canvas }) => {
    const badge = canvas.getByText('Extra')
    await expect(badge).toBeVisible()
    // The dot is hatched.
    await expect(getComputedStyle(badge, '::before').backgroundImage).toContain('repeating-linear-gradient')
  },
}
