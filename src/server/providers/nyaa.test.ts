import { expect, test } from 'bun:test'
import { OwnerError } from '../errors'
import type { NetworkCalls } from './jackett'
import { createNyaaProvider, parseList, parseRss, parseTrackList } from './nyaa'
import {
  DAN_DA_DAN_SEASON_2_ANIDB_ID,
  LIST_TEXT,
  LIST_TITLES,
  LIVE_LIST_TEXT,
  LIVE_RSS_TEXT,
  LIVE_TRACK_LIST_TEXT,
  RECORD_IDS,
  RSS_TEXT,
  RSS_TITLES,
  TRACK_LIST_TEXTS,
} from './nyaa.fixture'

/** No test calls the nyaa index or nyaa. The calls keep each requested address and answer with the text of the case. */
function createCalls(answer: (url: URL) => string | Error) {
  const urls: URL[] = []
  const calls: NetworkCalls = {
    getText: (url) => {
      urls.push(new URL(url))
      const text = answer(new URL(url))
      return text instanceof Error ? Promise.reject(text) : Promise.resolve(text)
    },
    getFile: () => Promise.reject(new Error('The case downloads no file.')),
  }
  return { calls, urls }
}

function answerTrackLists(texts: Record<number, string>) {
  return (url: URL) => texts[Number(url.searchParams.get('id'))] ?? new Error('The case has no track list for this id.')
}

test('every list request goes to feed.animetosho.net and has no key', async () => {
  const { calls, urls } = createCalls((url) => (url.searchParams.has('aid') ? LIST_TEXT : TRACK_LIST_TEXTS.fullRussian))
  const provider = createNyaaProvider(calls)

  await provider.searchById!(DAN_DA_DAN_SEASON_2_ANIDB_ID)
  await provider.getTrackList!(RECORD_IDS.judas)

  expect(urls.map((url) => `${url.origin}${url.pathname}`)).toEqual([
    'https://feed.animetosho.net/json',
    'https://feed.animetosho.net/json',
  ])
  expect(urls.map((url) => Object.fromEntries(url.searchParams))).toEqual([
    { t: 'search', aid: String(DAN_DA_DAN_SEASON_2_ANIDB_ID) },
    { show: 'torrent', id: String(RECORD_IDS.judas) },
  ])
})

test('a list row carries the AniDB id, its track list id and a nyaa link, or a magnet link without a nyaa id', async () => {
  const provider = createNyaaProvider(createCalls(() => LIST_TEXT).calls)

  const rows = await provider.searchById!(DAN_DA_DAN_SEASON_2_ANIDB_ID)

  expect(rows.find((row) => row.title === LIST_TITLES.judas)).toMatchObject({
    provider: 'nyaa',
    topicUrl: 'https://nyaa.si/view/2190004',
    downloadUrl: 'https://nyaa.si/download/2190004.torrent',
    anidbId: DAN_DA_DAN_SEASON_2_ANIDB_ID,
    trackListId: RECORD_IDS.judas,
    seeders: 20,
  })
  expect(rows.find((row) => row.title === LIST_TITLES.rawGroup)?.downloadUrl).toStartWith('magnet:?xt=urn:btih:')
})

test('the RSS feed is read by title in the category 1_2, and its rows have no track list and no AniDB id', async () => {
  const { calls, urls } = createCalls(() => RSS_TEXT)
  const provider = createNyaaProvider(calls)

  const rows = await provider.searchTitle('Dan Da Dan', 'series')

  expect(urls[0]!.host).toBe('nyaa.si')
  expect(Object.fromEntries(urls[0]!.searchParams)).toEqual({ page: 'rss', q: 'Dan Da Dan', c: '1_2', f: '0' })
  expect(rows.map((row) => row.title)).toEqual([RSS_TITLES.erai, RSS_TITLES.dkb])
  expect(rows[0]).toMatchObject({
    downloadUrl: 'https://nyaa.si/download/2190011.torrent',
    topicUrl: 'https://nyaa.si/view/2190011',
    seeders: 93,
    size: 500170752,
  })
  expect(rows.every((row) => row.trackListId === undefined && row.anidbId === undefined)).toBe(true)
})

test('a release with a track list is not asked again, and a release without one is asked at each read', async () => {
  const { calls, urls } = createCalls(
    answerTrackLists({ [RECORD_IDS.judas]: TRACK_LIST_TEXTS.fullRussian, [RECORD_IDS.subsPlease3]: TRACK_LIST_TEXTS.notRead }),
  )
  const provider = createNyaaProvider(calls)

  expect(await provider.getTrackList!(RECORD_IDS.subsPlease3)).toBeNull()
  expect(await provider.getTrackList!(RECORD_IDS.subsPlease3)).toBeNull()
  await provider.getTrackList!(RECORD_IDS.judas)
  expect(await provider.getTrackList!(RECORD_IDS.judas)).toHaveLength(2)

  expect(urls.map((url) => Number(url.searchParams.get('id')))).toEqual([
    RECORD_IDS.subsPlease3,
    RECORD_IDS.subsPlease3,
    RECORD_IDS.judas,
  ])
})

