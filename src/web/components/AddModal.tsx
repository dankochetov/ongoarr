import './AddModal.css'
import { useEffect, useId, useLayoutEffect, useRef } from 'react'
import type { LookupMovie, LookupSeries } from '../api'
import {
  canGoToSearchNow,
  canLookUp,
  chooseMovie,
  chooseSeries,
  asksAboutNyaa,
  getAddLabel,
  getLookupFailureTitle,
  getNyaaPriorityError,
  goBack,
  goToSearchNow,
  hasOneSeason,
  isInLibrary,
  pickSeason,
  setFollowed,
  setKinds,
  setNyaaEnabled,
  setNyaaPriorityText,
  setTerm,
  startPreview,
  toggleSeason,
} from '../add-modal'
import type { AddModalState, AddStep } from '../add-modal'
import { formatMovieStatus, formatSeasonName, formatSeriesStatus } from '../formats'
import { PRIORITY_HELP_TEXT } from '../priority'
import { getSearchTitle } from '../release-search'
import { Banner } from './Banner'
import { Button } from './Button'
import { Dialog } from './Dialog'
import { EmptyState } from './EmptyState'
import { IconButton } from './IconButton'
import { Poster } from './Poster'
import { PriorityField } from './PriorityField'
import { ReleaseSearchBody } from './ReleaseSearchSheet'
import { SmallLabel } from './SmallLabel'
import { Switch } from './Switch'
import { usePendingValue } from './use-pending-value'

/** What the page does after the modal has left the screen. */
type AfterClose =
  | { kind: 'preview'; releaseId: number }
  | { kind: 'openDetail'; seriesId: number }
  | { kind: 'openMovieDetail'; movieId: number }

type AddModalProps = {
  state: AddModalState
  /** The keys of the long texts that are shown in full. */
  expandedKeys: ReadonlySet<string>
  onToggleDetails: (key: string) => void
  /** Reports a change that only the modal shows. */
  onChange: (state: AddModalState) => void
  onLookup: () => void
  /** Adds the chosen series or movie. With isSearching the modal then searches the chosen season or the movie. */
  onAdd: (isSearching: boolean) => void
  onSearchAgain: () => void
  onChangeOwnerTitles: (titles: string[]) => void
  onShowMore: () => void
  /** Reports the id of a release to preview, after the modal has left the screen. The modal keeps its step 4. */
  onPreview: (releaseId: number) => void
  /** Reports a series of the library whose detail page opens, after the modal has left the screen. */
  onOpenDetail: (seriesId: number) => void
  /** Reports a movie of the library whose detail page opens, after the modal has left the screen. */
  onOpenMovieDetail: (movieId: number) => void
  onClose: () => void
}

const STEP_NUMBERS: Record<AddStep, number> = {
  search: 1,
  seasons: 2,
  searchNow: 3,
  releases: 4,
}

function FollowSwitch({ state, onChange }: Pick<AddModalProps, 'state' | 'onChange'>) {
  if (state.chosen === null && state.chosenMovie === null) return null
  const isMovie = state.chosenMovie !== null
  return (
    <>
      <Switch
        id="add-modal-follow"
        label={isMovie ? 'Follow the movie' : 'Follow the series'}
        help={
          isMovie
            ? 'The service searches every day for a release of a followed movie.'
            : 'The service looks for new episodes of a followed series.'
        }
        isChecked={state.isFollowed}
        isDisabled={state.isAdding}
        onChange={(isFollowed) => onChange(setFollowed(state, isFollowed))}
      />
      {asksAboutNyaa(state) && (
        <div className="add-modal-nyaa">
          <Switch
            id="add-modal-nyaa"
            label="Use the nyaa source"
            help="The service reads the nyaa list for new releases of this anime."
            isChecked={state.isNyaaEnabled}
            isDisabled={state.isAdding}
            onChange={(isNyaaEnabled) => onChange(setNyaaEnabled(state, isNyaaEnabled))}
          />
          <PriorityField
            id={NYAA_PRIORITY_ID}
            label="Priority of the nyaa source"
            text={state.nyaaPriorityText}
            errorText={getNyaaPriorityError(state)}
            isBusy={state.isAdding}
            onTextChange={(text) => onChange(setNyaaPriorityText(state, text))}
          />
          <p className="help-text">{PRIORITY_HELP_TEXT} The priority also counts while nyaa is off.</p>
        </div>
      )}
    </>
  )
}

