import { expect, test } from 'bun:test'
import type { DownloadResult, PreviewAnswer } from './api'
import { applyMapperAction } from './mapper-actions'
import type { MapperAction } from './mapper-actions'
import { getMapperFiles, getProblems, hasUnsavedWork } from './mapper-files'
import {
  applyActionById,
  applyDownloadResult,
  applyPreviewResult,
  askForWaitingPreview,
  createWaitingPreview,
  getCandidateInput,
  getDownloadRequest,
  getFollowPriority,
  getFollowSwitch,
  getInputLabel,
  getJumpSeriesId,
  getMapperTitle,
  getPreviewRequest,
  getQuestionEnd,
  getResultToast,
  getShownNumbering,
  getSourceCount,
  getWaitStatus,
  isMagnetPreview,
  openMapper,
  openSeriesPicker,
  startDownload,
  startPreview,
  startPreviewOverRows,
} from './mapper-state'
import type { DiscardQuestion, MapperInput, MapperState, NumberingOption } from './mapper-state'
import { getNumberingFacts } from './numbering-line'
import {
  PREVIEW_ANSWER,
  SEASON_FOLDERS_PREVIEW,
  SEASON_ONE_CHOSEN_PREVIEW,
  TOP_FOLDER,
  createCountingPreview,
  createVideoFile,
  getNumberedName,
  getNumberedPath,
} from './stories/preview-fixture'
import { createCandidate, createFollowedSeries, createSource } from './stories/state-fixture'

/** A press on the toggle of a folder. */
function pressFolderToggle(state: MapperState, folderId: string): MapperState {
  return applyMapperAction(state, { kind: 'toggleFolder', folderId })
}

const INPUT: MapperInput = { kind: 'torrentFile', fileName: 'Moonlit Harbor S01.torrent', data: 'ZDQ6aW5mb2U=' }
const FILE_INPUT = { kind: 'torrentFile', data: 'ZDQ6aW5mb2U=' } as const
const INFO_HASH = 'c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00'
const NO_ANSWER = { errorText: 'Sonarr did not answer.' }

function createPreview(fields: Partial<PreviewAnswer> = {}): PreviewAnswer {
  return {
    infoHash: INFO_HASH,
    releaseName: 'Moonlit Harbor S01 1080p',
    topicUrl: null,
    totalSize: 734003200,
    fileCount: 1,
    numbering: { kind: 'automatic' },
    numberingOrigin: null,
    automatic: null,
    releaseSeason: null,
    canBeFollowed: false,
    sourceId: null,
    seriesStatus: 'continuing',
    isSeriesFollowed: true,
    files: [],
    episodes: [],
    searchRelease: null,
    ...fields,
  }
}

/** Applies the result of the request that the state waits for. */
function answer(state: MapperState, result: Parameters<typeof applyPreviewResult>[3]): MapperState {
  return applyPreviewResult(state, state.id, state.requestNumber, result)!
}

/** The body of the preview request that the page sends for the state. */
function getRequest(state: MapperState) {
  return getPreviewRequest({ ...state, seriesId: state.seriesId! })
}

/** The number of ticked files, or nothing while the mapper shows no rows. */
function getSelectedCount(state: MapperState | null): number | null {
  return state?.step.kind === 'loaded' ? state.step.mapping.selectedPaths.size : null
}

/** The folders that the mapper shows expanded, or nothing while it shows no rows. */
function getExpandedFolders(state: MapperState): string[] | null {
  return state.step.kind === 'loaded' ? [...state.step.expandedFolderIds].sort() : null
}

test('a mapper without a certain series opens with the series picker', () => {
  const state = openMapper(7, INPUT, null)

  expect(state).toMatchObject({ id: 7, input: INPUT, seriesId: null, step: { kind: 'seriesPicker' } })
})

test('a mapper with a certain series opens with a loading preview of the file', () => {
  const state = openMapper(7, INPUT, 101)

  expect(state.step).toEqual({ kind: 'loading' })
  expect(getRequest(state)).toEqual({ seriesId: 101, input: FILE_INPUT })
})

test('a mapper opens in the lines view', () => {
  expect(openMapper(7, INPUT, null).view).toBe('lines')
  expect(openMapper(7, INPUT, 101).view).toBe('lines')
})

test('a pick in the series picker starts the preview for that series', () => {
  const state = startPreview(openMapper(7, INPUT, null), 202)

  expect(state.step).toEqual({ kind: 'loading' })
  expect(getRequest(state)).toEqual({ seriesId: 202, input: FILE_INPUT })
})

test('the answer of the preview shows the rows', () => {
  const preview = createPreview()

  expect(answer(openMapper(7, INPUT, 101), { answer: preview }).step).toMatchObject({ kind: 'loaded', preview })
})

test('the folders with an auto-mapped file are expanded when the preview arrives', () => {
  const loaded = answer(openMapper(7, INPUT, 101), { answer: SEASON_FOLDERS_PREVIEW })

  expect(getExpandedFolders(loaded)).toEqual([TOP_FOLDER, `${TOP_FOLDER}/Season 1`])
})

test('the owner collapses an expanded folder and expands a collapsed one', () => {
  const loaded = answer(openMapper(7, INPUT, 101), { answer: SEASON_FOLDERS_PREVIEW })

  const withExtras = pressFolderToggle(loaded, `${TOP_FOLDER}/Extras`)
  expect(getExpandedFolders(withExtras)).toEqual([TOP_FOLDER, `${TOP_FOLDER}/Extras`, `${TOP_FOLDER}/Season 1`])

  const withoutSeason = pressFolderToggle(withExtras, `${TOP_FOLDER}/Season 1`)
  expect(getExpandedFolders(withoutSeason)).toEqual([TOP_FOLDER, `${TOP_FOLDER}/Extras`])
  expect(getExpandedFolders(pressFolderToggle(withoutSeason, `${TOP_FOLDER}/Extras`))).toEqual([TOP_FOLDER])
})

test('a preview for another series starts with the default expansion again', () => {
  const loaded = answer(openMapper(7, INPUT, 101), { answer: SEASON_FOLDERS_PREVIEW })
  const collapsed = pressFolderToggle(loaded, TOP_FOLDER)
  expect(getExpandedFolders(collapsed)).toEqual([`${TOP_FOLDER}/Season 1`])

  const again = answer(startPreview(openSeriesPicker(collapsed), 202), { answer: SEASON_FOLDERS_PREVIEW })

  expect(getExpandedFolders(again)).toEqual([TOP_FOLDER, `${TOP_FOLDER}/Season 1`])
})

test('a mapper without rows has no folder to toggle', () => {
  const loading = openMapper(7, INPUT, 101)

  expect(pressFolderToggle(loading, TOP_FOLDER)).toBe(loading)
})

test('a failed preview of a new torrent leaves no rows, and Try again starts from the answer alone', () => {
  const failed = answer(openMapper(7, INPUT, 101), NO_ANSWER)
  expect(failed.step).toEqual({ kind: 'failed', errorText: 'Sonarr did not answer.' })

  const retried = startPreview(failed, 101)
  expect(retried.step).toEqual({ kind: 'loading' })
  // The server kept no preview, so the request names none.
  expect(getRequest(retried)).toEqual({ seriesId: 101, input: FILE_INPUT })

  const preview = createPreview()
  expect(answer(retried, { answer: preview }).step).toMatchObject({ kind: 'loaded', preview })
})

test('a failed preview of a new series leaves no rows, and Try again sends the file with the kept info hash', () => {
  const loaded = answer(openMapper(7, INPUT, 101), { answer: createPreview({ releaseName: 'First answer' }) })
  const failed = answer(startPreview(openSeriesPicker(loaded), 202), NO_ANSWER)
  expect(failed.step).toEqual({ kind: 'failed', errorText: 'Sonarr did not answer.' })

  const retried = startPreview(failed, 202)
  expect(getRequest(retried)).toEqual({ seriesId: 202, input: FILE_INPUT, infoHash: INFO_HASH })

  const preview = createPreview({ releaseName: 'Second answer' })
  expect(answer(retried, { answer: preview }).step).toMatchObject({ kind: 'loaded', preview })
})

test('a preview for another series starts from its answer alone and names the kept preview', () => {
  const loaded = answer(openMapper(7, INPUT, 101), { answer: createPreview({ releaseName: 'First answer' }) })

  const picker = openSeriesPicker(loaded)
  expect(picker).toMatchObject({ seriesId: null, step: { kind: 'seriesPicker' } })
  const loading = startPreview(picker, 202)
  expect(loading.step).toEqual({ kind: 'loading' })
  expect(getRequest(loading)).toEqual({ seriesId: 202, input: FILE_INPUT, infoHash: INFO_HASH })

  const preview = createPreview({ releaseName: 'Second answer' })
  expect(answer(loading, { answer: preview }).step).toMatchObject({ kind: 'loaded', preview })
})

const TOPIC_LINK = 'https://rutracker.org/forum/viewtopic.php?t=6877836'
const LINK_INPUT: MapperInput = { kind: 'link', url: TOPIC_LINK, linkLabel: 'rutracker topic' }

test('the preview of a link sends the link', () => {
  expect(getRequest(openMapper(7, LINK_INPUT, 101))).toEqual({
    seriesId: 101,
    input: { kind: 'link', url: TOPIC_LINK },
  })
})

test('Try again and a preview for another series load from the same link again', () => {
  const failed = answer(openMapper(7, LINK_INPUT, 101), NO_ANSWER)
  const retried = startPreview(failed, 101)
  expect(getRequest(retried)).toEqual({ seriesId: 101, input: { kind: 'link', url: TOPIC_LINK } })

  const loaded = answer(retried, { answer: createPreview() })
  const otherSeries = startPreview(openSeriesPicker(loaded), 202)
  expect(getRequest(otherSeries)).toEqual({
    seriesId: 202,
    input: { kind: 'link', url: TOPIC_LINK },
    infoHash: INFO_HASH,
  })
})

