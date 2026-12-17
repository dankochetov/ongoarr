import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fn, waitFor, within } from 'storybook/test'
import { getFailedJobKey } from '../cards'
import { countRunningAnimations, getIcon, getRealUser, getUser } from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import { FAILED_IN_DOWNLOAD, FAILED_IN_IMPORT, LONG_IMPORT_MESSAGE } from '../stories/state-fixture'
import { FollowedSeriesBanners } from './FollowedSeriesBanners'

const meta = {
  title: 'Composites/FollowedSeriesBanners',
  component: FollowedSeriesBanners,
  args: {
    isAllPaused: false,
    isNyaaEnabled: false,
    hasSources: true,
    stalledDays: null,
    failedJobs: [],
    expandedKeys: new Set<string>(),
    retryBusyJobId: null,
    onAddSource: fn(),
    onFindRelease: fn(),
    onToggleMessage: fn(),
    onRetry: fn(),
  },
  decorators: [(Story) => <div style={{ width: 560 }}>{Story()}</div>],
  beforeEach: async () => {
    // The real pointer rests where the story before left it, and a pointer over a button changes its look.
    await (await getRealUser())?.unhover(document.body)
  },
} satisfies Meta<typeof FollowedSeriesBanners>

export default meta
type Story = StoryObj<typeof meta>

export const NoBanner: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole('note')).toBeNull()
    await expect(canvas.queryByRole('button')).toBeNull()
  },
}

export const EverySourceIsDisabled: Story = {
  args: { isAllPaused: true },
  play: async ({ canvas, globals }) => {
    const banner = canvas.getByRole('note')
    await expect(within(banner).getByText('Every source is disabled')).toBeVisible()
    await expect(
      within(banner).getByText('Ongoarr does not check this series. Enable a source to get new episodes.'),
    ).toBeVisible()
    await expect(within(banner).queryByRole('button')).toBeNull()
    if (globals.theme === 'dark') await expect(getComputedStyle(banner).backgroundColor).toBe(DARK_COLORS.warningTint)
  },
}

export const EveryTopicSourceIsDisabledWhileNyaaIsEnabled: Story = {
  args: { isAllPaused: true, isNyaaEnabled: true },
  play: async ({ canvas }) => {
    const banner = canvas.getByRole('note')
    await expect(within(banner).getByText('Every topic source is disabled')).toBeVisible()
    await expect(
      within(banner).getByText('Only the nyaa source gets new episodes. Enable a topic source to use it again.'),
    ).toBeVisible()
    await expect(within(banner).queryByText(/does not check this series/)).toBeNull()
  },
}

export const Stalled: Story = {
  args: { stalledDays: 5 },
  play: async ({ canvas, userEvent, args, globals }) => {
    const user = await getUser(userEvent)
    const banner = canvas.getByRole('note')
    await expect(within(banner).getByText('Stalled for 5 days')).toBeVisible()
    await expect(
      within(banner).getByText('Aired episodes are missing, and no source for their season has changed in that time.'),
    ).toBeVisible()
    if (globals.theme === 'dark') {
      await expect(getComputedStyle(banner).backgroundColor).toBe(DARK_COLORS.warningTint)
      await expect(getComputedStyle(getIcon(banner, 'alert')).color).toBe(DARK_COLORS.warning)
    }

    await user.click(within(banner).getByRole('button', { name: 'Add a source' }))

    await expect(args.onAddSource).toHaveBeenCalledTimes(1)
    await expect(args.onFindRelease).not.toHaveBeenCalled()

    await user.click(within(banner).getByRole('button', { name: 'Find another release' }))

    await expect(args.onFindRelease).toHaveBeenCalledTimes(1)
    await expect(args.onAddSource).toHaveBeenCalledTimes(1)
  },
}

export const StalledWithNoSources: Story = {
  args: { stalledDays: 4, hasSources: false },
  play: async ({ canvas }) => {
    const banner = canvas.getByRole('note')
    await expect(within(banner).getByText('Stalled for 4 days')).toBeVisible()
    await expect(within(banner).getByText('Aired episodes are missing, and the series has no topic source.')).toBeVisible()
    await expect(within(banner).getByRole('button', { name: 'Add a source' })).toBeVisible()
    await expect(within(banner).getByRole('button', { name: 'Find a release' })).toBeVisible()
    await expect(within(banner).queryByRole('button', { name: 'Find another release' })).toBeNull()
  },
}

