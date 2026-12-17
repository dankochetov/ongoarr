import { expect, test } from 'bun:test'
import type { EpisodeStatus, Job, StateAnswer } from './api'
import {
  addCellKeys,
  addShownSourceIds,
  getImportedCellKeys,
  getJobToasts,
  isNewSource,
  removeCellKey,
} from './answer-changes'
import {
  FAILED_IN_DOWNLOAD,
  STATE_ANSWER,
  createFollowedSeries,
  createJob,
  createSource,
  createStripEpisode,
} from './stories/state-fixture'

function createAnswerWithJobs(...jobs: Job[]): StateAnswer {
  return { ...STATE_ANSWER, jobs }
}

const DOWNLOADING = createJob({ id: 5, state: 'downloading', codes: ['S01E06'], progress: 0.42 })
const IMPORTED = createJob({ id: 5, state: 'imported', codes: ['S01E06'], message: 'Imported S01E06.' })

test('a job that changed from downloading to imported gives a toast in the good tone', () => {
  const toasts = getJobToasts(createAnswerWithJobs(DOWNLOADING), createAnswerWithJobs(IMPORTED))

  expect(toasts).toEqual([{ message: 'Moonlit Harbor: Imported S01E06.', tone: 'good', icon: 'check' }])
})

test('the first applied answer gives no toast', () => {
  expect(getJobToasts(null, createAnswerWithJobs(IMPORTED))).toEqual([])
})

test.each([
  ['was imported in the earlier answer already', IMPORTED, IMPORTED],
  ['still downloads', DOWNLOADING, DOWNLOADING],
  ['failed in the earlier answer', { ...IMPORTED, state: 'failed' as const }, IMPORTED],
])('a job that %s gives no toast', (_description, earlierJob, appliedJob) => {
  expect(getJobToasts(createAnswerWithJobs(earlierJob), createAnswerWithJobs(appliedJob))).toEqual([])
})

test('an imported job that the earlier answer did not hold gives no toast', () => {
  expect(getJobToasts(createAnswerWithJobs(), createAnswerWithJobs(IMPORTED))).toEqual([])
})

const SAME_JOB_FAILED_IN_IMPORT = {
  ...FAILED_IN_DOWNLOAD,
  failedStep: 'import' as const,
  message: 'Sonarr imported nothing.',
}

test('a job that changed from downloading to failed gives a toast in the bad tone with the series and the step', () => {
  const toastOfDownload = getJobToasts(createAnswerWithJobs(DOWNLOADING), createAnswerWithJobs(FAILED_IN_DOWNLOAD))
  const failedInImport = createAnswerWithJobs(SAME_JOB_FAILED_IN_IMPORT)
  const toastOfImport = getJobToasts(createAnswerWithJobs(DOWNLOADING), failedInImport)

  expect(toastOfDownload).toEqual([{ message: 'Moonlit Harbor: the download failed.', tone: 'bad', icon: 'alert' }])
  expect(toastOfImport).toEqual([{ message: 'Moonlit Harbor: the import failed.', tone: 'bad', icon: 'alert' }])
})

test('a job that fails again after a retry gives a toast again', () => {
  const firstFailure = createAnswerWithJobs(FAILED_IN_DOWNLOAD)
  const afterTheRetry = createAnswerWithJobs({ ...DOWNLOADING, progress: null })
  const secondFailure = createAnswerWithJobs({ ...FAILED_IN_DOWNLOAD, updatedAt: '2026-10-13T09:00:00.000Z' })

  expect(getJobToasts(firstFailure, afterTheRetry)).toEqual([])
  expect(getJobToasts(afterTheRetry, secondFailure)).toHaveLength(1)
})

test('a job that fails and needs no attention gives a toast too', () => {
  const failed = { ...SAME_JOB_FAILED_IN_IMPORT, needsAttention: false }

  expect(getJobToasts(createAnswerWithJobs(DOWNLOADING), createAnswerWithJobs(failed))).toHaveLength(1)
})

test.each([
  ['failed in the earlier answer already', FAILED_IN_DOWNLOAD],
  ['was imported in the earlier answer', IMPORTED],
])('a failed job that %s gives no toast', (_description, earlierJob) => {
  expect(getJobToasts(createAnswerWithJobs(earlierJob), createAnswerWithJobs(FAILED_IN_DOWNLOAD))).toEqual([])
})

test('a failed job that the earlier answer did not hold gives no toast', () => {
  expect(getJobToasts(createAnswerWithJobs(), createAnswerWithJobs(FAILED_IN_DOWNLOAD))).toEqual([])
})