const MAGNET_INPUT: MapperInput = {
  kind: 'magnet',
  url: 'magnet:?xt=urn:btih:6df940d4d7a9b2ee26f994fb5a2ada787be46b5c&dn=Moonlit+Harbor+S01',
}
const QBITTORRENT_INPUT: MapperInput = { kind: 'qbittorrent', infoHash: '6df940d4d7a9b2ee26f994fb5a2ada787be46b5c' }
const SOURCE_INPUT: MapperInput = { kind: 'source', sourceId: 5 }

test.each([
  ['a magnet link', MAGNET_INPUT],
  ['a torrent in qBittorrent', QBITTORRENT_INPUT],
  ['a source', SOURCE_INPUT],
])('the preview of %s sends that input', (_description, input) => {
  expect(getRequest(openMapper(7, input, 101))).toEqual({ seriesId: 101, input })
})

test.each([
  ['a magnet link', MAGNET_INPUT],
  // The preview of an entry keeps no bytes on the server, and qBittorrent can lose the torrent after the preview.
  ['a torrent in qBittorrent', QBITTORRENT_INPUT],
  ['a source', SOURCE_INPUT],
])('Try again and a preview for another series load from %s again', (_description, input) => {
  const failed = answer(openMapper(7, input, 101), NO_ANSWER)
  const retried = startPreview(failed, 101)
  expect(getRequest(retried)).toEqual({ seriesId: 101, input })

  const loaded = answer(retried, { answer: createPreview() })
  const otherSeries = startPreview(openSeriesPicker(loaded), 202)
  // The info hash only names the kept preview. The input says where the torrent comes from.
  expect(getRequest(otherSeries)).toEqual({ seriesId: 202, input, infoHash: INFO_HASH })
})

test('the loading text carries the 90 second note for a magnet link and for no other input', () => {
  expect(isMagnetPreview(MAGNET_INPUT)).toBe(true)
  expect(isMagnetPreview(QBITTORRENT_INPUT)).toBe(false)
  expect(isMagnetPreview(LINK_INPUT)).toBe(false)
  expect(isMagnetPreview(INPUT)).toBe(false)
  expect(isMagnetPreview(SOURCE_INPUT)).toBe(false)
})

test('the small label of the mapper head names the kind of input', () => {
  expect(getInputLabel(INPUT)).toBe('Moonlit Harbor S01.torrent')
  expect(getInputLabel(LINK_INPUT)).toBe('rutracker topic')
  expect(getInputLabel(MAGNET_INPUT)).toBe('Magnet link')
  expect(getInputLabel(QBITTORRENT_INPUT)).toBe('Torrent in qBittorrent')
  expect(getInputLabel(SOURCE_INPUT)).toBe('Preview')
})

test('the title of the mapper head follows the step', () => {
  expect(getMapperTitle('seriesPicker', 'Moonlit Harbor')).toBe('Which series is this?')
  expect(getMapperTitle('loading', 'Moonlit Harbor')).toBe('Moonlit Harbor')
  expect(getMapperTitle('failed', 'Moonlit Harbor')).toBe('Moonlit Harbor')
  expect(getMapperTitle('loaded', 'Moonlit Harbor')).toBe('Map files to episodes of Moonlit Harbor')
})

test('a series without a title reads Unknown series in the mapper head', () => {
  expect(getMapperTitle('loading', null)).toBe('Unknown series')
  expect(getMapperTitle('loaded', null)).toBe('Map files to episodes of Unknown series')
})

test('an answer that belongs to an older preview request changes nothing', () => {
  const first = openMapper(7, INPUT, 101)
  const second = startPreview(first, 202)

  expect(applyPreviewResult(second, 7, first.requestNumber, { answer: createPreview() })).toBe(second)
  expect(applyPreviewResult(second, 7, first.requestNumber, NO_ANSWER)).toBe(second)
})

test('an answer that arrives after Change series changes nothing', () => {
  const loading = openMapper(7, INPUT, 101)
  const picker = openSeriesPicker(loading)

  expect(applyPreviewResult(picker, 7, loading.requestNumber, { answer: createPreview() })).toBe(picker)
})

test('an answer for a closed mapper and an answer for another mapper change nothing', () => {
  const closed = openMapper(7, INPUT, 101)
  const other = openMapper(8, INPUT, 101)

  expect(applyPreviewResult(null, 7, closed.requestNumber, { answer: createPreview() })).toBeNull()
  expect(applyPreviewResult(other, 7, closed.requestNumber, { answer: createPreview() })).toBe(other)
})

test('an action that names the open mapper changes its mapping', () => {
  const loaded = answer(openMapper(7, INPUT, 101), { answer: SEASON_FOLDERS_PREVIEW })
  expect(getSelectedCount(loaded)).toBe(2)

  expect(getSelectedCount(applyActionById(loaded, 7, { kind: 'selectNone' }))).toBe(0)
})

test('an action that names a closed mapper or another mapper changes nothing', () => {
  const other = answer(openMapper(8, INPUT, 101), { answer: SEASON_FOLDERS_PREVIEW })

  expect(applyActionById(null, 7, { kind: 'selectNone' })).toBeNull()
  expect(applyActionById(other, 7, { kind: 'selectNone' })).toBe(other)
})

const FOLDER = PREVIEW_ANSWER.releaseName
const STARTED: DownloadResult = { answer: { jobId: 12, seriesId: 101, sourceId: null, following: 'notFollowed' } }
const REFUSED: DownloadResult = { errorText: 'qBittorrent did not add the torrent. Check the qBittorrent log.' }

/** A mapper that shows the rows of the preview for the series with the id 101. */
function load(preview: PreviewAnswer, mapperId = 7): MapperState {
  return answer(openMapper(mapperId, INPUT, 101), { answer: preview })
}

test('the download request names the series, the info hash, the numbering, both flags and each linked video', () => {
  expect(getDownloadRequest(load(PREVIEW_ANSWER))).toEqual({
    seriesId: 101,
    infoHash: '89abcdef0123456789abcdef0123456789abcdef',
    // The preview ran under 'Automatic', so the request names the numbering that 'Automatic' found.
    numbering: { kind: 'season', seasonNumber: 1, isChosenByOwner: false },
    // The series is followed and continuing, and the topic of this preview can be followed, so the follow switch is on.
    isFollowOn: true,
    // The new source starts at the priority 1.
    priority: 1,
    // Both links come from explicit codes.
    isNumberingUsed: false,
    // The trailer has no link. The subtitle file, the font and the text file are no videos.
    files: [
      { path: `${FOLDER}/Moonlit Harbor - S01E05.mkv`, code: 'S01E05', isSelected: false, isMadeByHand: false },
      { path: `${FOLDER}/Moonlit Harbor - S01E06.mkv`, code: 'S01E06', isSelected: true, isMadeByHand: false },
    ],
  })
})

test('the download request marks each change made by hand and lists a removed link with an empty code', () => {
  const edited = applyActions(openRows(), LINK_07_TO_S02E10, REMOVE_LINK_OF_08)

  const files = getDownloadRequest(edited)!.files
  const getFile = (numberText: string) => files.find((file) => file.path === getNumberedPath(numberText))

  expect(getFile('07')).toEqual({ path: getNumberedPath('07'), code: 'S02E10', isSelected: true, isMadeByHand: true })
  expect(getFile('08')).toEqual({ path: getNumberedPath('08'), code: '', isSelected: false, isMadeByHand: true })
  expect(getFile('09')).toEqual({ path: getNumberedPath('09'), code: 'S02E09', isSelected: true, isMadeByHand: false })
  // The 21 videos with a link and the file 08. The two extras never had a link, so the request does not list them.
  expect(files).toHaveLength(22)
  expect(files.filter((file) => file.isMadeByHand)).toHaveLength(2)
})

test('the download request lists no file without a link whose link nobody removed', () => {
  const startEpisode = { seasonNumber: 9, episodeNumber: 1 }
  const preview = createCountingPreview({ kind: 'absolute', startEpisode, isChosenByOwner: true })

  // The series has no S09E01, so no file of this preview has a link.
  expect(getDownloadRequest(load(preview))!.files).toEqual([])
})

test('the follow switch starts on for a new topic of a followed series that has not ended, and off in every other case', () => {
  const ofSource = { ...PREVIEW_ANSWER, sourceId: 4 }

  expect(getRows(load(PREVIEW_ANSWER)).isFollowOn).toBe(true)
  expect(getRows(load({ ...PREVIEW_ANSWER, seriesStatus: 'upcoming' })).isFollowOn).toBe(true)
  expect(getRows(load({ ...PREVIEW_ANSWER, seriesStatus: 'ended' })).isFollowOn).toBe(false)
  expect(getRows(load({ ...PREVIEW_ANSWER, isSeriesFollowed: false })).isFollowOn).toBe(false)
  expect(getRows(load({ ...PREVIEW_ANSWER, canBeFollowed: false })).isFollowOn).toBe(false)
  // The mapper of an existing source has no follow switch.
  expect(getRows(load(ofSource)).isFollowOn).toBe(false)
  expect(getDownloadRequest(load(ofSource))!.isFollowOn).toBe(false)
})

const FOLLOW_OFF: MapperAction = { kind: 'setFollow', isFollowOn: false }

