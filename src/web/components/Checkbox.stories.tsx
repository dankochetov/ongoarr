import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fn } from 'storybook/test'
import { expectFocusRing } from '../stories/assertions'
import { Checkbox } from './Checkbox'

const meta = {
  title: 'Primitives/Checkbox',
  component: Checkbox,
  args: { isChecked: false, ariaLabel: 'Download Moonlit Harbor - 03.mkv', onChange: fn() },
} satisfies Meta<typeof Checkbox>

export default meta
type Story = StoryObj<typeof meta>

const NAME = 'Download Moonlit Harbor - 03.mkv'

export const NotChecked: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const checkbox = canvas.getByRole('checkbox', { name: NAME })
    await expect(checkbox).not.toBeChecked()
    // The label of the box is the target of the pointer.
    const target = (checkbox as HTMLInputElement).labels![0]!.getBoundingClientRect()
    await expect(target.width).toBeGreaterThanOrEqual(24)
    await expect(target.height).toBeGreaterThanOrEqual(24)
    await userEvent.click(checkbox)
    await expect(args.onChange).toHaveBeenCalledWith(true)
  },
}

export const Checked: Story = {
  args: { isChecked: true },
  play: async ({ canvas, userEvent, args }) => {
    const checkbox = canvas.getByRole('checkbox', { name: NAME })
    await expect(checkbox).toBeChecked()
    await userEvent.click(checkbox)
    await expect(args.onChange).toHaveBeenCalledWith(false)
  },
}

export const Mixed: Story = {
  args: { isMixed: true, ariaLabel: 'Download every linked file in Season 2' },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('checkbox', { name: 'Download every linked file in Season 2' })).toBePartiallyChecked()
  },
}

export const Disabled: Story = {
  args: { isDisabled: true },
  play: async ({ canvas, userEvent, args }) => {
    const checkbox = canvas.getByRole('checkbox', { name: NAME })
    await expect(checkbox).toBeDisabled()
    await userEvent.click(checkbox)
    await expect(args.onChange).not.toHaveBeenCalled()
  },
}

export const KeyboardFocus: Story = {
  play: async ({ canvas, userEvent, globals }) => {
    await userEvent.tab()
    await expectFocusRing(canvas.getByRole('checkbox', { name: NAME }), globals.theme)
  },
}

/** Keeps the tick in state, like the mapper does. */
function TickableCheckbox() {
  const [isChecked, setIsChecked] = useState(false)
  return <Checkbox isChecked={isChecked} ariaLabel={NAME} onChange={setIsChecked} />
}

export const FocusStaysAfterAChange: Story = {
  render: () => <TickableCheckbox />,
  play: async ({ canvas, userEvent }) => {
    const checkbox = canvas.getByRole('checkbox', { name: NAME })
    await userEvent.click(checkbox)
    await expect(checkbox).toBeChecked()
    await expect(checkbox).toHaveFocus()
    await userEvent.keyboard(' ')
    await expect(checkbox).not.toBeChecked()
    await expect(checkbox).toHaveFocus()
  },
}
