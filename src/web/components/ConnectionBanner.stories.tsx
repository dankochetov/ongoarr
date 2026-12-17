import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'
import { getRequestErrorText } from '../request-errors'
import { ConnectionBanner } from './ConnectionBanner'

// The invented key has no place where a line can break.
const LONG_TEXT =
  'Sonarr did not answer the request for the series list within 30 seconds. Check the API key 0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef in the configuration of Ongoarr.'

const meta = {
  title: 'Primitives/ConnectionBanner',
  component: ConnectionBanner,
  args: { message: getRequestErrorText(null) },
  decorators: [(Story) => <div style={{ width: 480 }}>{Story()}</div>],
} satisfies Meta<typeof ConnectionBanner>

export default meta
type Story = StoryObj<typeof meta>

export const Hidden: Story = {
  args: { message: null },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole('alert')).toBeNull()
  },
}

export const ServiceDidNotAnswer: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('alert')).toHaveTextContent(
      'The service did not answer. Check that Ongoarr is running, then try again.',
    )
  },
}

export const AnswerWithAStatus: Story = {
  args: { message: getRequestErrorText({ status: 502, bodyText: '<html>Bad Gateway</html>' }) },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('alert')).toHaveTextContent('The service answered with status 502.')
  },
}

export const ErrorTextOfTheService: Story = {
  args: { message: getRequestErrorText({ status: 502, bodyText: '{"error":"Sonarr did not answer."}' }) },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('alert')).toHaveTextContent('Sonarr did not answer.')
  },
}

export const LongTextWraps: Story = {
  args: { message: LONG_TEXT },
  play: async ({ canvas }) => {
    const banner = canvas.getByRole('alert')
    const text = canvas.getByText(LONG_TEXT)
    const lineHeight = Number.parseFloat(getComputedStyle(text).lineHeight)
    await expect(text.getBoundingClientRect().height).toBeGreaterThan(2 * lineHeight)
    // The long key still stays inside the banner.
    await expect(banner.getBoundingClientRect().width).toBe(480)
    await expect(text.getBoundingClientRect().right).toBeLessThanOrEqual(banner.getBoundingClientRect().right)
    await expect(text.scrollWidth).toBeLessThanOrEqual(text.clientWidth)
  },
}
