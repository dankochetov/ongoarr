import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn } from 'storybook/test'
import { CountBadge } from './CountBadge'
import { IconButton } from './IconButton'

const meta = {
  title: 'Primitives/CountBadge',
  component: CountBadge,
  args: { count: 3 },
} satisfies Meta<typeof CountBadge>

export default meta
type Story = StoryObj<typeof meta>

export const HiddenAtZero: Story = {
  args: { count: 0 },
  play: async ({ canvasElement }) => {
    await expect(canvasElement).toBeEmptyDOMElement()
  },
}

export const Default: Story = {}

export const TwoDigits: Story = {
  args: { count: 12 },
  render: (args) => (
    <IconButton
      icon="activity"
      ariaLabel="Downloads and imports: 12 downloading, 0 failed"
      badge={<CountBadge {...args} />}
      onClick={fn()}
    />
  ),
  play: async ({ canvas }) => {
    const button = canvas.getByRole('button', { name: 'Downloads and imports: 12 downloading, 0 failed' })
    const buttonBox = button.getBoundingClientRect()
    const badgeBox = canvas.getByText('12').getBoundingClientRect()
    await expect(badgeBox.left).toBeGreaterThanOrEqual(buttonBox.left)
    await expect(badgeBox.right).toBeLessThanOrEqual(buttonBox.right)
    await expect(badgeBox.top).toBeGreaterThanOrEqual(buttonBox.top)
    await expect(badgeBox.bottom).toBeLessThanOrEqual(buttonBox.bottom)
  },
}
