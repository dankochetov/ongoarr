import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fn, waitFor, within } from 'storybook/test'
import {
  applyAddResult,
  applyAddSearchResult,
  applyLookupResult,
  applyMovieAddResult,
  closeAddModal,
  createAddSearchRowStore,
  endPreview,
  openAddModal,
  sendAdd,
  sendMovieAdd,
  startAdd,
  startLookup,
} from '../add-modal'
import type { AddModalState, AddMovie, AddSeries } from '../add-modal'
import type { LookupAnswer, ReleaseSearchResult } from '../api'
import type { RequestResult } from '../request-errors'
import { findOpenDialog, finishAnimationsNamed, getRealUser, getUser } from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import {
  createLookupMovie,
  createLookupSeries,
  createMovieRelease,
  createRelease,
  createSearchResult,
} from '../stories/state-fixture'
import { AddModal } from './AddModal'
import { Button } from './Button'

const NEW_SERIES = createLookupSeries({ seasonNumbers: [1, 2, 3] })
const LIBRARY_SERIES = createLookupSeries({
  tvdbId: 81190,
  title: 'Paper Lanterns',
  seriesId: 202,
})
const FOLLOWED_SERIES = createLookupSeries({ tvdbId: 81191, title: 'Glass Orchard', seriesId: 101 })
const ONE_SEASON_SERIES = createLookupSeries({ tvdbId: 81192, title: 'Tin Lighthouse', seasonNumbers: [1] })

const RESULTS: RequestResult<LookupAnswer> = {
  answer: { series: { results: [NEW_SERIES, LIBRARY_SERIES, FOLLOWED_SERIES, ONE_SEASON_SERIES] } },
}
const SEARCH_RESULT = createSearchResult({
  missingCodes: ['S02E01'],
  releases: [createRelease({ id: 41, title: 'Moonlit Harbor S02 1080p WEB-DL', coveredCodes: ['S02E01'] })],
})
const ADD_ERROR = 'SONARR_ROOT_FOLDER is empty, and Sonarr has more than one value for it: /media/series, /media/anime.'

type AddModalStoryProps = {
  lookupResult: RequestResult<LookupAnswer>
  addResult: RequestResult<{ seriesId: number }>
  movieAddResult: RequestResult<{ movieId: number }>
  /** True when the add gets no answer, so that the add stays in progress. */
  isAddWaiting: boolean
  searchResult: ReleaseSearchResult
  /** The number that the server gives to the release search of the add when the search starts. */
  serverSearchNumber: number
  /** Gets each request that the add sends, with its name. */
  onRequest: (name: string, json: unknown) => void
  onPreview: (releaseId: number) => void
  /** True when the preview ends with a started download. False when the owner cancels the preview. */
  isPreviewDownloaded: boolean
  onOpenDetail: (seriesId: number) => void
  onOpenMovieDetail: (movieId: number) => void
  onClose: () => void
}

/**
 * Holds the modal like the root component of the page. The lookup, the add and the release search answer at once
 * with the answers of the story.
 */
function AddModalStory(props: AddModalStoryProps) {
  const [state, setState] = useState<AddModalState>(() => openAddModal(null))
  const [expandedKeys, setExpandedKeys] = useState<ReadonlySet<string>>(() => new Set())
  const [addSearchRows] = useState(() =>
    createAddSearchRowStore((searchNumber, isFromAddSearch) =>
      props.onRequest('storeCandidates', { searchNumber, isFromAddSearch }),
    ),
  )
  const addSeries: AddSeries = (json) => {
    props.onRequest('add', json)
    return Promise.resolve(props.addResult)
  }
  const addMovie: AddMovie = (json) => {
    props.onRequest('addMovie', json)
    if (props.isAddWaiting) return new Promise(() => {})
    return Promise.resolve(props.movieAddResult)
  }
  return (
    <>
      <Button
        label="Open the add modal"
        onClick={() => {
          addSearchRows.forget()
          setState((current) => openAddModal(current))
        }}
      />
      <AddModal
        state={state}
        expandedKeys={expandedKeys}
        onToggleDetails={(key) =>
          setExpandedKeys((keys) => {
            const newKeys = new Set(keys)
            if (!newKeys.delete(key)) newKeys.add(key)
            return newKeys
          })
        }
        onChange={setState}
        onLookup={() => {
          const loading = startLookup(state)
          setState(applyLookupResult(loading, loading.lookupNumber, props.lookupResult))
        }}
        onAdd={(isSearching) => {
          const adding = startAdd(state)
          setState(adding)
          const added =
            adding.chosenMovie === null
              ? sendAdd(adding, addSeries).then((result) => applyAddResult(adding, result, isSearching))
              : sendMovieAdd(adding, addMovie).then((result) => applyMovieAddResult(adding, result))
          void added.then((next) => {
            const search = next.step === 'releases' ? next.search : null
            if (search === null) {
              setState(next)
              return
            }
            addSearchRows.start(search.requestNumber)
            addSearchRows.setServerNumber(search.requestNumber, props.serverSearchNumber)
            setState(applyAddSearchResult(next, search.requestNumber, props.searchResult))
          })
        }}
        onSearchAgain={() => {}}
        onChangeOwnerTitles={() => {}}
        onShowMore={() => {}}
        onPreview={(releaseId) => {
          props.onPreview(releaseId)
          setState((current) => endPreview(current, props.isPreviewDownloaded))
        }}
        onOpenDetail={props.onOpenDetail}
        onOpenMovieDetail={props.onOpenMovieDetail}
        onClose={() => {
          props.onClose()
          addSearchRows.close(state.isFollowed)
          setState(closeAddModal)
        }}
      />
    </>
  )
}

