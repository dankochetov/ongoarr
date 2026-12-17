import type { Episode } from '../shared/episodes'
import { createEpisode } from '../shared/episodes.fixture'
import { TVDB_IDS } from './anime-lists.fixture'
import type { Torrent } from './torrent'

/**
 * Four previews of the test set from rutracker. Each preview holds a sample of the files of its torrent, not the full
 * list. The episodes of each series come from the episode count and the first absolute number of each Sonarr season.
 */
export type TestSetPreview = {
  topicTitle: string
  torrent: Torrent
  seriesTitles: string[]
  /** Null for a series that the cut of the id lists does not have. */
  tvdbId: number | null
  episodes: Episode[]
}

/** The episode count and the first absolute number of each season from season 0 on. Season 0 has no absolute number. */
type SeasonCounts = [episodeCount: number, firstAbsoluteNumber: number | null][]

function createEpisodes(seasons: SeasonCounts): Episode[] {
  return seasons.flatMap(([episodeCount, firstAbsoluteNumber], seasonNumber) =>
    Array.from({ length: episodeCount }, (_, index) =>
      createEpisode(seasonNumber, index + 1, {
        absoluteEpisodeNumber: firstAbsoluteNumber === null ? null : firstAbsoluteNumber + index,
      }),
    ),
  )
}

function createTorrent(name: string, files: [string, number][]): Torrent {
  return {
    infoHash: 'c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00',
    name,
    comment: '',
    files: files.map(([fileName, size]) => ({ name: `${name}/${fileName}`, size })),
  }
}

export const DAN_DA_DAN_PREVIEW: TestSetPreview = {
  topicTitle:
    'Dan Da Dan Season 2 / Dandadan 2 / Dan Dadan 2 / S2E1-12 of 12 [RUS(int), ENG, JAP+Sub] [2025, BDRip] [1080p]',
  torrent: createTorrent('[ReinForce] Dan Da Dan (2025) [BDRip 1080p x264 FLAC]', [
    ['[ReinForce] Dan Da Dan (2025) - 01 [BDRip 1080p x264 FLAC].mkv', 3094634665],
    ['[ReinForce] Dan Da Dan (2025) - 02 [BDRip 1080p x264 FLAC].mkv', 3542696909],
    ['[ReinForce] Dan Da Dan (2025) - 03 [BDRip 1080p x264 FLAC].mkv', 3519623071],
    ['[ReinForce] Dan Da Dan (2025) - 04 [BDRip 1080p x264 FLAC].mkv', 2980286530],
    ['[ReinForce] Dan Da Dan (2025) - 05 [BDRip 1080p x264 FLAC].mkv', 2985513105],
    ['[ReinForce] Dan Da Dan (2025) - 06 [BDRip 1080p x264 FLAC].mkv', 3069682805],
  ]),
  seriesTitles: ['DAN DA DAN'],
  tvdbId: TVDB_IDS.danDaDan,
  episodes: createEpisodes([
    [4, null],
    [12, 1],
    [12, 13],
    [1, 25],
  ]),
}

export const BLEACH_PREVIEW: TestSetPreview = {
  topicTitle:
    'Bleach: Sennen Kessen-hen - Kashin-tan / Bleach: Thousand-Year Blood War - The Calamity / Bleach 2nd Season Part 4 / S2E1-9 of 10 [RUS(int), JAP] & [Sub] [2026, WEB-DL] [1080p]',
  torrent: createTorrent('Bleach Sennen Kessen-hen - Kashin-tan S04', [
    ['BLEACH.Thousand-Year.Blood.War.S04E01.1080p.AMZN.WEB-DL.JPN.DDP2.0.H.264.mkv', 1663369160],
    ['BLEACH.Thousand-Year.Blood.War.S04E02.1080p.AMZN.WEB-DL.JPN.DDP2.0.H.264.mkv', 1756830201],
    ['BLEACH.Thousand-Year.Blood.War.S04E03.1080p.AMZN.WEB-DL.JPN.DDP2.0.H.264.mkv', 1528419010],
    ['BLEACH.Thousand-Year.Blood.War.S04E04.1080p.AMZN.WEB-DL.JPN.DDP2.0.H.264.mkv', 1608020005],
    ['BLEACH.Thousand-Year.Blood.War.S04E05.1080p.AMZN.WEB-DL.JPN.DDP2.0.H.264.mkv', 1558282646],
    ['BLEACH.Thousand-Year.Blood.War.S04E06.1080p.AMZN.WEB-DL.JPN.DDP2.0.H.264.mkv', 1337487960],
  ]),
  seriesTitles: ['Bleach'],
  tvdbId: TVDB_IDS.bleach,
  episodes: createEpisodes([
    [7, null],
    [20, 1],
    [21, 21],
    [22, 42],
    [28, 64],
    [18, 92],
    [22, 110],
    [20, 132],
    [16, 152],
    [22, 168],
    [16, 190],
    [7, 206],
    [17, 213],
    [36, 230],
    [51, 266],
    [26, 317],
    [24, 343],
    [50, 367],
  ]),
}

