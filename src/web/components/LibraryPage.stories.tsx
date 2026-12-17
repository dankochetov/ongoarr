import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fn, within } from 'storybook/test'
import type { LibraryMoviesPart, LibrarySeriesTile, MovieDetail, SeriesDetail } from '../api'
import { getMovieDetailItem, getSeriesDetailItem } from '../library'
import type { LibraryView } from '../library'
import { getUser } from '../stories/assertions'
import { POSTER_URL } from '../stories/posters'
import { FIXTURE_NOW, atLocalTime, createStripEpisode } from '../stories/state-fixture'
import { LIBRARY_PATH, getMovieDetailPath, getSeriesDetailPath } from '../../shared/detail-paths'
import { useRoute } from '../route'
import { DetailPage } from './DetailPage'
import { LibraryMovieCard } from './LibraryMovieCard'
import { LibraryPage } from './LibraryPage'
import { LibrarySeriesCard } from './LibrarySeriesCard'
import { PageLink } from './PageLink'

const TILES: LibrarySeriesTile[] = [
  { id: 101, title: 'Moonlit Harbor', year: 2024, addedAt: '2026-01-10T12:00:00Z', isFollowed: true, missingCount: 1 },
  { id: 202, title: 'Paper Lanterns', year: 2021, addedAt: '2025-03-01T10:00:00Z', isFollowed: false, missingCount: 3 },
  { id: 203, title: 'Salt Meadow', year: 2019, addedAt: '2026-05-02T08:00:00Z', isFollowed: false, missingCount: 0 },
  { id: 204, title: 'Glass Orchard', year: null, addedAt: null, isFollowed: false, missingCount: 0 },
  { id: 205, title: 'Tin Lighthouse', year: 2023, addedAt: '2024-11-20T08:00:00Z', isFollowed: false, missingCount: 12 },
]

function createDetail(tile: LibrarySeriesTile): SeriesDetail {
  return {
    id: tile.id,
    title: tile.title,
    year: tile.year,
    status: 'ended',
    overview: 'A lantern maker keeps a small town lit through one long winter.',
    strips: [
      {
        seasonNumber: 1,
        isMonitored: true,
        episodes: [1, 2, 3].map((number) =>
          createStripEpisode(number, number === 3 ? 'missing' : 'have', atLocalTime(2025, 1, number * 7, 18)),
        ),
      },
      { seasonNumber: 2, isMonitored: false, episodes: [createStripEpisode(1, 'unmonitored', atLocalTime(2025, 6, 1))] },
    ],
  }
}

const MOVIES: LibraryMoviesPart = {
  tiles: [
    { id: 707, title: 'Quiet Orbit', year: 2026, addedAt: '2026-01-10T12:00:00Z', isFollowed: true, hasFile: true },
    { id: 808, title: 'Amber Signal', year: 2027, addedAt: null, isFollowed: false, hasFile: false },
  ],
}

const AMBER_SIGNAL: MovieDetail = {
  id: 808,
  title: 'Amber Signal',
  year: 2027,
  status: 'announced',
  overview: 'A radio operator hears a signal from a lighthouse that closed years ago.',
  digitalRelease: null,
  file: null,
}

type LibraryScreenProps = {
  tiles: LibrarySeriesTile[] | null
  movies?: LibraryMoviesPart
  errorText: string | null
  onFollow: (seriesId: number) => void
  onFollowMovie: (movieId: number) => void
}

/**
 * Holds the view like the root component of the page, and follows the address of the window with the same route
 * hook. On the main page it shows one link to a detail page.
 */
