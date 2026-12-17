import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, waitFor } from 'storybook/test'
import { countRunningAnimations, getUser } from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import { SourceMenu } from './SourceMenu'

const TRIGGER_LABEL = 'More actions for the exampletracker source'
const TOPIC_URL = 'https://exampletracker.org/forum/viewtopic.php?t=640001'

const meta = {
  title: 'Composites/SourceMenu',
  component: SourceMenu,
  args: {
    siteName: 'exampletracker',
    topicUrl: TOPIC_URL,
    moves: { canMoveUp: true, canMoveDown: true },
    isCheckBusy: false,
    isMoveBusy: false,
    isPaused: false,
    onCheck: fn(),
    onMoveUp: fn(),
    onMoveDown: fn(),
    onCopyLink: fn(),
    onRemove: fn(),
  },
  // The menu stands at the right, so that its list has room at the left of its button.
  decorators: [(Story) => <div style={{ display: 'flex', justifyContent: 'flex-end', minHeight: 240 }}>{Story()}</div>],
} satisfies Meta<typeof SourceMenu>

export default meta
type Story = StoryObj<typeof meta>

function getTrigger(canvas: StoryCanvas) {
  return canvas.getByRole('button', { name: TRIGGER_LABEL })
}

function getItem(canvas: StoryCanvas, name: string) {
  return canvas.getByRole('menuitem', { name })
}

function getItemTexts(canvas: StoryCanvas) {
  return canvas.getAllByRole('menuitem').map((item) => item.textContent)
}

async function expectClosedWithFocusOnTrigger(canvas: StoryCanvas) {
  await expect(canvas.queryByRole('menu')).toBeNull()
  await expect(getTrigger(canvas)).toHaveFocus()
}

export const SeveralSourcesWithItsPriority: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)

    await user.click(getTrigger(canvas))

    await expect(getItemTexts(canvas)).toEqual([
      'Check this source now',
      'Move up',
      'Move down',
      'Open the topic page',
      'Copy the topic link',
      'Delete this source',
    ])
    for (const item of canvas.getAllByRole('menuitem')) await expect(item).not.toHaveAttribute('aria-disabled')
    await expect(getItem(canvas, 'Check this source now')).toHaveFocus()
    await expect(getItem(canvas, 'Open the topic page')).toHaveAttribute('href', TOPIC_URL)
    await expect(getItem(canvas, 'Open the topic page')).toHaveAttribute('target', '_blank')

    await user.click(getItem(canvas, 'Check this source now'))

    await expect(args.onCheck).toHaveBeenCalledTimes(1)
    await expectClosedWithFocusOnTrigger(canvas)

    await user.click(getTrigger(canvas))
    await user.click(getItem(canvas, 'Move up'))

    await expect(args.onMoveUp).toHaveBeenCalledTimes(1)
    await expectClosedWithFocusOnTrigger(canvas)

    await user.click(getTrigger(canvas))
    await user.click(getItem(canvas, 'Move down'))

    await expect(args.onMoveDown).toHaveBeenCalledTimes(1)
    await expectClosedWithFocusOnTrigger(canvas)

    await user.click(getTrigger(canvas))
    await user.click(getItem(canvas, 'Copy the topic link'))

    await expect(args.onCopyLink).toHaveBeenCalledWith(TOPIC_URL)
    await expect(args.onCopyLink).toHaveBeenCalledTimes(1)
    await expectClosedWithFocusOnTrigger(canvas)
  },
}

export const FirstOfItsPriority: Story = {
  args: { moves: { canMoveUp: false, canMoveDown: true } },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)

    await user.click(getTrigger(canvas))

    await expect(getItem(canvas, 'Move up')).toHaveAttribute('aria-disabled', 'true')
    await expect(getItem(canvas, 'Move down')).not.toHaveAttribute('aria-disabled')

    // The real click skips the wait for an enabled target, like the owner who clicks a dimmed item.
    await user.click(getItem(canvas, 'Move up'), { force: true })

    await expect(args.onMoveUp).not.toHaveBeenCalled()
    await expect(canvas.getByRole('menu', { name: TRIGGER_LABEL })).toBeInTheDocument()
  },
}

