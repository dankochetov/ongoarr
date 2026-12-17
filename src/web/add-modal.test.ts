import { expect, test } from 'bun:test'
import {
  createAddSearchRowStore,
  applyAddResult,
  applyLookupResult,
  applyMovieAddResult,
  chooseMovie,
  canGoToSearchNow,
  asksAboutNyaa,
  chooseSeries,
  endPreview,
  getNyaaPriorityError,
  getAddLabel,
  goBack,
  getLookupFailureTitle,
  goToSearchNow,
  openAddModal,
  pickSeason,
  sendAdd,
  setFollowed,
  setNyaaEnabled,
  setNyaaPriorityText,
  sendMovieAdd,
  setKinds,
  setTerm,
  startAdd,
  startLookup,
  startPreview,
  toggleSeason,
} from './add-modal'
import type { AddMovie, AddSeries } from './add-modal'
import { createLookupMovie, createLookupSeries } from './stories/state-fixture'

const NEW_SERIES = createLookupSeries({ seasonNumbers: [1, 2, 3] })

const OPEN = openAddModal(null)

test('a new series starts with every season checked', () => {
  const state = chooseSeries(OPEN, NEW_SERIES)

  expect(state.step).toBe('seasons')
  expect(state.monitoredSeasons).toEqual([1, 2, 3])
})

test('a series with one season skips the steps 2 and 3', () => {
  const state = chooseSeries(OPEN, createLookupSeries({ seasonNumbers: [1] }))

  expect(state.step).toBe('search')
  expect(state.monitoredSeasons).toEqual([1])
  expect(state.searchSeason).toBe(1)
})

test('a series with one season shows "Add and search", and a series without a season shows "Add"', () => {
  const oneSeason = chooseSeries(OPEN, createLookupSeries({ seasonNumbers: [1] }))
  const noSeason = chooseSeries(OPEN, createLookupSeries({ seasonNumbers: [] }))

  expect(getAddLabel(oneSeason.searchSeason)).toBe('Add and search')
  expect(noSeason.step).toBe('search')
  expect(getAddLabel(noSeason.searchSeason)).toBe('Add')
  expect(applyAddResult(startAdd(noSeason), { answer: { seriesId: 303 } }, true).isOpen).toBe(false)
})

test('a series with no checked season cannot go to step 3', () => {
  expect(canGoToSearchNow(chooseSeries(OPEN, NEW_SERIES))).toBe(true)
  expect(canGoToSearchNow({ ...chooseSeries(OPEN, NEW_SERIES), monitoredSeasons: [] })).toBe(false)
})

test('a canceled preview shows step 4 again, and a started download closes the modal', () => {
  const searching = applyAddResult(
    startAdd(goToSearchNow(chooseSeries(OPEN, NEW_SERIES))),
    { answer: { seriesId: 303 } },
    true,
  )
  const previewing = startPreview(searching)

  const canceled = endPreview(previewing, false)
  expect(canceled).toMatchObject({ isOpen: true, isPreviewing: false, step: 'releases' })
  expect(canceled.search).toBe(searching.search)

  expect(endPreview(previewing, true)).toMatchObject({ isOpen: false, isPreviewing: false })
  expect(endPreview(searching, true)).toBe(searching)
})

test('the Follow switch starts on for a continuing series and off for an ended series', () => {
  expect(chooseSeries(OPEN, NEW_SERIES).isFollowed).toBe(true)
  expect(chooseSeries(OPEN, createLookupSeries({ status: 'upcoming' })).isFollowed).toBe(true)
  expect(chooseSeries(OPEN, createLookupSeries({ status: 'ended' })).isFollowed).toBe(false)
})

test('the season to search is the first checked season and stays when it is still checked', () => {
  const unchecked = toggleSeason(chooseSeries(OPEN, NEW_SERIES), 1)
  expect(unchecked.monitoredSeasons).toEqual([2, 3])
  expect(goToSearchNow(unchecked).searchSeason).toBe(2)

  const last = pickSeason(goToSearchNow(unchecked), 3)
  expect(goToSearchNow(toggleSeason(last, 1)).searchSeason).toBe(3)
  expect(toggleSeason(unchecked, 1).monitoredSeasons).toEqual([1, 2, 3])
})

