import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fn, waitFor } from 'storybook/test'
import { countRunningAnimations, expectNoMotionWhenReduced, getIcon, getRealUser, getUser } from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import { FAILED_IN_DOWNLOAD, FAILED_IN_IMPORT, FIXTURE_NOW, atLocalTime, createJob } from '../stories/state-fixture'
import type { IconName } from './icons'
import { JobRow } from './JobRow'

/** Each job started 30 minutes before the time of the fixture, and its last change is 5 minutes old. */
const TIMES = { createdAt: atLocalTime(2026, 10, 13, 7, 30), updatedAt: atLocalTime(2026, 10, 13, 7, 55) }
const DOWNLOADING_JOB = createJob({ ...TIMES, id: 5, codes: ['S01E06'], state: 'downloading', progress: 0.42 })
const IMPORTED_JOB = createJob({ ...TIMES, id: 5, codes: ['S01E06'], state: 'imported', message: 'Imported S01E06.' })

const meta = {
  title: 'Composites/JobRow',
  component: JobRow,
  args: { job: DOWNLOADING_JOB, now: FIXTURE_NOW, isRetryBusy: false, onRetry: fn() },
  // The narrow sheet leaves this width for a row.
  decorators: [(Story) => <ul style={{ width: 411 }}>{Story()}</ul>],
  beforeEach: async () => {
    // The real pointer rests where the story before left it, and a pointer over a button changes its look.
    await (await getRealUser())?.unhover(document.body)
  },
} satisfies Meta<typeof JobRow>

export default meta
type Story = StoryObj<typeof meta>

function getRowIcon(canvas: StoryCanvas, name: IconName): HTMLElement {
  return getIcon(canvas.getAllByRole('listitem')[0]!, name)
}

export const DownloadingWithAKnownProgress: Story = {
  play: async ({ canvas, globals }) => {
    await expect(canvas.getByText('Downloading · 42%')).toBeVisible()
    const bar = canvas.getByRole('progressbar', { name: 'Download of S01E06' })
    await expect(bar).toHaveAttribute('aria-valuenow', '42')
    const icon = getRowIcon(canvas, 'download')
    await expect(icon).toBeVisible()
    if (globals.theme === 'dark') await expect(getComputedStyle(icon).color).toBe(DARK_COLORS.downloading)
  },
}

export const DownloadingWithUnknownProgress: Story = {
  args: { job: { ...DOWNLOADING_JOB, progress: null } },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Waiting for qBittorrent')).toBeVisible()
    await expect(canvas.queryByText(/%/)).toBeNull()
    const bar = canvas.getByRole('progressbar', { name: 'Download of S01E06' })
    await expect(bar).not.toHaveAttribute('aria-valuenow')
    // The block of the unknown look slides in a loop.
    await expect(countRunningAnimations(bar)).toBe(1)
  },
}

export const UnknownProgressWithReducedMotion: Story = {
  args: { job: { ...DOWNLOADING_JOB, progress: null } },
  tags: ['reduced-motion'],
  play: async ({ canvas }) => {
    const bar = canvas.getByRole('progressbar', { name: 'Download of S01E06' })
    const isMotionReduced = await expectNoMotionWhenReduced(bar)
    if (!isMotionReduced) return
    // The whole bar is striped, and it is as wide as the line of text under it.
    await expect(getComputedStyle(bar).backgroundImage).toContain('repeating-linear-gradient')
    const textBox = canvas.getByText('Waiting for qBittorrent').getBoundingClientRect()
    await expect(bar.getBoundingClientRect().left).toBe(textBox.left)
    await expect(bar.getBoundingClientRect().right).toBe(textBox.right)
  },
}

export const ImportedWithItsMessage: Story = {
  args: { job: IMPORTED_JOB },
  play: async ({ canvas, globals }) => {
    await expect(canvas.getByText('Imported S01E06.')).toBeVisible()
    await expect(canvas.queryByRole('progressbar')).toBeNull()
    const icon = getRowIcon(canvas, 'check')
    await expect(icon).toBeVisible()
    if (globals.theme === 'dark') await expect(getComputedStyle(icon).color).toBe(DARK_COLORS.have)
  },
}

