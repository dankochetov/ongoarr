import { expect, test } from 'bun:test'
import {
  FRIBB_LIST_URL,
  SCUDLEE_LIST_URL,
  buildAnimeLists,
  createAnimeListStore,
  isAnimeSeries,
  parseFribbList,
  parseScudLeeList,
} from './anime-lists'
import { FIXTURE_LISTS, FRIBB_LIST_TEXT, SCUDLEE_LIST_TEXT, TVDB_IDS } from './anime-lists.fixture'
import { getAnimeSeasons, getTvdbEpisodes } from './anime-seasons'

const UNKNOWN_TVDB_ID = 999001

test('a Fribb entry gives the TVDB season and the episode offset of an anime season', () => {
  const [kashinTan] = FIXTURE_LISTS.fribbByAnidbId.get(990215) ?? []

  expect(kashinTan).toMatchObject({ tvdbId: TVDB_IDS.bleach, tvdbSeason: 17, episodeOffset: 40, malId: 990225 })
  const season = getAnimeSeasons(FIXTURE_LISTS, TVDB_IDS.bleach).find((item) => item.anidbId === 990215)!
  expect(getTvdbEpisodes(season, 1)).toEqual([{ seasonNumber: 17, episodeNumber: 41 }])
})

test('the lists are indexed by the TVDB, MAL, AniDB, TMDB and IMDb ids', () => {
  expect(FIXTURE_LISTS.fribbByTvdbId.get(TVDB_IDS.danDaDan)?.map((entry) => entry.anidbId)).toEqual([990311, 990312])
  expect(FIXTURE_LISTS.fribbByMalId.get(990322)?.[0]?.anidbId).toBe(990312)
  expect(FIXTURE_LISTS.fribbByTmdbMovieId.get(990411)?.[0]?.anidbId).toBe(990401)
  expect(FIXTURE_LISTS.fribbByImdbId.get('tt9990401')?.[0]?.anidbId).toBe(990401)
  expect(FIXTURE_LISTS.scudLeeByAnidbId.get(990312)?.name).toBe('Dan Da Dan (2025)')
})

test('a ScudLee entry with defaulttvdbseason="a" gives absolute numbering', () => {
  const lists = buildAnimeLists(
    parseFribbList('[{"anidb_id": 501, "tvdb_id": 7001}]'),
    parseScudLeeList(
      '<anime-list><anime anidbid="501" tvdbid="7001" defaulttvdbseason="a" episodeoffset="2"><name>Long Run</name></anime></anime-list>',
    ),
  )
  const [season] = getAnimeSeasons(lists, 7001)

  expect(season).toMatchObject({ tvdbSeason: 'absolute', episodeOffset: 2, romajiName: 'Long Run' })
  expect(getTvdbEpisodes(season!, 168)).toEqual([{ absoluteNumber: 170 }])
})

test('the absolute numbering of the ScudLee list replaces the season of the Fribb list', () => {
  const [bleach] = getAnimeSeasons(FIXTURE_LISTS, TVDB_IDS.bleach)

  expect(bleach).toMatchObject({ anidbId: 990211, tvdbSeason: 'absolute', romajiName: 'Bleach' })
})

test('a range of the mapping list maps episode by episode', () => {
  const [bleach] = getAnimeSeasons(FIXTURE_LISTS, TVDB_IDS.bleach)
  const openRange = getAnimeSeasons(FIXTURE_LISTS, TVDB_IDS.openRange).find((item) => item.anidbId === 990111)!

  expect(getTvdbEpisodes(bleach!, 20)).toEqual([{ seasonNumber: 1, episodeNumber: 20 }])
  expect(getTvdbEpisodes(bleach!, 21)).toEqual([{ seasonNumber: 2, episodeNumber: 1 }])
  expect(getTvdbEpisodes(bleach!, 168)).toEqual([{ seasonNumber: 9, episodeNumber: 1 }])
  // The last range of this series has no end.
  expect(getTvdbEpisodes(openRange, 130)).toEqual([{ seasonNumber: 3, episodeNumber: 10 }])
})