function LibraryScreen({ tiles, movies, errorText, onFollow, onFollowMovie }: LibraryScreenProps) {
  const { route, navigate, goBack } = useRoute()
  const [view, setView] = useState<LibraryView>({ tab: 'series', sort: 'title', filter: '' })
  if (route.page === 'movieDetail' && route.movieId === AMBER_SIGNAL.id) {
    return (
      <DetailPage
        item={getMovieDetailItem(AMBER_SIGNAL)}
        kindName="Movie"
        errorText={null}
        isRetryBusy={false}
        posterUrl={POSTER_URL}
        backdropUrl={POSTER_URL}
        onBack={() => goBack(LIBRARY_PATH)}
        onRetry={() => {}}
      >
        <LibraryMovieCard
          movie={AMBER_SIGNAL}
          isFollowBusy={false}
          onFindRelease={() => {}}
          onFollow={() => onFollowMovie(AMBER_SIGNAL.id)}
        />
      </DetailPage>
    )
  }
  if (route.page === 'onAir') {
    return (
      <PageLink href={getSeriesDetailPath(202)} onOpen={() => navigate(getSeriesDetailPath(202))}>
        Paper Lanterns
      </PageLink>
    )
  }
  const openTile = route.page === 'seriesDetail' ? TILES.find((tile) => tile.id === route.seriesId) : undefined
  if (openTile !== undefined) {
    const series = createDetail(openTile)
    return (
      <DetailPage
        item={getSeriesDetailItem(series)}
        kindName="Series"
        errorText={null}
        isRetryBusy={false}
        posterUrl={POSTER_URL}
        backdropUrl={POSTER_URL}
        onBack={() => goBack(LIBRARY_PATH)}
        onRetry={() => {}}
      >
        <LibrarySeriesCard
          series={series}
          now={FIXTURE_NOW}
          isFollowBusy={false}
          isMonitorBusy={false}
          onFindMissing={() => {}}
          onFindRelease={() => {}}
          onFollow={() => onFollow(series.id)}
          onMonitorSeason={() => {}}
        />
      </DetailPage>
    )
  }
  return (
    <LibraryPage
      tiles={tiles}
      movies={movies}
      errorText={errorText}
      isRetryBusy={false}
      view={view}
      getPosterUrl={() => POSTER_URL}
      getMoviePosterUrl={() => POSTER_URL}
      onChangeView={setView}
      onOpenSeries={(seriesId) => navigate(getSeriesDetailPath(seriesId))}
      onOpenMovie={(movieId) => navigate(getMovieDetailPath(movieId))}
      onRetry={() => {}}
    />
  )
}

const meta = {
  title: 'Screens/LibraryPage',
  component: LibraryScreen,
  args: { tiles: TILES, errorText: null, onFollow: fn(), onFollowMovie: fn() },
  decorators: [(Story) => <div style={{ padding: 24 }}>{Story()}</div>],
  parameters: { layout: 'fullscreen', startPath: LIBRARY_PATH },
  // The screen reads the address of the window, so each story starts at its own address and restores the address.
  beforeEach: ({ parameters }) => {
    const storyUrl = location.href
    history.replaceState(null, '', parameters.startPath as string)
    return () => history.replaceState(null, '', storyUrl)
  },
  globals: { viewport: { value: 'width1440', isRotated: false } },
} satisfies Meta<typeof LibraryScreen>

export default meta
type Story = StoryObj<typeof meta>
type StoryCanvas = Parameters<NonNullable<Story['play']>>[0]['canvas']

function getTileNames(canvas: StoryCanvas): string[] {
  const grid = canvas.getByRole('list', { name: 'Series' })
  return within(grid)
    .getAllByRole('link')
    .map((link) => link.getAttribute('aria-label') ?? '')
}

export const ATileOpensItsPageAndBackKeepsTheView: Story = {
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await userEvent.selectOptions(canvas.getByRole('combobox', { name: 'Sort by' }), 'Year')
    await user.type(canvas.getByRole('searchbox', { name: 'Filter by title' }), 'a')
    await expect(getTileNames(canvas)).toEqual([
      'Moonlit Harbor, 2024, followed, 1 missing episode',
      'Paper Lanterns, 2021, 3 missing episodes',
      'Salt Meadow, 2019',
      'Glass Orchard',
    ])

    await user.click(canvas.getByRole('link', { name: 'Paper Lanterns, 2021, 3 missing episodes' }))

    const page = canvas.getByRole('region', { name: 'Paper Lanterns' })
    await expect(within(page).getByRole('heading', { level: 2, name: 'Paper Lanterns' })).toBeVisible()
    await expect(within(page).getByText('A lantern maker keeps a small town lit through one long winter.')).toBeVisible()
    await expect(within(page).getByRole('img', { name: 'Poster of Paper Lanterns' })).toBeVisible()

    await expect(location.pathname).toBe('/library/series/202')

    await user.click(canvas.getByRole('link', { name: 'Back to the library' }))

    await expect(await canvas.findByRole('combobox', { name: 'Sort by' })).toHaveDisplayValue('Year')
    await expect(location.pathname).toBe(LIBRARY_PATH)
    await expect(canvas.getByRole('searchbox', { name: 'Filter by title' })).toHaveValue('a')
    await expect(getTileNames(canvas)).toHaveLength(4)
  },
}

export const BackFromADetailPageOpenedOnTheMainPageOpensTheLibrary: Story = {
  parameters: { startPath: '/' },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await user.click(canvas.getByRole('link', { name: 'Paper Lanterns' }))

    await user.click(canvas.getByRole('link', { name: 'Back to the library' }))

    await expect(await canvas.findByRole('list', { name: 'Series' })).toBeVisible()
    await expect(location.pathname).toBe(LIBRARY_PATH)
  },
}