test('the first applied answer gives no toast for a failed job', () => {
  expect(getJobToasts(null, createAnswerWithJobs(FAILED_IN_DOWNLOAD))).toEqual([])
})

test('the toast of a failed job whose series Sonarr no longer has says "Unknown series"', () => {
  const applied = createAnswerWithJobs({ ...FAILED_IN_DOWNLOAD, seriesTitle: null })

  expect(getJobToasts(createAnswerWithJobs(DOWNLOADING), applied)[0]!.message).toBe(
    'Unknown series: the download failed.',
  )
})

test('an imported job and a failed job between the same two answers each give a toast', () => {
  const otherJob = { id: 6, seriesTitle: 'Paper Lanterns' }
  const earlier = createAnswerWithJobs({ ...DOWNLOADING, ...otherJob }, DOWNLOADING)
  const applied = createAnswerWithJobs({ ...SAME_JOB_FAILED_IN_IMPORT, ...otherJob }, IMPORTED)

  expect(getJobToasts(earlier, applied).map((toast) => [toast.tone, toast.message])).toEqual([
    ['bad', 'Paper Lanterns: the import failed.'],
    ['good', 'Moonlit Harbor: Imported S01E06.'],
  ])
})

test('each job that was imported between two answers gives its own toast', () => {
  const otherJob = { id: 6, seriesTitle: 'Paper Lanterns' }
  const earlier = createAnswerWithJobs({ ...DOWNLOADING, ...otherJob }, DOWNLOADING)
  const applied = createAnswerWithJobs({ ...IMPORTED, ...otherJob, message: 'Imported S02E03.' }, IMPORTED)

  expect(getJobToasts(earlier, applied).map((toast) => toast.message)).toEqual([
    'Paper Lanterns: Imported S02E03.',
    'Moonlit Harbor: Imported S01E06.',
  ])
})

test('the toast of a job whose series Sonarr no longer has says "Unknown series"', () => {
  const applied = createAnswerWithJobs({ ...IMPORTED, seriesTitle: null })

  expect(getJobToasts(createAnswerWithJobs(DOWNLOADING), applied)[0]!.message).toBe(
    'Unknown series: Imported S01E06.',
  )
})

test('the toast of an imported job without a message says "Imported."', () => {
  const applied = createAnswerWithJobs({ ...IMPORTED, message: null })

  expect(getJobToasts(createAnswerWithJobs(DOWNLOADING), applied)[0]!.message).toBe('Moonlit Harbor: Imported.')
})

/** An answer with one followed series that has one strip. The episodes 1, 2, 3 and so on get the statuses. */
function createAnswerWithStrip(seriesId: number, seasonNumber: number, statuses: EpisodeStatus[]): StateAnswer {
  const episodes = statuses.map((status, index) => createStripEpisode(index + 1, status, null))
  return { ...STATE_ANSWER, followedSeries: [createFollowedSeries({ seriesId, strips: [{ seasonNumber, episodes }] })] }
}

test('each cell whose status changed to "In Sonarr" between two answers is named by its series and its code', () => {
  const earlier = createAnswerWithStrip(101, 1, ['have', 'downloading', 'missing', 'upcoming', 'unmonitored'])
  const applied = createAnswerWithStrip(101, 1, ['have', 'have', 'have', 'have', 'have'])

  expect(getImportedCellKeys(earlier, applied)).toEqual(
    new Set(['101:S01E02', '101:S01E03', '101:S01E04', '101:S01E05']),
  )
})

test('the first applied answer names no cell', () => {
  expect(getImportedCellKeys(null, createAnswerWithStrip(101, 1, ['have', 'have']))).toEqual(new Set())
})

test('a cell whose status changed to another status than "In Sonarr" is not named', () => {
  const earlier = createAnswerWithStrip(101, 1, ['missing', 'upcoming', 'have'])
  const applied = createAnswerWithStrip(101, 1, ['downloading', 'missing', 'missing'])

  expect(getImportedCellKeys(earlier, applied)).toEqual(new Set())
})

test('a cell that the earlier answer did not hold is not named', () => {
  const earlier = createAnswerWithStrip(101, 1, ['missing'])
  const applied = createAnswerWithStrip(101, 1, ['have', 'have'])

  expect(getImportedCellKeys(earlier, applied)).toEqual(new Set(['101:S01E01']))
  expect(getImportedCellKeys({ ...STATE_ANSWER, followedSeries: [] }, applied)).toEqual(new Set())
})

