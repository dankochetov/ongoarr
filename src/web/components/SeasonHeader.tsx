import './column-rows.css'
import './SeasonHeader.css'
import { formatEpisodeCount, formatSeasonName } from '../formats'
import { LINE_COVER_ATTRIBUTES, LINE_PORT_ATTRIBUTES, getLineRowAttributes } from '../link-lines'
import type { ArmedPort } from '../mapper-files'
import { Icon } from './Icon'

type SeasonHeaderProps = {
  seasonNumber: number
  episodeCount: number
  missingCount: number
  /** The number of the missing episodes that a selected file is linked to. */
  coveredCount: number
  isExpanded: boolean
  /** The kind of the armed row of the file tree. The name of the header is then the action of a press. */
  armedKind?: ArmedPort['kind']
  /** True while a drag is over the header. It is the only row that shows a highlight during a drag. */
  isDropTarget?: boolean
  /** The episodes column is one stop of the Tab key, and one of its rows is that stop. */
  tabIndex?: 0 | -1
  isDisabled?: boolean
  onPress: () => void
}

/** One file on a season header is always mapped by its number. The files of a folder decide their method. */
function getArmedName(armedKind: ArmedPort['kind'], seasonNumber: number): string {
  const season = formatSeasonName(seasonNumber)
  return armedKind === 'file' ? `Link the file to ${season} by its number` : `Map the videos of the folder to ${season}`
}

export function SeasonHeader(props: SeasonHeaderProps) {
  const { seasonNumber, episodeCount, missingCount, coveredCount, isExpanded, armedKind, tabIndex, onPress } = props
  const { isDropTarget } = props
  return (
    <div className="season-header-place" {...LINE_COVER_ATTRIBUTES}>
      <button
        type="button"
        className="column-row season-header"
        aria-label={armedKind && getArmedName(armedKind, seasonNumber)}
        aria-expanded={isExpanded}
        tabIndex={tabIndex}
        disabled={props.isDisabled}
        data-drop-target={isDropTarget || undefined}
        {...getLineRowAttributes({ kind: 'season', id: seasonNumber })}
        onClick={onPress}
      >
        <span className="column-row-port" {...LINE_PORT_ATTRIBUTES} aria-hidden="true" />
        <Icon name="chevron" size="small" />
        <span className="season-header-title">{formatSeasonName(seasonNumber)}</span>
        <span className="season-header-meta">
          {formatEpisodeCount(episodeCount)}
          {missingCount > 0 && `, ${coveredCount} of ${missingCount} missing covered`}
        </span>
      </button>
    </div>
  )
}
