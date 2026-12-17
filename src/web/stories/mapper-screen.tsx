import { useRef, useState } from 'react'
import { expect, fn, waitFor } from 'storybook/test'
import type { DownloadRequest, DownloadResult, PreviewAnswer, PreviewRequest } from '../api'
import { Button } from '../components/Button'
import { MapperScreen } from '../components/MapperScreen'
import type { PickableSeries } from '../components/SeriesPicker'
import type { ToastContent } from '../components/Toast'
import { ToastStack } from '../components/ToastStack'
import type { ToastData } from '../components/ToastStack'
import { applyMapperAction } from '../mapper-actions'
import type { MapperAction } from '../mapper-actions'
import {
  applyActionById,
  applyDownloadResult,
  applyPreviewResult,
  getPreviewRequest,
  getResultToast,
  openMapper,
  openSeriesPicker,
  startDownload,
  startPreview,
  startPreviewOverRows,
} from '../mapper-state'
import type { LaterPreviewCause, MapperState } from '../mapper-state'
import { useDiscardQuestion } from '../use-discard-question'
import { useIsNarrow } from '../use-is-narrow'
import { useMapperToasts } from '../use-mapper-toasts'
import {
  findOpenDialog,
  getRealUser,
  getRowControls,
  getUser,
  getViewSwitch,
  queryLinkLineTitles,
  queryPills,
} from './assertions'
import type { StoryCanvas } from './assertions'
import {
  MAPPER_LOADED,
  PREVIEW_ANSWER,
  PREVIEW_WITH_UNMAPPED_FILE,
  PREVIEW_WITH_UNMAPPED_FOLDER,
  SEASON_FOLDERS_PREVIEW,
  SERIES_LIST,
  TORRENT_FILE_INPUT,
  createLoadedMapper,
  getCountingName,
  getSeasonOneName,
  showLinesView,
} from './preview-fixture'

export const NO_ANSWER_TEXT = 'The service did not answer. Check that Ongoarr is running, then try again.'

export const LONG_ERROR_TEXT =
  'Sonarr answered the request for the episodes of the series with the status 500 and with a long text ' +
  'that names the cause, the table and the row, so that the whole text does not fit into two lines of the banner.'

export const LOADING_TEXT = 'Reading the file list and asking Sonarr to map every file to an episode.'

export const FOLDER = PREVIEW_ANSWER.releaseName

export const REFUSAL_TEXT =
  'The download did not start. Moonlit Harbor - S01E06.mkv has the code "S01E06", which names an episode ' +
  'that Sonarr does not have. Correct the mapping, then confirm it again.'

export const STARTED: DownloadResult = {
  answer: { jobId: 12, seriesId: 101, sourceId: null, following: 'notFollowed' },
}

export const FOLLOW_SWITCH_NAME = 'Add as a source for Moonlit Harbor'

export type MapperScreenStoryProps = {
  state: MapperState | null
  seriesList: readonly PickableSeries[]
  /** The number of sources that the series of the mapper has on the page. */
  sourceCount: number
  toasts: readonly ToastData[]
  /** Stands in for the server: it gets the body of the preview request that the mapper waits for. */
  answerPreview: (request: PreviewRequest) => PreviewAnswer
  /** Stands in for the server: the error text of the answer to a download request that is refused. */
  refusalText: string
  onPickSeries: (seriesId: number) => void
  onRetry: () => void
  onLaterPreview: (cause: LaterPreviewCause) => void
  /** Reports the body of the request of each preview over the rows, at the moment when the page sends it. */
  onPreviewRequest: (request: PreviewRequest) => void
  onChangeSeries: () => void
  onAction: (action: MapperAction) => void
  onDownload: (request: DownloadRequest) => void
  onExitEnd: () => void
  onClose: () => void
  onDismissToast: (id: number) => void
}

/**
 * Holds the mapper state and the toast list like the root component of the page, and stands in for the
 * preview request.
 */