export const ImportedWithoutAMessage: Story = {
  args: { job: { ...IMPORTED_JOB, message: null } },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Imported')).toBeVisible()
  },
}

export const FailedInTheDownloadStep: Story = {
  args: { job: FAILED_IN_DOWNLOAD },
  play: async ({ canvas, userEvent, args, globals }) => {
    const user = await getUser(userEvent)
    await expect(canvas.getByText('The download failed')).toBeVisible()
    await expect(canvas.getByText('The torrent was removed from qBittorrent.')).toBeVisible()
    await expect(canvas.queryByText('The import failed')).toBeNull()
    await expect(canvas.queryByRole('progressbar')).toBeNull()
    const icon = getRowIcon(canvas, 'alert')
    await expect(icon).toBeVisible()
    if (globals.theme === 'dark') await expect(getComputedStyle(icon).color).toBe(DARK_COLORS.missing)

    await user.click(canvas.getByRole('button', { name: 'Retry the download' }))

    await expect(args.onRetry).toHaveBeenCalledTimes(1)
  },
}

export const FailedInTheImportStep: Story = {
  args: { job: FAILED_IN_IMPORT },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await expect(canvas.getByText('The import failed')).toBeVisible()
    await expect(canvas.getByText('Sonarr imported nothing.')).toBeVisible()
    await expect(canvas.queryByRole('button', { name: 'Retry the download' })).toBeNull()

    await user.click(canvas.getByRole('button', { name: 'Retry the import' }))

    await expect(args.onRetry).toHaveBeenCalledTimes(1)
  },
}

export const FailedWithoutAMessage: Story = {
  args: { job: { ...FAILED_IN_IMPORT, message: null } },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('The import failed')).toBeVisible()
    await expect(canvas.queryByText(/reported no reason/)).toBeNull()
    await expect(canvas.getByRole('button', { name: 'Retry the import' })).toBeVisible()
  },
}

export const AFailedJobThatNoLongerNeedsAttentionStillHasItsRetryButton: Story = {
  args: { job: { ...FAILED_IN_DOWNLOAD, needsAttention: false } },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('The download failed')).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Retry the download' })).toBeEnabled()
  },
}

export const RetryBusyAndThenEnabledAgainAfterAFailedRetry: Story = {
  args: { job: FAILED_IN_DOWNLOAD },
  // The button under the row ends the request of the retry, like an answer of the service with an error does.
  // The job stays failed, like after a retry that failed.
  render: (args) => {
    const [isRetryBusy, setIsRetryBusy] = useState(false)
    return (
      <>
        <JobRow
          {...args}
          isRetryBusy={isRetryBusy}
          onRetry={() => {
            args.onRetry()
            setIsRetryBusy(true)
          }}
        />
        <button type="button" onClick={() => setIsRetryBusy(false)}>
          End the request
        </button>
      </>
    )
  },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const button = canvas.getByRole('button', { name: 'Retry the download' })

    await user.click(button)

    await expect(button).toHaveAttribute('aria-busy', 'true')
    await expect(button).toHaveAttribute('aria-disabled', 'true')
    // The one animation that stays is the spinning icon. The hover look of the button ends its transition.
    await waitFor(() => expect(countRunningAnimations(button)).toBe(1))
    await user.keyboard('{Enter}')
    await expect(args.onRetry).toHaveBeenCalledTimes(1)

    // A call without a pointer, so that the focus stays on the retry button.
    canvas.getByRole<HTMLButtonElement>('button', { name: 'End the request' }).click()

    await waitFor(() => expect(button).not.toHaveAttribute('aria-busy'))
    await expect(button).not.toHaveAttribute('aria-disabled')
    await expect(button).toHaveFocus()

    await user.keyboard('{Enter}')

    await expect(args.onRetry).toHaveBeenCalledTimes(2)
  },
}

