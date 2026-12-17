import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'
import { countRunningAnimations, expectNoMotionWhenReduced } from '../stories/assertions'
import { Icon } from './Icon'
import { ICON_SHAPES } from './icons'
import type { IconName } from './icons'

const ICON_NAMES = Object.keys(ICON_SHAPES) as IconName[]

const meta = {
  title: 'Primitives/Icon',
  component: Icon,
  args: { name: 'refresh' },
} satisfies Meta<typeof Icon>

export default meta
type Story = StoryObj<typeof meta>

/** An icon is hidden from assistive technology, so the stories that look at it give it a named frame. */
function renderInNamedFrame(args: Story['args']) {
  return (
    <span role="img" aria-label="Spinning icon">
      <Icon name="refresh" {...args} />
    </span>
  )
}

export const Default: Story = {}

export const Small: Story = { args: { size: 'small' } }

export const ExtraSmall: Story = { args: { size: 'extraSmall' } }

export const Large: Story = { args: { size: 'large' } }

const SIZES = ['extraSmall', 'small', undefined, 'large'] as const

export const EverySizeDrawsAStrokeOfAtLeast1Point4Px: Story = {
  render: () => (
    <>
      {SIZES.map((size) => (
        <span
          key={size ?? 'default'}
          role="img"
          aria-label={`Icon of the size ${size ?? 'default'}`}
          style={{ display: 'inline-flex' }}
        >
          <Icon name="activity" size={size} />
        </span>
      ))}
    </>
  ),
  play: async ({ canvas }) => {
    for (const size of SIZES) {
      const frame = canvas.getByRole('img', { name: `Icon of the size ${size ?? 'default'}` })
      // The middle of the icon 'activity' lies on its line, so the line is the element at that place.
      const box = frame.getBoundingClientRect()
      const line = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2) as SVGGeometryElement
      const iconWidth = line.ownerSVGElement!.getBoundingClientRect().width
      const drawnWidth = (Number.parseFloat(getComputedStyle(line).strokeWidth) * iconWidth) / 24
      await expect(drawnWidth).toBeGreaterThanOrEqual(1.4)
    }
  },
}

export const Spinning: Story = {
  args: { isSpinning: true },
  render: renderInNamedFrame,
  play: async ({ canvas }) => {
    await expect(countRunningAnimations(canvas.getByRole('img', { name: 'Spinning icon' }))).toBe(1)
  },
}

export const SpinningWithReducedMotion: Story = {
  args: { isSpinning: true },
  tags: ['reduced-motion'],
  render: renderInNamedFrame,
  play: async ({ canvas }) => {
    await expectNoMotionWhenReduced(canvas.getByRole('img', { name: 'Spinning icon' }))
  },
}

export const AllIcons: Story = {
  globals: { viewport: { value: 'width767', isRotated: false } },
  render: () => (
    <ul
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))',
        gap: 'var(--space-16)',
        fontSize: 'var(--font-size-12)',
      }}
    >
      {ICON_NAMES.map((name) => (
        <li key={name} style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-8)' }}>
          <Icon name={name} />
          {name}
        </li>
      ))}
    </ul>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getAllByRole('listitem')).toHaveLength(29)
    await expect(window.innerWidth).toBe(767)
  },
}
