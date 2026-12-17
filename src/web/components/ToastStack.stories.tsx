import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import type { CSSProperties } from 'react'
import { expect, fn, waitFor, within } from 'storybook/test'
import { expectNotCovered, findAnimation, finishAnimation, getUser } from '../stories/assertions'
import { Button } from './Button'
import { Dialog } from './Dialog'
import { Sheet } from './Sheet'
import { ToastStack } from './ToastStack'
import type { ToastData } from './ToastStack'

const onUndo = fn()

const COPIED: ToastData = { id: 1, message: 'Copied the topic link.', tone: 'neutral', icon: 'copy' }
const REMOVED: ToastData = {
  id: 2,
  message: 'Deleted rutracker #2 from Paper Lanterns. Episodes that it downloaded stay.',
  tone: 'neutral',
  icon: 'unfollow',
  action: { label: 'Undo', onRun: onUndo },
}
const FAILED: ToastData = { id: 3, message: 'The check failed. The tracker answered 503.', tone: 'bad', icon: 'alert' }

const SHEET_NAME = 'Moonlit Harbor, season 2'
const DIALOG_NAME = 'Map the files'

type Layer = 'sheet' | 'dialog'

type StackStoryProps = {
  toasts: ToastData[]
  onDismiss: (id: number) => void
  /** The layers that are open behind the toasts at the start. The dialog opens above the sheet. */
  openLayers?: readonly Layer[]
}

function StackStory({ toasts: toastsAtStart, onDismiss, openLayers: openLayersAtStart = [] }: StackStoryProps) {
  const [toasts, setToasts] = useState(toastsAtStart)
  const [openLayers, setOpenLayers] = useState(openLayersAtStart)
  return (
    <>
      <p>The page behind the toasts</p>
      <Button label="Open the sheet" onClick={() => setOpenLayers(['sheet'])} />
      <Sheet
        isOpen={openLayers.includes('sheet')}
        title={SHEET_NAME}
        smallLabel="Find another release"
        isNarrow={false}
        body={<p>Release 1 of this season</p>}
        onClose={() => setOpenLayers([])}
      />
      <Dialog
        isOpen={openLayers.includes('dialog')}
        ariaLabel={DIALOG_NAME}
        closesOnBackdrop={false}
        onClose={() => {}}
      >
        <div style={{ width: 640, height: 420, padding: 24 }}>
          <button type="button">Control of the dialog</button>
        </div>
      </Dialog>
      <ToastStack
        toasts={toasts}
        onDismiss={(id) => {
          onDismiss(id)
          setToasts((list) => list.filter((toast) => toast.id !== id))
        }}
      />
    </>
  )
}

const meta = {
  title: 'Composites/ToastStack',
  component: StackStory,
  args: { toasts: [COPIED], onDismiss: fn() },
  globals: { viewport: { value: 'width1440', isRotated: false } },
  beforeEach: () => {
    onUndo.mockReset()
  },
} satisfies Meta<typeof StackStory>

export default meta
type Story = StoryObj<typeof meta>
type PlayContext = Parameters<NonNullable<Story['play']>>[0]

/** Without an open dialog the stack is drawn outside the canvas of the story, so it is found in the whole page. */
function getStack(): HTMLElement {
  return within(document.body).getByRole('status', { name: 'Messages' })
}

function getToast(toast: ToastData): HTMLElement {
  return within(getStack()).getByText(toast.message).parentElement!
}

function getToastButton(toast: ToastData, name: string): HTMLElement {
  return within(getToast(toast)).getByRole('button', { name })
}

function getTimer(toast: ToastData): CSSAnimation {
  return findAnimation(getToast(toast), 'toast-timer')!
}

function finishToastEntries() {
  for (const animation of getStack().getAnimations({ subtree: true }) as CSSAnimation[]) {
    if (animation.animationName === 'toast-enter') animation.finish()
  }
}

