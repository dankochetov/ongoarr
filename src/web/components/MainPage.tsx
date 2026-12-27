import './MainPage.css'
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { getDownloadingCount, getFailedCount } from '../activity'
import type { FollowedMovie, StateAnswer } from '../api'
import { getSourceNameId } from '../cards'
import type { SeriesCallbacks, SourceCallbacks } from '../cards'
import { sortMoviesByState } from '../movie-states'
import { getAnswerWithoutHiddenItems } from '../removals'
import type { HiddenItems } from '../removals'
import { getFilterCounts, sortByState } from '../series-states'
import type { Filter, Jump, MovieJump } from '../series-states'
import { isBannerShown } from '../install'
import type { InstallState } from '../install'
import type { Theme } from '../theme'
import { Banner } from './Banner'
import { Card } from './Card'
import { ConnectionBanner } from './ConnectionBanner'
import { MissingSettingsBanner } from './MissingSettingsBanner'
import { DropOverlay } from './DropOverlay'
import { EmptyState } from './EmptyState'
import { FilterBar } from './FilterBar'
import { FollowedMovieCard } from './FollowedMovieCard'
import { FollowedSeriesList } from './FollowedSeriesList'
import { InstallDialog } from './InstallDialog'
import { JellyfinInfoDialog } from './JellyfinInfoDialog'
import { Legend } from './Legend'
import { LoadFailure } from './LoadFailure'
import { SectionHeader } from './SectionHeader'
import { Timeline } from './Timeline'
import { ToastStack } from './ToastStack'
import type { ToastData } from './ToastStack'
import { TopBar } from './TopBar'
import { isFocusLost, useFocusFallback } from './use-focus-fallback'
import { usePaletteShortcuts } from './use-palette-shortcuts'

type MainPageProps = {
  /** The last state answer, or nothing before the first answer. */
  state: StateAnswer | null
  loadStatus: 'loading' | 'loaded' | 'failed'
  /** The error text of the last state request when it failed. */
  errorText: string | null
  now: Date
  theme: Theme
  /** Selects the key hint of the command field. */
  isApplePlatform: boolean
  filter: Filter
  toasts: readonly ToastData[]
  isRetryBusy: boolean
  /** True while a drag that carries files is over the window. */
  isFileOverWindow: boolean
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
  /** The last jump to the card of a movie, until the highlight of that card ends. */
  movieJump: MovieJump | null
  /** The owner dismissed the banner for a missing Jellyfin key in this browser. */
  isJellyfinKeyBannerDismissed: boolean
  onDismissJellyfinKeyBanner: () => void
  /** The version whose release banner the owner hid in this browser. */
  hiddenReleaseVersion: string | null
  onHideReleaseBanner: (version: string) => void
  install: InstallState
  onHideInstallBanner: () => void
  onPromptInstall: () => Promise<boolean>
  /** The followed series and the sources that a removal hides. */
  hiddenItems: HiddenItems
  /** The source whose row returned after 'Undo'. Each 'Undo' gives a new object. */
  restoredSource: { sourceId: number } | null
  getPosterUrl: (seriesId: number) => string
  getMoviePosterUrl: (movieId: number) => string
  onRetry: () => void
  onToggleTheme: () => void
  /** Opens the command palette with a text for its text field: a pasted link, or an empty text. */
  onOpenPalette: (query: string) => void
  onOpenAdd: () => void
  onOpenActivity: () => void
  onChangeFilter: (filter: Filter) => void
  onJump: (seriesId: number) => void
  onJumpToMovie: (movieId: number) => void
  onMovieFlashEnd: () => void
  onDismissToast: (id: number) => void
  onOpenSettings: () => void
  /** Opens the setup again at the first required step that is not done. */
  onContinueSetup: () => void
  onNavigate: (path: string) => void
  onFindMovieRelease: (movieId: number) => void
  onUnfollowMovie: (movieId: number) => void
  onDownloadMovieCandidate: (movieId: number, candidateId: number) => void
  onOpenMovieDetail: (movieId: number) => void
  currentPage: 'onAir' | 'library'
  /** The content of the Library page or of a detail page. */
  children?: ReactNode
} & SourceCallbacks &
  SeriesCallbacks

const FOLLOWED_SERIES_TITLE_ID = 'followed-series-title'
const FOLLOWED_MOVIES_TITLE_ID = 'followed-movies-title'
const NO_MOVIES: readonly FollowedMovie[] = []
const RECYCLE_BIN_KEY = 'recycle-bin'
const JELLYFIN_KEY = 'jellyfin'

