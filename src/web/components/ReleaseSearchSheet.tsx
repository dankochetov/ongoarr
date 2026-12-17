import './ReleaseSearchSheet.css'
import { useEffect, useId, useRef, useState } from 'react'
import { normalizeTitle } from '../../shared/titles'
import type { ProviderStatus, Release } from '../api'
import {
  formatProviderFailures,
  getFailedProviders,
  getProviderFailures,
  getProviderFailureKey,
  getSearchErrorKey,
  getShownReleases,
} from '../release-search'
import type { ReleaseSearch } from '../release-search'
import { Banner } from './Banner'
import { Button } from './Button'
import { EmptyState } from './EmptyState'
import { Field } from './Field'
import { IconButton } from './IconButton'
import { ProgressBar } from './ProgressBar'
import { ReleaseResultCard } from './ReleaseResultCard'
import { Sheet } from './Sheet'
import { Tag } from './Tag'
import { useFocusFallback } from './use-focus-fallback'
import { usePendingValue } from './use-pending-value'

type ReleaseSearchBodyProps = {
  /** The status region is empty while the layer is closed. */
  isOpen: boolean
  status: ReleaseSearch['status']
  /** One status for each provider. It changes while the search runs. */
  providers: readonly ProviderStatus[]
  missingCodes: readonly string[]
  /** True for the search of a movie. A movie has no missing episodes. */
  isMovie: boolean
  /** True for the search of a movie that has a file. */
  hasMovieFile: boolean
  /** The search titles in the order of the queries. The list is empty until the first answer. */
  searchTitles: readonly string[]
  /** The search titles that the owner added. Only these titles have a remove button. */
  ownerTitles: readonly string[]
  /** Reports the new list of the owner's search titles after an add or a remove. */
  onChangeOwnerTitles: (titles: string[]) => void
  /** The releases in the order of the answer. */
  releases: readonly Release[]
  /** The count of releases from the top of the list that the sheet shows. */
  shownCount: number
  /** The id of the recommended release, or null when no release qualifies. */
  recommendedId: number | null
  error: string | null
  /** The number of the search. The key of its long error text holds it. */
  requestNumber: number
  /** The keys of the long texts that are shown in full. */
  expandedKeys: ReadonlySet<string>
  onToggleDetails: (key: string) => void
  /** Reports the id of the release whose button 'Preview files' was pressed. */
  onPreview: (releaseId: number) => void
  onSearchAgain: () => void
  onShowMore: () => void
  /** Inside the add modal the search has Skip, which ends the add without a download. */
  onSkip?: () => void
}

type ReleaseSearchSheetProps = Omit<ReleaseSearchBodyProps, 'onSkip'> & {
  /** For example 'Moonlit Harbor, season 2', or the title of a movie. */
  title: string
  posterUrl?: string
  /**
   * Reports the id of the release whose button 'Preview files' was pressed, after the sheet has left the screen.
   * The mapper that opens then returns the focus to the control that opened the sheet.
   */
  onPreview: (releaseId: number) => void
  onClose: () => void
}

const LOADING_TEXT = 'The service is searching the providers. This can take a minute.'

function getProviderLine(status: ProviderStatus): string {
  if (status.state === 'reading') return `The service is searching ${status.provider}.`
  if (status.state === 'failed') return `The search on ${status.provider} failed.`
  const found = `${status.provider} found ${status.count === 1 ? '1 release' : `${status.count} releases`}`
  return status.errorText === undefined ? `${found}.` : `${found} by title, because a read failed.`
}

/**
 * Each provider is one step, and the detection of the first releases after the last provider is one more step. The
 * fraction is unknown before the first answer names the providers.
 */
function getSearchFraction(providers: readonly ProviderStatus[]): number | null {
  if (providers.length === 0) return null
  const endedCount = providers.filter((status) => status.state !== 'reading').length
  return endedCount / (providers.length + 1)
}

function getSearchStepText(providers: readonly ProviderStatus[]): string {
  if (providers.length === 0) return 'Starting the search'
  const readingNames = providers.filter((status) => status.state === 'reading').map((status) => status.provider)
  if (readingNames.length === 0) return 'Reading the file lists of the first releases'
  return `Searching ${readingNames.length === 1 ? readingNames[0] : `${readingNames.slice(0, -1).join(', ')} and ${readingNames.at(-1)}`}`
}

function ProviderLines({ providers }: { providers: readonly ProviderStatus[] }) {
  if (providers.length === 0) return null
  return (
    <ul className="release-search-providers" aria-label="Providers">
      {providers.map((status) => (
        <li key={status.provider} data-state={status.state}>
          {getProviderLine(status)}
        </li>
      ))}
    </ul>
  )
}

/**
 * The text of the status region. A failed search has none, because its banner is an alert that assistive technology
 * reads by itself.
 */
function getStatusText(props: ReleaseSearchBodyProps): string {
  if (!props.isOpen || props.status === 'failed') return ''
  if (props.status === 'loading') return LOADING_TEXT
  const count = props.releases.length
  if (count === 0) return props.missingCodes.length === 0 && !props.isMovie ? 'Nothing is missing.' : 'No release found.'
  return count === 1 ? '1 release found.' : `${count} releases found.`
}

