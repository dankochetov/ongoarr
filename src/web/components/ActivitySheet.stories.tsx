import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import type { ComponentProps } from 'react'
import { expect, fn, waitFor, within } from 'storybook/test'
import { getDownloadingCount, getFailedCount } from '../activity'
import { getJobToasts } from '../answer-changes'
import type { Job } from '../api'
import {
  clickBackdrop,
  countRunningAnimations,
  expectClosedWithFocusOn,
  expectNotCovered,
  findOpenDialog,
  findStackWithToast,
  getElementTexts,
  getRealUser,
  getUser,
} from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import { FIXTURE_NOW, STATE_ANSWER, createJob } from '../stories/state-fixture'
import { ActivityButton } from './ActivityButton'
import { ActivitySheet } from './ActivitySheet'
import { ToastStack } from './ToastStack'
import type { ToastData } from './ToastStack'

const TITLE = 'Downloads and imports'
const POLL_MILLISECONDS = 5000

type ActivitySheetStoryProps = ComponentProps<typeof ActivitySheet> & {
  /** The jobs of the state answers that follow the first one. */
  laterAnswers: Job[][]
}

/**
 * Holds the open state like the root component of the page, and the activity button opens the sheet.
 * Each press of the last button applies the next state answer: the sheet gets its jobs in new objects and a clock
 * that is 5 seconds later, and the toast stack gets the toasts of the jobs that changed.
 */
function ActivitySheetStory(props: ActivitySheetStoryProps) {
  const { isOpen: isOpenAtStart, jobs, now, onClose, laterAnswers } = props
  const [isOpen, setIsOpen] = useState(isOpenAtStart)
  const [pollCount, setPollCount] = useState(0)
  const [toasts, setToasts] = useState<ToastData[]>([])
  const shownJobs = pollCount === 0 ? jobs : structuredClone(laterAnswers[pollCount - 1]!)
  return (
    // The page is taller than the window, so that it can scroll when nothing prevents it.
    <div style={{ minHeight: 3000 }}>
      <ActivityButton
        downloadingCount={getDownloadingCount(shownJobs ?? [])}
        failedCount={getFailedCount(shownJobs ?? [])}
        onOpen={() => setIsOpen(true)}
      />
      <ActivitySheet
        isOpen={isOpen}
        jobs={shownJobs}
        now={new Date(now.getTime() + pollCount * POLL_MILLISECONDS)}
        retryBusyJobId={props.retryBusyJobId}
        onRetry={props.onRetry}
        onClose={() => {
          onClose()
          setIsOpen(false)
        }}
      />
      <button
        type="button"
        onClick={() => {
          const nextJobs = laterAnswers[pollCount]
          if (nextJobs === undefined) return
          const earlier = { ...STATE_ANSWER, jobs: [...(shownJobs ?? [])] }
          const jobToasts = getJobToasts(earlier, { ...STATE_ANSWER, jobs: nextJobs })
          setPollCount(pollCount + 1)
          setToasts(jobToasts.map((toast, index) => ({ ...toast, id: index })))
        }}
      >
        Poll the service
      </button>
      <ToastStack toasts={toasts} onDismiss={() => setToasts([])} />
    </div>
  )
}

const meta = {
  title: 'Screens/ActivitySheet',
  component: ActivitySheetStory,
  args: {
    isOpen: true,
    jobs: STATE_ANSWER.jobs,
    now: FIXTURE_NOW,
    retryBusyJobId: null,
    laterAnswers: [],
    onRetry: fn(),
    onClose: fn(),
  },
  globals: { viewport: { value: 'width1440', isRotated: false } },
  beforeEach: async () => {
    window.scrollTo(0, 0)
    // The real pointer rests where the story before left it. A pointer over a toast stops its timer.
    await (await getRealUser())?.unhover(document.body)
  },
} satisfies Meta<typeof ActivitySheetStory>

export default meta
type Story = StoryObj<typeof meta>

function getActivityButton(canvas: StoryCanvas) {
  return canvas.getByRole('button', { name: /^Downloads and imports: / })
}

