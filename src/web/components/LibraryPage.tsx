import './LibraryPage.css'
import type { ReactNode } from 'react'
import type { LibraryMoviesPart, LibrarySeriesTile } from '../api'
import { LIBRARY_SORT_LABELS, formatMissingCount, getShownTiles } from '../library'
import type { LibrarySort, LibraryTab, LibraryView } from '../library'
import { getMovieDetailPath, getSeriesDetailPath } from '../../shared/detail-paths'
import { Card } from './Card'
import { EmptyState } from './EmptyState'
import { LibraryTile } from './LibraryTile'
import { LoadFailure } from './LoadFailure'
import { PlaceholderBlock } from './PlaceholderBlock'
import { SectionHeader } from './SectionHeader'

type LibraryPageProps = {
  /** Every series of the library, or nothing before the first answer. */
  tiles: readonly LibrarySeriesTile[] | null
  /** Every movie of Radarr or the error text of its read. Without it the page has no Movies tab. */
  movies?: LibraryMoviesPart
  /** The error text of the last library request when it failed. */
  errorText: string | null
  isRetryBusy: boolean
  view: LibraryView
  getPosterUrl: (seriesId: number) => string
  getMoviePosterUrl: (movieId: number) => string
  onChangeView: (view: LibraryView) => void
  onOpenSeries: (seriesId: number) => void
  onOpenMovie: (movieId: number) => void
  onRetry: () => void
}

const TITLE_ID = 'library-title'
const TAB_NAMES: Record<LibraryTab, string> = { series: 'Series', movies: 'Movies' }
const getTabId = (tab: LibraryTab) => `library-${tab}-tab`

type TileGridProps<Tile> = {
  tiles: readonly Tile[]
  gridName: string
  /** The plural name of the items in lower case, 'series' or 'movies'. */
  itemsName: string
  /** The singular name of one item in lower case, 'series' or 'movie'. */
  itemName: string
  view: LibraryView
  onChangeView: (view: LibraryView) => void
  renderTile: (tile: Tile) => ReactNode
}

function TileGrid<Tile extends { title: string; year: number | null; addedAt: string | null }>(props: TileGridProps<Tile>) {
  const { tiles, view, itemsName } = props
  if (tiles.length === 0) {
    return (
      <Card>
        <EmptyState
          title={`The library has no ${itemsName}`}
          text={`Add a ${props.itemName}. Then it shows here with its poster.`}
        />
      </Card>
    )
  }
  const shownTiles = getShownTiles(tiles, view)
  if (shownTiles.length === 0) {
    return (
      <Card>
        <EmptyState
          title={`No ${props.itemName} matches the filter`}
          text={`No title in the library holds "${view.filter.trim()}".`}
          action={{ label: 'Clear the filter', variant: 'default', onClick: () => props.onChangeView({ ...view, filter: '' }) }}
        />
      </Card>
    )
  }
  return (
    <ul className="library-page-grid" aria-label={props.gridName}>
      {shownTiles.map(props.renderTile)}
    </ul>
  )
}

function SeriesContent(props: LibraryPageProps) {
  const { tiles, errorText } = props
  if (tiles === null && errorText !== null) {
    return <LoadFailure message={errorText} isRetryBusy={props.isRetryBusy} onRetry={props.onRetry} />
  }
  if (tiles === null) return <PlaceholderBlock height={240} count={2} />
  return (
    <TileGrid
      tiles={tiles}
      gridName="Series"
      itemsName="series"
      itemName="series"
      view={props.view}
      onChangeView={props.onChangeView}
      renderTile={(tile) => (
        <LibraryTile
          key={tile.id}
          title={tile.title}
          year={tile.year}
          isFollowed={tile.isFollowed}
          mark={tile.missingCount > 0 ? { text: String(tile.missingCount), name: formatMissingCount(tile.missingCount) } : null}
          href={getSeriesDetailPath(tile.id)}
          posterUrl={props.getPosterUrl(tile.id)}
          onOpen={() => props.onOpenSeries(tile.id)}
        />
      )}
    />
  )
}

function MovieContent(props: LibraryPageProps & { movies: LibraryMoviesPart }) {
  const { movies } = props
  if ('errorText' in movies) {
    return <LoadFailure message={movies.errorText} isRetryBusy={props.isRetryBusy} onRetry={props.onRetry} />
  }
  return (
    <TileGrid
      tiles={movies.tiles}
      gridName="Movies"
      itemsName="movies"
      itemName="movie"
      view={props.view}
      onChangeView={props.onChangeView}
      renderTile={(tile) => (
        <LibraryTile
          key={tile.id}
          title={tile.title}
          year={tile.year}
          isFollowed={tile.isFollowed}
          mark={tile.hasFile ? null : { text: 'No file', name: 'no file' }}
          href={getMovieDetailPath(tile.id)}
          posterUrl={props.getMoviePosterUrl(tile.id)}
          onOpen={() => props.onOpenMovie(tile.id)}
        />
      )}
    />
  )
}

export function LibraryPage(props: LibraryPageProps) {
  const { tiles, movies, view, onChangeView } = props
  const tabs: LibraryTab[] = movies === undefined ? ['series'] : ['series', 'movies']
  // The Movies tab stays chosen while an answer without movies shows.
  const shownTab = tabs.includes(view.tab) ? view.tab : 'series'

  return (
    <section className="library-page" aria-labelledby={TITLE_ID} aria-busy={tiles === null || undefined}>
      <SectionHeader
        title="Library"
        titleId={TITLE_ID}
        aside={
          <div role="tablist" aria-label="Library" className="library-page-tabs">
            {tabs.map((tab) => (
              <button
                key={tab}
                type="button"
                role="tab"
                id={getTabId(tab)}
                aria-selected={tab === shownTab}
                className="library-page-tab"
                onClick={() => onChangeView({ ...view, tab })}
              >
                {TAB_NAMES[tab]}
              </button>
            ))}
          </div>
        }
      />
      <div className="library-page-tools">
        <input
          type="search"
          className="library-page-filter text-field"
          aria-label="Filter by title"
          placeholder="Filter by title"
          autoComplete="off"
          spellCheck={false}
          value={view.filter}
          onChange={(event) => onChangeView({ ...view, filter: event.target.value })}
        />
        <label className="library-page-sort">
          <span>Sort by</span>
          <select
            value={view.sort}
            onChange={(event) => onChangeView({ ...view, sort: event.target.value as LibrarySort })}
          >
            {Object.entries(LIBRARY_SORT_LABELS).map(([sort, label]) => (
              <option key={sort} value={sort}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div role="tabpanel" aria-labelledby={getTabId(shownTab)}>
        {shownTab === 'movies' && movies !== undefined ? <MovieContent {...props} movies={movies} /> : <SeriesContent {...props} />}
      </div>
    </section>
  )
}
