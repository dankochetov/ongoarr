import { expect, test } from 'bun:test'
import { findSeriesOfTopic } from './palette'
import {
  addRemoval,
  applyRemovalResult,
  applyUndo,
  buildMovieUnfollowToast,
  buildRemovalToast,
  getHiddenItems,
  getRemovalsBeforeUnfollow,
  getRemovalsToSend,
  getAnswerWithoutHiddenItems,
} from './removals'
import type { Removal, RemovalTarget } from './removals'
import { applyJump, getFilterCounts, sortByState } from './series-states'
import { STATE_ANSWER, createFollowedMovie, createFollowedSeries, createSource } from './stories/state-fixture'
import { getToastTime } from './toasts'

// The fixture has the series 101 with the source 1, the series 202 with the sources 2 and 3,
// and the series 909 with the source 4.
const SOURCE_TWO: RemovalTarget = { kind: 'source', sourceId: 2, seriesId: 202 }
const SOURCE_THREE: RemovalTarget = { kind: 'source', sourceId: 3, seriesId: 202 }
const SOURCE_FOUR: RemovalTarget = { kind: 'source', sourceId: 4, seriesId: 909 }
const SERIES_202: RemovalTarget = { kind: 'series', seriesId: 202 }

const PAPER_LANTERNS = STATE_ANSWER.followedSeries[1]!
const NYAA_SOURCE = createSource({ id: 6, siteName: 'nyaa', label: 'nyaa' })
/** The series 202 has the sources 2 and 3 of the site rutracker and the source 6 of the site nyaa. */
const ANSWER_WITH_THREE_SOURCES = {
  ...STATE_ANSWER,
  followedSeries: [{ ...PAPER_LANTERNS, sources: [...PAPER_LANTERNS.sources, NYAA_SOURCE] }],
}

function createRemoval(target: RemovalTarget, toastId: number, fields: Partial<Removal> = {}): Removal {
  return { target, toastId, isSent: false, lastStateRequestNumber: null, ...fields }
}

/** The ids of the sources that the page shows for each followed series, with the given removals. */
function getShownSources(removals: readonly Removal[], answerNumber = 1): [number, number[]][] {
  const { followedSeries } = getAnswerWithoutHiddenItems(STATE_ANSWER, getHiddenItems(removals, answerNumber))
  return followedSeries.map((series) => [series.seriesId, series.sources.map((source) => source.id)])
}

// The texts of a toast do not depend on its two callbacks.
function ignoreCall() {}

test('a removed source has no row during the Undo time, and the source below it moves up', () => {
  const shown = getShownSources([createRemoval(SOURCE_TWO, 1)])

  expect(shown).toEqual([
    [101, [1]],
    [202, [3]],
    [909, [4]],
  ])
})

test('two shown sources of one site carry the rank numbers that their rows show', () => {
  const sources = [
    createSource({ id: 6, siteName: 'nyaa', label: 'nyaa' }),
    createSource({ id: 2, siteName: 'rutracker', label: 'rutracker #2' }),
    createSource({ id: 3, siteName: 'rutracker', label: 'rutracker #3' }),
  ]
  const answer = { ...STATE_ANSWER, followedSeries: [createFollowedSeries({ seriesId: 202, sources })] }
  const hiddenItems = getHiddenItems([createRemoval({ kind: 'source', sourceId: 6, seriesId: 202 }, 1)], 1)

  const [series] = getAnswerWithoutHiddenItems(answer, hiddenItems).followedSeries

  expect(series!.sources.map((source) => [source.id, source.label])).toEqual([
    [2, 'rutracker #1'],
    [3, 'rutracker #2'],
  ])
})

test('a followed series that is hidden during an Undo time is gone from the data, and its jobs stay', () => {
  const hiddenItems = getHiddenItems([createRemoval(SERIES_202, 1)], 1)

  const answer = getAnswerWithoutHiddenItems(STATE_ANSWER, hiddenItems)

  expect(answer.followedSeries.map((series) => series.seriesId)).toEqual([101, 909])
  expect(answer.jobs.map((job) => [job.id, job.seriesId])).toEqual([
    [5, 101],
    [4, 202],
    [3, 202],
  ])
})

test('a followed series that is hidden during an Undo time is in no filter count', () => {
  const hiddenItems = getHiddenItems([createRemoval(SERIES_202, 1)], 1)

  const { followedSeries, jobs } = getAnswerWithoutHiddenItems(STATE_ANSWER, hiddenItems)

  // Without the removal the series 202 counts under 'Needs attention', and 'All series' counts 3.
  expect(getFilterCounts(sortByState(followedSeries, jobs))).toEqual({
    all: 2,
    attention: 0,
    downloading: 1,
    waiting: 0,
    upToDate: 1,
  })
})