export const ALongErrorTextWraps: Story = {
  args: {
    job: {
      ...FAILED_IN_IMPORT,
      message:
        'Sonarr answered 500 to manualimport: The file Moonlit%20Harbor%20-%2006%20%5B1080p%5D.mkv could not be read because the path is longer than the limit of the file system on the disk of the server.',
    },
  },
  play: async ({ canvas }) => {
    const row = canvas.getByRole('listitem')
    const message = canvas.getByText(/^Sonarr answered 500 to manualimport:/)
    const lineHeight = Number.parseFloat(getComputedStyle(message).lineHeight)
    await expect(message.getBoundingClientRect().height).toBeGreaterThan(2 * lineHeight)
    await expect(message.getBoundingClientRect().right).toBeLessThanOrEqual(row.getBoundingClientRect().right)
    await expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth)
    await expect(canvas.getByRole('button', { name: 'Retry the import' })).toBeVisible()
  },
}

export const TorrentNameWithBothTimes: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Moonlit Harbor')).toBeVisible()
    await expect(canvas.getByText('Moonlit Harbor S01 1080p WEB-DL')).toBeVisible()
    await expect(canvas.getByText('started 30 min ago')).toBeVisible()
    // The time of the last change stands in the line of the series title, at the right end of the row.
    const title = canvas.getByText('Moonlit Harbor').getBoundingClientRect()
    const lastChange = canvas.getByText('5 min ago').getBoundingClientRect()
    await expect(lastChange.top).toBeLessThan(title.bottom)
    await expect(lastChange.left).toBeGreaterThan(title.right)
    await expect(lastChange.right).toBe(canvas.getByRole('listitem').getBoundingClientRect().right)
  },
}

export const FirstRowHasNoTopBorder: Story = {
  render: (args) => (
    <>
      <JobRow {...args} />
      <JobRow {...args} job={{ ...IMPORTED_JOB, id: 4 }} />
    </>
  ),
  play: async ({ canvas }) => {
    const [first, second] = canvas.getAllByRole('listitem')
    await expect(getComputedStyle(first!).borderTopWidth).toBe('0px')
    await expect(getComputedStyle(first!).paddingTop).toBe('0px')
    await expect(getComputedStyle(second!).borderTopWidth).toBe('1px')
  },
}

export const SeveralEpisodeCodes: Story = {
  args: { job: { ...DOWNLOADING_JOB, codes: ['S02E08', 'S02E09-E10', 'S02E11'] } },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('S02E08, S02E09-E10, S02E11')).toBeVisible()
    await expect(canvas.getByRole('progressbar', { name: 'Download of S02E08, S02E09-E10, S02E11' })).toBeVisible()
  },
}

export const MoreThanSixEpisodeCodesInTheShortForm: Story = {
  args: {
    job: { ...DOWNLOADING_JOB, codes: ['S01E01', 'S01E02', 'S01E03', 'S01E04', 'S01E05', 'S01E06', 'S01E07'] },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('7 episodes, S01E01 to S01E07')).toBeVisible()
    await expect(canvas.queryByText(/S01E03/)).toBeNull()
  },
}

export const UnknownSeries: Story = {
  args: { job: { ...DOWNLOADING_JOB, seriesId: 909, seriesTitle: null } },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Unknown series')).toBeVisible()
  },
}

const FAILED_MOVIE_JOB = createJob({
  ...TIMES,
  id: 6,
  seriesId: null,
  seriesTitle: null,
  movieId: 707,
  movieTitle: 'Quiet Orbit',
  name: 'Quiet Orbit 2026 1080p WEB-DL',
  codes: [],
  state: 'failed',
  failedStep: 'import',
  message: 'Radarr imported nothing.',
  needsAttention: true,
})

export const AFailedMovieJob: Story = {
  args: { job: FAILED_MOVIE_JOB },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Quiet Orbit')).toBeVisible()
    await expect(canvas.queryByText('Unknown series')).toBeNull()
    await expect(canvas.getByText('The import failed')).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Retry the import' })).toBeVisible()
  },
}

export const ADownloadingMovieJob: Story = {
  args: { job: { ...FAILED_MOVIE_JOB, state: 'downloading', failedStep: null, message: null, progress: 0.42 } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('progressbar', { name: 'Download of Quiet Orbit' })).toBeVisible()
  },
}
