import type {
  AddMovieRequest,
  AddSeriesRequest,
  LookupAnswer,
  LookupKinds,
  LookupMovie,
  LookupSeries,
  ReleaseSearchResult,
} from './api'
import { DEFAULT_NYAA_PRIORITY, getPriorityError, parsePriority } from './priority'
import { applyOwnerTitles, applySearchResult, showMoreReleases, startSearch } from './release-search'
import type { ReleaseSearch, TitleStoreFailure } from './release-search'
import type { RequestResult } from './request-errors'

/**
 * The steps of the add modal: find the series or the movie, choose the monitored seasons, choose one season to
 * search now, and the release search of that season or of the movie. A movie skips the steps 2 and 3.
 */
export type AddStep = 'search' | 'seasons' | 'searchNow' | 'releases'

/** The failed lookup of one library. A failure of the whole request names no library. */
export type LookupFailure = { library: 'Sonarr' | 'Radarr' | null; errorText: string }

export function getLookupFailureTitle(failures: readonly LookupFailure[]): string {
  const libraries = failures.flatMap((failure) => (failure.library === null ? [] : [failure.library]))
  return libraries.length === 0 ? 'The search failed' : `The search in ${libraries.join(' and ')} failed`
}

/** The add modal. A closed modal keeps its content for the time of its exit animation. */
export type AddModalState = {
  isOpen: boolean
  step: AddStep
  term: string
  /** The Series toggle and the Movies toggle of the search box. */
  kinds: LookupKinds
  /** Rises with every lookup, so that the answer of an older lookup is dropped. */
  lookupNumber: number
  lookupStatus: 'idle' | 'loading' | 'done' | 'failed'
  results: readonly LookupSeries[]
  movieResults: readonly LookupMovie[]
  /** The failed lookups. The status is 'failed' only when every lookup failed. */
  lookupFailures: readonly LookupFailure[]
  /** The series that the owner chose to add. */
  chosen: LookupSeries | null
  /** The movie that the owner chose to add. The modal has a chosen series or a chosen movie, never both. */
  chosenMovie: LookupMovie | null
  /** The checked seasons in ascending order. */
  monitoredSeasons: readonly number[]
  isFollowed: boolean
  /** The nyaa switch of an anime. It starts on. */
  isNyaaEnabled: boolean
  /** The text of the nyaa priority field. A text that is no priority stays visible with its message. */
  nyaaPriorityText: string
  /** The season to search after the add, or nothing for a series without a season. */
  searchSeason: number | null
  isAdding: boolean
  addError: string | null
  /** The release search of step 4. */
  search: ReleaseSearch | null
  /** True while the modal is off the screen for the preview of a release. It keeps its step and its search. */
  isPreviewing: boolean
}

const DEFAULT_NYAA = { isNyaaEnabled: true, nyaaPriorityText: String(DEFAULT_NYAA_PRIORITY) }

export function openAddModal(current: AddModalState | null): AddModalState {
  return {
    isOpen: true,
    step: 'search',
    term: '',
    kinds: current?.kinds ?? { isSeriesOn: true, areMoviesOn: true },
    lookupNumber: current?.lookupNumber ?? 0,
    lookupStatus: 'idle',
    results: [],
    movieResults: [],
    lookupFailures: [],
    chosen: null,
    chosenMovie: null,
    monitoredSeasons: [],
    isFollowed: false,
    ...DEFAULT_NYAA,
    searchSeason: null,
    isAdding: false,
    addError: null,
    search: current?.search ?? null,
    isPreviewing: false,
  }
}

export function closeAddModal(state: AddModalState): AddModalState {
  return { ...state, isOpen: false, isPreviewing: false, search: state.search && { ...state.search, isOpen: false } }
}

export function setTerm(state: AddModalState, term: string): AddModalState {
  return { ...state, term }
}

