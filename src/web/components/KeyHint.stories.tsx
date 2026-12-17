import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'
import { DARK_COLORS } from '../stories/dark-colors'
import { KeyHint } from './KeyHint'

const meta = {
  title: 'Primitives/KeyHint',
  component: KeyHint,
  args: { text: 'K', hasCommandSign: true },
} satisfies Meta<typeof KeyHint>

export default meta
type Story = StoryObj<typeof meta>

export const CommandSignWithK: Story = {
  play: async ({ canvas, globals }) => {
    const hint = canvas.getByText('K')
    await expect(hint).toBeVisible()
    await expect(getComputedStyle(hint).fontSize).toBe('12px')
    if (globals.theme === 'dark') await expect(getComputedStyle(hint).backgroundColor).toBe(DARK_COLORS.surfaceRaised)
    // A screen reader reads the sign as a word, and the drawn sign is hidden from it.
    await expect(hint).toHaveTextContent('Command K')
    // The sign is smaller than the font size and stands before the letter. Both are centered on one line.
    const sign = hint.querySelector('svg')!.getBoundingClientRect()
    const letter = document.createRange()
    letter.selectNodeContents(hint.lastChild!)
    const letterBox = letter.getBoundingClientRect()
    await expect(sign.height).toBeLessThan(12)
    await expect(sign.width).toBe(sign.height)
    await expect(sign.right).toBeLessThanOrEqual(letterBox.left)
    await expect(Math.abs(sign.top + sign.height / 2 - (letterBox.top + letterBox.height / 2))).toBeLessThanOrEqual(1)
  },
}

export const CtrlK: Story = {
  args: { text: 'Ctrl K' },
  render: (args) => (
    // The box is narrower than the hint, and the hint still stands on one line.
    <div style={{ width: 20 }}>
      <KeyHint {...args} />
    </div>
  ),
  play: async ({ canvas }) => {
    const hint = canvas.getByText('Ctrl K')
    await expect(hint).toBeVisible()
    await expect(hint.getClientRects()).toHaveLength(1)
  },
}

export const SingleKeyNames: Story = {
  render: () => (
    <p style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
      <KeyHint text="↑" />
      <KeyHint text="↓" />
      Move
      <KeyHint text="Enter" />
      Open
    </p>
  ),
  play: async ({ canvas }) => {
    for (const name of ['↑', '↓', 'Enter']) await expect(canvas.getByText(name)).toBeVisible()
    const up = canvas.getByText('↑').getBoundingClientRect()
    const down = canvas.getByText('↓').getBoundingClientRect()
    // Each key has its own box.
    await expect(down.left).toBeGreaterThanOrEqual(up.right)
  },
}