export function MapperScreenStory(props: MapperScreenStoryProps) {
  const { state: stateAtStart, seriesList, toasts: toastsAtStart, answerPreview, ...callbacks } = props
  const { sourceCount, refusalText } = props
  const [state, setState] = useState(stateAtStart)
  const getRequest = (mapper: MapperState | null) =>
    mapper?.seriesId == null ? null : getPreviewRequest({ ...mapper, seriesId: mapper.seriesId })
  const [toasts, setToasts] = useState(toastsAtStart)
  const [expandedKeys, setExpandedKeys] = useState<ReadonlySet<string>>(() => new Set())
  const isNarrow = useIsNarrow()
  // The toasts of the mapper get ids above the ids of the toasts that a story gives.
  const lastToastId = useRef(100)
  const answer = (result: Parameters<typeof applyPreviewResult>[3]) =>
    setState((current) => current && applyPreviewResult(current, current.id, current.requestNumber, result))
  const applyActionTo = (mapperId: number, action: MapperAction) => {
    callbacks.onAction(action)
    setState((current) => applyActionById(current, mapperId, action))
  }
  const addToast = (toast: ToastContent) => {
    lastToastId.current += 1
    const id = lastToastId.current
    setToasts((list) => [...list, { ...toast, id }])
  }
  useMapperToasts(state, addToast, applyActionTo)
  // The result toast waits for the end of the exit of the mapper, like on the page.
  const resultToast = useRef<ToastContent | null>(null)
  const answerDownload = (result: DownloadResult) => {
    const seriesTitle = seriesList.find((series) => series.id === state?.seriesId)?.title ?? null
    resultToast.current = state && getResultToast(state, state.id, result, seriesTitle)
    setState((current) => current && applyDownloadResult(current, current.id, result))
  }
  const close = () => {
    callbacks.onClose()
    setState(null)
  }
  const changeSeries = () => {
    callbacks.onChangeSeries()
    setState((current) => current && openSeriesPicker(current))
  }
  const { openPreviewOrAsk, ...discardQuestion } = useDiscardQuestion(state, {
    loadPreview: setState,
    close,
    changeSeries,
  })
  return (
    <>
      <Button
        label="Let the preview load"
        onClick={() => {
          const request = getRequest(state)
          if (request !== null) answer({ answer: answerPreview(request) })
        }}
      />
      <Button label="Let the preview fail" onClick={() => answer({ errorText: NO_ANSWER_TEXT })} />
      {/* On the page a dropped file whose name holds no title of a series opens such a mapper. */}
      <Button label="Drop another file" onClick={() => openPreviewOrAsk(openMapper(2, TORRENT_FILE_INPUT, null))} />
      {/* On the page the answer of the download request ends the busy state of the mapper. */}
      <Button label="Let the download start" onClick={() => answerDownload(STARTED)} />
      <Button label="Let the download be refused" onClick={() => answerDownload({ errorText: refusalText })} />
      <MapperScreen
        state={state}
        seriesList={seriesList}
        sourceCount={sourceCount}
        onExitEnd={() => {
          callbacks.onExitEnd()
          if (resultToast.current !== null) addToast(resultToast.current)
          resultToast.current = null
        }}
        expandedKeys={expandedKeys}
        isNarrow={isNarrow}
        onPickSeries={(seriesId) => {
          callbacks.onPickSeries(seriesId)
          setState((current) => current && startPreview(current, seriesId))
        }}
        onRetry={() => {
          callbacks.onRetry()
          setState((current) => (current?.seriesId == null ? current : startPreview(current, current.seriesId)))
        }}
        onLaterPreview={(cause) => {
          callbacks.onLaterPreview(cause)
          const loading = state && startPreviewOverRows(state, cause)
          const request = getRequest(loading)
          if (request !== null) callbacks.onPreviewRequest(request)
          setState(loading)
        }}
        onChangeSeries={changeSeries}
        onToggleDetails={(key) =>
          setExpandedKeys((keys) => {
            const newKeys = new Set(keys)
            if (!newKeys.delete(key)) newKeys.add(key)
            return newKeys
          })
        }
        onAction={(action) => {
          if (state !== null) applyActionTo(state.id, action)
        }}
        onDownload={(request) => {
          callbacks.onDownload(request)
          setState((current) => current && startDownload(current))
        }}
        onClose={close}
        {...discardQuestion}
      />
      <ToastStack
        toasts={toasts}
        onDismiss={(id) => {
          callbacks.onDismissToast(id)
          setToasts((list) => list.filter((toast) => toast.id !== id))
        }}
      />
    </>
  )
}