/** The toasts are visible above the open layer. Their buttons work with the mouse, by touch and with the keyboard. */
async function expectToastsWorkAboveLayer({ canvas, userEvent, args }: PlayContext, layerName: string) {
  const user = await getUser(userEvent)
  const layer = await canvas.findByRole('dialog', { name: layerName })
  // The toasts move into the layer when its entry ended.
  await waitFor(() => expect(layer).toContainElement(getStack()))
  finishToastEntries()
  await expectNotCovered(getToast(COPIED))
  await expectNotCovered(getToastButton(REMOVED, 'Undo'))
  await expectNotCovered(getToastButton(FAILED, 'Close'))

  // The keyboard reaches the Undo button from the first control of the layer, which has the focus.
  const undoButton = getToastButton(REMOVED, 'Undo')
  for (let press = 0; press < 6 && document.activeElement !== undoButton; press += 1) await user.tab()
  await expect(undoButton).toHaveFocus()
  await user.keyboard('{Enter}')
  await expect(onUndo).toHaveBeenCalledTimes(1)
  await waitFor(() => expect(args.onDismiss).toHaveBeenCalledWith(REMOVED.id))

  // The mouse closes the first toast.
  await user.click(getToastButton(COPIED, 'Close'))
  await waitFor(() => expect(args.onDismiss).toHaveBeenCalledWith(COPIED.id))

  // A touch closes the last toast.
  await userEvent.pointer({ keys: '[TouchA]', target: getToastButton(FAILED, 'Close') })
  await waitFor(() => expect(args.onDismiss).toHaveBeenCalledWith(FAILED.id))
  await expect(layer).toBeVisible()
}

export const NoToast: Story = {
  args: { toasts: [] },
  play: async () => {
    await expect(getStack()).toBeEmptyDOMElement()
  },
}

export const OneToast: Story = {
  play: async () => {
    const toast = getToast(COPIED)
    await waitFor(() => expect(toast.getAnimations()).toHaveLength(0))
    const box = toast.getBoundingClientRect()
    await expect(box.width).toBe(480)
    await expect(box.left + box.width / 2).toBe(window.innerWidth / 2)
    await expect(window.innerHeight - box.bottom).toBe(24)
  },
}

export const SeveralToasts: Story = {
  args: { toasts: [COPIED, REMOVED, FAILED] },
  play: async () => {
    const boxes = [COPIED, REMOVED, FAILED].map(getToast)
    await waitFor(() => expect(boxes.flatMap((box) => box.getAnimations())).toHaveLength(0))
    const [first, second, third] = boxes.map((box) => box.getBoundingClientRect())
    // The toasts stand under each other with a gap of 8 px, and the newest toast is the lowest.
    await expect(second!.top - first!.bottom).toBe(8)
    await expect(third!.top - second!.bottom).toBe(8)
    await expect(window.innerHeight - third!.bottom).toBe(24)
    // A toast lasts 5 seconds, 6 seconds with Undo and 8 seconds in the bad tone.
    const times = [COPIED, REMOVED, FAILED].map((toast) => getTimer(toast).effect!.getComputedTiming().duration)
    await expect(times).toEqual([5000, 6000, 8000])
  },
}

export const AboveAnOpenSheet: Story = {
  args: { toasts: [COPIED, REMOVED, FAILED], openLayers: ['sheet'] },
  play: (context) => expectToastsWorkAboveLayer(context, SHEET_NAME),
}

export const AboveAModalDialog: Story = {
  // The dialog is the topmost of two open layers.
  args: { toasts: [COPIED, REMOVED, FAILED], openLayers: ['sheet', 'dialog'] },
  play: (context) => expectToastsWorkAboveLayer(context, DIALOG_NAME),
}

export const AboveALayerThatCoversTheScreenBelow768: Story = {
  args: { toasts: [COPIED, REMOVED, FAILED], openLayers: ['sheet'] },
  globals: { viewport: { value: 'width767', isRotated: false } },
  play: async (context) => {
    const sheet = await context.canvas.findByRole('dialog')
    await waitFor(() => expect(sheet.getAnimations()).toHaveLength(0))
    await expect(sheet.getBoundingClientRect().width).toBe(window.innerWidth)
    await expect(sheet.getBoundingClientRect().height).toBe(window.innerHeight)
    await expectToastsWorkAboveLayer(context, SHEET_NAME)
  },
}

export const SmallWidth: Story = {
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async () => {
    const toast = getToast(COPIED)
    await waitFor(() => expect(toast.getAnimations()).toHaveLength(0))
    await expect(window.innerWidth).toBe(375)
    await expect(toast.getBoundingClientRect().width).toBe(343)
    await expect(toast.getBoundingClientRect().left).toBe(16)
  },
}