const NYAA_PRIORITY_ID = 'add-modal-nyaa-priority'
const LOOKUP_ERROR_KEY = 'add-modal-lookup-error'
const ADD_ERROR_KEY = 'add-modal-add-error'

function AddError({ state, expandedKeys, onToggleDetails }: AddModalProps) {
  if (state.addError === null || (state.chosen === null && state.chosenMovie === null)) return null
  return (
    <Banner
      tone="bad"
      icon="alert"
      role="alert"
      title={state.chosenMovie === null ? 'The series was not added' : 'The movie was not added'}
      message={state.addError}
      isExpanded={expandedKeys.has(ADD_ERROR_KEY)}
      onToggle={() => onToggleDetails(ADD_ERROR_KEY)}
    />
  )
}

function SearchStep(props: AddModalProps & { setAfterClose: (value: AfterClose) => void }) {
  const { state, onChange } = props
  const textFieldRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (state.isOpen) textFieldRef.current?.focus()
  }, [state.isOpen])

  function getMovieAction(movie: LookupMovie) {
    if (movie.movieId !== null) {
      const movieId = movie.movieId
      return {
        label: 'Open the page',
        onClick: () => {
          props.setAfterClose({ kind: 'openMovieDetail', movieId })
          props.onClose()
        },
      }
    }
    return { label: 'Choose', onClick: () => onChange(chooseMovie(state, movie)) }
  }

  function getAction(series: LookupSeries) {
    // The modal does not add a series of the library again. Its detail page has every action for it.
    if (series.seriesId !== null) {
      const seriesId = series.seriesId
      return {
        label: 'Open the page',
        onClick: () => {
          props.setAfterClose({ kind: 'openDetail', seriesId })
          props.onClose()
        },
      }
    }
    return { label: 'Choose', onClick: () => onChange(chooseSeries(state, series)) }
  }

  return (
    <>
      <div className="add-modal-search">
        <input
          ref={textFieldRef}
          type="search"
          aria-label="Title"
          placeholder="Type a series or movie title"
          autoComplete="off"
          spellCheck={false}
          value={state.term}
          onChange={(event) => onChange(setTerm(state, event.target.value))}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return
            event.preventDefault()
            if (canLookUp(state)) props.onLookup()
          }}
        />
        <Button
          label="Search"
          icon="search"
          isDisabled={!canLookUp(state)}
          isBusy={state.lookupStatus === 'loading'}
          onClick={props.onLookup}
        />
      </div>
      <fieldset className="add-modal-kinds">
        <legend className="visually-hidden">Search in</legend>
        <label className="add-modal-choice">
          <input
            type="checkbox"
            checked={state.kinds.isSeriesOn}
            onChange={(event) => onChange(setKinds(state, { isSeriesOn: event.target.checked }))}
          />
          Series
        </label>
        <label className="add-modal-choice">
          <input
            type="checkbox"
            checked={state.kinds.areMoviesOn}
            onChange={(event) => onChange(setKinds(state, { areMoviesOn: event.target.checked }))}
          />
          Movies
        </label>
      </fieldset>
      <p className="visually-hidden" role="status">
        {state.lookupStatus === 'loading' ? 'The search is running.' : ''}
      </p>
      {state.lookupFailures.length > 0 && (
        <Banner
          tone={state.lookupStatus === 'failed' ? 'bad' : 'warn'}
          icon="alert"
          role="alert"
          title={getLookupFailureTitle(state.lookupFailures)}
          message={
            state.lookupFailures.map((failure) => failure.errorText).join(' ') +
            (state.lookupStatus === 'done' ? ' The list shows the results of the other library.' : '')
          }
          isExpanded={props.expandedKeys.has(LOOKUP_ERROR_KEY)}
          onToggle={() => props.onToggleDetails(LOOKUP_ERROR_KEY)}
        />
      )}
      {state.lookupStatus === 'done' && state.results.length === 0 && state.movieResults.length === 0 && (
        <EmptyState
          title="Nothing found"
          text="The search found nothing for this title. Check the title, then search again."
        />
      )}
      {(state.results.length > 0 || state.movieResults.length > 0) && (
        <ul className="add-modal-results" aria-label="Found titles">
          {state.results.map((series) => {
            const action = getAction(series)
            const isChosen = state.chosen?.tvdbId === series.tvdbId
            const inLibrary = isInLibrary(series) ? 'In Sonarr' : null
            const facts = ['Series', series.year, formatSeriesStatus(series.status), inLibrary]
            return (
              <li key={series.tvdbId} className="add-modal-result" data-chosen={isChosen || undefined}>
                <Poster url={series.posterUrl} alt="" size="head" />
                <span className="add-modal-result-text">
                  <span className="add-modal-result-title">{series.title}</span>
                  <span className="help-text">{facts.filter((fact) => fact !== null).join(' · ')}</span>
                </span>
                <Button
                  label={action.label}
                  variant={isChosen ? 'primary' : 'default'}
                  size={36}
                  isDisabled={state.isAdding}
                  onClick={action.onClick}
                />
              </li>
            )
          })}
          {state.movieResults.map((movie) => {
            const action = getMovieAction(movie)
            const isChosen = state.chosenMovie?.tmdbId === movie.tmdbId
            const inLibrary = movie.movieId === null ? null : 'In Radarr'
            const facts = ['Movie', movie.year, formatMovieStatus(movie.status), inLibrary]
            return (
              <li key={`movie-${movie.tmdbId}`} className="add-modal-result" data-chosen={isChosen || undefined}>
                <Poster url={movie.posterUrl} alt="" size="head" />
                <span className="add-modal-result-text">
                  <span className="add-modal-result-title">{movie.title}</span>
                  <span className="help-text">{facts.filter((fact) => fact !== null).join(' · ')}</span>
                </span>
                <Button
                  label={action.label}
                  variant={isChosen ? 'primary' : 'default'}
                  size={36}
                  isDisabled={state.isAdding}
                  onClick={action.onClick}
                />
              </li>
            )
          })}
        </ul>
      )}
      {((state.chosen !== null && hasOneSeason(state.chosen)) || state.chosenMovie !== null) && (
        <FollowSwitch state={state} onChange={onChange} />
      )}
    </>
  )
}

