import { hc } from 'hono/client'
import type { InferRequestType, InferResponseType } from 'hono/client'
import type { AppType } from '../server/app'
import { sendRequest } from './request-errors'
import type { RequestResult } from './request-errors'

export const client = hc<AppType>('/')

export type { EpisodeStatus } from '../shared/episodes'

export type StateAnswer = InferResponseType<typeof client.api.state.$get, 200>
export type NewerRelease = NonNullable<StateAnswer['newerRelease']>
export type FollowedSeries = StateAnswer['followedSeries'][number]
export type Source = FollowedSeries['sources'][number]
export type Candidate = FollowedSeries['candidates'][number]
export type Job = StateAnswer['jobs'][number]
export type Strip = FollowedSeries['strips'][number]
export type FollowedMovie = NonNullable<StateAnswer['followedMovies']>[number]
export type MovieState = FollowedMovie['state']
export type MovieFileFacts = NonNullable<FollowedMovie['file']>

export type PreviewAnswer = InferResponseType<typeof client.api.preview.$post, 200>
export type PreviewFile = PreviewAnswer['files'][number]
export type PreviewRequest = InferRequestType<typeof client.api.preview.$post>['json']

export type MoveDirection = InferRequestType<typeof client.api.sources.move.$post>['json']['direction']

/** The result of the check of one source. Both check requests answer with a list of these. */
export type CheckResult = InferResponseType<typeof client.api.check.$post, 200>['results'][number]

export type PreviewResult = RequestResult<PreviewAnswer>

export function sendPreviewRequest(json: PreviewRequest): Promise<PreviewResult> {
  return sendRequest(() => client.api.preview.$post({ json }))
}

export type DownloadRequest = InferRequestType<typeof client.api.download.$post>['json']
export type DownloadAnswer = InferResponseType<typeof client.api.download.$post, 200>

export type DownloadResult = RequestResult<DownloadAnswer>

export function sendDownloadRequest(json: DownloadRequest): Promise<DownloadResult> {
  return sendRequest(() => client.api.download.$post({ json }))
}

export type ListedTorrent = InferResponseType<typeof client.api.torrents.$get, 200>[number]

export type TorrentListResult = RequestResult<ListedTorrent[]>

export function sendTorrentListRequest(): Promise<TorrentListResult> {
  return sendRequest(() => client.api.torrents.$get())
}

export type ReleaseSearchRequest = InferRequestType<typeof client.api.search.$post>['json']
export type SearchProgress = InferResponseType<(typeof client.api.search)[':searchNumber']['$get'], 200>
export type ProviderStatus = SearchProgress['providers'][number]
export type ReleaseSearchAnswer = NonNullable<SearchProgress['result']>
export type Release = ReleaseSearchAnswer['releases'][number]

export type ReleaseSearchResult = RequestResult<SearchProgress>

export function sendSearchRequest(json: ReleaseSearchRequest): Promise<RequestResult<{ searchNumber: number }>> {
  return sendRequest(() => client.api.search.$post({ json }))
}

export type SearchTitlesRequest = InferRequestType<(typeof client.api)['search-titles']['$post']>['json']

export function sendSearchTitlesRequest(json: SearchTitlesRequest): Promise<RequestResult<{ ok: boolean }>> {
  return sendRequest(() => client.api['search-titles'].$post({ json }))
}

export function sendSearchProgressRequest(searchNumber: number): Promise<ReleaseSearchResult> {
  return sendRequest(() => client.api.search[':searchNumber'].$get({ param: { searchNumber: String(searchNumber) } }))
}

/**
 * Asks the service to store the rows of a skipped or closed search as candidates. The service stores rows only for a
 * followed item. Rows of the add search get the mark that keeps them from a download on their own.
 */
export function sendSearchCandidatesRequest(searchNumber: number, isFromAddSearch: boolean): Promise<RequestResult<{ ok: boolean }>> {
  return sendRequest(() => client.api.candidates.search.$post({ json: { searchNumber, isFromAddSearch } }))
}

export type LookupAnswer = InferResponseType<typeof client.api.lookup.$get, 200>
type SeriesLookupPart = NonNullable<LookupAnswer['series']>
export type LookupSeries = Extract<SeriesLookupPart, { results: unknown }>['results'][number]
type MovieLookupPart = NonNullable<LookupAnswer['movies']>
export type LookupMovie = Extract<MovieLookupPart, { results: unknown }>['results'][number]

/** The libraries to look up. The answer has one part for each library that is on. */
export type LookupKinds = { isSeriesOn: boolean; areMoviesOn: boolean }

export function sendLookupRequest(term: string, kinds: LookupKinds): Promise<RequestResult<LookupAnswer>> {
  const series = kinds.isSeriesOn ? 'true' : 'false'
  const movies = kinds.areMoviesOn ? 'true' : 'false'
  return sendRequest(() => client.api.lookup.$get({ query: { term, series, movies } }))
}