export const PoliteLiveRegion: Story = {
  play: async () => {
    const region = getStack()
    await expect(region).toHaveAttribute('aria-live', 'polite')
    // A new toast is read alone, without the toasts that are already in the stack.
    await expect(region).toHaveAttribute('aria-atomic', 'false')
    await expect(region).toHaveTextContent('Copied the topic link.')
  },
}

export const TheFocusReturnsToTheControlThatHadItBeforeTheStack: Story = {
  args: { toasts: [COPIED, REMOVED] },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    finishToastEntries()
    const controlOfThePage = canvas.getByRole('button', { name: 'Open the sheet' })
    controlOfThePage.focus()
    // The Tab key passes the first toast on its way to the Undo button of the second toast.
    await user.tab()
    await expect(getToastButton(COPIED, 'Close')).toHaveFocus()
    await user.tab()
    await expect(getToastButton(REMOVED, 'Undo')).toHaveFocus()

    await user.keyboard('{Enter}')

    // The button leaves with its toast. The focus goes to the page and not to the button of the other toast.
    await expect(onUndo).toHaveBeenCalledTimes(1)
    await expect(controlOfThePage).toHaveFocus()

    // A later press on a toast button while no control has the focus returns the focus to no control.
    controlOfThePage.blur()
    await user.click(getToastButton(COPIED, 'Close'))
    await expect(controlOfThePage).not.toHaveFocus()
  },
}

export const AToastKeepsItsPlaceAndItsTimeWhileALayerOpensAndCloses: Story = {
  // The slow entry of the sheet is still running when the play function looks at it. No toast animation has this time.
  decorators: [(Story) => <div style={{ '--duration-slow': '5000ms' } as CSSProperties}>{Story()}</div>],
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    finishToastEntries()
    getTimer(COPIED).currentTime = 1000
    const expectSameToast = async () => {
      const box = getToast(COPIED).getBoundingClientRect()
      await expect(box.left + box.width / 2).toBe(window.innerWidth / 2)
      await expect(window.innerHeight - box.bottom).toBe(24)
      await expect(getTimer(COPIED).currentTime).toBeGreaterThanOrEqual(1000)
      await expect(findAnimation(getStack(), 'toast-enter')).toBeUndefined()
    }

    await user.click(canvas.getByRole('button', { name: 'Open the sheet' }))
    const sheet = await canvas.findByRole('dialog', { name: SHEET_NAME })
    // The sheet slides in. The toast waits in the page, because it would slide and fade with the sheet.
    await expect(findAnimation(sheet, 'sheet-slide-in')?.playState).toBe('running')
    await expect(sheet).not.toContainElement(getStack())
    await finishAnimation(sheet, 'sheet-slide-in')
    await waitFor(() => expect(sheet).toContainElement(getStack()))
    await expectSameToast()

    // A script key closes the sheet, so that no time passes before the story stops the short exit animation.
    sheet.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    const exit = await waitFor(() => {
      const animation = findAnimation(sheet, 'sheet-slide-out')
      if (animation === undefined) throw new Error('The sheet has no exit animation.')
      return animation
    })
    exit.pause()
    // The toast leaves the sheet when the exit starts, so the sheet is still open then.
    await waitFor(() => expect(sheet).not.toContainElement(getStack()))
    await expect(exit.playState).toBe('paused')
    await expectSameToast()
    // The sheet opens again in the moment in which it closed. The browser reports that closing only later,
    // and the sheet stays open.
    const reopened = new Promise<void>((resolve) => {
      new MutationObserver((_records, observer) => {
        observer.disconnect()
        canvas.getByRole<HTMLButtonElement>('button', { name: 'Open the sheet' }).click()
        resolve()
      }).observe(sheet, { attributes: true, attributeFilter: ['open'] })
    })
    exit.finish()
    await reopened
    await expectSameToast()
    const sheetAgain = await canvas.findByRole<HTMLDialogElement>('dialog', { name: SHEET_NAME })
    await finishAnimation(sheetAgain, 'sheet-slide-in')
    await waitFor(() => expect(sheetAgain).toContainElement(getStack()))
    await expectSameToast()

    // The browser can close a dialog by itself, without the exit. The toast was inside it, so it is drawn again
    // in the page and enters again.
    sheetAgain.close()
    await waitFor(() => expect(sheetAgain).not.toContainElement(getStack()))
    await waitFor(() => expect(getToast(COPIED)).toBeVisible())
  },
}
