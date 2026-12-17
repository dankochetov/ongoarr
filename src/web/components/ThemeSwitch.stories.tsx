import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn } from 'storybook/test'
import { expectFocusRing } from '../stories/assertions'
import { ThemeSwitch } from './ThemeSwitch'

const meta = {
  title: 'Primitives/ThemeSwitch',
  component: ThemeSwitch,
  args: { theme: 'dark', onToggle: fn() },
} satisfies Meta<typeof ThemeSwitch>

export default meta
type Story = StoryObj<typeof meta>

export const DarkTheme: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const button = canvas.getByRole('button', { name: 'Switch to the light theme' })
    const box = button.getBoundingClientRect()
    await expect([box.width, box.height]).toEqual([44, 44])
    await userEvent.click(button)
    await expect(args.onToggle).toHaveBeenCalledTimes(1)
  },
}

export const LightTheme: Story = {
  args: { theme: 'light' },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Switch to the dark theme' }))
    await expect(args.onToggle).toHaveBeenCalledTimes(1)
  },
}

export const KeyboardFocus: Story = {
  play: async ({ canvas, userEvent, globals }) => {
    await userEvent.tab()
    await expectFocusRing(canvas.getByRole('button', { name: 'Switch to the light theme' }), globals.theme)
  },
}
