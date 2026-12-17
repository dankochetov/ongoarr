import { sendSearchProgressRequest, sendSearchRequest, sendSearchTitlesRequest } from './api'
import type { FollowedSeries, ProviderStatus, Release, ReleaseSearchRequest, ReleaseSearchResult } from './api'
import type { ToastContent } from './components/Toast'
import { formatSeasonName, getSeriesTitle } from './formats'
import { removeRepeatedTitles } from '../shared/titles'
import type { MapperInput } from './mapper-state'

/** One season of a series, or one movie. */
export type SearchTarget = { seriesId: number; seasonNumber: number } | { movieId: number }

/** The release search of the sheet. A closed sheet keeps its content for the time of its exit animation. */
export type ReleaseSearch = {
  isOpen: boolean
  target: SearchTarget
  /** Rises with every search, so that the answer of an older search is dropped. */
  requestNumber: number
  status: 'loading' | 'done' | 'failed'
  /** One status for each provider. It changes while the search runs. */
  providers: readonly ProviderStatus[]
  missingCodes: readonly string[]
  /** True for the search of a movie that has a file. */
  hasMovieFile: boolean
  /** The search titles of the target in the order of the queries. The list is empty until the first answer. */
  searchTitles: readonly string[]
  /** The search titles that the owner added. They are also in the search titles. */
  ownerTitles: readonly string[]
  /** The releases in the order of the answer. They come when every provider ended. */
  releases: readonly Release[]
  recommendedId: number | null
  /** The count of releases from the top of the list that the sheet shows. */
  shownCount: number
  errorText: string | null
}

/** The count of releases that the sheet shows before 'Show more'. */
export const FIRST_SCREEN_RELEASE_COUNT = 20

function isSameTarget(first: SearchTarget, second: SearchTarget): boolean {
  if ('movieId' in first) return 'movieId' in second && first.movieId === second.movieId
  return 'seriesId' in second && first.seriesId === second.seriesId && first.seasonNumber === second.seasonNumber
}

/**
 * Opens the sheet for one season of a series or for one movie, and for 'Search again'. The search before it gives
 * its request number, so that the new search gets the next number. A search of the same target also keeps the search
 * titles until the new answer.
 */
export function startSearch(current: ReleaseSearch | null, target: SearchTarget): ReleaseSearch {
  const isSame = current !== null && isSameTarget(current.target, target)
  return {
    isOpen: true,
    target,
    requestNumber: (current?.requestNumber ?? 0) + 1,
    status: 'loading',
    providers: [],
    missingCodes: [],
    hasMovieFile: false,
    searchTitles: isSame ? current.searchTitles : [],
    ownerTitles: isSame ? current.ownerTitles : [],
    releases: [],
    recommendedId: null,
    shownCount: FIRST_SCREEN_RELEASE_COUNT,
    errorText: null,
  }
}

export function getShownReleases(search: Pick<ReleaseSearch, 'releases' | 'shownCount'>): readonly Release[] {
  return search.releases.slice(0, search.shownCount)
}

/** Adds the other releases below the shown releases. The order of the answer stays. */
export function showMoreReleases(search: ReleaseSearch): ReleaseSearch {
  return { ...search, shownCount: search.releases.length }
}

/** The key of the error text of a failed search. Each search has its own key, so its long error starts short. */
export function getSearchErrorKey(requestNumber: number): string {
  return `release-search-${requestNumber}-error`
}

type FailedProvider = Extract<ProviderStatus, { state: 'failed' }>

export function getFailedProviders(providers: readonly ProviderStatus[]): FailedProvider[] {
  return providers.flatMap((status) => (status.state === 'failed' ? [status] : []))
}

type ProviderFailure = { provider: ProviderStatus['provider']; errorText: string }

/** The failed providers and the providers that answered through their fallback after a failed read. */
export function getProviderFailures(providers: readonly ProviderStatus[]): ProviderFailure[] {
  return providers.flatMap((status) =>
    status.state === 'reading' || status.errorText === undefined ? [] : [{ provider: status.provider, errorText: status.errorText }],
  )
}