test('the answer of an older lookup is dropped', () => {
  const first = startLookup(setTerm(OPEN, 'Moonlit'))
  const second = startLookup(first)
  const answer = { series: { results: [NEW_SERIES] } }

  expect(applyLookupResult(second, first.lookupNumber, { answer })).toBe(second)
  expect(applyLookupResult(second, second.lookupNumber, { answer }).results).toEqual([NEW_SERIES])
})

test('a failed series lookup shows its error text', () => {
  const loading = startLookup(OPEN)
  const errorText = 'Sonarr answered 503 to series/lookup: '

  const state = applyLookupResult(loading, loading.lookupNumber, { answer: { series: { errorText } } })

  expect(state.lookupStatus).toBe('failed')
  expect(state.lookupFailures).toEqual([{ library: 'Sonarr', errorText }])
})

test('a failed lookup request names no library, also when only movies were searched', () => {
  const loading = startLookup(setKinds(OPEN, { isSeriesOn: false, areMoviesOn: true }))
  const errorText = 'The service did not answer. Check that it runs, then try again.'

  const state = applyLookupResult(loading, loading.lookupNumber, { errorText })

  expect(state.lookupStatus).toBe('failed')
  expect(getLookupFailureTitle(state.lookupFailures)).toBe('The search failed')
})

test('a failed add keeps the modal open at its step with the error', () => {
  const adding = startAdd(goToSearchNow(chooseSeries(OPEN, NEW_SERIES)))

  const state = applyAddResult(adding, { errorText: 'SONARR_ROOT_FOLDER is empty.' }, true)

  expect(state.isOpen).toBe(true)
  expect(state.step).toBe('searchNow')
  expect(state.isAdding).toBe(false)
  expect(state.addError).toBe('SONARR_ROOT_FOLDER is empty.')
})

test('an add with a search goes to the release search of the season, and an add without a search closes', () => {
  const adding = startAdd(goToSearchNow(chooseSeries(OPEN, NEW_SERIES)))

  const searching = applyAddResult(adding, { answer: { seriesId: 303 } }, true)
  expect(searching.step).toBe('releases')
  expect(searching.search).toMatchObject({ target: { seriesId: 303, seasonNumber: 1 }, status: 'loading' })

  expect(applyAddResult(adding, { answer: { seriesId: 303 } }, false).isOpen).toBe(false)
})

test('a new series is added with its checked seasons and the Follow switch', async () => {
  const calls: unknown[] = []
  const addSeries: AddSeries = (json) => {
    calls.push(json)
    return Promise.resolve({ answer: { seriesId: 303 } })
  }

  const result = await sendAdd(chooseSeries(OPEN, NEW_SERIES), addSeries)

  expect(result).toEqual({ answer: { seriesId: 303 } })
  expect(calls).toEqual([{ tvdbId: 81189, monitoredSeasons: [1, 2, 3], isFollowed: true }])
})

test.each([
  ['tba', true],
  ['announced', true],
  ['inCinemas', true],
  ['released', false],
])('the Follow switch of a movie with the Radarr status %p starts %p', (status, isFollowed) => {
  expect(chooseMovie(OPEN, createLookupMovie({ status })).isFollowed).toBe(isFollowed)
})

test('a chosen movie skips the steps 2 and 3, and its add goes to the release search of the movie', async () => {
  const chosen = chooseMovie(chooseSeries(OPEN, NEW_SERIES), createLookupMovie())
  const calls: unknown[] = []
  const addMovie: AddMovie = (json) => {
    calls.push(json)
    return Promise.resolve({ answer: { movieId: 707 } })
  }

  const result = await sendMovieAdd(chosen, addMovie)
  const searching = applyMovieAddResult(startAdd(chosen), result)

  expect(chosen).toMatchObject({ step: 'search', chosen: null, chosenMovie: { tmdbId: 9001 } })
  expect(calls).toEqual([{ tmdbId: 9001, isFollowed: true }])
  expect(searching.step).toBe('releases')
  expect(searching.search).toMatchObject({ target: { movieId: 707 }, status: 'loading' })
})