test('a jump changes the filter to All series when a hidden source gave the card its place under the filter', () => {
  const sources = [createSource({ id: 7, needsMappingCheck: true }), createSource({ id: 8 })]
  const answer = { ...STATE_ANSWER, followedSeries: [createFollowedSeries({ seriesId: 303, sources })], jobs: [] }
  const hiddenItems = getHiddenItems([createRemoval({ kind: 'source', sourceId: 7, seriesId: 303 }, 1)], 1)

  const shown = getAnswerWithoutHiddenItems(answer, hiddenItems)
  const view = applyJump({ filter: 'attention', jump: null }, shown.followedSeries, shown.jobs, 303)

  // With the source 7 the series counts under 'Needs attention', and the filter would stay.
  expect(view).toEqual({ filter: 'all', jump: { seriesId: 303, count: 1 } })
})

test('the topic link of a source that a removal hides finds no followed series', () => {
  const link = 'https://rutracker.example/forum/viewtopic.php?t=7700001'
  const hiddenItems = getHiddenItems([createRemoval(SOURCE_TWO, 1)], 1)

  expect(findSeriesOfTopic(link, STATE_ANSWER.followedSeries)).toBe(202)
  expect(findSeriesOfTopic(link, getAnswerWithoutHiddenItems(STATE_ANSWER, hiddenItems).followedSeries)).toBeNull()
})

test('the toast of a removed source names the source by its label and offers Undo for six seconds', () => {
  const toast = buildRemovalToast(PAPER_LANTERNS, SOURCE_THREE, ignoreCall, ignoreCall)

  expect(toast.message).toBe('Deleted rutracker #2 from Paper Lanterns. Episodes that it downloaded stay.')
  expect(toast.icon).toBe('unfollow')
  expect(toast.action?.label).toBe('Undo')
  expect(getToastTime(toast.tone, toast.action?.label)).toBe(6000)
})

test('the toast of a second removal names the source by the label that fits the sources that the card shows', () => {
  const hiddenItems = getHiddenItems([createRemoval(SOURCE_TWO, 1)], 1)
  // The card shows the source 3 as the only source of the site rutracker, and the source 6.
  const [series] = getAnswerWithoutHiddenItems(ANSWER_WITH_THREE_SOURCES, hiddenItems).followedSeries

  const toast = buildRemovalToast(series!, SOURCE_THREE, ignoreCall, ignoreCall)

  expect(toast.message).toBe('Deleted rutracker from Paper Lanterns. Episodes that it downloaded stay.')
})

test('the toast of an unfollow counts the sources of the series and offers Undo for six seconds', () => {
  const toast = buildRemovalToast(PAPER_LANTERNS, SERIES_202, ignoreCall, ignoreCall)

  expect(toast.message).toBe('Stopped following Paper Lanterns and its 2 sources. Files and torrents stay.')
  expect(toast.icon).toBe('unfollow')
  expect(getToastTime(toast.tone, toast.action?.label)).toBe(6000)
})

test('the toast of an unfollow of a series with one source says "and its source"', () => {
  const series = createFollowedSeries({ seriesId: 101, title: 'Moonlit Harbor', sources: [createSource()] })

  const toast = buildRemovalToast(series, { kind: 'series', seriesId: 101 }, ignoreCall, ignoreCall)

  expect(toast.message).toBe('Stopped following Moonlit Harbor and its source. Files and torrents stay.')
})

test('the toast of an unfollow of a series with no sources names no sources', () => {
  const series = createFollowedSeries({ seriesId: 101, title: 'Moonlit Harbor', sources: [] })

  const toast = buildRemovalToast(series, { kind: 'series', seriesId: 101 }, ignoreCall, ignoreCall)

  expect(toast.message).toBe('Stopped following Moonlit Harbor. Files and torrents stay.')
})

test('the toast of a series that Sonarr no longer has says Unknown series', () => {
  const series = STATE_ANSWER.followedSeries[2]!

  const toast = buildRemovalToast(series, { kind: 'series', seriesId: 909 }, ignoreCall, ignoreCall)

  expect(toast.message).toBe('Stopped following Unknown series and its source. Files and torrents stay.')
})

