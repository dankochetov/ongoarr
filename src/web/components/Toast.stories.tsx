import type { Meta, StoryObj } from '@storybook/react-vite'
import type { CSSProperties } from 'react'
import { expect, fn, waitFor, within } from 'storybook/test'
import { buildCheckNowToast, buildRetryToast, buildSourceCheckToast } from '../actions'
import { getJobToasts } from '../answer-changes'
import { COPIED_TOAST, COPY_REFUSED_TOAST } from '../clipboard'
import { UNREADABLE_FILE_TOAST, findTorrentFile } from '../dropped-files'
import { applyMapperAction, getMessageToast } from '../mapper-actions'
import type { MapperAction } from '../mapper-actions'
import { buildDownloadToast, buildFollowToast, buildSavedMappingToast } from '../mapper-state'
import { buildRemovalToast } from '../removals'
import type { SeriesRemovalTarget } from '../removals'
import {
  expectWhileHovered,
  findAnimation,
  finishAnimation,
  getIcon,
  getRealUser,
  getUser,
  isStoryTest,
} from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import { SEASON_FOLDERS_PREVIEW, TOP_FOLDER, createLoadedMapper, getNumberedPath } from '../stories/preview-fixture'
import { STATE_ANSWER } from '../stories/state-fixture'
import { getToastTime } from '../toasts'
import type { IconName } from './icons'
import { Toast } from './Toast'
import type { ToastContent } from './Toast'

const MESSAGE = 'Checked the source.'
const onRunAction = fn()

const meta = {
  title: 'Primitives/Toast',
  component: Toast,
  args: { message: MESSAGE, tone: 'neutral', icon: 'check', timeoutMs: 5000, onClose: fn(), onExpire: fn() },
  // The place has a name, because a toast has no role of its own. The stack around it has one on the page.
  decorators: [
    (Story) => (
      <div role="group" aria-label="Toast place" style={{ width: 480 }}>
        {Story()}
      </div>
    ),
  ],
  beforeEach: async () => {
    onRunAction.mockReset()
    // The real pointer rests where the story before left it, and a pointer over the toast stops the timer.
    await (await getRealUser())?.unhover(document.body)
  },
} satisfies Meta<typeof Toast>

export default meta
type Story = StoryObj<typeof meta>

function getPlace(canvas: StoryCanvas) {
  return canvas.getByRole('group', { name: 'Toast place' })
}

/** The timer of the toast is the animation of its timer line. A story moves this clock and does not wait. */
async function findTimer(canvas: StoryCanvas): Promise<CSSAnimation> {
  return waitFor(() => {
    const timer = findAnimation(getPlace(canvas), 'toast-timer')
    if (timer === undefined) throw new Error('The toast has no timer.')
    return timer
  })
}

function finishExit(canvas: StoryCanvas) {
  return finishAnimation(getPlace(canvas), 'toast-leave')
}

/** The icon of the toast by its name. A toast that draws another icon fails the story. */
function getToastIcon(canvas: StoryCanvas, name: IconName): HTMLElement {
  return getIcon(getPlace(canvas), name)
}

async function expectToastIcon(canvas: StoryCanvas, name: IconName) {
  await expect(getToastIcon(canvas, name)).toBeInTheDocument()
}

export const NeutralTone: Story = {
  play: async ({ canvas }) => {
    // The toast starts with no opacity.
    await waitFor(() => expect(canvas.getByText(MESSAGE)).toBeVisible())
    const closeButton = canvas.getByRole('button', { name: 'Close' })
    await expect(closeButton).toBeVisible()
    // The close button has the size of every icon button.
    await expect(closeButton.getBoundingClientRect().width).toBeCloseTo(44, 1)
    await expect(closeButton.getBoundingClientRect().height).toBeCloseTo(44, 1)
    await expect(canvas.getAllByRole('button')).toHaveLength(1)
    await expect((await findTimer(canvas)).effect!.getComputedTiming().duration).toBe(5000)
    await expectToastIcon(canvas, 'check')
  },
}

export const CloseButtonClosesIt: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)

    await user.click(canvas.getByRole('button', { name: 'Close' }))
    await finishExit(canvas)

    await waitFor(() => expect(args.onClose).toHaveBeenCalledTimes(1))
    await expect(args.onExpire).not.toHaveBeenCalled()
  },
}

export const TimerLineShrinks: Story = {
  play: async ({ canvas, args, globals }) => {
    const timer = await findTimer(canvas)
    const line = (timer.effect as KeyframeEffect).target!
    // A darker accent stands out on the light surface of the toast.
    if (globals.theme === 'dark') await expect(getComputedStyle(line).backgroundColor).toBe(DARK_COLORS.onInverseAccent)
    // The toast is 480 px wide. The line has half of that width after half of the 5 seconds.
    timer.pause()
    timer.currentTime = 2500
    await expect(line.getBoundingClientRect().width).toBeCloseTo(240, 0)

    timer.finish()

    await waitFor(() => expect(args.onExpire).toHaveBeenCalledTimes(1))
    await finishExit(canvas)
    await waitFor(() => expect(args.onClose).toHaveBeenCalledTimes(1))
  },
}

