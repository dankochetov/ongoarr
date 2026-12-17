import './LibraryItemCard.css'
import './LibrarySeriesCard.css'
import { useState } from 'react'
import type { SeriesDetail } from '../api'
import { getStripView } from '../cards'
import { Card } from './Card'
import { EmptyState } from './EmptyState'
import { Menu } from './Menu'
import { SeasonStrip } from './SeasonStrip'
import { SeasonSwitches } from './SeasonSwitches'

type LibrarySeriesCardProps = {
  /** A series that is not followed. It has no sources, no candidates and no hint. */
  series: SeriesDetail
  now: Date
  isFollowBusy: boolean
  isMonitorBusy: boolean
  onFindMissing: (seasonNumber: number) => void
  onFindRelease: () => void
  onFollow: () => void
  onMonitorSeason: (seasonNumber: number, isMonitored: boolean) => void
}

const TITLE_ID = 'library-series-card-title'

export function LibrarySeriesCard(props: LibrarySeriesCardProps) {
  const { series, now } = props
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  return (
    <article className="library-item-card" aria-labelledby={TITLE_ID}>
      <Card>
        <div className="library-item-card-content">
          <div className="library-item-card-head">
            <div>
              <h3 id={TITLE_ID}>Seasons</h3>
              <p className="help-text">
                The service does not follow this series. Each download starts from a release search.
              </p>
            </div>
            <Menu
              triggerLabel={`More actions for ${series.title}`}
              items={[
                ...(series.strips.length === 0
                  ? []
                  : [{ kind: 'button', label: 'Find a release', icon: 'search', onSelect: props.onFindRelease } as const]),
                { kind: 'button', label: 'Follow', icon: 'plus', isBusy: props.isFollowBusy, onSelect: props.onFollow },
              ]}
              isOpen={isMenuOpen}
              onOpenChange={setIsMenuOpen}
            />
          </div>
          {series.strips.length === 0 ? (
            <EmptyState size="small" text="Sonarr lists no season of this series." />
          ) : (
            <div className="library-series-card-strips">
              {series.strips.map(({ seasonNumber, episodes }) => (
                <SeasonStrip
                  key={seasonNumber}
                  {...getStripView(seasonNumber, episodes, now)}
                  onFindMissing={() => props.onFindMissing(seasonNumber)}
                />
              ))}
            </div>
          )}
          <SeasonSwitches strips={series.strips} isDisabled={props.isMonitorBusy} onChange={props.onMonitorSeason} />
        </div>
      </Card>
    </article>
  )
}
