import { expect, test } from 'bun:test'
import { OwnerError } from '../errors'
import { failTheCase } from '../services.fixture'
import { createRutrackerProvider, getForumFeedUrl, getHashListUrl, parseForumFeed, parseHashList } from './rutracker'
import { FEED_TEXT, FORUM_ID, HASH_LIST_TEXT, LIVE_FEED_TEXT, LIVE_HASH_LIST_TEXT, TOPICS, getTopicUrl } from './rutracker.fixture'

const CONFIG = {
  jackettUrl: 'http://jackett:9117',
  jackettApiKey: 'invented-jackett-key',
  jackettRutrackerIndexer: 'rutracker',
  rutrackerForums: [FORUM_ID],
}

test('the feed gives a row for each entry with its topic, its info hash and its forum', () => {
  const rows = parseForumFeed(FEED_TEXT, FORUM_ID)

  expect(rows).toHaveLength(4)
  expect(rows[0]).toEqual({
    provider: 'rutracker',
    title: TOPICS.bleach.title,
    topicUrl: getTopicUrl(TOPICS.bleach.topicId),
    topicKey: `rutracker:${TOPICS.bleach.topicId}`,
    downloadUrl: getTopicUrl(TOPICS.bleach.topicId),
    seeders: null,
    size: null,
    category: FORUM_ID,
    forumId: FORUM_ID,
    infoHash: TOPICS.bleach.infoHash.toLowerCase(),
  })
})

test('a feed answer that is no Atom feed gives an error that names the forum', () => {
  expect(() => parseForumFeed('<html>Checking your browser</html>', FORUM_ID)).toThrow(
    new OwnerError(`The rutracker feed of the forum ${FORUM_ID} did not answer with an Atom feed. The service reads it again in the next round.`),
  )
})

test('the hash list gives the info hash of each topic in lower case', () => {
  expect(parseHashList(HASH_LIST_TEXT, FORUM_ID)).toEqual(
    new Map([
      [TOPICS.bleach.topicId, TOPICS.bleach.infoHash.toLowerCase()],
      [TOPICS.sword.topicId, TOPICS.sword.infoHash.toLowerCase()],
    ]),
  )
})

test('a hash list without an info hash column gives an error', () => {
  const text = JSON.stringify({ format: { topic_id: ['seeders'] }, result: { '1': [3] } })

  expect(() => parseHashList(text, FORUM_ID)).toThrow(OwnerError)
})

test('the provider declares the forum feed and the hash lookup and reads the public addresses of the forum', async () => {
  const askedUrls: string[] = []
  const answers: Record<string, string> = { [getForumFeedUrl(FORUM_ID)]: FEED_TEXT, [getHashListUrl(FORUM_ID)]: HASH_LIST_TEXT }
  const provider = createRutrackerProvider(CONFIG, {
    getFile: failTheCase,
    getText: (url) => {
      askedUrls.push(url)
      return Promise.resolve(answers[url] ?? failTheCase())
    },
  })

  expect(provider.capabilities).toEqual(['titleSearch', 'torrentDownload', 'forumFeed', 'hashLookup'])
  expect(provider.forumIds).toEqual([FORUM_ID])
  expect(await provider.readForumFeed?.(FORUM_ID)).toHaveLength(4)
  expect((await provider.getForumHashes?.(FORUM_ID))?.get(TOPICS.sword.topicId)).toBe(TOPICS.sword.infoHash.toLowerCase())
  expect(askedUrls).toEqual([
    'https://feed.rutracker.cc/atom/f/1106.atom',
    'https://api.rutracker.cc/v1/static/pvc/f/1106',
  ])
})

test('the live feed gives the topic, the title and the info hash of each entry', () => {
  const rows = parseForumFeed(LIVE_FEED_TEXT, FORUM_ID)

  expect(rows.map((row) => [row.topicKey, row.title, row.infoHash, row.forumId])).toEqual([
    [
      'rutracker:6915106',
      "[Обновлено] Переродившись в аристократа, я стану успешным благодаря навыку оценки (ТВ-3) / Tensei Kizoku, Kantei Skill de Nariagaru 3 / As a Reincarnated Aristocrat, I'll Use My Appraisal Skill to Rise in the World 3rd Season [TV] [1-8 из 12] [RUS(ext), JAP+Sub] [2026, фэнтези, WEB-DL] [1080p] [11.09 GB]",
      '6bea3d6124c6524ec2cd5bc116d88b929a020dc4',
      FORUM_ID,
    ],
    [
      'rutracker:6921574',
      '[Обновлено] Драконий жемчуг: Супер — Бирус / Dragon Ball Super: Beerus / Драгон Болл: Супер — Бирус / Дрэгон Болл: Супер — Бирус [TV] [6 из 19] [JAP+Sub] [2026, сёнэн, приключения, WEB-DL] [1080p] [3.41 GB]',
      '463671ffa7fee578bdeb730c2900351666ddcec8',
      FORUM_ID,
    ],
    [
      'rutracker:6938421',
      "Герб демонов / Demons' Crest / Devils' Crest [ONA] [01-02 из XX] [RUS(int), JAP+Sub] [2026, экшен, приключения, фэнтези, WEB-DL] [1080p] [1.74 GB]",
      '951a35105bae2076e4bca8973790196190b2cb2a',
      FORUM_ID,
    ],
  ])
  expect(rows[2]).toMatchObject({ topicUrl: 'https://rutracker.org/forum/viewtopic.php?t=6938421', seeders: null, size: null })
})

test('the live hash list gives the info hash of each topic in lower case', () => {
  expect(parseHashList(LIVE_HASH_LIST_TEXT, FORUM_ID)).toEqual(
    new Map([
      ['6915106', '6bea3d6124c6524ec2cd5bc116d88b929a020dc4'],
      ['6917385', '20fbfd45e8a552ec356685f8c98ebb539356f645'],
      ['6921574', '463671ffa7fee578bdeb730c2900351666ddcec8'],
      ['6938421', '951a35105bae2076e4bca8973790196190b2cb2a'],
    ]),
  )
})
