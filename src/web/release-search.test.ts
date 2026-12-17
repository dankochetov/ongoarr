import { expect, test } from 'bun:test'
import type { ReleaseSearchResult } from './api'
import {
  applyOwnerTitles,
  applyPreviewRelease,
  applySearchResult,
  buildNoSeasonToast,
  closeSearch,
  getReleasePreview,
  getSearchTitle,
  getSeasonToSearch,
  getShownReleases,
  runReleaseSearch,
  runTitleChange,
  showMoreReleases,
  startSearch,
} from './release-search'
import { createFollowedSeries, createMovieRelease, createRelease, createSearchResult, createStrip } from './stories/state-fixture'

const FOUND = createSearchResult({ missingCodes: ['S02E05', 'S02E06'], releases: [createRelease()], recommendedId: 31 })
const FAILED: ReleaseSearchResult = { errorText: 'Sonarr did not answer within 300 seconds.' }

test('a search opens the sheet for one series and one season in the loading state', () => {
  expect(startSearch(null, { seriesId: 101, seasonNumber: 2 })).toMatchObject({
    isOpen: true,
    target: { seriesId: 101, seasonNumber: 2 },
    status: 'loading',
    providers: [],
    missingCodes: [],
    releases: [],
    recommendedId: null,
    errorText: null,
  })
})

test('the answer of the search shows the missing codes and the releases', () => {
  const search = startSearch(null, { seriesId: 101, seasonNumber: 2 })

  expect(applySearchResult(search, search.requestNumber, FOUND)).toMatchObject({
    isOpen: true,
    status: 'done',
    providers: [{ provider: 'rutracker', state: 'done', count: 1 }],
    missingCodes: ['S02E05', 'S02E06'],
    releases: [createRelease()],
    recommendedId: 31,
    errorText: null,
  })
})

test('while a provider reads, the search shows the provider statuses and no release', () => {
  const search = startSearch(null, { seriesId: 101, seasonNumber: 2 })
  const providers = [
    { provider: 'rutracker', state: 'done', count: 4 },
    { provider: 'kinozal', state: 'reading' },
  ] as const

  const reading = applySearchResult(search, search.requestNumber, { answer: { providers: [...providers], result: null } })

  expect(reading).toMatchObject({ status: 'loading', providers, releases: [] })
})

test('a search in which every provider failed shows the failures as its error', () => {
  const search = startSearch(null, { seriesId: 101, seasonNumber: 2 })
  const result = createSearchResult({ searchTitles: ['Gavan Luny', 'Moonlit Harbor'], ownerTitles: ['Gavan Luny'] }, [
    { provider: 'rutracker', state: 'failed', errorText: 'Jackett did not answer within 180 seconds.' },
    { provider: 'kinozal', state: 'failed', errorText: 'Jackett answered 500 to the search.' },
  ])

  expect(applySearchResult(search, search.requestNumber, result)).toMatchObject({
    status: 'failed',
    errorText: 'rutracker: Jackett did not answer within 180 seconds. kinozal: Jackett answered 500 to the search.',
    searchTitles: ['Gavan Luny', 'Moonlit Harbor'],
    ownerTitles: ['Gavan Luny'],
  })
})

test('a failed search keeps its error text, and Search again starts without it', () => {
  const search = startSearch(null, { seriesId: 101, seasonNumber: 2 })
  const failed = applySearchResult(search, search.requestNumber, FAILED)!
  expect(failed).toMatchObject({ status: 'failed', errorText: 'Sonarr did not answer within 300 seconds.' })

  const again = startSearch(failed, failed.target)
  expect(again).toMatchObject({ target: { seriesId: 101, seasonNumber: 2 }, status: 'loading', errorText: null })
})

test('the answer of an older search is dropped after a new search started', () => {
  const first = startSearch(null, { seriesId: 101, seasonNumber: 2 })
  const second = startSearch(first, { seriesId: 101, seasonNumber: 2 })

  expect(applySearchResult(second, first.requestNumber, FOUND)).toBe(second)
  expect(applySearchResult(second, second.requestNumber, FAILED)).toMatchObject({ status: 'failed' })
})