export function setKinds(state: AddModalState, kinds: Partial<LookupKinds>): AddModalState {
  return { ...state, kinds: { ...state.kinds, ...kinds } }
}

/** The search needs a text and at least one toggle that is on. */
export function canLookUp(state: AddModalState): boolean {
  return state.term.trim() !== '' && (state.kinds.isSeriesOn || state.kinds.areMoviesOn) && !state.isAdding
}

export function startLookup(state: AddModalState): AddModalState {
  return {
    ...state,
    step: 'search',
    lookupNumber: state.lookupNumber + 1,
    lookupStatus: 'loading',
    lookupFailures: [],
    chosen: null,
    chosenMovie: null,
    addError: null,
  }
}

/**
 * The answer of an older lookup and the answer for a closed modal are dropped. A failed lookup of one library
 * keeps the results of the other library.
 */
export function applyLookupResult(
  state: AddModalState,
  lookupNumber: number,
  result: RequestResult<LookupAnswer>,
): AddModalState {
  if (!state.isOpen || lookupNumber !== state.lookupNumber) return state
  const empty = { results: [], movieResults: [] }
  if ('errorText' in result) {
    return { ...state, ...empty, lookupStatus: 'failed', lookupFailures: [{ library: null, errorText: result.errorText }] }
  }
  const { series, movies } = result.answer
  const lookupFailures: LookupFailure[] = []
  if (series !== undefined && 'errorText' in series) lookupFailures.push({ library: 'Sonarr', errorText: series.errorText })
  if (movies !== undefined && 'errorText' in movies) lookupFailures.push({ library: 'Radarr', errorText: movies.errorText })
  const results = series !== undefined && 'results' in series ? series.results : []
  const movieResults = movies !== undefined && 'results' in movies ? movies.results : []
  const isAnswered = (series !== undefined && 'results' in series) || (movies !== undefined && 'results' in movies)
  if (!isAnswered && lookupFailures.length > 0) return { ...state, ...empty, lookupStatus: 'failed', lookupFailures }
  return { ...state, lookupStatus: 'done', results, movieResults, lookupFailures }
}

export function isInLibrary(series: LookupSeries): boolean {
  return series.seriesId !== null
}

/** A series with one season or none skips the choice of seasons and the choice of the season to search. */
export function hasOneSeason(series: LookupSeries): boolean {
  return series.seasonNumbers.length <= 1
}

/** The label of the add button. It names the search only when the add searches a season. */
export function getAddLabel(searchSeason: number | null): string {
  return searchSeason === null ? 'Add' : 'Add and search'
}

export function canGoToSearchNow(state: AddModalState): boolean {
  return state.monitoredSeasons.length > 0
}

/** Each season of a new series starts checked. The Follow switch starts on for a series that has not ended. */
export function chooseSeries(state: AddModalState, series: LookupSeries): AddModalState {
  const monitoredSeasons = [...series.seasonNumbers]
  return {
    ...state,
    step: hasOneSeason(series) ? 'search' : 'seasons',
    chosen: series,
    chosenMovie: null,
    monitoredSeasons,
    isFollowed: series.status !== 'ended',
    ...DEFAULT_NYAA,
    searchSeason: monitoredSeasons[0] ?? null,
    addError: null,
  }
}

/** The nyaa switch and its priority show only for an anime that the owner follows. */
export function asksAboutNyaa(state: AddModalState): boolean {
  return state.chosen?.isAnime === true && state.isFollowed
}

/** The message about the nyaa priority, or nothing. A hidden field blocks nothing. */
export function getNyaaPriorityError(state: AddModalState): string | null {
  return asksAboutNyaa(state) ? getPriorityError(state.nyaaPriorityText) : null
}

export function setNyaaEnabled(state: AddModalState, isNyaaEnabled: boolean): AddModalState {
  return { ...state, isNyaaEnabled }
}

export function setNyaaPriorityText(state: AddModalState, nyaaPriorityText: string): AddModalState {
  return { ...state, nyaaPriorityText }
}

