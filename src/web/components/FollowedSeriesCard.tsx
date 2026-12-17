import './FollowedSeriesCard.css'
import { useEffect, useRef } from 'react'
import { findRetryBusyJobId, getBusyKey } from '../actions'
import type { FollowedSeries, Job } from '../api'
import { getCardMeta, getCardTitleId, getCellKey, getEmptyStripsText, getStalledDays, getStripView } from '../cards'
import type { SeriesCallbacks, SourceCallbacks } from '../cards'
import { getSeriesTitle } from '../formats'
import { getSeriesDetailPath } from '../../shared/detail-paths'
import { Button } from './Button'
import { CandidateList } from './CandidateList'
import { Card } from './Card'
import { DownloadBar } from './DownloadBar'
import { EmptyState } from './EmptyState'
import { FollowedSeriesBanners } from './FollowedSeriesBanners'
import { FollowedSeriesMenu } from './FollowedSeriesMenu'
import { PageLink } from './PageLink'
import { Poster } from './Poster'
import { ReplacementHint } from './ReplacementHint'
import { SeasonStrip } from './SeasonStrip'
import { SourcesBlock } from './SourcesBlock'
import { useFocusFallback } from './use-focus-fallback'

type FollowedSeriesCardProps = {
  series: FollowedSeries
  /** The jobs of the series that download. Each of them has one download bar. */
  downloadingJobs: readonly Job[]
  /** The failed jobs of the series that need attention, newest first. Each of them has one banner. */
  failedJobs: readonly Job[]
  /** The count of the jump whose target is this card, or nothing. The card is highlighted while it has one. */
  jumpCount: number | null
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
  now: Date
  getPosterUrl: (seriesId: number) => string
  /** False on the detail page of the series, where a link to the same page has no use. The default is true. */
  isTitleLink?: boolean
} & SourceCallbacks &
  SeriesCallbacks

