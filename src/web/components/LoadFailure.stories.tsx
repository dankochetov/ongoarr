import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fn, waitFor } from 'storybook/test'
import { getUser } from '../stories/assertions'
import { LoadFailure } from './LoadFailure'

const MESSAGE = 'The service did not answer. Check that Ongoarr is running, then try again.'

const meta = {
  title: 'Composites/LoadFailure',
  component: LoadFailure,
  args: { message: MESSAGE, isRetryBusy: false, onRetry: fn() },
} satisfies Meta<typeof LoadFailure>

export default meta
type Story = StoryObj<typeof meta>

export const ErrorTextAndTryAgain: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.getByRole('alert')).toHaveTextContent(MESSAGE)

    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }))

    await expect(args.onRetry).toHaveBeenCalledTimes(1)
  },
}

export const TryAgainBusy: Story = {
  args: { isRetryBusy: true },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const button = canvas.getByRole('button', { name: 'Try again' })
    await expect(button).toHaveAttribute('aria-busy', 'true')
    await expect(button).toHaveAttribute('aria-disabled', 'true')

    await user.click(button, { force: true })

    await expect(args.onRetry).not.toHaveBeenCalled()
  },
}

export const EnabledAgainAfterTheRequestFailedAgain: Story = {
  // The page sets the busy state for the time of the request. The second button ends that request.
  render: (args) => {
    const [isRetryBusy, setIsRetryBusy] = useState(false)
    return (
      <>
        <LoadFailure
          {...args}
          isRetryBusy={isRetryBusy}
          onRetry={() => {
            args.onRetry()
            setIsRetryBusy(true)
          }}
        />
        <button type="button" onClick={() => setIsRetryBusy(false)}>
          Let the request fail again
        </button>
      </>
    )
  },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const button = canvas.getByRole('button', { name: 'Try again' })

    await user.click(button)
    await expect(button).toHaveAttribute('aria-busy', 'true')
    await expect(button).toHaveFocus()

    // A call without a pointer, so that the focus stays where the owner left it.
    canvas.getByRole<HTMLButtonElement>('button', { name: 'Let the request fail again' }).click()

    await waitFor(() => expect(button).not.toHaveAttribute('aria-busy'))
    await expect(button).not.toHaveAttribute('aria-disabled')
    await expect(button).toHaveFocus()
    await expect(canvas.getByRole('alert')).toHaveTextContent(MESSAGE)
    await user.click(button)
    await expect(args.onRetry).toHaveBeenCalledTimes(2)
  },
}
