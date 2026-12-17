import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn } from 'storybook/test'
import { getRequestErrorText } from '../request-errors'
import { getUser } from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import { PreviewFailure } from './PreviewFailure'

const SERVICE_TEXT = 'Sonarr does not have the series with the id 101.'

const meta = {
  title: 'Composites/PreviewFailure',
  component: PreviewFailure,
  args: {
    message: getRequestErrorText({ status: 502, bodyText: JSON.stringify({ error: SERVICE_TEXT }) }),
    isExpanded: false,
    onToggle: fn(),
    onRetry: fn(),
    onChangeSeries: fn(),
  },
} satisfies Meta<typeof PreviewFailure>

export default meta
type Story = StoryObj<typeof meta>

export const RedBanner: Story = {
  play: async ({ canvas, globals }) => {
    const banner = canvas.getByRole('alert')
    await expect(banner).toHaveTextContent('The preview did not load')
    await expect(banner).toHaveTextContent(SERVICE_TEXT)
    if (globals.theme === 'dark') await expect(getComputedStyle(banner).backgroundColor).toBe(DARK_COLORS.missingTint)
  },
}

export const TheTwoButtons: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Try again',
      'Choose another series',
    ])

    await (await getUser(userEvent)).click(canvas.getByRole('button', { name: 'Choose another series' }))

    await expect(args.onChangeSeries).toHaveBeenCalledTimes(1)
    await expect(args.onRetry).not.toHaveBeenCalled()
  },
}

export const ALaterPreviewFailedAndTheBannerHasTryAgainAlone: Story = {
  args: { onChangeSeries: undefined },
  play: async ({ canvas, userEvent, args }) => {
    const banner = canvas.getByRole('alert')
    await expect(banner).toHaveTextContent('The preview did not load')
    await expect(banner).toHaveTextContent(SERVICE_TEXT)
    await expect(canvas.getAllByRole('button').map((button) => button.textContent)).toEqual(['Try again'])

    await (await getUser(userEvent)).click(canvas.getByRole('button', { name: 'Try again' }))

    await expect(args.onRetry).toHaveBeenCalledTimes(1)
  },
}

export const TryAgainIsBusyWhileThePreviewLoadsAgain: Story = {
  args: { onChangeSeries: undefined, isRetryBusy: true },
  play: async ({ canvas, userEvent, args }) => {
    const button = canvas.getByRole('button', { name: 'Try again' })
    await expect(button).toHaveAttribute('aria-busy', 'true')
    // The banner keeps the error text of the failed request until a preview loads.
    await expect(canvas.getByRole('alert')).toHaveTextContent(SERVICE_TEXT)

    await (await getUser(userEvent)).click(button, { force: true })

    await expect(args.onRetry).not.toHaveBeenCalled()
  },
}

export const TryAgainIsDisabledInABusyMapper: Story = {
  args: { onChangeSeries: undefined, isDisabled: true },
  play: async ({ canvas, userEvent, args }) => {
    const button = canvas.getByRole('button', { name: 'Try again' })
    await expect(button).toBeDisabled()
    await expect(canvas.getByRole('alert')).toHaveTextContent(SERVICE_TEXT)

    await userEvent.click(button)

    await expect(args.onRetry).not.toHaveBeenCalled()
  },
}

export const ALongMessageCannotBeExpandedInABusyMapper: Story = {
  args: { onChangeSeries: undefined, isDisabled: true, message: Array(4).fill(SERVICE_TEXT).join(' ') },
  play: async ({ canvas, userEvent, args }) => {
    const toggle = canvas.getByRole('button', { name: 'Show the full message' })
    await expect(toggle).toBeDisabled()

    await userEvent.click(toggle)

    await expect(args.onToggle).not.toHaveBeenCalled()
  },
}

export const TheServiceDidNotAnswer: Story = {
  args: { message: getRequestErrorText(null) },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('alert')).toHaveTextContent(
      'The service did not answer. Check that Ongoarr is running, then try again.',
    )
  },
}

export const ErrorTextWithTheStatus: Story = {
  args: { message: getRequestErrorText({ status: 502, bodyText: '' }) },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('alert')).toHaveTextContent('The service answered with status 502.')
  },
}

export const ErrorTextOfTheService: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText(SERVICE_TEXT)).toBeVisible()
  },
}

export const TryAgainAsksForTheSamePreview: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await (await getUser(userEvent)).click(canvas.getByRole('button', { name: 'Try again' }))

    await expect(args.onRetry).toHaveBeenCalledTimes(1)
    await expect(args.onChangeSeries).not.toHaveBeenCalled()
  },
}