type SearchTitlesProps = Pick<ReleaseSearchBodyProps, 'searchTitles' | 'ownerTitles' | 'onChangeOwnerTitles'>

function SearchTitles({ searchTitles, ownerTitles, onChangeOwnerTitles }: SearchTitlesProps) {
  const headingId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [newTitle, setNewTitle] = useState('')
  const trimmedTitle = newTitle.trim()
  // The server refuses a title without a letter or a digit.
  const canAdd = normalizeTitle(newTitle) !== ''
  // The add button and a remove button can leave the page or become disabled, so the focus goes to the text field.
  function changeTitles(titles: string[]) {
    onChangeOwnerTitles(titles)
    inputRef.current?.focus()
  }
  function addTitle() {
    if (!canAdd) return
    const key = normalizeTitle(trimmedTitle)
    changeTitles([...ownerTitles.filter((title) => normalizeTitle(title) !== key), trimmedTitle])
    setNewTitle('')
  }
  return (
    <section className="release-search-titles" aria-labelledby={headingId}>
      <h3 id={headingId}>Search titles</h3>
      <p className="help-text">The service sends the first 3 search titles to each provider.</p>
      <ul>
        {searchTitles.map((title) => (
          <li key={title}>
            <span>{title}</span>
            {ownerTitles.includes(title) && (
              <IconButton
                icon="close"
                ariaLabel={`Remove the search title ${title}`}
                onClick={() => changeTitles(ownerTitles.filter((item) => item !== title))}
              />
            )}
          </li>
        ))}
      </ul>
      <div className="release-search-title-add">
        <input
          ref={inputRef}
          type="text"
          aria-label="New search title"
          autoComplete="off"
          spellCheck={false}
          value={newTitle}
          onChange={(event) => setNewTitle(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return
            event.preventDefault()
            addTitle()
          }}
        />
        <Button label="Add the search title" icon="plus" isDisabled={!canAdd} onClick={addTitle} />
      </div>
    </section>
  )
}

type ReleaseListsProps = Pick<
  ReleaseSearchBodyProps,
  'missingCodes' | 'isMovie' | 'releases' | 'shownCount' | 'recommendedId' | 'onPreview' | 'onShowMore' | 'onSkip'
> & { hasFailedProvider: boolean }

function getSkipAction(onSkip: (() => void) | undefined) {
  return onSkip === undefined ? undefined : ({ label: 'Skip', variant: 'default', onClick: onSkip } as const)
}

/** The missing codes, the Recommended section, the list of releases and 'Show more'. */
function ReleaseLists(props: ReleaseListsProps) {
  const { missingCodes, releases } = props
  const recommendedTitleId = useId()
  const shown = getShownReleases(props)
  const recommended = shown[0]?.id === props.recommendedId ? shown[0] : undefined
  const listed = recommended === undefined ? shown : shown.slice(1)
  const hiddenCount = releases.length - shown.length
  const renderCard = (release: Release, index: number) => (
    <ReleaseResultCard
      key={release.id}
      release={release}
      missingCodes={missingCodes}
      index={index}
      isRecommended={release === recommended}
      onPreview={props.onPreview}
    />
  )
  return (
    <>
      {missingCodes.length > 0 && (
        <Field label="Missing in Sonarr">
          <span className="release-search-codes">
            {missingCodes.map((code) => (
              <Tag key={code} kind="code" status="missing" text={code} />
            ))}
          </span>
        </Field>
      )}
      {releases.length === 0 ? (
        <EmptyState
          title="No release found"
          text={
            props.hasFailedProvider
              ? `The providers that answered have no release of this ${props.isMovie ? 'movie' : 'series'}.`
              : `No provider has a release of this ${props.isMovie ? 'movie' : 'series'}.`
          }
          action={getSkipAction(props.onSkip)}
        />
      ) : (
        <>
          {recommended !== undefined && (
            <section className="release-search-section" aria-labelledby={recommendedTitleId}>
              <h3 id={recommendedTitleId}>Recommended</h3>
              <ul className="release-search-results">{renderCard(recommended, 0)}</ul>
            </section>
          )}
          {listed.length > 0 && (
            <ol className="release-search-results" aria-label="Releases">
              {listed.map((release, index) => renderCard(release, index + 1))}
            </ol>
          )}
          {hiddenCount > 0 && (
            <Button
              label={hiddenCount === 1 ? 'Show 1 more release' : `Show ${hiddenCount} more releases`}
              onClick={props.onShowMore}
            />
          )}
        </>
      )}
    </>
  )
}