const meta = {
  title: 'Screens/AddModal',
  component: AddModalStory,
  args: {
    lookupResult: RESULTS,
    addResult: { answer: { seriesId: 303 } },
    movieAddResult: { answer: { movieId: 707 } },
    isAddWaiting: false,
    searchResult: SEARCH_RESULT,
    serverSearchNumber: 9,
    onRequest: fn(),
    onPreview: fn(),
    isPreviewDownloaded: false,
    onOpenDetail: fn(),
    onOpenMovieDetail: fn(),
    onClose: fn(),
  },
  parameters: { layout: 'fullscreen' },
  beforeEach: async () => {
    await (await getRealUser())?.unhover(document.body)
  },
  globals: { viewport: { value: 'width1440', isRotated: false } },
} satisfies Meta<typeof AddModalStory>

export default meta
type Story = StoryObj<typeof meta>

type User = Awaited<ReturnType<typeof getUser>>

/** Searches for the title and gives the row of each found series by its title. */
async function search(canvas: StoryCanvas, user: User) {
  const dialog = await findOpenDialog(canvas, 'Add a series or a movie')
  await expect(within(dialog).getByText('Step 1 of 4')).toBeVisible()
  const textField = canvas.getByRole('searchbox', { name: 'Title' })
  await expect(textField).toHaveFocus()
  await user.type(textField, 'Moonlit{Enter}')
  const list = await canvas.findByRole('list', { name: 'Found titles' })
  return (title: string) => within(list).getByText(title).closest('li')!
}

/** Goes from the search to step 3 with every season of the new series checked. */
async function goToStep3(canvas: StoryCanvas, user: User) {
  const getRow = await search(canvas, user)
  await user.click(within(getRow('Moonlit Harbor')).getByRole('button', { name: 'Choose' }))
  await user.click(canvas.getByRole('button', { name: 'Next' }))
  const dialog = await findOpenDialog(canvas, 'Moonlit Harbor')
  await expect(within(dialog).getByText('Step 3 of 4')).toBeVisible()
  return dialog
}

export const TheFourStepsInOrder: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const getRow = await search(canvas, user)
    await expect(getRow('Moonlit Harbor')).toHaveTextContent('2024 · Continuing')

    await user.click(within(getRow('Moonlit Harbor')).getByRole('button', { name: 'Choose' }))

    const step2 = await findOpenDialog(canvas, 'Moonlit Harbor')
    await expect(within(step2).getByText('Step 2 of 4')).toBeVisible()
    const seasons = ['Season 1', 'Season 2', 'Season 3'].map((name) => canvas.getByRole('checkbox', { name }))
    for (const season of seasons) await expect(season).toBeChecked()
    await expect(canvas.getByRole('switch', { name: 'Follow the series' })).toBeChecked()
    await user.click(seasons[0]!)

    await user.click(canvas.getByRole('button', { name: 'Next' }))

    await expect(within(step2).getByText('Step 3 of 4')).toBeVisible()
    await expect(canvas.queryByRole('radio', { name: 'Season 1' })).toBeNull()
    await expect(canvas.getByRole('radio', { name: 'Season 2' })).toBeChecked()

    await user.click(canvas.getByRole('button', { name: 'Add and search' }))

    await findOpenDialog(canvas, 'Moonlit Harbor, season 2')
    await expect(canvas.getByText('Step 4 of 4')).toBeVisible()
    await expect(args.onRequest).toHaveBeenCalledWith('add', { tvdbId: 81189, monitoredSeasons: [2, 3], isFollowed: true })
    finishAnimationsNamed('release-result-card-enter')
    await expect(canvas.getByText('Moonlit Harbor S02 1080p WEB-DL')).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Skip' })).toBeVisible()
  },
}

