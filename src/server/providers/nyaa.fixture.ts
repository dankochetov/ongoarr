/**
 * Answers of the nyaa index and the nyaa RSS feed, cut to the fields that the provider reads. The form follows the
 * answers of feed.animetosho.net and nyaa.si of 2026-11-15. The titles are of the anime Dan Da Dan, season 2, which
 * has the AniDB id 990312 in the anime id lists.
 */

/**
 * Cuts of live answers of 2026-11-15, with the text as the hosts sent it, except that the website address of each record is removed. The list is the first two records of
 * `t=search&aid=19427`. The track list is the whole answer of `show=torrent&id=1`. The RSS feed is the first three
 * items of `page=rss&q=frieren&c=1_2`.
 */
export const LIVE_LIST_TEXT = await Bun.file(new URL('./nyaa.list.fixture.json', import.meta.url)).text()
export const LIVE_TRACK_LIST_TEXT = await Bun.file(new URL('./nyaa.track-list.fixture.json', import.meta.url)).text()
export const LIVE_RSS_TEXT = await Bun.file(new URL('./nyaa.rss.fixture.xml', import.meta.url)).text()

/**
 * A cut of the live answer of 2026-11-16 to `t=search&aid=990601`: the records 3 to 5 of 75. The AniDB id 990601 is invented
 * and stands for the movie "Your Name.". The website address of each record is removed. The records have no TMDB id and no IMDb id.
 */
export const LIVE_MOVIE_LIST_TEXT = await Bun.file(new URL('./nyaa.movie-list.fixture.json', import.meta.url)).text()
export const YOUR_NAME_ANIDB_ID = 990601

export const DAN_DA_DAN_SEASON_2_ANIDB_ID = 990312

function createRecord(id: number, title: string, nyaaId: number | null, anidbEpisodeId: number | null = null) {
  const infoHash = id.toString(16).padStart(40, '0')
  return {
    anidb_aid: DAN_DA_DAN_SEASON_2_ANIDB_ID,
    anidb_eid: anidbEpisodeId,
    id,
    info_hash: infoHash,
    link: `https://animetosho.net/view/${id}`,
    magnet_uri: `magnet:?xt=urn:btih:${infoHash}`,
    nyaa_id: nyaaId,
    seeders: 20,
    status: 'complete',
    timestamp: 1793658345,
    title,
    total_size: 1406977096,
  }
}

export const LIST_TITLES = {
  subsPlease1: '[SubsPlease] Dan Da Dan - 01 (1080p) [5A1B2C3D].mkv',
  subsPlease2: '[SubsPlease] Dan Da Dan - 02 (1080p) [6B2C3D4E].mkv',
  subsPlease3: '[SubsPlease] Dan Da Dan - 03 (1080p) [7C3D4E5F].mkv',
  judas: '[Judas] Dan Da Dan - S02E03 [1080p][HEVC x265 10bit][Multi-Subs]',
  rawGroup: '[NanakoRaws] Dan Da Dan - 03 (BS11 1920x1080 x264 AAC).mkv',
  otherName: '[Ironclad] Dandadan Season 2 - 03 [WEB 1080p AV1][Multi-Subs]',
} as const

/** The record ids give the track lists of the releases. */
export const RECORD_IDS = {
  subsPlease1: 900101,
  subsPlease2: 900102,
  subsPlease3: 900103,
  judas: 900104,
  rawGroup: 900105,
  otherName: 900106,
} as const

export const LIST_TEXT = JSON.stringify([
  createRecord(RECORD_IDS.subsPlease3, LIST_TITLES.subsPlease3, 2190003, 318003),
  createRecord(RECORD_IDS.judas, LIST_TITLES.judas, 2190004, 318003),
  createRecord(RECORD_IDS.rawGroup, LIST_TITLES.rawGroup, null, 318003),
  createRecord(RECORD_IDS.otherName, LIST_TITLES.otherName, 2190006, 318003),
  createRecord(RECORD_IDS.subsPlease2, LIST_TITLES.subsPlease2, 2190002, 318002),
  createRecord(RECORD_IDS.subsPlease1, LIST_TITLES.subsPlease1, 2190001, 318001),
])

type Track = { language_code: string; forced: boolean; name?: string }

function createTrack({ language_code, forced, name }: Track) {
  const info = { default: false, forced, format: 'ASS', language: language_code, language_code, tracknum: 3 }
  return { id: 3759675, type: 'subtitle', info: name === undefined ? info : { ...info, name } }
}

const FONT = { id: 3759690, type: 'font', info: null }

/** The answer for one file. The index lists the subtitle attachments inside the record of the file. */
function createTrackListText(tracks: Track[]): string {
  return JSON.stringify({
    status: 'complete',
    is_batch: false,
    files: [{ filename: 'episode.mkv', processed: true, attachments: [...tracks.map(createTrack), FONT] }],
  })
}

