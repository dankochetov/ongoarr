import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fn } from 'storybook/test'
import { expectFocusRing, expectForcedColors, getDrawnLook } from '../stories/assertions'
import { Switch } from './Switch'

const LABEL = 'Add as a source for Moonlit Harbor'
const HELP = 'The service checks this topic and downloads new episodes.'

const meta = {
  title: 'Primitives/Switch',
  component: Switch,
  args: { id: 'follow', label: LABEL, help: HELP, isChecked: false, onChange: fn() },
} satisfies Meta<typeof Switch>

export default meta
type Story = StoryObj<typeof meta>

export const Off: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const control = canvas.getByRole('switch', { name: LABEL })
    await expect(control).not.toBeChecked()
    await expect(control).toHaveAccessibleDescription(HELP)
    const box = control.getBoundingClientRect()
    await expect([box.width, box.height]).toEqual([44, 26])
    await userEvent.click(control)
    await expect(args.onChange).toHaveBeenCalledWith(true)
  },
}

export const On: Story = {
  args: { isChecked: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('switch', { name: LABEL })).toBeChecked()
  },
}

export const KeyboardFocus: Story = {
  play: async ({ canvas, userEvent, globals }) => {
    await userEvent.tab()
    await expectFocusRing(canvas.getByRole('switch', { name: LABEL }), globals.theme)
  },
}

export const Disabled: Story = {
  args: { isDisabled: true, help: 'The torrent has no topic link and no download link to check.' },
  play: async ({ canvas, userEvent, args }) => {
    const control = canvas.getByRole('switch', { name: LABEL })
    await expect(control).toBeDisabled()
    await expect(control).toHaveAccessibleDescription('The torrent has no topic link and no download link to check.')
    await userEvent.click(control)
    await expect(args.onChange).not.toHaveBeenCalled()
  },
}

/** Keeps the state of the switch, like the mapper does. */
function ToggleableSwitch() {
  const [isChecked, setIsChecked] = useState(false)
  return <Switch id="follow" label={LABEL} help={HELP} isChecked={isChecked} onChange={setIsChecked} />
}

export const SpaceTogglesTwoTimesInARow: Story = {
  render: () => <ToggleableSwitch />,
  play: async ({ canvas, userEvent }) => {
    const control = canvas.getByRole('switch', { name: LABEL })
    await userEvent.tab()
    await userEvent.keyboard(' ')
    await expect(control).toBeChecked()
    await expect(control).toHaveFocus()
    await userEvent.keyboard(' ')
    await expect(control).not.toBeChecked()
    await expect(control).toHaveFocus()
  },
}

export const OffAndOnLookDifferentInForcedColors: Story = {
  tags: ['forced-colors'],
  render: (args) => (
    <>
      <Switch {...args} id="off" label="Switch that is off" />
      <Switch {...args} id="on" label="Switch that is on" isChecked />
    </>
  ),
  play: async ({ canvas }) => {
    if (!(await expectForcedColors())) return
    const off = getDrawnLook(canvas.getByRole('switch', { name: 'Switch that is off' }))
    const on = getDrawnLook(canvas.getByRole('switch', { name: 'Switch that is on' }))
    // The track is visible on the page, and the state shows.
    await expect(off).not.toBe(getDrawnLook(document.body))
    await expect(on).not.toBe(off)
  },
}