test('the follow switch sets the follow flag, adds no undo step and stays over a later preview', () => {
  const switchedOff = applyActions(openRows(), FOLLOW_OFF)

  expect(getDownloadRequest(switchedOff)!.isFollowOn).toBe(false)
  expect(hasUnsavedWork(getRows(switchedOff).mapping)).toBe(false)
  expect(getDownloadRequest(applyActions(switchedOff, { kind: 'setFollow', isFollowOn: true }))!.isFollowOn).toBe(true)

  const loadedAgain = answer(setNumbering(switchedOff, SEASON_ONE), { answer: SEASON_ONE_CHOSEN_PREVIEW })
  expect(getRows(loadedAgain).isFollowOn).toBe(false)
  // A preview for another series opens with the switch on again.
  const otherSeries = answer(startPreview(openSeriesPicker(switchedOff), 202), { answer: SEASON_FOLDERS_PREVIEW })
  expect(getRows(otherSeries).isFollowOn).toBe(true)
})

test('undo and redo leave the follow switch as the owner set it', () => {
  const edited = applyActions(openRows(), TOGGLE_05, FOLLOW_OFF)

  const undone = applyActions(edited, { kind: 'undo' })

  expect(getRows(undone).mapping.selectedPaths.has(getNumberedPath('05'))).toBe(false)
  expect(getRows(undone).isFollowOn).toBe(false)
  expect(getRows(applyActions(undone, { kind: 'redo' })).isFollowOn).toBe(false)
})

test('the follow switch of a followed continuing series with no sources is on and adds the topic as a source', () => {
  expect(getFollowSwitch(getRows(openRows()), 'Moonlit Harbor', 0)).toEqual({
    isChecked: true,
    isDisabled: false,
    label: 'Add as a source for Moonlit Harbor',
    help: 'The service checks this topic and downloads new episodes.',
  })
})

test('the follow switch of a followed series that ended is off', () => {
  const rows = getRows(load({ ...SEASON_FOLDERS_PREVIEW, seriesStatus: 'ended' }))

  expect(getFollowSwitch(rows, 'Moonlit Harbor', 1)).toMatchObject({
    isChecked: false,
    isDisabled: false,
    label: 'Add as a source for Moonlit Harbor',
  })
  expect(getDownloadRequest(load({ ...SEASON_FOLDERS_PREVIEW, seriesStatus: 'ended' }))!.isFollowOn).toBe(false)
})

test('a series that is not followed has no follow switch, and its download request has the follow flag off', () => {
  const notFollowed = load({ ...SEASON_FOLDERS_PREVIEW, isSeriesFollowed: false })

  expect(getFollowSwitch(getRows(notFollowed), 'Moonlit Harbor', 0)).toBeNull()
  expect(getDownloadRequest(notFollowed)!.isFollowOn).toBe(false)
})

test.each([
  [1, 'Moonlit Harbor has 1 source.'],
  [2, 'Moonlit Harbor has 2 sources.'],
])('the follow switch of a followed series with %p sources names the series and that number', (sourceCount, start) => {
  expect(getFollowSwitch(getRows(openRows()), 'Moonlit Harbor', sourceCount)).toEqual({
    isChecked: true,
    isDisabled: false,
    label: 'Add as a source for Moonlit Harbor',
    help:
      `${start} Each new episode downloads from the source that has it first. ` +
      'A tie goes to the source with the higher priority, and then to the source with the higher rank.',
  })
})

test('the follow switch names a series that Sonarr no longer has as an unknown series', () => {
  expect(getFollowSwitch(getRows(openRows()), null, 1)!.label).toBe('Add as a source for Unknown series')
})

test('the follow switch is enabled for a magnet link whose topic link is known', () => {
  const magnet: MapperInput = { kind: 'magnet', url: 'magnet:?xt=urn:btih:89abcdef0123456789abcdef0123456789abcdef' }
  // The comment of the torrent gave the topic link, so the server says that the topic can be followed.
  const rows = getRows(answer(openMapper(7, magnet, 101), { answer: PREVIEW_ANSWER }))

  expect(getFollowSwitch(rows, 'Moonlit Harbor', 0)).toMatchObject({ isChecked: true, isDisabled: false })
})

test('the follow switch is off and disabled with the reason when the topic cannot be followed', () => {
  const rows = getRows(load(createCountingPreview({ kind: 'automatic' })))

  expect(getFollowSwitch(rows, 'Moonlit Harbor', 2)).toEqual({
    isChecked: false,
    isDisabled: true,
    label: 'Add as a source for Moonlit Harbor',
    help: 'The torrent has no topic link and no download link to check.',
  })
})

test('the follow switch is disabled during the download request and not while a preview loads again', () => {
  const loaded = openRows()
  const loadingAgain = setNumbering(loaded, SEASON_ONE)
  const failedAgain = answer(loadingAgain, NO_ANSWER)
  const isDisabled = (state: MapperState) => getFollowSwitch(getRows(state), 'Moonlit Harbor', 0)!.isDisabled

  expect(isDisabled(loadingAgain)).toBe(false)
  expect(isDisabled(failedAgain)).toBe(false)
  expect(isDisabled(startDownload(loaded))).toBe(true)
  // The switch of a busy mapper keeps its value, also when an action arrives.
  expect(getRows(applyActions(startDownload(loaded), FOLLOW_OFF)).isFollowOn).toBe(true)
  expect(isDisabled(applyDownloadResult(startDownload(loaded), 7, REFUSED)!)).toBe(false)
})

test('the mapper of an existing source has no follow switch', () => {
  expect(getFollowSwitch(getRows(load({ ...PREVIEW_ANSWER, sourceId: 4 })), 'Moonlit Harbor', 2)).toBeNull()
})

test.each([
  [{ kind: 'season', seasonNumber: 3, isChosenByOwner: true }],
  [{ kind: 'absolute', startEpisode: { seasonNumber: 9, episodeNumber: 1 }, isChosenByOwner: true }],
] as const)('the download request names the numbering %p that the preview used', (numbering) => {
  const request = getDownloadRequest(load({ ...PREVIEW_ANSWER, numbering, automatic: null }))

  expect(request!.numbering).toEqual(numbering)
})

test("the flag 'numbering used' is on when a file keeps a link through the numbering", () => {
  const request = getDownloadRequest(load(SEASON_FOLDERS_PREVIEW))!

  expect(request.isNumberingUsed).toBe(true)
  expect(request.numbering).toEqual({ kind: 'season', seasonNumber: 2, isChosenByOwner: false })
  // 12 files with explicit codes, 9 files with bare numbers and the second version. The two extras have no link.
  expect(request.files).toHaveLength(22)
  expect(request.files.filter((file) => file.isSelected).map((file) => file.code)).toEqual(['S02E08', 'S02E09'])
})

test("a range action on every linked file turns the flag 'numbering used' off, and one on some files does not", () => {
  // The three files count from 1 again, and the numbering links them to S01E01, S01E02 and S01E03.
  const preview = createCountingPreview({ kind: 'automatic' })
  const loaded = load(preview)
  const mapFromS02E08: MapperAction = { kind: 'mapSelectedFiles', target: { seasonNumber: 2, episodeNumber: 8 } }
  const everyFileMapped = applyActions(loaded, { kind: 'selectAllLinked' }, mapFromS02E08)
  const tickFirstFile: MapperAction = { kind: 'toggleFile', path: preview.files[0]!.path }
  const onlyFirstFileMapped = applyActions(loaded, tickFirstFile, mapFromS02E08)

  const getCodes = (state: MapperState) => getDownloadRequest(state)!.files.map((file) => file.code)
  expect(getDownloadRequest(loaded)!.isNumberingUsed).toBe(true)
  expect(getCodes(everyFileMapped)).toEqual(['S02E08', 'S02E09', 'S02E10'])
  expect(getDownloadRequest(everyFileMapped)!.isNumberingUsed).toBe(false)
  // The files 02 and 03 keep their links through the numbering.
  expect(getCodes(onlyFirstFileMapped)).toEqual(['S02E08', 'S01E02', 'S01E03'])
  expect(getDownloadRequest(onlyFirstFileMapped)!.isNumberingUsed).toBe(true)
})

test('a mapper without rows has no download request', () => {
  expect(getDownloadRequest(openMapper(7, INPUT, 101))).toBeNull()
  expect(getDownloadRequest(openMapper(7, INPUT, null))).toBeNull()
})

test('a press on the confirm button makes the mapper busy, and a mapper without rows stays as it is', () => {
  const loaded = load(PREVIEW_ANSWER)
  expect(loaded.step).toMatchObject({ isDownloadRunning: false, downloadError: null })

  expect(startDownload(loaded).step).toMatchObject({ isDownloadRunning: true, downloadError: null })
  const loading = openMapper(7, INPUT, 101)
  expect(startDownload(loading)).toBe(loading)
})

test('a failed download request ends the busy state and keeps the error text, and the rows stay', () => {
  const busy = startDownload(load(PREVIEW_ANSWER))

  const failed = applyDownloadResult(busy, 7, REFUSED)!

  expect(failed.step).toMatchObject({
    kind: 'loaded',
    isDownloadRunning: false,
    downloadError: 'qBittorrent did not add the torrent. Check the qBittorrent log.',
  })
  expect(getDownloadRequest(failed)!.files.map((file) => [file.code, file.isSelected])).toEqual([
    ['S01E05', false],
    ['S01E06', true],
  ])
  expect(getResultToast(busy, 7, REFUSED, 'Moonlit Harbor')).toBeNull()
})

test('the next press on the confirm button and the next preview clear the error of a failed download', () => {
  const failed = applyDownloadResult(startDownload(load(PREVIEW_ANSWER)), 7, REFUSED)!

  expect(startDownload(failed).step).toMatchObject({ isDownloadRunning: true, downloadError: null })
  const previewedAgain = answer(startPreview(failed, 101), { answer: PREVIEW_ANSWER })
  expect(previewedAgain.step).toMatchObject({ isDownloadRunning: false, downloadError: null })
})

