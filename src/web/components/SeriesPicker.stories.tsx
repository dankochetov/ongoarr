import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, waitFor } from 'storybook/test'
import { expectWhileHovered, getUser } from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import { FAILING_POSTER_URL } from '../stories/posters'
import { SERIES_LIST } from '../stories/preview-fixture'
import { SeriesPicker } from './SeriesPicker'

const meta = {
  title: 'Composites/SeriesPicker',
  component: SeriesPicker,
  args: { series: SERIES_LIST, onPick: fn() },
  globals: { viewport: { value: 'width1440', isRotated: false } },
} satisfies Meta<typeof SeriesPicker>

export default meta
type Story = StoryObj<typeof meta>

const SERIES_WITH_ONE_FAILING_POSTER = SERIES_LIST.map((series) =>
  series.title === 'Copper Sky' ? { ...series, posterUrl: FAILING_POSTER_URL } : series,
)

export const GridOfButtons: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await expect(
      canvas.getByText('Sonarr reads the episode numbers from the file names. It needs to know the series first.'),
    ).toBeVisible()
    const buttons = canvas.getAllByRole('button')
    await expect(buttons.map((button) => button.textContent)).toEqual([
      'Amber Tide',
      'Copper Sky',
      'Moonlit Harbor',
      'Paper Lanterns',
      'Tin Lighthouse',
      'Winter Atlas',
    ])
    // Each button holds a poster above its title, and the buttons stand side by side.
    const posters = canvas.getAllByRole<HTMLImageElement>('presentation')
    await expect(posters).toHaveLength(6)
    await waitFor(() => expect(posters[0]!.naturalWidth).toBeGreaterThan(0))
    await expect(posters[0]!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      canvas.getByText('Amber Tide').getBoundingClientRect().top,
    )
    await expect(buttons[1]!.getBoundingClientRect().left).toBeGreaterThan(buttons[0]!.getBoundingClientRect().right)
    await expect(buttons[1]!.getBoundingClientRect().top).toBe(buttons[0]!.getBoundingClientRect().top)

    await (await getUser(userEvent)).click(canvas.getByRole('button', { name: 'Paper Lanterns' }))

    await expect(args.onPick).toHaveBeenCalledTimes(1)
    await expect(args.onPick).toHaveBeenCalledWith(202)
  },
}

export const AButtonWhosePosterFailsToLoad: Story = {
  args: { series: SERIES_WITH_ONE_FAILING_POSTER },
  play: async ({ canvas }) => {
    await waitFor(() => expect(canvas.getAllByRole('presentation')).toHaveLength(5))
    // The button without an image shows its title alone, at the top of the button.
    const button = canvas.getByRole('button', { name: 'Copper Sky' })
    const title = canvas.getByText('Copper Sky')
    await expect(title.getBoundingClientRect().top - button.getBoundingClientRect().top).toBeLessThan(16)
  },
}

export const Hover: Story = {
  play: async ({ canvas, globals }) => {
    const button = canvas.getByRole('button', { name: 'Moonlit Harbor' })
    const top = button.getBoundingClientRect().top
    await expectWhileHovered(button, async () => {
      // The button lifts by 2 px and gets the accent border.
      await waitFor(() => expect(button.getBoundingClientRect().top).toBe(top - 2))
      if (globals.theme === 'dark') {
        await waitFor(() => expect(getComputedStyle(button).borderTopColor).toBe(DARK_COLORS.accent))
      }
    })
  },
}

export const TheFirstButtonHasTheFocus: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('button', { name: 'Amber Tide' })).toHaveFocus()
  },
}

export const SonarrHasNoSeries: Story = {
  args: { series: [] },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Sonarr has no series.')).toBeVisible()
    await expect(canvas.queryByRole('button')).toBeNull()
  },
}
