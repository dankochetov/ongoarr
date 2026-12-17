import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'
import { Legend } from './Legend'
import { SectionHeader } from './SectionHeader'

const meta = {
  title: 'Composites/SectionHeader',
  component: SectionHeader,
  args: { title: 'Followed series', titleId: 'story-section-title', aside: <Legend /> },
  decorators: [(Story) => <section aria-labelledby="story-section-title">{Story()}</section>],
} satisfies Meta<typeof SectionHeader>

export default meta
type Story = StoryObj<typeof meta>

export const TitleWithTheLegendBesideIt: Story = {
  globals: { viewport: { value: 'width1440', isRotated: false } },
  play: async ({ canvas }) => {
    const title = canvas.getByRole('heading', { level: 2, name: 'Followed series' })
    const legend = canvas.getByRole('list', { name: 'Episode colors' })
    await expect(canvas.getByRole('region', { name: 'Followed series' })).toContainElement(legend)
    await expect(legend.getBoundingClientRect().left).toBeGreaterThan(title.getBoundingClientRect().right)
    await expect(legend.getBoundingClientRect().bottom).toBeCloseTo(title.getBoundingClientRect().bottom, 0)
  },
}