export const EachNewStepMovesTheFocusToItsTitle: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const getRow = await search(canvas, user)

    await user.click(within(getRow('Moonlit Harbor')).getByRole('button', { name: 'Choose' }))

    const dialog = await findOpenDialog(canvas, 'Moonlit Harbor')
    const title = within(dialog).getByRole('heading', { level: 2 })
    await waitFor(() => expect(title).toHaveFocus())

    canvas.getByRole('button', { name: 'Next' }).focus()
    await user.keyboard('{Enter}')

    await expect(within(dialog).getByText('Step 3 of 4')).toBeVisible()
    await waitFor(() => expect(title).toHaveFocus())
    // A second Enter on the place of Next must not press Skip, because Skip adds the series.
    await user.keyboard('{Enter}')
    await expect(args.onRequest).not.toHaveBeenCalled()

    await user.click(canvas.getByRole('button', { name: 'Add and search' }))

    await findOpenDialog(canvas, 'Moonlit Harbor, season 1')
    await waitFor(() => expect(within(dialog).getByRole('heading', { level: 2 })).toHaveFocus())
  },
}

export const SkipAtStep3AddsTheSeriesWithoutASearch: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await goToStep3(canvas, user)
    await expect(canvas.getByText('Skip adds the series and searches nothing.')).toBeVisible()

    await user.click(canvas.getByRole('button', { name: 'Skip' }))

    await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull())
    await expect(args.onRequest).toHaveBeenCalledWith('add', {
      tvdbId: 81189,
      monitoredSeasons: [1, 2, 3],
      isFollowed: true,
    })
  },
}

export const TheShortcutsFirstAndLast: Story = {
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await goToStep3(canvas, user)
    await expect(canvas.getByRole('radio', { name: 'Season 1' })).toBeChecked()

    await user.click(canvas.getByRole('button', { name: 'Last' }))

    await expect(canvas.getByRole('radio', { name: 'Season 3' })).toBeChecked()

    await user.click(canvas.getByRole('button', { name: 'First' }))

    await expect(canvas.getByRole('radio', { name: 'Season 1' })).toBeChecked()
  },
}

export const AFailedAddKeepsTheModalOpenWithTheError: Story = {
  args: { addResult: { errorText: ADD_ERROR } },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const dialog = await goToStep3(canvas, user)

    await user.click(canvas.getByRole('button', { name: 'Add and search' }))

    const alert = await canvas.findByRole('alert')
    await expect(within(alert).getByText('The series was not added')).toBeVisible()
    await expect(within(alert).getByText(ADD_ERROR)).toBeVisible()
    await expect(dialog.open).toBe(true)
    await expect(within(dialog).getByText('Step 3 of 4')).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Add and search' })).toBeEnabled()
    await expect(args.onClose).not.toHaveBeenCalled()
  },
}

export const AnEmptySearchHasSkip: Story = {
  args: { searchResult: createSearchResult({ missingCodes: ['S02E01'] }) },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await goToStep3(canvas, user)
    await user.click(canvas.getByRole('button', { name: 'Add and search' }))
    await findOpenDialog(canvas, 'Moonlit Harbor, season 1')

    await expect(canvas.getByRole('heading', { level: 3, name: 'No release found' })).toBeVisible()
    const skipButtons = canvas.getAllByRole('button', { name: 'Skip' })
    await expect(skipButtons).toHaveLength(1)

    await user.click(skipButtons[0]!)

    await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull())
    await expect(args.onClose).toHaveBeenCalledTimes(1)
  },
}

export const SkipInTheSearchWithFollowOnStoresTheRows: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await goToStep3(canvas, user)
    await user.click(canvas.getByRole('button', { name: 'Add and search' }))
    await findOpenDialog(canvas, 'Moonlit Harbor, season 1')

    await user.click(canvas.getByRole('button', { name: 'Skip' }))

    await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull())
    await expect(args.onRequest).toHaveBeenCalledWith('storeCandidates', {
      searchNumber: args.serverSearchNumber,
      isFromAddSearch: true,
    })
  },
}

export const SkipInTheSearchWithFollowOffStoresNoRows: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const getRow = await search(canvas, user)
    await user.click(within(getRow('Moonlit Harbor')).getByRole('button', { name: 'Choose' }))
    await user.click(canvas.getByRole('switch', { name: 'Follow the series' }))
    await user.click(canvas.getByRole('button', { name: 'Next' }))
    await user.click(canvas.getByRole('button', { name: 'Add and search' }))
    await findOpenDialog(canvas, 'Moonlit Harbor, season 1')

    await user.click(canvas.getByRole('button', { name: 'Skip' }))

    await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull())
    await expect(args.onRequest).toHaveBeenCalledWith('add', {
      tvdbId: 81189,
      monitoredSeasons: [1, 2, 3],
      isFollowed: false,
    })
    await expect(args.onRequest).not.toHaveBeenCalledWith('storeCandidates', expect.anything())
  },
}