test('a followed movie that is hidden during an Undo time is gone from the data, and its toast offers Undo', () => {
  const movies = [createFollowedMovie({ movieId: 707 }), createFollowedMovie({ movieId: 808, title: 'Tin Raven' })]
  const hiddenItems = getHiddenItems([createRemoval({ kind: 'movie', movieId: 707 }, 1)], 1)

  const answer = getAnswerWithoutHiddenItems({ ...STATE_ANSWER, followedMovies: movies }, hiddenItems)
  const toast = buildMovieUnfollowToast(movies[0]!, ignoreCall, ignoreCall)

  expect(answer.followedMovies?.map((movie) => movie.movieId)).toEqual([808])
  expect(answer.followedSeries).toEqual(STATE_ANSWER.followedSeries)
  expect(toast.message).toBe('Stopped following Quiet Orbit. The file and the torrent stay.')
  expect(toast.action?.label).toBe('Undo')
})

test('a removal that waits for Undo is sent when its Undo time ends, and its row stays hidden', () => {
  const first = createRemoval(SOURCE_TWO, 1)
  const second = createRemoval(SOURCE_FOUR, 2)

  const result = getRemovalsToSend([first, second], { kind: 'toast', toastId: 1 })

  expect(result.sent).toEqual([{ ...first, isSent: true }])
  // The toast leaves the screen by itself.
  expect(result.closedToastIds).toEqual([])
  expect(result.removals).toEqual([{ ...first, isSent: true }, second])
  expect(getShownSources(result.removals)).toEqual([
    [101, [1]],
    [202, [3]],
    [909, []],
  ])
})

test('every waiting removal is sent at once when the tab hides or the page unloads, and the Undo toasts close', () => {
  const first = createRemoval(SOURCE_TWO, 1)
  const second = createRemoval(SOURCE_FOUR, 2)
  const alreadySent = createRemoval({ kind: 'series', seriesId: 101 }, 3, { isSent: true })

  const result = getRemovalsToSend([first, second, alreadySent], { kind: 'closedTab' })

  expect(result.sent).toEqual([
    { ...first, isSent: true },
    { ...second, isSent: true },
  ])
  expect(result.closedToastIds).toEqual([1, 2])
  expect(result.removals).toEqual([{ ...first, isSent: true }, { ...second, isSent: true }, alreadySent])
})

test('a removal is sent one time only', () => {
  const afterTheUndoTime = getRemovalsToSend([createRemoval(SOURCE_TWO, 1)], { kind: 'toast', toastId: 1 })

  // The toast reports the end of its time and then its exit, and the page ends the Undo time for both reports.
  const afterTheToastLeft = getRemovalsToSend(afterTheUndoTime.removals, { kind: 'toast', toastId: 1 })

  expect(afterTheToastLeft.sent).toEqual([])
  expect(afterTheToastLeft.removals).toEqual(afterTheUndoTime.removals)
})

test('a move sends the waiting source removals of its series first, and their Undo toasts close', () => {
  const waitingOfTheSeries = createRemoval(SOURCE_TWO, 1)
  const waitingOfAnotherSeries = createRemoval(SOURCE_FOUR, 2)

  const result = getRemovalsToSend([waitingOfTheSeries, waitingOfAnotherSeries], { kind: 'move', seriesId: 202 })

  expect(result.sent).toEqual([{ ...waitingOfTheSeries, isSent: true }])
  expect(result.closedToastIds).toEqual([1])
  expect(result.removals).toEqual([{ ...waitingOfTheSeries, isSent: true }, waitingOfAnotherSeries])
})

test('Undo of a source removal sends nothing, and the row is back with the focus on its name button', () => {
  const removal = createRemoval(SOURCE_TWO, 1)

  const result = applyUndo([removal, createRemoval(SOURCE_FOUR, 2)], 1)

  expect(result.restoredSource).toEqual({ sourceId: 2 })
  expect(result.jumpSeriesId).toBeNull()
  expect(getShownSources(result.removals)).toEqual([
    [101, [1]],
    [202, [2, 3]],
    [909, []],
  ])
  expect(getRemovalsToSend(result.removals, { kind: 'toast', toastId: 1 }).sent).toEqual([])
})

test('Undo of an unfollow brings the card back, and the page jumps to it', () => {
  const result = applyUndo([createRemoval(SERIES_202, 1)], 1)

  expect(result.jumpSeriesId).toBe(202)
  expect(result.restoredSource).toBeNull()
  expect(getShownSources(result.removals)).toEqual([
    [101, [1]],
    [202, [2, 3]],
    [909, [4]],
  ])
})

test('Undo changes nothing after the removal was sent', () => {
  const { removals } = getRemovalsToSend([createRemoval(SOURCE_TWO, 1)], { kind: 'closedTab' })

  const result = applyUndo(removals, 1)

  expect(result).toEqual({ removals, restoredSource: null, jumpSeriesId: null })
})

