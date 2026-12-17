import './Button.css'
import './EpisodePickerButton.css'
import { AbsoluteNumberTag } from './AbsoluteNumberTag'

type EpisodePickerButtonProps = {
  /** The picked episode, or nothing. The button of a file row gets none, because the code field carries the code. */
  episode: { code: string; absoluteNumber: number | null } | null
  ariaLabel: string
  isDisabled?: boolean
  tabIndex?: 0 | -1
  onOpen: () => void
}

export function EpisodePickerButton(props: EpisodePickerButtonProps) {
  const { episode, ariaLabel, isDisabled = false, tabIndex, onOpen } = props
  return (
    <button
      type="button"
      className="button episode-picker-button"
      aria-label={ariaLabel}
      aria-haspopup="dialog"
      disabled={isDisabled}
      tabIndex={tabIndex}
      onClick={onOpen}
    >
      {episode === null ? (
        'Choose'
      ) : (
        <>
          {episode.code}
          <AbsoluteNumberTag absoluteNumber={episode.absoluteNumber} />
        </>
      )}
    </button>
  )
}
