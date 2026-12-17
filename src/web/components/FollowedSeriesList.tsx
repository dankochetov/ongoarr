import './FollowedSeriesList.css'
import { useEffect } from 'react'
import { getCardTitleId, isCellKeyOfSeries } from '../cards'
import type { SeriesCallbacks, SourceCallbacks } from '../cards'
import type { Filter, Jump, SeriesWithState } from '../series-states'
import { formatCheckInterval } from '../check-interval'
import { Card } from './Card'
import { EmptyState } from './EmptyState'
import { FollowedSeriesCard } from './FollowedSeriesCard'
import { PlaceholderBlock } from './PlaceholderBlock'

type FollowedSeriesListProps = {
  /** Every followed series with its state, in the order of the cards. */
  cards: readonly SeriesWithState[]
  filter: Filter
  /** False before the first state answer. */
  isLoaded: boolean
  checkIntervalMinutes: number
  /** The keys of the source rows whose details are open. */
  expandedKeys: ReadonlySet<string>
  busyKeys: ReadonlySet<string>
  /**
   * The ids of the sources whose rows the page has shown, or nothing in the render of the first state answer.
   * A row whose source is missing from the set plays the entry animation.
   */
  shownSourceIds: ReadonlySet<number> | null
  /** The keys of the episode cells whose status changed to 'In Sonarr' and whose landing animation has not ended. */
  importedCellKeys?: ReadonlySet<string>
  onLandingEnd?: (cellKey: string) => void
  /** The last jump to a card, until the highlight of that card ends. */
  jump: Jump | null
  now: Date
  getPosterUrl: (seriesId: number) => string
  onOpenAdd: () => void
  onSelectAllSeries: () => void
  /** The second value is false when no card follows the card of the series. Then the list did not move the focus. */
  onUnfollow: (seriesId: number, hasNextCard: boolean) => void
} & SourceCallbacks &
  Omit<SeriesCallbacks, 'onUnfollow'>

export function FollowedSeriesList(props: FollowedSeriesListProps) {
  const { cards, filter, isLoaded, checkIntervalMinutes, jump, onOpenAdd, onSelectAllSeries, ...cardProps } = props
  const { importedCellKeys, onFlashEnd, onLandingEnd } = cardProps
  const shownCards = cards.filter(({ state }) => filter === 'all' || filter === state)
  const isJumpTargetShown = shownCards.some(({ series }) => series.seriesId === jump?.seriesId)

  /** The card disappears with this action, so the focus goes to the title of the next card first. */
  function unfollow(seriesId: number) {
    const nextCard = shownCards[shownCards.findIndex(({ series }) => series.seriesId === seriesId) + 1]
    if (nextCard !== undefined) document.getElementById(getCardTitleId(nextCard.series.seriesId))?.focus()
    props.onUnfollow(seriesId, nextCard !== undefined)
  }

  // A card that is not in the list cannot report the end of its highlight or of the landing of a cell,
  // so the list ends both.
  useEffect(() => {
    if (jump !== null && !isJumpTargetShown) onFlashEnd()
    for (const cellKey of importedCellKeys ?? []) {
      if (!shownCards.some(({ series }) => isCellKeyOfSeries(cellKey, series.seriesId))) onLandingEnd?.(cellKey)
    }
  })

  if (!isLoaded) return <PlaceholderBlock height={168} count={3} />
  if (cards.length === 0) {
    const howToAdd = 'Add a series to follow its new episodes.'
    const interval = formatCheckInterval(checkIntervalMinutes)
    return (
      <Card>
        <EmptyState
          title="No followed series yet"
          text={`${howToAdd} The service checks every source ${interval}.`}
          action={{ label: 'Add a series', variant: 'primary', onClick: onOpenAdd }}
        />
      </Card>
    )
  }
  if (shownCards.length === 0) {
    return (
      <Card>
        <EmptyState
          title="Nothing here"
          text="No followed series matches this filter."
          action={{ label: 'Show all series', variant: 'default', onClick: onSelectAllSeries }}
        />
      </Card>
    )
  }
  return (
    <div className="followed-series-list">
      {shownCards.map(({ series, downloadingJobs, failedJobs }) => (
        <FollowedSeriesCard
          key={series.seriesId}
          series={series}
          downloadingJobs={downloadingJobs}
          failedJobs={failedJobs}
          jumpCount={series.seriesId === jump?.seriesId ? jump.count : null}
          {...cardProps}
          onUnfollow={unfollow}
        />
      ))}
    </div>
  )
}