export const FailedJobInTheDownloadStep: Story = {
  args: { failedJobs: [FAILED_IN_DOWNLOAD] },
  play: async ({ canvas, userEvent, args, globals }) => {
    const user = await getUser(userEvent)
    const banner = canvas.getByRole('note')
    await expect(within(banner).getByText('The download of S01E06 failed')).toBeVisible()
    await expect(within(banner).getByText('The torrent was removed from qBittorrent.')).toBeVisible()
    if (globals.theme === 'dark') {
      await expect(getComputedStyle(banner).backgroundColor).toBe(DARK_COLORS.missingTint)
      await expect(getComputedStyle(getIcon(banner, 'alert')).color).toBe(DARK_COLORS.missing)
    }

    await user.click(within(banner).getByRole('button', { name: 'Retry the download' }))

    await expect(args.onRetry).toHaveBeenCalledTimes(1)
    await expect(args.onRetry).toHaveBeenCalledWith(FAILED_IN_DOWNLOAD)
  },
}

export const FailedJobInTheImportStep: Story = {
  args: { failedJobs: [FAILED_IN_IMPORT] },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const banner = canvas.getByRole('note')
    await expect(within(banner).getByText('The import of S01E04, S01E05 failed')).toBeVisible()
    await expect(within(banner).getByText('Sonarr imported nothing.')).toBeVisible()
    await expect(canvas.queryByRole('button', { name: 'Retry the download' })).toBeNull()

    await user.click(within(banner).getByRole('button', { name: 'Retry the import' }))

    await expect(args.onRetry).toHaveBeenCalledTimes(1)
    await expect(args.onRetry).toHaveBeenCalledWith(FAILED_IN_IMPORT)
  },
}

export const FailedDownloadWithoutAMessage: Story = {
  args: { failedJobs: [{ ...FAILED_IN_DOWNLOAD, message: null }] },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('The download of S01E06 failed')).toBeVisible()
    await expect(canvas.getByText('qBittorrent reported no reason.')).toBeVisible()
  },
}

export const FailedImportWithoutAMessage: Story = {
  args: { failedJobs: [{ ...FAILED_IN_IMPORT, message: null }] },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('The import of S01E04, S01E05 failed')).toBeVisible()
    await expect(canvas.getByText('Sonarr reported no reason.')).toBeVisible()
  },
}

export const FailedJobWithALongMessage: Story = {
  args: { failedJobs: [{ ...FAILED_IN_IMPORT, message: LONG_IMPORT_MESSAGE }] },
  // The page keeps the expanded messages, so this wrapper keeps them for the story.
  render: (args) => {
    const [expandedKeys, setExpandedKeys] = useState<ReadonlySet<string>>(new Set())
    return (
      <FollowedSeriesBanners
        {...args}
        expandedKeys={expandedKeys}
        onToggleMessage={(key) => {
          args.onToggleMessage(key)
          setExpandedKeys((keys) => new Set(keys.has(key) ? [] : [key]))
        }}
      />
    )
  },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const message = canvas.getByText(LONG_IMPORT_MESSAGE)
    const lineHeight = Number.parseFloat(getComputedStyle(message).lineHeight)
    await expect(message.getBoundingClientRect().height).toBe(2 * lineHeight)

    await user.click(canvas.getByRole('button', { name: 'Show the full message', expanded: false }))

    const collapseButton = canvas.getByRole('button', { name: 'Show less', expanded: true })
    await expect(collapseButton).toHaveFocus()
    await expect(message.getBoundingClientRect().height).toBeGreaterThan(2 * lineHeight)
    await expect(args.onToggleMessage).toHaveBeenCalledTimes(1)
    await expect(args.onToggleMessage).toHaveBeenCalledWith(getFailedJobKey(4))

    await user.click(collapseButton)

    await expect(canvas.getByRole('button', { name: 'Show the full message', expanded: false })).toHaveFocus()
    await expect(message.getBoundingClientRect().height).toBe(2 * lineHeight)
  },
}

