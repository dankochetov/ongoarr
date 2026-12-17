import './EpisodesColumn.css'
import { useId } from 'react'
import { formatSingleCode } from '../../shared/episodes'
import { getPressAction } from '../episode-rows'
import type { ColumnSeason } from '../episode-rows'
import { getLineListAttributes, getLineRowKey } from '../link-lines'
import type { MapperAction } from '../mapper-actions'
import type { ArmedPort, PressTarget } from '../mapper-files'
import { EmptyState } from './EmptyState'
import { EpisodeRow } from './EpisodeRow'
import { SeasonHeader } from './SeasonHeader'
import { getKeyStepMove, useArrowKeyFocus } from './use-arrow-key-focus'

/** The index of the row that a key moves the focus to. An index outside the list moves nothing. */
const KEY_MOVE = getKeyStepMove({
  ArrowDown: (index) => index + 1,
  ArrowUp: (index) => index - 1,
})

type EpisodesColumnProps = {
  seriesTitle: string
  /** The seasons in series order with the specials last, with the links and the ticks of the moment. */
  seasons: readonly ColumnSeason[]
  collapsedSeasons: ReadonlySet<number>
  /** The code of the episode that the owner highlighted with a press, or nothing. */
  highlightedCode: string | null
  /** The armed row of the file tree, or nothing. A press on a row of the column then acts on that row. */
  armedPort: ArmedPort | null
  /** The row under the pointer during a drag, or nothing. It is the only row that shows a highlight then. */
  dropTarget?: PressTarget | null
  /** Disables every row of the column. */
  isDisabled?: boolean
  /** Reports the action of a press on a season header and of a press on an episode row. */
  onAction: (action: MapperAction) => void
}

export function EpisodesColumn(props: EpisodesColumnProps) {
  const { seriesTitle, seasons, collapsedSeasons, highlightedCode, armedPort, dropTarget, isDisabled, onAction } = props
  const headId = useId()
  const getSeasonKey = (seasonNumber: number) => getLineRowKey({ kind: 'season', id: seasonNumber })
  const getEpisodeKey = (code: string) => getLineRowKey({ kind: 'episode', id: code })
  const rowKeys = seasons.flatMap(({ seasonNumber, episodes }) => [
    getSeasonKey(seasonNumber),
    ...(collapsedSeasons.has(seasonNumber) ? [] : episodes.map((episode) => getEpisodeKey(episode.code))),
  ])
  const { getTabIndex, groupProps } = useArrowKeyFocus(rowKeys, KEY_MOVE)
  const dropCode = dropTarget?.kind === 'episode' ? formatSingleCode(dropTarget.episode) : null
  const press = (target: PressTarget, isShiftHeld: boolean) => onAction(getPressAction(armedPort, target, isShiftHeld))

  return (
    <section className="episodes-column" aria-labelledby={headId}>
      <h3 className="episodes-column-head">
        <span id={headId}>Sonarr</span>
        <span className="episodes-column-series">{seriesTitle}</span>
      </h3>
      {seasons.length === 0 && <EmptyState size="small" text="Sonarr has no episodes for this series." />}
      {seasons.length > 0 && (
        <div
          className="episodes-column-list"
          role="group"
          aria-label="Episodes"
          {...getLineListAttributes('episodes')}
          data-armed={armedPort !== null || undefined}
          {...groupProps}
        >
          {seasons.map(({ seasonNumber, episodes, missingCount, coveredCount }) => (
            <div key={seasonNumber} className="episodes-column-season">
              <SeasonHeader
                seasonNumber={seasonNumber}
                episodeCount={episodes.length}
                missingCount={missingCount}
                coveredCount={coveredCount}
                isExpanded={!collapsedSeasons.has(seasonNumber)}
                armedKind={armedPort?.kind}
                isDropTarget={dropTarget?.kind === 'season' && dropTarget.seasonNumber === seasonNumber}
                tabIndex={getTabIndex(getSeasonKey(seasonNumber))}
                isDisabled={isDisabled}
                onPress={() => press({ kind: 'season', seasonNumber }, false)}
              />
              {!collapsedSeasons.has(seasonNumber) &&
                episodes.map((episode) => (
                  <EpisodeRow
                    key={episode.code}
                    episode={episode}
                    isHighlighted={episode.code === highlightedCode}
                    armedKind={armedPort?.kind}
                    isDropTarget={episode.code === dropCode}
                    tabIndex={getTabIndex(getEpisodeKey(episode.code))}
                    isDisabled={isDisabled}
                    onPress={(isShiftHeld) => {
                      const { episodeNumber } = episode
                      press({ kind: 'episode', episode: { seasonNumber, episodeNumber } }, isShiftHeld)
                    }}
                  />
                ))}
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
