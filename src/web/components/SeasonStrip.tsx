import './SeasonStrip.css'
import { Fragment } from 'react'
import type { EpisodeStatus } from '../api'
import { formatSeasonLabel } from '../formats'
import { Button } from './Button'
import { EpisodeCell } from './EpisodeCell'
import { Tooltip, useTooltip } from './Tooltip'
import { getKeyStepMove, useArrowKeyFocus } from './use-arrow-key-focus'

type StripCell = {
  number: number
  status: EpisodeStatus
  isWatched?: boolean
  /** The status changed to 'In Sonarr', and the landing animation of the cell has not ended. */
  isJustImported?: boolean
  tooltipTitle: string
  tooltipBody: string
}

type SeasonStripProps = {
  seasonNumber: number
  episodes: readonly StripCell[]
  /** The index of the cell that the mark stands before, or nothing for a strip without a mark. */
  markIndex: number | null
  haveCount: number
  missingCount: number
  /** The label of the row of cells for assistive technology. */
  summary: string
  onFindMissing: () => void
  /** Gets the number of the episode whose cell ended its landing animation. */
  onLandingEnd?: (episodeNumber: number) => void
}

/** The index of the cell that a key moves the focus to. An index outside the strip moves nothing. */
const KEY_MOVE = getKeyStepMove({
  ArrowLeft: (index) => index - 1,
  ArrowRight: (index) => index + 1,
  Home: () => 0,
  End: (_index, lastIndex) => lastIndex,
})

export function SeasonStrip(props: SeasonStripProps) {
  const { seasonNumber, episodes, markIndex, haveCount, missingCount, summary, onFindMissing } = props
  const { openKey, anchorRect, getTargetProps, tooltipPointerProps } = useTooltip<number>()
  const openEpisode = episodes.find((episode) => episode.number === openKey)
  const episodeNumbers = episodes.map((episode) => episode.number)
  const { getTabIndex, groupProps } = useArrowKeyFocus(episodeNumbers, KEY_MOVE)

  return (
    <div className="season-strip">
      <span className="season-strip-label" aria-hidden="true">
        {formatSeasonLabel(seasonNumber)}
      </span>
      <div className="season-strip-cells" role="group" aria-label={summary} {...groupProps}>
        {episodes.map((episode, index) => (
          <Fragment key={episode.number}>
            {index === markIndex && <span className="season-strip-mark" aria-hidden="true" />}
            <EpisodeCell
              {...episode}
              tabIndex={getTabIndex(episode.number)}
              tooltipTargetProps={getTargetProps(episode.number)}
              onLandingEnd={() => props.onLandingEnd?.(episode.number)}
            />
          </Fragment>
        ))}
      </div>
      <div className="season-strip-side">
        {/* The summary of the row of cells holds the same numbers. */}
        <span className="season-strip-count" aria-hidden="true">
          {haveCount}/{episodes.length}
        </span>
        {missingCount > 0 && (
          <Button label={`Find ${missingCount} missing`} icon="search" size={32} onClick={onFindMissing} />
        )}
      </div>
      <Tooltip
        title={openEpisode?.tooltipTitle ?? ''}
        body={openEpisode?.tooltipBody ?? ''}
        anchorRect={openEpisode === undefined ? null : anchorRect}
        pointerProps={tooltipPointerProps}
      />
    </div>
  )
}