export const TimerStopsUnderThePointer: Story = {
  play: async ({ canvas }) => {
    const timer = await findTimer(canvas)
    await expectWhileHovered(canvas.getByText(MESSAGE), () => waitFor(() => expect(timer.playState).toBe('paused')))
    if (isStoryTest) await waitFor(() => expect(timer.playState).toBe('running'))
  },
}

export const TimerStopsWithTheFocusInside: Story = {
  args: {
    message: 'Stopped following Moonlit Harbor.',
    icon: 'unfollow',
    action: { label: 'Undo', onRun: onRunAction },
  },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const timer = await findTimer(canvas)

    await user.tab()
    await expect(canvas.getByRole('button', { name: 'Undo' })).toHaveFocus()
    await expect(timer.playState).toBe('paused')
    await user.tab()
    await expect(canvas.getByRole('button', { name: 'Close' })).toHaveFocus()
    await expect(timer.playState).toBe('paused')

    canvas.getByRole<HTMLButtonElement>('button', { name: 'Close' }).blur()
    await waitFor(() => expect(timer.playState).toBe('running'))
  },
}

export const EnterAndExitAnimation: Story = {
  // The slow entry is still running when the play function looks at it.
  decorators: [
    (Story) => <div style={{ '--duration-medium': '5000ms' } as CSSProperties}>{Story()}</div>,
  ],
  play: async ({ canvas, args }) => {
    await finishAnimation(getPlace(canvas), 'toast-enter')

    // A script click, so that no time passes before the story stops the short exit animation.
    canvas.getByRole<HTMLButtonElement>('button', { name: 'Close' }).click()
    const exit = await waitFor(() => {
      const animation = findAnimation(getPlace(canvas), 'toast-leave')
      if (animation === undefined) throw new Error('The toast has no exit animation.')
      return animation
    })
    exit.pause()

    await expect(exit.effect!.getComputedTiming().duration).toBe(150)
    await expect(args.onClose).not.toHaveBeenCalled()
    exit.finish()
    await waitFor(() => expect(args.onClose).toHaveBeenCalledTimes(1))
  },
}

export const ReducedMotion: Story = {
  tags: ['reduced-motion'],
  play: async ({ canvas, args }) => {
    const isMotionReduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    if (isStoryTest) await expect(isMotionReduced).toBe(true)
    const timer = await findTimer(canvas)
    // The toast still closes after its time.
    await expect(timer.effect!.getComputedTiming().duration).toBe(5000)
    if (isMotionReduced) {
      const timerLine = (timer.effect as KeyframeEffect).target!
      await expect(getComputedStyle(timerLine).visibility).toBe('hidden')
    }

    timer.finish()

    await waitFor(() => expect(args.onExpire).toHaveBeenCalledTimes(1))
    if (isMotionReduced) {
      const exit = findAnimation(getPlace(canvas), 'toast-leave')
      await expect(exit === undefined || exit.effect!.getComputedTiming().duration === 1).toBe(true)
    } else {
      await finishExit(canvas)
    }
    await waitFor(() => expect(args.onClose).toHaveBeenCalledTimes(1))
  },
}

export const HoverOnTheActionButton: Story = {
  args: {
    message: 'Removed the link of Series - 03.mkv.',
    icon: 'unfollow',
    action: { label: 'Undo', onRun: onRunAction },
  },
  play: async ({ canvas }) => {
    const button = canvas.getByRole('button', { name: 'Undo' })
    const backgroundAtRest = getComputedStyle(button).backgroundColor
    await expect(backgroundAtRest).toBe('rgba(0, 0, 0, 0)')
    await expectWhileHovered(button, () =>
      waitFor(() => expect(getComputedStyle(button).backgroundColor).not.toBe(backgroundAtRest)),
    )
  },
}

/** The state answer after the fixture, in which the downloading job of 'Moonlit Harbor' is imported. */
const ANSWER_AFTER_THE_IMPORT = {
  ...STATE_ANSWER,
  jobs: STATE_ANSWER.jobs.map((job) =>
    job.state === 'downloading'
      ? { ...job, state: 'imported' as const, message: 'Imported S01E06.', progress: null }
      : job,
  ),
}

