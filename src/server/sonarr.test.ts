import { expect, test } from 'bun:test'
import { OwnerError, toErrorAnswer } from './errors'
import { getSearchQueries } from './providers/provider'
import { getSearchTitles } from './search-queries'
import {
  buildLibraryUrl,
  getImportCheckAnswer,
  getLibraryMethod,
  parseLibraryBody,
  toLibraryError,
  waitForCommand,
} from './library-http'
import { createSonarrClient, getSeriesTitles, toEpisodeFile, toSeriesDetails, toLookedUpSeries } from './sonarr'
import { createEpisode } from '../shared/episodes.fixture'

const SONARR = { name: 'Sonarr', urlVariable: 'SONARR_URL' } as const

test('the titles of a series are its title and its alternate titles, without empty texts', () => {
  const series = { id: 101, title: 'Moonlit Harbor', alternateTitles: [{ title: 'Tsuki no Minato' }, { title: '' }] }

  expect(getSeriesTitles(series)).toEqual(['Moonlit Harbor', 'Tsuki no Minato'])
  expect(getSeriesTitles({ id: 101, title: 'Moonlit Harbor' })).toEqual(['Moonlit Harbor'])
  expect(getSeriesTitles({ id: 101, title: 'Moonlit Harbor', alternateTitles: null })).toEqual(['Moonlit Harbor'])
})

test('the address of a call has the version 3 path and no question mark without parameters', () => {
  expect(buildLibraryUrl('http://sonarr:8989', 'series')).toBe('http://sonarr:8989/api/v3/series')
  expect(buildLibraryUrl('http://sonarr:8989', 'series', {})).toBe('http://sonarr:8989/api/v3/series')
})

test('a parameter without a value is omitted, and the number 0 and an empty text are values', () => {
  const parameters = { title: 'Series - 01', path: undefined, id: null, page: 0, text: '' }

  const url = buildLibraryUrl('http://sonarr:8989', 'parse', parameters)

  expect(url).toBe('http://sonarr:8989/api/v3/parse?title=Series+-+01&page=0&text=')
})

test('a list parameter repeats its key, and an empty list gives no parameter', () => {
  expect(buildLibraryUrl('http://sonarr:8989', 'episode', { episodeIds: [5009, 5010] })).toBe(
    'http://sonarr:8989/api/v3/episode?episodeIds=5009&episodeIds=5010',
  )
  expect(buildLibraryUrl('http://sonarr:8989', 'episode', { episodeIds: [] })).toBe('http://sonarr:8989/api/v3/episode')
})

test('a call with a body is a POST unless the caller names another method, and a call without a body is a GET', () => {
  expect(getLibraryMethod(undefined, undefined)).toBe('GET')
  expect(getLibraryMethod({ name: 'ManualImport' }, undefined)).toBe('POST')
  expect(getLibraryMethod({ monitored: true }, 'PUT')).toBe('PUT')
  expect(getLibraryMethod(undefined, 'DELETE')).toBe('DELETE')
  expect(getLibraryMethod(null, undefined)).toBe('GET')
  // An empty list, the number 0 and an empty text are bodies.
  expect(getLibraryMethod([], undefined)).toBe('POST')
  expect(getLibraryMethod(0, undefined)).toBe('POST')
  expect(getLibraryMethod('', undefined)).toBe('POST')
})

test('an empty body gives no value and is no error', () => {
  expect(parseLibraryBody('', 'parse', SONARR)).toBeNull()
  expect(parseLibraryBody('[]', 'series', SONARR)).toEqual([])
  expect(parseLibraryBody('{"id": 101, "title": "Harbor"}', 'series', SONARR)).toEqual({ id: 101, title: 'Harbor' })
})

test.each([
  ['an empty body', null],
  ['an empty list', []],
  ['a list with null', [null]],
])('an import check answered with %s gives an error for the owner, which maps to status 400', (_name, body) => {
  const read = () => getImportCheckAnswer('Sonarr', body, '/downloads/ongoarr/Series/Series - 01.mkv')

  const text =
    'Sonarr gave no answer to the import check of /downloads/ongoarr/Series/Series - 01.mkv. ' +
    'Check the Sonarr log, then retry the job.'
  expect(read).toThrow(new OwnerError(text))
  expect(toErrorAnswer(getThrownError(read), []).status).toBe(400)
})

test('an import check takes the first entry of the answer', () => {
  const answer = { quality: { quality: { id: 7, name: 'WEBDL-1080p' } }, languages: [{ id: 8, name: 'Japanese' }] }

  expect(getImportCheckAnswer('Sonarr', [answer], '/downloads/Series - 01.mkv')).toEqual(answer)
})

