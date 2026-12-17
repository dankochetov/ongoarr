import { useId, useLayoutEffect, useRef, useState } from 'react'
import type { ComponentProps, RefObject } from 'react'
import { formatSingleCode } from '../../shared/episodes'
import { getLastPathPart } from '../../shared/versions'
import type { DownloadRequest } from '../api'
import { getSeasons } from '../episode-grid'
import { formatSize, getSeriesTitle } from '../formats'
import type { MapperAction } from '../mapper-actions'
import {
  getConfirmFacts,
  getFooterFacts,
  getMapperCounts,
  getMapperFiles,
  getProblems,
  hasFileForEveryLinkedEpisode,
  hasUnsavedWork,
} from '../mapper-files'
import type { MapperView } from '../mapper-files'
import {
  getDownloadRequest,
  getFollowPriority,
  getFollowSwitch,
  getInputLabel,
  getMapperTitle,
  getShownNumbering,
  isMagnetPreview,
  isReplacementPreview,
} from '../mapper-state'
import type { DiscardAnswer, DiscardQuestion, LaterPreviewCause, MapperState } from '../mapper-state'
import { getNumberingFacts } from '../numbering-line'
import { PRIORITY_HELP_TEXT } from '../priority'
import { AllLinkedHaveFilesNotice } from './AllLinkedHaveFilesNotice'
import { DiscardMappingConfirm } from './DiscardMappingConfirm'
import { EpisodePicker } from './EpisodePicker'
import { FollowSwitch } from './FollowSwitch'
import { MapperConfirmButton } from './MapperConfirmButton'
import { MapperDialog } from './MapperDialog'
import { MapperFooter } from './MapperFooter'
import { MapperHead } from './MapperHead'
import { MapperRows } from './MapperRows'
import { MapperToolsBar } from './MapperToolsBar'
import { NumberingControl } from './NumberingControl'
import { NumberingLine } from './NumberingLine'
import { PreviewFailure } from './PreviewFailure'
import { PreviewLoading } from './PreviewLoading'
import { PriorityField } from './PriorityField'
import { ProblemList } from './ProblemList'
import { RangeControl } from './RangeControl'
import { SeriesPicker } from './SeriesPicker'
import type { PickableSeries } from './SeriesPicker'
import { useLinkDrag } from './use-link-drag'

const FOLLOW_PRIORITY_ID = 'mapper-follow-priority'
const FOLLOW_PRIORITY_HELP_ID = `${FOLLOW_PRIORITY_ID}-help`

type MapperScreenProps = {
  /** The open mapper, or nothing while no mapper is open. */
  state: MapperState | null
  /** Every series of Sonarr, for the series picker and for the head. */
  seriesList: readonly PickableSeries[]
  /** The number of sources of the series of the mapper on the page. It is 0 for a series that is not followed. */
  sourceCount: number
  /** The keys of the long texts that are shown in full. */
  expandedKeys: ReadonlySet<string>
  /** True below 768 px. The mapper then shows the list alone and has no view switch. */
  isNarrow: boolean
  onPickSeries: (seriesId: number) => void
  onRetry: () => void
  /** Reports what asks for a preview over the rows: 'Ask Sonarr again', the numbering control, or 'Try again'. */
  onLaterPreview: (cause: LaterPreviewCause) => void
  onChangeSeries: () => void
  onToggleDetails: (key: string) => void
  /** Reports each action of the owner on the links, the ticks and the filter. */
  onAction: (action: MapperAction) => void
  /** Reports the download request of a press on the confirm button. */
  onDownload: (request: DownloadRequest) => void
  /** Reports that the closed mapper has left the screen. The page behind it can take the focus from then on. */
  onExitEnd?: () => void
  onClose: () => void
  /** The question 'Discard the mapping?' from its opening until the end of its exit, or nothing. */
  discardQuestion: DiscardQuestion | null
  /** Asks the question before a close or a change of the series of a mapper with unsaved work. */
  onAskToDiscard: (cause: 'close' | 'changeSeries') => void
  onAnswerQuestion: (answer: DiscardAnswer) => void
  /** Reports that the question has closed. The answer runs then, with the focus back in the mapper. */
  onQuestionEnd: () => void
}

type LoadedState = MapperState & { step: Extract<MapperState['step'], { kind: 'loaded' }> }

type MapperParts = Pick<ComponentProps<typeof MapperDialog>, 'tools' | 'banner' | 'body' | 'problemList' | 'footer'>