export const GoodTone: Story = {
  args: getLook(getJobToasts(STATE_ANSWER, ANSWER_AFTER_THE_IMPORT)[0]!),
  play: async ({ canvas, globals }) => {
    const message = 'Moonlit Harbor: Imported S01E06.'
    await expect(canvas.getByText(message)).toBeInTheDocument()
    await expectToastIcon(canvas, 'check')
    const iconColor = getComputedStyle(getToastIcon(canvas, 'check')).color
    if (globals.theme === 'dark') await expect(iconColor).toBe(DARK_COLORS.onInverseGood)
  },
}

/** The state answer after the fixture, in which the downloading job of 'Moonlit Harbor' failed in the import step. */
const ANSWER_AFTER_THE_FAILURE = {
  ...STATE_ANSWER,
  jobs: STATE_ANSWER.jobs.map((job) =>
    job.state === 'downloading'
      ? { ...job, state: 'failed' as const, failedStep: 'import' as const, message: 'Sonarr imported nothing.' }
      : job,
  ),
}

export const BadTone: Story = {
  args: { ...getLook(getJobToasts(STATE_ANSWER, ANSWER_AFTER_THE_FAILURE)[0]!), timeoutMs: 8000 },
  play: async ({ canvas, globals }) => {
    const message = 'Moonlit Harbor: the import failed.'
    await expect(canvas.getByText(message)).toBeInTheDocument()
    await expect((await findTimer(canvas)).effect!.getComputedTiming().duration).toBe(8000)
    await expectToastIcon(canvas, 'alert')
    const icon = getToastIcon(canvas, 'alert')
    if (globals.theme === 'dark') await expect(getComputedStyle(icon).color).toBe(DARK_COLORS.onInverseBad)
  },
}

const REMOVED_LINK_MESSAGE = 'Removed the link of Moonlit Harbor - 08 [1080p].mkv to S02E08.'

export const UndoAction: Story = {
  args: {
    message: REMOVED_LINK_MESSAGE,
    icon: 'unfollow',
    timeoutMs: 6000,
    action: { label: 'Undo', onRun: onRunAction },
  },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const timer = await findTimer(canvas)
    await expect(timer.effect!.getComputedTiming().duration).toBe(6000)
    await expectToastIcon(canvas, 'unfollow')
    await expect(getIcon(canvas.getByRole('button', { name: 'Undo' }), 'undo')).toBeInTheDocument()

    await user.click(canvas.getByRole('button', { name: 'Undo' }))
    // The time of the toast ends while the toast leaves.
    timer.finish()
    await finishExit(canvas)

    await expect(onRunAction).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(args.onClose).toHaveBeenCalledTimes(1))
    await expect(args.onExpire).not.toHaveBeenCalled()
  },
}

/** The message, the tone, the icon and the action that the page gives the toast of a removal from 'Paper Lanterns'. */
function getRemovalLook(target: SeriesRemovalTarget) {
  const toast = buildRemovalToast(STATE_ANSWER.followedSeries[1]!, target, onRunAction, () => {})
  return { message: toast.message, tone: toast.tone, icon: toast.icon, action: toast.action }
}

export const UndoForARemovedSource: Story = {
  args: { ...getRemovalLook({ kind: 'source', sourceId: 3, seriesId: 202 }), timeoutMs: 6000 },
  play: async ({ canvas }) => {
    const message = 'Deleted rutracker #2 from Paper Lanterns. Episodes that it downloaded stay.'
    await waitFor(() => expect(canvas.getByText(message)).toBeVisible())
    await expectToastIcon(canvas, 'unfollow')
  },
}

export const UndoForAnUnfollow: Story = {
  args: { ...getRemovalLook({ kind: 'series', seriesId: 202 }), timeoutMs: 6000 },
  play: async ({ canvas, args }) => {
    const message = 'Stopped following Paper Lanterns and its 2 sources. Files and torrents stay.'
    await waitFor(() => expect(canvas.getByText(message)).toBeVisible())
    const timer = await findTimer(canvas)
    await expect(timer.effect!.getComputedTiming().duration).toBe(6000)
    await expectToastIcon(canvas, 'unfollow')
    await expect(canvas.getByRole('button', { name: 'Undo' })).toBeVisible()

    // The Undo time ends without a press on 'Undo'.
    timer.finish()

    await waitFor(() => expect(args.onExpire).toHaveBeenCalledTimes(1))
    await finishExit(canvas)
    await waitFor(() => expect(args.onClose).toHaveBeenCalledTimes(1))
    await expect(onRunAction).not.toHaveBeenCalled()
  },
}

