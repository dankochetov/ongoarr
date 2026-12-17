import { expect, test } from 'bun:test'
import { FIXTURE_LISTS } from './anime-lists.fixture'
import { getAnimeSeasons } from './anime-seasons'
import { ALL_UNWATCHED } from './watch-states'
import { getCheckPlan, getMappingParameters } from './checks'
import { openTestDatabase } from './db.fixture'
import { mapFiles } from './mapping'
import { runPreview } from './preview'
import type { KeptPreviews } from './preview'
import { createProviderRegistry } from './providers/registry'
import type { KeptRelease } from './release-search'
import { createInventedProvider, createServices, failTheCase } from './services.fixture'
import { createSource } from './sources.fixture'
import {
  BLEACH_PREVIEW,
  DAN_DA_DAN_PREVIEW,
  JUJUTSU_KAISEN_PREVIEW,
  WITCH_HAT_ATELIER_PREVIEW,
} from './test-set-previews.fixture'
import type { TestSetPreview } from './test-set-previews.fixture'

const DOWNLOAD_URL = 'https://rutracker.org/forum/dl.php?t=6877836'

/**
 * Previews the search result with the topic title of the test set. The provider serves the sample files of the
 * torrent, and Sonarr reads no file name.
 */
async function previewSearchResult(preview: TestSetPreview) {
  const { torrent, seriesTitles, episodes, tvdbId } = preview
  const parsedNames: string[] = []
  const fetched = { torrent, torrentBytes: new Uint8Array(), downloadUrl: DOWNLOAD_URL }
  const { services } = createServices({
    sonarr: {
      getTitlesAndStatus: () => Promise.resolve({ titles: seriesTitles, status: 'continuing', tvdbId }),
      getEpisodes: () => Promise.resolve(episodes),
      parse: (title) => {
        parsedNames.push(title)
        return Promise.resolve(null)
      },
    },
    providers: createProviderRegistry(
      [createInventedProvider('rutracker', () => Promise.resolve(fetched))],
      failTheCase,
    ),
    getAnimeLists: () => FIXTURE_LISTS,
  })
  const keptRelease: KeptRelease = {
    id: 1,
    row: {
      provider: 'rutracker',
      title: preview.topicTitle,
      topicUrl: 'https://rutracker.org/forum/viewtopic.php?t=6877836',
      topicKey: 'rutracker:6877836',
      downloadUrl: DOWNLOAD_URL,
      seeders: null,
      size: null,
      category: null,
      forumId: null,
      infoHash: null,
    },
    item: {
      seriesId: 1,
      seasonNumber: 1,
      episodes,
      missingEpisodes: [],
      isAnime: true,
      animeMalId: null,
      ownerTitles: [],
      searchTitles: seriesTitles,
      years: null,
      libraryGroups: [],
      animeSeasons: tvdbId === null ? [] : getAnimeSeasons(FIXTURE_LISTS, tvdbId),
    },
  }
  const request = { seriesId: 1, input: { kind: 'searchResult', id: 1 } } as const
  const keptPreviews: KeptPreviews = new Map()
  const answer = await runPreview(openTestDatabase(), services, request, keptPreviews, { findRelease: () => keptRelease })
  return { answer, parsedNames, keptPreviews }
}

function getVideos(answer: Awaited<ReturnType<typeof previewSearchResult>>['answer']) {
  return answer.files.flatMap((file) => (file.video === null ? [] : [file.video]))
}

test('DAN DA DAN with bare numbers maps to season 2 through its anime season', async () => {
  const { answer } = await previewSearchResult(DAN_DA_DAN_PREVIEW)

  expect(getVideos(answer).map((video) => [video.code, video.reading?.way])).toEqual(
    [1, 2, 3, 4, 5, 6].map((number) => [`S02E0${number}`, 'idLists']),
  )
  expect(answer.automatic).toEqual({
    origin: 'idLists',
    numbering: { kind: 'season', seasonNumber: 2, isChosenByOwner: false },
  })
})

test('Bleach "Kashin-tan" maps the file S04E01 to S17E41 through its anime season', async () => {
  const { answer, keptPreviews } = await previewSearchResult(BLEACH_PREVIEW)

  expect(getVideos(answer).map((video) => [video.code, video.reading?.way])).toEqual(
    [41, 42, 43, 44, 45, 46].map((number) => [`S17E${number}`, 'idLists']),
  )
  // The torrent name says S04, and the numbering that a confirm stores is the TVDB season of the anime season.
  expect(answer.automatic).toEqual({
    origin: 'idLists',
    numbering: { kind: 'season', seasonNumber: 17, isChosenByOwner: false },
  })
  expect(keptPreviews.get(BLEACH_PREVIEW.torrent.infoHash)?.anidbId).toBe(990215)
})

test('Tongari.Boushi.no.Atelier.2026 maps to season 1 through the season of the topic title', async () => {
  const { answer } = await previewSearchResult(WITCH_HAT_ATELIER_PREVIEW)
  const videos = getVideos(answer)

  expect(answer.releaseSeason).toBe(1)
  expect(videos.map((video) => video.code)).toEqual(
    ['01', '02', '03', '04', '05', '06', '11', '12', '13'].map((number) => `S01E${number}`),
  )
  expect(videos.map((video) => video.reading)).toEqual(
    Array(9).fill({ way: 'bareNumberWithSeason', seasonNumber: 1, seasonOrigin: 'releaseName' }),
  )
})

test('a check of a source with two seasons gives "Mapping needs a check" for the Tongari files', () => {
  const { torrent, episodes, seriesTitles } = WITCH_HAT_ATELIER_PREVIEW
  const source = createSource({ seasons: [1, 2], areCodesRead: true })
  const plan = getCheckPlan({
    source,
    storedCodes: [],
    infoHash: torrent.infoHash,
    torrentName: torrent.name,
    episodes,
    jobs: [],
    migratedAt: null,
    sources: [],
    nyaaPriority: 0,
    getWatchState: ALL_UNWATCHED,
    isFollowed: true,
    checkedAt: '2026-11-15T08:00:00+00:00',
  })
  if (!plan.needsMapping) throw new Error('A changed torrent needs a mapping.')
  // A check has no topic title, so no file of this torrent has a known path.
  const mapping = mapFiles({
    ...getMappingParameters(source),
    files: torrent.files,
    sonarrReadings: {},
    releaseSeason: null,
    torrentName: torrent.name,
    animeSeason: null,
    episodes,
    seriesTitles,
  })

  const decision = plan.decide(mapping)

  expect(decision.files).toEqual([])
  expect(decision.changes.needsMappingCheck).toBe(true)
})

test('Jujutsu Kaisen 3 Part 1 maps its files S3EP01 to season 3 by their episode codes', async () => {
  const { answer } = await previewSearchResult(JUJUTSU_KAISEN_PREVIEW)

  expect(getVideos(answer).map((video) => [video.code, video.reading?.way])).toEqual(
    [1, 2, 3, 4, 5, 6].map((number) => [`S03E0${number}`, 'explicitCode']),
  )
})

test.each([DAN_DA_DAN_PREVIEW, BLEACH_PREVIEW, WITCH_HAT_ATELIER_PREVIEW, JUJUTSU_KAISEN_PREVIEW])(
  'the preview of $torrent.name asks Sonarr to read no torrent name',
  async (preview) => {
    const { parsedNames } = await previewSearchResult(preview)

    expect(parsedNames).toHaveLength(preview.torrent.files.length)
    expect(parsedNames).not.toContain(preview.torrent.name)
  },
)