test('a download request that succeeded closes the mapper and gives the toast with the title and the codes', () => {
  const busy = startDownload(load(SEASON_FOLDERS_PREVIEW))

  expect(applyDownloadResult(busy, 7, STARTED)).toBeNull()
  expect(getResultToast(busy, 7, STARTED, 'Moonlit Harbor')).toEqual({
    message: 'Moonlit Harbor: the download of S02E08, S02E09 started.',
    tone: 'good',
    icon: 'download',
  })
  expect(getResultToast(busy, 7, STARTED, null)!.message).toBe(
    'Unknown series: the download of S02E08, S02E09 started.',
  )
})

test('the toast of a started job that added a source says that the topic is one more source', () => {
  const busy = startDownload(load(SEASON_FOLDERS_PREVIEW))
  const result: DownloadResult = { answer: { jobId: 12, seriesId: 101, sourceId: 4, following: 'sourceAdded' } }

  expect(getResultToast(busy, 7, result, 'Moonlit Harbor')).toEqual({
    message: 'Moonlit Harbor: the download of S02E08, S02E09 started. The topic is one more source.',
    tone: 'good',
    icon: 'download',
  })
})

test('the toast of an added source without a job says that no download started', () => {
  const busy = startDownload(applyActions(load(SEASON_FOLDERS_PREVIEW), { kind: 'selectNone' }))
  const result: DownloadResult = { answer: { jobId: null, seriesId: 101, sourceId: 4, following: 'sourceAdded' } }

  expect(getResultToast(busy, 7, result, 'Moonlit Harbor')).toEqual({
    message: 'Added a source to Moonlit Harbor. No download started.',
    tone: 'good',
    icon: 'check',
  })
  expect(applyDownloadResult(busy, 7, result)).toBeNull()
})

test('Change series with another series loads the source again and opens the mode for a new topic', () => {
  const ofSource = answer(openMapper(7, SOURCE_INPUT, 101), { answer: { ...PREVIEW_ANSWER, sourceId: 5 } })
  expect(getFollowSwitch(getRows(ofSource), 'Moonlit Harbor', 2)).toBeNull()

  const otherSeries = startPreview(openSeriesPicker(ofSource), 202)
  expect(getRequest(otherSeries)).toEqual({
    seriesId: 202,
    input: { kind: 'source', sourceId: 5 },
    infoHash: PREVIEW_ANSWER.infoHash,
  })

  // The torrent of the source belongs to no source of the other series, so the answer names none.
  const loaded = answer(otherSeries, { answer: PREVIEW_ANSWER })
  expect(getRows(loaded).isFollowOn).toBe(true)
  expect(getFollowSwitch(getRows(loaded), 'Paper Lanterns', 0)).toMatchObject({ isChecked: true, isDisabled: false })
})

test('the toast of the answer not followed without a job says that the mapping of the source was saved', () => {
  const busy = startDownload(applyActions(load({ ...SEASON_FOLDERS_PREVIEW, sourceId: 4 }), { kind: 'selectNone' }))
  const result: DownloadResult = { answer: { jobId: null, seriesId: 101, sourceId: 4, following: 'notFollowed' } }

  expect(getResultToast(busy, 7, result, 'Moonlit Harbor')).toEqual({
    message: 'Saved the mapping for Moonlit Harbor.',
    tone: 'good',
    icon: 'check',
  })
  expect(getResultToast(busy, 7, result, null)!.message).toBe('Saved the mapping for Unknown series.')
  expect(getJumpSeriesId(busy, 7, result)).toBe(101)
  expect(applyDownloadResult(busy, 7, result)).toBeNull()
})

test('the toast of a started job of a source is the toast of every started job', () => {
  const busy = startDownload(load({ ...SEASON_FOLDERS_PREVIEW, sourceId: 4 }))
  const result: DownloadResult = { answer: { jobId: 12, seriesId: 101, sourceId: 4, following: 'notFollowed' } }

  expect(getResultToast(busy, 7, result, 'Moonlit Harbor')).toEqual({
    message: 'Moonlit Harbor: the download of S02E08, S02E09 started.',
    tone: 'good',
    icon: 'download',
  })
})

test('the result toast sorts the codes by episode and prints more than six codes in the short form', () => {
  // In name order the file of episode 10 stands before the file of episode 4.
  const episodeNumbers = [10, 4, 5, 6, 7, 8, 9]
  const files = episodeNumbers.map((episodeNumber) =>
    createVideoFile(`Moonlit Harbor/Moonlit Harbor - ${episodeNumber}.mkv`, 700_000_000, {
      episodes: [{ seasonNumber: 1, episodeNumber }],
      code: `S01E${String(episodeNumber).padStart(2, '0')}`,
      isSelected: true,
    }),
  )
  const busy = startDownload(load({ ...PREVIEW_ANSWER, files }))

  expect(getResultToast(busy, 7, STARTED, 'Moonlit Harbor')!.message).toBe(
    'Moonlit Harbor: the download of 7 episodes, S01E04 to S01E10 started.',
  )
})

test('the answer of an older download request changes no mapper that was opened later, and gives no toast', () => {
  const later = load(PREVIEW_ANSWER, 8)
  const notWaiting = load(PREVIEW_ANSWER, 7)

  for (const result of [STARTED, REFUSED]) {
    expect(applyDownloadResult(later, 7, result)).toBe(later)
    expect(applyDownloadResult(null, 7, result)).toBeNull()
    expect(applyDownloadResult(notWaiting, 7, result)).toBe(notWaiting)
    expect(getResultToast(later, 7, result, 'Moonlit Harbor')).toBeNull()
    expect(getResultToast(null, 7, result, 'Moonlit Harbor')).toBeNull()
  }
})

test.each([
  ['a started job', STARTED],
  ['an added source without a job', { answer: { jobId: null, seriesId: 101, sourceId: 4, following: 'sourceAdded' } }],
] as const)('the answer with %s closes the mapper and names the series for the jump to its card', (_name, result) => {
  expect(getJumpSeriesId(startDownload(load(PREVIEW_ANSWER)), 7, result)).toBe(101)
})

test('a failed download request and the answer for a mapper that is gone name no series for a jump', () => {
  const busy = startDownload(load(PREVIEW_ANSWER))

  expect(getJumpSeriesId(busy, 7, REFUSED)).toBeNull()
  expect(getJumpSeriesId(startDownload(load(PREVIEW_ANSWER, 8)), 7, STARTED)).toBeNull()
  expect(getJumpSeriesId(load(PREVIEW_ANSWER), 7, STARTED)).toBeNull()
  expect(getJumpSeriesId(null, 7, STARTED)).toBeNull()
})

test('the source count is the number of sources of the series on the page, and 0 for a series without a card', () => {
  const followedSeries = [
    createFollowedSeries({ seriesId: 101, sources: [createSource({ id: 1 }), createSource({ id: 2 })] }),
    createFollowedSeries({ seriesId: 202, sources: [createSource({ id: 3 })] }),
  ]

  expect(getSourceCount(followedSeries, 101)).toBe(2)
  expect(getSourceCount(followedSeries, 202)).toBe(1)
  expect(getSourceCount(followedSeries, 303)).toBe(0)
  expect(getSourceCount(followedSeries, null)).toBe(0)
  expect(getSourceCount([], 101)).toBe(0)
})

const KEPT_INFO_HASH = '89abcdef0123456789abcdef0123456789abcdef'
const SEASON_ONE = { kind: 'season', seasonNumber: 1 } as const
const ASK_SONARR_AGAIN = { kind: 'askSonarrAgain' } as const
const LINK_07_TO_S02E10: MapperAction = {
  kind: 'linkFile',
  path: getNumberedPath('07'),
  episode: { seasonNumber: 2, episodeNumber: 10 },
}
const REMOVE_LINK_OF_08: MapperAction = { kind: 'removeLink', path: getNumberedPath('08') }
const TOGGLE_05: MapperAction = { kind: 'toggleFile', path: getNumberedPath('05') }

/** A mapper that shows the rows of the fixture with the season folders, under the numbering 'Automatic'. */
function openRows(input: MapperInput = INPUT): MapperState {
  return answer(openMapper(7, input, 101), { answer: SEASON_FOLDERS_PREVIEW })
}

function setNumbering(state: MapperState, numbering: NumberingOption): MapperState {
  return startPreviewOverRows(state, { kind: 'setNumbering', numbering })
}

function applyActions(state: MapperState, ...actions: MapperAction[]): MapperState {
  return actions.reduce(applyMapperAction, state)
}

function getRows(state: MapperState) {
  if (state.step.kind !== 'loaded') throw new Error('The mapper shows no rows.')
  return state.step
}

/** The code and the tick of the video file with the number text in its name. */
function getLink(state: MapperState, numberText: string): [string | null, boolean] {
  const file = getMapperFiles(getRows(state)).find(({ path }) => path === getNumberedPath(numberText))!
  return [file.video!.code, file.video!.isSelected]
}

test('a change of the numbering sends the first input, the series, the kept info hash and the choice', () => {
  const loading = setNumbering(openRows(), SEASON_ONE)

  expect(getRequest(loading)).toEqual({
    seriesId: 101,
    input: FILE_INPUT,
    infoHash: KEPT_INFO_HASH,
    numbering: SEASON_ONE,
    isNumberingChosenByOwner: true,
  })
})

