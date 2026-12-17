import './MoviePreviewDialog.css'
import { useId } from 'react'
import { getDownloadSize } from '../../shared/selection'
import { getLastPathPart } from '../../shared/versions'
import type { MoviePreviewFile } from '../api'
import { formatSize } from '../formats'
import type { MoviePreviewState } from '../movie-preview'
import { Banner } from './Banner'
import { Button } from './Button'
import { Dialog } from './Dialog'
import { IconButton } from './IconButton'
import { PlaceholderBlock } from './PlaceholderBlock'
import { SmallLabel } from './SmallLabel'

type MoviePreviewDialogProps = {
  state: MoviePreviewState
  /** The keys of the long texts that are shown in full. */
  expandedKeys: ReadonlySet<string>
  onToggleDetails: (key: string) => void
  onToggleFile: (name: string) => void
  onConfirm: () => void
  onClose: () => void
}

const PREVIEW_ERROR_KEY = 'movie-preview-error'
const DOWNLOAD_ERROR_KEY = 'movie-preview-download-error'

/** The note of a file that is not a video. Only a selected video downloads, with its own sidecar files. */
function getFileNote(file: MoviePreviewFile): string {
  if (file.kind === 'sidecar') return `Downloads with ${getLastPathPart(file.videoName)}.`
  if (file.kind === 'shared') return 'Downloads with the selected video.'
  return 'Does not download.'
}

function FileList({ state, onToggleFile }: Pick<MoviePreviewDialogProps, 'state' | 'onToggleFile'>) {
  const files = state.preview?.files ?? []
  return (
    <ul className="movie-preview-files" aria-label="Files">
      {files.map((file) => (
        <li key={file.name} className="movie-preview-file" data-kind={file.kind}>
          {file.kind === 'video' ? (
            <label className="movie-preview-video">
              <input
                type="checkbox"
                checked={state.selectedNames.has(file.name)}
                disabled={state.isDownloading || file.isExtra}
                onChange={() => onToggleFile(file.name)}
              />
              <span className="movie-preview-name">{file.name}</span>
              {file.isExtra && <SmallLabel text="Extra" tone="muted" />}
            </label>
          ) : (
            <span className="movie-preview-other">
              <span className="movie-preview-name">{file.name}</span>
              <span className="help-text">{getFileNote(file)}</span>
            </span>
          )}
          <span className="help-text movie-preview-size">{formatSize(file.size)}</span>
        </li>
      ))}
    </ul>
  )
}

/** The files of a movie torrent with a tick for each video, and the confirm of the download. An extra cannot be selected. */
export function MoviePreviewDialog(props: MoviePreviewDialogProps) {
  const { state, expandedKeys, onToggleDetails } = props
  const titleId = useId()
  const { preview } = state
  const downloadSize = preview === null ? 0 : getDownloadSize(preview.files, state.selectedNames)

  let body
  if (state.status === 'loading') {
    body = (
      <>
        <p role="status">The service is getting the torrent. This can take a minute.</p>
        <PlaceholderBlock height={40} count={3} />
      </>
    )
  } else if (state.status === 'failed') {
    body = (
      <Banner
        tone="bad"
        icon="alert"
        role="alert"
        title="The preview did not load"
        message={state.errorText ?? ''}
        isExpanded={expandedKeys.has(PREVIEW_ERROR_KEY)}
        onToggle={() => onToggleDetails(PREVIEW_ERROR_KEY)}
      />
    )
  } else {
    body = (
      <>
        <p className="help-text">Select the one video file of the movie. Its subtitle and audio files download with it.</p>
        <FileList state={state} onToggleFile={props.onToggleFile} />
        {state.downloadError !== null && (
          <Banner
            tone="bad"
            icon="alert"
            role="alert"
            title="The download did not start"
            message={state.downloadError}
            isExpanded={expandedKeys.has(DOWNLOAD_ERROR_KEY)}
            onToggle={() => onToggleDetails(DOWNLOAD_ERROR_KEY)}
          />
        )}
      </>
    )
  }

  return (
    <Dialog
      isOpen={state.isOpen}
      ariaLabelledBy={titleId}
      closesOnBackdrop={false}
      className="add-modal movie-preview"
      onClose={props.onClose}
    >
      <div className="add-modal-head">
        <div className="add-modal-titles">
          <SmallLabel text="Preview the movie release" tone="muted" />
          <h2 id={titleId}>{preview?.releaseName ?? 'Movie release'}</h2>
        </div>
        <IconButton icon="close" ariaLabel="Close" isDisabled={state.isDownloading} onClick={props.onClose} />
      </div>
      <div className="add-modal-body">{body}</div>
      <div className="add-modal-foot">
        {state.status === 'done' && (
          <span className="help-text movie-preview-total">
            {state.selectedNames.size === 0 ? 'No file is selected.' : `Download size: ${formatSize(downloadSize)}`}
          </span>
        )}
        <Button label="Cancel" variant="quiet" isDisabled={state.isDownloading} onClick={props.onClose} />
        <Button
          label="Download"
          variant="primary"
          isDisabled={state.status !== 'done' || state.selectedNames.size === 0}
          isBusy={state.isDownloading}
          onClick={props.onConfirm}
        />
      </div>
    </Dialog>
  )
}
