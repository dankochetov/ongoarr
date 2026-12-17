import { formatConflict, getConflicts } from '../shared/conflicts'
import type { Conflict } from '../shared/conflicts'
import {
  compareBySeasonAndNumber,
  compareEpisodeCodes,
  findEpisodeRun,
  formatEpisodeCode,
  formatSingleCode,
  resolveEpisodeCode,
} from '../shared/episodes'
import type { SeasonAndEpisodeNumber } from '../shared/episodes'
import { buildRangePlan, getRangeMethod } from '../shared/range-plan'
import type { RangeFile, RangeMethod, SkipCause } from '../shared/range-plan'
import { getSelectionAfterLinkChange } from '../shared/selection'
import { getLastPathPart } from '../shared/versions'
import type { PreviewAnswer, PreviewFile } from './api'
import type { ToastContent } from './components/Toast'
import { getReadingParts, getSelectedFiles } from './file-rows'
import { getFolderIds, getReadDigitCount } from './file-tree'
import { formatCodeList } from './formats'
import {
  getAllLinkedPaths,
  getChangedPaths,
  getFolderActionPaths,
  getFolderVideoPaths,
  getMapperFiles,
  getMissingPaths,
  getProblems,
} from './mapper-files'
import type {
  ArmedPort,
  MapperFilter,
  MapperMessage,
  MapperView,
  MappedPreview,
  MappingWork,
  PressTarget,
  RangeRetry,
} from './mapper-files'
import type { MapperState } from './mapper-state'
import { UNDO_LABEL } from './toasts'

type PreviewEpisode = PreviewAnswer['episodes'][number]
type PreviewVideo = NonNullable<PreviewFile['video']>

export type MapperAction =
  /** The link of the file becomes this one episode. */
  | { kind: 'linkFile'; path: string; episode: SeasonAndEpisodeNumber }
  | { kind: 'addEpisode'; path: string; episode: SeasonAndEpisodeNumber }
  | { kind: 'removeLink'; path: string }
  /** The text of a code field. An empty text removes the link. */
  | { kind: 'setCode'; path: string; text: string }
  | { kind: 'toggleFile'; path: string }
  /** The check box of a folder. It acts on the video files below the folder that the filter shows. */
  | { kind: 'toggleFolderFiles'; folderId: string }
  | { kind: 'selectMissing' | 'selectAllLinked' | 'selectNone' }
  | { kind: 'keepThisOne'; path: string }
  | { kind: 'undo' | 'redo' }
  /** The 'Undo' button of a toast. It restores the state before the step of that toast. */
  | { kind: 'undoToastStep'; stepId: number }
  /** The button of the range control. It maps the selected video files from the target episode. */
  | { kind: 'mapSelectedFiles'; target: SeasonAndEpisodeNumber }
  /** The button for the other method in the toast of a range action. */
  | ({ kind: 'mapWithOtherMethod' } & RangeRetry)
  | { kind: 'setFilter'; filter: MapperFilter }
  | { kind: 'setView'; view: MapperView }
  | { kind: 'setFollow'; isFollowOn: boolean }
  /** The text of the priority field of the new source. */
  | { kind: 'setFollowPriority'; text: string }
  /** A press on the toggle of a folder. It collapses an expanded folder and expands a collapsed one. */
  | { kind: 'toggleFolder'; folderId: string }
  /** A press on a season header. It collapses an expanded season and expands a collapsed one. */
  | { kind: 'toggleSeason'; seasonNumber: number }
  /** A press on an episode row. A press on the highlighted episode ends the highlight. */
  | { kind: 'highlightEpisode'; code: string }
  /** A press on the confirm button. An empty problem list means that nothing stops the download. */
  | { kind: 'showProblems' }
  /** The button 'Show the file' of a problem. The filter and the folders then show the row of the file. */
  | { kind: 'showFile'; path: string }
  /** A press on the port of a file or of a folder. It arms the row, and a second press on that port disarms it. */
  | { kind: 'togglePort'; port: ArmedPort }
  /** The Escape key with an armed row, and a window that gets too narrow for the lines view. */
  | { kind: 'disarmPort' }
  /**
   * A drop of a port on an episode row or on a season header, and the press on that row with an armed port. It is the
   * range action for a file on a season header, and for a folder on an episode or on a season header.
   * A refused action leaves the port armed.
   */
  | { kind: 'mapFromPort'; port: ArmedPort; target: PressTarget }
  /** A drag of the episode end of a line to another episode. That episode replaces the old one. */
  | { kind: 'moveEnd'; path: string; from: SeasonAndEpisodeNumber; to: SeasonAndEpisodeNumber }
  /** A drop of the episode end of a line on empty space. That episode leaves the link. */
  | { kind: 'removeEnd'; path: string; episode: SeasonAndEpisodeNumber }

