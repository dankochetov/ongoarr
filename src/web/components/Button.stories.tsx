import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fn, waitFor } from 'storybook/test'
import { countRunningAnimations, expectFocusRing, expectWhileHovered } from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import { Button } from './Button'

const meta = {
  title: 'Primitives/Button',
  component: Button,
  args: { label: 'Check now', onClick: fn() },
} satisfies Meta<typeof Button>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const Primary: Story = { args: { variant: 'primary', label: 'Download 3 files' } }

export const Quiet: Story = { args: { variant: 'quiet' } }

export const Danger: Story = { args: { variant: 'danger', label: 'Stop following the series' } }

export const Link: Story = { args: { variant: 'link', label: 'Show the full message' } }

export const SmallLink: Story = {
  args: { variant: 'link', size: 32, label: 'Keep this one' },
  play: async ({ canvas }) => {
    const button = canvas.getByRole('button', { name: 'Keep this one' })
    await expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(24)
  },
}

export const WithIcon: Story = { args: { icon: 'plus', label: 'Add a source' } }

export const Hover: Story = {
  play: async ({ canvas, userEvent }) => {
    const button = canvas.getByRole('button', { name: 'Check now' })
    await userEvent.hover(button)
    await expectWhileHovered(button, () =>
      waitFor(() => expect(getComputedStyle(button).backgroundColor).toBe(DARK_COLORS.surfaceRaised)),
    )
  },
}

// A play function cannot hold a real pointer button down, so the move of 1 px has no assertion.
export const Pressed: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const button = canvas.getByRole('button', { name: 'Check now' })
    await userEvent.pointer({ keys: '[MouseLeft>]', target: button })
    await expect(args.onClick).not.toHaveBeenCalled()
    await userEvent.pointer({ keys: '[/MouseLeft]', target: button })
    await expect(args.onClick).toHaveBeenCalledTimes(1)
  },
}

export const KeyboardFocus: Story = {
  play: async ({ canvas, userEvent, globals }) => {
    await userEvent.tab()
    await expectFocusRing(canvas.getByRole('button', { name: 'Check now' }), globals.theme)
  },
}

export const Disabled: Story = {
  args: { isDisabled: true },
  play: async ({ canvas, userEvent, args }) => {
    const button = canvas.getByRole('button', { name: 'Check now' })
    await expect(button).toBeDisabled()
    await userEvent.click(button)
    await expect(args.onClick).not.toHaveBeenCalled()
  },
}

export const Busy: Story = {
  args: { isBusy: true },
  play: async ({ canvas, userEvent, args }) => {
    const button = canvas.getByRole('button', { name: 'Check now' })
    await expect(button).toHaveAttribute('aria-disabled', 'true')
    await expect(button).toHaveAttribute('aria-busy', 'true')
    await expect(countRunningAnimations(button)).toBe(1)
    await userEvent.click(button)
    await expect(args.onClick).not.toHaveBeenCalled()
  },
}

const request = fn<() => Promise<void>>()

/** Keeps the button busy from the start of the request until its end, like the page does. */
function RequestButton() {
  const [isBusy, setIsBusy] = useState(false)

  async function runRequest() {
    setIsBusy(true)
    try {
      await request()
    } catch {
      // The story shows only that a failed request ends the busy state.
    } finally {
      setIsBusy(false)
    }
  }

  return <Button label="Check now" icon="refresh" isBusy={isBusy} onClick={() => void runRequest()} />
}

async function expectBusyUntilRequestEnds(
  { canvas, userEvent }: Pick<Parameters<NonNullable<Story['play']>>[0], 'canvas' | 'userEvent'>,
  endRequest: (pending: PromiseWithResolvers<void>) => void,
) {
  const pending = Promise.withResolvers<void>()
  request.mockReturnValue(pending.promise)
  const button = canvas.getByRole('button', { name: 'Check now' })

  await userEvent.click(button)
  await expect(button).toHaveAttribute('aria-disabled', 'true')
  await expect(button).toHaveAttribute('aria-busy', 'true')
  await userEvent.click(button)
  await userEvent.keyboard('{Enter}')
  await expect(request).toHaveBeenCalledTimes(1)

  endRequest(pending)
  await waitFor(() => expect(button).not.toHaveAttribute('aria-disabled'))
  await expect(button).not.toHaveAttribute('aria-busy')
  await expect(button).toHaveFocus()
}

export const EnabledAfterSuccess: Story = {
  render: () => <RequestButton />,
  play: (context) => expectBusyUntilRequestEnds(context, (pending) => pending.resolve()),
}

export const EnabledAfterError: Story = {
  render: () => <RequestButton />,
  play: (context) =>
    expectBusyUntilRequestEnds(context, (pending) => pending.reject(new Error('The service did not answer.'))),
}

export const Size36: Story = { args: { size: 36, label: 'Try again' } }

export const Size32: Story = { args: { size: 32, label: 'Find 2 missing' } }
