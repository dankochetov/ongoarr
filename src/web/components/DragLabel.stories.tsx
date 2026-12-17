import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'
import { DARK_COLORS } from '../stories/dark-colors'
import { DragLabel } from './DragLabel'

const meta = {
  title: 'Primitives/DragLabel',
  component: DragLabel,
  args: { text: 'Link to S02E03', x: 300, y: 200, isHidden: false },
  globals: { viewport: { value: 'width1440', isRotated: false } },
} satisfies Meta<typeof DragLabel>

export default meta
type Story = StoryObj<typeof meta>

export const Hidden: Story = {
  args: { isHidden: true },
  play: async ({ canvas }) => {
    await expect(canvas.queryByText('Link to S02E03')).toBeNull()
  },
}

export const AFileWithoutATarget: Story = {
  args: { text: 'Drop on an episode or a season' },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Drop on an episode or a season')).toBeVisible()
  },
}

export const TheEpisodeEndOfALineWithoutATarget: Story = {
  args: { text: 'Drop on empty space to remove the link to S02E08' },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/^Drop on empty space to remove the link/)).toBeVisible()
  },
}

export const ValidTarget: Story = {
  play: async ({ canvas, globals }) => {
    const label = canvas.getByText('Link to S02E03')
    await expect(label).toBeVisible()
    // The label has the inverse colors of the page.
    if (globals.theme === 'dark') await expect(getComputedStyle(label).color).toBe(DARK_COLORS.background)
  },
}

export const ValidTargetWithShift: Story = {
  args: { text: 'Add: S02E03-E04' },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Add: S02E03-E04')).toBeVisible()
  },
}

export const RefusedBecauseTheFileHasNoNumberInItsName: Story = {
  args: { text: 'Not possible: the file has no number in its name' },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Not possible: the file has no number in its name')).toBeVisible()
  },
}

export const RefusedBecauseThePositionIsPastTheLastEpisode: Story = {
  args: { text: 'Not possible: the position is past the last episode' },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Not possible: the position is past the last episode')).toBeVisible()
  },
}

export const RefusedWithShiftBecauseTheEpisodesDoNotFollowEachOther: Story = {
  args: { text: 'Not possible: the episodes do not follow each other' },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Not possible: the episodes do not follow each other')).toBeVisible()
  },
}

export const AFolderWithoutATarget: Story = {
  args: { text: 'Drop on an episode or a season to map the videos of the folder' },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Drop on an episode or a season to map the videos of the folder')).toBeVisible()
  },
}

export const AFolderWithATarget: Story = {
  args: { text: 'Map 10 files from S01E03 by number' },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Map 10 files from S01E03 by number')).toBeVisible()
  },
}

export const TheLabelFollowsThePointerAndNamesTheRowUnderIt: Story = {
  args: { text: 'Link to S02E05', x: 600, y: 400 },
  play: async ({ canvas }) => {
    const label = canvas.getByText('Link to S02E05')
    const box = label.getBoundingClientRect()
    // The label stands 14 px right of the pointer and 18 px below it.
    await expect([box.left, box.top]).toEqual([614, 418])
    // The pointer does not stop on the label, so the label takes no event.
    await expect(getComputedStyle(label).pointerEvents).toBe('none')
    await expect(label).toHaveAttribute('aria-hidden', 'true')
  },
}

export const ACanceledPointerRemovesTheLabel: Story = {
  args: { text: 'Link to S02E05', x: 600, y: 400, isHidden: true },
  play: async ({ canvas }) => {
    await expect(canvas.queryByText('Link to S02E05')).toBeNull()
  },
}

export const NearTheRightEdgeOfTheWindowTheLabelMovesLeft: Story = {
  args: { x: 1430 },
  play: async ({ canvas }) => {
    const box = canvas.getByText('Link to S02E03').getBoundingClientRect()
    await expect(box.right).toBeLessThanOrEqual(window.innerWidth)
    await expect(box.left).toBeLessThan(1430)
  },
}