/** What the loaded mapper needs besides the props of the screen. The screen keeps these values. */
type LoadedPartsInput = Pick<MapperScreenProps, 'expandedKeys' | 'isNarrow' | 'onToggleDetails' | 'onAction'> &
  Pick<MapperScreenProps, 'onLaterPreview'> & {
    shown: LoadedState
    seriesTitle: string | null
    sourceCount: number
    view: MapperView
    fileListRef: RefObject<HTMLUListElement | null>
    fileToFocus: { path: string } | undefined
    drag: ReturnType<typeof useLinkDrag>['drag']
    startDrag: ReturnType<typeof useLinkDrag>['startDrag']
    onOpenPicker: (path: string) => void
    onShowFile: (path: string) => void
    onConfirm: () => void
  }

/** The tools, the rows, the problem list and the footer of a mapper that shows the rows of a preview. */
function getLoadedParts(input: LoadedPartsInput): MapperParts {
  const { shown, view, expandedKeys, onAction, onLaterPreview, drag } = input
  const { step } = shown
  const isBusy = step.isDownloadRunning
  const isLoadingAgain = step.laterPreview?.isLoading ?? false
  const errorKey = `mapper-${shown.id}-preview-error`
  const footerFacts = getFooterFacts(step)
  const followSwitch = getFollowSwitch(step, input.seriesTitle, input.sourceCount)
  const followPriority = getFollowPriority(step)
  return {
    problemList: <ProblemList problems={step.mapping.problems} isDisabled={isBusy} onShowFile={input.onShowFile} />,
    tools: (
      <MapperToolsBar
        filter={step.mapping.filter}
        counts={getMapperCounts(step)}
        canUndo={step.mapping.undoSteps.length > 0}
        canRedo={step.mapping.redoSteps.length > 0}
        isDisabled={isBusy}
        isNarrow={input.isNarrow}
        numberingControl={
          <NumberingControl
            seasons={getSeasons(step.preview.episodes)}
            value={getShownNumbering(shown)}
            isLoading={isLoadingAgain}
            isDisabled={isBusy}
            onChange={(numbering) => onLaterPreview({ kind: 'setNumbering', numbering })}
            onStartEpisodeChange={(startEpisode) => onLaterPreview({ kind: 'setStartEpisode', startEpisode })}
          />
        }
        numberingLine={<NumberingLine {...getNumberingFacts(step.preview)} />}
        isLoadingAgain={isLoadingAgain}
        rangeControl={<RangeControl mapped={step} isDisabled={isBusy} onAction={onAction} />}
        view={input.isNarrow ? undefined : shown.view}
        onAction={onAction}
        onAskSonarrAgain={() => onLaterPreview({ kind: 'askSonarrAgain' })}
      />
    ),
    banner:
      step.laterPreview?.errorText != null ? (
        <PreviewFailure
          message={step.laterPreview.errorText}
          isExpanded={expandedKeys.has(errorKey)}
          onToggle={() => input.onToggleDetails(errorKey)}
          isRetryBusy={isLoadingAgain}
          isDisabled={isBusy}
          onRetry={() => onLaterPreview({ kind: 'tryAgain' })}
        />
      ) : undefined,
    body: (
      <>
        {!isReplacementPreview(shown.input) && hasFileForEveryLinkedEpisode(step) && <AllLinkedHaveFilesNotice />}
        <MapperRows
          mapped={step}
          view={view}
          seriesTitle={getSeriesTitle(input.seriesTitle)}
          isLoading={isLoadingAgain}
          isDisabled={isBusy}
          drag={drag}
          fileListRef={input.fileListRef}
          fileToFocus={input.fileToFocus}
          onAction={onAction}
          onOpenPicker={input.onOpenPicker}
          onDragStart={input.startDrag}
        />
      </>
    ),
    footer: (
      <MapperFooter
        step="mapping"
        selectedFileCount={footerFacts.selectedFileCount}
        sizeText={formatSize(footerFacts.downloadSize)}
        conflictCount={footerFacts.conflictCount}
        requestError={step.downloadError ?? undefined}
        followSwitch={
          followSwitch === null ? undefined : (
            <>
              <FollowSwitch {...followSwitch} onChange={(isFollowOn) => onAction({ kind: 'setFollow', isFollowOn })} />
              {followPriority !== null && (
                <div className="mapper-footer-priority">
                  <PriorityField
                    id={FOLLOW_PRIORITY_ID}
                    label="Priority of the new source"
                    shortLabel="Priority"
                    text={followPriority.text}
                    errorText={followPriority.errorText}
                    helpId={FOLLOW_PRIORITY_HELP_ID}
                    isBusy={isBusy}
                    onTextChange={(text) => onAction({ kind: 'setFollowPriority', text })}
                  />
                  <p id={FOLLOW_PRIORITY_HELP_ID} className="help-text">
                    {PRIORITY_HELP_TEXT}
                  </p>
                </div>
              )}
            </>
          )
        }
        confirmButton={
          <MapperConfirmButton
            {...getConfirmFacts(step, step.isFollowOn)}
            isBusy={isBusy}
            isDisabled={isLoadingAgain}
            onConfirm={input.onConfirm}
          />
        }
      />
    ),
  }
}

