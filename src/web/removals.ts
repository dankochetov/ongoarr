import { getLabels } from '../shared/labels'
import type { FollowedMovie, FollowedSeries, StateAnswer } from './api'
import type { ToastContent } from './components/Toast'
import { getMovieTitle, getSeriesTitle } from './formats'
import { UNDO_LABEL } from './toasts'

/** What the owner removed: one source, a followed series with all its sources, or a followed movie. */
export type RemovalTarget =
  | { kind: 'source'; sourceId: number; seriesId: number }
  | { kind: 'series'; seriesId: number }
  | { kind: 'movie'; movieId: number }

/** The removal of a source or of a followed series. */
export type SeriesRemovalTarget = Exclude<RemovalTarget, { kind: 'movie' }>

/**
 * A removal waits during its Undo time, and then the page sends its request.
 * It stays in the list after its item is gone from the state answers, and it hides nothing from then on.
 */
export type Removal = {
  target: RemovalTarget
  /** The toast that offers 'Undo' for this removal. Each removal has its own toast. */
  toastId: number
  /** False during the Undo time. */
  isSent: boolean
  /** The number of the newest state request that had started when the request of the removal ended. */
  lastStateRequestNumber: number | null
}

export type HiddenItems = {
  seriesIds: ReadonlySet<number>
  sourceIds: ReadonlySet<number>
  movieIds: ReadonlySet<number>
}

/**
 * A removal hides its item during the Undo time and during its request. After the request the item stays hidden
 * until the page applied the answer of a later state request, because an earlier answer can still hold the item.
 */
export function getHiddenItems(removals: readonly Removal[], answerNumber: number): HiddenItems {
  const targets = removals
    .filter(({ lastStateRequestNumber }) => lastStateRequestNumber === null || answerNumber <= lastStateRequestNumber)
    .map((removal) => removal.target)
  return {
    seriesIds: new Set(targets.flatMap((target) => (target.kind === 'series' ? [target.seriesId] : []))),
    sourceIds: new Set(targets.flatMap((target) => (target.kind === 'source' ? [target.sourceId] : []))),
    movieIds: new Set(targets.flatMap((target) => (target.kind === 'movie' ? [target.movieId] : []))),
  }
}

/**
 * The state answer without the hidden followed series, sources and movies. The jobs stay.
 * The rows of a card take their place numbers from their positions, so the other sources of a series with
 * a hidden source get the labels that fit the shown rows. Every other value stays as the answer gave it.
 */
export function getAnswerWithoutHiddenItems(answer: StateAnswer, hiddenItems: HiddenItems): StateAnswer {
  const followedSeries = answer.followedSeries
    .filter((series) => !hiddenItems.seriesIds.has(series.seriesId))
    .map((series) => {
      const sources = series.sources.filter((source) => !hiddenItems.sourceIds.has(source.id))
      if (sources.length === series.sources.length) return series
      const labels = getLabels(sources.map(({ id, siteName }, index) => ({ id, siteName, rank: index + 1 })))
      return { ...series, sources: sources.map((source) => ({ ...source, label: labels.get(source.id)! })) }
    })
  const followedMovies = answer.followedMovies?.filter((movie) => !hiddenItems.movieIds.has(movie.movieId))
  return { ...answer, followedSeries, ...(followedMovies === undefined ? {} : { followedMovies }) }
}

/**
 * The series is the one that the page shows at the press, so the toast names a source by the label that fits
 * the shown sources. An unfollow counts the sources of that series.
 */
export function buildRemovalToast(
  series: FollowedSeries,
  target: SeriesRemovalTarget,
  onUndo: () => void,
  onExpire: () => void,
): ToastContent {
  const title = getSeriesTitle(series.title)
  const count = series.sources.length
  const sourcesText = count === 0 ? '' : count === 1 ? ' and its source' : ` and its ${count} sources`
  let message = `Stopped following ${title}${sourcesText}. Files and torrents stay.`
  if (target.kind === 'source') {
    const label = series.sources.find((source) => source.id === target.sourceId)?.label ?? 'the source'
    message = `Deleted ${label} from ${title}. Episodes that it downloaded stay.`
  }
  return { message, tone: 'neutral', icon: 'unfollow', action: { label: UNDO_LABEL, onRun: onUndo }, onExpire }
}