test('a failed movie add keeps the modal open at step 1 with the error', () => {
  const adding = startAdd(chooseMovie(OPEN, createLookupMovie()))

  const state = applyMovieAddResult(adding, { errorText: 'RADARR_ROOT_FOLDER is empty.' })

  expect(state).toMatchObject({ isOpen: true, step: 'search', isAdding: false, addError: 'RADARR_ROOT_FOLDER is empty.' })
})

test('a failed movie lookup keeps the series results and names the failure', () => {
  const loading = startLookup(OPEN)
  const errorText = 'Radarr answered 503 to movie/lookup: '
  const answer = { series: { results: [NEW_SERIES] }, movies: { errorText } }

  const state = applyLookupResult(loading, loading.lookupNumber, { answer })

  expect(state).toMatchObject({ lookupStatus: 'done', results: [NEW_SERIES], movieResults: [] })
  expect(state.lookupFailures).toEqual([{ library: 'Radarr', errorText }])
})

test('the lookup gives the movie results next to the series results', () => {
  const loading = startLookup(OPEN)
  const movie = createLookupMovie()

  const state = applyLookupResult(loading, loading.lookupNumber, {
    answer: { series: { results: [NEW_SERIES] }, movies: { results: [movie] } },
  })

  expect(state).toMatchObject({ lookupStatus: 'done', results: [NEW_SERIES], movieResults: [movie], lookupFailures: [] })
})

function createRecordedRowStore() {
  const stored: [number, boolean][] = []
  const rows = createAddSearchRowStore((searchNumber, isFromAddSearch) => stored.push([searchNumber, isFromAddSearch]))
  return { rows, stored }
}

test('a close with Follow on before the server starts the add search stores the rows when the number comes', () => {
  const { rows, stored } = createRecordedRowStore()
  rows.start(3)

  rows.close(true)
  rows.forget()
  expect(stored).toEqual([])
  rows.setServerNumber(3, 9)

  expect(stored).toEqual([[9, true]])
})

test('a close with Follow off stores no rows, also when the number comes after the close', () => {
  const { rows, stored } = createRecordedRowStore()
  rows.start(3)
  rows.close(false)
  rows.setServerNumber(3, 9)
  rows.start(4)
  rows.setServerNumber(4, 10)
  rows.close(false)

  expect(stored).toEqual([])
})

test('the number of an older add search is dropped, and a download before the close stores no rows', () => {
  const { rows, stored } = createRecordedRowStore()
  rows.start(3)
  rows.start(4)
  rows.setServerNumber(3, 9)
  rows.close(true)
  rows.setServerNumber(4, 10)
  rows.start(5)
  rows.setServerNumber(5, 11)
  rows.forget()
  rows.close(true)

  expect(stored).toEqual([[10, true]])
})

const ANIME = createLookupSeries({ seasonNumbers: [1], isAnime: true })

function getRequests(state: ReturnType<typeof openAddModal>) {
  const calls: unknown[] = []
  const addSeries: AddSeries = (json) => {
    calls.push(json)
    return Promise.resolve({ answer: { seriesId: 303 } })
  }
  return { calls, send: () => sendAdd(state, addSeries) }
}

test('a followed anime starts with the nyaa switch on and the nyaa priority 0, and the add request sends both', async () => {
  const state = chooseSeries(OPEN, ANIME)
  const { calls, send } = getRequests(state)

  await send()

  expect(asksAboutNyaa(state)).toBe(true)
  expect(state.isNyaaEnabled).toBe(true)
  expect(state.nyaaPriorityText).toBe('0')
  expect(calls).toEqual([{ tvdbId: 81189, monitoredSeasons: [1], isFollowed: true, nyaaPriority: 0, isNyaaEnabled: true }])
})

test('the nyaa priority can be set while the nyaa switch is off, and the request sends both values', async () => {
  const state = setNyaaPriorityText(setNyaaEnabled(chooseSeries(OPEN, ANIME), false), '12')
  const { calls, send } = getRequests(state)

  await send()

  expect(calls).toEqual([{ tvdbId: 81189, monitoredSeasons: [1], isFollowed: true, nyaaPriority: 12, isNyaaEnabled: false }])
})

