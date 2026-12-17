import { expect, test } from 'bun:test'
import { getCandidateReason } from '../shared/candidate-reasons'
import type { ReleaseFacts, SubtitleLevel } from '../shared/release-facts'
import { dismissCandidate, getShownCandidates, getShownMovieCandidates, loadCandidates, saveFoundReleases } from './candidates'
import type { CandidateLibraryState, FoundRelease } from './candidates'
import { saveJob, saveNewSource, saveRemoval } from './db'
import { openTestDatabase } from './db.fixture'
import { createJob } from './jobs.fixture'
import type { Candidate } from './schema'
import { createNewSource, createSource } from './sources.fixture'

const SERIES_101 = { itemKind: 'series', itemId: 101 } as const
const FOUND_AT = '2026-10-13T08:00:00+00:00'
const FROM_FEED = { foundAt: FOUND_AT, isFromAddSearch: false }

function createFacts(subtitleLevel: SubtitleLevel, resolution: number | null = 1080): ReleaseFacts {
  return {
    subtitleLevel: { value: subtitleLevel, state: 'assumed', origin: 'rutracker tag Sub (Rus)' },
    hasOriginalAudio: { value: true, state: 'assumed', origin: 'rutracker tag Sub (Rus)' },
    resolution: { value: resolution, state: 'assumed', origin: 'rutracker title' },
    ripKind: 'WEB-DL',
    isDiscImage: false,
    isRaw: false,
    group: null,
    editionWords: [],
  }
}

/** A release of the invented topic 640010 that covers the episodes 1 and 2 of season 2. */
function createFoundRelease(fields: Partial<FoundRelease> = {}): FoundRelease {
  return {
    provider: 'rutracker',
    topicKey: 'rutracker:640010',
    infoHash: '1111111111111111111111111111111111111111',
    title: 'Лунная гавань / Moonlit Harbor / Сезон: 2 / Серии: 1-2 из 8 [2026, WEB-DL 1080p] Sub (Rus)',
    topicUrl: 'https://rutracker.org/forum/viewtopic.php?t=640010',
    downloadUrl: 'https://rutracker.org/forum/dl.php?t=640010',
    seeders: 10,
    anidbId: null,
    facts: createFacts('knownRussian'),
    episodes: [
      { seasonNumber: 2, episodeNumber: 1 },
      { seasonNumber: 2, episodeNumber: 2 },
    ],
    proposedSeasonNumber: null,
    size: null,
    ...fields,
  }
}

test('a found release is stored as a candidate, and a later find keeps its first-seen time', () => {
  const db = openTestDatabase({ followedSeriesIds: [101] })

  saveFoundReleases(db, SERIES_101, [createFoundRelease()], FROM_FEED)
  saveFoundReleases(db, SERIES_101, [createFoundRelease({ seeders: 25 })], { ...FROM_FEED, foundAt: '2026-10-14T08:00:00+00:00' })

  expect(loadCandidates(db, SERIES_101)).toMatchObject([
    { id: 1, releaseKey: 'rutracker:640010', seeders: 25, firstSeenAt: FOUND_AT, isFromAddSearch: false },
  ])
})

test('a dismissed topic is not stored again, also with a new info hash', () => {
  const db = openTestDatabase({ followedSeriesIds: [101] })
  saveFoundReleases(db, SERIES_101, [createFoundRelease()], FROM_FEED)

  dismissCandidate(db, 1)
  saveFoundReleases(db, SERIES_101, [createFoundRelease({ infoHash: '2222222222222222222222222222222222222222' })], FROM_FEED)

  expect(loadCandidates(db, SERIES_101)).toEqual([])
})

test('the removal of a source dismisses its topic, so the topic does not return as a candidate', () => {
  const source = createSource({ id: 1, seriesId: 101, topicKey: 'rutracker:640010' })
  const db = openTestDatabase({ sources: [source] })

  saveRemoval(db, (item) => item.id === 1)
  saveFoundReleases(db, SERIES_101, [createFoundRelease()], FROM_FEED)

  expect(loadCandidates(db, SERIES_101)).toEqual([])
})

test('a release that is a source or that a job downloads is not stored as a candidate', () => {
  const db = openTestDatabase({
    sources: [createSource({ id: 1, seriesId: 101, topicKey: 'rutracker:640010' })],
    jobs: [createJob({ id: 1, seriesId: 101, infoHash: '3333333333333333333333333333333333333333' })],
  })

  saveFoundReleases(
    db,
    SERIES_101,
    [
      createFoundRelease(),
      createFoundRelease({ topicKey: null, topicUrl: null, infoHash: '3333333333333333333333333333333333333333' }),
    ],
    FROM_FEED,
  )

  expect(loadCandidates(db, SERIES_101)).toEqual([])
})

