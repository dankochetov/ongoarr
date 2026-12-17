import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fn, waitFor, within } from 'storybook/test'
import type { MovieDownloadAnswer, MovieDownloadRequest, MoviePreviewAnswer } from '../api'
import {
  applyMovieDownloadResult,
  applyMoviePreviewResult,
  closeMoviePreview,
  openMoviePreview,
  startMovieDownload,
  toggleMovieFile,
} from '../movie-preview'
import type { RequestResult } from '../request-errors'
import { findOpenDialog, getRealUser, getUser } from '../stories/assertions'
import { MoviePreviewDialog } from './MoviePreviewDialog'

const FOLDER = 'Quiet Orbit 2026 1080p'
const VIDEO = `${FOLDER}/Quiet Orbit 2026 1080p.mkv`
const SUBTITLES = `${FOLDER}/Quiet Orbit 2026 1080p.rus.srt`
const SAMPLE = `${FOLDER}/Sample/Quiet Orbit sample.mkv`
const INFO_HASH = 'd00dfeedd00dfeedd00dfeedd00dfeedd00dfeed'

const PREVIEW: MoviePreviewAnswer = {
  infoHash: INFO_HASH,
  releaseName: FOLDER,
  topicUrl: null,
  totalSize: 4050080000,
  files: [
    { name: VIDEO, size: 4000000000, kind: 'video', isExtra: false, isSelected: true },
    { name: SUBTITLES, size: 80000, kind: 'sidecar', videoName: VIDEO, isExtra: false, isSelected: false },
    { name: SAMPLE, size: 50000000, kind: 'video', isExtra: true, isSelected: false },
  ],
  searchRelease: null,
}

const TWO_MOVIES: MoviePreviewAnswer = {
  ...PREVIEW,
  releaseName: 'Quiet Orbit Duology',
  files: [
    { name: 'Quiet Orbit Duology/Quiet Orbit (2026).mkv', size: 4000000000, kind: 'video', isExtra: false, isSelected: false },
    {
      name: 'Quiet Orbit Duology/Quiet Orbit Returns (2028).mkv',
      size: 4000000000,
      kind: 'video',
      isExtra: false,
      isSelected: false,
    },
  ],
}

type MoviePreviewStoryProps = {
  previewResult: RequestResult<MoviePreviewAnswer>
  downloadResult: RequestResult<MovieDownloadAnswer>
  onDownload: (json: MovieDownloadRequest) => void
  onClose: () => void
}

/** Holds the dialog like the root component of the page. The preview and the download answer at once. */
function MoviePreviewStory(props: MoviePreviewStoryProps) {
  const [state, setState] = useState(() => {
    const opened = openMoviePreview(null, 707)
    return applyMoviePreviewResult(opened, opened.requestNumber, props.previewResult)
  })
  const [expandedKeys, setExpandedKeys] = useState<ReadonlySet<string>>(() => new Set())
  return (
    <MoviePreviewDialog
      state={state}
      expandedKeys={expandedKeys}
      onToggleDetails={(key) => setExpandedKeys((keys) => new Set([...keys, key]))}
      onToggleFile={(name) => setState((current) => toggleMovieFile(current, name))}
      onConfirm={() => {
        const downloading = startMovieDownload(state)
        props.onDownload({ movieId: 707, infoHash: INFO_HASH, paths: [...downloading.selectedNames] })
        setState(applyMovieDownloadResult(downloading, props.downloadResult))
      }}
      onClose={() => {
        props.onClose()
        setState(closeMoviePreview)
      }}
    />
  )
}

const meta = {
  title: 'Screens/MoviePreviewDialog',
  component: MoviePreviewStory,
  args: {
    previewResult: { answer: PREVIEW },
    downloadResult: { answer: { jobId: 12, movieId: 707 } },
    onDownload: fn(),
    onClose: fn(),
  },
  parameters: { layout: 'fullscreen' },
  beforeEach: async () => {
    await (await getRealUser())?.unhover(document.body)
  },
  globals: { viewport: { value: 'width1440', isRotated: false } },
} satisfies Meta<typeof MoviePreviewStory>

export default meta
type Story = StoryObj<typeof meta>

export const TheMovieFileIsSelectedAndTheConfirmDownloadsIt: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const dialog = await findOpenDialog(canvas, FOLDER)
    const files = within(within(dialog).getByRole('list', { name: 'Files' }))
    await expect(files.getByRole('checkbox', { name: VIDEO })).toBeChecked()
    await expect(files.getByRole('checkbox', { name: `${SAMPLE} Extra` })).not.toBeChecked()
    await expect(files.getByRole('checkbox', { name: `${SAMPLE} Extra` })).toBeDisabled()
    // A subtitle file has no tick of its own. It downloads with its video.
    await expect(files.getByText('Downloads with Quiet Orbit 2026 1080p.mkv.')).toBeVisible()
    await expect(within(dialog).getByText('Download size: 4.0 GB')).toBeVisible()

    await user.click(within(dialog).getByRole('button', { name: 'Download' }))

    await expect(args.onDownload).toHaveBeenCalledWith({ movieId: 707, infoHash: INFO_HASH, paths: [VIDEO] })
    await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull())
  },
}

export const TwoMoviesInOneTorrentSelectNothingAndTheOwnerPicksOne: Story = {
  args: { previewResult: { answer: TWO_MOVIES } },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const dialog = await findOpenDialog(canvas, 'Quiet Orbit Duology')
    const download = within(dialog).getByRole('button', { name: 'Download' })
    await expect(within(dialog).getByText('No file is selected.')).toBeVisible()
    await expect(download).toBeDisabled()

    const first = within(dialog).getByRole('checkbox', { name: 'Quiet Orbit Duology/Quiet Orbit (2026).mkv' })
    await user.click(first)
    await user.click(within(dialog).getByRole('checkbox', { name: 'Quiet Orbit Duology/Quiet Orbit Returns (2028).mkv' }))
    // A download holds one movie, so the check of the second movie clears the first one.
    await expect(first).not.toBeChecked()
    await user.click(download)

    await expect(args.onDownload).toHaveBeenCalledWith({
      movieId: 707,
      infoHash: INFO_HASH,
      paths: ['Quiet Orbit Duology/Quiet Orbit Returns (2028).mkv'],
    })
  },
}

export const AFailedDownloadKeepsTheDialogOpenWithTheError: Story = {
  args: { downloadResult: { errorText: 'qBittorrent did not add the torrent. Check the qBittorrent log.' } },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const dialog = await findOpenDialog(canvas, FOLDER)

    await user.click(within(dialog).getByRole('button', { name: 'Download' }))

    const alert = await within(dialog).findByRole('alert')
    await expect(within(alert).getByText('The download did not start')).toBeVisible()
    await expect(dialog.open).toBe(true)
    await expect(args.onClose).not.toHaveBeenCalled()
  },
}

export const AFailedPreviewShowsItsError: Story = {
  args: { previewResult: { errorText: 'The service no longer holds this search result. Search again, then preview a release.' } },
  play: async ({ canvas }) => {
    const dialog = await findOpenDialog(canvas, 'Movie release')

    await expect(within(dialog).getByText('The preview did not load')).toBeVisible()
    await expect(within(dialog).getByRole('button', { name: 'Download' })).toBeDisabled()
  },
}
