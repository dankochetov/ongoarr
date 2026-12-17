import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fn } from 'storybook/test'
import { expectFocusRing, getUser } from '../stories/assertions'
import { PriorityField } from './PriorityField'

const LABEL = 'Priority of the rutracker source'
const ERROR_TEXT = 'Enter a whole number from 0 to 99.'

const meta = {
  title: 'Primitives/PriorityField',
  component: PriorityField,
  args: {
    label: LABEL,
    shortLabel: 'Priority',
    text: '1',
    errorText: null,
    onTextChange: fn(),
    onEnd: fn(),
    onCancel: fn(),
  },
  decorators: [(Story) => <div style={{ width: 240 }}>{Story()}</div>],
} satisfies Meta<typeof PriorityField>

export default meta
type Story = StoryObj<typeof meta>

export const Normal: Story = {
  play: async ({ canvas }) => {
    const field = canvas.getByRole('spinbutton', { name: LABEL })
    await expect(field).toHaveValue(1)
    // The short text is on the screen, and the full text is the accessible name.
    await expect(canvas.getByText('Priority')).toBeVisible()
    await expect(field).toHaveAttribute('min', '0')
    await expect(field).toHaveAttribute('max', '99')
    await expect(field).toHaveAttribute('step', '1')
    await expect(field).not.toHaveAttribute('aria-invalid')
    await expect(field).not.toHaveAccessibleDescription()
    await expect(field).not.toHaveAttribute('readonly')
  },
}

export const WithTheFullLabelOnTheScreen: Story = {
  args: { shortLabel: undefined, label: 'Priority of the nyaa source' },
  play: async ({ canvas }) => {
    await expect(canvas.getByLabelText('Priority of the nyaa source')).toBeVisible()
    await expect(canvas.getByText('Priority of the nyaa source')).toBeVisible()
  },
}

export const TypingReportsTheText: Story = {
  render: (args) => {
    const [text, setText] = useState(args.text)
    return (
      <PriorityField
        {...args}
        text={text}
        onTextChange={(next) => {
          args.onTextChange(next)
          setText(next)
        }}
      />
    )
  },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const field = canvas.getByRole('spinbutton', { name: LABEL })

    await user.clear(field)
    await user.type(field, '42')

    await expect(args.onTextChange).toHaveBeenLastCalledWith('42')
    await expect(field).toHaveValue(42)
  },
}

export const InvalidText: Story = {
  args: { text: '100', errorText: ERROR_TEXT },
  play: async ({ canvas, globals }) => {
    const field = canvas.getByRole('spinbutton', { name: LABEL })
    await expect(field).toHaveAttribute('aria-invalid', 'true')
    // The message is linked to the field and is plain text.
    await expect(field).toHaveAccessibleDescription(ERROR_TEXT)
    await expect(canvas.getByText(ERROR_TEXT)).toBeVisible()
    if (globals.theme === 'dark') await expect(getComputedStyle(field).borderColor).toBe('rgb(255, 116, 102)')
  },
}

export const EnterEndsTheEditing: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const field = canvas.getByRole('spinbutton', { name: LABEL })
    await user.click(field)

    await user.keyboard('{Enter}')

    await expect(args.onEnd).toHaveBeenCalledTimes(1)
  },
}

export const TheLossOfTheFocusEndsTheEditing: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await user.click(canvas.getByRole('spinbutton', { name: LABEL }))

    await user.tab()

    await expect(args.onEnd).toHaveBeenCalledTimes(1)
  },
}

export const EscapeCancels: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await user.click(canvas.getByRole('spinbutton', { name: LABEL }))

    await user.keyboard('{Escape}')

    await expect(args.onCancel).toHaveBeenCalledTimes(1)
    await expect(args.onEnd).not.toHaveBeenCalled()
  },
}

export const WithoutRowCallbacksEnterAndEscapeDoNothing: Story = {
  args: { onEnd: undefined, onCancel: undefined },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const field = canvas.getByRole('spinbutton', { name: LABEL })
    await user.click(field)

    await user.keyboard('{Enter}{Escape}')

    await expect(field).toHaveFocus()
  },
}

export const AWheelOverTheFocusedFieldDoesNotChangeTheValue: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const field = canvas.getByRole('spinbutton', { name: LABEL })
    await user.click(field)
    const wheel = new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true })

    field.dispatchEvent(wheel)

    await expect(wheel.defaultPrevented).toBe(true)
    await expect(field).toHaveValue(1)
    await expect(args.onTextChange).not.toHaveBeenCalled()
  },
}

export const AWheelOverAFieldWithoutFocusScrollsThePage: Story = {
  play: async ({ canvas }) => {
    const wheel = new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true })

    canvas.getByRole('spinbutton', { name: LABEL }).dispatchEvent(wheel)

    await expect(wheel.defaultPrevented).toBe(false)
  },
}

export const Busy: Story = {
  args: { isBusy: true, text: '7' },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const field = canvas.getByRole('spinbutton', { name: LABEL })
    await expect(field).toHaveAttribute('aria-busy', 'true')
    await expect(field).toHaveAttribute('readonly')
    // A busy field keeps the focus.
    field.focus()
    await expect(field).toHaveFocus()

    await user.keyboard('5')

    await expect(args.onTextChange).not.toHaveBeenCalled()
    await expect(field).toHaveValue(7)
  },
}

export const KeyboardFocus: Story = {
  play: async ({ canvas, userEvent, globals }) => {
    const user = await getUser(userEvent)

    await user.tab()

    await expectFocusRing(canvas.getByRole('spinbutton', { name: LABEL }), globals.theme)
  },
}

export const TheFieldIsAtLeast36PixelsHigh: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('spinbutton', { name: LABEL }).getBoundingClientRect().height).toBeGreaterThanOrEqual(36)
  },
}

export const LongMessageWrapsOnANarrowWidth: Story = {
  args: { text: '', errorText: ERROR_TEXT },
  decorators: [(Story) => <div style={{ width: 120 }}>{Story()}</div>],
  globals: { viewport: { value: 'width320', isRotated: false } },
  play: async ({ canvas }) => {
    const message = canvas.getByText(ERROR_TEXT)
    await expect(message.getBoundingClientRect().right).toBeLessThanOrEqual(120 + 1)
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(document.documentElement.clientWidth)
  },
}