type TextSection = { title: string; language: string; isDefault: boolean; elementCount: number }

/** The SubsPlease batch 702034 of the index had one English text track in each file. */
const ENGLISH_TEXT_SECTION = { title: 'English subs', language: 'English', isDefault: true, elementCount: 427 }
const RUSSIAN_TEXT_SECTION = { title: 'Russian', language: 'Russian', isDefault: false, elementCount: 431 }

function createMediaInfo(sections: TextSection[]): string {
  const textSections = sections.map((section, index) =>
    [
      sections.length === 1 ? 'Text' : `Text #${index + 1}`,
      `ID                                       : ${index + 3}`,
      'Format                                   : ASS',
      'Codec ID                                 : S_TEXT/ASS',
      `Count of elements                        : ${section.elementCount}`,
      `Title                                    : ${section.title}`,
      `Language                                 : ${section.language}`,
      `Default                                  : ${section.isDefault ? 'Yes' : 'No'}`,
      'Forced                                   : No',
    ].join('\n'),
  )
  const video = ['Video', 'ID                                       : 1', 'Format                                   : AVC'].join('\n')
  const audio = ['Audio', 'ID                                       : 2', 'Language                                 : Japanese'].join('\n')
  return [video, audio, ...textSections].join('\n\n')
}

/** The files of this batch have no subtitle attachments. The MediaInfo text of each file holds the tracks of that file. */
function createBatchText(sections: TextSection[]): string {
  return JSON.stringify({
    status: 'complete',
    is_batch: true,
    files: [1, 2].map((number) => ({
      filename: `[SubsPlease] Dan Da Dan - 0${number} (1080p).mkv`,
      processed: true,
      info: { mediainfo: createMediaInfo(sections) },
    })),
  })
}

export const TRACK_LIST_TEXTS = {
  fullRussian: createTrackListText([
    { language_code: 'eng', forced: false },
    { language_code: 'rus', forced: false, name: 'CR_Russian' },
  ]),
  forcedRussian: createTrackListText([
    { language_code: 'eng', forced: false },
    { language_code: 'rus', forced: true },
  ]),
  signsRussian: createTrackListText([
    { language_code: 'eng', forced: false },
    { language_code: 'rus', forced: false, name: 'Signs & Songs' },
  ]),
  cyrillicForcedRussian: createTrackListText([
    { language_code: 'eng', forced: false },
    { language_code: 'rus', forced: false, name: 'Форсированные' },
  ]),
  englishOnly: createTrackListText([{ language_code: 'eng', forced: false, name: 'English subs' }]),
  noSubtitles: createTrackListText([]),
  /** The index has not read the files of the release yet. */
  notRead: JSON.stringify({ status: 'processing', is_batch: false, files: [] }),
  batchEnglishOnly: createBatchText([ENGLISH_TEXT_SECTION]),
  batchWithRussian: createBatchText([ENGLISH_TEXT_SECTION, RUSSIAN_TEXT_SECTION]),
}

export const RSS_TITLES = {
  erai: '[Erai-raws] Dan Da Dan - 03 [1080p CR WEBRip HEVC AAC][MultiSub][5A2E202B]',
  dkb: '[DKB] Dan Da Dan - S02E03 [1080p][HEVC x265 10bit][Multi-Subs][weekly]',
} as const

function createRssItem(nyaaId: number, title: string, size: string): string {
  const infoHash = nyaaId.toString(16).padStart(40, '0')
  return `<item>
    <title>${title.replaceAll('&', '&amp;')}</title>
    <link>https://nyaa.si/download/${nyaaId}.torrent</link>
    <guid isPermaLink="true">https://nyaa.si/view/${nyaaId}</guid>
    <pubDate>Mon, 02 Nov 2026 22:25:45 -0000</pubDate>
    <nyaa:seeders>93</nyaa:seeders>
    <nyaa:leechers>3</nyaa:leechers>
    <nyaa:infoHash>${infoHash}</nyaa:infoHash>
    <nyaa:categoryId>1_2</nyaa:categoryId>
    <nyaa:category>Anime - English-translated</nyaa:category>
    <nyaa:size>${size}</nyaa:size>
  </item>`
}

export const RSS_TEXT = `<rss xmlns:atom="http://www.w3.org/2005/Atom" xmlns:nyaa="https://nyaa.si/xmlns/nyaa" version="2.0">
  <channel>
    <title>Nyaa - "Dan Da Dan" - Torrent File RSS</title>
    ${createRssItem(2190011, RSS_TITLES.erai, '477.0 MiB')}
    ${createRssItem(2190012, RSS_TITLES.dkb, '1.5 GiB')}
  </channel>
</rss>`
