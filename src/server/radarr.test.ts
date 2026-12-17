import { expect, test } from 'bun:test'
import { createRadarrClient, toFoundMovie, toMovie, toMovieFile } from './radarr'
import { RADARR_ACCESS, createAnsweringRadarrFetch } from './radarr.fixture'

const LOOKUP_MOVIE = {
  tmdbId: 9001,
  title: 'Quiet Orbit',
  year: 2026,
  status: 'announced',
  images: [{ coverType: 'poster', remoteUrl: 'https://artworks.example/quiet-orbit.jpg' }],
}

const ADD_ANSWERS = {
  'GET movie/lookup': [LOOKUP_MOVIE],
  'GET rootfolder': [{ id: 1, path: '/media/movies' }],
  'GET qualityprofile': [{ id: 4, name: 'HD-1080p' }],
  'POST movie': { id: 707 },
}

test.each([true, false])(
  'the add asks Radarr for no search and sends the monitored flag %p of the argument',
  async (isFollowed) => {
    const { requests, fetchAnswer } = createAnsweringRadarrFetch(ADD_ANSWERS)
    const radarr = createRadarrClient(RADARR_ACCESS, fetchAnswer)

    const movieId = await radarr.addMovie({ tmdbId: 9001, isFollowed })

    expect(movieId).toBe(707)
    expect(requests[0]!.url).toBe('http://radarr:7878/api/v3/movie/lookup?term=tmdb%3A9001')
    const body = requests.find((request) => request.method === 'POST')!.body as Record<string, unknown>
    expect(body.addOptions).toEqual({ searchForMovie: false })
    expect(body.monitored).toBe(isFollowed)
    expect(body.rootFolderPath).toBe('/media/movies')
    expect(body.qualityProfileId).toBe(4)
    expect(body.title).toBe('Quiet Orbit')
  },
)

test('the add fails and sends nothing when two root folders and an empty RADARR_ROOT_FOLDER give no choice', async () => {
  const { requests, fetchAnswer } = createAnsweringRadarrFetch({
    ...ADD_ANSWERS,
    'GET rootfolder': [
      { id: 1, path: '/media/movies' },
      { id: 2, path: '/media/anime-movies' },
    ],
  })
  const radarr = createRadarrClient(RADARR_ACCESS, fetchAnswer)

  const adding = radarr.addMovie({ tmdbId: 9001, isFollowed: true })

  await expect(adding).rejects.toThrow('RADARR_ROOT_FOLDER is empty')
  expect(requests.filter((request) => request.method === 'POST')).toEqual([])
})

test.each([true, false])('the monitored flag %p is written on the movie as Radarr has it', async (isMonitored) => {
  const movie = { id: 707, title: 'Quiet Orbit', monitored: !isMonitored, qualityProfileId: 4 }
  const { requests, fetchAnswer } = createAnsweringRadarrFetch({ 'GET movie/707': movie })
  const radarr = createRadarrClient(RADARR_ACCESS, fetchAnswer)

  await radarr.setMonitored(707, isMonitored)

  expect(requests[1]).toEqual({
    url: 'http://radarr:7878/api/v3/movie/707',
    method: 'PUT',
    body: { ...movie, monitored: isMonitored },
  })
})

test('two Radarr reads with the same address at the same time make one request', async () => {
  const urls: string[] = []
  // No test calls Radarr, so this function stands in for the network and counts the requests.
  const fetchAnswer = async (_service: string, url: string | URL) => {
    urls.push(String(url))
    await Promise.resolve()
    return new Response(JSON.stringify([]))
  }
  const radarr = createRadarrClient(RADARR_ACCESS, fetchAnswer)

  await Promise.all([radarr.getMovieFile(707), radarr.getMovieFile(707), radarr.getMovieFile(808)])

  expect(urls).toEqual(['http://radarr:7878/api/v3/moviefile?movieId=707', 'http://radarr:7878/api/v3/moviefile?movieId=808'])
})

test('a movie file has its resolution, subtitle languages, release group, edition and scene name', () => {
  const file = {
    id: 31,
    movieId: 707,
    releaseGroup: 'NTb',
    edition: "Director's Cut",
    sceneName: 'Quiet.Orbit.2026.1080p.WEB-DL-NTb',
    quality: { quality: { resolution: 1080 } },
    mediaInfo: { subtitles: 'English/Russian' },
  }

  expect(toMovieFile(file)).toEqual({
    id: 31,
    movieId: 707,
    resolution: 1080,
    subtitleLanguages: ['English', 'Russian'],
    releaseGroup: 'NTb',
    edition: "Director's Cut",
    sceneName: 'Quiet.Orbit.2026.1080p.WEB-DL-NTb',
  })
  expect(toMovieFile({ id: 32, movieId: 707, releaseGroup: '', mediaInfo: { subtitles: '' } })).toEqual({
    id: 32,
    movieId: 707,
    resolution: null,
    subtitleLanguages: [],
    releaseGroup: null,
    edition: null,
    sceneName: null,
  })
})

test('a movie of the list carries its file, and a movie without a file has none', () => {
  const movie = { id: 707, title: 'Quiet Orbit', tmdbId: 9001, year: 2026, status: 'released', monitored: true, overview: '' }

  expect(toMovie({ ...movie, movieFile: { id: 31, movieId: 707 } }).file?.id).toBe(31)
  expect(toMovie(movie)).toEqual({
    id: 707,
    title: 'Quiet Orbit',
    tmdbId: 9001,
    imdbId: null,
    year: 2026,
    status: 'released',
    isMonitored: true,
    file: null,
    alternateTitles: [],
    overview: null,
    addedAt: null,
    digitalRelease: null,
  })
})

test('a movie carries its overview, the time of its add and its digital release date', () => {
  const movie = toMovie({
    id: 707,
    title: 'Quiet Orbit',
    overview: 'A crew waits in a silent orbit.',
    added: '2026-01-10T12:00:00Z',
    digitalRelease: '2026-12-01T00:00:00Z',
  })

  expect(movie).toMatchObject({
    overview: 'A crew waits in a silent orbit.',
    addedAt: '2026-01-10T12:00:00Z',
    digitalRelease: '2026-12-01T00:00:00Z',
  })
})

test('a found movie has its poster and its library id, and a movie that the library does not have has none', () => {
  expect(toFoundMovie({ ...LOOKUP_MOVIE, id: 0 })).toEqual({
    tmdbId: 9001,
    title: 'Quiet Orbit',
    year: 2026,
    status: 'announced',
    posterUrl: 'https://artworks.example/quiet-orbit.jpg',
    movieId: null,
  })
  expect(toFoundMovie({ ...LOOKUP_MOVIE, id: 707 }).movieId).toBe(707)
})

test('a movie carries its original title and its alternate titles', () => {
  const movie = {
    id: 707,
    title: 'Quiet Orbit',
    originalTitle: 'Orbite tranquille',
    alternateTitles: [{ title: 'Тихая орбита' }, { title: '' }],
  }

  expect(toMovie(movie).alternateTitles).toEqual(['Orbite tranquille', 'Тихая орбита'])
})