export const TheCloseDuringTheSearchStoresTheRows: Story = {
  args: { searchResult: { answer: { providers: [{ provider: 'rutracker', state: 'reading' }], result: null } } },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await goToStep3(canvas, user)
    await user.click(canvas.getByRole('button', { name: 'Add and search' }))
    const dialog = await findOpenDialog(canvas, 'Moonlit Harbor, season 1')
    await expect(within(dialog).getByRole('progressbar', { name: 'Search progress' })).toHaveAttribute('aria-valuenow', '0')

    await user.click(within(dialog).getByRole('button', { name: 'Close' }))

    await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull())
    await expect(args.onRequest).toHaveBeenCalledWith('storeCandidates', {
      searchNumber: args.serverSearchNumber,
      isFromAddSearch: true,
    })
  },
}

/** Goes to step 4 of the new series and opens the preview of its release. */
async function previewRelease(canvas: StoryCanvas, user: User) {
  await goToStep3(canvas, user)
  await user.click(canvas.getByRole('button', { name: 'Add and search' }))
  const dialog = await findOpenDialog(canvas, 'Moonlit Harbor, season 1')
  finishAnimationsNamed('release-result-card-enter')
  await user.click(within(dialog).getByRole('button', { name: 'Preview files' }))
}

export const ACanceledPreviewReturnsToStep4: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)

    await previewRelease(canvas, user)

    await waitFor(() => expect(args.onPreview).toHaveBeenCalledWith(41))
    const dialog = await findOpenDialog(canvas, 'Moonlit Harbor, season 1')
    await expect(within(dialog).getByText('Step 4 of 4')).toBeVisible()
    await expect(within(dialog).getByText('Moonlit Harbor S02 1080p WEB-DL')).toBeVisible()
    await expect(args.onClose).not.toHaveBeenCalled()
  },
}

export const AStartedDownloadClosesTheModal: Story = {
  args: { isPreviewDownloaded: true },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)

    await previewRelease(canvas, user)

    await waitFor(() => expect(args.onPreview).toHaveBeenCalledWith(41))
    await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull())
  },
}

export const AResultThatTheLibraryHasOpensItsPage: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const getRow = await search(canvas, user)
    // A followed result and a result that is not followed both open their page. The modal adds nothing.
    await expect(within(getRow('Glass Orchard')).getByRole('button', { name: 'Open the page' })).toBeVisible()

    await user.click(within(getRow('Paper Lanterns')).getByRole('button', { name: 'Open the page' }))

    await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(args.onOpenDetail).toHaveBeenCalledWith(202))
    await expect(args.onRequest).not.toHaveBeenCalled()
  },
}

export const ASeriesWithOneSeasonShowsAddAndSearchInStep1: Story = {
  args: { lookupResult: { answer: { series: { results: [{ ...ONE_SEASON_SERIES, status: 'ended' }] } } } },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const getRow = await search(canvas, user)

    await user.click(within(getRow('Tin Lighthouse')).getByRole('button', { name: 'Choose' }))

    // The choice changes nothing in the library. The Follow switch starts off for an ended series.
    await expect(args.onRequest).not.toHaveBeenCalled()
    await expect(canvas.getByText('Step 1 of 4')).toBeVisible()
    await expect(canvas.getByRole('switch', { name: 'Follow the series' })).not.toBeChecked()

    await user.click(canvas.getByRole('button', { name: 'Add and search' }))

    await findOpenDialog(canvas, 'Tin Lighthouse, season 1')
    await expect(args.onRequest).toHaveBeenCalledWith('add', { tvdbId: 81192, monitoredSeasons: [1], isFollowed: false })
  },
}

export const AFailedLookupShowsItsError: Story = {
  args: { lookupResult: { answer: { series: { errorText: 'Sonarr answered 503 to series/lookup: ' } } } },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await findOpenDialog(canvas, 'Add a series or a movie')

    await user.type(canvas.getByRole('searchbox', { name: 'Title' }), 'Moonlit{Enter}')

    const alert = await canvas.findByRole('alert')
    await expect(within(alert).getByText('The search in Sonarr failed')).toBeVisible()
    await expect(within(alert).getByText('Sonarr answered 503 to series/lookup:')).toBeVisible()
  },
}

const NEW_MOVIE = createLookupMovie()
const LIBRARY_MOVIE = createLookupMovie({ tmdbId: 9002, title: 'Quiet Orbit Returns', status: 'released', movieId: 708 })
const MOVIE_RESULTS: RequestResult<LookupAnswer> = {
  answer: { series: { results: [NEW_SERIES] }, movies: { results: [NEW_MOVIE, LIBRARY_MOVIE] } },
}
const MOVIE_SEARCH_RESULT = createSearchResult({ releases: [createMovieRelease()], recommendedId: 51 })