/** The error texts of the failed providers, each one after the name of its provider. */
export function formatProviderFailures(failures: readonly ProviderFailure[]): string {
  return failures.map((status) => `${status.provider}: ${status.errorText}`).join(' ')
}

/** The key of the notice text of the providers that failed in a search that other providers answered. */
export function getProviderFailureKey(requestNumber: number): string {
  return `release-search-${requestNumber}-provider-failure`
}

export function closeSearch(search: ReleaseSearch): ReleaseSearch {
  return { ...search, isOpen: false }
}

/**
 * Applies one answer of a running search. The result of an older search and the result for a closed sheet are
 * dropped. A search that ended takes no later answer, so an older answer cannot replace its result.
 * A search in which every provider failed shows the failures as its error.
 */
export function applySearchResult(
  search: ReleaseSearch | null,
  requestNumber: number,
  result: ReleaseSearchResult | TitleStoreFailure,
): ReleaseSearch | null {
  if (search === null || !search.isOpen || requestNumber !== search.requestNumber || search.status !== 'loading') {
    return search
  }
  if ('errorText' in result) return { ...search, ...result, status: 'failed' }
  const { providers, result: answer } = result.answer
  if (answer === null) return { ...search, providers }
  const { missingCodes, hasMovieFile, searchTitles, ownerTitles, releases, recommendedId } = answer
  const failures = getFailedProviders(providers)
  if (providers.length > 0 && failures.length === providers.length) {
    const errorText = formatProviderFailures(failures)
    return { ...search, providers, searchTitles, ownerTitles, status: 'failed', errorText }
  }
  return {
    ...search,
    providers,
    status: 'done',
    missingCodes,
    hasMovieFile,
    searchTitles,
    ownerTitles,
    releases,
    recommendedId,
  }
}

/**
 * Shows the stored titles of the owner before the next answer. The titles of the owner come first, then the other
 * search titles of the last answer.
 */
export function applyOwnerTitles(search: ReleaseSearch, ownerTitles: readonly string[]): ReleaseSearch {
  const otherTitles = search.searchTitles.filter((title) => !search.ownerTitles.includes(title))
  return { ...search, ownerTitles, searchTitles: removeRepeatedTitles([...ownerTitles, ...otherTitles]) }
}

/**
 * Gives a release the values that its preview read from the file list. The release keeps its place, because the
 * order of a search stays fixed after the answer.
 */
export function applyPreviewRelease(search: ReleaseSearch | null, release: Release): ReleaseSearch | null {
  if (search === null || !search.releases.some((item) => item.id === release.id)) return search
  const releases = search.releases.map((item) => (item.id === release.id ? release : item))
  // Only the first release can be the recommended release, and a broken rule can appear or end after a preview.
  const isFirst = search.releases[0]?.id === release.id
  const recommendedId = !isFirst ? search.recommendedId : release.brokenRule === null ? release.id : null
  return { ...search, releases, recommendedId }
}

/** The pause between two requests for the progress of a search. */
const PROGRESS_PAUSE_MILLISECONDS = 1000

type SearchRequests = {
  sendSearch: typeof sendSearchRequest
  sendProgress: typeof sendSearchProgressRequest
  pause: () => Promise<void>
}

const PAGE_REQUESTS: SearchRequests = {
  sendSearch: sendSearchRequest,
  sendProgress: sendSearchProgressRequest,
  pause: () => new Promise((resolve) => setTimeout(resolve, PROGRESS_PAUSE_MILLISECONDS)),
}

/** A failed store of the owner's search titles. The search titles are the titles from before the change. */
export type TitleStoreFailure = Pick<ReleaseSearch, 'searchTitles' | 'ownerTitles'> & { errorText: string }

// The stores run one after another, so that the server gets the changes in the order of the clicks.
let lastTitleStore: Promise<unknown> = Promise.resolve()

/**
 * Stores the owner's search titles of the target, then starts a fresh search. The server reads the stored titles at
 * the start of a search, so the store comes first. A change that is no longer current after its store starts no
 * search. A failed store starts no search, and its result gives back the search titles from before the change.
 */
