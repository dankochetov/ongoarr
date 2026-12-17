import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fn, waitFor, within } from 'storybook/test'
import { getRealUser, getUser, queryTooltip } from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import { Dialog } from './Dialog'
import { Tooltip, useTooltip } from './Tooltip'

const TITLE = 'S02E03'
const BODY = 'Missing. Aired on Fri 9 Oct, 17:30.'
// The second target stands at the left of the first one. Its text is longer than the text of the first target.
const SECOND_TARGET = { title: 'S02E09', body: 'Not aired yet. Airs on Fri 20 Nov, 17:30. No source has it.' }

type TooltipStoryProps = {
  title: string
  body: string
  /** The place of the first target in the window. Each target is 28 px wide and 32 px high. */
  targetLeft: number
  targetTop: number
  /** With this callback the targets stand inside an open modal dialog, which reports its close request here. */
  onCloseDialog?: () => void
}

/** Two targets like episode cells: buttons whose accessible name holds the text of the tooltip. */
function TooltipStory({ title, body, targetLeft, targetTop, onCloseDialog }: TooltipStoryProps) {
  const { openKey, anchorRect, getTargetProps, tooltipPointerProps } = useTooltip<'first' | 'second'>()
  const text = openKey === 'second' ? SECOND_TARGET : { title, body }
  const targets = (
    <>
      <button
        type="button"
        aria-label={`${title}. ${body}`}
        style={{ position: 'absolute', left: targetLeft, top: targetTop, width: 28, height: 32 }}
        {...getTargetProps('first')}
      >
        3
      </button>
      <button
        type="button"
        aria-label={`${SECOND_TARGET.title}. ${SECOND_TARGET.body}`}
        style={{ position: 'absolute', left: 300, top: 300, width: 28, height: 32 }}
        {...getTargetProps('second')}
      >
        9
      </button>
    </>
  )
  return (
    // The page is taller than the window, so that it can scroll.
    <div style={{ minHeight: 2000 }}>
      <p>Text outside the target</p>
      {onCloseDialog === undefined ? (
        targets
      ) : (
        <Dialog isOpen ariaLabel="Episodes" closesOnBackdrop={false} onClose={onCloseDialog}>
          <div style={{ position: 'relative', width: 640, height: 420 }}>{targets}</div>
        </Dialog>
      )}
      <Tooltip title={text.title} body={text.body} anchorRect={anchorRect} pointerProps={tooltipPointerProps} />
    </div>
  )
}

const meta = {
  title: 'Primitives/Tooltip',
  component: TooltipStory,
  args: { title: TITLE, body: BODY, targetLeft: 600, targetTop: 300 },
  globals: { viewport: { value: 'width1440', isRotated: false } },
  beforeEach: () => {
    window.scrollTo(0, 0)
  },
} satisfies Meta<typeof TooltipStory>

export default meta
type Story = StoryObj<typeof meta>
type PlayContext = Parameters<NonNullable<Story['play']>>[0]

const page = within(document.body)

function getTarget(title = TITLE) {
  return page.getByRole('button', { name: new RegExp(`^${title}`) })
}

function queryTooltipOf(title = TITLE): HTMLElement | null {
  return queryTooltip(title)
}

/** The mouse pointer opens the tooltip on hover. Returns the tooltip after it got its place. */
async function openByHover({ userEvent }: PlayContext, title = TITLE): Promise<HTMLElement> {
  await userEvent.hover(getTarget(title))
  return waitFor(() => {
    const tooltip = queryTooltipOf(title)
    const isVisible = tooltip !== null && getComputedStyle(tooltip).visibility === 'visible'
    if (!isVisible) throw new Error('No tooltip is visible.')
    return tooltip
  })
}

export const Hidden: Story = {
  play: async () => {
    await expect(getTarget()).toBeVisible()
    await expect(queryTooltipOf()).toBeNull()
  },
}

export const AboveTheTarget: Story = {
  play: async (context) => {
    const tooltip = await openByHover(context)
    const target = getTarget().getBoundingClientRect()
    await expect(target.top).toBe(300)
    // The tooltip stands 8 px above the target, and both have the same middle. The browser places the tooltip
    // on a part of a pixel, because its width follows its text. A font that loads late changes the width,
    // and the tooltip moves to the middle again one frame later.
    await waitFor(() => {
      const box = tooltip.getBoundingClientRect()
      expect(box.bottom).toBeCloseTo(292, 1)
      expect(box.left + box.width / 2).toBeCloseTo(614, 1)
    })
  },
}

