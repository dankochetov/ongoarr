import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, waitFor, within } from 'storybook/test'
import { expectNotCovered, findAnimation, getUser, isStoryTest, queryTooltip } from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import { Button } from './Button'
import { Dialog } from './Dialog'
import { DropOverlay } from './DropOverlay'
import { ToastStack } from './ToastStack'
import { Tooltip } from './Tooltip'

type DropStoryProps = {
  isVisible: boolean
  /** Opens a modal dialog with a toast and a tooltip behind the overlay. */
  hasDialog?: boolean
}

function DropStory({ isVisible: isVisibleAtStart, hasDialog = false }: DropStoryProps) {
  const [isVisible, setIsVisible] = useState(isVisibleAtStart)
  return (
    <>
      <p>The page behind the overlay</p>
      {/* The page hides the overlay when the drag leaves the window, when it ends and after the drop. */}
      <Button label="Hide the overlay" onClick={() => setIsVisible(false)} />
      <Dialog isOpen={hasDialog} ariaLabel="Map the files" closesOnBackdrop={false} onClose={() => {}}>
        <div style={{ width: 640, height: 420, padding: 24 }}>
          <button type="button">Control of the dialog</button>
        </div>
      </Dialog>
      {hasDialog && (
        <>
          <ToastStack
            toasts={[{ id: 1, message: 'Removed the link of Series - 03.mkv.', tone: 'neutral', icon: 'unfollow' }]}
            onDismiss={() => {}}
          />
          <Tooltip
            title="S02E03"
            body="Missing. Aired on Fri 9 Oct, 17:30."
            anchorRect={new DOMRect(100, 200, 28, 32)}
            pointerProps={{ onPointerEnter: () => {}, onPointerLeave: () => {} }}
          />
        </>
      )}
      <DropOverlay isVisible={isVisible} />
    </>
  )
}

const meta = {
  title: 'Composites/DropOverlay',
  component: DropStory,
  args: { isVisible: true },
} satisfies Meta<typeof DropStory>

export default meta
type Story = StoryObj<typeof meta>

const page = within(document.body)

function queryOverlay(): HTMLElement | null {
  // The overlay is the box that fills the window around the dashed box with the title.
  return page.queryByText('Drop to preview')?.parentElement?.parentElement ?? null
}

async function expectHidden() {
  await expect(page.queryByText('Drop to preview')).toBeNull()
  await expect(page.getByText('The page behind the overlay')).toBeVisible()
}

export const Hidden: Story = {
  args: { isVisible: false },
  play: expectHidden,
}

export const VisibleForADragThatCarriesFiles: Story = {
  play: async ({ globals }) => {
    const overlay = queryOverlay()!
    await waitFor(() => expect(overlay.getAnimations()).toHaveLength(0))
    await expect(page.getByText('Drop to preview')).toBeVisible()
    const note = 'Ongoarr reads the file list. Nothing reaches qBittorrent before you start the download.'
    await expect(page.getByText(note)).toBeVisible()
    const box = overlay.getBoundingClientRect()
    await expect([box.left, box.top, box.width, box.height]).toEqual([0, 0, window.innerWidth, window.innerHeight])
    await expect(getComputedStyle(overlay).backdropFilter).toBe('blur(6px)')
    const dashedBox = page.getByText('Drop to preview').parentElement!
    await expect(getComputedStyle(dashedBox).borderTopStyle).toBe('dashed')
    if (globals.theme === 'dark') await expect(getComputedStyle(dashedBox).borderTopColor).toBe(DARK_COLORS.accent)
  },
}

export const NotVisibleForADragWithoutFiles: Story = {
  // The page gives isVisible only for a drag that carries files.
  args: { isVisible: false },
  play: expectHidden,
}

export const VisibleAboveAnOpenDialog: Story = {
  args: { hasDialog: true },
  play: async ({ canvas }) => {
    const dialog = await canvas.findByRole('dialog', { name: 'Map the files' })
    const overlay = queryOverlay()!
    await waitFor(() => expect(overlay.getAnimations()).toHaveLength(0))
    const toast = page.getByText('Removed the link of Series - 03.mkv.').parentElement!
    const tooltip = queryTooltip('S02E03')!
    // The three are drawn inside the dialog after its entry, so the dialog and its backdrop cannot cover them.
    await waitFor(() => expect(dialog).toContainElement(overlay))
    await expect(dialog).toContainElement(toast)
    await expect(dialog).toContainElement(tooltip)
    await expectNotCovered(toast)
    // The toasts are under the tooltip, and the tooltip is under the overlay.
    const stack = page.getByRole('status', { name: 'Messages' })
    const [toastLayer, tooltipLayer, overlayLayer] = [stack, tooltip, overlay].map((element) =>
      Number(getComputedStyle(element).zIndex),
    )
    await expect(toastLayer).toBeLessThan(tooltipLayer!)
    await expect(tooltipLayer).toBeLessThan(overlayLayer!)
    await expect(page.getByText('Drop to preview')).toBeVisible()
    await expect(toast).toBeVisible()
    await expect(tooltip).toBeVisible()
  },
}

export const FadeInOnEntry: Story = {
  play: async () => {
    const overlay = queryOverlay()!
    await expect(getComputedStyle(overlay).animationName).toBe('drop-overlay-enter')
    await expect(getComputedStyle(overlay).animationDuration).toBe('0.22s')
    await waitFor(() => expect(findAnimation(overlay, 'drop-overlay-enter')).toBeUndefined())
    await expect(getComputedStyle(overlay).opacity).toBe('1')
  },
}

export const NoFadeUnderReducedMotion: Story = {
  tags: ['reduced-motion'],
  play: async () => {
    const isMotionReduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    if (isStoryTest) await expect(isMotionReduced).toBe(true)
    const overlay = queryOverlay()!
    if (isMotionReduced) await expect(getComputedStyle(overlay).animationDuration).toBe('0.001s')
    await waitFor(() => expect(getComputedStyle(overlay).opacity).toBe('1'))
  },
}

export const HiddenAgainWhenTheDragLeavesOrEnds: Story = {
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await expect(page.getByText('Drop to preview')).toBeInTheDocument()
    // The overlay takes no pointer, so the button behind it gets the click.
    await user.click(canvas.getByRole('button', { name: 'Hide the overlay' }))
    await waitFor(expectHidden)
  },
}

export const HiddenAgainAfterTheDrop: Story = {
  play: async ({ canvas, userEvent }) => {
    await expect(page.getByText('Drop to preview')).toBeInTheDocument()
    await userEvent.click(canvas.getByRole('button', { name: 'Hide the overlay' }))
    await waitFor(expectHidden)
    await expect(canvas.getByRole('button', { name: 'Hide the overlay' })).toHaveFocus()
  },
}
