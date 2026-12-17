import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'
import type { StoryCanvas } from '../stories/assertions'
import { PreviewLoading } from './PreviewLoading'

const meta = {
  title: 'Composites/PreviewLoading',
  component: PreviewLoading,
  args: { isMagnet: false },
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'width1440', isRotated: false } },
} satisfies Meta<typeof PreviewLoading>

export default meta
type Story = StoryObj<typeof meta>

function getRegion(canvas: StoryCanvas) {
  return canvas.getByRole('region', { name: 'Preview' })
}

/** The boxes of the placeholder blocks that are drawn. Each of them runs one animation. */
function getBlockBoxes(canvas: StoryCanvas): DOMRect[] {
  return getRegion(canvas)
    .getAnimations({ subtree: true })
    .map((animation) => (animation.effect as KeyframeEffect).target!.getBoundingClientRect())
}

/** The left column and the right column, each with its blocks from top to bottom. */
function getColumns(canvas: StoryCanvas): DOMRect[][] {
  const boxes = getBlockBoxes(canvas)
  const lefts = [...new Set(boxes.map((box) => box.left))].sort((first, second) => first - second)
  return lefts.map((left) => boxes.filter((box) => box.left === left).sort((first, second) => first.top - second.top))
}

/** The space between the left column and the right column, which the middle column and two gaps of 16 px fill. */
function getSpaceBetweenColumns(canvas: StoryCanvas): number {
  const [left, right] = getColumns(canvas)
  return right![0]!.left - left![0]!.right
}

export const MagnetLink: Story = {
  args: { isMagnet: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('status')).toHaveTextContent(
      'qBittorrent is fetching the file list. This can take up to 90 seconds.',
    )
  },
}

export const EveryOtherInput: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('status')).toHaveTextContent(
      'Reading the file list and asking Sonarr to map every file to an episode.',
    )
  },
}

export const PlaceholderBlocksInThreeColumns: Story = {
  play: async ({ canvas }) => {
    const [left, right, ...others] = getColumns(canvas)
    await expect(others).toEqual([])
    await expect(left!.map((box) => box.height)).toEqual([48, 48, 48, 48, 48, 48, 48])
    await expect(right!.map((box) => box.height)).toEqual([40, 40, 40, 40, 40, 40, 40])
    await expect(right![0]!.top).toBe(left![0]!.top)
    // The middle column is 168 px wide and empty.
    await expect(getSpaceBetweenColumns(canvas)).toBe(200)
  },
}

export const WideMiddleColumnAt1024: Story = {
  globals: { viewport: { value: 'width1024', isRotated: false } },
  play: async ({ canvas }) => {
    await expect(getSpaceBetweenColumns(canvas)).toBe(200)
  },
}

export const NarrowMiddleColumnAt1023AndBelow: Story = {
  globals: { viewport: { value: 'width1023', isRotated: false } },
  play: async ({ canvas }) => {
    await expect(getColumns(canvas).map((column) => column.length)).toEqual([7, 7])
    // The middle column is 96 px wide.
    await expect(getSpaceBetweenColumns(canvas)).toBe(128)
  },
}

export const ThreeColumnsAt768: Story = {
  globals: { viewport: { value: 'width768', isRotated: false } },
  play: async ({ canvas }) => {
    await expect(getColumns(canvas).map((column) => column.length)).toEqual([7, 7])
    await expect(getSpaceBetweenColumns(canvas)).toBe(128)
  },
}

export const OneColumnBelow768: Story = {
  globals: { viewport: { value: 'width767', isRotated: false } },
  play: async ({ canvas }) => {
    const columns = getColumns(canvas)
    await expect(columns.map((column) => column.length)).toEqual([7])
    await expect(columns[0]![0]!.width).toBe(767)
  },
}

export const TheRegionIsMarkedBusy: Story = {
  play: async ({ canvas }) => {
    await expect(getRegion(canvas)).toHaveAttribute('aria-busy', 'true')
    // The text is outside the busy region, so assistive technology reads it during the load.
    await expect(getRegion(canvas)).not.toContainElement(canvas.getByRole('status'))
  },
}