export const TheTileMarksShowFollowingAndMissingEpisodes: Story = {
  play: async ({ canvas }) => {
    const followed = canvas.getByRole('link', { name: 'Moonlit Harbor, 2024, followed, 1 missing episode' })
    await expect(followed).toHaveAttribute('href', '/library/series/101')
    await expect(within(followed).getByTitle('Followed')).toBeVisible()
    await expect(within(followed).getByTitle('1 missing episode')).toHaveTextContent('1')
    // A tile without missing episodes and without following has no mark.
    const plain = canvas.getByRole('link', { name: 'Salt Meadow, 2019' })
    await expect(within(plain).queryByTitle('Followed')).toBeNull()
    await expect(plain.querySelector('.library-tile-mark')).toBeNull()
  },
}

export const NarrowWidth: Story = {
  globals: { viewport: { value: 'width320', isRotated: false } },
  decorators: [(Story) => <div style={{ padding: 16 }}>{Story()}</div>],
  play: async ({ canvas }) => {
    const links = within(canvas.getByRole('list', { name: 'Series' })).getAllByRole('link')
    // Every tile has a name, and two tiles share a row without a horizontal scroll of the page.
    for (const link of links) await expect(link).toHaveAccessibleName()
    await expect(links[1]!.getBoundingClientRect().top).toBe(links[0]!.getBoundingClientRect().top)
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
    const filter = canvas.getByRole('searchbox', { name: 'Filter by title' })
    await expect(filter.getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth - 16)
  },
}

export const NoMatchForTheFilter: Story = {
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await user.type(canvas.getByRole('searchbox', { name: 'Filter by title' }), 'Ocean')
    await expect(canvas.getByRole('heading', { name: 'No series matches the filter' })).toBeVisible()

    await user.click(canvas.getByRole('button', { name: 'Clear the filter' }))

    await expect(canvas.getByRole('searchbox', { name: 'Filter by title' })).toHaveValue('')
    await expect(getTileNames(canvas)).toHaveLength(5)
  },
}

export const AnEmptyLibrary: Story = {
  args: { tiles: [] },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('heading', { name: 'The library has no series' })).toBeVisible()
  },
}

export const BeforeTheFirstAnswer: Story = {
  args: { tiles: null },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('region', { name: 'Library' })).toHaveAttribute('aria-busy', 'true')
  },
}

export const AFailedRequest: Story = {
  args: { tiles: null, errorText: 'Sonarr answered 503 to series: ' },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('alert')).toHaveTextContent('Sonarr answered 503 to series:')
    await expect(canvas.getByRole('button', { name: 'Try again' })).toBeVisible()
  },
}

export const NoMoviesTabWhenMoviesAreOff: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Series'])
  },
}

export const TheMoviesTabShowsTheNoFileMarkAndOpensTheDetailPage: Story = {
  args: { movies: MOVIES },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await user.click(canvas.getByRole('tab', { name: 'Movies' }))

    await expect(canvas.getByRole('tab', { name: 'Movies' })).toHaveAttribute('aria-selected', 'true')
    const grid = canvas.getByRole('list', { name: 'Movies' })
    const withFile = within(grid).getByRole('link', { name: 'Quiet Orbit, 2026, followed' })
    await expect(withFile.querySelector('.library-tile-mark')).toBeNull()
    const withoutFile = within(grid).getByRole('link', { name: 'Amber Signal, 2027, no file' })
    await expect(within(withoutFile).getByTitle('no file')).toHaveTextContent('No file')

    await user.click(withoutFile)

    await expect(location.pathname).toBe('/library/movies/808')
    const page = canvas.getByRole('region', { name: 'Amber Signal' })
    await expect(within(page).getByRole('heading', { level: 2, name: 'Amber Signal' })).toBeVisible()
    await expect(within(page).getByText('Announced')).toBeVisible()
    await expect(within(page).getByText('Radarr has no file of this movie.')).toBeVisible()
    await user.click(within(page).getByRole('button', { name: 'More actions for Amber Signal' }))
    await expect(canvas.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Find a release', 'Follow'])
    await user.click(canvas.getByRole('menuitem', { name: 'Follow' }))
    await expect(args.onFollowMovie).toHaveBeenCalledWith(808)

    await user.click(canvas.getByRole('link', { name: 'Back to the library' }))

    // The view keeps the Movies tab.
    await expect(await canvas.findByRole('list', { name: 'Movies' })).toBeVisible()
  },
}

export const AFailedReadOfRadarrKeepsTheSeries: Story = {
  args: { movies: { errorText: 'Radarr answered 503 to movie: ' } },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await expect(canvas.getByRole('list', { name: 'Series' })).toBeVisible()

    await user.click(canvas.getByRole('tab', { name: 'Movies' }))

    await expect(canvas.getByRole('alert')).toHaveTextContent('Radarr answered 503 to movie:')
  },
}
