import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import type { ComponentProps } from 'react'
import { expect, fn, waitFor } from 'storybook/test'
import { clickBackdrop, expectClosedWithFocusOn, getAnimationNames, getUser } from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import { FAILING_POSTER_URL, POSTER_URL } from '../stories/posters'
import { Button } from './Button'
import { Sheet } from './Sheet'

type SheetStoryProps = Omit<ComponentProps<typeof Sheet>, 'body'> & { bodyLineCount: number }

function SheetStory({ isOpen: isOpenAtStart, onClose, bodyLineCount, ...sheet }: SheetStoryProps) {
  const [isOpen, setIsOpen] = useState(isOpenAtStart)
  return (
    <>
      <Button label="Open the sheet" onClick={() => setIsOpen(true)} />
      <Sheet
        {...sheet}
        isOpen={isOpen}
        onClose={() => {
          onClose()
          setIsOpen(false)
        }}
        body={Array.from({ length: bodyLineCount }, (_, index) => (
          <p key={index}>Release {index + 1} of this season</p>
        ))}
      />
    </>
  )
}

const TITLE = 'Moonlit Harbor, season 2'
const ACTIVITY_SHEET = {
  isNarrow: true,
  title: 'Downloads and imports',
  smallLabel: undefined,
  posterUrl: undefined,
}

const meta = {
  title: 'Composites/Sheet',
  component: SheetStory,
  args: {
    isOpen: true,
    title: TITLE,
    smallLabel: 'Find another release',
    posterUrl: POSTER_URL,
    isNarrow: false,
    bodyLineCount: 3,
    onClose: fn(),
  },
  globals: { viewport: { value: 'width1440', isRotated: false } },
} satisfies Meta<typeof SheetStory>

export default meta
type Story = StoryObj<typeof meta>
type User = Awaited<ReturnType<typeof getUser>>

function getOpener(canvas: StoryCanvas) {
  return canvas.getByRole('button', { name: 'Open the sheet' })
}

/** Returns the open sheet after its entry animation, which moves the box and starts with no opacity. */
async function findSheet(canvas: StoryCanvas, name = TITLE): Promise<HTMLDialogElement> {
  const sheet = await canvas.findByRole<HTMLDialogElement>('dialog', { name })
  await waitFor(() => expect(sheet.getAnimations()).toHaveLength(0))
  return sheet
}

async function openSheet(canvas: StoryCanvas, user: User): Promise<HTMLDialogElement> {
  await user.click(getOpener(canvas))
  return canvas.findByRole<HTMLDialogElement>('dialog', { name: TITLE })
}

async function expectAtRightEdge(sheet: HTMLElement, width: number) {
  const box = sheet.getBoundingClientRect()
  await expect(box.width).toBe(width)
  await expect(box.right).toBe(window.innerWidth)
  await expect(box.top).toBe(0)
  await expect(box.height).toBe(window.innerHeight)
}

/** The distance from the left edge of the sheet to the left edge of the element. */
function getLeftInset(sheet: HTMLElement, element: HTMLElement): number {
  return element.getBoundingClientRect().left - sheet.getBoundingClientRect().left
}

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(window.innerWidth).toBe(1440)
    await expectAtRightEdge(await findSheet(canvas), 800)
  },
}

export const NarrowVariant: Story = {
  args: ACTIVITY_SHEET,
  play: async ({ canvas }) => {
    await expectAtRightEdge(await findSheet(canvas, 'Downloads and imports'), 460)
  },
}

export const HeadWithAPoster: Story = {
  play: async ({ canvas }) => {
    const sheet = await findSheet(canvas)
    // The poster has no name for assistive technology, because the title beside it names the series.
    const poster = canvas.getByRole<HTMLImageElement>('presentation')
    await waitFor(() => expect(poster.naturalWidth).toBeGreaterThan(0))
    await expect(poster.getBoundingClientRect().width).toBe(40)
    // The poster stands after the border of 1 px and the padding of 24 px.
    await expect(getLeftInset(sheet, poster)).toBe(25)
    await expect(canvas.getByText('Find another release')).toBeVisible()
    await expect(canvas.getByRole('heading', { name: TITLE })).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Close' })).toBeVisible()
  },
}

export const HeadWhosePosterFailsToLoad: Story = {
  args: { posterUrl: FAILING_POSTER_URL },
  play: async ({ canvas }) => {
    const sheet = await findSheet(canvas)
    await waitFor(() => expect(canvas.queryByRole('presentation')).toBeNull())
    // Without the image the small label starts where the poster stood.
    await expect(getLeftInset(sheet, canvas.getByText('Find another release'))).toBe(25)
  },
}

