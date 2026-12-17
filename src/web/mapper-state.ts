import { getRequestNumbering, isNumberingUsedByFiles } from '../shared/download-request'
import { compareEpisodeCodes, getSeriesOrder } from '../shared/episodes'
import type { SeasonAndEpisodeNumber } from '../shared/episodes'
import type {
  Candidate,
  DownloadRequest,
  DownloadResult,
  FollowedSeries,
  PreviewAnswer,
  PreviewRequest,
  PreviewResult,
  Release,
} from './api'
import { getSourcesHelperText } from './cards'
import { DEFAULT_SOURCE_PRIORITY, getPriorityError, parsePriority } from './priority'
import type { ToastContent } from './components/Toast'
import { getDefaultExpandedFolderIds } from './file-tree'
import { formatCodeList, getSeriesTitle } from './formats'
import { applyMapperAction } from './mapper-actions'
import type { MapperAction } from './mapper-actions'
import { applyLaterPreview, createMappingWork, getMapperFiles, getMapperMode, hasUnsavedWork } from './mapper-files'
import type { MapperView, MappingWork } from './mapper-files'

/** What the page hands to the mapper: the input of the preview and the label for the mapper head. */
export type MapperInput =
  | {
      kind: 'torrentFile'
      fileName: string
      /** The bytes of the file as base64 text. */
      data: string
    }
  | {
      kind: 'link'
      url: string
      /** The kind of the link, for example 'rutracker topic'. */
      linkLabel: string
    }
  | { kind: 'magnet'; url: string }
  // A torrent that qBittorrent has.
  | { kind: 'qbittorrent'; infoHash: string }
  // A result of the last release search. The page names it by its id and holds no link of it.
  | {
      kind: 'searchResult'
      id: number
      provider: Release['provider']
      /** Whether the preview goes through a magnet link. */
      isMagnet: boolean
      /** The searched season. 'Season N' of it is the default numbering of the preview. */
      seasonNumber: number
      /** True when the searched season has no missing episode. The preview then selects the files of the season. */
      isReplacement: boolean
    }
  // The current torrent of a source, for the mark 'Mapping needs a check'.
  | { kind: 'source'; sourceId: number }
  // A candidate of a followed series. The page names it by its id and holds no link of it.
  | {
      kind: 'candidate'
      id: number
      provider: Candidate['provider']
      isMagnet: boolean
      /** True when the candidate is better than an episode file. The preview then also selects the files that it replaces. */
      isReplacement: boolean
    }

export type RequestNumbering = NonNullable<PreviewRequest['numbering']>

/** What the owner picks in the numbering control. 'Absolute numbers' starts at the first episode of the series. */
export type NumberingOption = { kind: 'automatic' } | { kind: 'season'; seasonNumber: number } | { kind: 'absolute' }

/** What loads the preview again over the rows. */
export type LaterPreviewCause =
  | { kind: 'askSonarrAgain' }
  | { kind: 'tryAgain' }
  | { kind: 'setNumbering'; numbering: NumberingOption }
  | { kind: 'setStartEpisode'; startEpisode: SeasonAndEpisodeNumber }

/** A preview request over the rows of the mapper, from its start until a preview loads. */
type LaterPreview = {
  isLoading: boolean
  /** The error text of the last such request that failed. It stays while the next request runs. */
  errorText: string | null
}

type MapperStep =
  | { kind: 'seriesPicker' }
  | { kind: 'loading' }
  | { kind: 'failed'; errorText: string }
  | {
      kind: 'loaded'
      preview: PreviewAnswer
      /** The ids of the expanded folders. Each preview that arrives starts with the default expansion. */
      expandedFolderIds: ReadonlySet<string>
      /** Each preview of a new torrent or of a new series starts with the links and the ticks of its answer. */
      mapping: MappingWork
      /** True from the press on the confirm button until the answer of the download request. */
      isDownloadRunning: boolean
      /** The error text of the download request that failed last. The footer shows it. */
      downloadError: string | null
      laterPreview: LaterPreview | null
      /**
       * The switch 'Add as a source'. It is on when the preview of a new topic opens for a followed continuing series
       * and the topic can be followed.
       */
      isFollowOn: boolean
      /** The text of the priority field of the new source. It keeps its text while the switch is off. */
      followPriorityText: string
    }

type LoadedStep = Extract<MapperStep, { kind: 'loaded' }>