test.each([
  ['a torrent file', INPUT, FILE_INPUT],
  ['a link', LINK_INPUT, { kind: 'link', url: TOPIC_LINK }],
  ['a magnet link', MAGNET_INPUT, MAGNET_INPUT],
  ['a torrent in qBittorrent', QBITTORRENT_INPUT, QBITTORRENT_INPUT],
  ['a source', SOURCE_INPUT, SOURCE_INPUT],
] as const)('Ask Sonarr again and a change of the numbering load from %s again', (_description, mapperInput, input) => {
  const loaded = openRows(mapperInput)
  const withKeptPreview = { seriesId: 101, input, infoHash: KEPT_INFO_HASH }

  expect(getRequest(startPreviewOverRows(loaded, ASK_SONARR_AGAIN))).toEqual(withKeptPreview)
  expect(getRequest(setNumbering(loaded, SEASON_ONE))).toEqual({
    ...withKeptPreview,
    numbering: SEASON_ONE,
    isNumberingChosenByOwner: true,
  })
})

test('Ask Sonarr again names the numbering that the owner chose, also when the choice is Automatic', () => {
  const withSeasonOne = answer(setNumbering(openRows(), SEASON_ONE), { answer: SEASON_ONE_CHOSEN_PREVIEW })
  expect(getRequest(startPreviewOverRows(withSeasonOne, ASK_SONARR_AGAIN))).toMatchObject({
    numbering: SEASON_ONE,
    isNumberingChosenByOwner: true,
  })

  const automatic = { kind: 'automatic' } as const
  const withAutomatic = answer(setNumbering(withSeasonOne, automatic), { answer: SEASON_FOLDERS_PREVIEW })
  expect(getRequest(startPreviewOverRows(withAutomatic, ASK_SONARR_AGAIN))).toMatchObject({
    numbering: automatic,
    isNumberingChosenByOwner: true,
  })
})

test('with Absolute numbers the start episode is the first episode of the series until the owner picks one', () => {
  const special = { seasonNumber: 0, episodeNumber: 1, code: 'S00E01', status: 'have', absoluteNumber: null } as const
  const seasonThree = [1, 2].map((episodeNumber) => {
    const code = `S03E0${episodeNumber}`
    return { seasonNumber: 3, episodeNumber, code, status: 'have', absoluteNumber: episodeNumber } as const
  })
  const loaded = answer(openMapper(7, INPUT, 101), { answer: createPreview({ episodes: [special, ...seasonThree] }) })

  const withDefault = setNumbering(loaded, { kind: 'absolute' })
  const firstOfSeries = { kind: 'absolute', startEpisode: { seasonNumber: 3, episodeNumber: 1 } } as const
  expect(getRequest(withDefault)).toMatchObject({ numbering: firstOfSeries, isNumberingChosenByOwner: true })

  const startEpisode = { seasonNumber: 3, episodeNumber: 2 }
  const withPick = startPreviewOverRows(withDefault, { kind: 'setStartEpisode', startEpisode })
  expect(getRequest(withPick)).toMatchObject({
    numbering: { kind: 'absolute', startEpisode },
    isNumberingChosenByOwner: true,
  })
})

test('in a series without episodes Absolute numbers starts at S01E01', () => {
  const loaded = answer(openMapper(7, INPUT, 101), { answer: createPreview() })

  expect(getRequest(setNumbering(loaded, { kind: 'absolute' })).numbering).toEqual({
    kind: 'absolute',
    startEpisode: { seasonNumber: 1, episodeNumber: 1 },
  })
})

test('during a later preview the old rows keep their links and ticks, and the control shows the pick', () => {
  const edited = applyActions(openRows(), LINK_07_TO_S02E10, TOGGLE_05)

  const loading = setNumbering(edited, SEASON_ONE)

  expect(loading.step).toMatchObject({
    kind: 'loaded',
    preview: SEASON_FOLDERS_PREVIEW,
    laterPreview: { isLoading: true, errorText: null },
  })
  expect(getLink(loading, '07')).toEqual(['S02E10', true])
  expect(getLink(loading, '05')).toEqual(['S02E05', true])
  expect(getLink(loading, '06')).toEqual(['S02E06', false])
  expect(getShownNumbering({ ...loading, step: getRows(loading) })).toEqual(SEASON_ONE)
})

test('a change of the numbering keeps the changes made by hand by file path and adds no history step', () => {
  const edited = applyActions(openRows(), LINK_07_TO_S02E10, REMOVE_LINK_OF_08)

  const loaded = answer(setNumbering(edited, SEASON_ONE), { answer: SEASON_ONE_CHOSEN_PREVIEW })

  expect(loaded.step).toMatchObject({ kind: 'loaded', preview: SEASON_ONE_CHOSEN_PREVIEW, laterPreview: null })
  expect(getLink(loaded, '07')).toEqual(['S02E10', true])
  expect(getLink(loaded, '08')).toEqual([null, false])
  // Every other file takes its link and its tick from the new answer, which selects no file.
  expect(getLink(loaded, '06')).toEqual(['S01E06', false])
  expect(getLink(loaded, '09')).toEqual(['S01E09', false])

  // The first undo restores the step before the load: the file 08 has no change made by hand and its tick again.
  const afterOneUndo = applyMapperAction(loaded, { kind: 'undo' })
  expect(getLink(afterOneUndo, '08')).toEqual(['S01E08', true])
  expect(getLink(afterOneUndo, '07')).toEqual(['S02E10', true])
  // The second undo ends the history, so the load added no step.
  const afterTwoUndos = applyMapperAction(afterOneUndo, { kind: 'undo' })
  expect(getLink(afterTwoUndos, '07')).toEqual(['S01E07', false])
  expect(hasUnsavedWork(getRows(afterTwoUndos).mapping)).toBe(false)
})

test('Ask Sonarr again keeps the changes made by hand and the history', () => {
  const edited = applyActions(openRows(), LINK_07_TO_S02E10, REMOVE_LINK_OF_08, TOGGLE_05)

  const loaded = answer(startPreviewOverRows(edited, ASK_SONARR_AGAIN), { answer: SEASON_FOLDERS_PREVIEW })

  expect(getLink(loaded, '07')).toEqual(['S02E10', true])
  expect(getLink(loaded, '08')).toEqual([null, false])
  // The owner changed no link of the file 05, so its tick comes from the new answer.
  expect(getLink(loaded, '05')).toEqual(['S02E05', false])
  expect(getLink(loaded, '09')).toEqual(['S02E09', true])
  // The first undo restores the ticks before the tick of the file 05, and the second one the link of the file 08.
  expect(getLink(applyMapperAction(loaded, { kind: 'undo' }), '08')).toEqual([null, false])
  expect(getLink(applyActions(loaded, { kind: 'undo' }, { kind: 'undo' }), '08')).toEqual(['S02E08', true])
})

/** The owner links the file 07 to S02E10 and clears its tick. 'Ask Sonarr again' then finds no S02E10. */
function loadWithoutS02E10(): MapperState {
  const edited = applyActions(openRows(), LINK_07_TO_S02E10, { kind: 'toggleFile', path: getNumberedPath('07') })
  const episodes = SEASON_FOLDERS_PREVIEW.episodes.filter((episode) => episode.code !== 'S02E10')
  return answer(startPreviewOverRows(edited, ASK_SONARR_AGAIN), { answer: { ...SEASON_FOLDERS_PREVIEW, episodes } })
}

test('a link made by hand to an episode that a later preview lacks stops the confirm and is never removed', () => {
  const loaded = loadWithoutS02E10()

  const rows = getRows(loaded)
  const file = getMapperFiles(rows).find(({ path }) => path === getNumberedPath('07'))!
  expect(file.video).toMatchObject({
    episodes: [],
    code: null,
    reading: { way: 'linkMadeByHand' },
    reason: { kind: 'noSuchEpisode', seasonNumber: 2, episodeNumber: 10, seasonOrigin: 'code' },
    isSelected: false,
  })
  expect(getProblems(rows).map((problem) => problem.path)).toEqual([getNumberedPath('07')])
  const listed = getDownloadRequest(loaded)!.files.find(({ path }) => path === getNumberedPath('07'))
  expect(listed).toEqual({ path: getNumberedPath('07'), code: 'S02E10', isSelected: false, isMadeByHand: true })
})

test('the owner can remove a link made by hand to an episode that Sonarr lost', () => {
  const removed = applyActions(loadWithoutS02E10(), { kind: 'removeLink', path: getNumberedPath('07') })

  const rows = getRows(removed)
  expect(getProblems(rows)).toEqual([])
  expect(rows.mapping.messages.map((message) => message.text)).toEqual([
    `Removed the link of ${getNumberedName('07')} to S02E10.`,
  ])
  const listed = getDownloadRequest(removed)!.files.find(({ path }) => path === getNumberedPath('07'))
  expect(listed).toEqual({ path: getNumberedPath('07'), code: '', isSelected: false, isMadeByHand: true })
})

test('a later preview keeps the links of a range action by file path, with the ticks of these files', () => {
  // The files 08 and 09 are ticked. By number they land on S02E07, which a running job covers, and on S02E08.
  const target = { seasonNumber: 2, episodeNumber: 7 }
  const mappedFromS02E07 = applyActions(openRows(), { kind: 'mapSelectedFiles', target })

  const loaded = answer(setNumbering(mappedFromS02E07, SEASON_ONE), { answer: SEASON_ONE_CHOSEN_PREVIEW })

  // The answer links every file to season 1.
  expect(getLink(loaded, '08')).toEqual(['S02E07', false])
  expect(getLink(loaded, '09')).toEqual(['S02E08', true])
  // The file 07 was not in the set, so its link and its tick come from the answer.
  expect(getLink(loaded, '07')).toEqual(['S01E07', false])
})