function SeasonsStep({ state, onChange }: Pick<AddModalProps, 'state' | 'onChange'>) {
  const chosen = state.chosen!
  return (
    <>
      <fieldset className="add-modal-choices">
        <legend>Choose the seasons to monitor in Sonarr</legend>
        {chosen.seasonNumbers.map((seasonNumber) => (
          <label key={seasonNumber} className="add-modal-choice">
            <input
              type="checkbox"
              checked={state.monitoredSeasons.includes(seasonNumber)}
              onChange={() => onChange(toggleSeason(state, seasonNumber))}
            />
            {formatSeasonName(seasonNumber)}
          </label>
        ))}
      </fieldset>
      <FollowSwitch state={state} onChange={onChange} />
    </>
  )
}

function SearchNowStep(props: AddModalProps) {
  const { state, onChange } = props
  return (
    <>
      {state.monitoredSeasons.length > 0 && (
        <fieldset className="add-modal-choices">
          <legend>Choose one season to search now</legend>
          <span className="add-modal-shortcuts">
            <Button label="First" size={32} onClick={() => onChange(pickSeason(state, state.monitoredSeasons[0]))} />
            <Button label="Last" size={32} onClick={() => onChange(pickSeason(state, state.monitoredSeasons.at(-1)))} />
          </span>
          {state.monitoredSeasons.map((seasonNumber) => (
            <label key={seasonNumber} className="add-modal-choice">
              <input
                type="radio"
                name="add-modal-season"
                checked={state.searchSeason === seasonNumber}
                onChange={() => onChange(pickSeason(state, seasonNumber))}
              />
              {formatSeasonName(seasonNumber)}
            </label>
          ))}
        </fieldset>
      )}
      <p className="help-text">Skip adds the series and searches nothing.</p>
    </>
  )
}

