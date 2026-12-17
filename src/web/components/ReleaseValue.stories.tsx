import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor, within } from 'storybook/test'
import { expectFocusRing, getUser, queryTooltip } from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import { ReleaseValue } from './ReleaseValue'

const ORIGIN_TEXT = 'Assumed from the rutracker tag Sub (Rus).'

const meta = {
  title: 'Primitives/ReleaseValue',
  component: ReleaseValue,
  args: { text: 'Russian subtitles', state: 'assumed', origin: 'rutracker tag Sub (Rus)' },
  decorators: [(Story) => <div style={{ padding: '96px 240px' }}>{Story()}</div>],
} satisfies Meta<typeof ReleaseValue>

export default meta
type Story = StoryObj<typeof meta>

export const AssumedShowsItsOriginOnFocus: Story = {
  play: async ({ canvas, userEvent, globals }) => {
    const value = canvas.getByRole('button', { name: `Russian subtitles. ${ORIGIN_TEXT}` })
    await expect(queryTooltip(ORIGIN_TEXT)).toBeNull()

    const user = await getUser(userEvent)
    await user.tab()

    await expectFocusRing(value, globals.theme)
    await waitFor(() => expect(queryTooltip(ORIGIN_TEXT)).toBeVisible())
    const tag = within(value).getByText('Russian subtitles').parentElement!
    await expect(getComputedStyle(tag).borderStyle).toBe('dashed')

    await user.keyboard('{Escape}')

    await waitFor(() => expect(queryTooltip(ORIGIN_TEXT)).toBeNull())
  },
}

export const Detected: Story = {
  args: { text: '1080p', state: 'detected', origin: null },
  play: async ({ canvas, globals }) => {
    const tag = canvas.getByText('1080p').parentElement!
    await expect(tag.parentElement).toHaveTextContent('1080p, detected')
    await expect(canvas.queryByRole('button')).toBeNull()
    const look = getComputedStyle(tag)
    await expect(look.borderStyle).toBe('solid')
    if (globals.theme === 'dark') await expect(look.backgroundColor).toBe(DARK_COLORS.surfaceRaised)
  },
}

export const Unknown: Story = {
  args: { text: 'Subtitles unseen', state: 'unknown', origin: null },
  play: async ({ canvas, globals }) => {
    const tag = canvas.getByText('Subtitles unseen').parentElement!
    await expect(tag.parentElement).toHaveTextContent('Subtitles unseen, not known')
    await expect(canvas.queryByRole('button')).toBeNull()
    if (globals.theme === 'dark') await expect(getComputedStyle(tag).color).toBe(DARK_COLORS.textMuted)
  },
}