/**
 * The numbering that the owner chose in the numbering control, or nothing for no choice. The applied choice counts:
 * a pick counts after a preview loaded with it, and after the owner opened the series picker during its load.
 * The pending choice is the one that a preview over the rows names while it loads and after it failed. It is
 * nothing when no such preview exists and when that preview names no choice. A preview over the rows names no choice
 * only when the applied choice is nothing too.
 */
type NumberingChoice = { applied: RequestNumbering | null; pending: RequestNumbering | null }

/** The choice that the newest preview request of the mapper names. */
function getNewestChoice({ applied, pending }: NumberingChoice): RequestNumbering | null {
  return pending ?? applied
}

export type MapperState = {
  /** Each opened mapper gets a new id, so an answer for a closed mapper finds no mapper to change. */
  id: number
  input: MapperInput
  /** The series of the preview, or nothing while the owner has not picked one. */
  seriesId: number | null
  /** The info hash under which the server keeps the preview, after the first answer. */
  infoHash: string | null
  /** Rises with every preview request and with every step that makes a running request stale. */
  requestNumber: number
  /** The id of the first history step of the next preview. A mapper with rows holds the next id in its mapping. */
  nextStepId: number
  numberingChoice: NumberingChoice
  /** The view from 768 px. Below 768 px the mapper shows the list, whatever this value is. */
  view: MapperView
  step: MapperStep
}

/** A new mapper asks for the series, or it loads the preview when the series is certain. */
export function openMapper(id: number, input: MapperInput, seriesId: number | null): MapperState {
  const step: MapperStep = seriesId === null ? { kind: 'seriesPicker' } : { kind: 'loading' }
  return {
    id,
    input,
    seriesId,
    infoHash: null,
    requestNumber: 0,
    nextStepId: 1,
    numberingChoice: { applied: null, pending: null },
    view: 'lines',
    step,
  }
}

function getNextStepId({ step, nextStepId }: MapperState): number {
  return step.kind === 'loaded' ? step.mapping.nextStepId : nextStepId
}

/**
 * Starts a preview for a series: after a pick in the series picker and for 'Try again'.
 * The step holds nothing of an earlier preview, so the new preview starts from its answer alone.
 */
export function startPreview(state: MapperState, seriesId: number): MapperState {
  const requestNumber = state.requestNumber + 1
  const numberingChoice = { applied: state.numberingChoice.applied, pending: null }
  const nextStepId = getNextStepId(state)
  return { ...state, seriesId, requestNumber, nextStepId, numberingChoice, step: { kind: 'loading' } }
}

/** For 'Change series' and 'Choose another series'. An answer that is still on its way is dropped. */
export function openSeriesPicker(state: MapperState): MapperState {
  const requestNumber = state.requestNumber + 1
  const isLoadingAgain = state.step.kind === 'loaded' && state.step.laterPreview?.isLoading === true
  // The numbering control shows the numbering of a running request, so that numbering is the choice as it stands.
  const applied = isLoadingAgain ? getNewestChoice(state.numberingChoice) : state.numberingChoice.applied
  const numberingChoice = { applied, pending: null }
  const nextStepId = getNextStepId(state)
  return { ...state, seriesId: null, requestNumber, nextStepId, numberingChoice, step: { kind: 'seriesPicker' } }
}

/** The small label of the mapper head names the kind of input. */
export function getInputLabel(input: MapperInput): string {
  if (input.kind === 'magnet') return 'Magnet link'
  if (input.kind === 'qbittorrent') return 'Torrent in qBittorrent'
  if (input.kind === 'source') return 'Preview'
  if (input.kind === 'searchResult') {
    return `${input.provider} release`
  }
  if (input.kind === 'candidate') return `${input.provider} candidate`
  return input.kind === 'link' ? input.linkLabel : input.fileName
}

/** For such a preview qBittorrent fetches the file list first, so the loading text carries the 90 second note. */
export function isMagnetPreview(input: MapperInput): boolean {
  return input.kind === 'magnet' || ((input.kind === 'searchResult' || input.kind === 'candidate') && input.isMagnet)
}

/** True when the owner starts a replacement with the preview: every linked episode can already have a file. */
export function isReplacementPreview(input: MapperInput): boolean {
  return (input.kind === 'searchResult' || input.kind === 'candidate') && input.isReplacement
}

export function getCandidateInput({ id, provider, isMagnet, isBetterThanFile }: Candidate): MapperInput {
  return { kind: 'candidate', id, provider, isMagnet, isReplacement: isBetterThanFile }
}

