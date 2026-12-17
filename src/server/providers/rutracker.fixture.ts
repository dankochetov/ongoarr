/**
 * Answers of the rutracker forum feed and the rutracker hash list, written by hand. Their form follows the live answers
 * of 2026-11-15. The titles come from the forum feeds of the test set, and the info hashes come from its hash list
 * values.
 */

export const FORUM_ID = 1106

/**
 * Cuts of the live answers for the forum 1106 of 2026-11-15, with the text as the hosts sent it, except that the author names and the user ids are invented. The feed has its
 * first three entries. The hash list has the topics of these entries and one topic with the poster id -1.
 */
export const LIVE_FEED_TEXT = await Bun.file(new URL('./rutracker.feed.fixture.xml', import.meta.url)).text()
export const LIVE_HASH_LIST_TEXT = await Bun.file(new URL('./rutracker.hash-list.fixture.json', import.meta.url)).text()

export const TOPICS = {
  bleach: {
    topicId: '6888081',
    infoHash: '08487E548F739183E664ABF8F2CC57F4BDDAA1B9',
    updated: '2026-10-22T16:08:47+00:00',
    title:
      '[Обновлено] Блич: Тысячелетняя кровавая война — Бедствие (ТВ-2, часть 4) / Bleach: Sennen Kessen-hen - Kashin-tan / Bleach: Thousand-Year Blood War - The Calamity / Bleach 2nd Season Part 4 [TV] [1-9 из 10] [RUS(int), JAP] & [1-6 из 10] [Sub] [2026, приключения, фэнтези, сёнэн, WEB-DL] [1080p] [13.29 GB]',
  },
  sword: {
    topicId: '6918173',
    infoHash: 'B85BC3C2B844EE118279B1D4C63E590D2659B1A9',
    updated: '2026-10-24T21:40:51+00:00',
    title:
      '[Обновлено] О моём перерождении в меч (ТВ-2) / Tensei Shitara Ken Deshita II / Reincarnated as a Sword II (Исихира Синдзи) [TV] [1-4 из 12] [JAP+Sub] [2026, приключения, фэнтези, WEB-DL] [1080p] [3.11 GB]',
  },
  psyren: {
    topicId: '6928534',
    // The hash list of the test set has no value for this topic, so this info hash is invented.
    infoHash: 'AB12AB12AB12AB12AB12AB12AB12AB12AB12AB12',
    updated: '2026-10-26T19:05:12+00:00',
    title:
      'Псайрен / Psyren / Сайрен [TV] [1-4 из 12] [JAP+Sub] [2026, романтика, фантастика, сверхъестественное, триллер, экшен, сёнен, WEB-DL] [720p] [2.75 GB]',
  },
  labyrinthMovie: {
    topicId: '6926562',
    // The hash list of the test set has no value for this topic, so this info hash is invented.
    infoHash: 'CD34CD34CD34CD34CD34CD34CD34CD34CD34CD34',
    updated: '2026-10-22T20:20:57+00:00',
    title:
      'Лабиринт / Meikyuu no Shiori / Labyrinth [Movie] [RUS(int), JAP+Sub] [2025, фантастика, фэнтези, приключения, WEB-DL] [1080p] [Локализованный видеоряд] [1.82 GB]',
  },
} as const

type FeedTopic = { topicId: string; infoHash: string; updated: string; title: string }

export function getTopicUrl(topicId: string): string {
  return `https://rutracker.org/forum/viewtopic.php?t=${topicId}`
}

function escapeXml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}

function createEntry({ topicId, infoHash, updated, title }: FeedTopic): string {
  return `
  <entry>
    <title>${escapeXml(title)}</title>
    <author><name>uploader</name></author>
    <link href="${getTopicUrl(topicId)}"/>
    <link rel="enclosure" href="${escapeXml(`magnet:?xt=urn:btih:${infoHash}&tr=http%3A%2F%2Fbt.t-ru.org%2Fann%3Fmagnet`)}" type="application/x-bittorrent"/>
    <id>tag:rto.feed,${updated.slice(0, 10)}:/t/${topicId}</id>
    <updated>${updated}</updated>
    <category term="f-${FORUM_ID}" label="Онгоинги (HD Video)"/>
  </entry>`
}

export function createFeedText(topics: readonly FeedTopic[]): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Онгоинги (HD Video)</title>
  <link href="https://rutracker.org/forum/viewforum.php?f=${FORUM_ID}"/>
  <id>tag:rto.feed,2000:/f/${FORUM_ID}</id>
  <updated>2026-10-27T17:30:41+00:00</updated>${topics.map(createEntry).join('')}
</feed>`
}

export const FEED_TEXT = createFeedText(Object.values(TOPICS))

/** The hash list of the forum with the given info hash for each topic id. The other columns hold invented values. */
export function createHashListText(infoHashes: Record<string, string>): string {
  return JSON.stringify({
    format: {
      topic_id: [
        'tor_status',
        'seeders',
        'reg_time',
        'tor_size_bytes',
        'keeping_priority',
        'keepers',
        'seeder_last_seen',
        'info_hash',
        'topic_poster',
        'leechers',
      ],
    },
    result: Object.fromEntries(
      Object.entries(infoHashes).map(([topicId, infoHash]) => [
        topicId,
        [2, 15, 1792000000, 3340000000, 1, [], 1793000000, infoHash, 4400, 3],
      ]),
    ),
    total_size_bytes: 3340000000,
    update_time: 1793000000,
  })
}

export const HASH_LIST_TEXT = createHashListText({
  [TOPICS.bleach.topicId]: TOPICS.bleach.infoHash,
  [TOPICS.sword.topicId]: TOPICS.sword.infoHash,
})