export const MoreThanSixEpisodeCodesInTheShortForm: Story = {
  args: {
    failedJobs: [
      { ...FAILED_IN_DOWNLOAD, codes: ['S01E01', 'S01E02', 'S01E03', 'S01E04', 'S01E05', 'S01E06', 'S01E07'] },
    ],
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('The download of 7 episodes, S01E01 to S01E07 failed')).toBeVisible()
    await expect(canvas.queryByText(/S01E03/)).toBeNull()
  },
}

export const SeveralFailedJobs: Story = {
  args: { failedJobs: [FAILED_IN_DOWNLOAD, FAILED_IN_IMPORT] },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const banners = canvas.getAllByRole('note')
    await expect(banners).toHaveLength(2)
    await expect(within(banners[0]!).getByText('The download of S01E06 failed')).toBeVisible()
    await expect(within(banners[1]!).getByText('The import of S01E04, S01E05 failed')).toBeVisible()
    const [newest, older] = banners.map((banner) => banner.getBoundingClientRect())
    await expect(older!.top).toBeGreaterThanOrEqual(newest!.bottom)

    await user.click(within(banners[1]!).getByRole('button', { name: 'Retry the import' }))

    await expect(args.onRetry).toHaveBeenCalledTimes(1)
    await expect(args.onRetry).toHaveBeenCalledWith(FAILED_IN_IMPORT)
  },
}

export const RetryBusy: Story = {
  args: { failedJobs: [FAILED_IN_DOWNLOAD, FAILED_IN_IMPORT], retryBusyJobId: 5 },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const busyButton = canvas.getByRole('button', { name: 'Retry the download' })

    await expect(busyButton).toHaveAttribute('aria-busy', 'true')
    await expect(busyButton).toHaveAttribute('aria-disabled', 'true')
    // The one animation that stays is the spinning icon.
    await waitFor(() => expect(countRunningAnimations(busyButton)).toBe(1))
    busyButton.focus()
    await user.keyboard('{Enter}')
    await expect(args.onRetry).not.toHaveBeenCalled()
    await expect(canvas.getByRole('button', { name: 'Retry the import' })).not.toHaveAttribute('aria-busy')
  },
}

export const RetryEnabledAgainAfterTheRequestEnded: Story = {
  args: { failedJobs: [FAILED_IN_DOWNLOAD] },
  // The button under the banner ends the request of the retry, like an answer of the service with an error does.
  // The job stays failed, like after a retry that failed.
  render: (args) => {
    const [retryBusyJobId, setRetryBusyJobId] = useState<number | null>(null)
    return (
      <>
        <FollowedSeriesBanners
          {...args}
          retryBusyJobId={retryBusyJobId}
          onRetry={(job) => {
            args.onRetry(job)
            setRetryBusyJobId(job.id)
          }}
        />
        <button type="button" onClick={() => setRetryBusyJobId(null)}>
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

export const TheDisabledBannerStandsAboveAFailedJobBanner: Story = {
  args: { isAllPaused: true, failedJobs: [FAILED_IN_DOWNLOAD] },
  play: async ({ canvas }) => {
    const [disabled, failed] = canvas.getAllByRole('note')
    await expect(within(disabled!).getByText('Every source is disabled')).toBeVisible()
    await expect(within(failed!).getByText('The download of S01E06 failed')).toBeVisible()
    await expect(failed!.getBoundingClientRect().top).toBeGreaterThanOrEqual(disabled!.getBoundingClientRect().bottom)
  },
}

export const TheStalledBannerStandsAboveAFailedJobBanner: Story = {
  args: { stalledDays: 5, failedJobs: [FAILED_IN_DOWNLOAD] },
  play: async ({ canvas }) => {
    const [stalled, failed] = canvas.getAllByRole('note')
    await expect(within(stalled!).getByText('Stalled for 5 days')).toBeVisible()
    await expect(within(failed!).getByText('The download of S01E06 failed')).toBeVisible()
    await expect(failed!.getBoundingClientRect().top).toBeGreaterThanOrEqual(stalled!.getBoundingClientRect().bottom)
  },
}
