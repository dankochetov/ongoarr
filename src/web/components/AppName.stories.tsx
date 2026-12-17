import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, waitFor } from 'storybook/test'
import { expectHiddenFromViewOnly } from '../stories/assertions'
import { AppName } from './AppName'

const meta = {
  title: 'Primitives/AppName',
  component: AppName,
  args: { name: 'Ongoarr', href: '/', onOpen: fn() },
  // The brand mark has no accessible name, so the place of the component has one.
  decorators: [
    (Story) => (
      <div role="group" aria-label="App name place" style={{ display: 'inline-block' }}>
        {Story()}
      </div>
    ),
  ],
} satisfies Meta<typeof AppName>

export default meta
type Story = StoryObj<typeof meta>

export const BrandMarkAndName: Story = {
  globals: { viewport: { value: 'width1440', isRotated: false } },
  play: async ({ canvas }) => {
    const name = canvas.getByRole('heading', { level: 1, name: 'Ongoarr' })
    await expect(name).toBeVisible()
    await expect(canvas.getAllByRole('heading')).toHaveLength(1)
    const place = canvas.getByRole('group', { name: 'App name place' }).getBoundingClientRect()
    // The mark of 40 px stands at the left of the name with a gap of 12 px.
    await expect(name.getBoundingClientRect().left - place.left).toBe(52)
    // The mark and the name are one link to the page 'On air'.
    const link = canvas.getByRole('link', { name: 'Ongoarr, On air' })
    await expect(link).toHaveAttribute('href', '/')
    await expect(link).toContainElement(name)
    await expect(link.getBoundingClientRect().height).toBeGreaterThanOrEqual(44)
  },
}

export const LinkOpensThePageWithoutALoad: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole('link', { name: 'Ongoarr, On air' }))

    await expect(args.onOpen).toHaveBeenCalledTimes(1)
  },
}

export const Below768: Story = {
  globals: { viewport: { value: 'width767', isRotated: false } },
  play: async ({ canvas }) => {
    await expectHiddenFromViewOnly(canvas.getByRole('heading', { level: 1, name: 'Ongoarr' }))
    // Only the brand mark of 40 px takes space.
    await expect(canvas.getByRole('group', { name: 'App name place' }).getBoundingClientRect().width).toBe(40)
  },
}

export const MarkFollowsMotionSetting: Story = {
  tags: ['both-motion-settings'],
  play: async ({ canvasElement }) => {
    const mark = canvasElement.querySelector('img')!
    const isMotionReduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    await waitFor(() => expect(mark.naturalWidth).toBeGreaterThan(0))
    await expect(new URL(mark.currentSrc).pathname).toBe(isMotionReduced ? '/icon.svg' : '/icon-animated.svg')
  },
}