test('an HTTP error names the status, the endpoint and the first 500 bytes of the body, and maps to status 400', () => {
  const body = new TextEncoder().encode(`${'a'.repeat(499)}bcd`)

  const error = toLibraryError('Sonarr', 503, 'episode', body)

  expect(error.message).toBe(`Sonarr answered 503 to episode: ${'a'.repeat(499)}b`)
  expect(toErrorAnswer(error, []).status).toBe(400)
})

test('an HTTP error with an empty body ends after the colon', () => {
  expect(toLibraryError('Sonarr', 401, 'series', new Uint8Array()).message).toBe('Sonarr answered 401 to series: ')
})

test('a body that is no JSON gives an error for the owner, which maps to status 400', () => {
  const parse = () => parseLibraryBody('<html><body>Login</body></html>', 'series', SONARR)

  expect(parse).toThrow(
    "Sonarr answered to series with a text that is no JSON. Check SONARR_URL in 'Settings'. It must be the address of Sonarr.",
  )
  expect(toErrorAnswer(getThrownError(parse), []).status).toBe(400)
})

function getThrownError(run: () => unknown): unknown {
  try {
    run()
  } catch (error) {
    return error
  }
  return undefined
}

const MINUTE = 60 * 1000

/** No test waits. Each pause moves the time of this clock forward at once. */
function createTestClock() {
  let time = 0
  const wait = (milliseconds: number) => {
    time += milliseconds
    return Promise.resolve()
  }
  return { getTime: () => time, wait }
}

test('the wait for a command asks every 3 seconds until Sonarr ended the command', async () => {
  const clock = createTestClock()
  // No test calls Sonarr. This function stands in for its command call. The command ends 29 minutes and 1 second after
  // the start, so the next ask after a pause of 3 seconds comes at 29 minutes and 3 seconds.
  const getCommand = () => {
    if (clock.getTime() < MINUTE) return Promise.resolve({ id: 7, status: 'queued' })
    if (clock.getTime() < 29 * MINUTE + 1000) return Promise.resolve({ id: 7, status: 'started' })
    return Promise.resolve({ id: 7, status: 'completed' })
  }

  const command = await waitForCommand('Sonarr', getCommand, clock)

  expect(command).toEqual({ id: 7, status: 'completed' })
  expect(clock.getTime()).toBe(29 * MINUTE + 3000)
})

test('a command that does not end as completed is given with its status and its message', async () => {
  const failedCommand = { id: 7, status: 'failed', message: 'The disk is full.' }

  const command = await waitForCommand('Sonarr', () => Promise.resolve(failedCommand), createTestClock())

  expect(command).toEqual(failedCommand)
})

test('the wait for a command fails after 30 minutes', async () => {
  const clock = createTestClock()

  const error = await waitForCommand('Sonarr', () => Promise.resolve({ id: 7, status: 'started' }), clock).catch(
    (reason: unknown) => reason,
  )

  expect(error).toEqual(new OwnerError('The Sonarr import did not finish within 30 minutes.'))
  // The ask at exactly 30 minutes is still inside the limit, and the next ask comes one pause later.
  expect(clock.getTime()).toBe(30 * MINUTE + 3000)
})

const SONARR_ACCESS = {
  sonarrUrl: 'http://sonarr:8989',
  sonarrApiKey: 'invented-sonarr-key',
  sonarrRootFolder: '',
  sonarrQualityProfile: '',
}

/** Counts the requests of the client. No test calls Sonarr, so this function stands in for the network. */
function createCountingFetch() {
  const urls: string[] = []
  const fetchAnswer = async (_service: string, url: string | URL) => {
    urls.push(String(url))
    await Promise.resolve()
    return new Response(JSON.stringify([]))
  }
  return { urls, fetchAnswer }
}

test('two Sonarr reads with the same address at the same time make one request', async () => {
  const { urls, fetchAnswer } = createCountingFetch()
  const sonarr = createSonarrClient(SONARR_ACCESS, fetchAnswer)

  await Promise.all([sonarr.getEpisodes(101), sonarr.getEpisodes(101), sonarr.getEpisodes(202)])

  expect(urls).toEqual([
    'http://sonarr:8989/api/v3/episode?seriesId=101',
    'http://sonarr:8989/api/v3/episode?seriesId=202',
  ])
})

test('a Sonarr read after the end of an equal read makes a new request', async () => {
  const { urls, fetchAnswer } = createCountingFetch()
  const sonarr = createSonarrClient(SONARR_ACCESS, fetchAnswer)

  await sonarr.getEpisodes(101)
  await sonarr.getEpisodes(101)

  expect(urls).toHaveLength(2)
})