const HISTORY_LIMIT = 100

/** The action names the path of a video file. The caller of this function has checked it. */
function getVideo(mapped: MappedPreview, path: string): PreviewVideo {
  return getMapperFiles(mapped).find((file) => file.path === path)!.video!
}

/**
 * The code that a new link of the file is compared with: an empty code for a file without a link. A link made by
 * hand that names no episode has no code, and every new link and a removal differ from it.
 */
function getOldCode(video: PreviewVideo): string | null {
  return video.reading?.way === 'linkMadeByHand' && video.code === null ? null : (video.code ?? '')
}

function getConflictText(conflicts: readonly Conflict[]): string {
  return `${conflicts.map(formatConflict).join(' ')} Keep one file for each episode.`
}

/** One message names every conflict that got a file through the action. A conflict that only lost files has none. */
function getConflictMessages(before: MappedPreview, after: MappedPreview): MapperMessage[] {
  const conflictsBefore = getConflicts(getSelectedFiles(getMapperFiles(before)))
  const grownConflicts = getConflicts(getSelectedFiles(getMapperFiles(after))).filter(({ code, paths }) => {
    const pathsBefore = conflictsBefore.find((conflict) => conflict.code === code)?.paths ?? []
    return paths.some((path) => !pathsBefore.includes(path))
  })
  if (grownConflicts.length === 0) return []
  return [{ text: getConflictText(grownConflicts), tone: 'neutral', undoStepId: null }]
}

/**
 * Makes one history step of new links or of a new selection. The caller has checked that they differ from
 * those of the state. A new step ends the redo steps and the problem list.
 */
function addHistoryStep(
  { preview, mapping }: MappedPreview,
  changes: Pick<MappingWork, 'linksMadeByHand' | 'selectedPaths'>,
  messages: MapperMessage[] = [],
): MappingWork {
  const { linksMadeByHand, selectedPaths, nextStepId: id } = mapping
  const changed: MappingWork = {
    ...mapping,
    ...changes,
    undoSteps: [...mapping.undoSteps, { id, linksMadeByHand, selectedPaths }].slice(-HISTORY_LIMIT),
    redoSteps: [],
    nextStepId: id + 1,
    problems: [],
  }
  const conflictMessages = getConflictMessages({ preview, mapping }, { preview, mapping: changed })
  return { ...changed, messages: [...messages, ...conflictMessages] }
}

function setSelection(mapped: MappedPreview, selectedPaths: Set<string>): MappingWork {
  const { mapping } = mapped
  if (selectedPaths.symmetricDifference(mapping.selectedPaths).size === 0) return mapping
  return addHistoryStep(mapped, { linksMadeByHand: mapping.linksMadeByHand, selectedPaths })
}

/** The typed text leaves the state together with its error. The problem list ends too, because it can name them. */
function removeWrongCode(mapping: MappingWork, path: string): MappingWork {
  if (!mapping.wrongCodes.has(path)) return mapping
  const wrongCodes = new Map(mapping.wrongCodes)
  wrongCodes.delete(path)
  return { ...mapping, wrongCodes, problems: [] }
}

function getNotAiredText(codes: readonly string[], fileCount = 1): string {
  const isOne = codes.length === 1
  const files = fileCount === 1 ? 'file holds' : 'files hold'
  const advice = `Check that the ${files} ${isOne ? 'this episode' : 'these episodes'}.`
  return `${formatCodeList(codes)} ${isOne ? 'has' : 'have'} not aired yet. ${advice}`
}

/**
 * Gives video files new links. Each link names its file by the path and holds episodes of the episode list.
 * Each of these files gets its tick by the rule 'tick after a change of links'. The warning names the new
 * episodes of these files that have not aired.
 */