test('the add request sends no nyaa value with Follow off, for a series that is no anime, and for a movie', async () => {
  const followOff = setFollowed(chooseSeries(OPEN, ANIME), false)
  const noAnime = chooseSeries(OPEN, createLookupSeries({ seasonNumbers: [1], isAnime: false }))
  const requests = [getRequests(followOff), getRequests(noAnime)]

  for (const { send } of requests) await send()

  expect(asksAboutNyaa(followOff)).toBe(false)
  expect(asksAboutNyaa(noAnime)).toBe(false)
  expect(requests[0]!.calls).toEqual([{ tvdbId: 81189, monitoredSeasons: [1], isFollowed: false }])
  expect(requests[1]!.calls).toEqual([{ tvdbId: 81189, monitoredSeasons: [1], isFollowed: true }])
  const movieCalls: unknown[] = []
  const addMovie: AddMovie = (json) => {
    movieCalls.push(json)
    return Promise.resolve({ answer: { movieId: 707 } })
  }
  await sendMovieAdd(chooseMovie(OPEN, createLookupMovie()), addMovie)
  expect(Object.keys(movieCalls[0] as object)).toEqual(['tmdbId', 'isFollowed'])
})

test.each(['', '1.5', '1e1', '-1', '100'])('the nyaa priority %j stops the add and sends nothing', async (text) => {
  const state = setNyaaPriorityText(chooseSeries(OPEN, ANIME), text)
  const { calls, send } = getRequests(state)

  const result = await send()

  expect(getNyaaPriorityError(state)).toBe('Enter a whole number from 0 to 99.')
  expect(result).toEqual({ errorText: 'Enter a whole number from 0 to 99.' })
  expect(calls).toEqual([])
})

test('an invalid nyaa priority of a hidden field stops nothing', async () => {
  const state = setFollowed(setNyaaPriorityText(chooseSeries(OPEN, ANIME), '100'), false)
  const { calls, send } = getRequests(state)

  await send()

  expect(getNyaaPriorityError(state)).toBeNull()
  expect(calls).toHaveLength(1)
})

test('the nyaa values stay over a step to the next season step and back, and another series gets the defaults', () => {
  const seasons = createLookupSeries({ seasonNumbers: [1, 2], isAnime: true })
  const edited = setNyaaPriorityText(setNyaaEnabled(chooseSeries(OPEN, seasons), false), '7')

  const there = goToSearchNow(edited)
  const back = goBack(there)

  expect(back.isNyaaEnabled).toBe(false)
  expect(back.nyaaPriorityText).toBe('7')
  const other = chooseSeries(goBack(back), createLookupSeries({ tvdbId: 5, seasonNumbers: [1], isAnime: true }))
  expect(other.isNyaaEnabled).toBe(true)
  expect(other.nyaaPriorityText).toBe('0')
})

test.each(['', '1.5', '1e1', '-1', '100'])('the nyaa priority %j keeps the seasons step on its step', (text) => {
  const state = setNyaaPriorityText(chooseSeries(OPEN, createLookupSeries({ seasonNumbers: [1, 2], isAnime: true })), text)

  expect(state.step).toBe('seasons')
  expect(goToSearchNow(state)).toBe(state)
})

test('the seasons step goes on when the nyaa fields do not apply or the priority is valid', () => {
  const seasons = { seasonNumbers: [1, 2] }
  const invalid = (series: ReturnType<typeof createLookupSeries>) => setNyaaPriorityText(chooseSeries(OPEN, series), '100')
  const followOff = setFollowed(invalid(createLookupSeries({ ...seasons, isAnime: true })), false)
  const noAnime = invalid(createLookupSeries({ ...seasons, isAnime: false }))
  const valid = setNyaaPriorityText(invalid(createLookupSeries({ ...seasons, isAnime: true })), '99')

  expect([followOff, noAnime, valid].map((state) => goToSearchNow(state).step)).toEqual(['searchNow', 'searchNow', 'searchNow'])
})

test('an invalid nyaa priority does not stop a step back', () => {
  const state = setNyaaPriorityText(chooseSeries(OPEN, createLookupSeries({ seasonNumbers: [1, 2], isAnime: true })), '')

  expect(goBack(state).step).toBe('search')
})