test('a later answer of the same search does not replace the result that ended it', () => {
  const search = startSearch(null, { seriesId: 101, seasonNumber: 2 })
  const done = applySearchResult(search, search.requestNumber, FOUND)!
  const reading: ReleaseSearchResult = {
    answer: { providers: [{ provider: 'rutracker', state: 'reading' }], result: null },
  }

  expect(applySearchResult(done, search.requestNumber, reading)).toBe(done)
  expect(applySearchResult(done, search.requestNumber, FAILED)).toBe(done)
})

test('Search again raises the request number', () => {
  const first = startSearch(null, { seriesId: 101, seasonNumber: 2 })
  const done = applySearchResult(first, first.requestNumber, FOUND)!

  expect(startSearch(done, { seriesId: 101, seasonNumber: 2 }).requestNumber).toBe(first.requestNumber + 1)
})

test('the first screen shows 20 releases, and Show more adds the others below them in the order of the answer', () => {
  const search = startSearch(null, { seriesId: 101, seasonNumber: 2 })
  const releases = Array.from({ length: 25 }, (_, index) => createRelease({ id: 100 + index }))
  const done = applySearchResult(search, search.requestNumber, createSearchResult({ releases }))!

  const firstIds = getShownReleases(done).map((release) => release.id)
  const allIds = getShownReleases(showMoreReleases(done)).map((release) => release.id)

  expect(firstIds).toEqual(releases.slice(0, 20).map((release) => release.id))
  expect(allIds).toEqual(releases.map((release) => release.id))
})

test('a search with fewer than 20 releases shows all of them', () => {
  const search = startSearch(null, { seriesId: 101, seasonNumber: 2 })
  const done = applySearchResult(search, search.requestNumber, FOUND)!

  expect(getShownReleases(done)).toEqual([createRelease()])
})

test('the answer for a sheet that was closed during the search is dropped', () => {
  const search = startSearch(null, { seriesId: 101, seasonNumber: 2 })
  const closed = closeSearch(search)

  expect(closed).toMatchObject({ isOpen: false, status: 'loading' })
  expect(applySearchResult(closed, search.requestNumber, FOUND)).toBe(closed)
  expect(applySearchResult(null, 1, FOUND)).toBeNull()
})

test('the late answer of a closed sheet does not reach the search that opened the sheet again', () => {
  const first = startSearch(null, { seriesId: 101, seasonNumber: 2 })
  const second = startSearch(closeSearch(first), { seriesId: 202, seasonNumber: 1 })

  expect(applySearchResult(second, first.requestNumber, FOUND)).toBe(second)
  expect(second).toMatchObject({
    isOpen: true,
    target: { seriesId: 202, seasonNumber: 1 },
    status: 'loading',
    releases: [],
  })
})

test('a new search drops the releases of the search before it', () => {
  const first = startSearch(null, { seriesId: 101, seasonNumber: 2 })
  const done = applySearchResult(first, first.requestNumber, FOUND)

  expect(startSearch(done, { seriesId: 101, seasonNumber: 2 })).toMatchObject({
    status: 'loading',
    missingCodes: [],
    releases: [],
  })
})

test('a search result carries its series, and its preview names the id, the provider and the searched season', () => {
  const search = startSearch(null, { seriesId: 101, seasonNumber: 2 })
  const releases = [createRelease(), createRelease({ id: 32, provider: 'kinozal', isMagnet: true })]
  const result = createSearchResult({ missingCodes: ['S02E05'], releases })
  const done = applySearchResult(search, search.requestNumber, result)!

  expect(getReleasePreview(done, 32)).toEqual({
    kind: 'mapper',
    seriesId: 101,
    input: { kind: 'searchResult', id: 32, provider: 'kinozal', isMagnet: true, seasonNumber: 2, isReplacement: false },
  })
  expect(JSON.stringify(getReleasePreview(done, 31))).not.toContain('http')
  expect(getReleasePreview(done, 99)).toBeNull()
})