export const AMovieResultShowsAddAndSearch: Story = {
  args: { lookupResult: MOVIE_RESULTS, searchResult: MOVIE_SEARCH_RESULT },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const getRow = await search(canvas, user)
    await expect(getRow('Quiet Orbit')).toHaveTextContent('Movie · 2026 · Announced')
    await expect(getRow('Moonlit Harbor')).toHaveTextContent('Series · 2024 · Continuing')

    await user.click(within(getRow('Quiet Orbit')).getByRole('button', { name: 'Choose' }))

    // A movie skips the steps 2 and 3, and the choice changes nothing in the library.
    await expect(canvas.getByText('Step 1 of 4')).toBeVisible()
    await expect(args.onRequest).not.toHaveBeenCalled()
    // The Follow switch starts on for an announced movie.
    const follow = canvas.getByRole('switch', { name: 'Follow the movie' })
    await expect(follow).toBeChecked()
    await user.click(follow)

    await user.click(canvas.getByRole('button', { name: 'Add and search' }))

    const dialog = await findOpenDialog(canvas, 'Quiet Orbit')
    await expect(within(dialog).getByText('Step 4 of 4')).toBeVisible()
    await expect(args.onRequest).toHaveBeenCalledWith('addMovie', { tmdbId: 9001, isFollowed: false })
    finishAnimationsNamed('release-result-card-enter')
    await expect(within(dialog).getByRole('heading', { level: 3, name: 'Recommended' })).toBeVisible()
    await expect(within(dialog).queryByText('Missing in Sonarr')).toBeNull()

    await user.click(within(dialog).getByRole('button', { name: 'Preview files' }))

    await waitFor(() => expect(args.onPreview).toHaveBeenCalledWith(51))
  },
}

const MOVIE_ADD_ERROR =
  "RADARR_QUALITY_PROFILE is empty, and Radarr has more than one value for it: Any, Movies-720p+. Choose one of these values for it in 'Settings'."
const MANY_MOVIE_RESULTS: RequestResult<LookupAnswer> = {
  answer: {
    series: { results: [] },
    movies: {
      results: Array.from({ length: 8 }, (_, index) =>
        createLookupMovie({ tmdbId: 9100 + index, title: `Quiet Orbit ${index + 1}`, status: 'released' }),
      ),
    },
  },
}

export const AFailedMovieAddShowsItsErrorNextToTheButton: Story = {
  args: { lookupResult: MANY_MOVIE_RESULTS, movieAddResult: { errorText: MOVIE_ADD_ERROR } },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const getRow = await search(canvas, user)
    await user.click(within(getRow('Quiet Orbit 1')).getByRole('button', { name: 'Choose' }))

    await user.click(canvas.getByRole('button', { name: 'Add and search' }))

    // The list of results scrolls. The error is seen only if nothing covers it and no scroll hides it.
    const alert = await canvas.findByRole('alert')
    await expect(within(alert).getByText('The movie was not added')).toBeVisible()
    const box = alert.getBoundingClientRect()
    const shown = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
    await expect(shown !== null && alert.contains(shown)).toBe(true)
    await expect(canvas.getByRole('button', { name: 'Add and search' })).toBeEnabled()
  },
}

export const TheFollowSwitchIsOffWhileTheAddRuns: Story = {
  args: { lookupResult: MOVIE_RESULTS, isAddWaiting: true },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const getRow = await search(canvas, user)
    await user.click(within(getRow('Quiet Orbit')).getByRole('button', { name: 'Choose' }))

    await user.click(canvas.getByRole('button', { name: 'Add and search' }))

    await expect(canvas.getByRole('switch', { name: 'Follow the movie' })).toBeDisabled()
  },
}

export const AMovieThatTheLibraryHasOpensItsPage: Story = {
  args: { lookupResult: MOVIE_RESULTS },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const getRow = await search(canvas, user)
    await expect(getRow('Quiet Orbit Returns')).toHaveTextContent('Movie · 2026 · Released · In Radarr')

    await user.click(within(getRow('Quiet Orbit Returns')).getByRole('button', { name: 'Open the page' }))

    await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(args.onOpenMovieDetail).toHaveBeenCalledWith(708))
    await expect(args.onRequest).not.toHaveBeenCalled()
  },
}

export const AFailedMovieLookupKeepsTheSeriesResults: Story = {
  args: {
    lookupResult: {
      answer: { series: { results: [NEW_SERIES] }, movies: { errorText: 'Radarr answered 503 to movie/lookup.' } },
    },
  },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const getRow = await search(canvas, user)

    await expect(getRow('Moonlit Harbor')).toBeVisible()
    const alert = canvas.getByRole('alert')
    await expect(within(alert).getByText('The search in Radarr failed')).toBeVisible()
  },
}

