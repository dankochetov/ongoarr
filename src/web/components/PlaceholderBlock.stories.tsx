import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'
import { countRunningAnimations, expectNoMotionWhenReduced } from '../stories/assertions'
import { PlaceholderBlock } from './PlaceholderBlock'

const meta = {
  title: 'Primitives/PlaceholderBlock',
  component: PlaceholderBlock,
  args: { height: 64 },
  decorators: [
    (Story) => (
      <section aria-label="Placeholder" style={{ width: 320 }}>
        {Story()}
      </section>
    ),
  ],
} satisfies Meta<typeof PlaceholderBlock>

export default meta
type Story = StoryObj<typeof meta>

export const OneBlock: Story = {
  play: async ({ canvas }) => {
    const frame = canvas.getByRole('region', { name: 'Placeholder' })
    await expect(frame.getBoundingClientRect().height).toBe(64)
    await expect(countRunningAnimations(frame)).toBe(1)
  },
}

export const SeveralBlocks: Story = {
  args: { height: 96, count: 3 },
  play: async ({ canvas }) => {
    const frame = canvas.getByRole('region', { name: 'Placeholder' })
    // Three blocks of 96 px with two gaps of 12 px.
    await expect(frame.getBoundingClientRect().height).toBe(312)
    await expect(countRunningAnimations(frame)).toBe(3)
  },
}

export const WithReducedMotion: Story = {
  tags: ['reduced-motion'],
  play: async ({ canvas }) => {
    const frame = canvas.getByRole('region', { name: 'Placeholder' })
    await expectNoMotionWhenReduced(frame)
  },
}