/** The title of the mapper head. The series title is nothing for a series that Sonarr does not have. */
export function getMapperTitle(stepKind: MapperStep['kind'], seriesTitle: string | null): string {
  if (stepKind === 'seriesPicker') return 'Which series is this?'
  const title = getSeriesTitle(seriesTitle)
  return stepKind === 'loaded' ? `Map files to episodes of ${title}` : title
}

/**
 * Applies the result of a preview request. The result is dropped when the mapper was closed, when another
 * mapper is open, and when a newer request of the same mapper was sent after it.
 */
export function applyPreviewResult(
  state: MapperState | null,
  mapperId: number,
  requestNumber: number,
  result: PreviewResult,
): MapperState | null {
  if (state === null || state.id !== mapperId || state.requestNumber !== requestNumber) return state
  const stateWithKeptRows = applyResultOverRows(state, result)
  if (stateWithKeptRows !== null) return stateWithKeptRows
  if ('errorText' in result) return { ...state, step: { kind: 'failed', errorText: result.errorText } }
  const preview = result.answer
  const expandedFolderIds = getDefaultExpandedFolderIds(preview.files)
  const step: MapperStep = {
    kind: 'loaded',
    preview,
    expandedFolderIds,
    mapping: createMappingWork(preview, getNextStepId(state)),
    isDownloadRunning: false,
    downloadError: null,
    laterPreview: null,
    isFollowOn: getFollowSwitchDefault(preview),
    followPriorityText: String(DEFAULT_SOURCE_PRIORITY),
  }
  return { ...state, infoHash: preview.infoHash, numberingChoice: getAppliedNewestChoice(state), step }
}

/** The choice of a mapper whose newest preview request loaded. */
function getAppliedNewestChoice({ numberingChoice }: MapperState): NumberingChoice {
  return { applied: getNewestChoice(numberingChoice), pending: null }
}

/**
 * The state after the result of a preview request over rows. A failed request keeps the rows, the changes made
 * by hand, the ticks and the history. An answer for the same torrent keeps the changes made by hand, the filter,
 * the expanded folders and the history. The function returns nothing when the result starts the mapping from the
 * answer alone: for a mapper without such a request, and for an answer that holds another torrent.
 */
function applyResultOverRows(state: MapperState, result: PreviewResult): MapperState | null {
  const { step } = state
  if (step.kind !== 'loaded' || step.laterPreview === null) return null
  if ('errorText' in result) {
    const laterPreview = { ...step.laterPreview, isLoading: false, errorText: result.errorText }
    return { ...state, step: { ...step, laterPreview } }
  }
  const preview = result.answer
  if (preview.infoHash !== step.preview.infoHash) return null
  const mapping = applyLaterPreview(step.mapping, preview)
  const numberingChoice = getAppliedNewestChoice(state)
  // The error text of a failed download request belongs to the rows before this answer.
  return { ...state, numberingChoice, step: { ...step, preview, mapping, laterPreview: null, downloadError: null } }
}

const FIRST_EPISODE_OF_EMPTY_SERIES = { seasonNumber: 1, episodeNumber: 1 }

function getCauseNumbering(state: MapperState, step: LoadedStep, cause: LaterPreviewCause): RequestNumbering | null {
  if (cause.kind === 'tryAgain') return getNewestChoice(state.numberingChoice)
  if (cause.kind === 'askSonarrAgain') return state.numberingChoice.applied
  if (cause.kind === 'setStartEpisode') return { kind: 'absolute', startEpisode: cause.startEpisode }
  if (cause.numbering.kind !== 'absolute') return cause.numbering
  const { seasonNumber, episodeNumber } = getSeriesOrder(step.preview.episodes)[0] ?? FIRST_EPISODE_OF_EMPTY_SERIES
  return { kind: 'absolute', startEpisode: { seasonNumber, episodeNumber } }
}

/**
 * Starts a preview over the rows: for 'Ask Sonarr again', for a change of the numbering or of the start episode,
 * and for 'Try again' after such a load failed. The rows, the changes made by hand, the ticks and the history
 * stay. 'Try again' names the numbering of the request that failed, and 'Ask Sonarr again' the numbering of the rows.
 * The download request holds the rows of the moment of its start, so a busy mapper starts no such preview.
 */
