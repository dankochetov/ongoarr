import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fn, waitFor } from 'storybook/test'
import type { PreviewAnswer } from '../api'
import { createMappingWork, getConfirmFacts } from '../mapper-files'
import type { ConfirmFacts } from '../mapper-files'
import { countRunningAnimations, getUser } from '../stories/assertions'
import {
  PREVIEW_WITH_UNMAPPED_FILE,
  SEASON_FOLDERS_PREVIEW,
  TOP_FOLDER,
  UNMAPPED_PATH,
  getNumberedPath,
} from '../stories/preview-fixture'
import { MapperConfirmButton } from './MapperConfirmButton'

type Changes = {
  /** The code of each link that the owner made by hand, by the path of the file. An empty code removes the link. */
  links?: Record<string, string>
  /** The paths of the ticked files. */
  selected: string[]
}

/** What the mapper state derives for the button, for a new topic. Without the follow flag the follow switch is off. */
function getFacts(preview: PreviewAnswer, { links = {}, selected }: Changes, isFollowOn = false): ConfirmFacts {
  const mapping = {
    ...createMappingWork(preview, 1),
    linksMadeByHand: new Map(Object.entries(links)),
    selectedPaths: new Set(selected),
  }
  return getConfirmFacts({ preview, mapping }, isFollowOn)
}

const FILE_06 = getNumberedPath('06')
const FILE_07 = getNumberedPath('07')
const FILE_08 = getNumberedPath('08')
const FILE_09 = getNumberedPath('09')
const SAMPLE_PATH = `${TOP_FOLDER}/sample.mkv`

const meta = {
  title: 'Composites/MapperConfirmButton',
  component: MapperConfirmButton,
  args: { ...getFacts(SEASON_FOLDERS_PREVIEW, { selected: [FILE_08, FILE_09] }), isBusy: false, onConfirm: fn() },
} satisfies Meta<typeof MapperConfirmButton>

export default meta
type Story = StoryObj<typeof meta>

export const DownloadNEpisodes: Story = {
  // The second version '09v2' has the episode of file 09, so three files give two different episodes.
  args: getFacts(SEASON_FOLDERS_PREVIEW, { selected: [FILE_08, FILE_09, getNumberedPath('09v2')] }),
  play: async ({ canvas, userEvent, args }) => {
    const button = canvas.getByRole('button', { name: 'Download 2 episodes' })
    await expect(button).toBeEnabled()

    await (await getUser(userEvent)).click(button)

    await expect(args.onConfirm).toHaveBeenCalledTimes(1)
  },
}

export const AFileWithTwoEpisodesCountsAsTwo: Story = {
  args: getFacts(SEASON_FOLDERS_PREVIEW, { links: { [FILE_09]: 'S02E09-E10' }, selected: [FILE_09] }),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('button', { name: 'Download 2 episodes' })).toBeEnabled()
  },
}

export const DownloadOneEpisode: Story = {
  args: getFacts(SEASON_FOLDERS_PREVIEW, { selected: [FILE_08] }),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('button', { name: 'Download 1 episode' })).toBeEnabled()
  },
}

export const WithUnmappedVideos: Story = {
  // One video has no number in its name, and the owner removed the link of file 07.
  args: getFacts(PREVIEW_WITH_UNMAPPED_FILE, { links: { [FILE_07]: '' }, selected: [FILE_06, FILE_08, FILE_09] }),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('button', { name: 'Download 3 episodes, 2 not mapped' })).toBeEnabled()
  },
}

export const ExtrasAreNotInTheCountOfUnmappedVideos: Story = {
  // The torrent holds an extra and a sample without a link, and every other video has a link.
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('button')).toHaveAccessibleName('Download 2 episodes')
  },
}

export const SelectFilesToDownload: Story = {
  args: getFacts(SEASON_FOLDERS_PREVIEW, { selected: [] }),
  play: async ({ canvas, userEvent, args }) => {
    const button = canvas.getByRole('button', { name: 'Select files to download' })
    await expect(button).toBeDisabled()

    await userEvent.click(button)

    await expect(args.onConfirm).not.toHaveBeenCalled()
  },
}

export const AddAsASource: Story = {
  // The follow switch is on, and the series is followed. The one ticked video has no link, so no file with an
  // episode is ticked.
  args: getFacts(PREVIEW_WITH_UNMAPPED_FILE, { selected: [UNMAPPED_PATH] }, true),
  play: async ({ canvas, userEvent, args }) => {
    // The label names no count of unmapped videos.
    const button = canvas.getByRole('button', { name: 'Add as a source' })
    await expect(args.unmappedVideoCount).toBe(1)
    await expect(button).toBeEnabled()

    await (await getUser(userEvent)).click(button)

    await expect(args.onConfirm).toHaveBeenCalledTimes(1)
  },
}