function applyLinks(
  mapped: MappedPreview,
  links: readonly { name: string; episodes: readonly PreviewEpisode[] }[],
): Pick<MappingWork, 'linksMadeByHand' | 'selectedPaths'> & { notAiredText: string | null } {
  const { preview, mapping } = mapped
  const linksMadeByHand = new Map(mapping.linksMadeByHand)
  const notAiredCodesOfFiles: string[][] = []
  for (const { name, episodes } of links) {
    const oldVideo = getVideo(mapped, name)
    const code = formatEpisodeCode(episodes, preview.episodes)
    if (code !== getOldCode(oldVideo)) linksMadeByHand.set(name, code)
    const oldCodes = oldVideo.episodes.map(formatSingleCode)
    const notAired = episodes.filter((episode) => episode.status === 'upcoming' && !oldCodes.includes(episode.code))
    if (notAired.length > 0) notAiredCodesOfFiles.push(notAired.map((episode) => episode.code))
  }
  // The new links decide which file is a second version, and the rule selects no second version.
  const linked: MappedPreview = { preview, mapping: { ...mapping, linksMadeByHand } }
  const tickedPaths = getSelectionAfterLinkChange(
    links.map(({ name, episodes }) => ({ name, kind: getVideo(linked, name).kind, episodes })),
  )
  const linkedPaths = new Set(links.map((link) => link.name))
  const selectedPaths = mapping.selectedPaths.difference(linkedPaths).union(tickedPaths)
  const notAiredCodes = [...new Set(notAiredCodesOfFiles.flat())].sort(compareEpisodeCodes)
  const notAiredText = notAiredCodes.length === 0 ? null : getNotAiredText(notAiredCodes, notAiredCodesOfFiles.length)
  return { linksMadeByHand, selectedPaths, notAiredText }
}

/**
 * Sets the link of a video file to episodes of the episode list that follow each other. An empty list removes
 * the link. The tick of the file follows the rule 'tick after a change of links'.
 */
function setLink(mapped: MappedPreview, path: string, linkEpisodes: readonly PreviewEpisode[]): MappingWork {
  const { preview } = mapped
  const mapping = removeWrongCode(mapped.mapping, path)
  const oldVideo = getVideo(mapped, path)
  const code = formatEpisodeCode(linkEpisodes, preview.episodes)
  if (code === getOldCode(oldVideo)) return mapping

  const { notAiredText, ...linksAndTicks } = applyLinks(mapped, [{ name: path, episodes: linkEpisodes }])
  const messages: MapperMessage[] = []
  if (code === '') {
    // The page knows no code of a stored link made by hand that named no episode when the preview arrived.
    const oldCode = oldVideo.code ?? mapping.linksMadeByHand.get(path)
    const name = getLastPathPart(path)
    const text = oldCode === undefined ? `Removed the link of ${name}.` : `Removed the link of ${name} to ${oldCode}.`
    messages.push({ text, tone: 'neutral', undoStepId: mapping.nextStepId })
  }
  if (notAiredText !== null) messages.push({ text: notAiredText, tone: 'bad', undoStepId: null })
  return addHistoryStep({ preview, mapping }, linksAndTicks, messages)
}

/**
 * The episodes of the list that make one link of the named episodes, or nothing when the named episodes leave a gap.
 * The episodes of a link follow each other in series order, or in season 0.
 */
function findLinkEpisodes(
  preview: Pick<PreviewAnswer, 'episodes'>,
  named: readonly SeasonAndEpisodeNumber[],
): PreviewEpisode[] | null {
  const unique = [...new Map(named.map((episode) => [formatSingleCode(episode), episode])).values()]
  const sorted = unique.toSorted(compareBySeasonAndNumber)
  if (sorted.length === 0) return []
  const run = findEpisodeRun(sorted[0]!, sorted.at(-1)!, preview.episodes)
  // The run holds every episode between its ends. A longer run than the named episodes has a gap in them.
  return 'episodes' in run && run.episodes.length === sorted.length ? run.episodes : null
}

function isSameEpisode(first: SeasonAndEpisodeNumber, second: SeasonAndEpisodeNumber): boolean {
  return compareBySeasonAndNumber(first, second) === 0
}

/** The episodes of a link that the episode end of a line has after it moved to another episode. */
export function getMovedEpisodes(
  mapped: MappedPreview,
  path: string,
  from: SeasonAndEpisodeNumber,
  to: SeasonAndEpisodeNumber,
): PreviewEpisode[] | null {
  const kept = getVideo(mapped, path).episodes.filter((linked) => !isSameEpisode(linked, from))
  return findLinkEpisodes(mapped.preview, [...kept, to])
}

