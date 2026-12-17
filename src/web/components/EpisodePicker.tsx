import './EpisodePicker.css'
import { useEffect, useRef } from 'react'
import type { PreviewAnswer } from '../api'
import type { Season } from '../episode-grid'
import { formatEpisodeLabel, formatSeasonName } from '../formats'
import { getEpisodeName } from '../status-labels'
import { AbsoluteNumberTag } from './AbsoluteNumberTag'
import { Button } from './Button'
import { Dialog } from './Dialog'
import { IconButton } from './IconButton'
import { SmallLabel } from './SmallLabel'
import { StatusSwatch } from './StatusSwatch'
import { getGridMove, useArrowKeyFocus } from './use-arrow-key-focus'

type PickerEpisode = PreviewAnswer['episodes'][number]

const CELL_MOVE = getGridMove((cell) => cell.getBoundingClientRect())

type EpisodePickerProps = {
  isOpen: boolean
  title: string
  /** The file that gets the link. The head then shows the title as a small label above the file name. */
  fileName?: string
  seasons: readonly Season<PickerEpisode>[]
  /** The codes of the episodes that are picked at this moment. */
  currentCodes: readonly string[]
  /** Reports the picked episode, and whether the Shift key was down, which adds the episode to a file. */
  onPick: (episode: PickerEpisode, isAdded: boolean) => void
  onClose: () => void
  // The picker for the link of a file has the hint for the Shift key, and it can remove the link.
} & ({ mode: 'fileLink'; canRemoveLink: boolean; onRemoveLink: () => void } | { mode: 'single' })

export function EpisodePicker(props: EpisodePickerProps) {
  const { isOpen, title, fileName, seasons, currentCodes, onPick, onClose } = props
  const episodes = seasons.flatMap((season) => season.episodes)
  const startEpisode = episodes.find((episode) => currentCodes.includes(episode.code)) ?? episodes[0]
  const startCellRef = useRef<HTMLButtonElement>(null)
  // The arrow keys move between the cells, so the grid is one stop of the Tab key. That stop is the start episode.
  const { getTabIndex, groupProps } = useArrowKeyFocus(
    episodes.map((episode) => episode.code),
    CELL_MOVE,
    { fixedStop: startEpisode?.code },
  )

  useEffect(() => {
    if (isOpen) startCellRef.current?.focus()
  }, [isOpen])

  return (
    <Dialog
      isOpen={isOpen}
      ariaLabel={fileName === undefined ? title : `${title} for ${fileName}`}
      closesOnBackdrop
      onClose={onClose}
      className="episode-picker"
    >
      <div className="episode-picker-head">
        <div className="episode-picker-titles">
          {fileName !== undefined && <SmallLabel text={title} tone="accent" />}
          <h2>{fileName ?? title}</h2>
        </div>
        <IconButton icon="close" ariaLabel="Close" onClick={onClose} />
      </div>
      <div className="episode-picker-body" role="group" aria-label="Episodes" {...groupProps}>
        {seasons.map((season) => (
          <section key={season.seasonNumber}>
            <h3>{formatSeasonName(season.seasonNumber)}</h3>
            <div className="episode-picker-grid">
              {season.episodes.map((episode) => (
                <button
                  key={episode.code}
                  ref={episode === startEpisode ? startCellRef : undefined}
                  type="button"
                  tabIndex={getTabIndex(episode.code)}
                  aria-pressed={currentCodes.includes(episode.code)}
                  aria-label={getEpisodeName(episode)}
                  onClick={(event) => onPick(episode, event.shiftKey)}
                >
                  {formatEpisodeLabel(episode)}
                  <AbsoluteNumberTag absoluteNumber={episode.absoluteNumber} />
                  <StatusSwatch status={episode.status} size="mapper" />
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
      {props.mode === 'fileLink' && (
        <div className="episode-picker-foot">
          <p>A click with Shift adds a second episode to the file.</p>
          {props.canRemoveLink && <Button label="Remove the link" variant="danger" onClick={props.onRemoveLink} />}
        </div>
      )}
    </Dialog>
  )
}