export type AddSeriesRequest = InferRequestType<typeof client.api.add.series.$post>['json']

export function sendAddSeriesRequest(json: AddSeriesRequest): Promise<RequestResult<{ seriesId: number }>> {
  return sendRequest(() => client.api.add.series.$post({ json }))
}

export type AddMovieRequest = InferRequestType<typeof client.api.add.movie.$post>['json']

export function sendAddMovieRequest(json: AddMovieRequest): Promise<RequestResult<{ movieId: number }>> {
  return sendRequest(() => client.api.add.movie.$post({ json }))
}

export type MoviePreviewAnswer = InferResponseType<typeof client.api.preview.movie.$post, 200>
export type MoviePreviewFile = MoviePreviewAnswer['files'][number]

/** A search result or a candidate of the movie. */
export type MoviePreviewInput = Extract<
  InferRequestType<typeof client.api.preview.movie.$post>['json']['input'],
  { kind: 'searchResult' | 'candidate' }
>

export function sendMoviePreviewRequest(movieId: number, input: MoviePreviewInput): Promise<RequestResult<MoviePreviewAnswer>> {
  return sendRequest(() => client.api.preview.movie.$post({ json: { movieId, input } }))
}

export type MovieDownloadRequest = InferRequestType<typeof client.api.download.movie.$post>['json']
export type MovieDownloadAnswer = InferResponseType<typeof client.api.download.movie.$post, 200>

export function sendMovieDownloadRequest(json: MovieDownloadRequest): Promise<RequestResult<MovieDownloadAnswer>> {
  return sendRequest(() => client.api.download.movie.$post({ json }))
}

export type LibraryAnswer = InferResponseType<typeof client.api.library.$get, 200>
export type LibrarySeriesTile = LibraryAnswer['series'][number]
export type LibraryMoviesPart = NonNullable<LibraryAnswer['movies']>
export type LibraryMovieTile = Extract<LibraryMoviesPart, { tiles: unknown }>['tiles'][number]

export function sendLibraryRequest(): Promise<RequestResult<LibraryAnswer>> {
  return sendRequest(() => client.api.library.$get())
}

export type SettingsAnswer = InferResponseType<typeof client.api.settings.$get, 200>

export function sendSettingsRequest(): Promise<RequestResult<SettingsAnswer>> {
  return sendRequest(() => client.api.settings.$get())
}

export type TestSettingsRequest = InferRequestType<typeof client.api.settings.test.$post>['json']
export type ConnectionTestResult = InferResponseType<typeof client.api.settings.test.$post, 200>

export function sendTestSettingsRequest(json: TestSettingsRequest): Promise<RequestResult<ConnectionTestResult>> {
  return sendRequest(() => client.api.settings.test.$post({ json }))
}

export type TestNotificationsRequest = InferRequestType<(typeof client.api.settings)['test-notifications']['$post']>['json']

export function sendTestNotificationsRequest(json: TestNotificationsRequest): Promise<RequestResult<ConnectionTestResult>> {
  return sendRequest(() => client.api.settings['test-notifications'].$post({ json }))
}

export type SettingsOptionsAnswer = InferResponseType<typeof client.api.settings.options.$get, 200>

export function sendSettingsOptionsRequest(): Promise<RequestResult<SettingsOptionsAnswer>> {
  return sendRequest(() => client.api.settings.options.$get())
}

export type SaveSettingsRequest = InferRequestType<typeof client.api.settings.$post>['json']

export type SaveSettingsAnswer = InferResponseType<typeof client.api.settings.$post, 200>

export function sendSaveSettingsRequest(json: SaveSettingsRequest): Promise<RequestResult<SaveSettingsAnswer>> {
  return sendRequest(() => client.api.settings.$post({ json }))
}

export type SeriesDetail = InferResponseType<(typeof client.api.library.series)[':seriesId']['$get'], 200>
export type DetailStrip = SeriesDetail['strips'][number]

export function sendSeriesDetailRequest(seriesId: number): Promise<RequestResult<SeriesDetail>> {
  return sendRequest(() => client.api.library.series[':seriesId'].$get({ param: { seriesId: String(seriesId) } }))
}

export type MovieDetail = InferResponseType<(typeof client.api.library.movies)[':movieId']['$get'], 200>

export function sendMovieDetailRequest(movieId: number): Promise<RequestResult<MovieDetail>> {
  return sendRequest(() => client.api.library.movies[':movieId'].$get({ param: { movieId: String(movieId) } }))
}

/** The page loads an image with an image element and not through the typed client. */
export function getPosterUrl(seriesId: number): string {
  return `/api/image/series/${seriesId}/poster`
}

export function getBackdropUrl(seriesId: number): string {
  return `/api/image/series/${seriesId}/backdrop`
}

export function getMoviePosterUrl(movieId: number): string {
  return `/api/image/movie/${movieId}/poster`
}

export function getMovieBackdropUrl(movieId: number): string {
  return `/api/image/movie/${movieId}/backdrop`
}