test('a release without a topic key and without an info hash is not stored as a candidate', () => {
  const db = openTestDatabase({ followedSeriesIds: [101] })

  saveFoundReleases(db, SERIES_101, [createFoundRelease({ topicKey: null, topicUrl: null, infoHash: null })], FROM_FEED)

  expect(loadCandidates(db, SERIES_101)).toEqual([])
})

test('a candidate that the owner adds as a source is no longer a candidate', () => {
  const db = openTestDatabase({ followedSeriesIds: [101] })
  saveFoundReleases(db, SERIES_101, [createFoundRelease({ infoHash: null })], FROM_FEED)

  const newSource = createNewSource({ topicKey: 'rutracker:640010', infoHash: '2222222222222222222222222222222222222222' })
  saveNewSource(db, newSource, [], null)

  expect(loadCandidates(db, SERIES_101)).toEqual([])
})

test('a candidate that a job downloads is no longer a candidate', () => {
  const db = openTestDatabase({ followedSeriesIds: [101] })
  saveFoundReleases(db, SERIES_101, [createFoundRelease({ topicKey: null, topicUrl: null })], FROM_FEED)

  const { id: _id, ...job } = createJob({ seriesId: 101, infoHash: '1111111111111111111111111111111111111111' })
  saveJob(db, job)

  expect(loadCandidates(db, SERIES_101)).toEqual([])
})

function createCandidate(id: number, fields: Partial<FoundRelease> = {}): Candidate {
  const release = createFoundRelease(fields)
  return {
    joinedDownloadUrls: null,
    ...release,
    ...SERIES_101,
    id,
    releaseKey: `rutracker:${id}`,
    firstSeenAt: FOUND_AT,
    isFromAddSearch: false,
    failedGateInfoHash: null,
    failedGateReason: null,
  }
}

const SEASON_1_EPISODE_1 = [{ seasonNumber: 1, episodeNumber: 1 }]
const ENGLISH_1080_FILE_OF_SEASON_1 = {
  id: 51,
  seasonNumber: 1,
  releaseGroup: null,
  resolution: 1080,
  subtitleLanguages: ['English'],
}

test('a candidate that covers no missing episode and is not better than a file is hidden', () => {
  const library: CandidateLibraryState = {
    episodes: [{ seasonNumber: 1, episodeNumber: 1, episodeFileId: 51 }],
    missingEpisodes: [{ seasonNumber: 2, episodeNumber: 2 }],
    files: [ENGLISH_1080_FILE_OF_SEASON_1],
  }
  const coversMissing = createCandidate(1)
  const betterThanFile = createCandidate(2, { episodes: SEASON_1_EPISODE_1 })
  const notBetter = createCandidate(3, { episodes: SEASON_1_EPISODE_1, facts: createFacts('englishOnly', 720) })

  const shown = getShownCandidates([coversMissing, betterThanFile, notBetter], library)

  expect(shown.map((candidate) => [candidate.id, candidate.coveredCodes, candidate.isBetterThanFile])).toEqual([
    [1, ['S02E02'], false],
    [2, [], true],
  ])
})

/**
 * Season 3 has files for the episodes 1 to 9 and misses the episode 10. The files of the episodes 1 to 8 have Russian
 * subtitles, and the file of the episode 9 has English subtitles only.
 */
const SEASON_3_LIBRARY: CandidateLibraryState = {
  episodes: [
    ...Array.from({ length: 9 }, (_, index) => ({ seasonNumber: 3, episodeNumber: index + 1, episodeFileId: 301 + index })),
    { seasonNumber: 3, episodeNumber: 10, episodeFileId: 0 },
  ],
  missingEpisodes: [{ seasonNumber: 3, episodeNumber: 10 }],
  files: Array.from({ length: 9 }, (_, index) => ({
    id: 301 + index,
    seasonNumber: 3,
    releaseGroup: null,
    resolution: 1080,
    subtitleLanguages: index < 8 ? ['Russian', 'English'] : ['English'],
  })),
}

function getSeason3Episodes(...numbers: number[]) {
  return numbers.map((episodeNumber) => ({ seasonNumber: 3, episodeNumber }))
}

test('a candidate is better only than the files of the episodes that it covers', () => {
  const episode7 = createCandidate(1, { episodes: getSeason3Episodes(7) })
  const episode9 = createCandidate(2, { episodes: getSeason3Episodes(9) })
  const episode7And10 = createCandidate(3, { episodes: getSeason3Episodes(7, 10), facts: createFacts('knownRussian', 720) })

  const shown = getShownCandidates([episode7, episode9, episode7And10], SEASON_3_LIBRARY)

  expect(shown.map((candidate) => [candidate.id, candidate.isBetterThanFile, getCandidateReason(candidate)])).toEqual([
    [2, true, 'Replaces S03E09: English subtitles to Russian subtitles.'],
    [3, false, 'Adds S03E10.'],
  ])
})

