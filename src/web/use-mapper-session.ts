import { useEffect, useRef, useState } from 'react'
import { sendDownloadRequest, sendPreviewRequest } from './api'
import type { DownloadRequest, PreviewAnswer, StateAnswer } from './api'
import type { ToastContent } from './components/Toast'
import type { MapperAction } from './mapper-actions'
import {
  applyActionById,
  applyDownloadResult,
  applyPreviewResult,
  getJumpSeriesId,
  getPreviewRequest,
  getResultToast,
  openMapper,
  openSeriesPicker,
  startDownload,
  startPreview,
  startPreviewOverRows,
} from './mapper-state'
import type { LaterPreviewCause, MapperInput, MapperState } from './mapper-state'
import { findSeriesOfNewPreview } from './palette'
import type { PreviewSubject } from './palette'
import type { PolledState } from './polling'
import type { HiddenItems } from './removals'
import { applyJumpEvent } from './series-states'
import type { JumpEvent, WaitingJump } from './series-states'
import { useDiscardQuestion } from './use-discard-question'
import { useMapperToasts } from './use-mapper-toasts'

type MapperSessionParts = {
  /** The state answer of this render. A new preview waits for the first answer, because the series come with it. */
  answer: StateAnswer | null
  /** The items that the removals hide in that answer. A new preview does not pick their series. */
  hiddenItems: HiddenItems
  refresh: () => Promise<PolledState>
  /** The newest state answer, for the series title of the result toast. */
  getShownAnswer: () => StateAnswer | null
  addToast: (toast: ToastContent) => void
  /** Jumps to the card of the series in the given state answer. */
  startJump: (seriesId: number, polled: PolledState) => void
  /** Runs when a mapper opens, so that the page closes the parts that the mapper covers. */
  onOpen: () => void
  /** Runs when the mapper has left the screen. isDownloaded is true when a started download closed the mapper. */
  onLeft: (isDownloaded: boolean) => void
  onPreviewAnswer: (answer: PreviewAnswer) => void
}

/**
 * The mapper of the page: the ids of the mappers, a new preview that opens or waits for 'Discard the mapping?',
 * the preview requests, the download request and the jump to the card after the mapper left. The rules are pure
 * functions in mapper-state.ts and series-states.ts.
 */
