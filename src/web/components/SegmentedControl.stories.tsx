import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fn, waitFor } from 'storybook/test'
import { expectFocusRing, expectForcedColors, expectWhileHovered, getDrawnLook } from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import { SegmentedControl } from './SegmentedControl'
import type { SegmentedItem } from './SegmentedControl'

const FILTERS: SegmentedItem[] = [
  { key: 'all', label: 'All series', count: 12 },
  { key: 'attention', label: 'Needs attention', count: 2, tone: 'bad' },
  { key: 'downloading', label: 'Downloading', count: 1 },
  { key: 'waiting', label: 'Waiting for a source', count: 0 },
  { key: 'upToDate', label: 'Up to date', count: 9 },
]

const FILTERS_WITHOUT_COUNTS = FILTERS.map(({ key, label }) => ({ key, label }))

const meta = {
  title: 'Primitives/SegmentedControl',
  component: SegmentedControl,
  args: { items: FILTERS, selectedKey: 'all', ariaLabel: 'Filter series', onSelect: fn() },
} satisfies Meta<typeof SegmentedControl>

export default meta
type Story = StoryObj<typeof meta>

export const OneButtonPressed: Story = {
  play: async ({ canvas, globals }) => {
    await expect(canvas.getByRole('group', { name: 'Filter series' })).toBeVisible()
    const pressed = canvas.getByRole('button', { name: 'All series 12', pressed: true })
    const box = pressed.getBoundingClientRect()
    await expect(box.width).toBeGreaterThanOrEqual(24)
    await expect(box.height).toBeGreaterThanOrEqual(24)
    await expect(canvas.getAllByRole('button', { pressed: false })).toHaveLength(4)
    // The inner border has a contrast above 3:1 with the bar.
    if (globals.theme === 'dark') {
      await expect(getComputedStyle(pressed).boxShadow).toBe(`${DARK_COLORS.textMuted} 0px 0px 0px 1px inset`)
    }
  },
}

export const NoButtonPressed: Story = {
  args: {
    selectedKey: undefined,
    ariaLabel: 'Select files',
    items: [
      { key: 'missing', label: 'Select missing' },
      { key: 'all', label: 'Select all linked' },
      { key: 'none', label: 'Select none' },
    ],
  },
  play: async ({ canvas, userEvent, args }) => {
    const button = canvas.getByRole('button', { name: 'Select missing' })
    await expect(button).not.toHaveAttribute('aria-pressed')
    await userEvent.click(button)
    await expect(args.onSelect).toHaveBeenCalledWith('missing')
  },
}

export const WithCounts: Story = { args: { selectedKey: 'downloading' } }

export const BadToneCount: Story = {
  args: { selectedKey: 'attention' },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('button', { name: 'Needs attention 2', pressed: true })).toBeVisible()
  },
}

export const CountOfZero: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const button = canvas.getByRole('button', { name: 'Waiting for a source 0' })
    await expect(button).toBeEnabled()
    await userEvent.click(button)
    await expect(args.onSelect).toHaveBeenCalledWith('waiting')
  },
}

export const WithoutCounts: Story = { args: { items: FILTERS_WITHOUT_COUNTS } }

export const Hover: Story = {
  play: async ({ canvas, userEvent }) => {
    const button = canvas.getByRole('button', { name: 'Downloading 1' })
    await userEvent.hover(button)
    await expectWhileHovered(button, () =>
      waitFor(() => expect(getComputedStyle(button).backgroundColor).toBe(DARK_COLORS.surfaceRaised)),
    )
  },
}

export const KeyboardFocus: Story = {
  play: async ({ canvas, userEvent, globals }) => {
    await userEvent.tab()
    await expectFocusRing(canvas.getByRole('button', { name: 'All series 12' }), globals.theme)
  },
}

export const MoreItemsThanTheWidthHolds: Story = {
  render: (args) => (
    <div style={{ width: 320 }}>
      <SegmentedControl {...args} />
    </div>
  ),
  play: async ({ canvas }) => {
    const group = canvas.getByRole('group', { name: 'Filter series' })
    await expect(group.getBoundingClientRect().width).toBeLessThanOrEqual(320)
    await expect(group.scrollWidth).toBeGreaterThan(group.clientWidth)
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
  },
}

/** Keeps the selected key in state, like the page does. */
function SelectableControl() {
  const [selectedKey, setSelectedKey] = useState('all')
  return (
    <SegmentedControl
      items={FILTERS}
      selectedKey={selectedKey}
      ariaLabel="Filter series"
      onSelect={setSelectedKey}
    />
  )
}

export const FocusStaysAfterAClick: Story = {
  render: () => <SelectableControl />,
  play: async ({ canvas, userEvent }) => {
    const button = canvas.getByRole('button', { name: 'Downloading 1' })
    await userEvent.click(button)
    await expect(canvas.getByRole('button', { name: 'Downloading 1', pressed: true })).toHaveFocus()
    await userEvent.keyboard('{Tab}{Enter}')
    await expect(canvas.getByRole('button', { name: 'Waiting for a source 0', pressed: true })).toHaveFocus()
  },
}

export const Disabled: Story = {
  args: { isDisabled: true },
  play: async ({ canvas }) => {
    for (const button of canvas.getAllByRole('button')) await expect(button).toBeDisabled()
  },
}

export const ThePressedButtonStandsOutInForcedColors: Story = {
  tags: ['forced-colors'],
  play: async ({ canvas }) => {
    if (!(await expectForcedColors())) return
    const pressed = canvas.getByRole('button', { name: 'All series 12', pressed: true })
    const other = canvas.getByRole('button', { name: 'Downloading 1', pressed: false })
    await expect(getDrawnLook(pressed)).not.toBe(getDrawnLook(other))
  },
}
