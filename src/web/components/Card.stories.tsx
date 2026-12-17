import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor } from 'storybook/test'
import { findAnimation, isStoryTest } from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import { Card } from './Card'

const meta = {
  title: 'Primitives/Card',
  component: Card,
  args: { children: <p style={{ padding: 24 }}>Content of the card</p> },
  decorators: [(Story) => <div style={{ width: 480 }}>{Story()}</div>],
} satisfies Meta<typeof Card>

export default meta
type Story = StoryObj<typeof meta>

function getCard(canvas: StoryCanvas): HTMLElement {
  return canvas.getByText('Content of the card').parentElement!
}

export const Plain: Story = {
  play: async ({ canvas, globals }) => {
    const style = getComputedStyle(getCard(canvas))
    await expect(style.borderTopWidth).toBe('1px')
    await expect(style.borderTopStyle).toBe('solid')
    await expect(style.borderRadius).toBe('10px')
    if (globals.theme === 'dark') await expect(style.backgroundColor).toBe(DARK_COLORS.surface)
    await expect(style.boxShadow).toBe('none')
  },
}

export const Flashing: Story = {
  args: { isFlashing: true },
  play: async ({ canvas }) => {
    const card = getCard(canvas)
    const flash = await waitFor(() => {
      const animation = findAnimation(card, 'card-flash')
      if (animation === undefined) throw new Error('The card does not flash.')
      return animation
    })
    await expect(flash.effect!.getComputedTiming().duration).toBe(1600)
    // The outline is an accent ring of 2 px at the start, and it fades to nothing.
    flash.pause()
    flash.currentTime = 100
    await expect(getComputedStyle(card).boxShadow).toMatch(/0px 0px 0px 2px$/)
    flash.finish()
    await waitFor(() => expect(getComputedStyle(card).boxShadow).toBe('none'))
  },
}

export const FlashingUnderReducedMotion: Story = {
  args: { isFlashing: true },
  tags: ['reduced-motion'],
  play: async ({ canvas }) => {
    const isMotionReduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    if (isStoryTest) await expect(isMotionReduced).toBe(true)
    if (!isMotionReduced) return
    const card = getCard(canvas)
    const flash = await waitFor(() => {
      const animation = findAnimation(card, 'card-flash-without-fade')
      if (animation === undefined) throw new Error('The card has no outline.')
      return animation
    })
    await expect(flash.effect!.getComputedTiming().duration).toBe(1600)
    // The outline keeps its full width until the end and then disappears in one step.
    flash.pause()
    flash.currentTime = 1590
    await expect(getComputedStyle(card).boxShadow).toMatch(/0px 0px 0px 2px$/)
    flash.finish()
    await waitFor(() => expect(getComputedStyle(card).boxShadow).toBe('none'))
  },
}
