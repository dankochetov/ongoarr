import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'
import { DARK_COLORS } from '../stories/dark-colors'
import { SmallLabel } from './SmallLabel'

const meta = {
  title: 'Primitives/SmallLabel',
  component: SmallLabel,
} satisfies Meta<typeof SmallLabel>

export default meta
type Story = StoryObj<typeof meta>

export const AccentTone: Story = {
  args: { text: 'Map the files', tone: 'accent' },
  play: async ({ canvas, globals }) => {
    const style = getComputedStyle(canvas.getByText('Map the files'))
    await expect(style.fontSize).toBe('12px')
    await expect(style.textTransform).toBe('none')
    await expect(style.letterSpacing).toBe('normal')
    if (globals.theme === 'dark') await expect(style.color).toBe(DARK_COLORS.accent)
  },
}

export const MutedTone: Story = {
  args: { text: 'Find another release', tone: 'muted' },
  play: async ({ canvas, globals }) => {
    const style = getComputedStyle(canvas.getByText('Find another release'))
    await expect(style.fontSize).toBe('12px')
    await expect(style.textTransform).toBe('none')
    await expect(style.letterSpacing).toBe('normal')
    if (globals.theme === 'dark') await expect(style.color).toBe(DARK_COLORS.textMuted)
  },
}
