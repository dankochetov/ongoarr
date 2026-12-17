import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { expect, fn, waitFor } from 'storybook/test'
import {
  clickBackdrop,
  expectClosedWithFocusOn,
  getAnimationNames,
  getRealUser,
  getUser,
  isStoryTest,
} from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import { Button } from './Button'
import { Dialog } from './Dialog'
import { IconButton } from './IconButton'

type DialogStoryProps = {
  isOpen: boolean
  closesOnBackdrop: boolean
  onClose: () => void
  onClickBehind: () => void
}

function DialogStory({ isOpen: isOpenAtStart, closesOnBackdrop, onClose, onClickBehind }: DialogStoryProps) {
  const [isOpen, setIsOpen] = useState(isOpenAtStart)
  const close = () => {
    onClose()
    setIsOpen(false)
  }
  return (
    // The page is taller than the window, so that it can scroll when nothing prevents it.
    <div style={{ minHeight: 3000 }}>
      <Button label="Open the dialog" onClick={() => setIsOpen(true)} />
      <Button label="Control behind the dialog" variant="quiet" onClick={onClickBehind} />
      <Dialog isOpen={isOpen} ariaLabel="Example dialog" closesOnBackdrop={closesOnBackdrop} onClose={close}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, padding: 24 }}>
          <p>The page behind this dialog takes no input.</p>
          <Button label="Second control" onClick={() => {}} />
          <IconButton icon="close" ariaLabel="Close" onClick={close} />
        </div>
      </Dialog>
    </div>
  )
}

const meta = {
  title: 'Primitives/Dialog',
  component: DialogStory,
  args: { isOpen: false, closesOnBackdrop: true, onClose: fn(), onClickBehind: fn() },
  beforeEach: () => {
    window.scrollTo(0, 0)
  },
} satisfies Meta<typeof DialogStory>

export default meta
type Story = StoryObj<typeof meta>
type User = Awaited<ReturnType<typeof getUser>>

function getOpener(canvas: StoryCanvas) {
  return canvas.getByRole('button', { name: 'Open the dialog' })
}

function getControlBehind(canvas: StoryCanvas) {
  return canvas.getByRole('button', { name: 'Control behind the dialog' })
}

function getCloseButton(canvas: StoryCanvas) {
  return canvas.getByRole('button', { name: 'Close' })
}

async function openDialog(canvas: StoryCanvas, user: User): Promise<HTMLDialogElement> {
  await user.click(getOpener(canvas))
  return canvas.findByRole<HTMLDialogElement>('dialog', { name: 'Example dialog' })
}

async function findExit(dialog: HTMLDialogElement): Promise<Animation> {
  await waitFor(() => expect(getAnimationNames(dialog)).toEqual(['dialog-fade-out']))
  return dialog.getAnimations()[0]!
}

function withDurationFast(duration: string) {
  return (Story: () => ReactNode) => (
    <div style={{ '--duration-fast': duration } as CSSProperties}>
      <Story />
    </div>
  )
}

export const Open: Story = {
  args: { isOpen: true },
  play: async ({ canvas, globals }) => {
    const dialog = canvas.getByRole('dialog', { name: 'Example dialog' })
    const backdrop = getComputedStyle(dialog, '::backdrop')
    await expect(backdrop.backdropFilter).toBe('blur(2px)')
    if (globals.theme === 'dark') await expect(backdrop.backgroundColor).toBe('rgba(0, 0, 0, 0.6)')
    await expect(getComputedStyle(dialog).animationName).toBe('dialog-fade-in')
    await expect(backdrop.animationName).toBe('dialog-fade-in')
    await expect(getComputedStyle(dialog).animationDuration).toBe('0.22s')
    await waitFor(() => expect(dialog.getAnimations()).toHaveLength(0))
    await expect(dialog).toBeVisible()
  },
}

export const Closing: Story = {
  // The exit takes the time of the token, also when the token has another value.
  decorators: [withDurationFast('400ms')],
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const dialog = await openDialog(canvas, user)

    // A call without a pointer, so that no time passes before the story stops the exit animation.
    getCloseButton(canvas).click()

    const exit = await findExit(dialog)
    exit.pause()
    await expect(getAnimationNames(dialog, '::backdrop')).toEqual(['dialog-fade-out'])
    await expect(exit.effect!.getComputedTiming().duration).toBe(400)
    await expect(dialog.open).toBe(true)
    exit.finish()
    await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull())
  },
}

export const OpenedAgainDuringTheExit: Story = {
  decorators: [withDurationFast('5000ms')],
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const dialog = await openDialog(canvas, user)
    await user.click(getCloseButton(canvas))
    const exit = await findExit(dialog)

    // On the page a key opens a layer again during its exit. Here a script click presses the button behind the dialog.
    getOpener(canvas).click()

    await waitFor(() => expect(exit.playState).toBe('idle'))
    await waitFor(() => expect(dialog.getAnimations()).toHaveLength(0))
    await expect(dialog.open).toBe(true)
    await expect(dialog).toBeVisible()

    // The exit animation ends in the same moment in which the dialog is opened again.
    await user.click(getCloseButton(canvas))
    const secondExit = await findExit(dialog)
    getOpener(canvas).click()
    secondExit.finish()

    await waitFor(() => expect(dialog.getAnimations()).toHaveLength(0))
    await expect(dialog.open).toBe(true)
    await expect(dialog).toBeVisible()
  },
}