function refuse(mapping: MappingWork, text: string): MappingWork {
  return { ...mapping, messages: [{ text, tone: 'bad', undoStepId: null }] }
}

/** The episodes of a link after one more episode joined it. */
export function getAddedEpisodes(
  mapped: MappedPreview,
  path: string,
  episode: SeasonAndEpisodeNumber,
): PreviewEpisode[] | null {
  return findLinkEpisodes(mapped.preview, [...getVideo(mapped, path).episodes, episode])
}

function addEpisode(mapped: MappedPreview, path: string, episode: SeasonAndEpisodeNumber): MappingWork {
  const video = getVideo(mapped, path)
  const episodes = getAddedEpisodes(mapped, path, episode)
  if (episodes !== null) return setLink(mapped, path, episodes)
  if (video.code === null) return mapped.mapping
  const code = formatSingleCode(episode)
  const cause = `${code} was not added, because the episodes of one file must follow each other.`
  return refuse(mapped.mapping, `${cause} Pick an episode next to ${video.code}.`)
}

function moveEnd(
  mapped: MappedPreview,
  path: string,
  from: SeasonAndEpisodeNumber,
  to: SeasonAndEpisodeNumber,
): MappingWork {
  if (!getVideo(mapped, path).episodes.some((linked) => isSameEpisode(linked, from))) return mapped.mapping
  const episodes = getMovedEpisodes(mapped, path, from, to)
  if (episodes !== null) return setLink(mapped, path, episodes)
  const cause = 'because the episodes of one file must follow each other'
  return refuse(mapped.mapping, `${formatSingleCode(from)} was not moved to ${formatSingleCode(to)}, ${cause}.`)
}

function removeEnd(mapped: MappedPreview, path: string, episode: SeasonAndEpisodeNumber): MappingWork {
  const linkedEpisodes = getVideo(mapped, path).episodes
  if (!linkedEpisodes.some((linked) => isSameEpisode(linked, episode))) return mapped.mapping
  const episodes = findLinkEpisodes(
    mapped.preview,
    linkedEpisodes.filter((linked) => !isSameEpisode(linked, episode)),
  )
  const endCode = formatSingleCode(episode)
  if (episodes === null) {
    const cause = 'because the episodes of one file must follow each other'
    return refuse(mapped.mapping, `${endCode} was not removed, ${cause}.`)
  }
  const removed = setLink(mapped, path, episodes)
  // Removing the only episode removes the whole link, and the message of that action already offers Undo.
  if (episodes.length === 0) return removed
  const text = `Removed ${endCode} from the link of ${getLastPathPart(path)}.`
  const message: MapperMessage = { text, tone: 'neutral', undoStepId: mapped.mapping.nextStepId }
  return { ...removed, messages: [message, ...removed.messages] }
}

function setCode(mapped: MappedPreview, path: string, text: string): MappingWork {
  if (text.trim() === '') return setLink(mapped, path, [])
  const resolution = resolveEpisodeCode(text, mapped.preview.episodes)
  if ('episodes' in resolution) return setLink(mapped, path, resolution.episodes)
  // The same wrong text typed again changes nothing, so the problem list stays.
  if (mapped.mapping.wrongCodes.get(path)?.text === text) return mapped.mapping
  const wrongCodes = new Map(mapped.mapping.wrongCodes).set(path, { text, cause: resolution.cause })
  return { ...mapped.mapping, wrongCodes, problems: [] }
}

function keepThisOne(mapped: MappedPreview, keptPath: string): MappingWork {
  const keptCodes = getVideo(mapped, keptPath).episodes.map(formatSingleCode)
  const filesOfSameEpisodes = getMapperFiles(mapped).filter(({ video }) =>
    video?.episodes.some((episode) => keptCodes.includes(formatSingleCode(episode))),
  )
  const pathsOfSameEpisodes = new Set(filesOfSameEpisodes.map((file) => file.path))
  return setSelection(mapped, mapped.mapping.selectedPaths.difference(pathsOfSameEpisodes).union(new Set([keptPath])))
}

/**
 * Undo and redo restore the newest step of their list. The other list gets the links and the selection of
 * this moment under the id of that step, so that the step can be restored in the other direction.
 */
