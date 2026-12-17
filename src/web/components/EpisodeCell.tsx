import './EpisodeCell.css'
import './status-looks.css'
import type { EpisodeStatus } from '../api'
import type { TooltipTargetProps } from './Tooltip'
import { WatchedCheck } from './WatchedCheck'

type EpisodeCellProps = {
  number: number
  status: EpisodeStatus
  /** A user watched the episode. Only a watched episode shows the checkmark. */
  isWatched?: boolean
  /** The status changed to 'In Sonarr', and the landing animation of the cell has not ended. */
  isJustImported?: boolean
  onLandingEnd?: () => void
  tooltipTitle: string
  tooltipBody: string
  /** The props from the tooltip group of the cell. The group draws the tooltip. */
  tooltipTargetProps: TooltipTargetProps
  /** A strip is one stop in the tab order, so only one of its cells takes the Tab key. */
  tabIndex?: 0 | -1
}

/** The only action of a cell is its tooltip. Its accessible name has the text of the tooltip. */
export function EpisodeCell(props: EpisodeCellProps) {
  const { number, status, isWatched, isJustImported = false, tooltipTitle, tooltipBody, tooltipTargetProps, tabIndex } = props
  return (
    <button
      type="button"
      className="episode-cell status-look"
      data-status={status}
      data-just-imported={isJustImported || undefined}
      aria-label={`${tooltipTitle}, ${tooltipBody}`}
      tabIndex={tabIndex}
      onAnimationEnd={(event) => {
        if (event.animationName === 'episode-cell-land') props.onLandingEnd?.()
      }}
      {...tooltipTargetProps}
    >
      {String(number).padStart(2, '0')}
      {isWatched && <WatchedCheck />}
    </button>
  )
}