test('a later preview keeps the filter and the collapsed folders', () => {
  const collapsed = pressFolderToggle(applyMapperAction(openRows(), { kind: 'setFilter', filter: 'missing' }), TOP_FOLDER)

  const loaded = answer(setNumbering(collapsed, SEASON_ONE), { answer: SEASON_ONE_CHOSEN_PREVIEW })

  expect(getRows(loaded).mapping.filter).toBe('missing')
  expect(getExpandedFolders(loaded)).toEqual([`${TOP_FOLDER}/Season 1`])
})

/** The numbers of the collapsed seasons and the code of the highlighted episode. */
function getColumnState(state: MapperState): [number[], string | null] {
  const { collapsedSeasons, highlightedCode } = getRows(state).mapping
  return [[...collapsedSeasons], highlightedCode]
}

const COLLAPSE_SEASON_ONE: MapperAction = { kind: 'toggleSeason', seasonNumber: 1 }
const HIGHLIGHT_S02E08: MapperAction = { kind: 'highlightEpisode', code: 'S02E08' }

test('a later preview keeps the collapsed seasons and the highlighted episode, also when it fails', () => {
  const loading = setNumbering(applyActions(openRows(), COLLAPSE_SEASON_ONE, HIGHLIGHT_S02E08), SEASON_ONE)
  expect(getColumnState(loading)).toEqual([[1], 'S02E08'])

  expect(getColumnState(answer(loading, { answer: SEASON_ONE_CHOSEN_PREVIEW }))).toEqual([[1], 'S02E08'])
  expect(getColumnState(answer(loading, NO_ANSWER))).toEqual([[1], 'S02E08'])
})

test('the mapper opens with each season that has no link collapsed', () => {
  const episodes = [1, 2, 3].map((seasonNumber) => {
    const code = `S0${seasonNumber}E01`
    return { seasonNumber, episodeNumber: 1, code, status: 'missing', absoluteNumber: null } as const
  })
  const link = { episodes: [{ seasonNumber: 3, episodeNumber: 1 }], code: 'S03E01' }
  const files = [createVideoFile('Moonlit Harbor S03E01.mkv', 734003200, link)]

  expect(getColumnState(load(createPreview({ episodes, files })))).toEqual([[1, 2], null])
})

test('a preview of another torrent or for another series collapses the seasons anew and ends the highlight', () => {
  const edited = applyActions(openRows(), COLLAPSE_SEASON_ONE, HIGHLIGHT_S02E08)
  const otherTorrent = { ...SEASON_ONE_CHOSEN_PREVIEW, infoHash: 'f00dfacef00dfacef00dfacef00dfacef00dface' }

  // In this preview only the files of season 1 have links.
  expect(getColumnState(answer(setNumbering(edited, SEASON_ONE), { answer: otherTorrent }))).toEqual([[2], null])
  const otherSeries = startPreview(openSeriesPicker(edited), 202)
  expect(getColumnState(answer(otherSeries, { answer: SEASON_FOLDERS_PREVIEW }))).toEqual([[], null])
})

const ARM_FILE_07: MapperAction = { kind: 'togglePort', port: { kind: 'file', id: getNumberedPath('07') } }
const getArmedPort = (state: MapperState) => getRows(state).mapping.armedPort

test('a later preview keeps the armed port, also when it fails', () => {
  const loading = setNumbering(applyActions(openRows(), ARM_FILE_07), SEASON_ONE)
  const fileOf07 = { kind: 'file', id: getNumberedPath('07') } as const
  expect(getArmedPort(loading)).toEqual(fileOf07)

  expect(getArmedPort(answer(loading, { answer: SEASON_ONE_CHOSEN_PREVIEW }))).toEqual(fileOf07)
  expect(getArmedPort(answer(loading, NO_ANSWER))).toEqual(fileOf07)
})

test('a preview of another torrent and a preview for another series disarm the port', () => {
  const armed = applyActions(openRows(), ARM_FILE_07)
  const otherTorrent = { ...SEASON_ONE_CHOSEN_PREVIEW, infoHash: 'f00dfacef00dfacef00dfacef00dfacef00dface' }

  expect(getArmedPort(answer(setNumbering(armed, SEASON_ONE), { answer: otherTorrent }))).toBeNull()
  const otherSeries = startPreview(openSeriesPicker(armed), 202)
  expect(getArmedPort(answer(otherSeries, { answer: SEASON_FOLDERS_PREVIEW }))).toBeNull()
})

test('a failed download request leaves the armed port as it was', () => {
  const busy = startDownload(applyActions(openRows(), ARM_FILE_07))

  expect(getArmedPort(applyDownloadResult(busy, 7, REFUSED)!)).toEqual({ kind: 'file', id: getNumberedPath('07') })
})

test('a later preview that fails keeps the old rows, and Try again sends the numbering that the owner picked', () => {
  const edited = applyActions(openRows(), LINK_07_TO_S02E10, TOGGLE_05)

  const failed = answer(setNumbering(edited, SEASON_ONE), NO_ANSWER)

  expect(failed.step).toMatchObject({
    kind: 'loaded',
    preview: SEASON_FOLDERS_PREVIEW,
    laterPreview: { isLoading: false, errorText: 'Sonarr did not answer.' },
  })
  expect(getLink(failed, '07')).toEqual(['S02E10', true])
  expect(getLink(failed, '05')).toEqual(['S02E05', true])
  expect(getShownNumbering({ ...failed, step: getRows(failed) })).toEqual({ kind: 'automatic' })
  expect(getLink(applyMapperAction(failed, { kind: 'undo' }), '05')).toEqual(['S02E05', false])

  const retried = startPreviewOverRows(failed, { kind: 'tryAgain' })
  expect(getRequest(retried)).toEqual({
    seriesId: 101,
    input: FILE_INPUT,
    infoHash: KEPT_INFO_HASH,
    numbering: SEASON_ONE,
    isNumberingChosenByOwner: true,
  })
  // The error text stays until a preview loads.
  expect(retried.step).toMatchObject({ laterPreview: { isLoading: true, errorText: 'Sonarr did not answer.' } })

  const loaded = answer(retried, { answer: SEASON_ONE_CHOSEN_PREVIEW })
  expect(loaded.step).toMatchObject({ preview: SEASON_ONE_CHOSEN_PREVIEW, laterPreview: null })
  expect(getLink(loaded, '07')).toEqual(['S02E10', true])
})

test('after a failed change of the numbering, Ask Sonarr again sends the numbering of the old rows', () => {
  const failed = answer(setNumbering(openRows(), SEASON_ONE), NO_ANSWER)

  expect(getRequest(startPreviewOverRows(failed, ASK_SONARR_AGAIN))).toEqual({
    seriesId: 101,
    input: FILE_INPUT,
    infoHash: KEPT_INFO_HASH,
  })
})

test('Change series keeps no change made by hand and sends the numbering as it stands', () => {
  const withSeasonOne = answer(setNumbering(openRows(), SEASON_ONE), { answer: SEASON_ONE_CHOSEN_PREVIEW })
  const edited = applyMapperAction(withSeasonOne, LINK_07_TO_S02E10)

  const otherSeries = startPreview(openSeriesPicker(edited), 202)
  expect(getRequest(otherSeries)).toEqual({
    seriesId: 202,
    input: FILE_INPUT,
    infoHash: KEPT_INFO_HASH,
    numbering: SEASON_ONE,
    isNumberingChosenByOwner: true,
  })

  const loaded = answer(otherSeries, { answer: SEASON_ONE_CHOSEN_PREVIEW })
  expect(getLink(loaded, '07')).toEqual(['S01E07', false])
  expect(hasUnsavedWork(getRows(loaded).mapping)).toBe(false)
})

test('Change series during a later preview sends the numbering that the control shows', () => {
  const loading = setNumbering(openRows(), SEASON_ONE)
  const withKeptPreview = { seriesId: 202, input: FILE_INPUT, infoHash: KEPT_INFO_HASH }

  const otherSeries = startPreview(openSeriesPicker(loading), 202)
  expect(getRequest(otherSeries)).toEqual({ ...withKeptPreview, numbering: SEASON_ONE, isNumberingChosenByOwner: true })
  const loaded = answer(otherSeries, { answer: SEASON_ONE_CHOSEN_PREVIEW })
  expect(getRequest(startPreviewOverRows(loaded, ASK_SONARR_AGAIN))).toMatchObject({ numbering: SEASON_ONE })

  // After the load failed, the control shows the numbering of the old rows again.
  const failed = answer(loading, NO_ANSWER)
  expect(getRequest(startPreview(openSeriesPicker(failed), 202))).toEqual(withKeptPreview)
})

test('the answer of a later preview is dropped after a newer request and after Change series', () => {
  const first = setNumbering(openRows(), SEASON_ONE)
  const second = setNumbering(first, { kind: 'season', seasonNumber: 2 })
  const result = { answer: SEASON_ONE_CHOSEN_PREVIEW }

  expect(applyPreviewResult(second, 7, first.requestNumber, result)).toBe(second)
  expect(applyPreviewResult(second, 7, first.requestNumber, NO_ANSWER)).toBe(second)
  const picker = openSeriesPicker(second)
  expect(applyPreviewResult(picker, 7, second.requestNumber, result)).toBe(picker)
})

test('the answer of a later preview changes nothing for a closed mapper and for another mapper', () => {
  const loading = setNumbering(openRows(), SEASON_ONE)
  const other = openMapper(8, INPUT, 101)
  const result = { answer: SEASON_ONE_CHOSEN_PREVIEW }

  expect(applyPreviewResult(null, 7, loading.requestNumber, result)).toBeNull()
  expect(applyPreviewResult(other, 7, loading.requestNumber, result)).toBe(other)
})