test('an undone unfollow keeps the waiting source removal of its series, which is sent when its time ends', () => {
  const waitingRemoval = createRemoval(SOURCE_TWO, 1)
  const withUnfollow = addRemoval([waitingRemoval], SERIES_202, 2)
  expect(getShownSources(withUnfollow)).toEqual([
    [101, [1]],
    [909, [4]],
  ])

  const afterUndo = applyUndo(withUnfollow, 2)

  expect(afterUndo.removals).toEqual([waitingRemoval])
  expect(getShownSources(afterUndo.removals)).toEqual([
    [101, [1]],
    [202, [3]],
    [909, [4]],
  ])
  expect(getRemovalsToSend(afterUndo.removals, { kind: 'toast', toastId: 1 }).sent).toEqual([
    { ...waitingRemoval, isSent: true },
  ])
})

test('the toast of an unfollow counts a source whose removal waits and not a source whose removal was sent', () => {
  const removals = [createRemoval(SOURCE_TWO, 1)]
  const removalsWithSent = [...removals, createRemoval(SOURCE_THREE, 2, { isSent: true })]
  const getToastText = (list: readonly Removal[]) => {
    const hiddenItems = getHiddenItems(getRemovalsBeforeUnfollow(list, 202), 1)
    const series = getAnswerWithoutHiddenItems(STATE_ANSWER, hiddenItems).followedSeries[1]!
    return buildRemovalToast(series, SERIES_202, ignoreCall, ignoreCall).message
  }

  expect(getToastText(removals)).toBe('Stopped following Paper Lanterns and its 2 sources. Files and torrents stay.')
  expect(getToastText(removalsWithSent)).toBe(
    'Stopped following Paper Lanterns and its source. Files and torrents stay.',
  )
})

test('an unfollow that is sent drops the waiting source removals of its series without a request', () => {
  const sentBefore = createRemoval(SOURCE_TWO, 1, { isSent: true })
  const waitingOfTheSeries = createRemoval(SOURCE_THREE, 2)
  const waitingOfAnotherSeries = createRemoval(SOURCE_FOUR, 3)
  const unfollow = createRemoval(SERIES_202, 4)
  const removals = [sentBefore, waitingOfTheSeries, waitingOfAnotherSeries, unfollow]

  const result = getRemovalsToSend(removals, { kind: 'toast', toastId: 4 })

  expect(result.sent).toEqual([{ ...unfollow, isSent: true }])
  // The toast of the dropped removal closes. The toast of the unfollow leaves the screen by itself.
  expect(result.closedToastIds).toEqual([2])
  expect(result.removals).toEqual([sentBefore, waitingOfAnotherSeries, { ...unfollow, isSent: true }])
})

test('when the tab hides, a waiting source removal of a series whose unfollow also waits gets no request', () => {
  const sourceRemoval = createRemoval(SOURCE_THREE, 1)
  const unfollow = createRemoval(SERIES_202, 2)

  const result = getRemovalsToSend([sourceRemoval, unfollow], { kind: 'closedTab' })

  expect(result.sent).toEqual([{ ...unfollow, isSent: true }])
  expect(result.closedToastIds).toEqual([1, 2])
  expect(result.removals).toEqual([{ ...unfollow, isSent: true }])
})

test('a removal whose request failed brings its row back', () => {
  const waiting = [createRemoval(SOURCE_TWO, 1), createRemoval(SOURCE_FOUR, 2)]
  const { removals } = getRemovalsToSend(waiting, { kind: 'toast', toastId: 1 })

  const afterTheRequest = applyRemovalResult(removals, 1, false, 7)

  expect(afterTheRequest).toEqual([createRemoval(SOURCE_FOUR, 2)])
  expect(getShownSources(afterTheRequest)).toEqual([
    [101, [1]],
    [202, [2, 3]],
    [909, []],
  ])
})

test('after its request a removed item stays hidden until an answer of a later state request is applied', () => {
  const { removals } = getRemovalsToSend([createRemoval(SOURCE_TWO, 1)], { kind: 'closedTab' })
  // The request is still running.
  expect(getHiddenItems(removals, 9).sourceIds).toEqual(new Set([2]))

  // The state request 7 was the newest one that had started when the request of the removal ended.
  const afterTheRequest = applyRemovalResult(removals, 1, true, 7)

  // The answers 6 and 7 can still hold the source, so the page keeps the row hidden under them.
  expect(getHiddenItems(afterTheRequest, 6).sourceIds).toEqual(new Set([2]))
  expect(getHiddenItems(afterTheRequest, 7).sourceIds).toEqual(new Set([2]))
  expect(getHiddenItems(afterTheRequest, 8)).toEqual({ seriesIds: new Set(), sourceIds: new Set(), movieIds: new Set() })
})