test('the episode pairs of the mapping list map specials, and the TVDB episode 0 maps to no episode', () => {
  const [bleach] = getAnimeSeasons(FIXTURE_LISTS, TVDB_IDS.bleach)

  expect(getTvdbEpisodes(bleach!, 3, 0)).toEqual([{ seasonNumber: 0, episodeNumber: 2 }])
  expect(getTvdbEpisodes(bleach!, 4, 0)).toEqual([])
  expect(getTvdbEpisodes(bleach!, 9, 0)).toEqual([])
})

test('one AniDB episode can map to several TVDB episodes', () => {
  const [mapping] = parseScudLeeList(
    '<anime-list><anime anidbid="7" tvdbid="8" defaulttvdbseason="1"><name>Double</name><mapping-list>' +
      '<mapping anidbseason="1" tvdbseason="2">;1-1+2;2-3+4;</mapping></mapping-list></anime></anime-list>',
  )[0]!.mappings

  expect(mapping?.pairs).toEqual([
    [1, [1, 2]],
    [2, [3, 4]],
  ])
})

test('a series is anime when the Fribb list has its TVDB id, also without the genre Anime', () => {
  expect(isAnimeSeries(FIXTURE_LISTS, { tvdbId: TVDB_IDS.danDaDan, genres: ['Action'] })).toBe(true)
})

test('a series is anime when Sonarr lists the genre Anime, also when the Fribb list does not have it', () => {
  expect(isAnimeSeries(FIXTURE_LISTS, { tvdbId: UNKNOWN_TVDB_ID, genres: ['Anime', 'Comedy'] })).toBe(true)
  expect(isAnimeSeries(FIXTURE_LISTS, { tvdbId: UNKNOWN_TVDB_ID, genres: ['Drama'] })).toBe(false)
  expect(isAnimeSeries(FIXTURE_LISTS, { tvdbId: null, genres: [] })).toBe(false)
})

/** Answers each list URL with the text that the case gives. A missing text fails the download like a network error. */
function createDownload(texts: { fribb?: string; scudLee?: string }) {
  // Tests make no network call, so the download of GitHub is replaced.
  return async (url: string) => {
    const text = url === FRIBB_LIST_URL ? texts.fribb : url === SCUDLEE_LIST_URL ? texts.scudLee : undefined
    if (text === undefined) throw new Error(`GitHub cannot be reached for ${url}.`)
    return text
  }
}

test('an anime that the Fribb list does not know gets no anime season until a later download has it', async () => {
  let texts: { fribb?: string; scudLee?: string } = { fribb: FRIBB_LIST_TEXT, scudLee: SCUDLEE_LIST_TEXT }
  const store = createAnimeListStore((url) => createDownload(texts)(url))
  await store.refresh()

  expect(getAnimeSeasons(store.getLists(), UNKNOWN_TVDB_ID)).toEqual([])

  const newEntry = { anidb_id: 990001, mal_id: 990002, tvdb_id: UNKNOWN_TVDB_ID, season: { tvdb: 1 } }
  texts = { ...texts, fribb: JSON.stringify([...JSON.parse(FRIBB_LIST_TEXT), newEntry]) }
  await store.refresh()

  expect(getAnimeSeasons(store.getLists(), UNKNOWN_TVDB_ID)).toMatchObject([{ anidbId: 990001, tvdbSeason: 1 }])
})

test('a failed download keeps the lists of the day before', async () => {
  let texts: { fribb?: string; scudLee?: string } = { fribb: FRIBB_LIST_TEXT, scudLee: SCUDLEE_LIST_TEXT }
  const store = createAnimeListStore((url) => createDownload(texts)(url))
  await store.refresh()
  const listsOfTheDayBefore = store.getLists()

  texts = { fribb: FRIBB_LIST_TEXT }
  await expect(store.refresh()).rejects.toThrow('GitHub cannot be reached')
  expect(store.getLists()).toBe(listsOfTheDayBefore)

  texts = { fribb: '<html>Rate limit</html>', scudLee: SCUDLEE_LIST_TEXT }
  await expect(store.refresh()).rejects.toThrow()
  expect(store.getLists()).toBe(listsOfTheDayBefore)
  expect(getAnimeSeasons(store.getLists(), TVDB_IDS.danDaDan)).toHaveLength(2)
})

test('the lists are empty before the first download', () => {
  const store = createAnimeListStore(createDownload({}))

  expect(store.getLists().fribbByTvdbId.size).toBe(0)
})
