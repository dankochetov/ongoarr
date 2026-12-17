import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'
import { DARK_COLORS } from '../stories/dark-colors'
import { FactList } from './FactList'

const meta = {
  title: 'Primitives/FactList',
  component: FactList,
  args: {
    items: [
      { value: 'S02E10', caption: 'newest' },
      { value: '4', caption: 'wins' },
    ],
  },
} satisfies Meta<typeof FactList>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  play: async ({ canvas }) => {
    const [value] = canvas.getAllByRole('definition')
    const [caption] = canvas.getAllByRole('term')
    await expect(value).toHaveTextContent('S02E10')
    await expect(caption).toHaveTextContent('newest')
    // The mono value of 14 px stands above its small caption.
    await expect(value!.getBoundingClientRect().bottom).toBeLessThanOrEqual(caption!.getBoundingClientRect().top)
    await expect(getComputedStyle(value!).fontSize).toBe('14px')
    await expect(getComputedStyle(value!).fontFamily).toContain('JetBrains Mono')
    await expect(getComputedStyle(caption!).fontSize).toBe('12px')
  },
}

export const ValueThatIsALink: Story = {
  args: {
    items: [
      {
        value: 'exampletracker.org',
        caption: 'topic',
        link: 'https://exampletracker.org/forum/viewtopic.php?t=640001',
      },
    ],
  },
  play: async ({ canvas }) => {
    const link = canvas.getByRole('link', { name: 'exampletracker.org' })
    await expect(link).toHaveAttribute('href', 'https://exampletracker.org/forum/viewtopic.php?t=640001')
    await expect(link).toHaveAttribute('target', '_blank')
  },
}

export const LargerValues: Story = {
  args: {
    size: 'md',
    items: [
      { value: '12', caption: 'files' },
      { value: '4.2 GB', caption: 'to download' },
    ],
  },
  play: async ({ canvas }) => {
    await expect(getComputedStyle(canvas.getAllByRole('definition')[0]!).fontSize).toBe('16px')
  },
}

export const BadTone: Story = {
  args: {
    size: 'md',
    items: [
      { value: '12', caption: 'files' },
      { value: '2', caption: 'conflicts', tone: 'bad' },
    ],
  },
  play: async ({ canvas, globals }) => {
    const [files, conflicts] = canvas.getAllByRole('definition')
    await expect(conflicts).toHaveTextContent('2')
    await expect(getComputedStyle(conflicts!).color).not.toBe(getComputedStyle(files!).color)
    if (globals.theme === 'dark') await expect(getComputedStyle(conflicts!).color).toBe(DARK_COLORS.missing)
  },
}

export const WrapsOnASmallWidth: Story = {
  args: {
    items: [
      { value: 'S02E10', caption: 'newest' },
      { value: '4', caption: 'wins' },
      { value: '12', caption: 'files' },
    ],
  },
  decorators: [(Story) => <div style={{ width: 120 }}>{Story()}</div>],
  play: async ({ canvas }) => {
    const [first, , third] = canvas.getAllByRole('definition')
    await expect(third!.getBoundingClientRect().top).toBeGreaterThan(first!.getBoundingClientRect().bottom)
  },
}

export const SingularCaption: Story = {
  args: { items: [{ value: '1', caption: 'file' }] },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('definition')).toHaveTextContent('1')
    await expect(canvas.getByRole('term')).toHaveTextContent(/^file$/)
  },
}