export const BelowWhenTheSpaceAboveIsTooSmall: Story = {
  args: { targetTop: 20 },
  play: async (context) => {
    const tooltip = await openByHover(context)
    // The target ends at 52 px, and the tooltip starts 8 px under it.
    await expect(tooltip.getBoundingClientRect().top).toBeCloseTo(60, 1)
  },
}

export const KeptInsideTheWindowAtTheLeftEdge: Story = {
  args: { targetLeft: 0 },
  play: async (context) => {
    const tooltip = await openByHover(context)
    await expect(tooltip.getBoundingClientRect().left).toBeCloseTo(8, 1)
  },
}

export const KeptInsideTheWindowAtTheRightEdge: Story = {
  args: { targetLeft: 1412 },
  play: async (context) => {
    const tooltip = await openByHover(context)
    await expect(window.innerWidth).toBe(1440)
    await expect(tooltip.getBoundingClientRect().right).toBeCloseTo(1432, 1)
    const firstWidth = tooltip.getBoundingClientRect().width

    // The next tooltip does not keep the size that the first one had at the edge. It has a wider text.
    const second = (await openByHover(context, SECOND_TARGET.title)).getBoundingClientRect()
    await expect(second.width).toBeGreaterThan(firstWidth)
    await expect(second.bottom).toBeCloseTo(292, 3)
    await expect(second.left + second.width / 2).toBeCloseTo(314, 3)
  },
}

const LONG_BODY =
  'Imported from rutracker #1 on Fri 9 Oct, 19:05, 2 hours before rutracker #2 had the episode. 2 of 2 sources have it.'

export const LongTextWraps: Story = {
  args: { body: LONG_BODY },
  play: async (context) => {
    const tooltip = await openByHover(context)
    await expect(tooltip.getBoundingClientRect().width).toBe(280)
    const lineHeight = Number.parseFloat(getComputedStyle(tooltip).lineHeight)
    await expect(page.getByText(LONG_BODY).getBoundingClientRect().height).toBeGreaterThan(lineHeight)
  },
}

export const TheMousePointerCanMoveOntoTheTooltip: Story = {
  play: async () => {
    const user = await getRealUser()
    // Only the real pointer of the story tests moves over the tooltip like a mouse does.
    if (user === undefined) return
    await user.hover(getTarget())
    const tooltip = await waitFor(() => queryTooltipOf()!)

    // The pointer leaves the target and rests on the tooltip, so a magnified text can be read there.
    await user.hover(page.getByText(BODY))
    await new Promise(requestAnimationFrame)
    await expect(queryTooltipOf()).toBe(tooltip)

    // Back on the target, the tooltip is still the same. A pointer away from both closes it.
    await user.hover(getTarget())
    await expect(queryTooltipOf()).toBe(tooltip)
    await user.hover(page.getByText('Text outside the target'))
    await waitFor(() => expect(queryTooltipOf()).toBeNull())
  },
}

export const OpenedByKeyboardFocus: Story = {
  // The target is outside the view, so the browser scrolls the window to show the focused target.
  args: { targetTop: 1500 },
  play: async (context) => {
    const user = await getUser(context.userEvent)
    const scrollEvent = new Promise((resolve) => window.addEventListener('scroll', resolve, { once: true }))
    await user.tab()
    await expect(getTarget()).toHaveFocus()

    // The event of that scroll arrives late and must not close the tooltip. Two frames let the page react to it.
    await scrollEvent
    await new Promise(requestAnimationFrame)
    await new Promise(requestAnimationFrame)
    const target = getTarget().getBoundingClientRect()
    await expect(target.bottom).toBeLessThanOrEqual(window.innerHeight)
    await expect(queryTooltipOf()).toBeVisible()
    await expect(queryTooltipOf()!.getBoundingClientRect().bottom).toBeCloseTo(target.top - 8, 3)

    // The tooltip closes when the target loses the focus.
    getTarget().blur()
    await waitFor(() => expect(queryTooltipOf()).toBeNull())

    // The loss of the focus closes only the tooltip of the target that lost it. The second target has the focus,
    // the pointer opens the tooltip of the first target, and the second target then loses the focus.
    getTarget(SECOND_TARGET.title).focus({ preventScroll: true })
    await openByHover(context)
    getTarget(SECOND_TARGET.title).blur()
    await expect(getTarget(SECOND_TARGET.title)).not.toHaveFocus()
    await expect(queryTooltipOf()).toBeVisible()
  },
}