test('cells with the same code in two series and a special are told apart', () => {
  const [moonlitHarbor] = createAnswerWithStrip(101, 1, ['downloading']).followedSeries
  const [paperLanterns] = createAnswerWithStrip(202, 1, ['missing']).followedSeries
  const [specials] = createAnswerWithStrip(303, 0, ['missing']).followedSeries
  const earlier = { ...STATE_ANSWER, followedSeries: [moonlitHarbor!, paperLanterns!, specials!] }
  const [importedHarbor] = createAnswerWithStrip(101, 1, ['have']).followedSeries
  const [importedSpecials] = createAnswerWithStrip(303, 0, ['have']).followedSeries
  const applied = { ...STATE_ANSWER, followedSeries: [importedHarbor!, paperLanterns!, importedSpecials!] }

  expect(getImportedCellKeys(earlier, applied)).toEqual(new Set(['101:S01E01', '303:S00E01']))
})

test('the key of a cell stays over an answer that changes no status, and it leaves when the landing ends', () => {
  const earlier = createAnswerWithStrip(101, 1, ['missing'])
  const applied = createAnswerWithStrip(101, 1, ['have'])

  const keysAfterTheImport = addCellKeys(new Set(), getImportedCellKeys(earlier, applied))
  const keysAfterTheNextAnswer = addCellKeys(keysAfterTheImport, getImportedCellKeys(applied, applied))

  expect(keysAfterTheNextAnswer).toEqual(new Set(['101:S01E01']))
  expect(removeCellKey(keysAfterTheNextAnswer, '101:S01E01')).toEqual(new Set())
})

test('an answer with an imported cell keeps the keys of the cells that still land', () => {
  expect(addCellKeys(new Set(['101:S01E06']), new Set(['202:S02E02']))).toEqual(
    new Set(['101:S01E06', '202:S02E02']),
  )
})

test('an answer without an imported cell gives the same set of keys, so that the page is not drawn again', () => {
  const cellKeys = new Set(['101:S01E06'])

  expect(addCellKeys(cellKeys, new Set())).toBe(cellKeys)
})

test('the end of a landing removes only the key of its cell', () => {
  expect(removeCellKey(new Set(['101:S01E06', '202:S02E02']), '101:S01E06')).toEqual(new Set(['202:S02E02']))
})

function createAnswerWithSources(sourceIdsBySeries: number[][]): StateAnswer {
  const followedSeries = sourceIdsBySeries.map((ids, index) =>
    createFollowedSeries({ seriesId: 101 + index, sources: ids.map((id) => createSource({ id })) }),
  )
  return { ...STATE_ANSWER, followedSeries }
}

test('the rows of the first answer do not enter, and the source of a later answer enters one time', () => {
  const first = createAnswerWithSources([[1, 2]])
  const later = createAnswerWithSources([[1, 2, 3]])

  expect(isNewSource(null, 1)).toBe(false)
  const afterFirst = addShownSourceIds(null, first)
  expect([1, 2, 3].map((id) => isNewSource(afterFirst, id))).toEqual([false, false, true])
  const afterLater = addShownSourceIds(afterFirst, later)
  expect(isNewSource(afterLater, 3)).toBe(false)
})

test('the rows of a card that appears in a later answer enter', () => {
  const afterFirst = addShownSourceIds(null, createAnswerWithSources([[1]]))

  expect([7, 8].map((id) => isNewSource(afterFirst, id))).toEqual([true, true])
  expect(isNewSource(addShownSourceIds(afterFirst, createAnswerWithSources([[1], [7, 8]])), 8)).toBe(false)
})

test('an answer without a new source keeps the same set, and a removed source stays shown', () => {
  const shown = addShownSourceIds(null, createAnswerWithSources([[1, 2]]))

  expect(addShownSourceIds(shown, createAnswerWithSources([[1, 2]]))).toBe(shown)
  expect(addShownSourceIds(shown, createAnswerWithSources([[1]]))).toBe(shown)
})

test('a change of the watched state gives no landing animation, no toast and no new source', () => {
  const episode = createStripEpisode(1, 'have', null)
  const answerWith = (isWatched: boolean) =>
    ({
      ...STATE_ANSWER,
      followedSeries: [
        createFollowedSeries({
          strips: [{ seasonNumber: 1, episodes: [{ ...episode, isWatched }] }],
        }),
      ],
    }) satisfies StateAnswer
  const [unwatched, watched] = [answerWith(false), answerWith(true)]

  expect(getImportedCellKeys(unwatched, watched).size).toBe(0)
  expect(getImportedCellKeys(watched, unwatched).size).toBe(0)
  expect(getJobToasts(unwatched, watched)).toEqual([])
  const shown = addShownSourceIds(null, unwatched)
  expect(addShownSourceIds(shown, watched)).toBe(shown)
})
