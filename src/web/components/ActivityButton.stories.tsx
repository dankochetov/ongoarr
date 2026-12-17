import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn } from 'storybook/test'
import { expectFocusRing, getRealUser } from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import { ActivityButton } from './ActivityButton'

const meta = {
  title: 'Composites/ActivityButton',
  component: ActivityButton,
  args: { downloadingCount: 2, failedCount: 0, onOpen: fn() },
  beforeEach: async () => {
    // The real pointer rests where the story before left it, and a pointer over the button changes its look.
    await (await getRealUser())?.unhover(document.body)
  },
} satisfies Meta<typeof ActivityButton>

export default meta
type Story = StoryObj<typeof meta>

export const NothingToShow: Story = {
  args: { downloadingCount: 0 },
  play: async ({ canvas, userEvent, args }) => {
    const button = canvas.getByRole('button', { name: 'Downloads and imports: 0 downloading, 0 failed' })
    // The button holds its icon, no number and no dot.
    await expect(button.textContent).toBe('')
    await expect(getDot(button)).toBeNull()

    await userEvent.click(button)

    await expect(args.onOpen).toHaveBeenCalledTimes(1)
  },
}

const getDot = (button: HTMLElement) => button.querySelector<HTMLElement>('.activity-dot')

export const DownloadsShowAPulsatingBlueDotAtTheTopRight: Story = {
  play: async ({ canvas, globals }) => {
    const button = canvas.getByRole('button', { name: 'Downloads and imports: 2 downloading, 0 failed' })
    const dot = getDot(button)!
    const box = dot.getBoundingClientRect()
    const buttonBox = button.getBoundingClientRect()
    // The dot is 8 px wide, has no number, and stands at the top right inside the button.
    await expect([box.width, box.height]).toEqual([8, 8])
    await expect(box.right).toBeLessThan(buttonBox.right)
    await expect(box.top - buttonBox.top).toBeLessThan(buttonBox.bottom - box.bottom)
    await expect(button.textContent).toBe('')
    if (globals.theme === 'dark') await expect(getComputedStyle(dot).backgroundColor).toBe(DARK_COLORS.downloading)
    // The ring of the pulse is an animation of about 2 seconds that does not end.
    const [pulse] = dot.getAnimations()
    await expect(pulse!.effect!.getComputedTiming()).toMatchObject({ duration: 2000, iterations: Infinity })
  },
}

export const RedBadgeCountsTheFailedJobs: Story = {
  args: { failedCount: 1, downloadingCount: 0 },
  play: async ({ canvas, globals }) => {
    const badge = canvas.getByText('1')
    await expect(badge).toBeVisible()
    await expect(getDot(canvas.getByRole('button'))).toBeNull()
    if (globals.theme === 'dark') await expect(getComputedStyle(badge).backgroundColor).toBe(DARK_COLORS.missing)
  },
}

export const WithBothTheBadgeKeepsItsPlaceAndTheDotStandsAtTheBottomRight: Story = {
  args: { failedCount: 3 },
  play: async ({ canvas }) => {
    const button = canvas.getByRole('button', { name: 'Downloads and imports: 2 downloading, 3 failed' })
    const badge = canvas.getByText('3').getBoundingClientRect()
    const dot = getDot(button)!.getBoundingClientRect()
    const buttonBox = button.getBoundingClientRect()
    await expect(badge.right).toBe(buttonBox.right - 1)
    await expect(badge.top).toBe(buttonBox.top + 1)
    await expect(dot.top).toBeGreaterThanOrEqual(badge.bottom)
    await expect(dot.right).toBeLessThan(buttonBox.right)
    await expect(dot.bottom).toBeLessThan(buttonBox.bottom)
  },
}

export const AccessibleName: Story = {
  args: { failedCount: 1 },
  play: async ({ canvas }) => {
    // The name holds both counts, and the badge and the dot are no part of it.
    await expect(canvas.getByRole('button', { name: 'Downloads and imports: 2 downloading, 1 failed' })).toBeVisible()
  },
}

export const NoMotionWhenReducedMotionIsOn: Story = {
  tags: ['reduced-motion'],
  play: async ({ canvas }) => {
    const dot = getDot(canvas.getByRole('button'))!
    await expect(dot.getAnimations()).toHaveLength(0)
  },
}

export const KeyboardFocus: Story = {
  play: async ({ canvas, userEvent, globals }) => {
    await userEvent.tab()
    await expectFocusRing(canvas.getByRole('button', { name: /^Downloads and imports/ }), globals.theme)
  },
}

export const ABadgeWithTwoDigitsAndTheDotLeaveTheLineOfTheIconVisible: Story = {
  args: { downloadingCount: 9, failedCount: 12 },
  play: async ({ canvas }) => {
    const button = canvas.getByRole('button', { name: 'Downloads and imports: 9 downloading, 12 failed' })
    const badge = canvas.getByText('12')
    const dot = getDot(button)!
    // The middle of the icon 'activity' lies on its line, so the line is the element at that place.
    const box = button.getBoundingClientRect()
    const line = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2) as SVGGeometryElement
    const halfWidth = Number.parseFloat(getComputedStyle(line).strokeWidth) / 2
    const toScreen = line.getScreenCTM()!
    // Every point of the drawn line, also at the edges of its width, is in view and not under the badge.
    for (let length = 0; length <= line.getTotalLength(); length += 0.5) {
      const center = line.getPointAtLength(length)
      for (const [x, y] of [[0, -halfWidth], [0, halfWidth], [-halfWidth, 0], [halfWidth, 0]] as const) {
        const point = new DOMPoint(center.x + x, center.y + y).matrixTransform(toScreen)
        const covering = document.elementFromPoint(point.x, point.y)
        await expect(badge.contains(covering) || dot.contains(covering)).toBe(false)
      }
    }
    // The badge stays inside the corner of the button.
    const badgeBox = badge.getBoundingClientRect()
    await expect(badgeBox.right).toBeLessThanOrEqual(box.right)
    await expect(badgeBox.top).toBeGreaterThanOrEqual(box.top)
  },
}