export const OpenedByATap: Story = {
  play: async ({ userEvent }) => {
    await userEvent.pointer({ keys: '[TouchA]', target: getTarget() })
    await waitFor(() => expect(queryTooltipOf()).toBeVisible())

    // One tap on another target opens the tooltip of that target.
    await userEvent.pointer({ keys: '[TouchA]', target: getTarget(SECOND_TARGET.title) })
    await waitFor(() => expect(queryTooltipOf(SECOND_TARGET.title)).toBeVisible())
    await expect(queryTooltipOf()).toBeNull()

    // A second tap on the same target closes the tooltip.
    await userEvent.pointer({ keys: '[TouchA]', target: getTarget(SECOND_TARGET.title) })
    await waitFor(() => expect(queryTooltipOf(SECOND_TARGET.title)).toBeNull())

    // A click with the mouse is no tap: the tooltip that the hover opened stays open.
    await userEvent.click(getTarget())
    await expect(queryTooltipOf()).toBeVisible()
  },
}

export const ClosedByATapOutside: Story = {
  play: async (context) => {
    // The hover gives the target no focus, so a loss of the focus cannot close the tooltip in this story.
    await openByHover(context)
    await expect(getTarget()).not.toHaveFocus()

    await context.userEvent.pointer({ keys: '[TouchA]', target: page.getByText('Text outside the target') })

    await waitFor(() => expect(queryTooltipOf()).toBeNull())
  },
}

export const ClosedByAScrollOfTheWindow: Story = {
  play: async (context) => {
    await openByHover(context)

    window.scrollTo(0, 200)

    await waitFor(() => expect(queryTooltipOf()).toBeNull())
  },
}

export const FollowsATargetThatMoved: Story = {
  // The last button moves the first target 40 px down, like new data above a cell does.
  render: (args) => {
    const [targetTop, setTargetTop] = useState(args.targetTop)
    return (
      <>
        <TooltipStory {...args} targetTop={targetTop} />
        <button
          type="button"
          style={{ position: 'fixed', bottom: 0 }}
          onClick={() => setTargetTop(args.targetTop + 40)}
        >
          Move the target
        </button>
      </>
    )
  },
  play: async (context) => {
    const tooltip = await openByHover(context)
    await expect(tooltip.getBoundingClientRect().bottom).toBeCloseTo(292, 1)

    // A call without a pointer, so that the pointer stays over the target.
    page.getByRole<HTMLButtonElement>('button', { name: 'Move the target' }).click()

    await waitFor(() => expect(queryTooltipOf()!.getBoundingClientRect().bottom).toBeCloseTo(332, 1))
  },
}

export const ClosedByEscape: Story = {
  args: { onCloseDialog: fn() },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await canvas.findByRole('dialog', { name: 'Episodes' })
    // The dialog gives the focus to its first control, so the Tab key reaches the second target.
    await user.tab()
    await expect(getTarget(SECOND_TARGET.title)).toHaveFocus()
    await waitFor(() => expect(queryTooltipOf(SECOND_TARGET.title)).toBeVisible())

    await user.keyboard('{Escape}')

    await waitFor(() => expect(queryTooltipOf(SECOND_TARGET.title)).toBeNull())
    await expect(getTarget(SECOND_TARGET.title)).toHaveFocus()
    // Escape closed only the tooltip. The next Escape reaches the dialog.
    await expect(args.onCloseDialog).not.toHaveBeenCalled()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(args.onCloseDialog).toHaveBeenCalledTimes(1))
  },
}

export const DatesInEnglishWith24HourTimes: Story = {
  // The page writes its dates by its own rule, so a browser with another language shows the same text.
  args: { title: 'S02E04', body: 'Airs on Fri 16 Oct, 17:30.' },
  play: async (context) => {
    await openByHover(context, 'S02E04')
    await expect(page.getByText('Airs on Fri 16 Oct, 17:30.')).toBeVisible()
  },
}

export const DateOutsideTheCurrentYearPrintsTheYear: Story = {
  args: { title: 'S00E01', body: 'In Sonarr. Aired on Wed 24 Dec 2025, 12:00.' },
  play: async (context) => {
    await openByHover(context, 'S00E01')
    await expect(page.getByText('In Sonarr. Aired on Wed 24 Dec 2025, 12:00.')).toBeVisible()
  },
}

export const InverseColors: Story = {
  play: async (context) => {
    const tooltip = await openByHover(context)
    // The tooltip has the inverse colors of the page.
    if (context.globals.theme !== 'dark') return
    await expect(getComputedStyle(tooltip).backgroundColor).toBe(DARK_COLORS.text)
    await expect(getComputedStyle(tooltip).color).toBe(DARK_COLORS.background)
  },
}

export const NoTooltipRole: Story = {
  play: async (context) => {
    const tooltip = await openByHover(context)
    await expect(page.queryByRole('tooltip', { hidden: true })).toBeNull()
    await expect(tooltip).toHaveAttribute('aria-hidden', 'true')
  },
}
