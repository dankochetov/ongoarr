import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn } from 'storybook/test'
import { getRealUser, getUser } from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import { FollowedSeriesMenu } from './FollowedSeriesMenu'

const TRIGGER_LABEL = 'More actions for Moonlit Harbor'

const meta = {
  title: 'Composites/FollowedSeriesMenu',
  component: FollowedSeriesMenu,
  args: { seriesTitle: 'Moonlit Harbor', onAddSource: fn(), onFindRelease: fn(), onUnfollow: fn() },
  // The menu stands at the right, so that its list has room at the left of its button.
  decorators: [(Story) => <div style={{ display: 'flex', justifyContent: 'flex-end', minHeight: 200 }}>{Story()}</div>],
  beforeEach: async () => {
    // The real pointer rests where the story before left it, and a pointer over an item changes its look.
    await (await getRealUser())?.unhover(document.body)
  },
} satisfies Meta<typeof FollowedSeriesMenu>

export default meta
type Story = StoryObj<typeof meta>

export const Closed: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('button', { name: TRIGGER_LABEL })).toHaveAttribute('aria-expanded', 'false')
    await expect(canvas.queryByRole('menu')).toBeNull()
  },
}

export const OpenWithThreeItems: Story = {
  play: async ({ canvas, userEvent, args, globals }) => {
    const user = await getUser(userEvent)
    const trigger = canvas.getByRole('button', { name: TRIGGER_LABEL })
    const getItem = (name: string) => canvas.getByRole('menuitem', { name })

    await user.click(trigger)

    await expect(canvas.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Add a source',
      'Find another release',
      'Stop following the series',
    ])
    // Only the last item has the danger color.
    if (globals.theme === 'dark') {
      await expect(getComputedStyle(getItem('Stop following the series')).color).toBe(DARK_COLORS.missing)
      await expect(getComputedStyle(getItem('Add a source')).color).toBe(DARK_COLORS.text)
    }

    await user.click(getItem('Stop following the series'))

    await expect(args.onUnfollow).toHaveBeenCalledTimes(1)
    await expect(canvas.queryByRole('menu')).toBeNull()

    await user.click(trigger)
    await user.click(getItem('Add a source'))
    await user.click(trigger)
    await user.click(getItem('Find another release'))

    await expect(args.onAddSource).toHaveBeenCalledTimes(1)
    await expect(args.onFindRelease).toHaveBeenCalledTimes(1)
    await expect(args.onUnfollow).toHaveBeenCalledTimes(1)
  },
}