/** The button stands behind the open sheet, so a call without a pointer presses it. */
function pollTheService(canvas: StoryCanvas) {
  canvas.getByRole<HTMLButtonElement>('button', { name: 'Poll the service' }).click()
}

/** The texts of each job row as the owner reads them: one text for each part of the row. */
function getRowTexts(canvas: StoryCanvas): string[][] {
  return canvas.getAllByRole('listitem').map(getElementTexts)
}

export const Head: Story = {
  play: async ({ canvas }) => {
    const sheet = await findOpenDialog(canvas, TITLE)
    await expect(sheet).toContainElement(canvas.getByRole('heading', { level: 2, name: TITLE }))
    await expect(canvas.queryByRole('presentation')).toBeNull()
    await expect(canvas.getByRole('button', { name: 'Close' })).toBeVisible()
  },
}

export const OpensFromTheActivityButtonAndReturnsTheFocusToIt: Story = {
  args: { isOpen: false },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const activityButton = getActivityButton(canvas)
    await user.click(activityButton)
    await findOpenDialog(canvas, TITLE)
    await expect(canvas.getByRole('button', { name: 'Close' })).toHaveFocus()
    // The page behind the open sheet is taller than the window, and it does not scroll.
    await expect(document.documentElement.scrollHeight).toBeGreaterThan(window.innerHeight)
    await expect(getComputedStyle(document.documentElement).overflowY).toBe('hidden')

    await user.keyboard('{Escape}')
    await expectClosedWithFocusOn(canvas, activityButton)

    await user.click(activityButton)
    await findOpenDialog(canvas, TITLE)
    await user.click(canvas.getByRole('button', { name: 'Close' }))
    await expectClosedWithFocusOn(canvas, activityButton)

    await user.click(activityButton)
    // The activity button is behind the backdrop, at the left of the sheet.
    await clickBackdrop(await findOpenDialog(canvas, TITLE), activityButton, userEvent)
    await expectClosedWithFocusOn(canvas, activityButton)
    await expect(args.onClose).toHaveBeenCalledTimes(3)
  },
}

export const NoJob: Story = {
  args: { jobs: [] },
  play: async ({ canvas }) => {
    const sheet = within(await findOpenDialog(canvas, TITLE))
    await expect(sheet.getByRole('heading', { level: 3, name: 'No downloads yet' })).toBeVisible()
    await expect(sheet.getByText('A job appears here when a download starts.')).toBeVisible()
    await expect(sheet.queryByRole('listitem')).toBeNull()
    await expect(sheet.getAllByRole('button')).toEqual([sheet.getByRole('button', { name: 'Close' })])
  },
}

export const ListWithADownloadingAnImportedAndAFailedJob: Story = {
  play: async ({ canvas }) => {
    await findOpenDialog(canvas, TITLE)
    // The newest job stands first. Each row gives the series, the last change, the torrent with its start,
    // the episode codes and the state. A failed job gives its message under its state.
    await expect(getRowTexts(canvas)).toEqual([
      [
        'Moonlit Harbor',
        '29 min ago',
        'Moonlit Harbor S01 1080p WEB-DL',
        'started 29 min ago',
        'S01E06',
        'Downloading · 42%',
      ],
      [
        'Paper Lanterns',
        '1 d ago',
        'Paper Lanterns S02 1080p',
        'started 1 d ago',
        'S02E03',
        'The import failed',
        'Sonarr imported nothing.',
        'Retry the import',
      ],
      [
        'Paper Lanterns',
        '8 d ago',
        'Paper Lanterns S02 1080p',
        'started 8 d ago',
        'S02E01, S02E02',
        'Imported S02E01, S02E02.',
      ],
    ])
    const bars = canvas.getAllByRole('progressbar')
    await expect(bars).toHaveLength(1)
    await expect(canvas.getAllByRole('listitem')[0]).toContainElement(bars[0]!)
  },
}