/** The body and the footer of a mapper that shows no rows: the series picker, the loading and the failed preview. */
function getPendingParts(
  shown: MapperState,
  props: Pick<MapperScreenProps, 'seriesList' | 'expandedKeys' | 'onToggleDetails'> &
    Pick<MapperScreenProps, 'onPickSeries' | 'onRetry' | 'onChangeSeries'>,
): MapperParts {
  const { step } = shown
  const errorKey = `mapper-${shown.id}-preview-error`
  return {
    body: (
      <>
        {step.kind === 'seriesPicker' && (
          // The key gives each opened mapper a new series picker, which then puts the focus on its first button.
          <SeriesPicker key={shown.id} series={props.seriesList} onPick={props.onPickSeries} />
        )}
        {step.kind === 'loading' && <PreviewLoading isMagnet={isMagnetPreview(shown.input)} />}
        {step.kind === 'failed' && (
          <PreviewFailure
            message={step.errorText}
            isExpanded={props.expandedKeys.has(errorKey)}
            onToggle={() => props.onToggleDetails(errorKey)}
            onRetry={props.onRetry}
            onChangeSeries={props.onChangeSeries}
          />
        )}
      </>
    ),
    footer: <MapperFooter step={step.kind === 'seriesPicker' ? 'seriesPicker' : 'loading'} />,
  }
}