export const findMapper = findOpenDialog

export function getTree(canvas: StoryCanvas): HTMLElement {
  return canvas.getByRole('region', { name: 'Torrent' })
}

export async function expectFillsTheWindow(mapper: HTMLElement) {
  const box = mapper.getBoundingClientRect()
  await expect([box.left, box.top, box.width, box.height]).toEqual([0, 0, window.innerWidth, window.innerHeight])
}

export const PASTED_MAGNET_LINK = 'magnet:?xt=urn:btih:6df940d4d7a9b2ee26f994fb5a2ada787be46b5c&dn=Paper+Lanterns+S02'

export const MAPPING_TITLE = 'Map files to episodes of Moonlit Harbor'

export const SEASON_FOLDERS_MAPPER = createLoadedMapper(SEASON_FOLDERS_PREVIEW)

export const MAPPER_WITH_UNMAPPED_FILE = createLoadedMapper(PREVIEW_WITH_UNMAPPED_FILE)

export const STAFF_TALK_NAME = 'Staff talk [1080p].mkv'

export const REMOVED_LINK_TEXT = 'Removed the link of Moonlit Harbor - 08 [1080p].mkv to S02E08.'

export function getPickerName(fileName: string): string {
  return `Choose the episode for ${fileName}`
}

export async function expectPickerClosed(canvas: StoryCanvas, fileName: string) {
  await waitFor(() => expect(canvas.queryByRole('dialog', { name: getPickerName(fileName) })).toBeNull())
}

export const SEASON_TWO_LINE = 'Bare numbers are episodes of season 2. The season comes from the release name.'

export const SEASON_ONE_LINE = 'Bare numbers are episodes of season 1. This numbering is your choice.'

export const BUSY_MARK_NAME = 'Loading the preview again'

export const SEASON_ONE = { kind: 'season', seasonNumber: 1 } as const

/** The fields of every request for a later preview of the fixture with the season folders. */
export const KEPT_PREVIEW_REQUEST = {
  seriesId: 101,
  input: { kind: 'torrentFile', data: 'ZDQ6aW5mb2U=' },
  infoHash: '89abcdef0123456789abcdef0123456789abcdef',
}

export function getNumberingControl(canvas: StoryCanvas): HTMLElement {
  return canvas.getByRole('group', { name: 'Numbering of the bare numbers' })
}

export function getNumberingSelect(canvas: StoryCanvas) {
  return canvas.getByRole<HTMLSelectElement>('combobox', { name: 'Numbering' })
}

/** Types a code into the code field of the file and sets it with Enter. An empty text removes the link. */
export async function typeCode(
  canvas: StoryCanvas,
  user: Awaited<ReturnType<typeof getUser>>,
  name: string,
  text: string,
) {
  const { codeField } = getRowControls(canvas, name)
  await user.clear(codeField)
  await user.type(codeField, `${text}{Enter}`)
}

export const MAPPER_WITH_UNMAPPED_FOLDER = createLoadedMapper(PREVIEW_WITH_UNMAPPED_FOLDER)

export const RANGE_CONTROL_NAME = 'Map the selected files'

/** The owner chose 'Season 1' for the fixture with the season folders, and the answer is on its way. */
export const MAPPER_LOADING_AGAIN = startPreviewOverRows(SEASON_FOLDERS_MAPPER, {
  kind: 'setNumbering',
  numbering: SEASON_ONE,
})