export const ActionThatIsNotUndo: Story = {
  args: {
    tone: 'good',
    message: 'Mapped 5 files by their numbers.',
    action: { label: 'Map in name order', onRun: onRunAction },
  },
  play: async ({ canvas, args }) => {
    const button = canvas.getByRole('button', { name: 'Map in name order' })
    // Only the Undo button has an icon.
    await expect(within(button).queryByRole('img', { hidden: true })).toBeNull()
    const timer = await findTimer(canvas)
    await expect(timer.effect!.getComputedTiming().duration).toBe(5000)

    // The time ends, and a press on the action arrives in the same frame. Only the end of the time is reported.
    timer.finish()
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => {
        button.click()
        resolve()
      })
    })
    await finishExit(canvas)
    await waitFor(() => expect(args.onClose).toHaveBeenCalledTimes(1))
    await expect(args.onExpire).toHaveBeenCalledTimes(1)
    await expect(onRunAction).not.toHaveBeenCalled()
  },
}

export const DownloadStarted: Story = {
  // The mapper gives the codes of the selected files in name order.
  args: getLook(buildDownloadToast('Moonlit Harbor', ['S02E09-E10', 'S02E08'])),
  play: async ({ canvas, globals }) => {
    const message = 'Moonlit Harbor: the download of S02E08, S02E09-E10 started.'
    await expect(canvas.getByText(message)).toBeInTheDocument()
    await expectToastIcon(canvas, 'download')
    const iconColor = getComputedStyle(getToastIcon(canvas, 'download')).color
    if (globals.theme === 'dark') await expect(iconColor).toBe(DARK_COLORS.onInverseGood)
  },
}

const SEVEN_CODES = ['S01E01', 'S01E02', 'S01E03', 'S01E04', 'S01E05', 'S01E06', 'S01E07']

export const MoreThanSixEpisodeCodesInTheShortForm: Story = {
  args: getLook(buildDownloadToast('Moonlit Harbor', SEVEN_CODES)),
  play: async ({ canvas }) => {
    const message = 'Moonlit Harbor: the download of 7 episodes, S01E01 to S01E07 started.'
    await expect(canvas.getByText(message)).toBeInTheDocument()
    await expect(canvas.queryByText(/S01E03/)).toBeNull()
  },
}

export const DownloadStartedAndTheTopicIsOneMoreSource: Story = {
  args: getLook(buildDownloadToast('Moonlit Harbor', ['S02E08'], 'sourceAdded')),
  play: async ({ canvas }) => {
    const message = 'Moonlit Harbor: the download of S02E08 started. The topic is one more source.'
    await expect(canvas.getByText(message)).toBeInTheDocument()
    await expectToastIcon(canvas, 'download')
  },
}

export const SourceAddedWithoutADownload: Story = {
  args: getLook(buildFollowToast('Moonlit Harbor')),
  play: async ({ canvas, globals }) => {
    const message = 'Added a source to Moonlit Harbor. No download started.'
    await expect(canvas.getByText(message)).toBeInTheDocument()
    await expectToastIcon(canvas, 'check')
    const iconColor = getComputedStyle(getToastIcon(canvas, 'check')).color
    if (globals.theme === 'dark') await expect(iconColor).toBe(DARK_COLORS.onInverseGood)
    await expect(canvas.getAllByRole('button')).toHaveLength(1)
  },
}

export const MappingOfASourceSaved: Story = {
  args: getLook(buildSavedMappingToast('Moonlit Harbor')),
  play: async ({ canvas, globals }) => {
    const message = 'Saved the mapping for Moonlit Harbor.'
    await expect(canvas.getByText(message)).toBeInTheDocument()
    await expectToastIcon(canvas, 'check')
    await expect((await findTimer(canvas)).effect!.getComputedTiming().duration).toBe(5000)
    const iconColor = getComputedStyle(getToastIcon(canvas, 'check')).color
    if (globals.theme === 'dark') await expect(iconColor).toBe(DARK_COLORS.onInverseGood)
    await expect(canvas.getAllByRole('button')).toHaveLength(1)
  },
}

export const RetryOfAJobThatFailedInTheDownloadStep: Story = {
  args: getCheckLook(buildRetryToast({ failedStep: 'download' })),
  play: async ({ canvas }) => {
    await expect(canvas.getByText('The download starts again.')).toBeInTheDocument()
    await expect((await findTimer(canvas)).effect!.getComputedTiming().duration).toBe(5000)
    await expectToastIcon(canvas, 'refresh')
  },
}

export const RetryOfAJobThatFailedInTheImportStep: Story = {
  args: getCheckLook(buildRetryToast({ failedStep: 'import' })),
  play: async ({ canvas }) => {
    const message = 'The import runs again when the download is complete.'
    await expect(canvas.getByText(message)).toBeInTheDocument()
    await expect((await findTimer(canvas)).effect!.getComputedTiming().duration).toBe(5000)
    await expectToastIcon(canvas, 'refresh')
  },
}

export const CopyIcon: Story = {
  args: getLook(COPIED_TOAST),
  play: async ({ canvas }) => expectToastIcon(canvas, 'copy'),
}

