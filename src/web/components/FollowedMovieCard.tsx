import './FollowedMovieCard.css'
import { useEffect, useRef } from 'react'
import { findRetryBusyJobId, getBusyKey } from '../actions'
import type { FollowedMovie, Job } from '../api'
import { getFailedBannerMessage, getRetryLabel, isFailedJobThatNeedsAttention } from '../failed-jobs'
import { formatMovieStatus, getMovieTitle } from '../formats'
import { getMovieStatusLine, getReleaseDateText, getSearchLine } from '../movie-states'
import { getMovieDetailPath } from '../../shared/detail-paths'
import { Button } from './Button'
import { Card } from './Card'
import { CandidateList } from './CandidateList'
import { FollowedMovieMenu } from './FollowedMovieMenu'
import { MovieFileRow } from './MovieFileRow'
import { PageLink } from './PageLink'
import { Poster } from './Poster'
import { ProgressBar } from './ProgressBar'
import { ReplacementHint } from './ReplacementHint'
import { useFocusFallback } from './use-focus-fallback'

type FollowedMovieCardProps = {
  movie: FollowedMovie
  now: Date
  posterUrl: string
  busyKeys: ReadonlySet<string>
  /** False on the detail page of the movie, where a link to the same page has no use. The default is true. */
  isTitleLink?: boolean
  /** The count of the jump whose target is this card, or nothing. The card is highlighted while it has one. */
  jumpCount?: number | null
  onFlashEnd?: () => void
  onFindRelease: (movieId: number) => void
  onUnfollow: (movieId: number) => void
  onOpenDetail: (movieId: number) => void
  onRetryFailedJob: (job: Job) => void
  /** Opens the preview of the candidate, where the owner downloads it. */
  onDownloadCandidate: (movieId: number, candidateId: number) => void
  /** Gives false when the service refused the dismiss. */
  onDismissCandidate: (candidateId: number) => Promise<boolean>
}

export function FollowedMovieCard(props: FollowedMovieCardProps) {
  const { movie, now } = props
  const title = getMovieTitle(movie.title)
  // The answer has no title when Radarr no longer has the movie or when the read of Radarr failed. The state and the
  // file then come from missing data.
  const hasRadarrFacts = movie.title !== null
  const titleId = `movie-card-title-${movie.movieId}`
  const meta = [
    movie.year === null ? null : String(movie.year),
    movie.status === null ? null : formatMovieStatus(movie.status),
  ]
  const searchLine = getSearchLine(movie, now)
  const releaseDateText = getReleaseDateText(movie.digitalRelease)
  const downloadingJobs = movie.jobs.filter((job) => job.state === 'downloading')
  const failedJobs = movie.jobs.filter(isFailedJobThatNeedsAttention)
  const retryBusyJobId = findRetryBusyJobId(failedJobs, props.busyKeys)
  // When new data or a dismissed row takes the focused button away, the focus goes to the title of the card.
  const titleRef = useRef<HTMLHeadingElement>(null)
  const focusHandlers = useFocusFallback(() => titleRef.current)
  const hasFile = movie.file !== null
  const articleRef = useRef<HTMLElement>(null)
  const jumpCount = props.jumpCount ?? null

  useEffect(() => {
    if (jumpCount === null) return
    const isMotionReduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    articleRef.current!.scrollIntoView({ block: 'start', behavior: isMotionReduced ? 'instant' : 'smooth' })
    titleRef.current!.focus({ preventScroll: true })
  }, [jumpCount])

  return (
    <article
      ref={articleRef}
      className="followed-movie-card"
      aria-labelledby={titleId}
      {...focusHandlers}
      onAnimationEnd={(event) => {
        if (event.animationName.startsWith('card-flash')) props.onFlashEnd?.()
      }}
    >
      <Card isFlashing={jumpCount !== null}>
        <div className="followed-movie-card-layout">
          <Poster url={hasRadarrFacts ? props.posterUrl : null} alt={`Poster of ${title}`} size="card" />
          <div className="followed-movie-card-head">
            <div className="followed-movie-card-titles">
              <h3 id={titleId} ref={titleRef} tabIndex={-1}>
                {props.isTitleLink === false ? (
                  title
                ) : (
                  <PageLink
                    href={getMovieDetailPath(movie.movieId)}
                    className="followed-movie-card-title-link"
                    onOpen={() => props.onOpenDetail(movie.movieId)}
                  >
                    {title}
                  </PageLink>
                )}
              </h3>
              <p className="followed-movie-card-meta">
                {meta
                  .filter((text) => text !== null)
                  .map((text) => (
                    <span key={text}>{text}</span>
                  ))}
              </p>
            </div>
            <FollowedMovieMenu
              movieTitle={title}
              isUnfollowBusy={props.busyKeys.has(getBusyKey('unfollowMovie', movie.movieId))}
              onFindRelease={() => props.onFindRelease(movie.movieId)}
              onUnfollow={() => props.onUnfollow(movie.movieId)}
            />
          </div>
          <div className="followed-movie-card-body">
            {hasRadarrFacts ? (
              <>
                <p className="followed-movie-card-status" data-state={movie.state}>
                  {getMovieStatusLine(movie.state)}
                </p>
                {searchLine !== null && <p className="help-text">{searchLine}</p>}
                {releaseDateText !== null && <p className="help-text">{releaseDateText}</p>}
              </>
            ) : (
              <p className="followed-movie-card-status">Radarr sent no facts about this movie.</p>
            )}
            {downloadingJobs.map((job) => (
              <ProgressBar key={job.id} fraction={job.progress} ariaLabel={`Download of ${title}`} />
            ))}
            {failedJobs.map((job) => (
              <div key={job.id} className="followed-movie-card-failure">
                <p>{getFailedBannerMessage(job)}</p>
                <Button
                  label={getRetryLabel(job)}
                  icon="refresh"
                  size={36}
                  isBusy={retryBusyJobId === job.id}
                  onClick={() => props.onRetryFailedJob(job)}
                />
              </div>
            ))}
            {hasRadarrFacts && <MovieFileRow file={movie.file} />}
            <ReplacementHint
              candidates={movie.candidates.filter((candidate) => candidate.isBetterThanFile)}
              nextStep="To replace the file, press Replace on the candidate."
            />
            <CandidateList
              candidates={movie.candidates}
              helpText={
                hasFile
                  ? 'Releases that the service found and did not download. Replace the file with one or dismiss it.'
                  : 'Releases that the service found and did not download. Download one or dismiss it.'
              }
              previewLabel={hasFile ? 'Replace' : 'Download'}
              defaultReason={hasFile ? undefined : 'Adds the movie.'}
              onPreview={(candidate) => props.onDownloadCandidate(movie.movieId, candidate.id)}
              onDismissCandidate={props.onDismissCandidate}
              getFocusFallback={() => titleRef.current}
            />
          </div>
        </div>
      </Card>
    </article>
  )
}