/** The Follow switch starts on for a movie that is not released yet. */
export function isMovieFollowedByDefault(status: string): boolean {
  return ['tba', 'announced', 'inCinemas'].includes(status)
}

/** A movie skips the steps 2 and 3, so step 1 shows its Follow switch and "Add and search". */
export function chooseMovie(state: AddModalState, movie: LookupMovie): AddModalState {
  return {
    ...state,
    step: 'search',
    chosen: null,
    chosenMovie: movie,
    monitoredSeasons: [],
    isFollowed: isMovieFollowedByDefault(movie.status),
    searchSeason: null,
    addError: null,
  }
}

export function toggleSeason(state: AddModalState, seasonNumber: number): AddModalState {
  const others = state.monitoredSeasons.filter((item) => item !== seasonNumber)
  const isChecked = others.length !== state.monitoredSeasons.length
  const monitoredSeasons = isChecked ? others : [...others, seasonNumber].sort((first, second) => first - second)
  return { ...state, monitoredSeasons }
}

export function setFollowed(state: AddModalState, isFollowed: boolean): AddModalState {
  return { ...state, isFollowed }
}

/**
 * The season to search stays when it is still checked. Else the first checked season is the season to search.
 * An invalid nyaa priority of a shown field keeps the modal on its step.
 */
export function goToSearchNow(state: AddModalState): AddModalState {
  if (getNyaaPriorityError(state) !== null) return state
  const isKept = state.searchSeason !== null && state.monitoredSeasons.includes(state.searchSeason)
  return { ...state, step: 'searchNow', searchSeason: isKept ? state.searchSeason : (state.monitoredSeasons[0] ?? null) }
}

export function goBack(state: AddModalState): AddModalState {
  if (state.step === 'searchNow') return { ...state, step: 'seasons', addError: null }
  return { ...state, step: 'search', chosen: null, chosenMovie: null, addError: null }
}

export function pickSeason(state: AddModalState, seasonNumber: number | undefined): AddModalState {
  return seasonNumber === undefined ? state : { ...state, searchSeason: seasonNumber }
}

export function startAdd(state: AddModalState): AddModalState {
  return { ...state, isAdding: true, addError: null }
}

/**
 * A failed add keeps the modal open with the error. An add with a search goes to the release search of the season.
 * An add without a search closes the modal.
 */
export function applyAddResult(
  state: AddModalState,
  result: RequestResult<{ seriesId: number }>,
  isSearching: boolean,
): AddModalState {
  if (!state.isOpen) return state
  if ('errorText' in result) return { ...state, isAdding: false, addError: result.errorText }
  const added = { ...state, isAdding: false }
  if (!isSearching || state.searchSeason === null) return closeAddModal(added)
  const target = { seriesId: result.answer.seriesId, seasonNumber: state.searchSeason }
  return { ...added, step: 'releases', search: startSearch(state.search, target) }
}

/** A failed add keeps the modal open with the error. An added movie goes to its release search. */
export function applyMovieAddResult(state: AddModalState, result: RequestResult<{ movieId: number }>): AddModalState {
  if (!state.isOpen) return state
  if ('errorText' in result) return { ...state, isAdding: false, addError: result.errorText }
  const search = startSearch(state.search, { movieId: result.answer.movieId })
  return { ...state, isAdding: false, step: 'releases', search }
}

/**
 * 'Search again' starts a new search of the same season or of the same movie. A change of the owner's search titles
 * also starts one, and the new titles show until its answer.
 */
export function restartAddSearch(state: AddModalState, ownerTitles?: readonly string[]): AddModalState {
  const { search } = state
  if (search === null) return state
  const current = ownerTitles === undefined ? search : applyOwnerTitles(search, ownerTitles)
  return { ...state, search: startSearch(current, search.target) }
}