export const OpenedBeforeTheFirstStateAnswer: Story = {
  args: { jobs: null },
  play: async ({ canvas }) => {
    const sheet = await findOpenDialog(canvas, TITLE)
    await expect(canvas.queryByRole('listitem')).toBeNull()
    await expect(canvas.queryByText('No downloads yet')).toBeNull()
    const jobs = within(sheet).getByRole('region', { name: 'Jobs' })
    await expect(jobs).toHaveAttribute('aria-busy', 'true')
    // Each of the three placeholder blocks has a gradient that moves.
    await expect(countRunningAnimations(jobs)).toBe(3)
  },
}

const DOWNLOADING_JOB = STATE_ANSWER.jobs[0]!
const OTHER_JOBS = STATE_ANSWER.jobs.slice(1)
const NEW_JOB = createJob({
  id: 6,
  seriesId: 202,
  seriesTitle: 'Paper Lanterns',
  name: 'Paper Lanterns S02 1080p',
  codes: ['S02E03'],
  state: 'downloading',
  createdAt: FIXTURE_NOW.toISOString(),
  updatedAt: FIXTURE_NOW.toISOString(),
})
const IMPORTED_JOB: Job = { ...DOWNLOADING_JOB, state: 'imported', progress: null, message: 'Imported S01E06.' }

export const TheListUpdatesAndTheFocusStays: Story = {
  args: {
    laterAnswers: [
      [NEW_JOB, { ...DOWNLOADING_JOB, progress: 0.8 }, ...OTHER_JOBS],
      [NEW_JOB, IMPORTED_JOB, ...OTHER_JOBS],
    ],
  },
  play: async ({ canvas }) => {
    await findOpenDialog(canvas, TITLE)
    const closeButton = canvas.getByRole('button', { name: 'Close' })
    await expect(closeButton).toHaveFocus()
    const bar = canvas.getByRole('progressbar', { name: 'Download of S01E06' })
    await expect(bar).toHaveAttribute('aria-valuenow', '42')

    pollTheService(canvas)

    // The same bar gets the new value, and its fill moves through a transition.
    await waitFor(() => expect(bar).toHaveAttribute('aria-valuenow', '80'))
    await expect(countRunningAnimations(bar)).toBe(1)
    await expect(canvas.getByRole('progressbar', { name: 'Download of S01E06' })).toBe(bar)
    await expect(canvas.getByText('Downloading · 80%')).toBeVisible()
    // The new job stands first, and qBittorrent reports no progress for it yet.
    await expect(getRowTexts(canvas)[0]).toEqual([
      'Paper Lanterns',
      'just now',
      'Paper Lanterns S02 1080p',
      'started just now',
      'S02E03',
      'Waiting for qBittorrent',
    ])
    await expect(canvas.getAllByRole('listitem')).toHaveLength(4)
    await expect(canvas.getByRole('button', { name: 'Close' })).toBe(closeButton)
    await expect(closeButton).toHaveFocus()

    pollTheService(canvas)

    // The job is imported, so its row has its message and no bar.
    await waitFor(() => expect(canvas.queryByRole('progressbar', { name: 'Download of S01E06' })).toBeNull())
    await expect(getRowTexts(canvas)[1]!.slice(-2)).toEqual(['S01E06', 'Imported S01E06.'])
    await expect(closeButton).toHaveFocus()
  },
}

const MANY_JOBS = Array.from({ length: 30 }, (_, index) => createJob({ id: 30 - index, codes: [`S01E${10 + index}`] }))

export const LongListScrollsInsideTheSheet: Story = {
  args: { jobs: MANY_JOBS },
  play: async ({ canvas }) => {
    const sheet = await findOpenDialog(canvas, TITLE)
    await expect(canvas.getAllByRole('listitem')).toHaveLength(30)
    const lastCode = canvas.getByText('S01E39')
    await expect(lastCode.getBoundingClientRect().top).toBeGreaterThan(window.innerHeight)

    lastCode.scrollIntoView()

    await expect(lastCode.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight)
    // The head stays in place, and neither the sheet nor the page behind it moved.
    await expect(canvas.getByRole('heading', { name: TITLE }).getBoundingClientRect().top).toBeGreaterThan(0)
    await expect(sheet.getBoundingClientRect().top).toBe(0)
    await expect(window.scrollY).toBe(0)
  },
}