export const ReducedMotion: Story = {
  tags: ['reduced-motion'],
  play: async ({ canvas, userEvent }) => {
    const isMotionReduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    if (isStoryTest) await expect(isMotionReduced).toBe(true)
    const user = await getUser(userEvent)
    const dialog = await openDialog(canvas, user)
    if (isMotionReduced) {
      await expect(getComputedStyle(dialog).animationDuration).toBe('0.001s')
      await expect(getComputedStyle(dialog, '::backdrop').animationDuration).toBe('0.001s')
    }

    await user.click(getCloseButton(canvas))

    // An exit animation that still runs at this moment lasts 1 ms and not the 150 ms of the token.
    const exitDurations = dialog.getAnimations().map((animation) => animation.effect!.getComputedTiming().duration)
    if (isMotionReduced) await expect(exitDurations.filter((duration) => duration !== 1)).toEqual([])
    await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull())
  },
}

export const EscapeClosesIt: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await openDialog(canvas, user)
    await user.keyboard('{Escape}')
    await expectClosedWithFocusOn(canvas, getOpener(canvas))
    await expect(args.onClose).toHaveBeenCalledTimes(1)
  },
}

export const BackdropClickClosesIt: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const dialog = await openDialog(canvas, await getUser(userEvent))
    await clickBackdrop(dialog, getControlBehind(canvas), userEvent)
    await expectClosedWithFocusOn(canvas, getOpener(canvas))
    await expect(args.onClose).toHaveBeenCalledTimes(1)
    await expect(args.onClickBehind).not.toHaveBeenCalled()
  },
}

export const BackdropClickDoesNothing: Story = {
  args: { closesOnBackdrop: false },
  play: async ({ canvas, userEvent, args }) => {
    const dialog = await openDialog(canvas, await getUser(userEvent))
    await clickBackdrop(dialog, getControlBehind(canvas), userEvent)
    await expect(args.onClose).not.toHaveBeenCalled()
    await waitFor(() => expect(dialog.getAnimations()).toHaveLength(0))
    await expect(dialog).toBeVisible()
  },
}

export const CloseButtonClosesIt: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await openDialog(canvas, user)
    await user.click(getCloseButton(canvas))
    await expectClosedWithFocusOn(canvas, getOpener(canvas))
    await expect(args.onClose).toHaveBeenCalledTimes(1)
  },
}

export const AClosingByTheBrowserReachesTheOwner: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const dialog = await openDialog(canvas, await getUser(userEvent))
    // The browser can close a dialog although the request was refused. A direct call stands in for the browser.
    dialog.close()
    await waitFor(() => expect(args.onClose).toHaveBeenCalledTimes(1))
    await expect(canvas.queryByRole('dialog')).toBeNull()
  },
}

export const PageBehindTakesNoInput: Story = {
  args: { isOpen: true, closesOnBackdrop: false },
  play: async ({ canvas, args }) => {
    const dialog = canvas.getByRole('dialog', { name: 'Example dialog' })
    await expect(getComputedStyle(document.documentElement).overflowY).toBe('hidden')
    // The rest of the story needs real keys and a real click, because a script event ignores the modal state.
    const realUser = await getRealUser()
    if (realUser === undefined) return

    await expect(dialog).toContainElement(document.activeElement as HTMLElement)
    await realUser.keyboard('{End}')

    // After the last control of the dialog the focus leaves the document. It never reaches the page behind the dialog.
    for (let press = 0; press < 4; press += 1) {
      await realUser.keyboard('{Tab}')
      const focused = document.activeElement
      await expect(focused === document.body || dialog.contains(focused)).toBe(true)
    }

    await realUser.click(getControlBehind(canvas), { force: true })
    await expect(args.onClickBehind).not.toHaveBeenCalled()

    // The End key had the time of all actions above to scroll the page.
    // After the dialog is closed, the same key scrolls the page.
    await expect(window.scrollY).toBe(0)
    await realUser.keyboard('{Escape}')
    await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull())
    // The browser takes the focus from a control of the closed dialog only when it draws the page the next time.
    await waitFor(() => expect(document.body).toHaveFocus())
    await realUser.keyboard('{End}')
    await waitFor(() => expect(window.scrollY).toBeGreaterThan(0))
  },
}

export const FocusReturnsToTheOpener: Story = {
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await user.tab()
    await expect(getOpener(canvas)).toHaveFocus()
    await user.keyboard('{Enter}')
    const dialog = await canvas.findByRole('dialog', { name: 'Example dialog' })
    await expect(dialog).toContainElement(document.activeElement as HTMLElement)

    await user.keyboard('{Escape}')

    await expectClosedWithFocusOn(canvas, getOpener(canvas))
  },
}
