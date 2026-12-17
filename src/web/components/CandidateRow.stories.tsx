import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn } from 'storybook/test'
import { getUser } from '../stories/assertions'
import { createCandidate } from '../stories/state-fixture'
import { CandidateRow } from './CandidateRow'

const meta = {
  title: 'Composites/CandidateRow',
  component: CandidateRow,
  args: { candidate: createCandidate(), onPreview: fn(), onDismiss: fn() },
  decorators: [(Story) => <ol style={{ width: 720 }}>{Story()}</ol>],
  globals: { viewport: { value: 'width1440', isRotated: false } },
} satisfies Meta<typeof CandidateRow>

export default meta
type Story = StoryObj<typeof meta>

export const Normal: Story = {
  play: async ({ canvas }) => {
    const row = canvas.getByRole('listitem')
    await expect(row).toHaveTextContent(/^rutracker/)
    // The values have the looks of their states, and an assumed value names its origin.
    await expect(canvas.getByRole('button', { name: 'Russian subtitles. Assumed from the rutracker tag Sub.' })).toBeVisible()
    await expect(canvas.getByRole('button', { name: '1080p. Assumed from the rutracker title.' })).toBeVisible()
    const link = canvas.getByRole('link', { name: createCandidate().title })
    await expect(link).toHaveAttribute('href', 'https://exampletracker.org/forum/viewtopic.php?t=640031')
    await expect(link).toHaveAttribute('target', '_blank')
    await expect(canvas.getByText('Adds S01E05.')).toBeVisible()
    await expect(canvas.getByRole('term')).toHaveTextContent('seeds')
    await expect(canvas.getByRole('definition')).toHaveTextContent('24')
    await expect(canvas.queryByText(/Proposed numbering/)).toBeNull()
    await expect(canvas.queryByText('Breaks a release rule')).toBeNull()
  },
}

export const ProposedNumbering: Story = {
  args: { candidate: createCandidate({ proposedSeasonNumber: 3, coveredCodes: [] }) },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByText(
        'Proposed numbering: bare numbers are episodes of season 3. You confirm it in the preview.',
      ),
    ).toBeVisible()
    await expect(canvas.queryByText(/^Adds/)).toBeNull()
  },
}

export const AddsAndReplacesEpisodes: Story = {
  args: {
    candidate: createCandidate({
      coveredCodes: ['S01E06', 'S01E07', 'S01E08'],
      replacements: [
        {
          episode: { seasonNumber: 1, episodeNumber: 5 },
          isBetter: true,
          from: { subtitleLevel: 'englishOnly', resolution: 1080 },
          to: { subtitleLevel: 'knownRussian', resolution: 1080 },
        },
      ],
      isBetterThanFile: true,
    }),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Adds S01E06 to S01E08. Replaces S01E05: English subtitles to Russian subtitles.')).toBeVisible()
  },
}

export const BreaksAReleaseRule: Story = {
  args: { candidate: createCandidate({ brokenRule: 'The release has no subtitles.', seeders: 1 }) },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Breaks a release rule')).toBeVisible()
    await expect(canvas.getByText('The release has no subtitles.')).toBeVisible()
    await expect(canvas.getByRole('term')).toHaveTextContent(/^seed$/)
  },
}

export const NoTopicLinkAndNoSeeds: Story = {
  args: { candidate: createCandidate({ topicUrl: null, seeders: null }) },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole('link')).toBeNull()
    await expect(canvas.getByText(createCandidate().title)).toBeVisible()
    await expect(canvas.getByRole('definition')).toHaveTextContent('Unknown')
  },
}

export const ActionsWithTheKeyboard: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const preview = canvas.getByRole('button', { name: 'Preview files' })
    const dismiss = canvas.getByRole('button', { name: 'Dismiss' })
    preview.focus()

    await user.keyboard('{Enter}')
    await expect(args.onPreview).toHaveBeenCalledTimes(1)

    await user.tab()
    await expect(dismiss).toHaveFocus()
    await user.keyboard(' ')
    await expect(args.onDismiss).toHaveBeenCalledTimes(1)
  },
}

export const Below768: Story = {
  args: { candidate: createCandidate({ proposedSeasonNumber: 2 }) },
  decorators: [(Story) => <ol style={{ width: 343 }}>{Story()}</ol>],
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas }) => {
    const row = canvas.getByRole('listitem')
    // Nothing in the row is wider than the row.
    await expect(row.scrollWidth).toBe(row.clientWidth)
    for (const button of canvas.getAllByRole('button')) {
      await expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(row.getBoundingClientRect().right)
    }
  },
}
