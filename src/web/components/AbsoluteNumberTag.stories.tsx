import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'
import { AbsoluteNumberTag } from './AbsoluteNumberTag'

const meta = {
  title: 'Primitives/AbsoluteNumberTag',
  component: AbsoluteNumberTag,
  args: { absoluteNumber: 168 },
} satisfies Meta<typeof AbsoluteNumberTag>

export default meta
type Story = StoryObj<typeof meta>

export const ThreeDigits: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText('#168')).toBeVisible()
  },
}

export const OneDigit: Story = {
  args: { absoluteNumber: 1 },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('#1')).toBeVisible()
  },
}

export const NoAbsoluteNumber: Story = {
  args: { absoluteNumber: null },
  play: async ({ canvasElement }) => {
    await expect(canvasElement).toBeEmptyDOMElement()
  },
}

export const InsideANarrowRow: Story = {
  args: { absoluteNumber: 1168 },
  render: (args) => (
    <p style={{ width: '2ch', overflowWrap: 'anywhere', fontSize: 'var(--font-size-14)' }}>
      The episode <AbsoluteNumberTag {...args} />
    </p>
  ),
  play: async ({ canvas }) => {
    // The row breaks every other word between its letters. The tag stays on one line of 18 px.
    await expect(canvas.getByText('#1168').getBoundingClientRect().height).toBe(18)
  },
}