test('the details of a series hold its title, its alternate titles, its genres, its year and its TVDB id', () => {
  const series = {
    id: 101,
    tvdbId: 990301,
    title: 'Moonlit Harbor',
    alternateTitles: [{ title: 'Лунная гавань' }, { title: '' }],
    genres: ['Drama'],
    year: 2024,
  }

  expect(toSeriesDetails(series)).toEqual({
    title: 'Moonlit Harbor',
    alternateTitles: ['Лунная гавань'],
    genres: ['Drama'],
    year: 2024,
    tvdbId: 990301,
  })
  expect(toSeriesDetails({ id: 101, title: 'Moonlit Harbor', year: 0 })).toEqual({
    title: 'Moonlit Harbor',
    alternateTitles: [],
    genres: [],
    year: null,
    tvdbId: null,
  })
})

test('an alternate title for one season is left out, so no search query holds a season number', () => {
  const series = {
    id: 101,
    title: 'Moonlit Harbor',
    alternateTitles: [
      { title: 'Moonlit Harbor S02', sceneSeasonNumber: 2 },
      { title: 'Moonlit Harbor Season 3', seasonNumber: 3, sceneSeasonNumber: -1 },
      { title: 'Лунная гавань', seasonNumber: -1, sceneSeasonNumber: -1 },
      { title: '86', seasonNumber: null },
    ],
  }

  const details = toSeriesDetails(series)

  expect(details.alternateTitles).toEqual(['Лунная гавань', '86'])
  expect(getSearchQueries(getSearchTitles({ ...details, isAnime: false, ownerTitles: [] }))).toEqual([
    'Лунная гавань',
    'Moonlit Harbor',
    '86',
  ])
})

test('an episode file has its release group, resolution, subtitle languages and scene name', () => {
  const file = {
    id: 9001,
    seasonNumber: 2,
    releaseGroup: 'NTb',
    sceneName: 'Moonlit.Harbor.S02E01.1080p.WEB-DL-NTb',
    quality: { quality: { resolution: 1080 } },
    mediaInfo: { subtitles: 'English/Russian' },
  }

  expect(toEpisodeFile(file)).toEqual({
    id: 9001,
    seasonNumber: 2,
    releaseGroup: 'NTb',
    resolution: 1080,
    subtitleLanguages: ['English', 'Russian'],
    sceneName: 'Moonlit.Harbor.S02E01.1080p.WEB-DL-NTb',
  })
  expect(toEpisodeFile({ id: 9002, seasonNumber: 2, releaseGroup: '', mediaInfo: { subtitles: '' } })).toEqual({
    id: 9002,
    seasonNumber: 2,
    releaseGroup: null,
    resolution: null,
    subtitleLanguages: [],
    sceneName: null,
  })
})

test('an update of a series sends the series as Sonarr has it, with the changed field', async () => {
  const series = { id: 101, title: 'Moonlit Harbor', monitorNewItems: 'none', seasons: [{ seasonNumber: 1 }] }
  const requests: { url: string; method: string | undefined; body: unknown }[] = []
  // No test calls Sonarr, so this function stands in for the network.
  const fetchAnswer = async (_service: string, url: string | URL, init: RequestInit) => {
    requests.push({ url: String(url), method: init.method, body: init.body ? JSON.parse(String(init.body)) : null })
    await Promise.resolve()
    return new Response(init.method === 'GET' ? JSON.stringify(series) : '')
  }
  const sonarr = createSonarrClient(SONARR_ACCESS, fetchAnswer)

  await sonarr.updateSeries(101, { monitorNewItems: 'all' })

  expect(requests).toEqual([
    { url: 'http://sonarr:8989/api/v3/series/101', method: 'GET', body: null },
    { url: 'http://sonarr:8989/api/v3/series/101', method: 'PUT', body: { ...series, monitorNewItems: 'all' } },
  ])
})

type SentRequest = { url: string; method: string | undefined; body: unknown }

/** No test calls Sonarr. This function stands in for the network and answers each endpoint with the given value. */
function createAnsweringFetch(answers: Record<string, unknown>) {
  const requests: SentRequest[] = []
  const fetchAnswer = async (_service: string, url: string | URL, init: RequestInit) => {
    requests.push({ url: String(url), method: init.method, body: init.body ? JSON.parse(String(init.body)) : null })
    await Promise.resolve()
    const endpoint = new URL(url).pathname.replace('/api/v3/', '')
    return new Response(JSON.stringify(answers[`${init.method} ${endpoint}`] ?? null))
  }
  return { requests, fetchAnswer }
}

const LOOKUP_SERIES = {
  tvdbId: 81189,
  title: 'Moonlit Harbor',
  year: 2024,
  status: 'continuing',
  images: [{ coverType: 'poster', remoteUrl: 'https://artworks.example/moonlit-harbor.jpg' }],
  seasons: [
    { seasonNumber: 0, monitored: true },
    { seasonNumber: 1, monitored: true },
    { seasonNumber: 2, monitored: true },
  ],
}

