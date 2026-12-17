import type { MovieDownloadAnswer, MoviePreviewAnswer } from './api'
import type { ToastContent } from './components/Toast'
import type { RequestResult } from './request-errors'

/** The preview of a movie release. A closed dialog keeps its content for the time of its exit animation. */
export type MoviePreviewState = {
  isOpen: boolean
  movieId: number
  /** Rises with every preview, so that the answer of an older preview is dropped. */
  requestNumber: number
  status: 'loading' | 'done' | 'failed'
  preview: MoviePreviewAnswer | null
  /** The full path of the selected video file. A movie download holds one video file. */
  selectedNames: ReadonlySet<string>
  errorText: string | null
  isDownloading: boolean
  downloadError: string | null
}

/** The preview before it gives only its request number, so that the new preview gets the next number. */
export function openMoviePreview(current: MoviePreviewState | null, movieId: number): MoviePreviewState {
  return {
    isOpen: true,
    movieId,
    requestNumber: (current?.requestNumber ?? 0) + 1,
    status: 'loading',
    preview: null,
    selectedNames: new Set(),
    errorText: null,
    isDownloading: false,
    downloadError: null,
  }
}

/**
 * The answer of an older preview and the answer for a closed dialog are dropped. The selection starts with the
 * file that the server selected.
 */
export function applyMoviePreviewResult(
  state: MoviePreviewState,
  requestNumber: number,
  result: RequestResult<MoviePreviewAnswer>,
): MoviePreviewState {
  if (!state.isOpen || requestNumber !== state.requestNumber) return state
  if ('errorText' in result) return { ...state, status: 'failed', errorText: result.errorText }
  const preview = result.answer
  const selectedNames = new Set(preview.files.filter((file) => file.isSelected).map((file) => file.name))
  return { ...state, status: 'done', preview, selectedNames }
}

/** A check of one video file clears the check of the other video file. */
export function toggleMovieFile(state: MoviePreviewState, name: string): MoviePreviewState {
  return { ...state, selectedNames: new Set(state.selectedNames.has(name) ? [] : [name]) }
}

export function startMovieDownload(state: MoviePreviewState): MoviePreviewState {
  return { ...state, isDownloading: true, downloadError: null }
}

/** A started download closes the dialog. A failed download keeps the dialog open with the error. */
export function applyMovieDownloadResult(
  state: MoviePreviewState,
  result: RequestResult<MovieDownloadAnswer>,
): MoviePreviewState {
  if ('errorText' in result) return { ...state, isDownloading: false, downloadError: result.errorText }
  return { ...state, isOpen: false, isDownloading: false }
}

export function closeMoviePreview(state: MoviePreviewState): MoviePreviewState {
  return { ...state, isOpen: false }
}

export function buildMovieDownloadToast(releaseName: string): ToastContent {
  return {
    message: `The download of ${releaseName} started. Radarr gets the movie when the download ends.`,
    tone: 'good',
    icon: 'download',
  }
}