export function applyAddSearchResult(
  state: AddModalState,
  requestNumber: number,
  result: ReleaseSearchResult | TitleStoreFailure,
): AddModalState {
  return { ...state, search: applySearchResult(state.search, requestNumber, result) }
}

/** The modal leaves the screen for the preview of a release. */
export function startPreview(state: AddModalState): AddModalState {
  return { ...state, isPreviewing: true }
}

/** A started download closes the modal. A canceled preview shows step 4 again. */
export function endPreview(state: AddModalState, isDownloaded: boolean): AddModalState {
  if (!state.isPreviewing) return state
  return isDownloaded ? closeAddModal(state) : { ...state, isPreviewing: false }
}

export function showMoreAddReleases(state: AddModalState): AddModalState {
  return state.search === null ? state : { ...state, search: showMoreReleases(state.search) }
}

export type AddSeries = (json: AddSeriesRequest) => Promise<RequestResult<{ seriesId: number }>>

/**
 * Adds the chosen series to Sonarr with its checked seasons and the Follow switch. An anime that the owner follows
 * also sends the nyaa switch and the nyaa priority. A text that is no priority sends nothing.
 */
export async function sendAdd(state: AddModalState, addSeries: AddSeries): Promise<RequestResult<{ seriesId: number }>> {
  const { chosen, monitoredSeasons, isFollowed } = state
  if (chosen === null) return { errorText: 'Choose a series first.' }
  const nyaaPriority = parsePriority(state.nyaaPriorityText)
  if (asksAboutNyaa(state) && 'errorText' in nyaaPriority) return { errorText: nyaaPriority.errorText }
  const nyaa =
    asksAboutNyaa(state) && 'priority' in nyaaPriority
      ? { nyaaPriority: nyaaPriority.priority, isNyaaEnabled: state.isNyaaEnabled }
      : {}
  return addSeries({ tvdbId: chosen.tvdbId, monitoredSeasons: [...monitoredSeasons], isFollowed, ...nyaa })
}

export type SendSearchCandidates = (searchNumber: number, isFromAddSearch: boolean) => unknown

/**
 * Skip and the close of the modal store the rows of the add search as candidates. Only an add with the Follow switch
 * on stores them. If the modal closes before the server gives the number of the search, the rows are stored when the
 * number comes.
 */
export function createAddSearchRowStore(sendCandidates: SendSearchCandidates) {
  // The server number is null until the server starts the search.
  let search: { requestNumber: number; serverSearchNumber: number | null; isClosed: boolean } | null = null
  return {
    start(requestNumber: number) {
      search = { requestNumber, serverSearchNumber: null, isClosed: false }
    },
    /** The number of an older search is dropped. */
    setServerNumber(requestNumber: number, serverSearchNumber: number) {
      if (search?.requestNumber !== requestNumber) return
      if (!search.isClosed) {
        search.serverSearchNumber = serverSearchNumber
        return
      }
      sendCandidates(serverSearchNumber, true)
      search = null
    },
    close(isFollowed: boolean) {
      if (search === null) return
      if (isFollowed && search.serverSearchNumber === null) {
        search.isClosed = true
        return
      }
      if (isFollowed && search.serverSearchNumber !== null) sendCandidates(search.serverSearchNumber, true)
      search = null
    },
    /** Drops the search of an open modal. A closed search that waits for its number stays. */
    forget() {
      if (search?.isClosed === false) search = null
    },
  }
}

export type AddMovie = (json: AddMovieRequest) => Promise<RequestResult<{ movieId: number }>>

/** Adds the chosen movie to Radarr with the Follow switch. */
export async function sendMovieAdd(state: AddModalState, addMovie: AddMovie): Promise<RequestResult<{ movieId: number }>> {
  const { chosenMovie, isFollowed } = state
  if (chosenMovie === null) return { errorText: 'Choose a movie first.' }
  return addMovie({ tmdbId: chosenMovie.tmdbId, isFollowed })
}