test('the add asks Sonarr for no search and adds a standard series with season folders and unmonitored specials', async () => {
  const { requests, fetchAnswer } = createAnsweringFetch({
    'GET series/lookup': [LOOKUP_SERIES],
    'GET rootfolder': [{ id: 1, path: '/media/series' }],
    'GET qualityprofile': [{ id: 4, name: 'HD-1080p' }],
    'POST series': { id: 303 },
  })
  const sonarr = createSonarrClient(SONARR_ACCESS, fetchAnswer)

  const seriesId = await sonarr.addSeries({ tvdbId: 81189, monitoredSeasons: [0, 2], isFollowed: false })

  expect(seriesId).toBe(303)
  expect(requests[0]!.url).toBe('http://sonarr:8989/api/v3/series/lookup?term=tvdb%3A81189')
  const body = requests.find((request) => request.method === 'POST')!.body as Record<string, unknown>
  expect(body.addOptions).toEqual({ searchForMissingEpisodes: false, searchForCutoffUnmetEpisodes: false })
  expect(body.seriesType).toBe('standard')
  expect(body.seasonFolder).toBe(true)
  expect(body.seasons).toEqual([
    { seasonNumber: 0, monitored: false },
    { seasonNumber: 1, monitored: false },
    { seasonNumber: 2, monitored: true },
  ])
  expect(body.rootFolderPath).toBe('/media/series')
  expect(body.qualityProfileId).toBe(4)
  expect(body.title).toBe('Moonlit Harbor')
  expect(body.monitorNewItems).toBeUndefined()
})

test('the add of a followed series lets Sonarr monitor every new season', async () => {
  const { requests, fetchAnswer } = createAnsweringFetch({
    'GET series/lookup': [LOOKUP_SERIES],
    'GET rootfolder': [{ id: 1, path: '/media/series' }],
    'GET qualityprofile': [{ id: 4, name: 'HD-1080p' }],
    'POST series': { id: 303 },
  })
  const sonarr = createSonarrClient(SONARR_ACCESS, fetchAnswer)

  await sonarr.addSeries({ tvdbId: 81189, monitoredSeasons: [1, 2], isFollowed: true })

  const body = requests.find((request) => request.method === 'POST')!.body as Record<string, unknown>
  expect(body.monitorNewItems).toBe('all')
})

test('the add fails and sends nothing when two root folders and an empty SONARR_ROOT_FOLDER give no choice', async () => {
  const { requests, fetchAnswer } = createAnsweringFetch({
    'GET series/lookup': [LOOKUP_SERIES],
    'GET rootfolder': [
      { id: 1, path: '/media/series' },
      { id: 2, path: '/media/anime' },
    ],
    'GET qualityprofile': [{ id: 4, name: 'HD-1080p' }],
  })
  const sonarr = createSonarrClient(SONARR_ACCESS, fetchAnswer)

  const adding = sonarr.addSeries({ tvdbId: 81189, monitoredSeasons: [1], isFollowed: false })

  await expect(adding).rejects.toThrow('SONARR_ROOT_FOLDER is empty')
  expect(requests.filter((request) => request.method === 'POST')).toEqual([])
})

test('a change of the monitored seasons sends the series with only those seasons monitored and keeps the specials', async () => {
  const series = { id: 101, title: 'Moonlit Harbor', seasons: LOOKUP_SERIES.seasons }
  const { requests, fetchAnswer } = createAnsweringFetch({ 'GET series/101': series })
  const sonarr = createSonarrClient(SONARR_ACCESS, fetchAnswer)

  await sonarr.updateSeries(101, { monitoredSeasons: [2] })

  expect(requests[1]).toEqual({
    url: 'http://sonarr:8989/api/v3/series/101',
    method: 'PUT',
    body: {
      ...series,
      seasons: [
        { seasonNumber: 0, monitored: true },
        { seasonNumber: 1, monitored: false },
        { seasonNumber: 2, monitored: true },
      ],
    },
  })
})

test('a found series has its poster, its library id and its seasons without the specials', () => {
  expect(toLookedUpSeries({ ...LOOKUP_SERIES, id: 0 })).toEqual({
    tvdbId: 81189,
    title: 'Moonlit Harbor',
    year: 2024,
    status: 'continuing',
    posterUrl: 'https://artworks.example/moonlit-harbor.jpg',
    seriesId: null,
    seasonNumbers: [1, 2],
    genres: [],
  })
  expect(toLookedUpSeries({ tvdbId: 81190, title: 'Paper Lanterns', id: 202 }).seriesId).toBe(202)
})