test('after a failed list read, the provider asks for no list until the next round', async () => {
  let isDown = true
  const failure = new OwnerError('feed.animetosho.net answered with the status 503. Try the search again later.')
  const { calls, urls } = createCalls(() => (isDown ? failure : LIST_TEXT))
  const provider = createNyaaProvider(calls)

  await expect(provider.searchById!(DAN_DA_DAN_SEASON_2_ANIDB_ID)).rejects.toThrow(failure.message)
  isDown = false
  await expect(provider.searchById!(DAN_DA_DAN_SEASON_2_ANIDB_ID)).rejects.toThrow(failure.message)
  expect(urls).toHaveLength(1)

  provider.startRound!()

  expect(await provider.searchById!(DAN_DA_DAN_SEASON_2_ANIDB_ID)).toHaveLength(6)
  expect(urls).toHaveLength(2)
})

test('the failure of a list read stops showing after a round without a failed list read', async () => {
  const failure = new OwnerError('feed.animetosho.net answered with the status 503.')
  const provider = createNyaaProvider(createCalls(() => failure).calls)

  await expect(provider.searchById!(DAN_DA_DAN_SEASON_2_ANIDB_ID)).rejects.toThrow(failure.message)
  provider.startRound!()

  expect(provider.getFailedRead!()).toEqual({ readName: 'list by AniDB id', error: failure })

  // The round makes no list read, for example because no anime season has a missing episode.
  provider.startRound!()

  expect(provider.getFailedRead!()).toBeNull()
})

test('the live list gives the nyaa links, the info hash, the seeders and the size of each record', () => {
  const rows = parseList(LIVE_LIST_TEXT, 19427)

  expect(rows.map((row) => [row.trackListId, row.title, row.topicUrl, row.downloadUrl, row.infoHash, row.seeders, row.size])).toEqual([
    [
      618507,
      '[Gecko] Chibi Godzilla Raids Again - S01E105 (ちびゴジラの逆襲; Chibi Godzilla no Gyakushuu 3rd Season) [YTB.WEB-DL 1080P AVC, Opus, SUB][8A43252E]',
      'https://nyaa.si/view/2126560',
      'https://nyaa.si/download/2126560.torrent',
      '15545b0b7f66f07785c4bb1359d22550d5d11efe',
      3,
      47046450,
    ],
    [
      618508,
      '[Gecko] Chibi Godzilla Raids Again - S01E104 (ちびゴジラの逆襲; Chibi Godzilla no Gyakushuu 3rd Season) [YTB.WEB-DL 1080P AVC, Opus, SUB][1C7ABFC3]',
      'https://nyaa.si/view/2126559',
      'https://nyaa.si/download/2126559.torrent',
      '8815e0b188e4a21d2dece884302c65347ec6deb0',
      0,
      26643418,
    ],
  ])
  expect(rows.every((row) => row.anidbId === 19427)).toBe(true)
})

test('the live track list gives the subtitle attachment of its file', () => {
  expect(parseTrackList(LIVE_TRACK_LIST_TEXT)).toEqual([{ languageCode: 'eng', isForced: false, name: 'English' }])
})

test('the subtitle attachments of a file give its tracks instead of its MediaInfo text', () => {
  const record = JSON.parse(LIVE_TRACK_LIST_TEXT)
  record.files[0].attachments[0].info = { ...record.files[0].attachments[0].info, language_code: 'rus', name: 'Russian' }

  expect(parseTrackList(JSON.stringify(record))).toEqual([{ languageCode: 'rus', isForced: false, name: 'Russian' }])
})

test('a file whose MediaInfo text has more subtitle tracks than attachments gives the tracks of its MediaInfo text', () => {
  const record = JSON.parse(LIVE_TRACK_LIST_TEXT)
  record.files[0].info.mediainfo += '\n\nText #2\nID : 4\nFormat : PGS\nLanguage : Russian\nForced : No\n'

  expect(parseTrackList(JSON.stringify(record))).toContainEqual({ languageCode: 'rus', isForced: false, name: null })
})

test('the live RSS feed gives the title, the links, the info hash, the seeders and the size of each item', () => {
  const rows = parseRss(LIVE_RSS_TEXT)

  expect(rows.map((row) => [row.title, row.topicUrl, row.downloadUrl, row.infoHash, row.seeders, row.size])).toEqual([
    [
      '[Erai-raws] Sousou no Frieren 2nd Season [1080p CR WEBRip HEVC AAC][MultiSub] (unofficial batch)',
      'https://nyaa.si/view/2160092',
      'https://nyaa.si/download/2160092.torrent',
      'ef3e7ad1b12bdd9fc341691d8866cd1fa8374a4b',
      49,
      7086696038,
    ],
    [
      "Frieren: Beyond Journey's End (Sousou no Frieren) - S01 (YT WEB-DL 720p VP9 Opus) (Muse/Telesuccess Filipino English dub)",
      'https://nyaa.si/view/2154329',
      'https://nyaa.si/download/2154329.torrent',
      'a47b68971cdb82a4ef05ca239317cdef99bd2ca0',
      17,
      3328599654,
    ],
    [
      '[AUTISM] Sousou no Frieren - S01v2 (BD Remux 1080p AVC FLAC/TrueHD/AAC 2.0/5.1) [Dual-Audio, Multi-Audio, Multi-Sub] (English, 汉语, Filipino, Français, Deutsch, हिंदी, Bahasa Indonesia, Italiano, 한국어, Português, Русский, Español, ภาษาไทย, Tiếng Việt Dubs)',
      'https://nyaa.si/view/2154289',
      'https://nyaa.si/download/2154289.torrent',
      'a3cc9c9d16af2f3c8cfadd51832dee95bf67326b',
      38,
      229029131059,
    ],
  ])
})