export function FollowedSeriesCard(props: FollowedSeriesCardProps) {
  const { series, jumpCount, expandedKeys, now, getPosterUrl, onAddSource, onFindMissing, onToggleDetails } = props
  const titleId = getCardTitleId(series.seriesId)
  const title = getSeriesTitle(series.title)
  // When new data removes the control that has the focus, the focus goes to the title of the card.
  const titleRef = useRef<HTMLHeadingElement>(null)
  const focusHandlers = useFocusFallback(() => titleRef.current)
  const articleRef = useRef<HTMLElement>(null)
  const isJustImported = (seasonNumber: number, episodeNumber: number) =>
    props.importedCellKeys?.has(getCellKey(series.seriesId, seasonNumber, episodeNumber)) ?? false

  useEffect(() => {
    if (jumpCount === null) return
    const isMotionReduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    articleRef.current!.scrollIntoView({ block: 'start', behavior: isMotionReduced ? 'instant' : 'smooth' })
    titleRef.current!.focus({ preventScroll: true })
  }, [jumpCount])

  return (
    <article
      ref={articleRef}
      className="followed-series-card"
      aria-labelledby={titleId}
      {...focusHandlers}
      onAnimationEnd={(event) => {
        if (event.animationName.startsWith('card-flash')) props.onFlashEnd()
      }}
    >
      <Card isFlashing={jumpCount !== null}>
        <div className="followed-series-card-layout">
          {/* Sonarr has no poster for a series that it no longer has. */}
          <Poster
            url={series.title === null ? null : getPosterUrl(series.seriesId)}
            alt={`Poster of ${title}`}
            size="card"
          />
          <div className="followed-series-card-head">
            <div className="followed-series-card-titles">
              {/* The heading stays the focus target of a jump. The link inside it opens the detail page. */}
              <h3 id={titleId} ref={titleRef} tabIndex={-1}>
                {props.isTitleLink === false ? (
                  title
                ) : (
                  <PageLink
                    href={getSeriesDetailPath(series.seriesId)}
                    className="followed-series-card-title-link"
                    onOpen={() => props.onOpenDetail(series.seriesId)}
                  >
                    {title}
                  </PageLink>
                )}
              </h3>
              <p className="followed-series-card-meta">
                {getCardMeta(series, now).map((text) => (
                  <span key={text}>{text}</span>
                ))}
              </p>
            </div>
            <div className="followed-series-card-actions">
              <Button
                label="Check now"
                icon="refresh"
                variant="quiet"
                isDisabled={series.isAllPaused || series.sources.length === 0}
                isBusy={props.busyKeys.has(getBusyKey('checkNow', series.seriesId))}
                onClick={() => props.onCheckNow(series.seriesId)}
              />
              <FollowedSeriesMenu
                seriesTitle={title}
                onAddSource={() => onAddSource(series.seriesId)}
                onFindRelease={() => props.onFindRelease(series.seriesId)}
                onUnfollow={() => props.onUnfollow(series.seriesId)}
              />
            </div>
          </div>
          <div className="followed-series-card-body">
            <FollowedSeriesBanners
              isAllPaused={series.isAllPaused}
              isNyaaEnabled={series.nyaa?.isEnabled === true}
              hasSources={series.sources.length > 0}
              stalledDays={getStalledDays(series, now)}
              failedJobs={props.failedJobs}
              expandedKeys={expandedKeys}
              retryBusyJobId={findRetryBusyJobId(props.failedJobs, props.busyKeys)}
              onAddSource={() => onAddSource(series.seriesId)}
              onFindRelease={() => props.onFindRelease(series.seriesId)}
              onToggleMessage={onToggleDetails}
              onRetry={props.onRetryFailedJob}
            />
            {props.downloadingJobs.map((job) => (
              <DownloadBar key={job.id} codes={job.codes} fraction={job.progress} />
            ))}
            {series.strips.length === 0 ? (
              <EmptyState size="small" text={getEmptyStripsText(series.sources.length)} />
            ) : (
              <div className="followed-series-card-strips">
                {series.strips.map(({ seasonNumber, episodes }) => (
                  <SeasonStrip
                    key={seasonNumber}
                    {...getStripView(seasonNumber, episodes, now, (number) => isJustImported(seasonNumber, number))}
                    onFindMissing={() => onFindMissing(series.seriesId, seasonNumber)}
                    onLandingEnd={(number) => props.onLandingEnd?.(getCellKey(series.seriesId, seasonNumber, number))}
                  />
                ))}
              </div>
            )}
            <ReplacementHint
              candidates={series.candidates.filter((candidate) => candidate.isBetterThanFile)}
              nextStep="To replace the files, preview the candidate and confirm the files."
            />
            <CandidateList
              candidates={series.candidates}
              helpText="Releases that the service found and did not download. Preview one or dismiss it."
              onPreview={(candidate) => props.onPreviewCandidate(series.seriesId, candidate)}
              onDismissCandidate={props.onDismissCandidate}
              getFocusFallback={() => titleRef.current}
            />
            <SourcesBlock
              seriesId={series.seriesId}
              sources={series.sources}
              nyaa={series.nyaa}
              expandedKeys={expandedKeys}
              busyKeys={props.busyKeys}
              shownSourceIds={props.shownSourceIds}
              now={now}
              onAddSource={() => onAddSource(series.seriesId)}
              onToggleDetails={onToggleDetails}
              onPauseToggle={props.onPauseToggle}
              onSavePriority={props.onSavePriority}
              onSaveNyaaPriority={props.onSaveNyaaPriority}
              onToggleNyaa={props.onToggleNyaa}
              onOpenMapper={props.onOpenMapper}
              onCheckSource={props.onCheckSource}
              onMoveSource={props.onMoveSource}
              onCopyLink={props.onCopyLink}
              onRemoveSource={props.onRemoveSource}
            />
          </div>
        </div>
      </Card>
    </article>
  )
}
