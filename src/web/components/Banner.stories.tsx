import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn } from 'storybook/test'
import { getIcon } from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import { Banner } from './Banner'

const TITLE = 'No source changed for 5 days'
const MESSAGE = 'S02E03 aired on 9 October, and no source has it yet.'
// More than 160 characters.
const LONG_MESSAGE =
  'The import of S02E03 failed. Sonarr answered: The file Paper Lanterns - 03 [1080p].mkv was rejected, because it is a sample, and the quality of the file is below the quality of the existing file. No other file of the job was imported.'

const onFindRelease = fn()
const onRetry = fn()

const meta = {
  title: 'Composites/Banner',
  component: Banner,
  args: {
    tone: 'warn',
    icon: 'alert',
    title: TITLE,
    message: MESSAGE,
    role: 'note',
    isExpanded: false,
    onToggle: fn(),
  },
  decorators: [(Story) => <div style={{ width: 560 }}>{Story()}</div>],
  beforeEach: () => {
    onFindRelease.mockReset()
    onRetry.mockReset()
  },
} satisfies Meta<typeof Banner>

export default meta
type Story = StoryObj<typeof meta>

export const WarnTone: Story = {
  play: async ({ canvas, globals }) => {
    const banner = canvas.getByRole('note')
    await expect(canvas.getByText(TITLE)).toBeVisible()
    await expect(getComputedStyle(canvas.getByText(TITLE)).fontWeight).toBe('600')
    await expect(canvas.getByText(MESSAGE)).toBeVisible()
    if (globals.theme !== 'dark') return
    await expect(getComputedStyle(banner).backgroundColor).toBe(DARK_COLORS.warningTint)
    await expect(getComputedStyle(getIcon(banner, 'alert')).color).toBe(DARK_COLORS.warning)
  },
}

export const BadTone: Story = {
  args: { tone: 'bad', title: 'The import of S02E03 failed', message: 'Sonarr imported nothing.' },
  play: async ({ canvas, globals }) => {
    const banner = canvas.getByRole('note')
    if (globals.theme !== 'dark') return
    await expect(getComputedStyle(banner).backgroundColor).toBe(DARK_COLORS.missingTint)
    await expect(getComputedStyle(getIcon(banner, 'alert')).color).toBe(DARK_COLORS.missing)
  },
}

export const WithActionButtons: Story = {
  args: {
    actions: [
      { label: 'Find another release', icon: 'search', onClick: onFindRelease },
      { label: 'Try again', variant: 'quiet', onClick: onRetry },
    ],
  },
  play: async ({ canvas, userEvent }) => {
    const findRelease = canvas.getByRole('button', { name: 'Find another release' })
    const retry = canvas.getByRole('button', { name: 'Try again' })
    await expect(findRelease.getBoundingClientRect().height).toBe(36)
    await expect(retry.getBoundingClientRect().height).toBe(36)

    await userEvent.click(findRelease)

    await expect(onFindRelease).toHaveBeenCalledTimes(1)
    await expect(onRetry).not.toHaveBeenCalled()
  },
}

export const WithoutActionButtons: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText(MESSAGE)).toBeVisible()
    await expect(canvas.queryByRole('button')).toBeNull()
  },
}

export const LongMessage: Story = {
  args: { tone: 'bad', title: 'The import of S02E03 failed', message: LONG_MESSAGE },
  play: async ({ canvas, userEvent, args }) => {
    const message = canvas.getByText(LONG_MESSAGE)
    const lineHeight = Number.parseFloat(getComputedStyle(message).lineHeight)
    await expect(message.getBoundingClientRect().height).toBe(2 * lineHeight)

    await userEvent.click(canvas.getByRole('button', { name: 'Show the full message', expanded: false }))

    await expect(args.onToggle).toHaveBeenCalledTimes(1)
  },
}

export const Expanded: Story = {
  args: { tone: 'bad', title: 'The import of S02E03 failed', message: LONG_MESSAGE, isExpanded: true },
  play: async ({ canvas }) => {
    const message = canvas.getByText(LONG_MESSAGE)
    const lineHeight = Number.parseFloat(getComputedStyle(message).lineHeight)
    await expect(message.getBoundingClientRect().height).toBeGreaterThan(2 * lineHeight)
    await expect(canvas.getByRole('button', { name: 'Show less', expanded: true })).toBeVisible()
  },
}

export const RoleAlert: Story = {
  args: { tone: 'bad', role: 'alert', title: 'The preview failed', message: 'Sonarr answered 503 to parse: ' },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('alert')).toHaveTextContent('The preview failed')
    await expect(canvas.queryByRole('note')).toBeNull()
  },
}

export const RoleNote: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('note')).toHaveTextContent(TITLE)
    await expect(canvas.queryByRole('alert')).toBeNull()
  },
}

export const WithADismissButton: Story = {
  args: { onDismiss: fn() },
  play: async ({ canvas, userEvent, args }) => {
    const dismiss = canvas.getByRole('button', { name: 'Dismiss' })
    // The button has the size of an icon button, and it stands at the right end of the banner.
    await expect(dismiss.getBoundingClientRect().width).toBe(44)
    await expect(dismiss.getBoundingClientRect().height).toBe(44)
    await expect(dismiss.getBoundingClientRect().right).toBeLessThanOrEqual(canvas.getByRole('note').getBoundingClientRect().right)
    await expect(canvas.getByText(TITLE).getBoundingClientRect().right).toBeLessThanOrEqual(dismiss.getBoundingClientRect().left)

    await userEvent.click(dismiss)

    await expect(args.onDismiss).toHaveBeenCalledTimes(1)
  },
}

export const WithoutADismissButton: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole('button', { name: 'Dismiss' })).toBeNull()
  },
}

export const WithATitleAction: Story = {
  args: { message: undefined, titleAction: { label: 'Learn more', onClick: fn() }, onDismiss: fn() },
  play: async ({ canvas, userEvent, args }) => {
    const banner = canvas.getByRole('note')
    const button = canvas.getByRole('button', { name: 'Learn more' })
    await expect(canvas.getByText(TITLE)).toBeVisible()
    await expect(banner.querySelector('.expandable-message')).toBeNull()
    // The banner has one line: the title and the button stand side by side.
    await expect(banner.getBoundingClientRect().height).toBeLessThanOrEqual(48)

    await userEvent.click(button)

    await expect(args.titleAction!.onClick).toHaveBeenCalledTimes(1)
  },
}