function restoreHistoryStep(mapping: MappingWork, isUndo: boolean): MappingWork {
  const [steps, otherSteps] = isUndo ? [mapping.undoSteps, mapping.redoSteps] : [mapping.redoSteps, mapping.undoSteps]
  const restored = steps.at(-1)
  if (restored === undefined) return mapping
  const { linksMadeByHand, selectedPaths } = mapping
  const stepsLeft = steps.slice(0, -1)
  const grownSteps = [...otherSteps, { id: restored.id, linksMadeByHand, selectedPaths }]
  return {
    ...mapping,
    linksMadeByHand: restored.linksMadeByHand,
    selectedPaths: restored.selectedPaths,
    undoSteps: isUndo ? stepsLeft : grownSteps,
    redoSteps: isUndo ? grownSteps : stepsLeft,
    wrongCodes: new Map(),
    problems: [],
  }
}

/** The mapping before the step with the id. Every later step goes to the redo steps with it. */
function getMappingBeforeStep(mapping: MappingWork, stepId: number): MappingWork {
  let restored = mapping
  while (restored.undoSteps.some((step) => step.id === stepId)) restored = restoreHistoryStep(restored, true)
  return restored
}

const METHOD_TEXTS: Record<RangeMethod, string> = { byNumber: 'by number', inNameOrder: 'in name order' }
/** The label of the toast button that maps with the method. */
const RANGE_METHOD_LABELS: Record<RangeMethod, string> = { byNumber: 'Map by number', inNameOrder: 'Map in name order' }

/** What the owner can do after a range action mapped no file, by the cause that skipped a file. */
const SKIP_ADVICE: Record<SkipCause, string> = {
  pastLastEpisode: 'Pick an earlier episode.',
  noNumber: 'Map the files in name order, or link each file by hand.',
}

function getSkippedText(count: number, cause: SkipCause, lastEpisodeName: string): string {
  const isOne = count === 1
  const reason =
    cause === 'noNumber'
      ? `${isOne ? 'its name has' : 'their names have'} no episode number`
      : `${isOne ? 'its position is' : 'their positions are'} past the last ${lastEpisodeName}`
  return `${isOne ? '1 file was' : `${count} files were`} skipped, because ${reason}.`
}

/**
 * Names the number of mapped files, the method, and the first and the last pair of file number and episode.
 * A file without a number is named by its file name.
 */
function getMappedText(
  links: readonly { name: string; episodes: PreviewEpisode[] }[],
  files: readonly RangeFile[],
  method: RangeMethod,
  preview: PreviewAnswer,
): string {
  const digitCount = getReadDigitCount(preview.files)
  const getPairText = ({ name, episodes }: (typeof links)[number]) => {
    const { numbers } = files.find((file) => file.name === name)!
    const label = numbers.length === 0 ? getLastPathPart(name) : getReadingParts(numbers, [], digitCount).readText
    return `${label} on ${formatEpisodeCode(episodes, preview.episodes)}`
  }
  const linksInEpisodeOrder = links.toSorted((first, second) =>
    compareBySeasonAndNumber(first.episodes[0]!, second.episodes[0]!),
  )
  const firstPair = getPairText(linksInEpisodeOrder[0]!)
  const how = METHOD_TEXTS[method]
  if (links.length === 1) return `Mapped 1 file ${how}: ${firstPair}.`
  const lastPair = getPairText(linksInEpisodeOrder.at(-1)!)
  return `Mapped ${links.length} files ${how}. The first is ${firstPair}, and the last is ${lastPair}.`
}

type RangeSet = Pick<RangeRetry, 'paths' | 'target' | 'isOnSeasonHeader'> & { method?: RangeMethod }

/**
 * The plan of a range action for the video files with the given paths. Without a method the set decides the method.
 * A file puts its read numbers or the episode numbers of its explicit code into the plan.
 */
export function planRange(planned: MappedPreview, range: RangeSet) {
  const { paths, target, isOnSeasonHeader } = range
  const files = getMapperFiles(planned).flatMap(({ path, video }): RangeFile[] => {
    if (video === null || !paths.includes(path)) return []
    // A link made by hand changes neither list, so the numbers are those of the name.
    const numbers = video.bareNumbers.length > 0 ? video.bareNumbers : video.numbersOfExplicitCode
    return [{ name: path, numbers, firstVersionName: video.firstVersionPath }]
  })
  const method = range.method ?? getRangeMethod(files)
  const numberOnTarget = isOnSeasonHeader ? 1 : undefined
  return { files, method, plan: buildRangePlan(files, target, method, planned.preview.episodes, numberOnTarget) }
}

