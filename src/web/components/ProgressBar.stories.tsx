import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, waitFor } from 'storybook/test'
import {
  countRunningAnimations,
  expectForcedColors,
  expectNoMotionWhenReduced,
  getDrawnLook,
} from '../stories/assertions'
import { Button } from './Button'
import { ProgressBar } from './ProgressBar'

const LABEL = 'Download of S02E03, S02E04'

const meta = {
  title: 'Primitives/ProgressBar',
  component: ProgressBar,
  args: { fraction: 0.42, ariaLabel: LABEL },
  decorators: [(Story) => <div style={{ width: 320 }}>{Story()}</div>],
} satisfies Meta<typeof ProgressBar>

export default meta
type Story = StoryObj<typeof meta>

export const KnownProgressOfZero: Story = {
  args: { fraction: 0 },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('progressbar', { name: LABEL })).toHaveAttribute('aria-valuenow', '0')
  },
}

export const KnownProgressInTheMiddle: Story = {
  play: async ({ canvas }) => {
    const bar = canvas.getByRole('progressbar', { name: LABEL })
    await expect(bar).toHaveAttribute('aria-valuenow', '42')
    await expect(bar).toHaveAttribute('aria-valuemin', '0')
    await expect(bar).toHaveAttribute('aria-valuemax', '100')
  },
}

export const KnownProgressOfOne: Story = {
  args: { fraction: 1 },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('progressbar', { name: LABEL })).toHaveAttribute('aria-valuenow', '100')
  },
}

export const UnknownProgress: Story = {
  args: { fraction: null },
  play: async ({ canvas }) => {
    const bar = canvas.getByRole('progressbar', { name: LABEL })
    await expect(bar).not.toHaveAttribute('aria-valuenow')
    await expect(countRunningAnimations(bar)).toBe(1)
  },
}

export const UnknownProgressWithReducedMotion: Story = {
  args: { fraction: null },
  tags: ['reduced-motion'],
  play: async ({ canvas }) => {
    const bar = canvas.getByRole('progressbar', { name: LABEL })
    const isMotionReduced = await expectNoMotionWhenReduced(bar)
    // The whole bar is striped, so it cannot be read as a part of the whole.
    if (isMotionReduced) await expect(getComputedStyle(bar).backgroundImage).toContain('repeating-linear-gradient')
  },
}

export const CoverTone: Story = {
  args: { tone: 'cover', fraction: 0.75, ariaLabel: 'Covers 3 of 4 missing episodes' },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole('progressbar')).toBeNull()
  },
}

/** Changes the fraction after a click, like a new state answer does. */
function GrowingProgressBar() {
  const [fraction, setFraction] = useState(0.2)
  return (
    <div style={{ display: 'grid', gap: 'var(--space-12)' }}>
      <ProgressBar fraction={fraction} ariaLabel={LABEL} />
      <Button label="Report 80 percent" size={32} onClick={() => setFraction(0.8)} />
    </div>
  )
}

export const NewFractionMovesTheFill: Story = {
  render: () => <GrowingProgressBar />,
  play: async ({ canvas, userEvent }) => {
    const bar = canvas.getByRole('progressbar', { name: LABEL })
    await expect(bar).toHaveAttribute('aria-valuenow', '20')
    await userEvent.click(canvas.getByRole('button', { name: 'Report 80 percent' }))
    await expect(bar).toHaveAttribute('aria-valuenow', '80')
    // The fill moves through a transition and does not jump.
    await expect(countRunningAnimations(bar)).toBe(1)
    await waitFor(() => expect(countRunningAnimations(bar)).toBe(0))
  },
}

export const TheFillStandsOutInForcedColors: Story = {
  tags: ['forced-colors'],
  play: async ({ canvas }) => {
    if (!(await expectForcedColors())) return
    const bar = canvas.getByRole('progressbar', { name: LABEL })
    const box = bar.getBoundingClientRect()
    const middle = box.top + box.height / 2
    // The fill covers the first 42 percent of the bar, and the rest of the bar is the empty track.
    const fill = document.elementFromPoint(box.left + 8, middle)!
    const track = document.elementFromPoint(box.right - 8, middle)!
    await expect(getDrawnLook(fill)).not.toBe(getDrawnLook(track))
    await expect(getDrawnLook(track)).not.toBe(getDrawnLook(document.body))
  },
}