test('the preview of a result of a search for a season without a missing episode is a replacement', () => {
  const search = startSearch(null, { seriesId: 101, seasonNumber: 2 })
  const done = applySearchResult(search, search.requestNumber, createSearchResult({ missingCodes: [], releases: [createRelease()] }))!

  expect(getReleasePreview(done, 31)).toMatchObject({ input: { seasonNumber: 2, isReplacement: true } })
})

test('a result of a movie search opens the movie preview, and the movie search keeps its file flag', () => {
  const search = startSearch(null, { movieId: 707 })
  const result = createSearchResult({ hasMovieFile: true, releases: [createMovieRelease()] })
  const done = applySearchResult(search, search.requestNumber, result)!

  expect(done.hasMovieFile).toBe(true)
  expect(getReleasePreview(done, 51)).toEqual({ kind: 'movie', movieId: 707, releaseId: 51 })
})

test('Find another release takes the first season with a missing episode', () => {
  const series = createFollowedSeries({
    strips: [createStrip(0, ['have']), createStrip(2, ['have', 'missing']), createStrip(10, ['missing'])],
  })

  expect(getSeasonToSearch(series)).toBe(2)
})

test('Find another release takes the last season of the card when nothing is missing', () => {
  const strips = [createStrip(1, ['have']), createStrip(2, ['downloading', 'upcoming']), createStrip(10, ['have'])]

  expect(getSeasonToSearch(createFollowedSeries({ strips }))).toBe(10)
})

test('a card without a season has no season to search', () => {
  expect(getSeasonToSearch(createFollowedSeries({ strips: [] }))).toBeNull()
})

test('the toast for a card without a season names the series, the reason and the next step', () => {
  expect(buildNoSeasonToast('Moonlit Harbor')).toEqual({
    message:
      'Moonlit Harbor has no season to search, because no episode of its sources is mapped yet. ' +
      'Map an episode of a source, then search again.',
    tone: 'bad',
    icon: 'alert',
  })
  // Sonarr has no title for a series that it no longer has.
  expect(buildNoSeasonToast(null).message).toStartWith('Unknown series has no season to search, because')
})

test('the title of the sheet names the series and the season', () => {
  expect(getSearchTitle('Moonlit Harbor', 2)).toBe('Moonlit Harbor, season 2')
  expect(getSearchTitle('Moonlit Harbor', 0)).toBe('Moonlit Harbor, specials')
  expect(getSearchTitle(null, 1)).toBe('Unknown series, season 1')
})

const READING: ReleaseSearchResult = {
  answer: { providers: [{ provider: 'rutracker', state: 'reading' }], result: null },
}

/**
 * Runs a search on stub requests, because a bun test has no server. The progress requests get the given answers
 * in order. The search stays current until the given count of answers came.
 */
async function runOnStubs(progressAnswers: ReleaseSearchResult[], currentAnswerCount = Infinity) {
  const searchNumbers: number[] = []
  const results: ReleaseSearchResult[] = []
  const events: string[] = []
  let pauseCount = 0
  await runReleaseSearch(
    { seriesId: 101, seasonNumber: 2, isFresh: false },
    (result) => {
      results.push(result)
      events.push('answer')
    },
    (searchNumber) => events.push(`started ${searchNumber}`),
    () => results.length < currentAnswerCount,
    {
      sendSearch: async () => ({ answer: { searchNumber: 7 } }),
      sendProgress: async (searchNumber) => {
        searchNumbers.push(searchNumber)
        return progressAnswers[searchNumbers.length - 1]!
      },
      pause: async () => {
        pauseCount += 1
      },
    },
  )
  return { searchNumbers, results, events, pauseCount }
}

test('a running search asks for its progress with a pause between requests until the result comes', async () => {
  const { searchNumbers, results, pauseCount } = await runOnStubs([READING, READING, FOUND, READING])

  expect(searchNumbers).toEqual([7, 7, 7])
  expect(results).toEqual([READING, READING, FOUND])
  expect(pauseCount).toBe(2)
})

test('the caller gets the number of the search on the server before the first answer of its progress', async () => {
  const { events } = await runOnStubs([READING, FOUND])

  expect(events).toEqual(['started 7', 'answer', 'answer'])
})