/**
 * What a port does on a row of the episodes column when it is no link of one file to one episode: the files of the
 * set, the target and the method. One file on a season header is always mapped by its number. The target of a
 * season header is the first episode of the season.
 */
export function getPortRange(mapped: MappedPreview, port: ArmedPort, target: PressTarget): RangeSet {
  const paths = port.kind === 'file' ? [port.id] : getFolderActionPaths(mapped.preview, port.id)
  if (target.kind === 'episode') return { paths, target: target.episode, isOnSeasonHeader: false }
  const { seasonNumber } = target
  const firstNumber = Math.min(
    ...mapped.preview.episodes
      .filter((listed) => listed.seasonNumber === seasonNumber)
      .map(({ episodeNumber }) => episodeNumber),
  )
  const range = { paths, target: { seasonNumber, episodeNumber: firstNumber }, isOnSeasonHeader: true }
  return port.kind === 'file' ? { ...range, method: 'byNumber' } : range
}

/**
 * The action 'map a set of files from an episode'. It changes the planned mapping, which is the mapping of the
 * moment, or the mapping before a step for the button of a toast. Without a method the set decides the method.
 * Every mapped file gets its tick by the rule 'tick after a change of links'. When the plan maps no file,
 * the mapping of the moment stays. Returns the next mapping and whether the plan mapped a file.
 */
function mapRange(
  planned: MappedPreview,
  range: RangeSet & Pick<RangeRetry, 'requestNumber'>,
  mappingOfMoment: MappingWork,
): { mapping: MappingWork; isMapped: boolean } {
  const { preview } = planned
  const { paths, target } = range
  const { files, method, plan } = planRange(planned, range)
  if (files.length === 0) return { mapping: mappingOfMoment, isMapped: false }
  const skipCauses = (['pastLastEpisode', 'noNumber'] as const).filter((cause) =>
    plan.skipped.some((file) => file.cause === cause),
  )
  const lastEpisodeName = target.seasonNumber === 0 ? 'special' : 'episode'
  const skippedTexts = skipCauses.map((cause) => {
    const count = plan.skipped.filter((file) => file.cause === cause).length
    return getSkippedText(count, cause, lastEpisodeName)
  })
  if (plan.links.length === 0) {
    const [onlyFile] = files
    // One file on a season header is always mapped by its number, so the message offers no other method.
    if (range.isOnSeasonHeader && files.length === 1 && skipCauses[0] === 'noNumber') {
      const text = `The name of ${getLastPathPart(onlyFile!.name)} has no episode number, so nothing changed.`
      return { mapping: { ...mappingOfMoment, messages: [{ text, tone: 'bad', undoStepId: null }] }, isMapped: false }
    }
    const head = `No file was mapped ${METHOD_TEXTS[method]}, so nothing changed.`
    const text = [head, ...skippedTexts, ...skipCauses.map((cause) => SKIP_ADVICE[cause])].join(' ')
    return { mapping: { ...mappingOfMoment, messages: [{ text, tone: 'bad', undoStepId: null }] }, isMapped: false }
  }

  const { notAiredText, ...linksAndTicks } = applyLinks(planned, plan.links)
  const mapping = plan.links.reduce((work, link) => removeWrongCode(work, link.name), planned.mapping)
  const isChanged = getChangedPaths(mapping, linksAndTicks).size > 0
  const next = isChanged ? addHistoryStep({ preview, mapping }, linksAndTicks) : mapping

  const selectedFiles = getSelectedFiles(getMapperFiles({ preview, mapping: next }))
  const conflictsOfSet = getConflicts(selectedFiles).filter((conflict) =>
    conflict.paths.some((path) => paths.includes(path)),
  )
  const text = [
    getMappedText(plan.links, files, method, preview),
    ...skippedTexts,
    ...(notAiredText === null ? [] : [notAiredText]),
    ...(conflictsOfSet.length > 0 ? [getConflictText(conflictsOfSet)] : []),
  ].join(' ')
  const rangeRetry: RangeRetry = {
    stepId: isChanged ? mapping.nextStepId : null,
    requestNumber: range.requestNumber,
    paths,
    target,
    isOnSeasonHeader: range.isOnSeasonHeader,
    method: method === 'byNumber' ? 'inNameOrder' : 'byNumber',
  }
  return { mapping: { ...next, messages: [{ text, tone: 'good', undoStepId: null, rangeRetry }] }, isMapped: true }
}