export function useMapperSession({ answer, hiddenItems, refresh, getShownAnswer, ...parts }: MapperSessionParts) {
  const [mapper, setMapper] = useState<MapperState | null>(null)
  const nextMapperId = useRef(1)
  const waitingJump = useRef<WaitingJump | null>(null)
  // The answer of a download request arrives after later renders, so it reads the newest mapper here.
  const newestMapper = useRef(mapper)
  useEffect(() => {
    newestMapper.current = mapper
  })
  // The modal mapper makes the page inert until its exit ends. A toast added during the exit is never announced, so
  // the result toast waits for that end.
  const resultToast = useRef<ToastContent | null>(null)
  const isClosedByDownload = useRef(false)

  const applyActionTo = (mapperId: number, action: MapperAction) =>
    setMapper((current) => applyActionById(current, mapperId, action))
  useMapperToasts(mapper, parts.addToast, applyActionTo)

  function takeMapperId(): number {
    const id = nextMapperId.current
    nextMapperId.current += 1
    return id
  }

  function sendJumpEvent(event: JumpEvent): WaitingJump | null {
    const { waiting, jump } = applyJumpEvent(waitingJump.current, event)
    waitingJump.current = waiting
    return jump
  }

  function addResultToast() {
    if (resultToast.current !== null) parts.addToast(resultToast.current)
    resultToast.current = null
  }

  /** Shows the mapper in the given state. A state with a series waits for a preview, and this sends its request. */
  function loadPreview(state: MapperState) {
    // A preview can wait for the first state answer, and the owner can open the activity sheet during that time.
    parts.onOpen()
    // A new mapper can open while the old mapper is still leaving the screen. The new mapper then covers the page,
    // and the old mapper does not report the end of its exit.
    sendJumpEvent({ kind: 'mapperOpened' })
    isClosedByDownload.current = false
    addResultToast()
    setMapper(state)
    const { id, seriesId, requestNumber } = state
    if (seriesId === null) return
    void sendPreviewRequest(getPreviewRequest({ ...state, seriesId })).then((result) => {
      setMapper((current) => applyPreviewResult(current, id, requestNumber, result))
      if ('answer' in result) parts.onPreviewAnswer(result.answer)
    })
  }

  const close = () => setMapper(null)
  const changeSeries = () => setMapper((current) => current && openSeriesPicker(current))
  const { openPreviewOrAsk, ...discardQuestion } = useDiscardQuestion(mapper, { loadPreview, close, changeSeries })

  /** Sends the download request of the open mapper. The result belongs to the mapper that sent the request. */
  async function runDownload(request: DownloadRequest) {
    if (mapper === null) return
    const { id, seriesId } = mapper
    setMapper((current) => current && startDownload(current))
    const result = await sendDownloadRequest(request)
    const series = getShownAnswer()?.series.find((item) => item.id === seriesId)
    const toast = getResultToast(newestMapper.current, id, result, series?.title ?? null)
    const jumpSeriesId = getJumpSeriesId(newestMapper.current, id, result)
    setMapper((current) => applyDownloadResult(current, id, result))
    // Only a result that closes the mapper has a toast.
    resultToast.current = toast
    const refreshed = refresh()
    if (jumpSeriesId !== null) {
      isClosedByDownload.current = true
      sendJumpEvent({ kind: 'mapperClosedByResult', seriesId: jumpSeriesId, refreshed })
    }
  }

  /** The card of a followed series exists only in the state answer after the download request. */
  async function jumpAfterMapperLeft() {
    parts.onLeft(isClosedByDownload.current)
    addResultToast()
    const jump = sendJumpEvent({ kind: 'mapperLeft' })
    if (jump !== null) parts.startJump(jump.seriesId, await jump.refreshed)
  }

  return {
    mapper,

    /**
     * Opens a new preview of a link, a file or a torrent, or lets it wait for 'Discard the mapping?'. A preview
     * before the first state answer asks for the state now, and a failed request shows its error text.
     */
    async openPreview(input: MapperInput, subject: PreviewSubject, targetSeriesId: number | null) {
      const state = answer === null ? await refresh() : { answer, errorText: null }
      if (state.answer === null) {
        if (state.errorText !== null) parts.addToast({ message: state.errorText, tone: 'bad', icon: 'alert' })
        return
      }
      const seriesId = findSeriesOfNewPreview(subject, targetSeriesId, state.answer, hiddenItems)
      openPreviewOrAsk(openMapper(takeMapperId(), input, seriesId))
    },

    /** Opens the mapper for an input whose series is certain, and loads its preview. */
    openMapperOfSeries(input: MapperInput, seriesId: number) {
      loadPreview(openMapper(takeMapperId(), input, seriesId))
    },

    /** The callbacks of the mapper screen. */
    screen: {
      ...discardQuestion,
      onPickSeries(seriesId: number) {
        if (mapper !== null) loadPreview(startPreview(mapper, seriesId))
      },
      onRetry() {
        if (mapper !== null && mapper.seriesId !== null) loadPreview(startPreview(mapper, mapper.seriesId))
      },
      onLaterPreview(cause: LaterPreviewCause) {
        const loading = mapper && startPreviewOverRows(mapper, cause)
        if (loading !== null && loading !== mapper) loadPreview(loading)
      },
      onChangeSeries: changeSeries,
      onAction(action: MapperAction) {
        if (mapper !== null) applyActionTo(mapper.id, action)
      },
      onDownload: (request: DownloadRequest) => void runDownload(request),
      onExitEnd: () => void jumpAfterMapperLeft(),
      onClose: close,
    },
  }
}
