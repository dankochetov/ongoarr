import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'
import { expectFocusRing } from '../stories/assertions'
import { Field } from './Field'
import { Tag } from './Tag'

const meta = {
  title: 'Primitives/Field',
  component: Field,
} satisfies Meta<typeof Field>

export default meta
type Story = StoryObj<typeof meta>

export const LabelAboveCodeTags: Story = {
  args: {
    label: 'Missing in Sonarr',
    children: (
      <span style={{ display: 'flex', gap: 'var(--space-4)' }}>
        <Tag kind="code" status="missing" text="S02E05" />
        <Tag kind="code" status="missing" text="S02E06" />
      </span>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Missing in Sonarr')).toBeVisible()
  },
}

export const LabelAboveASelect: Story = {
  args: {
    label: 'Numbering',
    children: (
      <select defaultValue="automatic">
        <option value="automatic">Automatic</option>
        <option value="season-1">Season 1</option>
        <option value="absolute">Absolute numbers</option>
      </select>
    ),
  },
  play: async ({ canvas, userEvent, globals }) => {
    const select = canvas.getByRole('combobox', { name: 'Numbering' })
    const box = select.getBoundingClientRect()
    await expect(box.width).toBeGreaterThanOrEqual(24)
    await expect(box.height).toBe(40)
    await userEvent.tab()
    await expectFocusRing(select, globals.theme)
  },
}
