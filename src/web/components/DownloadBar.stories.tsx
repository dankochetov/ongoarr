import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, waitFor } from 'storybook/test'
import { countRunningAnimations } from '../stories/assertions'
import { Button } from './Button'
import { DownloadBar } from './DownloadBar'

const meta = {
  title: 'Composites/DownloadBar',
  component: DownloadBar,
  args: { codes: ['S01E06'], fraction: 0.42 },
  decorators: [(Story) => <div style={{ width: 480 }}>{Story()}</div>],
} satisfies Meta<typeof DownloadBar>

export default meta
type Story = StoryObj<typeof meta>

export const KnownProgress: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Downloading S01E06')).toBeVisible()
    await expect(canvas.getByText('42%')).toBeVisible()
    const bar = canvas.getByRole('progressbar', { name: 'Download of S01E06' })
    await expect(bar).toHaveAttribute('aria-valuenow', '42')
    await expect(canvas.queryByText('Waiting for qBittorrent')).toBeNull()
  },
}

export const UnknownProgress: Story = {
  args: { fraction: null },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Downloading S01E06')).toBeVisible()
    await expect(canvas.getByText('Waiting for qBittorrent')).toBeVisible()
    await expect(canvas.queryByText(/%/)).toBeNull()
    const bar = canvas.getByRole('progressbar', { name: 'Download of S01E06' })
    await expect(bar).not.toHaveAttribute('aria-valuenow')
    // The block of the unknown look slides in a loop.
    await expect(countRunningAnimations(bar)).toBe(1)
  },
}

export const ProgressOfZeroIsAKnownProgress: Story = {
  args: { fraction: 0 },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('0%')).toBeVisible()
    await expect(canvas.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0')
    await expect(canvas.queryByText('Waiting for qBittorrent')).toBeNull()
  },
}

export const SeveralEpisodeCodes: Story = {
  args: { codes: ['S02E08', 'S02E09-E10', 'S02E11'], fraction: 0.07 },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Downloading S02E08, S02E09-E10, S02E11')).toBeVisible()
    await expect(canvas.getByText('7%')).toBeVisible()
    await expect(canvas.getByRole('progressbar', { name: 'Download of S02E08, S02E09-E10, S02E11' })).toBeVisible()
  },
}

const SEVEN_CODES = ['S01E01', 'S01E02', 'S01E03', 'S01E04', 'S01E05', 'S01E06', 'S01E07']

export const SixEpisodeCodesInFull: Story = {
  args: { codes: SEVEN_CODES.slice(0, 6) },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Downloading S01E01, S01E02, S01E03, S01E04, S01E05, S01E06')).toBeVisible()
  },
}

export const MoreThanSixEpisodeCodesInTheShortForm: Story = {
  args: { codes: SEVEN_CODES },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Downloading 7 episodes, S01E01 to S01E07')).toBeVisible()
    await expect(canvas.getByRole('progressbar', { name: 'Download of 7 episodes, S01E01 to S01E07' })).toBeVisible()
    await expect(canvas.queryByText(/S01E03/)).toBeNull()
  },
}

/** Changes the fraction after a click, like a new state answer does. */
function GrowingDownloadBar() {
  const [fraction, setFraction] = useState<number | null>(0.2)
  return (
    <div style={{ display: 'grid', gap: 'var(--space-12)' }}>
      <DownloadBar codes={['S01E06']} fraction={fraction} />
      <Button label="Report 80 percent" size={32} onClick={() => setFraction(0.8)} />
    </div>
  )
}

export const ANewFractionMovesTheBarWithoutAJump: Story = {
  render: () => <GrowingDownloadBar />,
  play: async ({ canvas, userEvent }) => {
    const bar = canvas.getByRole('progressbar', { name: 'Download of S01E06' })
    await expect(canvas.getByText('20%')).toBeVisible()

    await userEvent.click(canvas.getByRole('button', { name: 'Report 80 percent' }))

    await expect(canvas.getByText('80%')).toBeVisible()
    // The same bar gets the new value, and its fill moves through a transition.
    await expect(bar).toHaveAttribute('aria-valuenow', '80')
    await expect(countRunningAnimations(bar)).toBe(1)
    await waitFor(() => expect(countRunningAnimations(bar)).toBe(0))
  },
}
