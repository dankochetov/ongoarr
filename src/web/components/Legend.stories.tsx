import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { Legend } from './Legend'

const meta = {
  title: 'Composites/Legend',
  component: Legend,
} satisfies Meta<typeof Legend>

export default meta
type Story = StoryObj<typeof meta>

export const FiveSwatchesWithTheirLabels: Story = {
  globals: { viewport: { value: 'width1440', isRotated: false } },
  play: async ({ canvas }) => {
    const items = within(canvas.getByRole('list', { name: 'Episode colors' })).getAllByRole('listitem')
    // Assistive technology reads each label one time: the text beside the swatch.
    await expect(items.map((item) => item.textContent)).toEqual([
      'In Sonarr',
      'Downloading',
      'Missing',
      'Not aired yet',
      'Not monitored',
    ])
    await expect(canvas.queryByRole('img')).toBeNull()
    const boxes = items.map((item) => item.getBoundingClientRect())
    await expect(new Set(boxes.map((box) => box.top)).size).toBe(1)
    await expect(canvas.getByText('Missing').getBoundingClientRect().left).toBeGreaterThan(boxes[2]!.left + 14)
  },
}

export const SmallWidth: Story = {
  globals: { viewport: { value: 'width320', isRotated: false } },
  play: async ({ canvas }) => {
    const items = within(canvas.getByRole('list', { name: 'Episode colors' })).getAllByRole('listitem')
    const boxes = items.map((item) => item.getBoundingClientRect())
    await expect(new Set(boxes.map((box) => box.top)).size).toBeGreaterThan(1)
    await expect(Math.max(...boxes.map((box) => box.right))).toBeLessThanOrEqual(320)
    await expect(document.documentElement.scrollWidth).toBe(320)
  },
}