test('a season candidate adds the missing episode and replaces only the file with English subtitles', () => {
  const season = createCandidate(1, { episodes: getSeason3Episodes(...Array.from({ length: 10 }, (_, index) => index + 1)) })

  const [shown] = getShownCandidates([season], SEASON_3_LIBRARY)

  expect(shown!.replacements.map(({ episode, isBetter }) => [episode?.episodeNumber, isBetter])).toEqual([
    ...Array.from({ length: 8 }, (_, index) => [index + 1, false]),
    [9, true],
  ])
  expect(getCandidateReason(shown!)).toBe('Adds S03E10. Replaces S03E09: English subtitles to Russian subtitles.')
})

test('the shown candidates come in the series sort: subtitle level first, then resolution', () => {
  const library: CandidateLibraryState = { episodes: [], missingEpisodes: [{ seasonNumber: 2, episodeNumber: 1 }], files: [] }
  const candidates = [
    createCandidate(1, { facts: createFacts('englishOnly') }),
    createCandidate(2, { facts: createFacts('knownRussian', 720) }),
    createCandidate(3, { facts: createFacts('knownRussian', 2160) }),
  ]

  expect(getShownCandidates(candidates, library).map((candidate) => candidate.id)).toEqual([3, 2, 1])
})

test('a shown candidate with a magnet download link says that its link is a magnet link', () => {
  const library: CandidateLibraryState = { episodes: [], missingEpisodes: [{ seasonNumber: 2, episodeNumber: 1 }], files: [] }
  const candidates = [
    createCandidate(1),
    createCandidate(2, { downloadUrl: 'magnet:?xt=urn:btih:2222222222222222222222222222222222222222' }),
  ]

  expect(getShownCandidates(candidates, library).map((candidate) => [candidate.id, candidate.isMagnet])).toEqual([
    [1, false],
    [2, true],
  ])
})

const MOVIE_707 = { itemKind: 'movie', itemId: 707 } as const
const FIRST_HASH = '1111111111111111111111111111111111111111'
const SECOND_HASH = '2222222222222222222222222222222222222222'

/** A release of the invented kinozal topic 990010 of the movie 707. */
function createMovieRelease(fields: Partial<FoundRelease> = {}): FoundRelease {
  return createFoundRelease({
    provider: 'kinozal',
    topicKey: 'kinozal:990010',
    title: 'Тихая орбита / Quiet Orbit / 2026 / СТ / WEB-DL (1080p)',
    topicUrl: 'https://kinozal.tv/details.php?id=990010',
    downloadUrl: 'https://kinozal.tv/download.php?id=990010',
    episodes: [],
    ...fields,
  })
}

test('a movie topic with a new info hash is a new release with a new first-seen time', () => {
  const db = openTestDatabase()

  saveFoundReleases(db, MOVIE_707, [createMovieRelease()], { foundAt: FOUND_AT, isFromAddSearch: true })
  saveFoundReleases(db, MOVIE_707, [createMovieRelease({ infoHash: SECOND_HASH })], {
    foundAt: '2026-10-14T08:00:00+00:00',
    isFromAddSearch: false,
  })

  expect(loadCandidates(db, MOVIE_707)).toMatchObject([
    { releaseKey: SECOND_HASH, infoHash: SECOND_HASH, firstSeenAt: '2026-10-14T08:00:00+00:00', isFromAddSearch: false },
  ])
})

test('a movie release with the same info hash keeps its first-seen time and its mark', () => {
  const db = openTestDatabase()

  saveFoundReleases(db, MOVIE_707, [createMovieRelease()], { foundAt: FOUND_AT, isFromAddSearch: true })
  saveFoundReleases(db, MOVIE_707, [createMovieRelease({ seeders: 40 })], {
    foundAt: '2026-10-14T08:00:00+00:00',
    isFromAddSearch: false,
  })

  expect(loadCandidates(db, MOVIE_707)).toMatchObject([
    { releaseKey: FIRST_HASH, seeders: 40, firstSeenAt: FOUND_AT, isFromAddSearch: true },
  ])
})

test('a dismissed movie topic does not return after its torrent changes', () => {
  const db = openTestDatabase()
  saveFoundReleases(db, MOVIE_707, [createMovieRelease()], FROM_FEED)

  dismissCandidate(db, loadCandidates(db, MOVIE_707)[0]!.id)
  saveFoundReleases(db, MOVIE_707, [createMovieRelease({ infoHash: SECOND_HASH })], FROM_FEED)

  expect(loadCandidates(db, MOVIE_707)).toEqual([])
})

