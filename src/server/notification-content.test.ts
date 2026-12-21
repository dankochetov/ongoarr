import { expect, test } from 'bun:test'
import { buildCaptionHtml, buildNotificationContent, buildPlainText } from './notification-content'
import type { NotificationFacts } from './notification-content'
import type { FailedJobNotification, NewContentNotification, NotificationData, StalledSeriesNotification } from './notifications'

const SERIES = { kind: 'series', id: 101 } as const

function episodes(...pairs: [number, number][]): NotificationFacts['episodes'] {
  const totals: [number, number][] = [[0, 4], [1, 9], [2, 12], [3, 24]]
  return { listed: pairs.map(([seasonNumber, episodeNumber]) => ({ seasonNumber, episodeNumber })), seasonTotals: new Map(totals) }
}

function newContent(codes: string[] = [], isReplacement = false): NewContentNotification {
  return { kind: 'newContent', item: SERIES, episodeIds: [], codes, isReplacement }
}

function make(notification: NotificationData, facts: Partial<NotificationFacts> = {}) {
  const content = buildNotificationContent(notification, { title: 'Moonlit Harbor', episodes: null, ...facts })
  return { card: content.card, html: buildCaptionHtml(content.caption), content }
}

test('one new episode', () => {
  const { card, html } = make(newContent(), { episodes: episodes([3, 12]) })
  expect(card).toMatchObject({ status: 'Episode 12', secondLine: 'Season 3', title: 'Moonlit Harbor', color: '#3ddc97' })
  expect(html).toBe('📺 <b>New episode: Moonlit Harbor</b>\n\nEpisode 12 of 24 · Season 3')
})

test('a range in one season and a whole season', () => {
  const range = make(newContent(), { episodes: episodes([1, 4], [1, 5], [1, 6]) })
  expect(range.card).toMatchObject({ status: 'Episodes 4-6', secondLine: 'Season 1' })
  expect(range.html).toBe('📺 <b>New episodes: Moonlit Harbor</b>\n\nEpisodes 4-6 of 9 · Season 1')
  const whole = make(newContent(), { episodes: episodes(...Array.from({ length: 9 }, (_, index): [number, number] => [1, index + 1])) })
  expect(whole.card.status).toBe('Episodes 1-9')
  expect(whole.html).toContain('Episodes 1-9 of 9 · Season 1')
})

test('separate episodes of one season', () => {
  const { card, html } = make(newContent(), { episodes: episodes([1, 3], [1, 5], [1, 9]) })
  expect(card).toMatchObject({ status: '3 episodes', secondLine: 'Season 1' })
  expect(html).toContain('Episodes 3, 5, 9 of 9 · Season 1')
})

test('several seasons give one line for each season', () => {
  const { card, html } = make(newContent(), { episodes: episodes([2, 11], [2, 12], [1, 8], [1, 9]) })
  expect(card).toMatchObject({ status: '4 episodes', secondLine: 'Seasons 1-2' })
  expect(html).toBe('📺 <b>New episodes: Moonlit Harbor</b>\n\n• Season 1: Episodes 8-9 of 9\n• Season 2: Episodes 11-12 of 12')
})

test('season 0 is named Specials', () => {
  const single = make(newContent(), { episodes: episodes([0, 2]) })
  expect(single.card.secondLine).toBe('Specials')
  expect(single.html).toContain('Episode 2 of 4 · Specials')
  const mixed = make(newContent(), { episodes: episodes([0, 1], [1, 1]) })
  expect(mixed.card.secondLine).toBe('Specials, Season 1')
  expect(mixed.html).toContain('• Specials: Episode 1 of 4')
})

test('the stored codes stand in when the episodes cannot be read, and the total is left out', () => {
  const { card, html } = make(newContent(['S03E10-E12']))
  expect(card).toMatchObject({ status: 'Episodes 10-12', secondLine: 'Season 3' })
  expect(html).toBe('📺 <b>New episodes: Moonlit Harbor</b>\n\nEpisodes 10-12 · Season 3')
})

test('a movie says Imported', () => {
  const { card, html } = make({ ...newContent(), item: { kind: 'movie', id: 7 } })
  expect(card).toMatchObject({ status: 'Imported', secondLine: null })
  expect(html).toBe('🎬 <b>Release: Moonlit Harbor</b>')
})

test('a replacement adds a line', () => {
  expect(make(newContent(['S01E01'], true)).html).toBe('📺 <b>New episode: Moonlit Harbor</b>\n\nEpisode 1 · Season 1\nThe file was replaced.')
  expect(make({ ...newContent([], true), item: { kind: 'movie', id: 7 } }).html).toBe('🎬 <b>Release: Moonlit Harbor</b>\n\nThe file was replaced.')
})