export function startPreviewOverRows(state: MapperState, cause: LaterPreviewCause): MapperState {
  const { step } = state
  if (step.kind !== 'loaded' || step.isDownloadRunning) return state
  const laterPreview: LaterPreview = { isLoading: true, errorText: step.laterPreview?.errorText ?? null }
  const numberingChoice = { ...state.numberingChoice, pending: getCauseNumbering(state, step, cause) }
  return { ...state, requestNumber: state.requestNumber + 1, numberingChoice, step: { ...step, laterPreview } }
}

/** The numbering that the numbering control shows: that of the running request, or else that of the rows. */
export function getShownNumbering({ numberingChoice, step }: MapperState & { step: LoadedStep }): RequestNumbering {
  return (step.laterPreview?.isLoading ? numberingChoice.pending : null) ?? step.preview.numbering
}

/**
 * Applies an action that names its mapper by the id. The action is dropped when that mapper was closed and
 * when another mapper is open.
 */
export function applyActionById(state: MapperState | null, mapperId: number, action: MapperAction): MapperState | null {
  return state?.id === mapperId ? applyMapperAction(state, action) : state
}

/**
 * The body of the preview request of a mapper that has a series. Every request sends the first input again,
 * and a later preview names the kept preview.
 */
export function getPreviewRequest(state: MapperState & { seriesId: number }): PreviewRequest {
  const numbering = getNewestChoice(state.numberingChoice)
  return {
    seriesId: state.seriesId,
    input: getRequestInput(state.input),
    ...(state.infoHash === null ? {} : { infoHash: state.infoHash }),
    ...(numbering === null ? getDefaultNumbering(state.input) : { numbering, isNumberingChosenByOwner: true }),
    ...(isReplacementPreview(state.input) ? { isReplacement: true } : {}),
  }
}

/**
 * The default numbering of a preview from a release search: 'Season N' of the searched season, which the owner
 * did not choose. Season 0 gives no season to a bare number, so a search for the specials has no default.
 */
function getDefaultNumbering(input: MapperInput): Pick<PreviewRequest, 'numbering' | 'isNumberingChosenByOwner'> {
  if (input.kind !== 'searchResult' || input.seasonNumber === 0) return {}
  return { numbering: { kind: 'season', seasonNumber: input.seasonNumber }, isNumberingChosenByOwner: false }
}

function getRequestInput(input: MapperInput): NonNullable<PreviewRequest['input']> {
  if (input.kind === 'torrentFile') return { kind: 'torrentFile', data: input.data }
  if (input.kind === 'link') return { kind: 'link', url: input.url }
  if (input.kind === 'searchResult') return { kind: 'searchResult', id: input.id }
  if (input.kind === 'candidate') return { kind: 'candidate', id: input.id }
  return input
}

function getFollowSwitchDefault(preview: PreviewAnswer): boolean {
  const isEnded = preview.seriesStatus === 'ended'
  return preview.isSeriesFollowed && !isEnded && preview.canBeFollowed && getMapperMode(preview) === 'newTopic'
}

/** The help text of the follow switch. It gives the reason when the topic cannot be followed. */
function getHelpOfFollowSwitch(canBeFollowed: boolean, title: string, sourceCount: number): string {
  if (!canBeFollowed) return 'The torrent has no topic link and no download link to check.'
  if (sourceCount === 0) return 'The service checks this topic and downloads new episodes.'
  const sources = sourceCount === 1 ? '1 source' : `${sourceCount} sources`
  // The new source is one more, so the series then has several sources.
  return `${title} has ${sources}. ${getSourcesHelperText(sourceCount + 1)}`
}

/**
 * What the follow switch shows. The switch shows only for a followed series and only in the mode for a new topic.
 * The source count is the number of sources of the series. The switch is disabled when the topic cannot be followed
 * and while the download request runs.
 */
export function getFollowSwitch(
  step: LoadedStep,
  seriesTitle: string | null,
  sourceCount: number,
): { isChecked: boolean; isDisabled: boolean; label: string; help: string } | null {
  const { preview } = step
  if (!preview.isSeriesFollowed || getMapperMode(preview) === 'existingSource') return null
  const title = getSeriesTitle(seriesTitle)
  return {
    isChecked: step.isFollowOn,
    isDisabled: !preview.canBeFollowed || step.isDownloadRunning,
    label: `Add as a source for ${title}`,
    help: getHelpOfFollowSwitch(preview.canBeFollowed, title, sourceCount),
  }
}