test('a save gives only the candidates that are new, and a release that was stored before gives nothing', () => {
  const db = openTestDatabase({ followedSeriesIds: [101] })

  const first = saveFoundReleases(db, SERIES_101, [createFoundRelease()], FROM_FEED)
  const again = saveFoundReleases(db, SERIES_101, [createFoundRelease({ seeders: 25 })], FROM_FEED)
  const mixed = saveFoundReleases(
    db,
    SERIES_101,
    [createFoundRelease(), createFoundRelease({ topicKey: 'rutracker:640011' }), createFoundRelease({ topicKey: 'rutracker:640011' })],
    FROM_FEED,
  )

  expect(first.map((candidate) => candidate.releaseKey)).toEqual(['rutracker:640010'])
  expect(again).toEqual([])
  expect(mixed.map((candidate) => candidate.releaseKey)).toEqual(['rutracker:640011'])
})

test('a dismissed topic gives no new candidate', () => {
  const db = openTestDatabase({ followedSeriesIds: [101] })
  saveFoundReleases(db, SERIES_101, [createFoundRelease()], FROM_FEED)
  dismissCandidate(db, 1)

  expect(saveFoundReleases(db, SERIES_101, [createFoundRelease()], FROM_FEED)).toEqual([])
})

test('a movie topic with a new info hash is a new candidate', () => {
  const db = openTestDatabase()
  saveFoundReleases(db, MOVIE_707, [createMovieRelease()], FROM_FEED)

  const saved = saveFoundReleases(db, MOVIE_707, [createMovieRelease({ infoHash: SECOND_HASH })], FROM_FEED)

  expect(saved.map((candidate) => candidate.releaseKey)).toEqual([SECOND_HASH])
})

function createMovieCandidate(id: number, subtitleLevel: SubtitleLevel, resolution: number | null): Candidate {
  return {
    id,
    joinedDownloadUrls: null,
    itemKind: 'movie',
    itemId: 707,
    releaseKey: `${id}`.repeat(40).slice(0, 40),
    ...createMovieRelease({ topicKey: `kinozal:99001${id}`, facts: createFacts(subtitleLevel, resolution) }),
    firstSeenAt: FOUND_AT,
    isFromAddSearch: false,
    failedGateInfoHash: null,
    failedGateReason: null,
  }
}

const ENGLISH_1080_FILE = {
  id: 31,
  movieId: 707,
  resolution: 1080,
  subtitleLanguages: ['English'],
  releaseGroup: null,
  edition: null,
  sceneName: null,
}

test('a movie candidate shows until the file has the same or a higher level and at least the same resolution', () => {
  const candidates = [
    createMovieCandidate(1, 'englishOnly', 1080),
    createMovieCandidate(2, 'englishOnly', 720),
    createMovieCandidate(3, 'knownRussian', 1080),
    createMovieCandidate(4, 'englishOnly', 2160),
    createMovieCandidate(5, 'englishOnly', null),
  ]

  expect(getShownMovieCandidates(candidates, ENGLISH_1080_FILE).map((candidate) => candidate.id)).toEqual([3, 4])
  expect(getShownMovieCandidates(candidates, null).map((candidate) => candidate.id)).toEqual([3, 4, 1, 2, 5])
})

test('a movie candidate with a higher subtitle level than the file is better than the file', () => {
  const [russian] = getShownMovieCandidates([createMovieCandidate(3, 'knownRussian', 1080)], ENGLISH_1080_FILE)

  expect(russian).toMatchObject({ isBetterThanFile: true, brokenRule: null, coveredCodes: [], proposedSeasonNumber: null })
})

test('a movie candidate names the values of the file that it changes', () => {
  const [russian] = getShownMovieCandidates([createMovieCandidate(3, 'knownRussian', 1080)], ENGLISH_1080_FILE)
  const [higherResolution] = getShownMovieCandidates([createMovieCandidate(4, 'englishOnly', 2160)], ENGLISH_1080_FILE)
  const russian720File = { ...ENGLISH_1080_FILE, resolution: 720, subtitleLanguages: ['Russian'] }
  const [lowerLevel] = getShownMovieCandidates([createMovieCandidate(5, 'englishOnly', 1080)], russian720File)

  expect(getCandidateReason(russian!)).toBe('Replaces the file: English subtitles to Russian subtitles.')
  expect(getCandidateReason(higherResolution!)).toBe('Replaces the file: 1080p to 2160p.')
  expect(lowerLevel).toMatchObject({ isBetterThanFile: false })
  expect(getCandidateReason(lowerLevel!)).toBe('Replaces the file: Russian subtitles to English subtitles, 720p to 1080p.')
})
