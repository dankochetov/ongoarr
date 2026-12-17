import { expect, test } from 'bun:test'
import type { MoviePreviewAnswer } from './api'
import {
  applyMovieDownloadResult,
  applyMoviePreviewResult,
  closeMoviePreview,
  openMoviePreview,
  startMovieDownload,
  toggleMovieFile,
} from './movie-preview'

const VIDEO = 'Quiet Orbit 2026 1080p/Quiet Orbit 2026 1080p.mkv'
const SAMPLE = 'Quiet Orbit 2026 1080p/Sample/Quiet Orbit sample.mkv'

const PREVIEW: MoviePreviewAnswer = {
  infoHash: 'd00dfeedd00dfeedd00dfeedd00dfeedd00dfeed',
  releaseName: 'Quiet Orbit 2026 1080p',
  topicUrl: null,
  totalSize: 4050000000,
  files: [
    { name: VIDEO, size: 4000000000, kind: 'video', isExtra: false, isSelected: true },
    { name: SAMPLE, size: 50000000, kind: 'video', isExtra: true, isSelected: false },
  ],
  searchRelease: null,
}

const SECOND_MOVIE = 'Quiet Orbit 2026 1080p/Quiet Orbit Returns 2028 1080p.mkv'

test('the selection of a movie preview starts with the file that the server selected', () => {
  const opened = openMoviePreview(null, 707)
  const state = applyMoviePreviewResult(opened, opened.requestNumber, { answer: PREVIEW })

  expect(state.status).toBe('done')
  expect([...state.selectedNames]).toEqual([VIDEO])
  expect([...toggleMovieFile(state, VIDEO).selectedNames]).toEqual([])
})

test('a check of a second video file clears the check of the first one', () => {
  const opened = openMoviePreview(null, 707)
  const state = applyMoviePreviewResult(opened, opened.requestNumber, { answer: PREVIEW })

  expect([...toggleMovieFile(state, SECOND_MOVIE).selectedNames]).toEqual([SECOND_MOVIE])
})

test('the answer for a closed movie preview is dropped', () => {
  const opened = openMoviePreview(null, 707)
  const closed = closeMoviePreview(opened)

  expect(applyMoviePreviewResult(closed, opened.requestNumber, { answer: PREVIEW })).toBe(closed)
})

test('a late answer of a canceled preview does not replace the preview of the next release', () => {
  const first = openMoviePreview(null, 707)
  const second = openMoviePreview(closeMoviePreview(first), 707)

  const state = applyMoviePreviewResult(second, first.requestNumber, { answer: PREVIEW })

  expect(state).toMatchObject({ isOpen: true, status: 'loading', preview: null })
})

test('a failed download keeps the dialog open with the error, and a started download closes it', () => {
  const opened = openMoviePreview(null, 707)
  const downloading = startMovieDownload(applyMoviePreviewResult(opened, opened.requestNumber, { answer: PREVIEW }))

  const failed = applyMovieDownloadResult(downloading, { errorText: 'qBittorrent did not add the torrent.' })
  const started = applyMovieDownloadResult(downloading, { answer: { jobId: 12, movieId: 707 } })

  expect(failed).toMatchObject({ isOpen: true, isDownloading: false, downloadError: 'qBittorrent did not add the torrent.' })
  expect(started).toMatchObject({ isOpen: false, isDownloading: false })
})