/**
 * The priority field of the new source, or nothing. The confirm creates a new source only when the switch
 * 'Add as a source' is shown, on and possible.
 */
export function getFollowPriority(step: LoadedStep): { text: string; errorText: string | null } | null {
  const { preview } = step
  const isSourceCreated =
    preview.isSeriesFollowed && getMapperMode(preview) === 'newTopic' && preview.canBeFollowed && step.isFollowOn
  return isSourceCreated ? { text: step.followPriorityText, errorText: getPriorityError(step.followPriorityText) } : null
}

/**
 * The body of the download request of a mapper that shows rows. The list holds every video file that has
 * a link, every video file with a link made by hand, and every video file whose link the owner removed, with
 * an empty code. The numbering is the one that the preview used: under 'Automatic' it is the numbering that
 * 'Automatic' found, so the request never names 'Automatic'. While the preview loads again, the rows are about
 * to change, and the mapper has no download request.
 */
export function getDownloadRequest(state: MapperState): DownloadRequest | null {
  const { step, seriesId } = state
  if (step.kind !== 'loaded' || seriesId === null || step.laterPreview?.isLoading) return null
  const { preview } = step
  const numbering = getRequestNumbering(preview)
  if (numbering === undefined || numbering.kind === 'automatic') return null
  const followPriority = getFollowPriority(step)
  const priority = followPriority === null ? null : parsePriority(followPriority.text)
  // An invalid priority of the new source stops the request.
  if (priority !== null && 'errorText' in priority) return null
  const videos = getMapperFiles(step).flatMap(({ path, video }) => (video === null ? [] : [{ path, video }]))
  return {
    seriesId,
    infoHash: preview.infoHash,
    numbering,
    isFollowOn: step.isFollowOn,
    ...(priority === null ? {} : { priority: priority.priority }),
    // A link that the owner made by hand does not come through the numbering.
    isNumberingUsed: isNumberingUsedByFiles(videos),
    files: videos.flatMap(({ path, video }) => {
      // A link made by hand that names no episode keeps its code, so the server refuses it in place of a removal.
      const code = step.mapping.linksMadeByHand.get(path) ?? video.code
      if (code === null) return []
      return [{ path, code, isSelected: video.isSelected, isMadeByHand: step.mapping.linksMadeByHand.has(path) }]
    }),
  }
}

/**
 * The download request starts: the mapper is busy, and the error text of the request before it is cleared.
 * A mapper whose preview loads again has no download request, so it starts none.
 */
export function startDownload(state: MapperState): MapperState {
  if (state.step.kind !== 'loaded' || state.step.laterPreview?.isLoading) return state
  return { ...state, step: { ...state.step, isDownloadRunning: true, downloadError: null } }
}

type WaitingMapper = MapperState & { step: Extract<MapperStep, { kind: 'loaded' }> }

/** The result of a download request belongs to the mapper that sent it, while that mapper waits for it. */
function isWaitingForDownload(state: MapperState | null, mapperId: number): state is WaitingMapper {
  return state !== null && state.id === mapperId && state.step.kind === 'loaded' && state.step.isDownloadRunning
}

/**
 * Applies the result of a download request. A success closes the mapper. A failure ends the busy state and
 * keeps the error text. The result is dropped when the mapper that sent the request was closed or replaced.
 */
export function applyDownloadResult(
  state: MapperState | null,
  mapperId: number,
  result: DownloadResult,
): MapperState | null {
  if (!isWaitingForDownload(state, mapperId)) return state
  if ('answer' in result) return null
  return { ...state, step: { ...state.step, isDownloadRunning: false, downloadError: result.errorText } }
}

/** The series of the answer that closes the mapper which sent the request. The page then jumps to its card. */
export function getJumpSeriesId(state: MapperState | null, mapperId: number, result: DownloadResult): number | null {
  return isWaitingForDownload(state, mapperId) && 'answer' in result ? result.answer.seriesId : null
}

/** The number of sources of the series on the page. It is 0 for a series that is not followed. */
export function getSourceCount(followedSeries: readonly FollowedSeries[], seriesId: number | null): number {
  return followedSeries.find((series) => series.seriesId === seriesId)?.sources.length ?? 0
}

/** What the toast of a started download adds, by what the answer says about following. */
const FOLLOWING_NOTES = {
  sourceAdded: ' The topic is one more source.',
  notFollowed: '',
}

/**
 * The toast for a started download with the codes of the selected files, sorted by episode. It adds a note
 * when the same request added the topic as a source.
 */
