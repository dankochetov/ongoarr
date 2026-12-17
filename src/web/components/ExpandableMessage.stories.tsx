import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import type { ComponentProps } from 'react'
import { expect, fn } from 'storybook/test'
import { getUser } from '../stories/assertions'
import { ExpandableMessage } from './ExpandableMessage'

// 160 characters.
const SHORT_TEXT =
  'The tracker answered with the status 503 for the topic of this source. The service tries it again at the next check, and it keeps the stored torrent until then.'
// 161 characters.
const SHORTEST_LONG_TEXT =
  'The tracker answered with the status 503 for the topic of this source. The service tries it again at the next check, and it keeps the stored torrents until then.'
// 328 characters.
const LONG_TEXT =
  'The torrent of the topic could not be downloaded, and the search through Jackett found no release with the same topic. The direct link answered with the status 404. Jackett answered with 12 releases, and none of them belongs to the topic 640001. The service tries again at the next check and keeps the stored torrent until then.'

function MessageWithState(args: ComponentProps<typeof ExpandableMessage>) {
  const [isExpanded, setIsExpanded] = useState(args.isExpanded)
  return (
    <ExpandableMessage
      {...args}
      isExpanded={isExpanded}
      onToggle={() => {
        args.onToggle()
        setIsExpanded(!isExpanded)
      }}
    />
  )
}

const meta = {
  title: 'Primitives/ExpandableMessage',
  component: ExpandableMessage,
  args: { text: LONG_TEXT, isExpanded: false, onToggle: fn() },
  decorators: [(Story) => <div style={{ width: 480 }}>{Story()}</div>],
} satisfies Meta<typeof ExpandableMessage>

export default meta
type Story = StoryObj<typeof meta>

function getLineCount(paragraph: HTMLElement): number {
  return paragraph.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(paragraph).lineHeight)
}

export const ShortText: Story = {
  args: { text: SHORT_TEXT },
  play: async ({ canvas }) => {
    await expect(SHORT_TEXT).toHaveLength(160)
    // The text needs more than two lines at this width, and it is not cut.
    await expect(getLineCount(canvas.getByText(SHORT_TEXT))).toBeGreaterThan(2)
    await expect(canvas.queryByRole('button')).toBeNull()
  },
}

export const LongAndCollapsed: Story = {
  args: { text: SHORTEST_LONG_TEXT },
  play: async ({ canvas, userEvent, args }) => {
    await expect(SHORTEST_LONG_TEXT).toHaveLength(161)
    await expect(getLineCount(canvas.getByText(SHORTEST_LONG_TEXT))).toBe(2)
    const button = canvas.getByRole('button', { name: 'Show the full message', expanded: false })

    await userEvent.click(button)

    await expect(args.onToggle).toHaveBeenCalledTimes(1)
  },
}

export const LongAndExpanded: Story = {
  args: { isExpanded: true },
  play: async ({ canvas, userEvent, args }) => {
    await expect(getLineCount(canvas.getByText(LONG_TEXT))).toBeGreaterThan(2)
    const button = canvas.getByRole('button', { name: 'Show less', expanded: true })

    await userEvent.click(button)

    await expect(args.onToggle).toHaveBeenCalledTimes(1)
  },
}

export const FocusStaysOnTheButton: Story = {
  render: (args) => <MessageWithState {...args} />,
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await user.tab()
    await user.keyboard('{Enter}')

    const button = canvas.getByRole('button', { name: 'Show less', expanded: true })
    await expect(button).toHaveFocus()
    await expect(getLineCount(canvas.getByText(LONG_TEXT))).toBeGreaterThan(2)

    await user.keyboard(' ')

    await expect(canvas.getByRole('button', { name: 'Show the full message', expanded: false })).toHaveFocus()
    await expect(getLineCount(canvas.getByText(LONG_TEXT))).toBe(2)
  },
}
