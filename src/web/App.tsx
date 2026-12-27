import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { ActivitySheet } from './components/ActivitySheet'
import { AddModal } from './components/AddModal'
import { CommandPalette } from './components/CommandPalette'
import { DetailPage } from './components/DetailPage'
import { FollowedMovieCard } from './components/FollowedMovieCard'
import { FollowedSeriesCard } from './components/FollowedSeriesCard'
import { LibraryMovieCard } from './components/LibraryMovieCard'
import { LibraryPage } from './components/LibraryPage'
import { LibrarySeriesCard } from './components/LibrarySeriesCard'
import { MainPage } from './components/MainPage'
import { MapperScreen } from './components/MapperScreen'
import { MoviePreviewDialog } from './components/MoviePreviewDialog'
import { ReleaseSearchSheet } from './components/ReleaseSearchSheet'
import { SeasonSwitches } from './components/SeasonSwitches'
import { SettingsModal } from './components/SettingsModal'
import { SetupModal } from './components/SetupModal'
import { hasOpenDialog } from './components/TopLayerPortal'
import type { ToastContent } from './components/Toast'
import type { ToastData } from './components/ToastStack'
import {
  applyAddResult,
  applyAddSearchResult,
  applyLookupResult,
  applyMovieAddResult,
  closeAddModal,
  createAddSearchRowStore,
  endPreview,
  openAddModal,
  restartAddSearch,
  sendAdd,
  sendMovieAdd,
  showMoreAddReleases,
  startAdd,
  startLookup,
} from './add-modal'
import type { AddModalState } from './add-modal'
import {
  buildCheckNowToast,
  buildRetryToast,
  buildSourceCheckToast,
  findRetryBusyJobId,
  getBusyKey,
} from './actions'
import { addCellKeys, addShownSourceIds, getImportedCellKeys, getJobToasts, removeCellKey } from './answer-changes'
import {
  client,
  getBackdropUrl,
  getMovieBackdropUrl,
  getMoviePosterUrl,
  getPosterUrl,
  sendAddMovieRequest,
  sendAddSeriesRequest,
  sendLookupRequest,
  sendMovieDownloadRequest,
  sendMoviePreviewRequest,
  sendSearchCandidatesRequest,
  sendTorrentListRequest,
} from './api'
import type { Job, MoviePreviewInput, Release, ReleaseSearchResult, StateAnswer } from './api'
import type { SeriesCallbacks, SourceCallbacks } from './cards'
import { COPIED_TOAST, COPY_REFUSED_TOAST, copyText } from './clipboard'
import { UNREADABLE_FILE_TOAST, findTorrentFile } from './dropped-files'
import { getMovieTitle } from './formats'
import { getMovieDetailItem, getSeriesDetailItem } from './library'
import type { LibraryView } from './library'
import { getCandidateInput, getSourceCount } from './mapper-state'
import {
  applyMovieDownloadResult,
  applyMoviePreviewResult,
  buildMovieDownloadToast,
  closeMoviePreview,
  openMoviePreview,
  startMovieDownload,
  toggleMovieFile,
} from './movie-preview'
import type { MoviePreviewState } from './movie-preview'
import {
  NO_TORRENT_LIST,
  applyTorrentListResult,
  buildPaletteRows,
  findSeriesOfSource,
  getChipText,
  getPaletteTarget,
  getTargetOfDrop,
  startTorrentsRequest,
} from './palette'
import type { PaletteAction, PaletteState } from './palette'
import type { PolledState } from './polling'
import {
  applyOwnerTitles,
  applyPreviewRelease,
  applySearchResult,
  buildNoSeasonToast,
  closeSearch,
  getReleasePreview,
  getSearchTitle,
  getSeasonToSearch,
  runReleaseSearch,
  runTitleChange,
  showMoreReleases,
  startSearch,
} from './release-search'
import type { ReleasePreview, ReleaseSearch, SearchTarget, TitleStoreFailure } from './release-search'
import { LIBRARY_PATH, getMovieDetailPath, getSeriesDetailPath } from '../shared/detail-paths'
import { ON_AIR_PATH, useRoute } from './route'
import { applyJump, sortByState } from './series-states'
import type { MovieJump, PageView } from './series-states'
import { loadHiddenReleaseVersion, loadIsJellyfinKeyBannerDismissed, saveHiddenReleaseVersion, saveJellyfinKeyBannerDismissed } from './banner-choice'
import { loadTheme, saveTheme } from './theme'
import { useActions } from './use-actions'
import { useFileDrop } from './use-file-drop'
import { useInstall } from './use-install'
import { useReloadWhenOutdated } from './use-reload-when-outdated'
import { useIsNarrow } from './use-is-narrow'
import { useLibraryData } from './use-library-data'
import { useSettingsScreen } from './use-settings-screen'
import { useSetupScreen } from './use-setup-screen'
import { useMapperSession } from './use-mapper-session'
import { useRemovals } from './use-removals'
import { useStateAnswer } from './use-state-answer'