const ANIME = createLookupSeries({ tvdbId: 81193, title: 'Stellar Drifters', seasonNumbers: [1], isAnime: true })
const MULTI_SEASON_ANIME = createLookupSeries({
  tvdbId: 81194,
  title: 'Glass Tides',
  seasonNumbers: [1, 2],
  isAnime: true,
})
const ANIME_RESULTS: RequestResult<LookupAnswer> = { answer: { series: { results: [ANIME, MULTI_SEASON_ANIME] } } }
const NYAA_SWITCH = 'Use the nyaa source'
const NYAA_PRIORITY = 'Priority of the nyaa source'
const PRIORITY_HELP = 'A higher priority replaces unwatched episodes. Equal priorities do not replace each other.'

export const AFollowedAnimeShowsTheNyaaSwitchAndItsPriority: Story = {
  args: { lookupResult: ANIME_RESULTS },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const getRow = await search(canvas, user)

    await user.click(within(getRow('Stellar Drifters')).getByRole('button', { name: 'Choose' }))

    // The Follow switch is on for a continuing series, so the nyaa switch is on and its priority is 0.
    await expect(canvas.getByRole('switch', { name: 'Follow the series' })).toBeChecked()
    await expect(canvas.getByRole('switch', { name: NYAA_SWITCH })).toBeChecked()
    await expect(canvas.getByRole('spinbutton', { name: NYAA_PRIORITY })).toHaveValue(0)
    await expect(canvas.getAllByText(new RegExp(`^${PRIORITY_HELP}`))).toHaveLength(1)

    await user.click(canvas.getByRole('button', { name: 'Add and search' }))

    await findOpenDialog(canvas, 'Stellar Drifters, season 1')
    await expect(args.onRequest).toHaveBeenCalledWith('add', {
      tvdbId: 81193,
      monitoredSeasons: [1],
      isFollowed: true,
      nyaaPriority: 0,
      isNyaaEnabled: true,
    })
  },
}

export const TheNyaaPriorityCanBeSetWhileNyaaIsOff: Story = {
  args: { lookupResult: ANIME_RESULTS },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const getRow = await search(canvas, user)
    await user.click(within(getRow('Stellar Drifters')).getByRole('button', { name: 'Choose' }))

    await user.click(canvas.getByRole('switch', { name: NYAA_SWITCH }))
    const field = canvas.getByRole('spinbutton', { name: NYAA_PRIORITY })
    await expect(field).toBeEnabled()
    await user.clear(field)
    await user.type(field, '12')
    await user.click(canvas.getByRole('button', { name: 'Add and search' }))

    await findOpenDialog(canvas, 'Stellar Drifters, season 1')
    await expect(args.onRequest).toHaveBeenCalledWith('add', {
      tvdbId: 81193,
      monitoredSeasons: [1],
      isFollowed: true,
      nyaaPriority: 12,
      isNyaaEnabled: false,
    })
  },
}

export const FollowOffHidesTheNyaaFieldsAndTheRequestSendsNone: Story = {
  args: { lookupResult: ANIME_RESULTS },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const getRow = await search(canvas, user)
    await user.click(within(getRow('Stellar Drifters')).getByRole('button', { name: 'Choose' }))

    await user.click(canvas.getByRole('switch', { name: 'Follow the series' }))

    await expect(canvas.queryByRole('switch', { name: NYAA_SWITCH })).toBeNull()
    await expect(canvas.queryByRole('spinbutton', { name: NYAA_PRIORITY })).toBeNull()
    await user.click(canvas.getByRole('button', { name: 'Add and search' }))

    await findOpenDialog(canvas, 'Stellar Drifters, season 1')
    await expect(args.onRequest).toHaveBeenCalledWith('add', { tvdbId: 81193, monitoredSeasons: [1], isFollowed: false })
  },
}

export const ASeriesThatIsNoAnimeAndAMovieShowNoNyaaFields: Story = {
  args: { lookupResult: { answer: { series: { results: [ONE_SEASON_SERIES] }, movies: { results: [NEW_MOVIE] } } } },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const getRow = await search(canvas, user)

    await user.click(within(getRow('Tin Lighthouse')).getByRole('button', { name: 'Choose' }))
    await expect(canvas.getByRole('switch', { name: 'Follow the series' })).toBeChecked()
    await expect(canvas.queryByRole('switch', { name: NYAA_SWITCH })).toBeNull()
    await expect(canvas.queryByRole('spinbutton', { name: NYAA_PRIORITY })).toBeNull()

    await user.click(within(getRow(NEW_MOVIE.title)).getByRole('button', { name: 'Choose' }))
    await expect(canvas.getByRole('switch', { name: 'Follow the movie' })).toBeVisible()
    await expect(canvas.queryByRole('switch', { name: NYAA_SWITCH })).toBeNull()
    await expect(canvas.queryByRole('spinbutton', { name: NYAA_PRIORITY })).toBeNull()
  },
}