export const CopyRefusedByTheBrowser: Story = {
  args: { ...getLook(COPY_REFUSED_TOAST), timeoutMs: 8000 },
  play: async ({ canvas, globals }) => {
    const message = 'The browser did not allow copying. Open the topic page instead.'
    await expect(canvas.getByText(message)).toBeInTheDocument()
    await expect((await findTimer(canvas)).effect!.getComputedTiming().duration).toBe(8000)
    await expectToastIcon(canvas, 'alert')
    const iconColor = getComputedStyle(getToastIcon(canvas, 'alert')).color
    if (globals.theme === 'dark') await expect(iconColor).toBe(DARK_COLORS.onInverseBad)
  },
}

export const FailedAction: Story = {
  args: { tone: 'bad', icon: 'alert', timeoutMs: 8000, message: 'The source is disabled. Enable the source first.' },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await expect(canvas.getByText('The source is disabled. Enable the source first.')).toBeInTheDocument()
    await expect((await findTimer(canvas)).effect!.getComputedTiming().duration).toBe(8000)
    await expectToastIcon(canvas, 'alert')

    // The close button closes the toast before its time ends.
    await user.click(canvas.getByRole('button', { name: 'Close' }))
    await finishExit(canvas)

    await waitFor(() => expect(args.onClose).toHaveBeenCalledTimes(1))
    await expect(args.onExpire).not.toHaveBeenCalled()
  },
}

/** The message, the tone and the icon that the page gives a toast. */
function getLook({ message, tone, icon }: ToastContent) {
  return { message, tone, icon }
}

/** The toast that the page shows for a check, with its time. */
function getCheckLook(toast: ToastContent) {
  return { ...getLook(toast), timeoutMs: getToastTime(toast.tone) }
}

const CHECK_ERROR = 'Jackett found no release for the topic exampletracker:640001.'
const FAILED_CHECK = { sourceId: 1, outcome: 'failed' as const, error: CHECK_ERROR }
const GOOD_CHECK = { sourceId: 2, outcome: 'checked' as const }

export const CheckOfOneSource: Story = {
  args: getCheckLook(buildSourceCheckToast(GOOD_CHECK)),
  play: async ({ canvas, globals }) => {
    await expect(canvas.getByText('Checked the source.')).toBeInTheDocument()
    await expect((await findTimer(canvas)).effect!.getComputedTiming().duration).toBe(5000)
    await expectToastIcon(canvas, 'check')
    const iconColor = getComputedStyle(getToastIcon(canvas, 'check')).color
    if (globals.theme === 'dark') await expect(iconColor).toBe(DARK_COLORS.onInverseGood)
  },
}

export const FailedCheckOfOneSource: Story = {
  args: getCheckLook(buildSourceCheckToast(FAILED_CHECK)),
  play: async ({ canvas, globals }) => {
    const message = `The check failed. ${CHECK_ERROR}`
    await expect(canvas.getByText(message)).toBeInTheDocument()
    await expect((await findTimer(canvas)).effect!.getComputedTiming().duration).toBe(8000)
    await expectToastIcon(canvas, 'alert')
    const iconColor = getComputedStyle(getToastIcon(canvas, 'alert')).color
    if (globals.theme === 'dark') await expect(iconColor).toBe(DARK_COLORS.onInverseBad)
  },
}

export const CheckNowWithEveryCheckGood: Story = {
  args: getCheckLook(buildCheckNowToast('Paper Lanterns', [{ sourceId: 1, outcome: 'checked' }, GOOD_CHECK])),
  play: async ({ canvas }) => {
    const message = 'Paper Lanterns: checked 2 sources.'
    await expect(canvas.getByText(message)).toBeInTheDocument()
    await expect((await findTimer(canvas)).effect!.getComputedTiming().duration).toBe(5000)
    await expectToastIcon(canvas, 'check')
  },
}

export const CheckNowWithFailedChecks: Story = {
  args: getCheckLook(buildCheckNowToast('Paper Lanterns', [FAILED_CHECK, GOOD_CHECK])),
  play: async ({ canvas, globals }) => {
    const message = 'Paper Lanterns: 1 of 2 checks failed.'
    await expect(canvas.getByText(message)).toBeInTheDocument()
    await expect((await findTimer(canvas)).effect!.getComputedTiming().duration).toBe(8000)
    await expectToastIcon(canvas, 'alert')
    const iconColor = getComputedStyle(getToastIcon(canvas, 'alert')).color
    if (globals.theme === 'dark') await expect(iconColor).toBe(DARK_COLORS.onInverseBad)
  },
}

const STARTED_JOB = { sourceId: 2, outcome: 'startedJob' as const, jobId: 12 }

export const CheckThatStartedAJob: Story = {
  args: getCheckLook(buildCheckNowToast('Paper Lanterns', [{ sourceId: 1, outcome: 'checked' }, STARTED_JOB])),
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Paper Lanterns: checked 2 sources. A download started.')).toBeInTheDocument()
    await expect((await findTimer(canvas)).effect!.getComputedTiming().duration).toBe(5000)
  },
}