const getStorage = () => localStorage

const IS_APPLE_PLATFORM = /Mac|iPhone|iPad/.test(navigator.userAgent)

/** Asks the service to store the rows of the sheet search as candidates. Each search sends its rows one time. */
function storeSearchCandidates(serverSearchNumber: RefObject<number | null>) {
  if (serverSearchNumber.current !== null) void sendSearchCandidatesRequest(serverSearchNumber.current, false)
  serverSearchNumber.current = null
}

/** Reads a file as base64 text. The promise is rejected when the browser cannot read the file. */
function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    // The result is a data address, and the base64 text stands after its comma.
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

export function App() {
  const { answer, answerNumber, status, errorText, now, refresh, getLastRequestNumber } = useStateAnswer()
  const [theme, setTheme] = useState(() => loadTheme(getStorage))
  const [isJellyfinKeyBannerDismissed, setIsJellyfinKeyBannerDismissed] = useState(() => loadIsJellyfinKeyBannerDismissed(getStorage))
  const [hiddenReleaseVersion, setHiddenReleaseVersion] = useState(() => loadHiddenReleaseVersion(getStorage))
  const install = useInstall(getStorage)
  const [toasts, setToasts] = useState<ToastData[]>([])
  const nextToastId = useRef(1)
  const [isRetryBusy, setIsRetryBusy] = useState(false)
  const [expandedKeys, setExpandedKeys] = useState<ReadonlySet<string>>(() => new Set())
  const [view, setView] = useState<PageView>({ filter: 'all', jump: null })
  const [movieJump, setMovieJump] = useState<MovieJump | null>(null)
  const [palette, setPalette] = useState<PaletteState>({ isOpen: false, query: '', targetSeriesId: null })
  const [torrentList, setTorrentList] = useState(NO_TORRENT_LIST)
  const [isActivityOpen, setIsActivityOpen] = useState(false)
  const [releaseSearch, setReleaseSearch] = useState<ReleaseSearch | null>(null)
  // The request number of the search in the open sheet. The page asks for the progress of this search only.
  const openSearchNumber = useRef<number | null>(null)
  // The number on the server of the movie search in the open sheet. The close of the sheet stores its rows.
  const sheetMovieSearchNumber = useRef<number | null>(null)
  const [addModal, setAddModal] = useState<AddModalState | null>(null)
  const [moviePreview, setMoviePreview] = useState<MoviePreviewState | null>(null)
  // The request number of the release search in the open add modal. The page asks for the progress of this search only.
  const addSearchNumber = useRef<number | null>(null)
  const [addSearchRows] = useState(() => createAddSearchRowStore(sendSearchCandidatesRequest))
  // Rises with each add and each close of the add modal, so that the result of an add for a closed modal is dropped.
  const addNumber = useRef(0)
  const fileChooserRef = useRef<HTMLInputElement>(null)
  const isNarrow = useIsNarrow()
  const { route, navigate, goBack } = useRoute()
  // The view lives here, so it stays while a detail page is open.
  const [libraryView, setLibraryView] = useState<LibraryView>({ tab: 'series', sort: 'title', filter: '' })
  const libraryData = useLibraryData(route, answerNumber)
  const [isSettingsOpen, setIsSettingsOpen] = useState(false)
  const settingsScreen = useSettingsScreen(isSettingsOpen, () => setIsSettingsOpen(false), () => void refresh())
  const setupScreen = useSetupScreen(() => void refresh())
  const missingNames = answer?.missingSettings.map((setting) => setting.name) ?? []
  // The setup opens by itself one time for each page load, at the first good answer, and never over another layer.
  const hasCheckedSetup = useRef(false)
  useEffect(() => {
    if (answer === null || hasCheckedSetup.current) return
    hasCheckedSetup.current = true
    if (missingNames.length > 0 && !hasOpenDialog()) setupScreen.open(missingNames)
  }, [answer])

  // The earlier applied state answer. The job toasts and the landing of a cell compare each new answer with it.
  const earlierAnswer = useRef<StateAnswer | null>(null)
  const [importedCellKeys, setImportedCellKeys] = useState<ReadonlySet<string>>(() => new Set())
  const [shownSourceIds, setShownSourceIds] = useState<ReadonlySet<number> | null>(null)
  // Each applied answer has a new number, so this comparison runs one time for each applied answer.
  // It runs before the paint, so a cell starts its landing in the paint that shows its new status.
  useLayoutEffect(() => {
    if (answer === null) return
    for (const toast of getJobToasts(earlierAnswer.current, answer)) addToast(toast)
    const cellKeys = getImportedCellKeys(earlierAnswer.current, answer)
    setImportedCellKeys((current) => addCellKeys(current, cellKeys))
    setShownSourceIds((current) => addShownSourceIds(current, answer))
    earlierAnswer.current = answer
  }, [answerNumber])

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  function addToast(content: ToastContent): number {
    const id = nextToastId.current
    nextToastId.current += 1
    setToasts((list) => [...list, { ...content, id }])
    return id
  }

  const { busyKeys, runAction } = useActions((text) => addToast({ message: text, tone: 'bad', icon: 'alert' }), refresh)

  const removals = useRemovals({
    answer,
    answerNumber,
    addToast,
    closeToasts: (toastIds) => setToasts((list) => list.filter((toast) => !toastIds.includes(toast.id))),
    runAction,
    getLastRequestNumber,
    onJump: (seriesId) => startJump(seriesId),
  })
  const { hiddenItems, shownSeries, getShownAnswer } = removals
  useReloadWhenOutdated(answer?.buildId ?? '', answerNumber, busyKeys.size > 0 || removals.hasWaitingRemovals)

  function startJump(seriesId: number, polled?: PolledState) {
    const shown = getShownAnswer(polled)
    if (shown !== null) setView((current) => applyJump(current, shown.followedSeries, shown.jobs, seriesId))
  }

  const mapperSession = useMapperSession({
    answer,
    hiddenItems,
    refresh,
    getShownAnswer: () => getShownAnswer(),
    addToast,
    startJump,
    onOpen: () => setIsActivityOpen(false),
    onLeft: (isDownloaded) => setAddModal((current) => current && endPreview(current, isDownloaded)),
    onPreviewAnswer: (answer) => applySearchRelease(answer.searchRelease),
  })
  const { mapper } = mapperSession

  function retryFailedJob(job: Job) {
    void runAction(
      'retry',
      job.id,
      () => client.api.jobs.retry.$post({ json: { jobId: job.id } }),
      () => addToast(buildRetryToast(job)),
    )
  }

  async function previewDroppedFiles(files: File[], targetSeriesId: number | null) {
    const choice = findTorrentFile(files.map((file) => file.name))
    if (choice === null) return
    if (choice.toast !== null) addToast(choice.toast)
    if (choice.fileIndex === null) return
    const file = files[choice.fileIndex]!
    let data: string
    try {
      data = await readAsBase64(file)
    } catch {
      addToast(UNREADABLE_FILE_TOAST)
      return
    }
    const input = { kind: 'torrentFile', fileName: file.name, data } as const
    await mapperSession.openPreview(input, { kind: 'torrentFile', name: file.name }, targetSeriesId)
  }

  const closePalette = () => setPalette((current) => ({ ...current, isOpen: false }))
  const closeReleaseSearch = () => {
    openSearchNumber.current = null
    storeSearchCandidates(sheetMovieSearchNumber)
    setReleaseSearch((current) => current && closeSearch(current))
  }

  const isFileOverWindow = useFileDrop((files) => {
    // The setup is a modal that no other layer opens over on its own.
    if (setupScreen.isOpen) return
    closePalette()
    setIsActivityOpen(false)
    closeReleaseSearch()
    void previewDroppedFiles(files, getTargetOfDrop(palette))
  })

  function openPalette(query: string, targetSeriesId: number | null) {
    setPalette({ isOpen: true, query, targetSeriesId })
    loadTorrentList()
  }

  function loadTorrentList() {
    const list = startTorrentsRequest(torrentList)
    setTorrentList(list)
    void sendTorrentListRequest().then((result) =>
      setTorrentList((current) => applyTorrentListResult(current, list.requestNumber, result)),
    )
  }

  /** Only a movie search stores its rows on the close of the sheet. */
  function startSheetSearch(search: ReleaseSearch, searchNumber: number) {
    if (openSearchNumber.current === search.requestNumber && 'movieId' in search.target) {
      sheetMovieSearchNumber.current = searchNumber
    }
  }

  function applySheetAnswer(search: ReleaseSearch, result: ReleaseSearchResult | TitleStoreFailure) {
    setReleaseSearch((current) => applySearchResult(current, search.requestNumber, result))
  }

  /** Opens the release search sheet for one season of a series or for a movie. 'Search again' is fresh. */
  function openReleaseSearch(target: SearchTarget, isFresh = false) {
    const search = startSearch(releaseSearch, target)
    setReleaseSearch(search)
    openSearchNumber.current = search.requestNumber
    sheetMovieSearchNumber.current = null
    void runReleaseSearch(
      { ...target, isFresh },
      (result) => applySheetAnswer(search, result),
      (searchNumber) => startSheetSearch(search, searchNumber),
      () => openSearchNumber.current === search.requestNumber,
    )
  }

  function changeSearchTitles(before: ReleaseSearch, ownerTitles: string[]) {
    const search = startSearch(applyOwnerTitles(before, ownerTitles), before.target)
    setReleaseSearch(search)
    openSearchNumber.current = search.requestNumber
    sheetMovieSearchNumber.current = null
    void runTitleChange(
      before,
      ownerTitles,
      (result) => applySheetAnswer(search, result),
      (searchNumber) => startSheetSearch(search, searchNumber),
      () => openSearchNumber.current === search.requestNumber,
    )
  }

  function openReleaseSearchOfCard(seriesId: number) {
    const series = shownSeries.find((item) => item.seriesId === seriesId)
    if (series === undefined) return
    const seasonNumber = getSeasonToSearch(series)
    if (seasonNumber === null) addToast(buildNoSeasonToast(series.title))
    else openReleaseSearch({ seriesId, seasonNumber })
  }

  function openAdd() {
    // A download closes the modal without a store of the rows.
    addSearchRows.forget()
    setAddModal((current) => openAddModal(current))
  }

  function closeAdd() {
    addNumber.current += 1
    addSearchNumber.current = null
    if (addModal !== null) addSearchRows.close(addModal.isFollowed)
    setAddModal((current) => current && closeAddModal(current))
  }

  function lookUp() {
    if (addModal === null) return
    const loading = startLookup(addModal)
    setAddModal(loading)
    void sendLookupRequest(loading.term.trim(), loading.kinds).then((result) =>
      setAddModal((current) => current && applyLookupResult(current, loading.lookupNumber, result)),
    )
  }

  function applyAddSearchAnswer(requestNumber: number, result: ReleaseSearchResult | TitleStoreFailure) {
    setAddModal((current) => current && applyAddSearchResult(current, requestNumber, result))
  }

  function runAddSearch(state: AddModalState, isFresh: boolean) {
    const { search } = state
    if (search === null) return
    addSearchNumber.current = search.requestNumber
    addSearchRows.start(search.requestNumber)
    void runReleaseSearch(
      { ...search.target, isFresh },
      (result) => applyAddSearchAnswer(search.requestNumber, result),
      (searchNumber) => addSearchRows.setServerNumber(search.requestNumber, searchNumber),
      () => addSearchNumber.current === search.requestNumber,
    )
  }

  function changeAddSearchTitles(state: AddModalState, ownerTitles: string[]) {
    const before = state.search
    const next = restartAddSearch(state, ownerTitles)
    if (before === null || next.search === null) return
    const { requestNumber } = next.search
    setAddModal(next)
    addSearchNumber.current = requestNumber
    addSearchRows.start(requestNumber)
    void runTitleChange(
      before,
      ownerTitles,
      (result) => applyAddSearchAnswer(requestNumber, result),
      (searchNumber) => addSearchRows.setServerNumber(requestNumber, searchNumber),
      () => addSearchNumber.current === requestNumber,
    )
  }

  /** The result applies to the state at the start of the add, because the requests carry that state. */
  async function add(isSearching: boolean) {
    if (addModal === null) return
    addNumber.current += 1
    const number = addNumber.current
    const adding = startAdd(addModal)
    setAddModal(adding)
    let next: AddModalState
    if (adding.chosenMovie === null) {
      const result = await sendAdd(adding, sendAddSeriesRequest)
      if ('answer' in result) void refresh()
      next = applyAddResult(adding, result, isSearching)
    } else {
      const result = await sendMovieAdd(adding, sendAddMovieRequest)
      if ('answer' in result) void refresh()
      next = applyMovieAddResult(adding, result)
    }
    if (addNumber.current !== number) return
    setAddModal(next)
    if (next.step === 'releases') runAddSearch(next, false)
  }

  /** A preview of a search result gives its release the values of the file list, in the sheet and in the add modal. */
  function applySearchRelease(release: Release | null) {
    if (release === null) return
    setReleaseSearch((current) => applyPreviewRelease(current, release))
    setAddModal((current) => current && { ...current, search: applyPreviewRelease(current.search, release) })
  }

  /** A series release opens the mapper, and a movie release opens the movie preview. */
  function openReleasePreview(preview: ReleasePreview) {
    if (preview.kind === 'mapper') {
      mapperSession.openMapperOfSeries(preview.input, preview.seriesId)
      return
    }
    openMoviePreviewOf(preview.movieId, { kind: 'searchResult', id: preview.releaseId })
  }

  function openMoviePreviewOf(movieId: number, input: MoviePreviewInput) {
    const opened = openMoviePreview(moviePreview, movieId)
    setMoviePreview(opened)
    void sendMoviePreviewRequest(movieId, input).then((result) => {
      setMoviePreview((current) => current && applyMoviePreviewResult(current, opened.requestNumber, result))
      if ('answer' in result) applySearchRelease(result.answer.searchRelease)
    })
  }

  function downloadMovieCandidate(movieId: number, candidateId: number) {
    openMoviePreviewOf(movieId, { kind: 'candidate', id: candidateId })
  }

  function previewRelease(releaseId: number) {
    const preview = releaseSearch && getReleasePreview(releaseSearch, releaseId)
    if (preview !== null) openReleasePreview(preview)
  }

  /** A canceled movie preview inside the add modal shows its step 4 again. A running download keeps the dialog open. */
  function closeMovieDialog() {
    if (moviePreview?.isDownloading === true) return
    setMoviePreview((current) => current && closeMoviePreview(current))
    setAddModal((current) => current && endPreview(current, false))
  }

  async function downloadMovie() {
    if (moviePreview === null || moviePreview.preview === null) return
    const { preview } = moviePreview
    const downloading = startMovieDownload(moviePreview)
    setMoviePreview(downloading)
    const paths = [...downloading.selectedNames]
    const result = await sendMovieDownloadRequest({ movieId: downloading.movieId, infoHash: preview.infoHash, paths })
    setMoviePreview((current) => current && applyMovieDownloadResult(current, result))
    if ('errorText' in result) return
    addToast(buildMovieDownloadToast(preview.releaseName))
    setAddModal((current) => current && endPreview(current, true))
    void refresh()
  }

  /** The mark 'Mapping needs a check' opens the mapper for its source, which carries its series. */
  function openMapperOfSource(sourceId: number) {
    const seriesId = findSeriesOfSource(sourceId, shownSeries)
    if (seriesId !== null) mapperSession.openMapperOfSeries({ kind: 'source', sourceId }, seriesId)
  }

  function runPaletteAction(action: PaletteAction) {
    const { targetSeriesId } = palette
    if (action.kind === 'chooseFile') fileChooserRef.current?.click()
    else if (action.kind === 'findRelease') openReleaseSearch({ seriesId: action.seriesId, seasonNumber: action.seasonNumber })
    else if (action.kind === 'previewLink') {
      const { url, linkLabel } = action
      void mapperSession.openPreview({ kind: 'link', url, linkLabel }, { kind: 'link', url }, targetSeriesId)
    } else if (action.kind === 'previewTorrent') {
      const { input, infoHash, name } = action
      void mapperSession.openPreview(input, { kind: 'qbittorrent', infoHash, name }, targetSeriesId)
    } else if (action.kind === 'loadTorrentList') loadTorrentList()
    else if (action.kind === 'addSeries') openAdd()
    else if (action.kind === 'openSettings') setIsSettingsOpen(true)
    else {
      // The card of the jump is on the main page.
      navigate(ON_AIR_PATH)
      startJump(action.seriesId)
    }
  }

  const targetSeries = shownSeries.find((series) => series.seriesId === palette.targetSeriesId) ?? null
  // The answer lists no series that Sonarr no longer has, so the release sheet then gets no title and no poster.
  const searchTarget = releaseSearch?.target
  const searchedSeries =
    searchTarget !== undefined && 'seriesId' in searchTarget
      ? answer?.series.find((series) => series.id === searchTarget.seriesId)
      : undefined
  /** A movie that is not followed has its title only in the answer of its detail page. */
  function getSheetTitle(target: SearchTarget): string {
    if ('seriesId' in target) return getSearchTitle(searchedSeries?.title ?? null, target.seasonNumber)
    const followedTitle = answer?.followedMovies?.find((movie) => movie.movieId === target.movieId)?.title
    const detail = libraryData.movieDetail.answer
    return getMovieTitle(followedTitle ?? (detail?.id === target.movieId ? detail.title : null))
  }
  function getSheetPosterUrl(target: SearchTarget): string | undefined {
    if ('movieId' in target) return getMoviePosterUrl(target.movieId)
    return searchedSeries === undefined ? undefined : getPosterUrl(searchedSeries.id)
  }

  const toggleDetails = (key: string) =>
    setExpandedKeys((keys) => {
      const newKeys = new Set(keys)
      if (!newKeys.delete(key)) newKeys.add(key)
      return newKeys
    })

  const onLandingEnd = (cellKey: string) => setImportedCellKeys((current) => removeCellKey(current, cellKey))
  const openDetail = (seriesId: number) => navigate(getSeriesDetailPath(seriesId))
  const openMovieDetail = (movieId: number) => navigate(getMovieDetailPath(movieId))
  const openMovieSearch = (movieId: number) => openReleaseSearch({ movieId })

  /** The actions of a followed series card, on the main page and on its detail page. */
  const cardCallbacks: SourceCallbacks & SeriesCallbacks = {
    onFlashEnd: () => setView((current) => ({ ...current, jump: null })),
    onAddSource: (seriesId) => openPalette('', seriesId),
    onFindMissing: (seriesId, seasonNumber) => openReleaseSearch({ seriesId, seasonNumber }),
    onFindRelease: openReleaseSearchOfCard,
    onUnfollow: (seriesId) => removals.startRemoval({ kind: 'series', seriesId }),
    onRemoveSource: (sourceId) => {
      const seriesId = findSeriesOfSource(sourceId, shownSeries)
      if (seriesId !== null) removals.startRemoval({ kind: 'source', sourceId, seriesId })
    },
    onOpenMapper: openMapperOfSource,
    onToggleDetails: toggleDetails,
    onPauseToggle: (sourceId, isPaused) =>
      void runAction('pause', sourceId, () => client.api.sources.pause.$post({ json: { sourceId, isPaused } })),
    onSavePriority: (sourceId, priority) =>
      runAction('priority', sourceId, () => client.api.sources.priority.$post({ json: { sourceId, priority } })),
    onSaveNyaaPriority: (seriesId, priority) =>
      runAction('nyaaPriority', seriesId, () => client.api.nyaa.$post({ json: { seriesId, priority } })),
    onToggleNyaa: (seriesId, isEnabled) =>
      void runAction('nyaaToggle', seriesId, () => client.api.nyaa.$post({ json: { seriesId, isEnabled } })),
    onCheckNow: (seriesId) => {
      const title = shownSeries.find((series) => series.seriesId === seriesId)?.title ?? null
      void runAction(
        'checkNow',
        seriesId,
        () => client.api.check.$post({ json: { seriesId } }),
        ({ results }) => addToast(buildCheckNowToast(title, results)),
      )
    },
    onCheckSource: (sourceId) =>
      void runAction(
        'check',
        sourceId,
        () => client.api.sources.check.$post({ json: { sourceId } }),
        ({ results: [result] }) => {
          if (result !== undefined) addToast(buildSourceCheckToast(result))
        },
      ),
    onMoveSource: (sourceId, direction) =>
      void runAction('move', sourceId, async () => {
        await removals.sendRemovalsBeforeMove(sourceId)
        return client.api.sources.move.$post({ json: { sourceId, direction } })
      }),
    onCopyLink: async (topicUrl) => addToast((await copyText(topicUrl)) ? COPIED_TOAST : COPY_REFUSED_TOAST),
    onRetryFailedJob: retryFailedJob,
    onOpenDetail: openDetail,
    onPreviewCandidate: (seriesId, candidate) =>
      mapperSession.openMapperOfSeries(getCandidateInput(candidate), seriesId),
    onDismissCandidate: (candidateId) =>
      runAction('dismiss', candidateId, () => client.api.candidates.dismiss.$post({ json: { candidateId } })),
  }

  function followMovie(movieId: number) {
    void runAction('followMovie', movieId, () => client.api.follow.$post({ json: { movieId, isFollowed: true } }))
  }

  const unfollowMovie = (movieId: number) => removals.startRemoval({ kind: 'movie', movieId })

  function followSeries(seriesId: number) {
    void runAction('follow', seriesId, () => client.api.follow.$post({ json: { seriesId, isFollowed: true } }))
  }

  /** The switch shows the change at once. The answer after the request shows what Sonarr has. */
  function monitorSeason(seasonNumber: number, isMonitored: boolean) {
    const series = libraryData.detail.answer
    if (series === null) return
    const monitoredSeasons = series.strips
      .filter((strip) => (strip.seasonNumber === seasonNumber ? isMonitored : strip.isMonitored))
      .map((strip) => strip.seasonNumber)
    libraryData.setSeasonMonitored(seasonNumber, isMonitored)
    void runAction('monitor', series.id, () =>
      client.api.seasons.monitor.$post({ json: { seriesId: series.id, monitoredSeasons } }),
    )
  }

  /** The card content of a detail page: the card of a followed series, or the card of a series that is not followed. */
  function renderDetailCard(seriesId: number) {
    const series = libraryData.detail.answer
    if (series === null || answer === null) return null
    const isMonitorBusy = busyKeys.has(getBusyKey('monitor', seriesId))
    const [followed] = sortByState(
      shownSeries.filter((item) => item.seriesId === seriesId),
      answer.jobs,
    )
    if (followed === undefined) {
      return (
        <LibrarySeriesCard
          series={series}
          now={now}
          isFollowBusy={busyKeys.has(getBusyKey('follow', seriesId))}
          isMonitorBusy={isMonitorBusy}
          onFindMissing={(seasonNumber) => openReleaseSearch({ seriesId, seasonNumber })}
          onFindRelease={() => {
            const seasonNumber = getSeasonToSearch(series)
            if (seasonNumber !== null) openReleaseSearch({ seriesId, seasonNumber })
          }}
          onFollow={() => followSeries(seriesId)}
          onMonitorSeason={monitorSeason}
        />
      )
    }
    return (
      <>
        <FollowedSeriesCard
          series={followed.series}
          downloadingJobs={followed.downloadingJobs}
          failedJobs={followed.failedJobs}
          jumpCount={null}
          expandedKeys={expandedKeys}
          busyKeys={busyKeys}
          shownSourceIds={shownSourceIds}
          importedCellKeys={importedCellKeys}
          onLandingEnd={onLandingEnd}
          now={now}
          getPosterUrl={getPosterUrl}
          isTitleLink={false}
          {...cardCallbacks}
        />
        <SeasonSwitches strips={series.strips} isDisabled={isMonitorBusy} hasCard onChange={monitorSeason} />
      </>
    )
  }

  /** The card content of a movie detail page: the card of a followed movie, or the card of a movie without following. */
  function renderMovieDetailCard(movieId: number) {
    const movie = libraryData.movieDetail.answer
    if (movie === null || answer === null) return null
    const followed = getShownAnswer()?.followedMovies?.find((item) => item.movieId === movieId)
    if (followed === undefined) {
      return (
        <LibraryMovieCard
          movie={movie}
          isFollowBusy={busyKeys.has(getBusyKey('followMovie', movieId))}
          onFindRelease={() => openMovieSearch(movieId)}
          onFollow={() => followMovie(movieId)}
        />
      )
    }
    return (
      <FollowedMovieCard
        movie={followed}
        now={now}
        posterUrl={getMoviePosterUrl(movieId)}
        busyKeys={busyKeys}
        isTitleLink={false}
        onFindRelease={openMovieSearch}
        onUnfollow={unfollowMovie}
        onOpenDetail={openMovieDetail}
        onRetryFailedJob={retryFailedJob}
        onDownloadCandidate={downloadMovieCandidate}
        onDismissCandidate={cardCallbacks.onDismissCandidate}
      />
    )
  }

  function renderLibraryContent() {
    if (route.page === 'library') {
      return (
        <LibraryPage
          tiles={libraryData.library.answer?.series ?? null}
          movies={libraryData.library.answer?.movies}
          errorText={libraryData.library.errorText}
          isRetryBusy={libraryData.isReloading}
          view={libraryView}
          getPosterUrl={getPosterUrl}
          getMoviePosterUrl={getMoviePosterUrl}
          onChangeView={setLibraryView}
          onOpenSeries={openDetail}
          onOpenMovie={openMovieDetail}
          onRetry={libraryData.reload}
        />
      )
    }
    if (route.page === 'seriesDetail') {
      return (
        <DetailPage
          item={libraryData.detail.answer && getSeriesDetailItem(libraryData.detail.answer)}
          kindName="Series"
          errorText={libraryData.detail.errorText}
          isRetryBusy={libraryData.isReloading}
          posterUrl={getPosterUrl(route.seriesId)}
          backdropUrl={getBackdropUrl(route.seriesId)}
          onBack={() => goBack(LIBRARY_PATH)}
          onRetry={libraryData.reload}
        >
          {renderDetailCard(route.seriesId)}
        </DetailPage>
      )
    }
    if (route.page === 'movieDetail') {
      return (
        <DetailPage
          item={libraryData.movieDetail.answer && getMovieDetailItem(libraryData.movieDetail.answer)}
          kindName="Movie"
          errorText={libraryData.movieDetail.errorText}
          isRetryBusy={libraryData.isReloading}
          posterUrl={getMoviePosterUrl(route.movieId)}
          backdropUrl={getMovieBackdropUrl(route.movieId)}
          onBack={() => goBack(LIBRARY_PATH)}
          onRetry={libraryData.reload}
        >
          {renderMovieDetailCard(route.movieId)}
        </DetailPage>
      )
    }
    return null
  }

  return (
    <>
      <MainPage
        state={answer}
        loadStatus={status}
        errorText={errorText}
        now={now}
        theme={theme}
        isApplePlatform={IS_APPLE_PLATFORM}
        filter={view.filter}
        toasts={toasts}
        isRetryBusy={isRetryBusy}
        isFileOverWindow={isFileOverWindow}
        expandedKeys={expandedKeys}
        busyKeys={busyKeys}
        shownSourceIds={shownSourceIds}
        importedCellKeys={importedCellKeys}
        jump={view.jump}
        movieJump={movieJump}
        onJumpToMovie={(movieId) => setMovieJump((current) => ({ movieId, count: (current?.count ?? 0) + 1 }))}
        onMovieFlashEnd={() => setMovieJump(null)}
        hiddenItems={hiddenItems}
        restoredSource={removals.restoredSource}
        getPosterUrl={getPosterUrl}
        getMoviePosterUrl={getMoviePosterUrl}
        onFindMovieRelease={openMovieSearch}
        onUnfollowMovie={unfollowMovie}
        onDownloadMovieCandidate={downloadMovieCandidate}
        onOpenMovieDetail={openMovieDetail}
        onRetry={async () => {
          setIsRetryBusy(true)
          await refresh()
          setIsRetryBusy(false)
        }}
        onToggleTheme={() => {
          const newTheme = theme === 'dark' ? 'light' : 'dark'
          setTheme(newTheme)
          saveTheme(getStorage, newTheme)
        }}
        isJellyfinKeyBannerDismissed={isJellyfinKeyBannerDismissed}
        onDismissJellyfinKeyBanner={() => {
          setIsJellyfinKeyBannerDismissed(true)
          saveJellyfinKeyBannerDismissed(getStorage)
        }}
        hiddenReleaseVersion={hiddenReleaseVersion}
        onHideReleaseBanner={(version) => {
          setHiddenReleaseVersion(version)
          saveHiddenReleaseVersion(getStorage, version)
        }}
        install={install.state}
        onHideInstallBanner={install.hideBanner}
        onPromptInstall={install.prompt}
        onOpenPalette={(query) => openPalette(query, null)}
        onOpenAdd={openAdd}
        onOpenActivity={() => setIsActivityOpen(true)}
        onChangeFilter={(filter) => setView((current) => ({ ...current, filter }))}
        onJump={startJump}
        {...cardCallbacks}
        onLandingEnd={onLandingEnd}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onContinueSetup={() => setupScreen.open(missingNames)}
        onNavigate={navigate}
        currentPage={route.page === 'onAir' ? 'onAir' : 'library'}
        onDismissToast={(id) => {
          setToasts((list) => list.filter((toast) => toast.id !== id))
          removals.endUndoTime(id)
        }}
      >
        {renderLibraryContent()}
      </MainPage>
      <ActivitySheet
        isOpen={isActivityOpen}
        jobs={answer?.jobs ?? null}
        now={now}
        retryBusyJobId={findRetryBusyJobId(answer?.jobs ?? [], busyKeys)}
        onRetry={retryFailedJob}
        onClose={() => setIsActivityOpen(false)}
      />
      <CommandPalette
        isOpen={palette.isOpen}
        query={palette.query}
        chipText={getChipText(palette.query)}
        target={getPaletteTarget(targetSeries, getPosterUrl)}
        rows={buildPaletteRows(palette.query, shownSeries, getPosterUrl, torrentList, targetSeries)}
        onQueryChange={(query) => setPalette((current) => ({ ...current, query }))}
        onRun={runPaletteAction}
        onClearTarget={() => setPalette((current) => ({ ...current, targetSeriesId: null }))}
        onClose={closePalette}
      />
      <SettingsModal {...settingsScreen} newerRelease={answer?.newerRelease ?? null} install={install.state} onPromptInstall={install.prompt} />
      <SetupModal {...setupScreen} />
      {releaseSearch !== null && (
        <ReleaseSearchSheet
          isOpen={releaseSearch.isOpen}
          title={getSheetTitle(releaseSearch.target)}
          posterUrl={getSheetPosterUrl(releaseSearch.target)}
          status={releaseSearch.status}
          providers={releaseSearch.providers}
          missingCodes={releaseSearch.missingCodes}
          isMovie={'movieId' in releaseSearch.target}
          hasMovieFile={releaseSearch.hasMovieFile}
          releases={releaseSearch.releases}
          shownCount={releaseSearch.shownCount}
          recommendedId={releaseSearch.recommendedId}
          error={releaseSearch.errorText}
          requestNumber={releaseSearch.requestNumber}
          expandedKeys={expandedKeys}
          onToggleDetails={toggleDetails}
          onPreview={previewRelease}
          searchTitles={releaseSearch.searchTitles}
          ownerTitles={releaseSearch.ownerTitles}
          onChangeOwnerTitles={(titles) => changeSearchTitles(releaseSearch, titles)}
          onSearchAgain={() => openReleaseSearch(releaseSearch.target, true)}
          onShowMore={() => setReleaseSearch((current) => current && showMoreReleases(current))}
          onClose={closeReleaseSearch}
        />
      )}
      {addModal !== null && (
        <AddModal
          state={addModal}
          expandedKeys={expandedKeys}
          onToggleDetails={toggleDetails}
          onChange={setAddModal}
          onLookup={lookUp}
          onAdd={(isSearching) => void add(isSearching)}
          onSearchAgain={() => {
            const next = restartAddSearch(addModal)
            setAddModal(next)
            runAddSearch(next, true)
          }}
          onChangeOwnerTitles={(titles) => changeAddSearchTitles(addModal, titles)}
          onShowMore={() => setAddModal((current) => current && showMoreAddReleases(current))}
          onPreview={(releaseId) => {
            const preview = addModal.search && getReleasePreview(addModal.search, releaseId)
            if (preview === null) setAddModal((current) => current && endPreview(current, false))
            else openReleasePreview(preview)
          }}
          onOpenDetail={openDetail}
          onOpenMovieDetail={openMovieDetail}
          onClose={closeAdd}
        />
      )}
      {moviePreview !== null && (
        <MoviePreviewDialog
          state={moviePreview}
          expandedKeys={expandedKeys}
          onToggleDetails={toggleDetails}
          onToggleFile={(name) => setMoviePreview((current) => current && toggleMovieFile(current, name))}
          onConfirm={() => void downloadMovie()}
          onClose={closeMovieDialog}
        />
      )}
      <input
        ref={fileChooserRef}
        type="file"
        accept=".torrent"
        hidden
        onChange={(event) => {
          const files = [...(event.target.files ?? [])]
          // The same file can be chosen again only when the field is empty.
          event.target.value = ''
          // The row of the palette closed it, and the closed palette still holds its target.
          void previewDroppedFiles(files, palette.targetSeriesId)
        }}
      />
      <MapperScreen
        state={mapper}
        seriesList={(answer?.series ?? []).map((series) => ({ ...series, posterUrl: getPosterUrl(series.id) }))}
        sourceCount={getSourceCount(shownSeries, mapper?.seriesId ?? null)}
        expandedKeys={expandedKeys}
        isNarrow={isNarrow}
        onToggleDetails={toggleDetails}
        {...mapperSession.screen}
      />
    </>
  )
}