export async function runTitleChange(
  before: Pick<ReleaseSearch, 'target' | 'searchTitles' | 'ownerTitles'>,
  ownerTitles: readonly string[],
  onResult: (result: ReleaseSearchResult | TitleStoreFailure) => void,
  onStarted: (searchNumber: number) => void,
  isCurrent: () => boolean,
  requests: SearchRequests = PAGE_REQUESTS,
  sendTitles: typeof sendSearchTitlesRequest = sendSearchTitlesRequest,
): Promise<void> {
  const { target } = before
  const item = 'movieId' in target ? { movieId: target.movieId } : { seriesId: target.seriesId }
  const store = lastTitleStore.then(() => sendTitles({ ...item, titles: [...ownerTitles] }))
  lastTitleStore = store
  const stored = await store
  if (!isCurrent()) return
  if ('errorText' in stored) {
    const errorText = `The service did not store the search titles. ${stored.errorText}`
    onResult({ errorText, searchTitles: before.searchTitles, ownerTitles: before.ownerTitles })
    return
  }
  await runReleaseSearch({ ...target, isFresh: true }, onResult, onStarted, isCurrent, requests)
}

/**
 * Starts a search on the server and asks for its progress until every provider ended. The number of the search on
 * the server goes to the caller when the server starts the search, also for a search that is no longer current.
 * The progress requests stop when the search is no longer the current search of the page.
 */
export async function runReleaseSearch(
  request: ReleaseSearchRequest,
  onResult: (result: ReleaseSearchResult) => void,
  onStarted: (searchNumber: number) => void,
  isCurrent: () => boolean,
  { sendSearch, sendProgress, pause }: SearchRequests = PAGE_REQUESTS,
): Promise<void> {
  const started = await sendSearch(request)
  if ('errorText' in started) {
    onResult(started)
    return
  }
  const { searchNumber } = started.answer
  onStarted(searchNumber)
  while (isCurrent()) {
    const result = await sendProgress(searchNumber)
    onResult(result)
    if ('errorText' in result || result.answer.result !== null) return
    await pause()
  }
}

export type ReleasePreview =
  | { kind: 'mapper'; seriesId: number; input: MapperInput }
  | { kind: 'movie'; movieId: number; releaseId: number }

/**
 * What the page opens for a result of the search: the mapper for a series, or the movie preview for a movie. A
 * search result carries its series, and the mapper gets the id of the result and no link.
 */
export function getReleasePreview(search: ReleaseSearch, releaseId: number): ReleasePreview | null {
  const release = search.releases.find((item) => item.id === releaseId)
  if (release === undefined) return null
  const { id, provider, isMagnet } = release
  const { target } = search
  if ('movieId' in target) return { kind: 'movie', movieId: target.movieId, releaseId: id }
  const { seriesId, seasonNumber } = target
  const isReplacement = search.missingCodes.length === 0
  return { kind: 'mapper', seriesId, input: { kind: 'searchResult', id, provider, isMagnet, seasonNumber, isReplacement } }
}

/**
 * The season that 'Find another release' of a card searches: the first season with a missing episode, or else
 * the last season of the card. A card without a season has none.
 */
export function getSeasonToSearch(series: Pick<FollowedSeries, 'strips'>): number | null {
  const withMissingEpisode = series.strips.find((strip) =>
    strip.episodes.some((episode) => episode.status === 'missing'),
  )
  return (withMissingEpisode ?? series.strips.at(-1))?.seasonNumber ?? null
}

/** The reason that a card without a season strip gives for having nothing to search. */
export const NO_SEASON_REASON = 'no episode of its sources is mapped yet'

/** The toast for 'Find another release' on a card without a season. */
export function buildNoSeasonToast(seriesTitle: string | null): ToastContent {
  const message =
    `${getSeriesTitle(seriesTitle)} has no season to search, because ${NO_SEASON_REASON}. ` +
    'Map an episode of a source, then search again.'
  return { message, tone: 'bad', icon: 'alert' }
}

/** The title of the sheet and the label of a palette row, for example 'Moonlit Harbor, season 2'. */
export function getSearchTitle(seriesTitle: string | null, seasonNumber: number): string {
  return `${getSeriesTitle(seriesTitle)}, ${formatSeasonName(seasonNumber).toLowerCase()}`
}