const NOT_A_TORRENT_FILE = getLook(findTorrentFile(['holiday.jpg'])!.toast!)

export const DroppedFileThatIsNotATorrentFile: Story = {
  args: { ...NOT_A_TORRENT_FILE, timeoutMs: 8000 },
  play: async ({ canvas, globals }) => {
    const message = 'holiday.jpg is not a .torrent file. Choose a file that ends in .torrent.'
    await expect(canvas.getByText(message)).toBeInTheDocument()
    await expectToastIcon(canvas, 'alert')
    const iconColor = getComputedStyle(getToastIcon(canvas, 'alert')).color
    if (globals.theme === 'dark') await expect(iconColor).toBe(DARK_COLORS.onInverseBad)
  },
}

export const FileThatTheBrowserCouldNotRead: Story = {
  args: { ...getLook(UNREADABLE_FILE_TOAST), timeoutMs: 8000 },
  play: async ({ canvas, globals }) => {
    const message = 'The browser could not read this file. Try to choose it again.'
    await expect(canvas.getByText(message)).toBeInTheDocument()
    await expectToastIcon(canvas, 'alert')
    const iconColor = getComputedStyle(getToastIcon(canvas, 'alert')).color
    if (globals.theme === 'dark') await expect(iconColor).toBe(DARK_COLORS.onInverseBad)
  },
}

const SEVERAL_FILES = getLook(findTorrentFile(['notes.txt', 'Moonlit Harbor S01.torrent', 'cover.jpg'])!.toast!)

export const SeveralDroppedFiles: Story = {
  args: SEVERAL_FILES,
  play: async ({ canvas, globals }) => {
    const message = 'Previewing Moonlit Harbor S01.torrent. These files were ignored: notes.txt, cover.jpg.'
    await expect(canvas.getByText(message)).toBeInTheDocument()
    await expectToastIcon(canvas, 'alert')
    // The neutral tone: the icon has the text color of the inverse surface and not the color of the bad tone.
    const iconColor = getComputedStyle(getToastIcon(canvas, 'alert')).color
    if (globals.theme === 'dark') await expect(iconColor).toBe(DARK_COLORS.background)
  },
}

/**
 * The toast that the page shows for the message of the last of these mapper actions, with its time.
 * The actions change the fixture of the mapper state, in which the files 08 and 09 are ticked.
 */
function getActionToast(...actions: MapperAction[]) {
  const { step } = actions.reduce(applyMapperAction, createLoadedMapper(SEASON_FOLDERS_PREVIEW))
  const messages = step.kind === 'loaded' ? step.mapping.messages : []
  const { message, tone, icon, action } = getMessageToast(messages[0]!, onRunAction)
  return { message, tone, icon, action, timeoutMs: getToastTime(tone, action?.label) }
}

export const RemovedLinkWithUndo: Story = {
  args: getActionToast({ kind: 'removeLink', path: getNumberedPath('08') }),
  play: async ({ canvas, userEvent }) => {
    const message = 'Removed the link of Moonlit Harbor - 08 [1080p].mkv to S02E08.'
    await expect(canvas.getByText(message)).toBeInTheDocument()
    await expectToastIcon(canvas, 'unfollow')
    await expect((await findTimer(canvas)).effect!.getComputedTiming().duration).toBe(6000)
    const undo = canvas.getByRole('button', { name: 'Undo' })
    await expect(getIcon(undo, 'undo')).toBeInTheDocument()

    await (await getUser(userEvent)).click(undo)

    // The button names the step of the mapper history that made the toast, which is the first step here.
    await expect(onRunAction).toHaveBeenCalledWith({ kind: 'undoToastStep', stepId: 1 })
    await finishExit(canvas)
  },
}

export const ResultOfARangeAction: Story = {
  // By number file 07 lands on the target S02E08, and the files 08 and 09 follow it.
  args: getActionToast(
    { kind: 'toggleFile', path: getNumberedPath('07') },
    { kind: 'mapSelectedFiles', target: { seasonNumber: 2, episodeNumber: 8 } },
  ),
  play: async ({ canvas, userEvent, globals }) => {
    const message =
      'Mapped 3 files by number. The first is 07 on S02E08, and the last is 09 on S02E10. ' +
      'S02E10 has not aired yet. Check that the file holds this episode.'
    await expect(canvas.getByText(message)).toBeInTheDocument()
    await expectToastIcon(canvas, 'check')
    await expect((await findTimer(canvas)).effect!.getComputedTiming().duration).toBe(5000)
    const iconColor = getComputedStyle(getToastIcon(canvas, 'check')).color
    if (globals.theme === 'dark') await expect(iconColor).toBe(DARK_COLORS.onInverseGood)
    const otherMethod = canvas.getByRole('button', { name: 'Map in name order' })
    // Only the Undo button has an icon.
    await expect(within(otherMethod).queryByRole('img', { hidden: true })).toBeNull()

    await (await getUser(userEvent)).click(otherMethod)

    // The button names the same files and the same target with the other method.
    await expect(onRunAction).toHaveBeenCalledWith({
      kind: 'mapWithOtherMethod',
      stepId: expect.any(Number),
      requestNumber: 0,
      paths: expect.arrayContaining(['07', '08', '09'].map(getNumberedPath)),
      target: { seasonNumber: 2, episodeNumber: 8 },
      isOnSeasonHeader: false,
      method: 'inNameOrder',
    })
    await finishExit(canvas)
  },
}