test('a later preview that holds another torrent starts from its answer alone', () => {
  const edited = applyMapperAction(openRows(), LINK_07_TO_S02E10)
  const otherTorrent = { ...SEASON_ONE_CHOSEN_PREVIEW, infoHash: 'f00dfacef00dfacef00dfacef00dfacef00dface' }

  const loaded = answer(setNumbering(edited, SEASON_ONE), { answer: otherTorrent })

  expect(loaded.step).toMatchObject({ kind: 'loaded', preview: otherTorrent, laterPreview: null })
  expect(getLink(loaded, '07')).toEqual(['S01E07', false])
  expect(hasUnsavedWork(getRows(loaded).mapping)).toBe(false)
  expect(getRequest(startPreviewOverRows(loaded, ASK_SONARR_AGAIN))).toMatchObject({
    infoHash: 'f00dfacef00dfacef00dfacef00dfacef00dface',
    numbering: SEASON_ONE,
  })
})

test('a mapper without rows starts no preview over rows', () => {
  const loading = openMapper(7, INPUT, 101)

  expect(startPreviewOverRows(loading, ASK_SONARR_AGAIN)).toBe(loading)
})

test('a busy mapper starts no preview over rows', () => {
  const failed = answer(setNumbering(openRows(), SEASON_ONE), NO_ANSWER)
  const busy = startDownload(failed)
  expect(busy.step).toMatchObject({ isDownloadRunning: true })

  expect(startPreviewOverRows(busy, ASK_SONARR_AGAIN)).toBe(busy)
  expect(startPreviewOverRows(busy, { kind: 'tryAgain' })).toBe(busy)
  expect(setNumbering(busy, { kind: 'absolute' })).toBe(busy)
  const startEpisode = { seasonNumber: 2, episodeNumber: 8 }
  expect(startPreviewOverRows(busy, { kind: 'setStartEpisode', startEpisode })).toBe(busy)
})

test('while a later preview loads, the mapper has no download request and starts no download', () => {
  const loaded = openRows()
  expect(getDownloadRequest(loaded)).not.toBeNull()

  const loading = setNumbering(loaded, SEASON_ONE)

  // The rows on screen are about to change, so a request would name files and a numbering that are out of date.
  expect(getDownloadRequest(loading)).toBeNull()
  expect(startDownload(loading)).toBe(loading)
})

test('a later preview that loads clears the error of a failed download, and one that fails keeps it', () => {
  const refused = applyDownloadResult(startDownload(openRows()), 7, REFUSED)!
  const loading = setNumbering(refused, SEASON_ONE)

  const loaded = answer(loading, { answer: SEASON_ONE_CHOSEN_PREVIEW })
  expect(loaded.step).toMatchObject({ isDownloadRunning: false, downloadError: null })

  expect(answer(loading, NO_ANSWER).step).toMatchObject({
    isDownloadRunning: false,
    downloadError: 'qBittorrent did not add the torrent. Check the qBittorrent log.',
  })
})

test('the download request names the numbering of the rows on screen, also after a later preview failed', () => {
  const seasonOneOfOwner = { kind: 'season', seasonNumber: 1, isChosenByOwner: true } as const
  const withSeasonOne = answer(setNumbering(openRows(), SEASON_ONE), { answer: SEASON_ONE_CHOSEN_PREVIEW })
  expect(getDownloadRequest(withSeasonOne)!.numbering).toEqual(seasonOneOfOwner)

  // The pick of 'Season 2' did not load, so the rows are still those of 'Season 1'.
  const failed = answer(setNumbering(withSeasonOne, { kind: 'season', seasonNumber: 2 }), NO_ANSWER)
  expect(getDownloadRequest(failed)!.numbering).toEqual(seasonOneOfOwner)
  expect(getDownloadRequest(failed)!.files.find(({ path }) => path === getNumberedPath('08'))).toEqual({
    path: getNumberedPath('08'),
    code: 'S01E08',
    isSelected: false,
    isMadeByHand: false,
  })
})

const DROPPED = openMapper(9, INPUT, null)

/** A mapper that shows rows, after one action of the owner. */
function loadWith(action: Parameters<typeof applyActionById>[2]): MapperState {
  return applyActionById(load(SEASON_FOLDERS_PREVIEW), 7, action)!
}

test('a new preview takes the place of a mapper without unsaved work at once', () => {
  expect(createWaitingPreview(null, DROPPED)).toBeNull()
  expect(createWaitingPreview(openMapper(7, INPUT, null), DROPPED)).toBeNull()
  expect(createWaitingPreview(openMapper(7, INPUT, 101), DROPPED)).toBeNull()
  expect(createWaitingPreview(load(SEASON_FOLDERS_PREVIEW), DROPPED)).toBeNull()
  // A filter is no unsaved work.
  expect(createWaitingPreview(loadWith({ kind: 'setFilter', filter: 'missing' }), DROPPED)).toBeNull()
})

test('a later preview alone is no unsaved work: while it loads, after it loaded and after it failed', () => {
  const loading = setNumbering(openRows(), SEASON_ONE)
  const loaded = answer(loading, { answer: SEASON_ONE_CHOSEN_PREVIEW })
  const failed = answer(loading, NO_ANSWER)

  for (const state of [loading, loaded, failed]) {
    expect(hasUnsavedWork(getRows(state).mapping)).toBe(false)
    expect(createWaitingPreview(state, DROPPED)).toBeNull()
  }
})

test('a new preview over a mapper with unsaved work waits for the answer over that mapper', () => {
  const withStep = loadWith({ kind: 'selectNone' })
  const withWrongCode = loadWith({ kind: 'setCode', path: getNumberedPath('07'), text: 'episode 8' })

  expect(createWaitingPreview(withStep, DROPPED)).toEqual({ overMapperId: 7, state: DROPPED })
  expect(createWaitingPreview(withWrongCode, DROPPED)).toEqual({ overMapperId: 7, state: DROPPED })
  // The download request of the mapper can still fail, so the preview also waits over a busy mapper.
  expect(createWaitingPreview(startDownload(withStep), DROPPED)).toEqual({ overMapperId: 7, state: DROPPED })
})

test('a waiting preview asks while its mapper is open, and it is ready to open when that mapper is gone', () => {
  const edited = loadWith({ kind: 'selectNone' })
  const waiting = createWaitingPreview(edited, DROPPED)

  expect(getWaitStatus(null, edited)).toBeNull()
  expect(getWaitStatus(waiting, edited)).toBe('asking')
  expect(getWaitStatus(waiting, null)).toBe('ready')
  expect(getWaitStatus(waiting, load(PREVIEW_ANSWER, 8))).toBe('ready')
})

test('over a busy mapper a waiting preview asks nothing until the download request ends', () => {
  const busy = startDownload(loadWith({ kind: 'selectNone' }))
  const waiting = createWaitingPreview(busy, DROPPED)

  expect(getWaitStatus(waiting, busy)).toBe('busy')
  // A refused request leaves the unsaved work in the mapper.
  expect(getWaitStatus(waiting, applyDownloadResult(busy, 7, REFUSED))).toBe('asking')
  // The download started, which closed the mapper.
  expect(getWaitStatus(waiting, applyDownloadResult(busy, 7, STARTED))).toBe('ready')
})

test('a waiting preview that asks takes over the question, unless the owner chose to keep editing', () => {
  const open: DiscardQuestion = { cause: 'close', answer: null }
  expect(askForWaitingPreview(null, null)).toBeNull()
  expect(askForWaitingPreview(null, 'busy')).toBeNull()
  expect(askForWaitingPreview(open, 'ready')).toBe(open)
  expect(askForWaitingPreview(null, 'asking')).toEqual({ cause: 'preview', answer: null })
  // One answer then holds for the close and for the preview.
  expect(askForWaitingPreview(open, 'asking')).toEqual({ cause: 'preview', answer: null })
  // The preview takes the place of the mapper, so the change of the series after 'Discard' is not needed.
  expect(askForWaitingPreview({ cause: 'changeSeries', answer: 'discard' }, 'asking')).toEqual({
    cause: 'preview',
    answer: 'discard',
  })
  // This question ends first, and the preview asks after it.
  const kept: DiscardQuestion = { cause: 'close', answer: 'keepEditing' }
  expect(askForWaitingPreview(kept, 'asking')).toBe(kept)
  const asked: DiscardQuestion = { cause: 'preview', answer: null }
  expect(askForWaitingPreview(asked, 'asking')).toBe(asked)
})

test('the end of the question runs its cause after Discard, and a preview over a gone mapper keeps waiting', () => {
  expect(getQuestionEnd({ cause: 'close', answer: 'discard' }, null)).toBe('close')
  expect(getQuestionEnd({ cause: 'changeSeries', answer: 'discard' }, null)).toBe('changeSeries')
  expect(getQuestionEnd({ cause: 'changeSeries', answer: 'keepEditing' }, null)).toBeNull()
  // The page closed the mapper under the open question.
  expect(getQuestionEnd({ cause: 'close', answer: null }, null)).toBeNull()
  expect(getQuestionEnd({ cause: 'preview', answer: 'discard' }, 'asking')).toBe('loadPreview')
  expect(getQuestionEnd({ cause: 'preview', answer: 'keepEditing' }, 'asking')).toBe('dropPreview')
  // The browser closed the question without an answer.
  expect(getQuestionEnd({ cause: 'preview', answer: null }, 'asking')).toBe('dropPreview')
  // The mapper under the question is gone, so no unsaved work is left, and the preview opens after the question.
  expect(getQuestionEnd({ cause: 'preview', answer: null }, 'ready')).toBeNull()
  expect(getQuestionEnd({ cause: 'preview', answer: 'keepEditing' }, 'ready')).toBeNull()
})