export function buildMovieUnfollowToast(movie: FollowedMovie, onUndo: () => void, onExpire: () => void): ToastContent {
  const message = `Stopped following ${getMovieTitle(movie.title)}. The file and the torrent stay.`
  return { message, tone: 'neutral', icon: 'unfollow', action: { label: UNDO_LABEL, onRun: onUndo }, onExpire }
}

/** An event that ends the Undo time of waiting removals. */
export type RemovalEvent =
  /** The time of the toast ended, or the owner closed the toast. This toast leaves the screen by itself. */
  | { kind: 'toast'; toastId: number }
  /** The tab became hidden, or the page unloads. */
  | { kind: 'closedTab' }
  /** The owner moves a source of the series. The server must remove the hidden sources of the series first. */
  | { kind: 'move'; seriesId: number }

/**
 * Ends the Undo time of the waiting removals that the event names. The page sends the requests of the removals
 * in `sent` and closes the toasts in `closedToastIds`. An unfollow that is sent replaces the waiting source removals
 * of its series: they leave the list without a request.
 */
export function getRemovalsToSend(
  removals: readonly Removal[],
  removalEvent: RemovalEvent,
): { removals: Removal[]; sent: Removal[]; closedToastIds: number[] } {
  const isSourceOf = ({ target }: Removal, seriesId: number) =>
    target.kind === 'source' && target.seriesId === seriesId
  const isEnding = (removal: Removal) => {
    if (removal.isSent) return false
    if (removalEvent.kind === 'toast') return removal.toastId === removalEvent.toastId
    if (removalEvent.kind === 'move') return isSourceOf(removal, removalEvent.seriesId)
    return removalEvent.kind === 'closedTab'
  }
  const unfollowedIds = removals
    .filter(isEnding)
    .flatMap(({ target }) => (target.kind === 'series' ? [target.seriesId] : []))
  const isDropped = (removal: Removal) =>
    !removal.isSent && unfollowedIds.some((seriesId) => isSourceOf(removal, seriesId))
  const markSent = (removal: Removal) => (isEnding(removal) ? { ...removal, isSent: true } : removal)
  return {
    removals: removals.filter((removal) => !isDropped(removal)).map(markSent),
    sent: removals.filter((removal) => isEnding(removal) && !isDropped(removal)).map(markSent),
    closedToastIds: removals
      .filter((removal) => isEnding(removal) || isDropped(removal))
      .map((removal) => removal.toastId)
      .filter((toastId) => removalEvent.kind !== 'toast' || toastId !== removalEvent.toastId),
  }
}

/** A new removal waits for the end of its Undo time. The waiting removals stay, so an undone unfollow keeps them. */
export function addRemoval(removals: readonly Removal[], target: RemovalTarget, toastId: number): Removal[] {
  return [...removals, { target, toastId, isSent: false, lastStateRequestNumber: null }]
}

/**
 * The removals that hide items from the toast of an unfollow of the series. The unfollow request also removes
 * the sources whose removal still waits, so the toast counts them.
 */
export function getRemovalsBeforeUnfollow(removals: readonly Removal[], seriesId: number): Removal[] {
  return removals.filter(({ target, isSent }) => isSent || target.kind !== 'source' || target.seriesId !== seriesId)
}

/**
 * 'Undo' drops a removal that still waits, and its item returns. A removal that was sent stays.
 * After an undone source removal the focus goes to the name button of `restoredSource`.
 * After an undone unfollow the page jumps to the card of the series `jumpSeriesId`.
 */
export function applyUndo(
  removals: readonly Removal[],
  toastId: number,
): { removals: readonly Removal[]; restoredSource: { sourceId: number } | null; jumpSeriesId: number | null } {
  const removal = removals.find((item) => item.toastId === toastId && !item.isSent)
  if (removal === undefined) return { removals, restoredSource: null, jumpSeriesId: null }
  const { target } = removal
  return {
    removals: removals.filter((item) => item !== removal),
    restoredSource: target.kind === 'source' ? { sourceId: target.sourceId } : null,
    jumpSeriesId: target.kind === 'series' ? target.seriesId : null,
  }
}

/** A request that failed drops its removal, so the item returns. */
export function applyRemovalResult(
  removals: readonly Removal[],
  toastId: number,
  isAccepted: boolean,
  lastStateRequestNumber: number,
): Removal[] {
  if (!isAccepted) return removals.filter((removal) => removal.toastId !== toastId)
  return removals.map((removal) => (removal.toastId === toastId ? { ...removal, lastStateRequestNumber } : removal))
}