test('a search that is no longer current when the server starts it gives its number and asks for no progress', async () => {
  const { searchNumbers, events } = await runOnStubs([FOUND], 0)

  expect(events).toEqual(['started 7'])
  expect(searchNumbers).toEqual([])
})

test('a search stops asking for its progress after a failed request', async () => {
  const { results } = await runOnStubs([READING, FAILED, READING])

  expect(results).toEqual([READING, FAILED])
})

test('a search stops asking for its progress when it is no longer the current search of the page', async () => {
  const { searchNumbers, results } = await runOnStubs([READING, READING, FOUND], 1)

  expect(searchNumbers).toEqual([7])
  expect(results).toEqual([READING])
})

test('a search that the server refuses gives its error and asks for no progress', async () => {
  const results: ReleaseSearchResult[] = []
  const progressRequests: number[] = []
  const startedNumbers: number[] = []

  // The stubs stand in for the HTTP requests, because a bun test has no server.
  const requests = {
    sendSearch: async () => FAILED,
    sendProgress: async (searchNumber: number) => {
      progressRequests.push(searchNumber)
      return FOUND
    },
    pause: async () => {},
  }
  const request = { seriesId: 101, seasonNumber: 2, isFresh: false }
  await runReleaseSearch(request, (result) => results.push(result), (number) => startedNumbers.push(number), () => true, requests)

  expect(results).toEqual([FAILED])
  expect(progressRequests).toEqual([])
  expect(startedNumbers).toEqual([])
})

test('a preview gives its release the detected values, and the release keeps its place', () => {
  const releases = [createRelease({ id: 31 }), createRelease({ id: 32 }), createRelease({ id: 33 })]
  const opened = startSearch(null, { seriesId: 101, seasonNumber: 2 })
  const search = applySearchResult(opened, opened.requestNumber, createSearchResult({ releases }))
  const detected = createRelease({ id: 32, coveredSeasons: { value: [2, 3], state: 'detected', origin: null } })

  const changed = applyPreviewRelease(search, detected)

  expect(changed?.releases).toEqual([releases[0], detected, releases[2]])
  expect(applyPreviewRelease(search, createRelease({ id: 99 }))).toBe(search)
})

test('a preview that changes the broken rule of the first release changes the recommended release', () => {
  const broken = createRelease({ id: 31, brokenRule: 'The release has no subtitles.' })
  const opened = startSearch(null, { seriesId: 101, seasonNumber: 2 })
  const search = applySearchResult(opened, opened.requestNumber, createSearchResult({ releases: [broken], recommendedId: null }))

  const fixed = applyPreviewRelease(search, createRelease({ id: 31 }))

  expect(fixed?.recommendedId).toBe(31)
  expect(applyPreviewRelease(fixed, broken)?.recommendedId).toBeNull()
})

const WITH_OWNER_TITLE = createSearchResult({
  searchTitles: ['Gavan Luny', 'Лунная гавань', 'Moonlit Harbor'],
  ownerTitles: ['Gavan Luny'],
})

test('a new search of the same season keeps the search titles until its answer, and another season starts without', () => {
  const opened = startSearch(null, { seriesId: 101, seasonNumber: 2 })
  const done = applySearchResult(opened, opened.requestNumber, WITH_OWNER_TITLE)!

  const again = startSearch(done, { seriesId: 101, seasonNumber: 2 })
  const otherSeason = startSearch(done, { seriesId: 101, seasonNumber: 3 })

  expect(again).toMatchObject({ status: 'loading', ownerTitles: ['Gavan Luny'] })
  expect(again.searchTitles).toEqual(['Gavan Luny', 'Лунная гавань', 'Moonlit Harbor'])
  expect(otherSeason).toMatchObject({ searchTitles: [], ownerTitles: [] })
})

test("a change of the owner's search titles shows them first and keeps the other search titles", () => {
  const opened = startSearch(null, { seriesId: 101, seasonNumber: 2 })
  const done = applySearchResult(opened, opened.requestNumber, WITH_OWNER_TITLE)!

  const added = applyOwnerTitles(done, ['Gavan Luny', 'Harbor at Night'])
  const removed = applyOwnerTitles(added, [])

  expect(added.searchTitles).toEqual(['Gavan Luny', 'Harbor at Night', 'Лунная гавань', 'Moonlit Harbor'])
  expect(removed.searchTitles).toEqual(['Лунная гавань', 'Moonlit Harbor'])
  expect(removed.ownerTitles).toEqual([])
})