/** The code and the tick of each of the three files that count from 1. */
export function getCountingLinks(canvas: StoryCanvas): [string, boolean][] {
  return [1, 2, 3].map((bareNumber) => {
    const { codeField, checkbox } = getRowControls(canvas, getCountingName(bareNumber))
    return [codeField.value, checkbox.checked]
  })
}

export const LINES_MAPPER = showLinesView(SEASON_FOLDERS_MAPPER)

export const NAME_OF_S01E01 = getSeasonOneName(1)

export function getColumnHeads(canvas: StoryCanvas): string[] {
  return canvas.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)
}

/** The mapper shows the file tree, the episodes column and the view switch with 'Lines' pressed. */
export async function expectLinesView(canvas: StoryCanvas) {
  await expect(getColumnHeads(canvas)).toEqual(['Torrent', 'SonarrMoonlit Harbor'])
  await expect(getViewSwitch(canvas).getByRole('button', { name: 'Lines', pressed: true })).toBeVisible()
  await expect(canvas.queryByRole('button', { name: /^Choose the episode for / })).toBeNull()
}

/** The mapper shows the file tree alone, without a port, a line or a pill. */
export async function expectListView(canvas: StoryCanvas) {
  await expect(getColumnHeads(canvas)).toEqual(['Torrent'])
  await expect(canvas.queryByRole('region', { name: 'Sonarr' })).toBeNull()
  await expect(canvas.queryByRole('button', { name: /^Link .+ to an episode$/ })).toBeNull()
  await expect(queryLinkLineTitles(canvas)).toEqual([])
  await expect(queryPills(canvas)).toEqual([])
}

export const QUESTION = 'Discard the mapping?'

/** The callbacks of the mapper screen that the story harness draws. Each of them records its calls. */
export const MAPPER_SCREEN_CALLBACKS = {
  state: MAPPER_LOADED,
  seriesList: SERIES_LIST,
  sourceCount: 0,
  toasts: [],
  answerPreview: (() => PREVIEW_ANSWER) as MapperScreenStoryProps['answerPreview'],
  refusalText: REFUSAL_TEXT,
  onPickSeries: fn(),
  onRetry: fn(),
  onLaterPreview: fn(),
  onPreviewRequest: fn(),
  onChangeSeries: fn(),
  onAction: fn(),
  onDownload: fn(),
  onExitEnd: fn(),
  onClose: fn(),
  onDismissToast: fn(),
}

/** The fields of the meta of every story file of the mapper screen, besides the title. */
export const MAPPER_SCREEN_META = {
  component: MapperScreenStory,
  args: MAPPER_SCREEN_CALLBACKS,
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'width1440', isRotated: false } },
  beforeEach: async () => {
    // The real pointer rests where the story before left it. A row under the pointer has another background,
    // and a toast under the pointer stops its time.
    await (await getRealUser())?.unhover(document.body)
  },
} as const

/**
 * The render function for a story of a part of the mapper that needs the whole mapper around it.
 * It draws the mapper screen with the mapper state behind it, like the stories of the screen do.
 * The toasts are those that the page shows when the mapper opens.
 */
export function renderMapperScreen(state: MapperState, toasts: readonly ToastData[] = []) {
  return () => <MapperScreenStory {...MAPPER_SCREEN_CALLBACKS} state={state} toasts={toasts} />
}

/** A mapper with the rows of a preview, after the given actions of the owner. */
export function createMapperAfter(preview: PreviewAnswer, ...actions: MapperAction[]): MapperState {
  return actions.reduce(applyMapperAction, createLoadedMapper(preview))
}

/** The open mapper for the series of the fixtures, after its entry animation. */
export function findMapperWithRows(canvas: StoryCanvas): Promise<HTMLDialogElement> {
  return findOpenDialog(canvas, 'Map files to episodes of Moonlit Harbor')
}

export function getConfirmButton(canvas: StoryCanvas): HTMLElement {
  return canvas.getByRole('button', { name: /^Download \d+ episodes?/ })
}