export const AtMost460PxWide: Story = {
  play: async ({ canvas }) => {
    const box = (await findOpenDialog(canvas, TITLE)).getBoundingClientRect()
    await expect(window.innerWidth).toBe(1440)
    await expect(box.width).toBe(460)
    await expect(box.right).toBe(window.innerWidth)
    await expect(box.top).toBe(0)
    await expect(box.height).toBe(window.innerHeight)
  },
}

export const FullWidthBelow768: Story = {
  globals: { viewport: { value: 'width767', isRotated: false } },
  play: async ({ canvas }) => {
    const sheet = await findOpenDialog(canvas, TITLE)
    await expect(window.innerWidth).toBe(767)
    await expect(sheet.getBoundingClientRect().width).toBe(767)
    // The sheet has no left border here, and a row starts after the padding of 16 px.
    await expect(canvas.getAllByRole('listitem')[0]!.getBoundingClientRect().left).toBe(16)
  },
}

export const AToastAboveTheOpenSheet: Story = {
  args: { laterAnswers: [[IMPORTED_JOB, ...OTHER_JOBS]] },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const sheet = await findOpenDialog(canvas, TITLE)

    pollTheService(canvas)

    // The job changed to imported, so the page puts up its toast while the sheet is open.
    const stack = await findStackWithToast(sheet, 'Moonlit Harbor: Imported S01E06.')
    await expectNotCovered(within(stack).getByText('Moonlit Harbor: Imported S01E06.'))
    const closeToast = within(stack).getByRole('button', { name: 'Close' })
    await expectNotCovered(closeToast)

    await user.click(closeToast)

    await waitFor(() => expect(within(stack).queryByText('Moonlit Harbor: Imported S01E06.')).toBeNull())
    await expect(sheet).toBeVisible()
  },
}

const FAILED_JOB = STATE_ANSWER.jobs[1]!

export const TheRetryButtonOfAFailedJobReportsItsJob: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await findOpenDialog(canvas, TITLE)
    await expect(canvas.getAllByRole('button', { name: /^Retry/ })).toHaveLength(1)

    await user.click(canvas.getByRole('button', { name: 'Retry the import' }))

    await expect(args.onRetry).toHaveBeenCalledTimes(1)
    await expect(args.onRetry).toHaveBeenCalledWith(FAILED_JOB)
  },
}

export const OnlyTheRetryButtonOfTheBusyJobIsBusy: Story = {
  args: { jobs: [{ ...FAILED_JOB, id: 8 }, ...STATE_ANSWER.jobs], retryBusyJobId: 4 },
  play: async ({ canvas }) => {
    await findOpenDialog(canvas, TITLE)
    const [otherButton, busyButton] = canvas.getAllByRole('button', { name: 'Retry the import' })
    await expect(busyButton).toHaveAttribute('aria-busy', 'true')
    await expect(otherButton).not.toHaveAttribute('aria-busy')
  },
}

export const TheFocusGoesToTheTitleOfTheSheetWhenARetryButtonDisappears: Story = {
  // The job runs again, so its row has no retry button in the next state answer.
  args: {
    laterAnswers: [
      [
        DOWNLOADING_JOB,
        { ...FAILED_JOB, state: 'downloading', failedStep: null, message: null, progress: null, needsAttention: false },
        STATE_ANSWER.jobs[2]!,
      ],
    ],
  },
  play: async ({ canvas }) => {
    await findOpenDialog(canvas, TITLE)
    const retryButton = canvas.getByRole('button', { name: 'Retry the import' })
    retryButton.focus()
    await expect(retryButton).toHaveFocus()

    pollTheService(canvas)

    await waitFor(() => expect(canvas.queryByRole('button', { name: /^Retry/ })).toBeNull())
    await expect(canvas.getByRole('heading', { level: 2, name: TITLE })).toHaveFocus()
  },
}