export function MainPage(props: MainPageProps) {
  const { loadStatus, errorText, now, theme, filter, toasts, isRetryBusy, getPosterUrl, restoredSource } = props
  // Every value below is derived from the state without the hidden items.
  const state = props.state === null ? null : getAnswerWithoutHiddenItems(props.state, props.hiddenItems)
  const hasAnswer = state !== null
  const hasFailed = loadStatus === 'failed'
  const isFirstLoadFailed = hasFailed && !hasAnswer
  // The retry button disappears with the first good answer. The focus then goes to the main part.
  const mainRef = useRef<HTMLElement>(null)
  const focusHandlers = useFocusFallback(() => mainRef.current)
  const filterRef = useRef<HTMLDivElement>(null)
  const followedSeries = state?.followedSeries ?? []
  const missingSettings = state?.missingSettings ?? []
  // While a setting is missing, the service reads no recycle bin path, and the banner for it would repeat the cause.
  const recycleBinBanner = state === null || missingSettings.length > 0 ? null : getRecycleBinBanner(state.librariesWithoutRecycleBin)
  const jellyfinBanner = state === null ? null : getJellyfinBanner(state.jellyfinProblem)
  const newerRelease = state?.newerRelease ?? null
  const isReleaseBannerShown = newerRelease !== null && newerRelease.version !== props.hiddenReleaseVersion
  const [isJellyfinInfoOpen, setIsJellyfinInfoOpen] = useState(false)
  const [isInstallOpen, setIsInstallOpen] = useState(false)
  const cards = sortByState(followedSeries, state?.jobs ?? [])

  usePaletteShortcuts(props.onOpenPalette)
  const commandFieldRef = useRef<HTMLButtonElement>(null)
  // A closed layer returns the focus to the control that opened it. When that control is gone, the focus is on
  // the document or still inside the closed layer, and it goes to the command field.
  useEffect(() => {
    function focusCommandField() {
      if (isFocusLost((focused) => focused.matches('dialog:not([open]) *'))) commandFieldRef.current?.focus()
    }
    // The close event of a dialog does not bubble, so the listener takes it on its way down.
    document.addEventListener('close', focusCommandField, true)
    return () => document.removeEventListener('close', focusCommandField, true)
  }, [])

  const followedSeriesTitleRef = useRef<HTMLHeadingElement>(null)
  const followedMoviesTitleRef = useRef<HTMLHeadingElement>(null)
  // The answer has no movie part when movies are off.
  const followedMovies = state?.followedMovies
  useEffect(() => {
    if (restoredSource === null) return
    // The filter can hide the card of the source. Then the focus goes to the title of the section.
    const nameButton = document.getElementById(getSourceNameId(restoredSource.sourceId))
    const place = nameButton ?? followedSeriesTitleRef.current
    place?.focus()
  }, [restoredSource])

  return (
    <>
      <TopBar
        isApplePlatform={props.isApplePlatform}
        downloadingCount={getDownloadingCount(state?.jobs ?? [])}
        failedCount={getFailedCount(state?.jobs ?? [])}
        theme={theme}
        currentPage={props.currentPage}
        commandFieldRef={commandFieldRef}
        onOpenPalette={() => props.onOpenPalette('')}
        onOpenAdd={props.onOpenAdd}
        onOpenActivity={props.onOpenActivity}
        onToggleTheme={props.onToggleTheme}
        onOpenSettings={props.onOpenSettings}
        onNavigate={props.onNavigate}
      />
      <main ref={mainRef} className="main-page" tabIndex={-1} {...focusHandlers}>
        <ConnectionBanner message={hasFailed && hasAnswer ? errorText : null} />
        <MissingSettingsBanner settings={missingSettings} onContinueSetup={props.onContinueSetup} />
        {isReleaseBannerShown && (
          <Banner
            tone="info"
            icon="download"
            title={`Ongoarr ${newerRelease.version} is available.`}
            link={{ label: 'Release notes', href: newerRelease.url }}
            role="note"
            isExpanded={false}
            onDismiss={() => props.onHideReleaseBanner(newerRelease.version)}
            onToggle={() => {}}
          />
        )}
        {!isReleaseBannerShown && isBannerShown(props.install) && (
          <Banner
            tone="info"
            icon="download"
            title="Ongoarr can run as an app on this device."
            actions={[
              {
                label: 'How to install',
                size: 40,
                onClick: () => {
                  props.onHideInstallBanner()
                  setIsInstallOpen(true)
                },
              },
            ]}
            role="note"
            isExpanded={false}
            onDismiss={props.onHideInstallBanner}
            onToggle={() => {}}
          />
        )}
        {props.currentPage !== 'onAir' ? (
          props.children
        ) : isFirstLoadFailed ? (
          <LoadFailure message={errorText ?? ''} isRetryBusy={isRetryBusy} onRetry={props.onRetry} />
        ) : (
          <>
            {(state?.failedReads ?? []).map((failedRead) => {
              const key = `failed-read-${failedRead.provider}`
              return (
                <Banner
                  key={key}
                  tone="warn"
                  icon="alert"
                  title={`The ${failedRead.provider} ${failedRead.readName} failed. The service reads it again in the next round.`}
                  message={failedRead.errorText}
                  role="note"
                  isExpanded={props.expandedKeys.has(key)}
                  onToggle={() => props.onToggleDetails(key)}
                />
              )
            })}
            {recycleBinBanner !== null && (
              <Banner
                tone="warn"
                icon="alert"
                {...recycleBinBanner}
                role="note"
                isExpanded={props.expandedKeys.has(RECYCLE_BIN_KEY)}
                onToggle={() => props.onToggleDetails(RECYCLE_BIN_KEY)}
              />
            )}
            {jellyfinBanner !== null && !(jellyfinBanner.isDismissible && props.isJellyfinKeyBannerDismissed) && (
              <Banner
                tone="warn"
                icon="alert"
                title={jellyfinBanner.title}
                message={jellyfinBanner.message}
                titleAction={{ label: 'Learn more', onClick: () => setIsJellyfinInfoOpen(true) }}
                role="note"
                onDismiss={jellyfinBanner.isDismissible ? props.onDismissJellyfinKeyBanner : undefined}
                isExpanded={props.expandedKeys.has(JELLYFIN_KEY)}
                onToggle={() => props.onToggleDetails(JELLYFIN_KEY)}
              />
            )}
            <Timeline
              followedSeries={followedSeries}
              followedMovies={followedMovies ?? NO_MOVIES}
              now={now}
              isLoaded={hasAnswer}
              getPosterUrl={getPosterUrl}
              getMoviePosterUrl={props.getMoviePosterUrl}
              onJumpToSeries={props.onJump}
              onJumpToMovie={props.onJumpToMovie}
            />
            <section aria-labelledby={FOLLOWED_SERIES_TITLE_ID} aria-busy={!hasAnswer || undefined}>
              <SectionHeader
                title="Followed series"
                titleId={FOLLOWED_SERIES_TITLE_ID}
                titleRef={followedSeriesTitleRef}
                aside={<Legend />}
              />
              <div ref={filterRef} className="main-page-filter">
                <FilterBar
                  filter={filter}
                  counts={hasAnswer ? getFilterCounts(cards) : null}
                  onChange={props.onChangeFilter}
                />
              </div>
              <FollowedSeriesList
                cards={cards}
                filter={filter}
                isLoaded={hasAnswer}
                checkIntervalMinutes={state?.checkIntervalMinutes ?? 0}
                expandedKeys={props.expandedKeys}
                shownSourceIds={props.shownSourceIds}
                busyKeys={props.busyKeys}
                importedCellKeys={props.importedCellKeys}
                jump={props.jump}
                now={now}
                getPosterUrl={getPosterUrl}
                onOpenAdd={props.onOpenAdd}
                onSelectAllSeries={() => {
                  // The button of the empty state disappears with its click, so the focus goes to 'All series' first.
                  filterRef.current?.querySelector('button')?.focus()
                  props.onChangeFilter('all')
                }}
                onFlashEnd={props.onFlashEnd}
                onLandingEnd={props.onLandingEnd}
                onCheckNow={props.onCheckNow}
                onAddSource={props.onAddSource}
                onFindMissing={props.onFindMissing}
                onFindRelease={props.onFindRelease}
                onUnfollow={(seriesId, hasNextCard) => {
                  // The card disappears with this action. The list moved the focus to the next card when one exists.
                  if (!hasNextCard) followedSeriesTitleRef.current?.focus()
                  props.onUnfollow(seriesId)
                }}
                onRemoveSource={props.onRemoveSource}
                onToggleDetails={props.onToggleDetails}
                onPauseToggle={props.onPauseToggle}
                onSavePriority={props.onSavePriority}
                onSaveNyaaPriority={props.onSaveNyaaPriority}
                onToggleNyaa={props.onToggleNyaa}
                onOpenMapper={props.onOpenMapper}
                onCheckSource={props.onCheckSource}
                onMoveSource={props.onMoveSource}
                onCopyLink={props.onCopyLink}
                onRetryFailedJob={props.onRetryFailedJob}
                onOpenDetail={props.onOpenDetail}
                onPreviewCandidate={props.onPreviewCandidate}
                onDismissCandidate={props.onDismissCandidate}
              />
            </section>
            {followedMovies !== undefined && (
              <section aria-labelledby={FOLLOWED_MOVIES_TITLE_ID}>
                <SectionHeader
                  title="Followed movies"
                  titleId={FOLLOWED_MOVIES_TITLE_ID}
                  titleRef={followedMoviesTitleRef}
                />
                {followedMovies.length === 0 ? (
                  <Card>
                    <EmptyState
                      title="No followed movies"
                      text="Follow a movie on the Library page. The service then searches for its first right release."
                    />
                  </Card>
                ) : (
                  <div className="main-page-movies">
                    {sortMoviesByState(followedMovies).map((movie) => (
                      <FollowedMovieCard
                        key={movie.movieId}
                        movie={movie}
                        now={now}
                        posterUrl={props.getMoviePosterUrl(movie.movieId)}
                        jumpCount={movie.movieId === props.movieJump?.movieId ? props.movieJump.count : null}
                        onFlashEnd={props.onMovieFlashEnd}
                        busyKeys={props.busyKeys}
                        onFindRelease={props.onFindMovieRelease}
                        onUnfollow={(movieId) => {
                          // The card disappears with this action, so the focus goes to the title of the section.
                          followedMoviesTitleRef.current?.focus()
                          props.onUnfollowMovie(movieId)
                        }}
                        onOpenDetail={props.onOpenMovieDetail}
                        onRetryFailedJob={props.onRetryFailedJob}
                        onDownloadCandidate={props.onDownloadMovieCandidate}
                        onDismissCandidate={props.onDismissCandidate}
                      />
                    ))}
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </main>
      <JellyfinInfoDialog
        isOpen={isJellyfinInfoOpen}
        keyPageUrl={state?.jellyfinProblem?.kind === 'keyIsEmpty' ? state.jellyfinProblem.keyPageUrl : null}
        onClose={() => setIsJellyfinInfoOpen(false)}
        onOpenSettings={() => {
          setIsJellyfinInfoOpen(false)
          props.onOpenSettings()
        }}
      />
      <InstallDialog
        isOpen={isInstallOpen}
        install={props.install}
        onClose={() => setIsInstallOpen(false)}
        onPrompt={props.onPromptInstall}
      />
      <ToastStack toasts={toasts} onDismiss={props.onDismissToast} />
      <DropOverlay isVisible={props.isFileOverWindow} />
    </>
  )
}

const NO_REPLACEMENT_TITLE = 'Ongoarr does not replace files with better versions'

function getRecycleBinBanner(
  librariesWithoutRecycleBin: StateAnswer['librariesWithoutRecycleBin'],
): { title: string; message: string } | null {
  if (librariesWithoutRecycleBin === null) {
    return {
      title: `${NO_REPLACEMENT_TITLE}, because it has not read the recycle bin paths yet.`,
      message: 'The service reads the paths at the start of each round. The log of the service shows why a read failed.',
    }
  }
  if (librariesWithoutRecycleBin.length === 0) return null
  const names = librariesWithoutRecycleBin.join(' and ')
  const subject = librariesWithoutRecycleBin.length === 1 ? `path of ${names} is` : `paths of ${names} are`
  return {
    title: `${NO_REPLACEMENT_TITLE}, because the recycle bin ${subject} empty.`,
    message:
      'Without a recycle bin path, a replaced file is deleted permanently. ' +
      'In Settings > Media Management, set the path and a cleanup of 14 days.',
  }
}

const JELLYFIN_TITLE_START = 'Watch status functionality is limited, because'

/** Only a missing key can be dismissed. A failed read shows its error sentence. */
function getJellyfinBanner(
  problem: StateAnswer['jellyfinProblem'],
): { title: string; message: string | undefined; isDismissible: boolean } | null {
  if (problem === null) return null
  if (problem.kind === 'keyIsEmpty') {
    return { title: `${JELLYFIN_TITLE_START} Jellyfin is not connected.`, message: undefined, isDismissible: true }
  }
  const errorSentence = /[.!?]$/.test(problem.errorText) ? problem.errorText : `${problem.errorText}.`
  return { title: `${JELLYFIN_TITLE_START} Ongoarr cannot read Jellyfin.`, message: errorSentence, isDismissible: false }
}