const FAILED: FailedJobNotification = { kind: 'failedJobs', item: SERIES, codes: ['S03E12'], failedStep: 'import', failureText: 'Sonarr said no.' }

test('a failed job of a series names the step, the reason and the episodes', () => {
  const { card, html } = make(FAILED)
  expect(card).toMatchObject({ status: 'Import failed', secondLine: 'Episode 12, season 3', color: '#ff7466' })
  expect(html).toBe('❌ <b>Failed job: Moonlit Harbor</b>\n\nThe import failed: Sonarr said no.\nAffected: Episode 12, season 3')
})

test('a failed job of a movie has no episodes', () => {
  const { card, html } = make({ ...FAILED, item: { kind: 'movie', id: 7 }, codes: [], failedStep: 'download' })
  expect(card).toMatchObject({ status: 'Download failed', secondLine: null })
  expect(html).toBe('❌ <b>Failed job: Moonlit Harbor</b>\n\nThe download failed: Sonarr said no.')
})

test('a stalled series keeps both reasons and names the missing episodes', () => {
  const stalled: StalledSeriesNotification = { kind: 'stalledSeries', item: SERIES, codes: ['S17E51', 'S17E52'], hasSources: true }
  const withSources = make(stalled)
  expect(withSources.card).toMatchObject({ status: 'Stalled', secondLine: 'Episodes 51-52, season 17', color: '#ffb547' })
  expect(withSources.html).toBe(
    '⚠️ <b>Stalled series: Moonlit Harbor</b>\n\nEpisodes 51-52 of season 17 are missing. At least one of them aired more than three days ago, and no source changed in that time.',
  )
  expect(make({ ...stalled, codes: ['S02E05'], hasSources: false }).html).toContain('Episode 5 of season 2 is missing. It aired more than three days ago, and the series has no sources.')
})

test('new candidates say how many there are', () => {
  const many = make({ kind: 'newCandidates', item: SERIES, count: 5 })
  expect(many.card).toMatchObject({ status: '5 candidates', secondLine: null, color: '#6cb2ff' })
  expect(many.html).toBe('🔎 <b>New candidates: Moonlit Harbor</b>\n\n5 new candidates. Pick one on the page.')
  const one = make({ kind: 'newCandidates', item: SERIES, count: 1 })
  expect(one.card.status).toBe('1 candidate')
  expect(one.html).toContain('1 new candidate. Pick it on the page.')
})

test('a missing title leaves the title out of the card and the caption', () => {
  const { card, html } = make(newContent(['S01E01']), { title: null })
  expect(card.title).toBeNull()
  expect(html).toBe('📺 <b>New episode</b>\n\nEpisode 1 · Season 1')
})

test('the text of a title is escaped for HTML in the caption only', () => {
  const { card, html } = make(newContent(['S01E01']), { title: 'Tom & <Jerry>' })
  expect(card.title).toBe('Tom & <Jerry>')
  expect(html).toContain('<b>New episode: Tom &amp; &lt;Jerry&gt;</b>')
})

function parseHtml(html: string): string {
  return html.replace(/<\/?b>/g, '').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
}

test('a long failure text is cut so that the parsed caption has at most 1024 characters, and no entity is cut', () => {
  const { content, html } = make({ ...FAILED, failureText: '&<"'.repeat(2000) }, { title: 'Moonlit & Harbor' })
  expect(parseHtml(html).length).toBeLessThanOrEqual(1024)
  expect(content.caption.head).toBe('Failed job: Moonlit & Harbor')
  expect(html).not.toMatch(/&(?!amp;|lt;|gt;|quot;)/)
  expect(html.endsWith('…\nAffected: Episode 12, season 3')).toBe(true)
})

test('a long title is cut after the failure text, and a cut leaves no half of a character', () => {
  const { content, html } = make({ ...FAILED, failureText: '😀'.repeat(900) }, { title: '😀'.repeat(900) })
  const parsed = parseHtml(html)
  expect(parsed.length).toBeLessThanOrEqual(1024)
  expect(parsed).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/)
  expect(content.card.title).toBe('😀'.repeat(900))
})

test('the room for a line below the caption is kept free', () => {
  const content = buildNotificationContent({ ...FAILED, failureText: 'x'.repeat(5000) }, { title: 'Moonlit Harbor', episodes: null }, 101)
  expect(parseHtml(buildCaptionHtml(content.caption)).length).toBeLessThanOrEqual(1024 - 101)
})

test('many season lines become one line when the caption is still too long', () => {
  const listed = Array.from({ length: 120 }, (_, index) => ({ seasonNumber: index + 1, episodeNumber: 1 }))
  const { html } = make(newContent(), { episodes: { listed, seasonTotals: new Map(listed.map(({ seasonNumber }) => [seasonNumber, 10])) }, title: 'T'.repeat(400) })
  expect(parseHtml(html).length).toBeLessThanOrEqual(1024)
  expect(html).toContain('\n\n120 episodes in 120 seasons')
  expect(html).not.toContain('•')
})