export const WITCH_HAT_ATELIER_PREVIEW: TestSetPreview = {
  topicTitle:
    'Tongari Boushi no Atelier / Witch Hat Atelier / S1E1-13 of 13 [RUS(int), JAP+Sub] [2026, WEB-DL] [1080p]',
  torrent: createTorrent('Tongari.Boushi.no.Atelier.2026', [
    ['Tongari.Boushi.no.Atelier.EP01.2026.1080p.WEB-DL.AAC2.0.x264-tG1R0.mkv', 1186605712],
    ['Tongari.Boushi.no.Atelier.EP02.2026.1080p.WEB-DL.AAC2.0.x264-tG1R0.mkv', 1188450980],
    ['Tongari.Boushi.no.Atelier.EP03.2026.1080p.WEB-DL.AAC2.0.x264-tG1R0.mkv', 1190436081],
    ['Tongari.Boushi.no.Atelier.EP04.2026.1080p.WEB-DL.AAC2.0.x264-tG1R0.mkv', 468988829],
    ['Tongari.Boushi.no.Atelier.EP05.2026.1080p.WEB-DL.AAC2.0.x264-tG1R0.mkv', 469530090],
    ['Tongari.Boushi.no.Atelier.EP06.2026.1080p.WEB-DL.AAC2.0.x264-tG1R0.mkv', 456945820],
    ['Tongari.Boushi.no.Atelier.EP11.2026.1080p.WEB-DL.AAC2.0.x264-tG1R0.mkv', 433716107],
    ['Tongari.Boushi.no.Atelier.EP12.2026.1080p.WEB-DL.AAC2.0.x264-tG1R0.mkv', 410472354],
    ['Tongari.Boushi.no.Atelier.EP13.2026.1080p.WEB-DL.AAC2.0.x264-tG1R0.mkv', 436970675],
  ]),
  seriesTitles: ['Witch Hat Atelier'],
  tvdbId: null,
  // The series has no specials.
  episodes: createEpisodes([
    [0, null],
    [13, 1],
    [1, 14],
  ]),
}

export const JUJUTSU_KAISEN_PREVIEW: TestSetPreview = {
  topicTitle:
    'Jujutsu Kaisen: Shimetsu Kaiyuu - Zenpen / Sorcery Fight: The Culling Game / JJK 3rd Season / S3E1-12 of 12 [RUS(int), ENG, JAP+Sub] [2026, BDRemux] [1080p]',
  torrent: createTorrent('Jujutsu Kaisen 3 Part 1 (BDRemux 1920x1080)', [
    ['[SonicMaster] Jujutsu Kaisen S3EP01 (BDRemux 1920x1080 AVC).mkv', 5905727437],
    ['[SonicMaster] Jujutsu Kaisen S3EP02 (BDRemux 1920x1080 AVC).mkv', 5902197363],
    ['[SonicMaster] Jujutsu Kaisen S3EP03 (BDRemux 1920x1080 AVC).mkv', 5918012805],
    ['[SonicMaster] Jujutsu Kaisen S3EP04 (BDRemux 1920x1080 AVC).mkv', 8018557625],
    ['[SonicMaster] Jujutsu Kaisen S3EP05 (BDRemux 1920x1080 AVC).mkv', 6818424039],
    ['[SonicMaster] Jujutsu Kaisen S3EP06 (BDRemux 1920x1080 AVC).mkv', 6841514615],
  ]),
  seriesTitles: ['JUJUTSU KAISEN'],
  tvdbId: null,
  episodes: createEpisodes([
    [7, null],
    [24, 1],
    [23, 25],
    [12, 48],
    [1, 60],
  ]),
}