const SOURCE_PREVIEW = { ...PREVIEW_WITH_UNMAPPED_FILE, sourceId: 4 }

export const SaveTheMapping: Story = {
  // The mapper of an existing source with no ticked file. The torrent has one unmapped video.
  args: getFacts(SOURCE_PREVIEW, { selected: [] }),
  play: async ({ canvas, userEvent, args }) => {
    // The label names no count of unmapped videos.
    const button = canvas.getByRole('button', { name: 'Save the mapping' })
    await expect(args.unmappedVideoCount).toBe(1)
    await expect(button).toBeEnabled()

    await (await getUser(userEvent)).click(button)

    await expect(args.onConfirm).toHaveBeenCalledTimes(1)
  },
}

export const ExistingSourceWithATickedFileThatHasAnEpisode: Story = {
  args: getFacts({ ...SEASON_FOLDERS_PREVIEW, sourceId: 4 }, { selected: [FILE_08, FILE_09] }),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('button', { name: 'Download 2 episodes' })).toBeEnabled()
    await expect(canvas.queryByRole('button', { name: 'Save the mapping' })).toBeNull()
  },
}

export const OnlyFilesWithoutAnEpisodeAreSelected: Story = {
  // An unmapped video and an extra without a link are ticked.
  args: getFacts(PREVIEW_WITH_UNMAPPED_FILE, { selected: [UNMAPPED_PATH, SAMPLE_PATH] }),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('button')).toHaveAccessibleName('Select files to download')
    await expect(canvas.getByRole('button')).toBeDisabled()
    await expect(canvas.queryByText(/Download 0 episodes/)).toBeNull()
  },
}

export const NoCountOfUnmappedVideosOnAnotherLabel: Story = {
  args: getFacts(PREVIEW_WITH_UNMAPPED_FILE, { selected: [] }),
  play: async ({ canvas, args }) => {
    // The torrent has an unmapped video, and only the label 'Download N episodes' names that number.
    await expect(args.unmappedVideoCount).toBe(1)
    await expect(canvas.getByRole('button')).toHaveAccessibleName('Select files to download')
  },
}

export const DisabledWhileThePreviewLoadsAgain: Story = {
  args: { isDisabled: true },
  play: async ({ canvas, userEvent, args }) => {
    // The label stays, because the rows that it counts are still on the screen.
    const button = canvas.getByRole('button', { name: 'Download 2 episodes' })
    await expect(button).toBeDisabled()

    await userEvent.click(button)

    await expect(args.onConfirm).not.toHaveBeenCalled()
  },
}

export const Busy: Story = {
  args: { isBusy: true },
  play: async ({ canvas, userEvent, args }) => {
    const button = canvas.getByRole('button', { name: 'Starting' })
    await expect(button).toHaveAttribute('aria-disabled', 'true')
    await expect(button).toHaveAttribute('aria-busy', 'true')
    await expect(countRunningAnimations(button)).toBe(1)

    await userEvent.click(button)

    await expect(args.onConfirm).not.toHaveBeenCalled()
  },
}

const request = fn<() => Promise<void>>()

/** Keeps the button busy from the press until the download request ends, like the mapper does. */
function ButtonWithRequest() {
  const [isBusy, setIsBusy] = useState(false)

  async function sendRequest() {
    setIsBusy(true)
    try {
      await request()
    } catch {
      // On the page the footer shows the error text. The story shows only the end of the busy state.
    } finally {
      setIsBusy(false)
    }
  }

  return <MapperConfirmButton {...meta.args} isBusy={isBusy} onConfirm={() => void sendRequest()} />
}

export const EnabledAgainAfterAFailedRequest: Story = {
  render: () => <ButtonWithRequest />,
  beforeEach: () => {
    request.mockReset()
  },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const pending = Promise.withResolvers<void>()
    request.mockReturnValueOnce(pending.promise)
    const button = canvas.getByRole('button', { name: 'Download 2 episodes' })

    await user.click(button)
    await expect(button).toHaveAccessibleName('Starting')
    await expect(button).toHaveAttribute('aria-busy', 'true')
    // A second press during the request sends nothing.
    await user.keyboard('{Enter}')
    await expect(request).toHaveBeenCalledTimes(1)

    pending.reject(new Error('qBittorrent did not add the torrent.'))

    await waitFor(() => expect(button).toHaveAccessibleName('Download 2 episodes'))
    await expect(button).not.toHaveAttribute('aria-disabled')
    await expect(button).not.toHaveAttribute('aria-busy')
    await expect(button).toHaveFocus()
    await user.keyboard('{Enter}')
    await expect(request).toHaveBeenCalledTimes(2)
  },
}
