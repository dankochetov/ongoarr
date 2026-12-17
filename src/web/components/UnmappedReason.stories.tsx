import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'
import { createVideoFile, getTreeFile } from '../stories/preview-fixture'
import { FileRow } from './FileRow'
import { UnmappedReason } from './UnmappedReason'

const S09E01 = { seasonNumber: 9, episodeNumber: 1 }
const NO_ABSOLUTE_NUMBER_TEXT = 'Number 5 counted from the start episode S09E01 is #172, which no episode has'
const NO_EPISODE_13 = {
  kind: 'noSuchEpisode',
  seasonNumber: 2,
  episodeNumber: 13,
  seasonOrigin: 'releaseName',
} as const

const meta = {
  title: 'Primitives/UnmappedReason',
  component: UnmappedReason,
  args: { reason: { kind: 'noNumber' } },
} satisfies Meta<typeof UnmappedReason>

export default meta
type Story = StoryObj<typeof meta>

export const NoNumber: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText('no episode number in the name')).toBeVisible()
  },
}

export const NoSuchEpisodeForABareNumber: Story = {
  args: { reason: NO_EPISODE_13 },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Season 2 has no episode 13')).toBeVisible()
  },
}

export const NoSuchEpisodeForAnExplicitCode: Story = {
  args: { reason: { ...NO_EPISODE_13, seasonOrigin: 'code' } },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Sonarr has no episode S02E13')).toBeVisible()
  },
}

export const NoSuchAbsoluteNumber: Story = {
  args: { reason: { kind: 'noSuchAbsoluteNumber', bareNumber: 5, startEpisode: S09E01, absoluteNumber: 172 } },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(NO_ABSOLUTE_NUMBER_TEXT)).toBeVisible()
  },
}

export const NoSuchStartEpisode: Story = {
  args: { reason: { kind: 'noSuchStartEpisode', startEpisode: S09E01 } },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Sonarr has no start episode S09E01')).toBeVisible()
  },
}

export const LinkRemovedByHand: Story = {
  args: { reason: { kind: 'linkRemovedByHand' } },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('link removed by hand')).toBeVisible()
  },
}

export const ALongReasonWraps: Story = {
  args: { reason: { kind: 'noSuchAbsoluteNumber', bareNumber: 5, startEpisode: S09E01, absoluteNumber: 172 } },
  decorators: [(Story) => <p style={{ width: 240 }}>{Story()}</p>],
  play: async ({ canvas }) => {
    const reason = canvas.getByText(NO_ABSOLUTE_NUMBER_TEXT)
    // The text takes more than one line of 18 px, and it stays inside the box of 240 px.
    await expect(reason.getClientRects().length).toBeGreaterThan(1)
    await expect(reason.getBoundingClientRect().width).toBeLessThanOrEqual(240)
  },
}

const UNMAPPED_NAME = 'Moonlit Harbor - 13 [1080p].mkv'
const UNMAPPED_FILE = createVideoFile(UNMAPPED_NAME, 1_400_000_000, { bareNumbers: [13], reason: NO_EPISODE_13 })

export const InTheNarrowList: Story = {
  globals: { viewport: { value: 'width375', isRotated: false } },
  render: () => (
    <ul style={{ width: 343 }}>
      <FileRow
        file={getTreeFile({ files: [UNMAPPED_FILE], episodes: [] }, UNMAPPED_NAME)}
        depth={0}
        codeOptionsId="story-code-options"
        onAction={() => {}}
        onOpenPicker={() => {}}
      />
    </ul>
  ),
  play: async ({ canvas }) => {
    const name = canvas.getByText(UNMAPPED_NAME).getBoundingClientRect()
    const reason = canvas.getByText('Season 2 has no episode 13').getBoundingClientRect()
    // The reason has a line of its own under the file name, and it starts where the name starts.
    await expect(reason.top).toBeGreaterThanOrEqual(name.bottom)
    await expect(reason.left).toBe(name.left)
    await expect(reason.top).toBeGreaterThanOrEqual(canvas.getByText('Not mapped').getBoundingClientRect().bottom)
  },
}