export const RemovedEndOfALinkWithUndo: Story = {
  // The file 08 has the episodes S02E08 and S02E09, and the owner drops the end of S02E09 on empty space.
  args: getActionToast(
    { kind: 'setCode', path: getNumberedPath('08'), text: 'S02E08-E09' },
    { kind: 'removeEnd', path: getNumberedPath('08'), episode: { seasonNumber: 2, episodeNumber: 9 } },
  ),
  play: async ({ canvas, userEvent }) => {
    const message = 'Removed S02E09 from the link of Moonlit Harbor - 08 [1080p].mkv.'
    await expect(canvas.getByText(message)).toBeInTheDocument()
    await expectToastIcon(canvas, 'unfollow')
    await expect((await findTimer(canvas)).effect!.getComputedTiming().duration).toBe(6000)

    await (await getUser(userEvent)).click(canvas.getByRole('button', { name: 'Undo' }))

    // The button names the step of the removal, which is the second step here.
    await expect(onRunAction).toHaveBeenCalledWith({ kind: 'undoToastStep', stepId: 2 })
    await finishExit(canvas)
  },
}

export const RefusedMoveOfAnEnd: Story = {
  // The file 08 has the episodes S02E08 and S02E09. Its end S02E09 would leave a gap at S02E11.
  args: getActionToast(
    { kind: 'setCode', path: getNumberedPath('08'), text: 'S02E08-E09' },
    {
      kind: 'moveEnd',
      path: getNumberedPath('08'),
      from: { seasonNumber: 2, episodeNumber: 9 },
      to: { seasonNumber: 2, episodeNumber: 11 },
    },
  ),
  play: async ({ canvas, globals }) => {
    const message = 'S02E09 was not moved to S02E11, because the episodes of one file must follow each other.'
    await expect(canvas.getByText(message)).toBeInTheDocument()
    await expectToastIcon(canvas, 'alert')
    await expect((await findTimer(canvas)).effect!.getComputedTiming().duration).toBe(8000)
    await expect(canvas.getAllByRole('button')).toEqual([canvas.getByRole('button', { name: 'Close' })])
    const iconColor = getComputedStyle(getToastIcon(canvas, 'alert')).color
    if (globals.theme === 'dark') await expect(iconColor).toBe(DARK_COLORS.onInverseBad)
  },
}

export const ResultOfAFolderActionWithTheButtonForTheOtherMethod: Story = {
  // The files 01 to 09 and 09v2 stand directly in the top folder. The files in its subfolders are not touched.
  args: getActionToast({
    kind: 'mapFromPort',
    port: { kind: 'folder', id: TOP_FOLDER },
    target: { kind: 'episode', episode: { seasonNumber: 2, episodeNumber: 2 } },
  }),
  play: async ({ canvas, userEvent }) => {
    const message =
      'Mapped 10 files by number. The first is 01 on S02E02, and the last is 09 on S02E10. ' +
      'S02E10 has not aired yet. Check that the files hold this episode.'
    await expect(canvas.getByText(message)).toBeInTheDocument()
    await expectToastIcon(canvas, 'check')
    await expect((await findTimer(canvas)).effect!.getComputedTiming().duration).toBe(5000)

    await (await getUser(userEvent)).click(canvas.getByRole('button', { name: 'Map in name order' }))

    await expect(onRunAction).toHaveBeenCalledWith({
      kind: 'mapWithOtherMethod',
      stepId: expect.any(Number),
      requestNumber: 0,
      paths: expect.arrayContaining(['01', '09', '09v2'].map(getNumberedPath)),
      target: { seasonNumber: 2, episodeNumber: 2 },
      isOnSeasonHeader: false,
      method: 'inNameOrder',
    })
    await finishExit(canvas)
  },
}