export const HeadWithoutAPoster: Story = {
  args: ACTIVITY_SHEET,
  play: async ({ canvas }) => {
    const sheet = await findSheet(canvas, 'Downloads and imports')
    await expect(canvas.queryByRole('presentation')).toBeNull()
    await expect(getLeftInset(sheet, canvas.getByRole('heading', { name: 'Downloads and imports' }))).toBe(25)
    await expect(canvas.getByRole('button', { name: 'Close' })).toBeVisible()
  },
}

export const TitleLabelsTheDialog: Story = {
  play: async ({ canvas }) => {
    const sheet = await findSheet(canvas)
    await expect(sheet).toContainElement(canvas.getByRole('heading', { level: 2, name: TITLE }))
  },
}

export const FocusOnOpen: Story = {
  args: { isOpen: false },
  play: async ({ canvas, userEvent }) => {
    await openSheet(canvas, await getUser(userEvent))
    await expect(canvas.getByRole('button', { name: 'Close' })).toHaveFocus()
  },
}

export const SlidesInAndOut: Story = {
  args: { isOpen: false },
  tags: ['both-motion-settings'],
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const sheet = await openSheet(canvas, user)
    await expect(getComputedStyle(sheet).animationName).toBe('sheet-slide-in')

    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      await expect(getComputedStyle(sheet).animationDuration).toBe('0.001s')
      await user.click(canvas.getByRole('button', { name: 'Close' }))
      // An exit animation that still runs at this moment lasts 1 ms and not the 220 ms of the token.
      const exitDurations = sheet.getAnimations().map((animation) => animation.effect!.getComputedTiming().duration)
      await expect(exitDurations.filter((duration) => duration !== 1)).toEqual([])
    } else {
      await expect(getComputedStyle(sheet).animationDuration).toBe('0.36s')
      // A call without a pointer, so that no time passes before the story stops the short exit animation.
      canvas.getByRole<HTMLButtonElement>('button', { name: 'Close' }).click()
      await waitFor(() => expect(getAnimationNames(sheet)).toEqual(['sheet-slide-out']))
      const exit = sheet.getAnimations()[0]!
      exit.pause()
      await expect(exit.effect!.getComputedTiming().duration).toBe(220)
      await expect(sheet.open).toBe(true)
      exit.finish()
    }
    await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull())
  },
}

export const Below768: Story = {
  globals: { viewport: { value: 'width767', isRotated: false } },
  play: async ({ canvas }) => {
    const sheet = await findSheet(canvas)
    await expect(window.innerWidth).toBe(767)
    await expectAtRightEdge(sheet, 767)
    // The sheet has no left border here, and the head and the body have a padding of 16 px.
    await expect(getLeftInset(sheet, canvas.getByRole('presentation'))).toBe(16)
    await expect(getLeftInset(sheet, canvas.getByText('Release 1 of this season'))).toBe(16)
  },
}

export const LongBodyScrolls: Story = {
  args: { bodyLineCount: 60 },
  play: async ({ canvas }) => {
    const sheet = await findSheet(canvas)
    const lastLine = canvas.getByText('Release 60 of this season')
    await expect(lastLine.getBoundingClientRect().top).toBeGreaterThan(window.innerHeight)
    await expectAtRightEdge(sheet, 800)

    lastLine.scrollIntoView()

    await expect(lastLine.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight)
    // The head stays in place, and neither the sheet nor the page behind it moved.
    await expect(canvas.getByRole('heading', { name: TITLE }).getBoundingClientRect().top).toBeGreaterThan(0)
    await expectAtRightEdge(sheet, 800)
    await expect(window.scrollY).toBe(0)
  },
}

export const EscapeClosesIt: Story = {
  args: { isOpen: false },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await openSheet(canvas, user)
    await user.keyboard('{Escape}')
    await expectClosedWithFocusOn(canvas, getOpener(canvas))
    await expect(args.onClose).toHaveBeenCalledTimes(1)
  },
}

export const BackdropClickClosesIt: Story = {
  args: { isOpen: false },
  play: async ({ canvas, userEvent, args }) => {
    const sheet = await openSheet(canvas, await getUser(userEvent))
    // The button that opened the sheet is behind the backdrop, at the left of the sheet.
    await clickBackdrop(sheet, getOpener(canvas), userEvent)
    await expectClosedWithFocusOn(canvas, getOpener(canvas))
    await expect(args.onClose).toHaveBeenCalledTimes(1)
  },
}

export const CloseButtonClosesIt: Story = {
  args: { isOpen: false },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await openSheet(canvas, user)
    await user.click(canvas.getByRole('button', { name: 'Close' }))
    await expectClosedWithFocusOn(canvas, getOpener(canvas))
    await expect(args.onClose).toHaveBeenCalledTimes(1)
  },
}