test("an owner's search title hides a title that it repeats in letter case or punctuation, as the server does", () => {
  const opened = startSearch(null, { seriesId: 101, seasonNumber: 2 })
  const done = applySearchResult(opened, opened.requestNumber, WITH_OWNER_TITLE)!

  expect(applyOwnerTitles(done, ['Gavan Luny', 'moonlit harbor']).searchTitles).toEqual([
    'Gavan Luny',
    'moonlit harbor',
    'Лунная гавань',
  ])
})

// The stubs stand in for the HTTP requests, because a bun test has no server.
function createTitleRequests(calls: string[]) {
  return {
    sendSearch: async (request: unknown) => {
      calls.push(`search ${JSON.stringify(request)}`)
      return { answer: { searchNumber: 7 } }
    },
    sendProgress: async () => FOUND,
    pause: async () => {},
  }
}

test("a change of the owner's search titles stores them, then starts a fresh search", async () => {
  const calls: string[] = []
  const sendTitles = async (json: unknown) => {
    calls.push(`store ${JSON.stringify(json)}`)
    return { answer: { ok: true } }
  }
  const before = { target: { movieId: 707 }, searchTitles: ['Quiet Orbit'], ownerTitles: [] }
  const results: unknown[] = []

  await runTitleChange(before, ['Orbita'], (result) => results.push(result), () => {}, () => true, createTitleRequests(calls), sendTitles)

  expect(calls).toEqual(['store {"movieId":707,"titles":["Orbita"]}', 'search {"movieId":707,"isFresh":true}'])
  expect(results).toEqual([FOUND])
})

test('the title stores reach the server in the order of the changes, and only the last change starts a search', async () => {
  const calls: string[] = []
  const answers: (() => void)[] = []
  const sendTitles = (json: { titles: string[] }) => {
    calls.push(`store ${json.titles.join(',')}`)
    return new Promise<{ answer: { ok: boolean } }>((resolve) => answers.push(() => resolve({ answer: { ok: true } })))
  }
  const before = { target: { seriesId: 101, seasonNumber: 2 }, searchTitles: ['Moonlit Harbor'], ownerTitles: [] }
  const requests = createTitleRequests(calls)
  let current = 1

  const added = runTitleChange(before, ['Gavan Luny'], () => {}, () => {}, () => current === 1, requests, sendTitles)
  current = 2
  const removed = runTitleChange(before, [], () => {}, () => {}, () => current === 2, requests, sendTitles)
  await Promise.resolve()
  expect(calls).toEqual(['store Gavan Luny'])
  answers[0]!()
  await added
  await Promise.resolve()
  answers[1]!()
  await removed

  expect(calls).toEqual(['store Gavan Luny', 'store ', 'search {"seriesId":101,"seasonNumber":2,"isFresh":true}'])
})

test('a failed store of the search titles starts no search and shows the search titles from before the change', async () => {
  const calls: string[] = []
  const sendTitles = async () => ({ errorText: 'The service did not answer.' })
  const opened = startSearch(null, { seriesId: 101, seasonNumber: 2 })
  const before = applySearchResult(opened, opened.requestNumber, WITH_OWNER_TITLE)!
  const changed = startSearch(applyOwnerTitles(before, []), before.target)
  let shown: ReturnType<typeof applySearchResult> = changed

  await runTitleChange(
    before,
    [],
    (result) => (shown = applySearchResult(shown, changed.requestNumber, result)),
    () => {},
    () => true,
    createTitleRequests(calls),
    sendTitles,
  )

  expect(calls).toEqual([])
  expect(shown).toMatchObject({
    status: 'failed',
    errorText: 'The service did not store the search titles. The service did not answer.',
    searchTitles: ['Gavan Luny', 'Лунная гавань', 'Moonlit Harbor'],
    ownerTitles: ['Gavan Luny'],
  })
})