function Footer(props: AddModalProps) {
  const { state, onChange } = props
  // An invalid nyaa priority stops every way out of the step that shows the field. The field names the problem,
  // and the focus goes to it.
  const unlessNyaaPriorityIsInvalid = (leave: () => void) => () => {
    if (getNyaaPriorityError(state) === null) leave()
    else document.getElementById(NYAA_PRIORITY_ID)?.focus()
  }
  const onAdd = (isSearching: boolean) => unlessNyaaPriorityIsInvalid(() => props.onAdd(isSearching))
  const { chosen, chosenMovie, step, isAdding } = state
  if ((chosen === null && chosenMovie === null) || step === 'releases') return null
  const back = (
    <Button key="back" label="Back" variant="quiet" isDisabled={isAdding} onClick={() => onChange(goBack(state))} />
  )
  let actions
  if (step === 'search') {
    if (chosen !== null && !hasOneSeason(chosen)) return null
    // A movie always searches after its add. One click on a result does not change the library.
    const label = chosenMovie === null ? getAddLabel(state.searchSeason) : 'Add and search'
    actions = <Button label={label} variant="primary" isBusy={isAdding} onClick={onAdd(true)} />
  } else if (step === 'seasons') {
    actions = (
      <>
        {back}
        <Button
          key="next"
          label="Next"
          variant="primary"
          isDisabled={!canGoToSearchNow(state)}
          onClick={unlessNyaaPriorityIsInvalid(() => onChange(goToSearchNow(state)))}
        />
      </>
    )
  } else {
    actions = (
      <>
        {back}
        <Button key="skip" label="Skip" isDisabled={isAdding} onClick={onAdd(false)} />
        {state.searchSeason !== null && (
          <Button
            key="add"
            label={getAddLabel(state.searchSeason)}
            variant="primary"
            isBusy={isAdding}
            onClick={onAdd(true)}
          />
        )}
      </>
    )
  }
  // The body scrolls, so the error stands here, next to the button that failed, where it is always seen.
  return (
    <div className="add-modal-foot">
      <AddError {...props} />
      <div className="add-modal-actions">{actions}</div>
    </div>
  )
}

function getTitle(state: AddModalState): string {
  const { chosen, step, search } = state
  if (step === 'releases' && search !== null) {
    const { target } = search
    if ('movieId' in target) return state.chosenMovie?.title ?? 'Unknown movie'
    return getSearchTitle(chosen?.title ?? null, target.seasonNumber)
  }
  if (step === 'search' || chosen === null) return 'Add a series or a movie'
  return chosen.title
}

export function AddModal(props: AddModalProps) {
  const { state } = props
  const titleId = useId()
  const isShown = state.isOpen && !state.isPreviewing
  const { setPendingValue, onExitEnd } = usePendingValue<AfterClose>(isShown, (value) => {
    if (value.kind === 'preview') props.onPreview(value.releaseId)
    else if (value.kind === 'openDetail') props.onOpenDetail(value.seriesId)
    else props.onOpenMovieDetail(value.movieId)
  })
  const { search } = state
  const titleRef = useRef<HTMLHeadingElement>(null)
  const shownStep = useRef<{ step: AddStep; isShown: boolean }>({ step: state.step, isShown })
  // A step change removes the focused control or gives it another action. The title keeps the focus in the modal.
  useLayoutEffect(() => {
    const earlier = shownStep.current
    shownStep.current = { step: state.step, isShown }
    if (earlier.isShown && isShown && earlier.step !== state.step) titleRef.current?.focus()
  }, [state.step, isShown])

  let body
  if (state.step === 'search') body = <SearchStep {...props} setAfterClose={setPendingValue} />
  else if (state.step === 'seasons') body = <SeasonsStep state={state} onChange={props.onChange} />
  else if (state.step === 'searchNow') body = <SearchNowStep {...props} />
  else if (search !== null) {
    body = (
      <ReleaseSearchBody
        isOpen={isShown}
        status={search.status}
        providers={search.providers}
        missingCodes={search.missingCodes}
        isMovie={'movieId' in search.target}
        hasMovieFile={search.hasMovieFile}
        searchTitles={search.searchTitles}
        ownerTitles={search.ownerTitles}
        onChangeOwnerTitles={props.onChangeOwnerTitles}
        releases={search.releases}
        shownCount={search.shownCount}
        recommendedId={search.recommendedId}
        error={search.errorText}
        requestNumber={search.requestNumber}
        expandedKeys={props.expandedKeys}
        onToggleDetails={props.onToggleDetails}
        onPreview={(releaseId) => {
          setPendingValue({ kind: 'preview', releaseId })
          props.onChange(startPreview(state))
        }}
        onSearchAgain={props.onSearchAgain}
        onShowMore={props.onShowMore}
        onSkip={props.onClose}
      />
    )
  }

  return (
    <Dialog
      isOpen={isShown}
      ariaLabelledBy={titleId}
      closesOnBackdrop={false}
      className="add-modal"
      onClose={props.onClose}
      onExitEnd={onExitEnd}
    >
      <div className="add-modal-head">
        <div className="add-modal-titles">
          <SmallLabel text={`Step ${STEP_NUMBERS[state.step]} of 4`} tone="muted" />
          <h2 ref={titleRef} id={titleId} tabIndex={-1}>
            {getTitle(state)}
          </h2>
        </div>
        <IconButton icon="close" ariaLabel="Close" onClick={props.onClose} />
      </div>
      <div className="add-modal-body">{body}</div>
      <Footer {...props} />
    </Dialog>
  )
}