test('a few season lines stay as lines', () => {
  expect(make(newContent(), { episodes: episodes([1, 1], [2, 1], [3, 1]) }).html).toContain('• Season 3: Episode 1 of 24')
})

test('several seasons with gaps name the runs of each season', () => {
  const { card, html } = make(newContent(), { episodes: episodes([1, 1], [1, 2], [1, 5], [3, 7]) })
  expect(card).toMatchObject({ status: '4 episodes', secondLine: 'Seasons 1, 3' })
  expect(html).toBe('📺 <b>New episodes: Moonlit Harbor</b>\n\n• Season 1: Episodes 1-2, 5 of 9\n• Season 3: Episode 7 of 24')
})

test('a stored code across a season end states no episode count', () => {
  const { card, html } = make(newContent(['S01E20-S02E01']))
  expect(card).toMatchObject({ status: 'Episodes', secondLine: 'S01E20 to S02E01' })
  expect(html).toBe('📺 <b>New episodes: Moonlit Harbor</b>\n\nEpisodes from episode 20 of season 1 to episode 1 of season 2')
  const failed = make({ ...FAILED, codes: ['S01E20-S02E01'] })
  expect(failed.card.secondLine).toBe('S01E20 to S02E01')
  expect(failed.html).toContain('Affected: Episodes from episode 20 of season 1 to episode 1 of season 2')
})

test('a stalled series across seasons names the count and the seasons', () => {
  const { card, html } = make({ kind: 'stalledSeries', item: SERIES, codes: ['S01E09', 'S02E01'], hasSources: false })
  expect(card.secondLine).toBe('2 episodes, seasons 1-2')
  expect(html).toContain('2 episodes of seasons 1-2 are missing. At least one of them aired more than three days ago, and the series has no sources.')
  const span = make({ kind: 'stalledSeries', item: SERIES, codes: ['S01E20-S02E01'], hasSources: true })
  expect(span.html).toContain('Episodes from episode 20 of season 1 to episode 1 of season 2 are missing.')
})

test('the specials are named with "the specials" after "of"', () => {
  const stalled = make({ kind: 'stalledSeries', item: SERIES, codes: ['S00E02'], hasSources: true })
  expect(stalled.html).toContain('Episode 2 of the specials is missing. It aired')
  expect(stalled.card.secondLine).toBe('Episode 2, specials')
  expect(make({ ...FAILED, codes: ['S00E12'] }).html).toContain('Affected: Episode 12, specials')
  expect(make({ kind: 'stalledSeries', item: SERIES, codes: ['S00E01', 'S01E02'], hasSources: true }).html).toContain('2 episodes of the specials and season 1 are missing.')
})

test('a failed job and a stalled series without codes name no episodes', () => {
  const failed = make({ ...FAILED, codes: [] })
  expect(failed.card.secondLine).toBeNull()
  expect(failed.html).toBe('❌ <b>Failed job: Moonlit Harbor</b>\n\nThe import failed: Sonarr said no.')
  const stalled = make({ kind: 'stalledSeries', item: SERIES, codes: [], hasSources: true })
  expect(stalled.card.secondLine).toBeNull()
  expect(stalled.html).toBe('⚠️ <b>Stalled series: Moonlit Harbor</b>\n\nAn episode is missing. It aired more than three days ago, and no source changed in that time.')
})

test('a title in a script that the card fonts do not cover is left out of the card, and the caption keeps it', () => {
  const kanji = make(newContent(['S01E01']), { title: '鬼滅の刃' })
  expect(kanji.card.title).toBeNull()
  expect(kanji.html).toContain('<b>New episode: 鬼滅の刃</b>')
  expect(make(newContent(['S01E01']), { title: 'Ιστορία' }).card.title).toBeNull()
  expect(make(newContent(['S01E01']), { title: 'Скотт Пилигрим: 2 «часть» & Tōkyō' }).card.title).toBe('Скотт Пилигрим: 2 «часть» & Tōkyō')
})

test('the plain text has no tags, and the link is the last line', () => {
  const { content } = make(newContent(['S01E01']))
  expect(buildPlainText(content.caption, 'https://sync.example.test/library/series/101')).toBe(
    '📺 New episode: Moonlit Harbor\n\nEpisode 1 · Season 1\nhttps://sync.example.test/library/series/101',
  )
  expect(buildPlainText(content.caption, null)).toBe('📺 New episode: Moonlit Harbor\n\nEpisode 1 · Season 1')
})
