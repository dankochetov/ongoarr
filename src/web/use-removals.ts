import { useEffect, useRef, useState } from 'react'
import { client } from './api'
import type { StateAnswer } from './api'
import type { ToastContent } from './components/Toast'
import { findSeriesOfSource } from './palette'
import type { PolledState } from './polling'
import {
  addRemoval,
  applyRemovalResult,
  applyUndo,
  buildMovieUnfollowToast,
  buildRemovalToast,
  getAnswerWithoutHiddenItems,
  getHiddenItems,
  getRemovalsBeforeUnfollow,
  getRemovalsToSend,
} from './removals'
import type { Removal, RemovalEvent, RemovalTarget } from './removals'
import type { RequestResponse } from './request-errors'

type PolledAnswer = Pick<PolledState, 'answer' | 'answerNumber'>

type RemovalParts = PolledAnswer & {
  addToast: (toast: ToastContent) => number
  closeToasts: (toastIds: readonly number[]) => void
  runAction: (
    action: 'remove' | 'unfollow' | 'unfollowMovie',
    targetId: number,
    send: () => Promise<RequestResponse<unknown>>,
  ) =>
    Promise<boolean>
  getLastRequestNumber: () => number
  /** Jumps to the card of a series whose unfollow the owner undid. */
  onJump: (seriesId: number) => void
}

/**
 * The removals of sources and the unfollows of the page. A removal hides its item and offers 'Undo', and its
 * request waits for the end of the Undo time. The rules are pure functions in removals.ts.
 */
export function useRemovals({ answer, answerNumber, ...parts }: RemovalParts) {
  const [removals, setRemovalsState] = useState<readonly Removal[]>([])
  const [restoredSource, setRestoredSource] = useState<{ sourceId: number } | null>(null)
  // Two events of one moment, like the end of a toast time and a hidden tab, must both see the newest list.
  const newestRemovals = useRef(removals)
  // A move waits for the requests of the removals that run at its start.
  const runningRemovals = useRef(new Set<Promise<void>>())
  // 'Undo' runs from a toast that was built at an earlier state answer, so it reads the newest one here.
  const newestAnswer = useRef<PolledAnswer>({ answer, answerNumber })
  useEffect(() => {
    newestAnswer.current = { answer, answerNumber }
  })
  const hiddenItems = getHiddenItems(removals, answerNumber)
  const shownSeries = answer === null ? [] : getAnswerWithoutHiddenItems(answer, hiddenItems).followedSeries

  function setRemovals(list: readonly Removal[]) {
    newestRemovals.current = list
    setRemovalsState(list)
  }

  async function sendRemoval({ target, toastId }: Removal) {
    // The browser completes a request with this option after the page is gone.
    const init = { keepalive: true }
    let lastStateRequestNumber = 0
    const send = async () => {
      let response
      if (target.kind === 'source') {
        response = await client.api.sources.remove.$post({ json: { sourceId: target.sourceId } }, { init })
      } else if (target.kind === 'series') {
        response = await client.api.follow.$post({ json: { seriesId: target.seriesId, isFollowed: false } }, { init })
      } else {
        response = await client.api.follow.$post({ json: { movieId: target.movieId, isFollowed: false } }, { init })
      }
      lastStateRequestNumber = parts.getLastRequestNumber()
      return response
    }
    let isAccepted: boolean
    if (target.kind === 'source') isAccepted = await parts.runAction('remove', target.sourceId, send)
    else if (target.kind === 'series') isAccepted = await parts.runAction('unfollow', target.seriesId, send)
    else isAccepted = await parts.runAction('unfollowMovie', target.movieId, send)
    setRemovals(applyRemovalResult(newestRemovals.current, toastId, isAccepted, lastStateRequestNumber))
  }

  function sendWaitingRemovals(removalEvent: RemovalEvent) {
    const { removals: kept, sent, closedToastIds } = getRemovalsToSend(newestRemovals.current, removalEvent)
    setRemovals(kept)
    parts.closeToasts(closedToastIds)
    for (const removal of sent) {
      const request = sendRemoval(removal)
      runningRemovals.current.add(request)
      void request.then(() => runningRemovals.current.delete(request))
    }
  }

  /** A state answer without the items that the removals hide. The defaults are the newest answer and removals. */
  function getShownAnswer(polled = newestAnswer.current, list = newestRemovals.current): StateAnswer | null {
    if (polled.answer === null) return null
    return getAnswerWithoutHiddenItems(polled.answer, getHiddenItems(list, polled.answerNumber))
  }

  function undo(toastId: number) {
    const { removals: kept, restoredSource: source, jumpSeriesId } = applyUndo(newestRemovals.current, toastId)
    setRemovals(kept)
    if (source !== null) setRestoredSource(source)
    if (jumpSeriesId !== null) parts.onJump(jumpSeriesId)
  }

  // The browser can close a hidden tab without another event, so every waiting removal is sent at this moment.
  useEffect(() => {
    function sendForClosedTab(event: Event) {
      if (event.type === 'pagehide' || document.visibilityState === 'hidden') sendWaitingRemovals({ kind: 'closedTab' })
    }
    document.addEventListener('visibilitychange', sendForClosedTab)
    window.addEventListener('pagehide', sendForClosedTab)
    return () => {
      document.removeEventListener('visibilitychange', sendForClosedTab)
      window.removeEventListener('pagehide', sendForClosedTab)
    }
  })

  return {
    hiddenItems,
    shownSeries,
    restoredSource,
    hasWaitingRemovals: removals.some((removal) => !removal.isSent),
    getShownAnswer,

    /** Hides the item and offers 'Undo'. The request waits for the end of the Undo time. */
    startRemoval(target: RemovalTarget) {
      const onUndo = () => undo(toastId)
      const onExpire = () => sendWaitingRemovals({ kind: 'toast', toastId })
      let toast: ToastContent
      if (target.kind === 'movie') {
        const movie = getShownAnswer()?.followedMovies?.find((item) => item.movieId === target.movieId)
        if (movie === undefined) return
        toast = buildMovieUnfollowToast(movie, onUndo, onExpire)
      } else {
        const list =
          target.kind === 'series'
            ? getRemovalsBeforeUnfollow(newestRemovals.current, target.seriesId)
            : newestRemovals.current
        const series = getShownAnswer(newestAnswer.current, list)?.followedSeries.find(
          (item) => item.seriesId === target.seriesId,
        )
        if (series === undefined) return
        toast = buildRemovalToast(series, target, onUndo, onExpire)
      }
      const toastId: number = parts.addToast(toast)
      setRemovals(addRemoval(newestRemovals.current, target, toastId))
    },

    /** The close button of an Undo toast ends the Undo time. */
    endUndoTime(toastId: number) {
      sendWaitingRemovals({ kind: 'toast', toastId })
    },

    /** The server must remove the hidden sources first, so that it moves among the sources that the card shows. */
    async sendRemovalsBeforeMove(sourceId: number) {
      const seriesId = findSeriesOfSource(sourceId, shownSeries)
      if (seriesId !== null) sendWaitingRemovals({ kind: 'move', seriesId })
      await Promise.all(runningRemovals.current)
    },
  }
}
