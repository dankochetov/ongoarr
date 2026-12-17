import type { Meta, StoryObj } from '@storybook/react-vite'
import type { ComponentProps, ReactNode } from 'react'
import { expect, waitFor } from 'storybook/test'
import { getIcon } from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import { FAILING_POSTER_URL, PENDING_IMAGE_PATH, POSTER_URL } from '../stories/posters'
import { Poster } from './Poster'

/** A frame with a name that takes the size of its content. A poster box without an image has no role and no text. */
function Place({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={name} style={{ display: 'inline-flex' }}>
      {children}
    </div>
  )
}

function PosterPlace(args: ComponentProps<typeof Poster>) {
  return (
    <Place name="Poster place">
      <Poster {...args} />
    </Place>
  )
}

const meta = {
  title: 'Primitives/Poster',
  component: Poster,
  args: { url: POSTER_URL, alt: 'Poster of Moonlit Harbor', size: 'card' },
  render: (args) => <PosterPlace {...args} />,
} satisfies Meta<typeof Poster>

export default meta
type Story = StoryObj<typeof meta>

function getPosterPlace(canvas: StoryCanvas) {
  return canvas.getByRole('group', { name: 'Poster place' })
}

/** The browser places a box on a grid of 1/64 px, so the height is compared with a small margin. */
async function expectPlaceSize(canvas: StoryCanvas, width: number, height: number) {
  const box = getPosterPlace(canvas).getBoundingClientRect()
  await expect(box.width).toBe(width)
  await expect(box.height).toBeCloseTo(height, 1)
}

export const WithAnImage: Story = {
  play: async ({ canvas }) => {
    const image = canvas.getByRole<HTMLImageElement>('img', { name: 'Poster of Moonlit Harbor' })
    await waitFor(() => expect(image.naturalWidth).toBeGreaterThan(0))
    await expectPlaceSize(canvas, 88, 137.28)
  },
}

export const BeforeTheImageLoads: Story = {
  args: { url: PENDING_IMAGE_PATH },
  play: async ({ canvas }) => {
    const image = canvas.getByRole<HTMLImageElement>('img', { name: 'Poster of Moonlit Harbor' })
    await expect(image.complete).toBe(false)
    await expectPlaceSize(canvas, 88, 137.28)
  },
}

export const FailsToLoadInACard: Story = {
  args: { url: FAILING_POSTER_URL },
  play: async ({ canvas, globals }) => {
    await waitFor(() => expect(canvas.queryByRole('img')).toBeNull())
    await expectPlaceSize(canvas, 88, 137.28)
    const box = getPosterPlace(canvas).getBoundingClientRect()
    const elementAtCenter = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)!
    const tint = getComputedStyle(elementAtCenter).backgroundColor
    if (globals.theme === 'dark') await expect(tint).toBe(DARK_COLORS.surfaceRaised)
  },
}

export const FailsToLoadInAPaletteRow: Story = {
  args: { url: FAILING_POSTER_URL, size: 'option' },
  play: async ({ canvas }) => {
    await waitFor(() => expect(canvas.queryByRole('img')).toBeNull())
    await expect(getIcon(getPosterPlace(canvas), 'tv')).toBeVisible()
    await expect(getPosterPlace(canvas).getBoundingClientRect().width).toBe(20)
  },
}

export const FailsToLoadInATimelineLabel: Story = {
  args: { url: FAILING_POSTER_URL, size: 'lane' },
  render: (args) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
      <PosterPlace {...args} />
      <span>Moonlit Harbor</span>
    </div>
  ),
  play: async ({ canvas }) => {
    await waitFor(() => expect(canvas.queryByRole('img')).toBeNull())
    await expect(getPosterPlace(canvas)).toBeEmptyDOMElement()
    await expect(canvas.getByText('Moonlit Harbor')).toBeVisible()
  },
}

export const InASheetHead: Story = {
  args: { size: 'head' },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('img', { name: 'Poster of Moonlit Harbor' })).toBeVisible()
    await expectPlaceSize(canvas, 40, 62.4)
  },
}

export const InACardBelow768: Story = {
  globals: { viewport: { value: 'width767', isRotated: false } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('img', { name: 'Poster of Moonlit Harbor' })).toBeVisible()
    await expectPlaceSize(canvas, 56, 87.36)
  },
}
