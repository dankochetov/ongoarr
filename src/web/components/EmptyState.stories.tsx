import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn } from 'storybook/test'
import { EmptyState } from './EmptyState'

const meta = {
  title: 'Composites/EmptyState',
  component: EmptyState,
} satisfies Meta<typeof EmptyState>

export default meta
type Story = StoryObj<typeof meta>

export const NoFollowedSeries: Story = {
  args: {
    title: 'No followed series yet',
    text: 'Paste a topic link or drop a .torrent file to add the first source. The service checks every source every 60 minutes.',
    action: { label: 'Add a topic', variant: 'primary', onClick: fn() },
  },
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.getByRole('heading', { name: 'No followed series yet' })).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: 'Add a topic' }))
    await expect(args.action?.onClick).toHaveBeenCalledTimes(1)
  },
}

export const FilterMatchesNothing: Story = {
  args: {
    title: 'Nothing here',
    text: 'No followed series matches this filter.',
    action: { label: 'All series', variant: 'default', onClick: fn() },
  },
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.getByText('No followed series matches this filter.')).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: 'All series' }))
    await expect(args.action?.onClick).toHaveBeenCalledTimes(1)
  },
}

export const NoJob: Story = {
  args: { title: 'No downloads yet', text: 'A job appears here when a download starts.' },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole('button')).toBeNull()
  },
}

export const NothingIsMissing: Story = {
  args: {
    title: 'Nothing is missing',
    text: 'Every aired, monitored episode of this season is in Sonarr or downloads.',
  },
}

export const NoReleaseFound: Story = {
  args: { title: 'No release found', text: 'No indexer has a release with a missing episode of this season.' },
}

export const TimelineWithoutAnEpisode: Story = {
  args: { text: 'No followed episode or movie has a known date.' },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole('heading')).toBeNull()
    await expect(canvas.getByText('No followed episode or movie has a known date.')).toBeVisible()
  },
}

export const SmallPaletteWithoutAMatch: Story = {
  args: {
    size: 'small',
    text: 'Nothing matches this text. Paste a link, or search by the name of a series or of a torrent.',
  },
}

export const SmallMapperFilterWithoutAFile: Story = {
  args: { size: 'small', text: 'No file matches this filter.' },
}

export const SmallCardWithoutASeason: Story = {
  args: { size: 'small', text: 'No episode of the sources could be mapped to the series yet.' },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('No episode of the sources could be mapped to the series yet.')).toBeVisible()
  },
}

export const SmallSeriesPickerWithoutASeries: Story = {
  args: { size: 'small', text: 'Sonarr has no series.' },
}

export const SmallEpisodesColumnWithoutAnEpisode: Story = {
  args: { size: 'small', text: 'Sonarr has no episodes for this series.' },
}