/**
 * The press or the drop of a port on a row of the episodes column. A range action that mapped files ends the armed
 * state of the port, and a file then names its port for the focus. A refused action leaves the port armed.
 */
function mapFromPort(mapped: MappedPreview, port: ArmedPort, target: PressTarget, requestNumber: number): MappingWork {
  const { mapping } = mapped
  const range = getPortRange(mapped, port, target)
  if (range.paths.length === 0) {
    const text =
      `No video file of ${getLastPathPart(port.id)} takes part, so nothing changed. ` +
      'A folder action takes only the videos directly in the folder, and no extra.'
    return refuse(mapping, text)
  }
  const { mapping: result, isMapped } = mapRange(mapped, { ...range, requestNumber }, mapping)
  const isPortArmed = mapping.armedPort?.kind === port.kind && mapping.armedPort.id === port.id
  if (!isMapped || !isPortArmed) return result
  return { ...result, armedPort: null, portPathToFocus: port.kind === 'file' ? port.id : null }
}

function getNextMapping(
  mapped: MappedPreview,
  action: Exclude<MapperAction, { kind: 'setView' | 'setFollow' | 'setFollowPriority' | 'toggleFolder' }>,
  requestNumber: number,
): MappingWork {
  const { preview, mapping } = mapped
  const { selectedPaths } = mapping
  switch (action.kind) {
    case 'linkFile': {
      const run = findEpisodeRun(action.episode, action.episode, preview.episodes)
      if (!('episodes' in run)) return mapping
      const linked = setLink(mapped, action.path, run.episodes)
      const isFileArmed = mapping.armedPort?.kind === 'file' && mapping.armedPort.id === action.path
      // A link to one episode is the last press for the armed file. A link of any other file keeps the armed row.
      return isFileArmed ? { ...linked, armedPort: null, portPathToFocus: action.path } : linked
    }
    case 'addEpisode':
      return addEpisode(mapped, action.path, action.episode)
    case 'removeLink':
      return setLink(mapped, action.path, [])
    case 'setCode':
      return setCode(mapped, action.path, action.text)
    case 'toggleFile':
      return setSelection(mapped, selectedPaths.symmetricDifference(new Set([action.path])))
    case 'toggleFolderFiles': {
      const paths = getFolderVideoPaths(mapped, action.folderId)
      const isEveryFileSelected = paths.isSubsetOf(selectedPaths)
      return setSelection(mapped, isEveryFileSelected ? selectedPaths.difference(paths) : selectedPaths.union(paths))
    }
    case 'selectMissing':
      return setSelection(mapped, getMissingPaths(mapped))
    case 'selectAllLinked':
      return setSelection(mapped, getAllLinkedPaths(mapped))
    case 'selectNone':
      return setSelection(mapped, new Set())
    case 'keepThisOne':
      return keepThisOne(mapped, action.path)
    case 'undo':
      return restoreHistoryStep(mapping, true)
    case 'redo':
      return restoreHistoryStep(mapping, false)
    case 'undoToastStep':
      return getMappingBeforeStep(mapping, action.stepId)
    case 'mapSelectedFiles': {
      const range = { paths: [...selectedPaths], target: action.target, isOnSeasonHeader: false, requestNumber }
      return mapRange(mapped, range, mapping).mapping
    }
    case 'mapWithOtherMethod': {
      const range = { ...action, requestNumber }
      if (action.stepId === null) {
        // A toast without a step has no step that a later preview lacks. Its request number says whether
        // the mapper still shows the preview of that toast.
        return action.requestNumber === requestNumber ? mapRange(mapped, range, mapping).mapping : mapping
      }
      const restored = getMappingBeforeStep(mapping, action.stepId)
      // Without its step in the history the toast describes a state that is gone, so its button does nothing.
      return restored === mapping ? mapping : mapRange({ preview, mapping: restored }, range, mapping).mapping
    }
    case 'setFilter':
      return { ...mapping, filter: action.filter }
    case 'toggleSeason': {
      const collapsedSeasons = mapping.collapsedSeasons.symmetricDifference(new Set([action.seasonNumber]))
      return { ...mapping, collapsedSeasons }
    }
    case 'highlightEpisode':
      return { ...mapping, highlightedCode: mapping.highlightedCode === action.code ? null : action.code }
    case 'showProblems':
      return { ...mapping, problems: getProblems(mapped) }
    case 'showFile':
      return { ...mapping, filter: 'all' }
    case 'togglePort': {
      const { armedPort } = mapping
      const isSecondPress = armedPort?.kind === action.port.kind && armedPort.id === action.port.id
      return { ...mapping, armedPort: isSecondPress ? null : action.port }
    }
    case 'disarmPort':
      return { ...mapping, armedPort: null }
    case 'mapFromPort':
      return mapFromPort(mapped, action.port, action.target, requestNumber)
    case 'moveEnd':
      return moveEnd(mapped, action.path, action.from, action.to)
    case 'removeEnd':
      return removeEnd(mapped, action.path, action.episode)
  }
}