export const EachInvalidNyaaPriorityStopsTheAdd: Story = {
  args: { lookupResult: ANIME_RESULTS },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const getRow = await search(canvas, user)
    await user.click(within(getRow('Stellar Drifters')).getByRole('button', { name: 'Choose' }))
    const field = canvas.getByRole('spinbutton', { name: NYAA_PRIORITY })

    for (const text of ['', '1.5', '1e1', '-1', '100']) {
      await user.clear(field)
      if (text !== '') await user.type(field, text)

      await expect(field).toHaveAttribute('aria-invalid', 'true')
      await expect(field).toHaveAccessibleDescription('Enter a whole number from 0 to 99.')
      await user.click(canvas.getByRole('button', { name: 'Add and search' }))

      await expect(args.onRequest).not.toHaveBeenCalled()
      await expect(field).toHaveFocus()
      await expect(canvas.getByText('Step 1 of 4')).toBeVisible()
    }

    await user.clear(field)
    await user.type(field, '3')
    await expect(field).not.toHaveAttribute('aria-invalid')
    await user.click(canvas.getByRole('button', { name: 'Add and search' }))

    await findOpenDialog(canvas, 'Stellar Drifters, season 1')
    await expect(args.onRequest).toHaveBeenCalledWith('add', expect.objectContaining({ nyaaPriority: 3 }))
  },
}

export const TheNyaaFieldsOfTheSeasonsStepKeepTheirValuesAndAnotherSeriesGetsTheDefaults: Story = {
  args: { lookupResult: ANIME_RESULTS },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const getRow = await search(canvas, user)
    await user.click(within(getRow('Glass Tides')).getByRole('button', { name: 'Choose' }))
    await expect(canvas.getByText('Step 2 of 4')).toBeVisible()
    await user.click(canvas.getByRole('switch', { name: NYAA_SWITCH }))
    const field = canvas.getByRole('spinbutton', { name: NYAA_PRIORITY })
    await user.clear(field)
    await user.type(field, '7')

    await user.click(canvas.getByRole('button', { name: 'Next' }))
    await expect(canvas.getByText('Step 3 of 4')).toBeVisible()
    await user.click(canvas.getByRole('button', { name: 'Back' }))

    await expect(canvas.getByText('Step 2 of 4')).toBeVisible()
    await expect(canvas.getByRole('switch', { name: NYAA_SWITCH })).not.toBeChecked()
    await expect(canvas.getByRole('spinbutton', { name: NYAA_PRIORITY })).toHaveValue(7)

    // Another series that the owner chooses gets the defaults again.
    await user.click(canvas.getByRole('button', { name: 'Back' }))
    await user.click(within((await findResultRows(canvas))('Stellar Drifters')).getByRole('button', { name: 'Choose' }))
    await expect(canvas.getByRole('switch', { name: NYAA_SWITCH })).toBeChecked()
    await expect(canvas.getByRole('spinbutton', { name: NYAA_PRIORITY })).toHaveValue(0)
    await expect(args.onRequest).not.toHaveBeenCalled()
  },
}

/** The rows of the results that the modal still shows after a step back. */
async function findResultRows(canvas: StoryCanvas) {
  const list = await canvas.findByRole('list', { name: 'Found titles' })
  return (title: string) => within(list).getByText(title).closest('li')!
}

export const TheKeyboardPathPassesTheNyaaFields: Story = {
  args: { lookupResult: ANIME_RESULTS },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const getRow = await search(canvas, user)
    await user.click(within(getRow('Stellar Drifters')).getByRole('button', { name: 'Choose' }))
    canvas.getByRole('switch', { name: 'Follow the series' }).focus()

    await user.tab()
    await expect(canvas.getByRole('switch', { name: NYAA_SWITCH })).toHaveFocus()
    await user.keyboard(' ')
    await expect(canvas.getByRole('switch', { name: NYAA_SWITCH })).not.toBeChecked()
    await user.tab()

    await expect(canvas.getByRole('spinbutton', { name: NYAA_PRIORITY })).toHaveFocus()
    await user.tab()
    await expect(canvas.getByRole('button', { name: 'Add and search' })).toHaveFocus()
  },
}