export const OneFileWithoutANumberOnASeasonHeader: Story = {
  args: getActionToast({
    kind: 'mapFromPort',
    port: { kind: 'file', id: `${TOP_FOLDER}/sample.mkv` },
    target: { kind: 'season', seasonNumber: 1 },
  }),
  play: async ({ canvas, globals }) => {
    const message = 'The name of sample.mkv has no episode number, so nothing changed.'
    await expect(canvas.getByText(message)).toBeInTheDocument()
    await expectToastIcon(canvas, 'alert')
    await expect((await findTimer(canvas)).effect!.getComputedTiming().duration).toBe(8000)
    // The file is always mapped by its number, so the toast offers no other method.
    await expect(canvas.getAllByRole('button')).toEqual([canvas.getByRole('button', { name: 'Close' })])
    const iconColor = getComputedStyle(getToastIcon(canvas, 'alert')).color
    if (globals.theme === 'dark') await expect(iconColor).toBe(DARK_COLORS.onInverseBad)
  },
}

export const RangeActionThatMappedNothing: Story = {
  // The sample has no number in its name, so the method by number gives it no position.
  args: getActionToast({
    kind: 'mapWithOtherMethod',
    stepId: null,
    requestNumber: 0,
    paths: [`${TOP_FOLDER}/sample.mkv`],
    target: { seasonNumber: 2, episodeNumber: 8 },
    isOnSeasonHeader: false,
    method: 'byNumber',
  }),
  play: async ({ canvas, globals }) => {
    const message =
      'No file was mapped by number, so nothing changed. ' +
      '1 file was skipped, because its name has no episode number. ' +
      'Map the files in name order, or link each file by hand.'
    await expect(canvas.getByText(message)).toBeInTheDocument()
    await expectToastIcon(canvas, 'alert')
    await expect((await findTimer(canvas)).effect!.getComputedTiming().duration).toBe(8000)
    // The toast offers no other method, so the close button is its only button.
    await expect(canvas.getAllByRole('button')).toEqual([canvas.getByRole('button', { name: 'Close' })])
    const iconColor = getComputedStyle(getToastIcon(canvas, 'alert')).color
    if (globals.theme === 'dark') await expect(iconColor).toBe(DARK_COLORS.onInverseBad)
  },
}

export const RefusedLink: Story = {
  args: getActionToast({
    kind: 'addEpisode',
    path: getNumberedPath('06'),
    episode: { seasonNumber: 2, episodeNumber: 10 },
  }),
  play: async ({ canvas, globals }) => {
    const message =
      'S02E10 was not added, because the episodes of one file must follow each other. ' +
      'Pick an episode next to S02E06.'
    await expect(canvas.getByText(message)).toBeInTheDocument()
    await expectToastIcon(canvas, 'alert')
    await expect((await findTimer(canvas)).effect!.getComputedTiming().duration).toBe(8000)
    await expect(canvas.queryByRole('button', { name: 'Undo' })).toBeNull()
    const iconColor = getComputedStyle(getToastIcon(canvas, 'alert')).color
    if (globals.theme === 'dark') await expect(iconColor).toBe(DARK_COLORS.onInverseBad)
  },
}

export const WarningForAnEpisodeThatHasNotAired: Story = {
  args: getActionToast({
    kind: 'linkFile',
    path: getNumberedPath('07'),
    episode: { seasonNumber: 2, episodeNumber: 10 },
  }),
  play: async ({ canvas, globals }) => {
    const message = 'S02E10 has not aired yet. Check that the file holds this episode.'
    await expect(canvas.getByText(message)).toBeInTheDocument()
    await expectToastIcon(canvas, 'alert')
    await expect((await findTimer(canvas)).effect!.getComputedTiming().duration).toBe(8000)
    await expect(canvas.queryByRole('button', { name: 'Undo' })).toBeNull()
    const iconColor = getComputedStyle(getToastIcon(canvas, 'alert')).color
    if (globals.theme === 'dark') await expect(iconColor).toBe(DARK_COLORS.onInverseBad)
  },
}

export const NewConflict: Story = {
  // The second version shares the episode S02E09 with its ticked first version.
  args: getActionToast({ kind: 'toggleFile', path: getNumberedPath('09v2') }),
  play: async ({ canvas, globals }) => {
    const message =
      'S02E09 has 2 selected files: Moonlit Harbor - 09 [1080p].mkv, Moonlit Harbor - 09v2 [1080p].mkv. ' +
      'Keep one file for each episode.'
    await expect(canvas.getByText(message)).toBeInTheDocument()
    await expectToastIcon(canvas, 'alert')
    await expect((await findTimer(canvas)).effect!.getComputedTiming().duration).toBe(5000)
    await expect(canvas.queryByRole('button', { name: 'Undo' })).toBeNull()
    // The neutral tone: the icon has the text color of the inverse surface.
    const iconColor = getComputedStyle(getToastIcon(canvas, 'alert')).color
    if (globals.theme === 'dark') await expect(iconColor).toBe(DARK_COLORS.background)
  },
}
