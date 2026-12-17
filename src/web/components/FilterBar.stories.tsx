import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import type { ComponentProps } from 'react'
import { expect, fn, within } from 'storybook/test'
import { getUser } from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import { Button } from './Button'
import { FilterBar } from './FilterBar'

const COUNTS = { all: 6, attention: 2, downloading: 1, waiting: 0, upToDate: 3 }
const NEW_COUNTS = { all: 6, attention: 1, downloading: 2, waiting: 0, upToDate: 3 }

/** Holds the filter like the root component of the page. A button stands in for new data from a poll. */
function FilterBarStory({ filter: filterAtStart, counts: countsAtStart, onChange }: ComponentProps<typeof FilterBar>) {
  const [filter, setFilter] = useState(filterAtStart)
  const [counts, setCounts] = useState(countsAtStart)
  return (
    <>
      <FilterBar
        filter={filter}
        counts={counts}
        onChange={(newFilter) => {
          onChange(newFilter)
          setFilter(newFilter)
        }}
      />
      <Button label="Load new data" variant="quiet" onClick={() => setCounts(NEW_COUNTS)} />
    </>
  )
}

const meta = {
  title: 'Composites/FilterBar',
  component: FilterBarStory,
  args: { filter: 'all', counts: COUNTS, onChange: fn() },
  globals: { viewport: { value: 'width1440', isRotated: false } },
} satisfies Meta<typeof FilterBarStory>

export default meta
type Story = StoryObj<typeof meta>

function getButtons(canvas: StoryCanvas): HTMLElement[] {
  return within(canvas.getByRole('group', { name: 'Filter series' })).getAllByRole('button')
}

function getPressedNames(canvas: StoryCanvas): (string | null)[] {
  return getButtons(canvas)
    .filter((button) => button.getAttribute('aria-pressed') === 'true')
    .map((button) => button.textContent)
}

export const FiveButtonsWithCounts: Story = {
  play: async ({ canvas }) => {
    await expect(getButtons(canvas).map((button) => button.textContent)).toEqual([
      'All series6',
      'Needs attention2',
      'Downloading1',
      'Waiting for a source0',
      'Up to date3',
    ])
  },
}

export const TheActiveButtonIsPressed: Story = {
  args: { filter: 'downloading' },
  play: async ({ canvas, userEvent, args }) => {
    await expect(getPressedNames(canvas)).toEqual(['Downloading1'])

    await (await getUser(userEvent)).click(canvas.getByRole('button', { name: /Up to date/ }))

    await expect(args.onChange).toHaveBeenCalledWith('upToDate')
    await expect(getPressedNames(canvas)).toEqual(['Up to date3'])
  },
}

export const WarningColorOnTheCountOfNeedsAttention: Story = {
  play: async ({ canvas, globals }) => {
    const count = within(canvas.getByRole('button', { name: /Needs attention/ })).getByText('2')
    const otherCount = within(canvas.getByRole('button', { name: /Up to date/ })).getByText('3')
    if (globals.theme === 'dark') {
      await expect(getComputedStyle(count).color).toBe(DARK_COLORS.warning)
      await expect(getComputedStyle(otherCount).color).toBe(DARK_COLORS.textMuted)
    }
    await expect(getComputedStyle(count).fontWeight).toBe('600')
  },
}

export const NoWarningColorForTheCountZero: Story = {
  args: { counts: { ...COUNTS, attention: 0, upToDate: 5 } },
  play: async ({ canvas, globals }) => {
    const count = within(canvas.getByRole('button', { name: /Needs attention/ })).getByText('0')
    if (globals.theme === 'dark') await expect(getComputedStyle(count).color).toBe(DARK_COLORS.textMuted)
  },
}

export const AButtonWithTheCountZeroStaysEnabled: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const button = canvas.getByRole('button', { name: /Waiting for a source/ })
    await expect(button).toBeEnabled()

    await (await getUser(userEvent)).click(button)

    await expect(args.onChange).toHaveBeenCalledWith('waiting')
    await expect(getPressedNames(canvas)).toEqual(['Waiting for a source0'])
  },
}

export const AClickOnThePressedButtonSelectsAllSeries: Story = {
  args: { filter: 'attention' },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)

    await user.click(canvas.getByRole('button', { name: /Needs attention/ }))

    await expect(args.onChange).toHaveBeenLastCalledWith('all')
    await expect(getPressedNames(canvas)).toEqual(['All series6'])

    await user.click(canvas.getByRole('button', { name: /All series/ }))

    await expect(args.onChange).toHaveBeenLastCalledWith('all')
    await expect(getPressedNames(canvas)).toEqual(['All series6'])
  },
}

export const BeforeTheFirstStateAnswer: Story = {
  args: { counts: null },
  play: async ({ canvas }) => {
    await expect(getButtons(canvas).map((button) => button.textContent)).toEqual([
      'All series',
      'Needs attention',
      'Downloading',
      'Waiting for a source',
      'Up to date',
    ])
    await expect(getPressedNames(canvas)).toEqual(['All series'])
  },
}

export const TheFocusStaysOnTheClickedButton: Story = {
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const button = canvas.getByRole('button', { name: /Downloading/ })

    await user.click(button)
    await expect(button).toHaveFocus()

    canvas.getByRole<HTMLButtonElement>('button', { name: 'Load new data' }).click()
    await expect(await within(button).findByText('2')).toBeVisible()
    await expect(button).toHaveFocus()
    await expect(button).toHaveAttribute('aria-pressed', 'true')
  },
}

export const SmallWidth: Story = {
  globals: { viewport: { value: 'width320', isRotated: false } },
  play: async ({ canvas }) => {
    const group = canvas.getByRole('group', { name: 'Filter series' })
    await expect(group.scrollWidth).toBeGreaterThan(group.clientWidth)
    await expect(group.getBoundingClientRect().right).toBeLessThanOrEqual(320)
    await expect(document.documentElement.scrollWidth).toBe(320)
    for (const button of getButtons(canvas)) {
      await expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(24)
    }
  },
}

export const GroupWithTheLabel: Story = {
  play: async ({ canvas }) => {
    await expect(within(canvas.getByRole('group', { name: 'Filter series' })).getAllByRole('button')).toHaveLength(5)
  },
}
