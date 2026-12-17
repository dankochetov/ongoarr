import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, waitFor } from 'storybook/test'
import { expectFocusRing, expectWhileHovered, getRealUser } from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import { CommandField } from './CommandField'

const LONG_TEXT = 'Paste a link, drop a .torrent, or search'

const meta = {
  title: 'Primitives/CommandField',
  component: CommandField,
  args: { isApplePlatform: true, onOpen: fn() },
  // The field takes the free width of the top bar, so the stories give it a row to fill. The space under the row
  // puts the center of the page under the field, and the real pointer rests at that center between the stories.
  decorators: [(Story) => <div style={{ display: 'flex', paddingBottom: 200 }}>{Story()}</div>],
  beforeEach: async () => {
    // The real pointer rests where the story before left it, and a pointer over the field changes its border.
    await (await getRealUser())?.unhover(document.body)
  },
  globals: { viewport: { value: 'width1440', isRotated: false } },
} satisfies Meta<typeof CommandField>

export default meta
type Story = StoryObj<typeof meta>

export const Wide: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const field = canvas.getByRole('button', { name: /^Paste a link, drop a \.torrent, or search/ })
    await expect(canvas.getByText(LONG_TEXT)).toBeVisible()
    await expect(canvas.getByText('K')).toBeVisible()
    await expect(canvas.getByText('Command', { exact: false })).toHaveTextContent('Command')
    await expect(canvas.getByText('Add or search')).not.toBeVisible()
    // The field looks like a search field: it is wider than its text needs, and at most 560 px wide.
    await expect(field.getBoundingClientRect().width).toBe(560)
    await expect(field.getBoundingClientRect().height).toBeGreaterThanOrEqual(44)

    await userEvent.click(field)

    await expect(args.onOpen).toHaveBeenCalledTimes(1)
  },
}

export const WideOnOtherDevices: Story = {
  args: { isApplePlatform: false },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(LONG_TEXT)).toBeVisible()
    await expect(canvas.getByText('Ctrl K')).toBeVisible()
    await expect(canvas.queryByText('K')).toBeNull()
  },
}

export const Below768: Story = {
  globals: { viewport: { value: 'width767', isRotated: false } },
  play: async ({ canvas, userEvent, args }) => {
    const field = canvas.getByRole('button', { name: 'Add or search' })
    await expect(canvas.getByText('Add or search')).toBeVisible()
    await expect(canvas.getByText(LONG_TEXT)).not.toBeVisible()
    await expect(canvas.getByText('K')).not.toBeVisible()

    await userEvent.click(field)

    await expect(args.onOpen).toHaveBeenCalledTimes(1)
  },
}

export const Hover: Story = {
  play: async ({ canvas, globals }) => {
    const field = canvas.getByRole('button', { name: /^Paste a link/ })
    if (globals.theme === 'dark') await expect(getComputedStyle(field).borderColor).toBe(DARK_COLORS.fieldBorder)
    await expectWhileHovered(field, async () => {
      if (globals.theme !== 'dark') return
      await waitFor(() => expect(getComputedStyle(field).borderColor).toBe(DARK_COLORS.accent))
    })
  },
}

export const KeyboardFocus: Story = {
  play: async ({ canvas, userEvent, globals }) => {
    await userEvent.tab()
    const field = canvas.getByRole('button', { name: /^Paste a link/ })
    await expectFocusRing(field, globals.theme)
    // The ring follows the round corners of the field.
    await expect(getComputedStyle(field).borderRadius).toBe('10px')
  },
}