const SEARCH_RESULT: MapperInput = {
  kind: 'searchResult',
  id: 31,
  provider: 'rutracker',
  isMagnet: false,
  seasonNumber: 2,
  isReplacement: false,
}
const SEASON_TWO_OF_THE_SEARCH = {
  input: { kind: 'searchResult', id: 31 },
  numbering: { kind: 'season', seasonNumber: 2 },
  isNumberingChosenByOwner: false,
} as const
/** The answer for the default of a search for season 2: 'Season 2' with the flag 'chosen by the owner' off. */
const SEARCHED_SEASON_PREVIEW: PreviewAnswer = {
  ...SEASON_FOLDERS_PREVIEW,
  numbering: { kind: 'season', seasonNumber: 2, isChosenByOwner: false },
  automatic: null,
}

test('a preview from the release search sends the id of the result and Season N as a default, and no link', () => {
  expect(getRequest(openMapper(7, SEARCH_RESULT, 101))).toEqual({ seriesId: 101, ...SEASON_TWO_OF_THE_SEARCH })
})

test('a preview from the release search opens with Season N and the origin release search', () => {
  const loaded = answer(openMapper(7, SEARCH_RESULT, 101), { answer: SEARCHED_SEASON_PREVIEW })
  const seasonTwoOfTheSearch = { kind: 'season', seasonNumber: 2, isChosenByOwner: false } as const

  expect(getShownNumbering({ ...loaded, step: getRows(loaded) })).toEqual(seasonTwoOfTheSearch)
  const facts = getNumberingFacts(getRows(loaded).preview)
  expect(facts).toEqual({ numbering: 'season', origin: 'releaseSearch', season: 2 })
  expect(getDownloadRequest(loaded)!.numbering).toEqual(seasonTwoOfTheSearch)
})

test('a numbering that the owner picks wins over the default of the search and has the origin your choice', () => {
  const loaded = answer(openMapper(7, SEARCH_RESULT, 101), { answer: SEARCHED_SEASON_PREVIEW })
  const loading = setNumbering(loaded, SEASON_ONE)
  expect(getRequest(loading)).toMatchObject({ numbering: SEASON_ONE, isNumberingChosenByOwner: true })

  const withSeasonOne = answer(loading, { answer: SEASON_ONE_CHOSEN_PREVIEW })
  expect(getNumberingFacts(getRows(withSeasonOne).preview)).toMatchObject({ numbering: 'season', origin: 'yourChoice' })
  expect(getRequest(startPreviewOverRows(withSeasonOne, ASK_SONARR_AGAIN))).toMatchObject({
    numbering: SEASON_ONE,
    isNumberingChosenByOwner: true,
  })
  // 'Automatic' is a choice too, so the default of the search does not return.
  expect(getRequest(setNumbering(withSeasonOne, { kind: 'automatic' }))).toMatchObject({
    numbering: { kind: 'automatic' },
    isNumberingChosenByOwner: true,
  })
})

test('Try again, Ask Sonarr again and Change series send the id and the default of the search again', () => {
  const failed = answer(openMapper(7, SEARCH_RESULT, 101), NO_ANSWER)
  const retried = startPreview(failed, 101)
  expect(getRequest(retried)).toEqual({ seriesId: 101, ...SEASON_TWO_OF_THE_SEARCH })

  const loaded = answer(retried, { answer: SEARCHED_SEASON_PREVIEW })
  const withKeptPreview = { ...SEASON_TWO_OF_THE_SEARCH, infoHash: KEPT_INFO_HASH }
  expect(getRequest(startPreviewOverRows(loaded, ASK_SONARR_AGAIN))).toEqual({ seriesId: 101, ...withKeptPreview })
  expect(getRequest(startPreview(openSeriesPicker(loaded), 202))).toEqual({ seriesId: 202, ...withKeptPreview })

  // The owner picked 'Season 1', and that preview did not load. The rows are still those of the default.
  const failedPick = answer(setNumbering(loaded, SEASON_ONE), NO_ANSWER)
  expect(getRequest(startPreviewOverRows(failedPick, { kind: 'tryAgain' }))).toMatchObject({ numbering: SEASON_ONE })
  expect(getRequest(startPreviewOverRows(failedPick, ASK_SONARR_AGAIN))).toEqual({ seriesId: 101, ...withKeptPreview })
})

const REPLACEMENT_SEARCH_RESULT: MapperInput = { kind: 'searchResult', id: 31, provider: 'rutracker', isMagnet: false, seasonNumber: 2, isReplacement: true }

test('the preview of a replacement asks the service to select the files that have episodes with files', () => {
  const request = getRequest(openMapper(7, REPLACEMENT_SEARCH_RESULT, 101))

  expect(request).toEqual({ seriesId: 101, ...SEASON_TWO_OF_THE_SEARCH, isReplacement: true })
})

test('a release search for the specials gives the preview no default numbering', () => {
  const request = getRequest(openMapper(7, { ...SEARCH_RESULT, seasonNumber: 0 }, 101))

  expect(request).toEqual({ seriesId: 101, input: { kind: 'searchResult', id: 31 } })
})

test('the loading text carries the 90 second note for a search result whose preview goes through a magnet link', () => {
  expect(isMagnetPreview({ ...SEARCH_RESULT, isMagnet: true })).toBe(true)
  expect(isMagnetPreview(SEARCH_RESULT)).toBe(false)
})

test('the small label of the mapper head names the provider of a search result', () => {
  expect(getInputLabel(SEARCH_RESULT)).toBe('rutracker release')
})

test('a preview of a candidate sends the id of the candidate, no link and no numbering', () => {
  const input = getCandidateInput(createCandidate({ id: 12, proposedSeasonNumber: 3 }))

  // The server applies the proposed numbering of the candidate when the request has no numbering.
  expect(getRequest(openMapper(7, input, 101))).toEqual({ seriesId: 101, input: { kind: 'candidate', id: 12 } })
  expect(getInputLabel(input)).toBe('rutracker candidate')
  expect(isMagnetPreview(input)).toBe(false)
})

test('the preview of a candidate that covers a missing episode and is better than a file is a replacement', () => {
  const input = getCandidateInput(createCandidate({ id: 12, coveredCodes: ['S02E04'], isBetterThanFile: true }))

  expect(getRequest(openMapper(7, input, 101))).toEqual({
    seriesId: 101,
    input: { kind: 'candidate', id: 12 },
    isReplacement: true,
  })
})

test('the loading text carries the 90 second note for a candidate whose download link is a magnet link', () => {
  expect(isMagnetPreview(getCandidateInput(createCandidate({ isMagnet: true })))).toBe(true)
})

function getRequestPriority(state: MapperState) {
  return getDownloadRequest(state)!.priority
}

test('the priority of the new source starts at 1 and goes with the request only while Add as a source is on', () => {
  const loaded = openRows()

  expect(getFollowPriority(getRows(loaded))).toEqual({ text: '1', errorText: null })
  expect(getRequestPriority(loaded)).toBe(1)
  const typed = applyActions(loaded, { kind: 'setFollowPriority', text: '23' })
  expect(getRequestPriority(typed)).toBe(23)
  const switchedOff = applyActions(typed, FOLLOW_OFF)
  expect(getFollowPriority(getRows(switchedOff))).toBeNull()
  expect('priority' in getDownloadRequest(switchedOff)!).toBe(false)
  // The value stays while the switch is off.
  const switchedOn = applyActions(switchedOff, { kind: 'setFollow', isFollowOn: true })
  expect(getRequestPriority(switchedOn)).toBe(23)
})

test.each([
  ['an existing source', { ...PREVIEW_ANSWER, sourceId: 4 }],
  ['a series that is not followed', { ...PREVIEW_ANSWER, isSeriesFollowed: false }],
  ['a topic that cannot be followed', { ...PREVIEW_ANSWER, canBeFollowed: false }],
  ['a series that ended', { ...PREVIEW_ANSWER, seriesStatus: 'ended' as const }],
])('%s has no priority field and the request has no priority', (_case, preview) => {
  const loaded = load(preview)

  expect(getFollowPriority(getRows(loaded))).toBeNull()
  expect('priority' in getDownloadRequest(loaded)!).toBe(false)
})

test.each([
  ['an existing source', { ...PREVIEW_ANSWER, sourceId: 4 }],
  ['a topic that cannot be followed', { ...PREVIEW_ANSWER, canBeFollowed: false }],
])('%s has no priority field even when an action turns the follow flag on', (_case, preview) => {
  const forced = applyActions(load(preview), { kind: 'setFollow', isFollowOn: true })

  expect(getFollowPriority(getRows(forced))).toBeNull()
  expect('priority' in getDownloadRequest(forced)!).toBe(false)
})

test.each(['', '1.5', '1e1', '-1', '100'])('the priority %j of the new source stops the download request', (text) => {
  const typed = applyActions(openRows(), { kind: 'setFollowPriority', text })

  expect(getFollowPriority(getRows(typed))!.errorText).toBe('Enter a whole number from 0 to 99.')
  expect(getDownloadRequest(typed)).toBeNull()
})

test('an invalid priority stops nothing while the switch is off', () => {
  const state = applyActions(openRows(), { kind: 'setFollowPriority', text: '100' }, FOLLOW_OFF)

  expect(getDownloadRequest(state)).not.toBeNull()
})

test('the priority of the new source stays over a later preview of the same mapper and adds no undo step', () => {
  const typed = applyActions(openRows(), { kind: 'setFollowPriority', text: '23' })

  expect(hasUnsavedWork(getRows(typed).mapping)).toBe(false)
  const loadedAgain = answer(setNumbering(typed, SEASON_ONE), { answer: SEASON_ONE_CHOSEN_PREVIEW })
  expect(getRequestPriority(loadedAgain)).toBe(23)
})