export function buildDownloadToast(
  seriesTitle: string | null,
  codes: readonly string[],
  following: keyof typeof FOLLOWING_NOTES = 'notFollowed',
): ToastContent {
  const codeList = formatCodeList(codes.toSorted(compareEpisodeCodes))
  const message = `${getSeriesTitle(seriesTitle)}: the download of ${codeList} started.${FOLLOWING_NOTES[following]}`
  return { message, tone: 'good', icon: 'download' }
}

/** The toast for a request that added the topic as a source and started no download. */
export function buildFollowToast(seriesTitle: string | null): ToastContent {
  const message = `Added a source to ${getSeriesTitle(seriesTitle)}. No download started.`
  return { message, tone: 'good', icon: 'check' }
}

/** The toast for a request that saved the mapping of a source and started no download. */
export function buildSavedMappingToast(seriesTitle: string | null): ToastContent {
  return { message: `Saved the mapping for ${getSeriesTitle(seriesTitle)}.`, tone: 'good', icon: 'check' }
}

/**
 * The toast of the page for the result of a download request. A failed request gives none, because its error
 * text stands in the footer. A result for a mapper that was closed or replaced gives none.
 */
export function getResultToast(
  state: MapperState | null,
  mapperId: number,
  result: DownloadResult,
  seriesTitle: string | null,
): ToastContent | null {
  if (!isWaitingForDownload(state, mapperId) || 'errorText' in result) return null
  const { jobId, following } = result.answer
  if (jobId === null) {
    return following === 'notFollowed' ? buildSavedMappingToast(seriesTitle) : buildFollowToast(seriesTitle)
  }
  const selectedFiles = getDownloadRequest(state)?.files.filter((file) => file.isSelected) ?? []
  const codes = selectedFiles.map((file) => file.code)
  return buildDownloadToast(seriesTitle, codes, following)
}

/** A new preview that waits for the answer to 'Discard the mapping?' over the mapper with the id. */
export type WaitingPreview = { overMapperId: number; state: MapperState }

/**
 * A new preview over a mapper with unsaved work waits for the answer to 'Discard the mapping?'.
 * Returns nothing when the new preview can take the place of the open mapper at once.
 */
export function createWaitingPreview(current: MapperState | null, state: MapperState): WaitingPreview | null {
  if (current?.step.kind !== 'loaded' || !hasUnsavedWork(current.step.mapping)) return null
  return { overMapperId: current.id, state }
}

/**
 * A waiting preview asks the question while the mapper under it is open. A busy mapper cannot close, so the
 * preview asks nothing until the download request ends. The preview is ready to open when that mapper is gone,
 * for example after its download started, because no unsaved work is left then.
 */
export function getWaitStatus(waiting: WaitingPreview | null, current: MapperState | null): WaitStatus {
  if (waiting === null) return null
  if (current?.id !== waiting.overMapperId) return 'ready'
  return current.step.kind === 'loaded' && current.step.isDownloadRunning ? 'busy' : 'asking'
}

export type WaitStatus = 'asking' | 'busy' | 'ready' | null

export type DiscardAnswer = 'keepEditing' | 'discard'

/** The question 'Discard the mapping?' until the end of its exit. The answer is null while the question is open. */
export type DiscardQuestion = { cause: 'close' | 'changeSeries' | 'preview'; answer: DiscardAnswer | null }

/**
 * A waiting preview that asks takes over the question, so one answer holds for both causes. After 'Discard' the
 * preview takes the place of the mapper. After 'Keep editing' that question ends first, and the preview asks after it.
 */
export function askForWaitingPreview(question: DiscardQuestion | null, status: WaitStatus): DiscardQuestion | null {
  if (status !== 'asking' || question?.cause === 'preview' || question?.answer === 'keepEditing') return question
  return { cause: 'preview', answer: question?.answer ?? null }
}

/**
 * What runs when the question has left the screen. A question without an answer was closed by the browser. A
 * preview whose mapper is gone keeps waiting, and it opens after the question.
 */
export function getQuestionEnd(
  question: DiscardQuestion,
  status: WaitStatus,
): 'close' | 'changeSeries' | 'loadPreview' | 'dropPreview' | null {
  const isDiscarded = question.answer === 'discard'
  if (question.cause !== 'preview') return isDiscarded ? question.cause : null
  if (status !== 'asking') return null
  return isDiscarded ? 'loadPreview' : 'dropPreview'
}
