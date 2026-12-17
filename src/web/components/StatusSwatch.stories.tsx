import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'
import {
  countRunningAnimations,
  expectForcedColors,
  expectNoMotionWhenReduced,
  getDrawnLook,
} from '../stories/assertions'
import { StatusSwatch } from './StatusSwatch'

const meta = {
  title: 'Primitives/StatusSwatch',
  component: StatusSwatch,
} satisfies Meta<typeof StatusSwatch>

export default meta
type Story = StoryObj<typeof meta>

export const Have: Story = {
  args: { status: 'have' },
  play: async ({ canvas }) => {
    const swatch = canvas.getByRole('img', { name: 'In Sonarr' })
    const box = swatch.getBoundingClientRect()
    await expect([box.width, box.height]).toEqual([14, 16])
  },
}

export const Missing: Story = {
  args: { status: 'missing' },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('img', { name: 'Missing' })).toBeVisible()
  },
}

export const Downloading: Story = {
  args: { status: 'downloading' },
  play: async ({ canvas }) => {
    await expect(countRunningAnimations(canvas.getByRole('img', { name: 'Downloading' }))).toBe(1)
  },
}

export const DownloadingWithReducedMotion: Story = {
  args: { status: 'downloading' },
  tags: ['reduced-motion'],
  play: async ({ canvas }) => {
    await expectNoMotionWhenReduced(canvas.getByRole('img', { name: 'Downloading' }))
  },
}

export const Upcoming: Story = {
  args: { status: 'upcoming' },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('img', { name: 'Not aired yet' })).toBeVisible()
  },
}

export const Unmonitored: Story = {
  args: { status: 'unmonitored' },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('img', { name: 'Not monitored' })).toBeVisible()
  },
}

export const MapperSize: Story = {
  args: { status: 'have', size: 'mapper' },
  play: async ({ canvas }) => {
    const box = canvas.getByRole('img', { name: 'In Sonarr' }).getBoundingClientRect()
    await expect([box.width, box.height]).toEqual([12, 14])
  },
}

const STATUSES = ['have', 'missing', 'downloading', 'upcoming', 'unmonitored'] as const

export const EveryStatusLooksDifferentInForcedColors: Story = {
  args: { status: 'have' },
  tags: ['forced-colors'],
  render: () => (
    <>
      {STATUSES.map((status) => (
        <StatusSwatch key={status} status={status} />
      ))}
    </>
  ),
  play: async ({ canvas }) => {
    if (!(await expectForcedColors())) return
    const names = ['In Sonarr', 'Missing', 'Downloading', 'Not aired yet', 'Not monitored']
    const looks = names.map((name) => getDrawnLook(canvas.getByRole('img', { name })))
    // Each status has a look of its own, and no status looks like the empty page around it.
    await expect(new Set(looks).size).toBe(5)
    await expect(looks).not.toContain(getDrawnLook(document.body))
  },
}