export const TheNyaaFieldsOnANarrowScreen: Story = {
  args: { lookupResult: ANIME_RESULTS },
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const getRow = await search(canvas, user)
    await user.click(within(getRow('Stellar Drifters')).getByRole('button', { name: 'Choose' }))
    const field = canvas.getByRole('spinbutton', { name: NYAA_PRIORITY })
    await user.clear(field)

    const dialog = canvas.getByRole('dialog')
    await expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth)
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(document.documentElement.clientWidth)
    await expect(canvas.getByText('Enter a whole number from 0 to 99.').getBoundingClientRect().right).toBeLessThanOrEqual(
      dialog.getBoundingClientRect().right,
    )
  },
}

export const AnInvalidNyaaPriorityStopsEveryWayOutOfTheSeasonsStep: Story = {
  args: { lookupResult: ANIME_RESULTS },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const getRow = await search(canvas, user)
    await user.click(within(getRow('Glass Tides')).getByRole('button', { name: 'Choose' }))
    const field = canvas.getByRole('spinbutton', { name: NYAA_PRIORITY })
    const nextButton = canvas.getByRole('button', { name: 'Next' })

    for (const text of ['', '1.5', '1e1', '-1', '100']) {
      await user.clear(field)
      if (text !== '') await user.type(field, text)

      // A click, the Enter key and the Space key on the button each try to leave the step.
      await user.click(nextButton)
      await expectTheSeasonsStepWithTheMessage(canvas, field)
      nextButton.focus()
      await user.keyboard('{Enter}')
      await expectTheSeasonsStepWithTheMessage(canvas, field)
      nextButton.focus()
      await user.keyboard(' ')
      await expectTheSeasonsStepWithTheMessage(canvas, field)
    }

    await expect(args.onRequest).not.toHaveBeenCalled()
    await user.clear(field)
    await user.type(field, '3')
    await user.click(nextButton)
    await expect(canvas.getByText('Step 3 of 4')).toBeVisible()
  },
}

async function expectTheSeasonsStepWithTheMessage(canvas: StoryCanvas, field: HTMLElement) {
  await expect(canvas.getByText('Step 2 of 4')).toBeVisible()
  await expect(field).toHaveFocus()
  await expect(field).toHaveAttribute('aria-invalid', 'true')
  await expect(canvas.getByText('Enter a whole number from 0 to 99.')).toBeVisible()
}

export const AnInvalidNyaaPriorityDoesNotStopTheStepsBackAndTheClose: Story = {
  args: { lookupResult: ANIME_RESULTS },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const getRow = await search(canvas, user)
    await user.click(within(getRow('Glass Tides')).getByRole('button', { name: 'Choose' }))
    await user.clear(canvas.getByRole('spinbutton', { name: NYAA_PRIORITY }))

    await user.click(canvas.getByRole('button', { name: 'Back' }))

    await expect(canvas.getByText('Step 1 of 4')).toBeVisible()
    // The owner can choose another series, and the field of that series has its own text.
    await user.click(within((await findResultRows(canvas))('Stellar Drifters')).getByRole('button', { name: 'Choose' }))
    await expect(canvas.getByRole('spinbutton', { name: NYAA_PRIORITY })).toHaveValue(0)

    await user.clear(canvas.getByRole('spinbutton', { name: NYAA_PRIORITY }))
    await user.click(canvas.getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(args.onClose).toHaveBeenCalledTimes(1))
  },
}

export const TheNyaaPriorityStopsNothingWhenItsFieldIsHidden: Story = {
  args: { lookupResult: { answer: { series: { results: [MULTI_SEASON_ANIME, NEW_SERIES] } } } },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const getRow = await search(canvas, user)

    // Follow is off, so the field is hidden and its text counts for nothing.
    await user.click(within(getRow('Glass Tides')).getByRole('button', { name: 'Choose' }))
    await user.clear(canvas.getByRole('spinbutton', { name: NYAA_PRIORITY }))
    await user.click(canvas.getByRole('switch', { name: 'Follow the series' }))
    await user.click(canvas.getByRole('button', { name: 'Next' }))
    await expect(canvas.getByText('Step 3 of 4')).toBeVisible()
    await user.click(canvas.getByRole('button', { name: 'Skip' }))
    await waitFor(() =>
      expect(args.onRequest).toHaveBeenCalledWith('add', { tvdbId: 81194, monitoredSeasons: [1, 2], isFollowed: false }),
    )
  },
}

export const ASeriesThatIsNoAnimeGoesToStepThreeWithoutANyaaField: Story = {
  args: { lookupResult: RESULTS },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const getRow = await search(canvas, user)
    await user.click(within(getRow('Moonlit Harbor')).getByRole('button', { name: 'Choose' }))
    await expect(canvas.queryByRole('spinbutton', { name: NYAA_PRIORITY })).toBeNull()

    await user.click(canvas.getByRole('button', { name: 'Next' }))

    await expect(canvas.getByText('Step 3 of 4')).toBeVisible()
  },
}