export function ReleaseSearchSheet(props: ReleaseSearchSheetProps) {
  const { setPendingValue: setPendingReleaseId, onExitEnd } = usePendingValue(props.isOpen, props.onPreview)
  return (
    <Sheet
      isOpen={props.isOpen}
      title={props.title}
      smallLabel="Find another release"
      posterUrl={props.posterUrl}
      isNarrow={false}
      onClose={props.onClose}
      onExitEnd={onExitEnd}
      body={
        <ReleaseSearchBody
          {...props}
          onPreview={(releaseId) => {
            setPendingReleaseId(releaseId)
            props.onClose()
          }}
        />
      }
    />
  )
}

/** The provider lines, the notices, the releases and the empty states of a release search. */
export function ReleaseSearchBody(props: ReleaseSearchBodyProps) {
  const { status, missingCodes, releases, onSkip } = props
  // 'Search again' and 'Show more' disappear with their press. After 'Show more' the focus goes to the first added
  // release. After 'Search again' it goes to the body of the sheet.
  const bodyRef = useRef<HTMLDivElement>(null)
  const firstAddedIndex = useRef<number | null>(null)
  const focusHandlers = useFocusFallback(() => {
    const index = firstAddedIndex.current
    firstAddedIndex.current = null
    const card = index === null ? undefined : bodyRef.current?.querySelectorAll('.release-search-results > li')[index]
    const control = card?.querySelector<HTMLElement>('.release-result-card-title a, .release-result-card-foot button')
    return control ?? bodyRef.current
  })
  // The text is written after the sheet is on the screen, so that assistive technology reads it as a change.
  const statusText = getStatusText(props)
  const [writtenStatusText, setWrittenStatusText] = useState('')
  useEffect(() => setWrittenStatusText(statusText), [statusText])

  let content
  if (status === 'loading') {
    content = (
      <div className="release-search-loading" aria-label="Releases" aria-busy="true" role="region">
        <p>{getSearchStepText(props.providers)}</p>
        <ProgressBar fraction={getSearchFraction(props.providers)} ariaLabel="Search progress" />
      </div>
    )
  } else if (status === 'failed') {
    const errorKey = getSearchErrorKey(props.requestNumber)
    content = (
      <Banner
        tone="bad"
        icon="alert"
        role="alert"
        title="The search did not finish"
        message={props.error ?? ''}
        isExpanded={props.expandedKeys.has(errorKey)}
        onToggle={() => props.onToggleDetails(errorKey)}
        actions={[{ label: 'Search again', icon: 'refresh', onClick: props.onSearchAgain }]}
      />
    )
  } else {
    const failures = getProviderFailures(props.providers)
    const failedNames = getFailedProviders(props.providers).map((item) => item.provider)
    const fallbackNames = failures.map((item) => item.provider).filter((name) => !failedNames.includes(name))
    // A provider that answered through its fallback did not fail its search.
    const failureTitle =
      failedNames.length > 0
        ? `The search on ${failedNames.join(' and ')} failed`
        : `A read on ${fallbackNames.join(' and ')} failed, so ${fallbackNames.join(' and ')} searched by title`
    const failureKey = getProviderFailureKey(props.requestNumber)
    content = (
      <>
        <div className="release-search-head">
          <ProviderLines providers={props.providers} />
          <span className="release-search-head-actions">
            <Button label="Search again" icon="refresh" onClick={props.onSearchAgain} />
            {onSkip !== undefined && releases.length > 0 && <Button label="Skip" onClick={onSkip} />}
          </span>
        </div>
        {failures.length > 0 && (
          <Banner
            tone="warn"
            icon="alert"
            role="note"
            title={failureTitle}
            message={
              formatProviderFailures(failures) +
              (releases.length === 0 || failedNames.length === 0 ? '' : ' The list shows the releases of the other providers.')
            }
            isExpanded={props.expandedKeys.has(failureKey)}
            onToggle={() => props.onToggleDetails(failureKey)}
          />
        )}
        {props.hasMovieFile && (
          <p className="help-text">Radarr has a file of this movie.</p>
        )}
        {missingCodes.length === 0 && releases.length === 0 && !props.isMovie ? (
          <EmptyState
            title="Nothing is missing"
            text="Every aired, monitored episode of this season is in Sonarr or downloads."
            action={getSkipAction(onSkip)}
          />
        ) : (
          <ReleaseLists
            missingCodes={missingCodes}
            isMovie={props.isMovie}
            releases={releases}
            shownCount={props.shownCount}
            recommendedId={props.recommendedId}
            hasFailedProvider={failures.length > 0}
            onPreview={props.onPreview}
            onSkip={onSkip}
            onShowMore={() => {
              firstAddedIndex.current = props.shownCount
              props.onShowMore()
            }}
          />
        )}
      </>
    )
  }

  return (
    <div ref={bodyRef} className="release-search-body" tabIndex={-1} {...focusHandlers}>
      {/* The region stays outside the busy region, because assistive technology can wait with a busy region. */}
      <p className="visually-hidden" role="status">
        {writtenStatusText}
      </p>
      {content}
      {props.searchTitles.length > 0 && (
        <SearchTitles
          searchTitles={props.searchTitles}
          ownerTitles={props.ownerTitles}
          onChangeOwnerTitles={props.onChangeOwnerTitles}
        />
      )}
    </div>
  )
}