export function MapperScreen(props: MapperScreenProps) {
  const { state, seriesList, expandedKeys, onToggleDetails, onAction } = props
  const titleId = useId()
  // A closed mapper keeps its content for the time of its exit animation. Its follow switch keeps its texts for that
  // time, also when the series has one more source by then.
  const [last, setLast] = useState({ state, sourceCount: props.sourceCount })
  if (state !== null && (state !== last.state || props.sourceCount !== last.sourceCount)) {
    setLast({ state, sourceCount: props.sourceCount })
  }
  const shown = state ?? last.state
  const sourceCount = state === null ? last.sourceCount : props.sourceCount
  const loaded: LoadedState | null = shown?.step.kind === 'loaded' ? { ...shown, step: shown.step } : null
  // The episode picker keeps its file for the time of its exit animation. It belongs to one opened mapper.
  const [picker, setPicker] = useState({ mapperId: 0, path: '', isOpen: false })
  const [fileToFocus, setFileToFocus] = useState<{ path: string }>()
  const view = props.isNarrow || shown === null ? 'list' : shown.view
  const fileListRef = useRef<HTMLUListElement>(null)
  // Each view builds a file list of its own. The render that changes the view reads the scroll position of the
  // old list, which is still on the page then, and the new list starts at that position.
  const [fileListPlace, setFileListPlace] = useState({ view, scrollTop: 0 })
  if (fileListPlace.view !== view) setFileListPlace({ view, scrollTop: fileListRef.current?.scrollTop ?? 0 })
  useLayoutEffect(() => {
    if (fileListRef.current !== null) fileListRef.current.scrollTop = fileListPlace.scrollTop
  }, [fileListPlace])
  const armedPort = loaded?.step.mapping.armedPort ?? null
  const { drag, startDrag, cancelDrag } = useLinkDrag(loaded?.step ?? null, onAction)
  // Below 768 px the mapper shows the list, which has no ports. The mapper state does not hold the width, so the
  // screen ends the drag and reports the end of the armed state. It does so before the list is painted.
  useLayoutEffect(() => {
    if (!props.isNarrow) return
    cancelDrag()
    if (armedPort !== null) onAction({ kind: 'disarmPort' })
  }, [props.isNarrow])
  if (shown === null) return null

  const { step } = shown
  const series = seriesList.find(({ id }) => id === shown.seriesId)
  const nameKey = `mapper-${shown.id}-release-name`
  const preview = loaded?.step.preview
  const pickerVideo = loaded && getMapperFiles(loaded.step).find((file) => file.path === picker.path)?.video
  const closePicker = () => setPicker((current) => ({ ...current, isOpen: false }))
  const isBusy = loaded?.step.isDownloadRunning ?? false
  const runOrAsk = (cause: 'close' | 'changeSeries') => {
    if (loaded !== null && hasUnsavedWork(loaded.step.mapping)) props.onAskToDiscard(cause)
    else if (cause === 'close') props.onClose()
    else props.onChangeSeries()
  }
  const parts =
    loaded === null
      ? getPendingParts(shown, props)
      : getLoadedParts({
          ...props,
          shown: loaded,
          seriesTitle: series?.title ?? null,
          sourceCount,
          view,
          fileListRef,
          fileToFocus,
          drag,
          startDrag,
          onOpenPicker: (path) => setPicker({ mapperId: shown.id, path, isOpen: true }),
          onShowFile: (path) => {
            onAction({ kind: 'showFile', path })
            setFileToFocus({ path })
          },
          onConfirm: () => {
            const request = getDownloadRequest(loaded)
            if (getProblems(loaded.step).length > 0) onAction({ kind: 'showProblems' })
            else if (getFollowPriority(loaded.step)?.errorText != null) {
              // The field names the problem. The request waits for a valid priority.
              document.getElementById(FOLLOW_PRIORITY_ID)?.focus()
            } else if (request !== null) {
              // The mapper is busy from now on, and a picker that stays open could not be used.
              closePicker()
              props.onDownload(request)
            }
          },
        })

  return (
    <>
      <MapperDialog
        isOpen={state !== null}
        titleId={titleId}
        hasRows={preview !== undefined}
        isBusy={isBusy}
        onRequestClose={(isClosedByBrowser) => (isClosedByBrowser ? props.onClose() : runOrAsk('close'))}
        onExitEnd={props.onExitEnd}
        onHistoryShortcut={(kind) => onAction({ kind })}
        onDisarmPort={armedPort === null ? undefined : () => onAction({ kind: 'disarmPort' })}
        onCancelDrag={drag === null ? undefined : cancelDrag}
        head={
          <MapperHead
            titleId={titleId}
            title={getMapperTitle(step.kind, series?.title ?? null)}
            smallLabel={getInputLabel(shown.input)}
            posterUrl={series?.posterUrl}
            releaseName={preview?.releaseName}
            isNameInFull={expandedKeys.has(nameKey)}
            totalSizeText={preview && formatSize(preview.totalSize)}
            fileCount={preview?.fileCount}
            infoHash={preview?.infoHash}
            topicLink={preview?.topicUrl ?? undefined}
            isDisabled={isBusy}
            onToggleName={() => onToggleDetails(nameKey)}
            onChangeSeries={() => runOrAsk('changeSeries')}
            onClose={() => runOrAsk('close')}
          />
        }
        {...parts}
      />
      <EpisodePicker
        isOpen={picker.isOpen && picker.mapperId === state?.id && pickerVideo != null}
        title="Choose the episode"
        fileName={getLastPathPart(picker.path)}
        seasons={getSeasons(preview?.episodes ?? [])}
        currentCodes={pickerVideo?.episodes.map(formatSingleCode) ?? []}
        mode="fileLink"
        // A link made by hand that names no episode is a link that the owner can remove.
        canRemoveLink={
          !!pickerVideo && (pickerVideo.episodes.length > 0 || pickerVideo.reading?.way === 'linkMadeByHand')
        }
        onPick={(episode, isAdded) => {
          closePicker()
          onAction({ kind: isAdded ? 'addEpisode' : 'linkFile', path: picker.path, episode })
        }}
        onRemoveLink={() => {
          closePicker()
          onAction({ kind: 'removeLink', path: picker.path })
        }}
        onClose={closePicker}
      />
      <DiscardMappingConfirm
        isOpen={state !== null && props.discardQuestion?.answer === null}
        onAnswer={props.onAnswerQuestion}
        onEnd={props.onQuestionEnd}
      />
    </>
  )
}