export const LastOfItsPriority: Story = {
  args: { moves: { canMoveUp: true, canMoveDown: false } },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)

    await user.click(getTrigger(canvas))

    await expect(getItem(canvas, 'Move down')).toHaveAttribute('aria-disabled', 'true')
    await expect(getItem(canvas, 'Move up')).not.toHaveAttribute('aria-disabled')

    // The real click skips the wait for an enabled target, like the owner who clicks a dimmed item.
    await user.click(getItem(canvas, 'Move down'), { force: true })

    await expect(args.onMoveDown).not.toHaveBeenCalled()
    await expect(canvas.getByRole('menu', { name: TRIGGER_LABEL })).toBeInTheDocument()
  },
}

export const NoOtherSourceWithItsPriority: Story = {
  args: { moves: null },
  play: async ({ canvas, userEvent }) => {
    await (await getUser(userEvent)).click(getTrigger(canvas))

    await expect(getItemTexts(canvas)).toEqual([
      'Check this source now',
      'Open the topic page',
      'Copy the topic link',
      'Delete this source',
    ])
  },
}

export const NoTopicLink: Story = {
  args: { topicUrl: null },
  play: async ({ canvas, userEvent }) => {
    await (await getUser(userEvent)).click(getTrigger(canvas))

    await expect(getItemTexts(canvas)).toEqual(['Check this source now', 'Move up', 'Move down', 'Delete this source'])
    await expect(canvas.queryByRole('link')).toBeNull()
  },
}

export const DeleteThisSourceIsAlwaysPresent: Story = {
  // One source without a topic link has no move item and no link item.
  args: { moves: null, topicUrl: null },
  play: async ({ canvas, userEvent, args, globals }) => {
    const user = await getUser(userEvent)

    await user.click(getTrigger(canvas))

    await expect(getItemTexts(canvas)).toEqual(['Check this source now', 'Delete this source'])
    const item = getItem(canvas, 'Delete this source')
    if (globals.theme === 'dark') await expect(getComputedStyle(item).color).toBe(DARK_COLORS.missing)

    await user.click(item)

    await expect(args.onRemove).toHaveBeenCalledTimes(1)
    await expect(canvas.queryByRole('menu')).toBeNull()
  },
}

export const AMoveRuns: Story = {
  args: { isMoveBusy: true },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)

    await user.click(getTrigger(canvas))

    for (const name of ['Move up', 'Move down']) {
      const item = getItem(canvas, name)
      await expect(item).toHaveAttribute('aria-busy', 'true')
      await expect(item).toHaveAttribute('aria-disabled', 'true')
      await waitFor(() => expect(countRunningAnimations(item)).toBe(1))
    }
    await expect(getItem(canvas, 'Check this source now')).not.toHaveAttribute('aria-busy')
    await expect(getItem(canvas, 'Check this source now')).toHaveFocus()

    await user.click(getItem(canvas, 'Move down'), { force: true })

    await expect(args.onMoveDown).not.toHaveBeenCalled()
  },
}

export const DisabledSource: Story = {
  args: { isPaused: true },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)

    await user.click(getTrigger(canvas))

    const item = getItem(canvas, 'Check this source now')
    await expect(item).toHaveAttribute('aria-disabled', 'true')
    await expect(item).not.toHaveAttribute('aria-busy')
    // Every other item of a disabled source works. The focus is on the first item that can run.
    for (const name of ['Move up', 'Move down', 'Copy the topic link', 'Delete this source']) {
      await expect(getItem(canvas, name)).not.toHaveAttribute('aria-disabled')
    }
    await expect(getItem(canvas, 'Move up')).toHaveFocus()

    // The real click skips the wait for an enabled target, like the owner who clicks a dimmed item.
    await user.click(item, { force: true })

    await expect(args.onCheck).not.toHaveBeenCalled()
    await expect(canvas.getByRole('menu', { name: TRIGGER_LABEL })).toBeInTheDocument()
  },
}

export const ACheckRuns: Story = {
  args: { isCheckBusy: true },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)

    await user.click(getTrigger(canvas))

    const item = getItem(canvas, 'Check this source now')
    await expect(item).toHaveAttribute('aria-busy', 'true')
    await expect(item).toHaveAttribute('aria-disabled', 'true')
    // The one animation of the item is its spinning icon.
    await waitFor(() => expect(countRunningAnimations(item)).toBe(1))
    for (const name of ['Move up', 'Move down']) await expect(getItem(canvas, name)).not.toHaveAttribute('aria-busy')
    // The focus is on the first item that can run.
    await expect(getItem(canvas, 'Move up')).toHaveFocus()

    await user.click(item, { force: true })

    await expect(args.onCheck).not.toHaveBeenCalled()
  },
}