/** Only the lines view has ports, so an armed row is disarmed when the owner changes to the list. */
function setView(state: MapperState, view: MapperView): MapperState {
  const { step } = state
  if (view === 'lines' || step.kind !== 'loaded') return { ...state, view }
  return { ...state, view, step: { ...step, mapping: { ...step.mapping, armedPort: null } } }
}

/**
 * The one function that changes the mapping of a mapper with rows. It reads no page element and starts no
 * request and no timer. The messages of the next state are those of this action alone.
 * The download request holds the mapping of the moment of its start, so no action changes a mapper while it runs.
 */
export function applyMapperAction(state: MapperState, action: MapperAction): MapperState {
  const { step } = state
  if (step.kind === 'loaded' && step.isDownloadRunning) return state
  // The view belongs to the mapper and not to one preview, so it stays when another preview arrives.
  if (action.kind === 'setView') return setView(state, action.view)
  if (step.kind !== 'loaded') return state
  // The follow switch is no link and no tick, so it adds no history step and keeps the problem list.
  if (action.kind === 'setFollow') return { ...state, step: { ...step, isFollowOn: action.isFollowOn } }
  if (action.kind === 'setFollowPriority') return { ...state, step: { ...step, followPriorityText: action.text } }
  // The expanded folders are no part of the mapping, so a folder toggle keeps the mapping and its history.
  if (action.kind === 'toggleFolder') {
    const expandedFolderIds = step.expandedFolderIds.symmetricDifference(new Set([action.folderId]))
    return { ...state, step: { ...step, expandedFolderIds } }
  }
  const mapped: MappedPreview = {
    preview: step.preview,
    mapping: { ...step.mapping, messages: [], portPathToFocus: null },
  }
  // Only a video file has a link and a tick.
  const canApply =
    !('path' in action) || step.preview.files.some((file) => file.path === action.path && file.video !== null)
  const mapping = canApply ? getNextMapping(mapped, action, state.requestNumber) : mapped.mapping
  // 'Show the file' expands the folders above the file.
  const foldersAboveShownFile = action.kind === 'showFile' && canApply ? getFolderIds(action.path) : []
  const expandedFolderIds = step.expandedFolderIds.union(new Set(foldersAboveShownFile))
  return { ...state, step: { ...step, mapping, expandedFolderIds } }
}

/**
 * The toast of a message. The message of a range action that mapped files has the sign of a success and the
 * button for the other method. The message of a removed link carries a step, and its toast has the sign of
 * a removal. Every other message of an action warns or says why nothing changed.
 */
export function getMessageToast(message: MapperMessage, applyAction: (action: MapperAction) => void): ToastContent {
  const { text, tone, undoStepId, rangeRetry } = message
  if (rangeRetry !== undefined) {
    const onRun = () => applyAction({ kind: 'mapWithOtherMethod', ...rangeRetry })
    return { message: text, tone, icon: 'check', action: { label: RANGE_METHOD_LABELS[rangeRetry.method], onRun } }
  }
  if (undoStepId === null) return { message: text, tone, icon: 'alert' }
  const onRun = () => applyAction({ kind: 'undoToastStep', stepId: undoStepId })
  return { message: text, tone, icon: 'unfollow', action: { label: UNDO_LABEL, onRun } }
}
