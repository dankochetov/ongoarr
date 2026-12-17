import { expect, test } from 'bun:test'
import type { FollowedSeries, Source, Strip } from './api'
import {
  getCardMeta,
  getCellTooltip,
  getEpisodeSourceNote,
  getEventTexts,
  getFailedJobKey,
  getMarkIndex,
  getSourceDetailsKey,
  getSourceFacts,
  getSourceMeta,
  getNyaaIndex,
  getSourceMoves,
  getSourcesHelperText,
  getStalledDays,
  getStripSummary,
  getStripView,
  isCellKeyOfSeries,
} from './cards'
import { atLocalTime } from './stories/state-fixture'

type StripEpisode = Strip['episodes'][number]

const NOW = new Date(2026, 9, 13, 8, 0)

function createEpisode(number: number, fields: Partial<StripEpisode> = {}): StripEpisode {
  return {
    number,
    status: 'have',
    airTime: atLocalTime(2026, 9, number, 17, 30),
    winnerName: null,
    leadHours: null,
    runnerUpName: null,
    sourcesWith: 0,
    sourcesTotal: 0,
    ...fields,
  }
}

/** The episodes with the numbers air on the days of October 2026 that the list names, at 17:30. */
function createEpisodesByDay(days: (number | null)[]): StripEpisode[] {
  return days.map((day, index) =>
    createEpisode(index + 1, { airTime: day === null ? null : atLocalTime(2026, 10, day, 17, 30) }),
  )
}

test('the mark stands before the first episode that has not aired', () => {
  // The episodes 1 to 8 aired before 13 October, and the episodes 9 to 12 air later.
  const episodes = createEpisodesByDay([1, 2, 3, 4, 5, 6, 7, 8, 14, 15, 16, 17])

  expect(getMarkIndex(episodes, NOW)).toBe(8)
})

test('a strip whose first episode has not aired has no mark', () => {
  expect(getMarkIndex(createEpisodesByDay([14, 15, 16]), NOW)).toBeNull()
})

test('a strip whose episodes all aired has no mark', () => {
  expect(getMarkIndex(createEpisodesByDay([1, 2, 3]), NOW)).toBeNull()
  expect(getMarkIndex([], NOW)).toBeNull()
})

test('an episode without an air date counts as not aired', () => {
  expect(getMarkIndex(createEpisodesByDay([1, 2, null, 4]), NOW)).toBe(2)
  expect(getMarkIndex(createEpisodesByDay([null, 2]), NOW)).toBeNull()
})

test('the mark moves with the clock, without a new state answer', () => {
  const episodes = createEpisodesByDay([1, 2, 3, 4, 5, 6, 7, 8, 14, 15, 16, 17])
  const afterEpisodeNine = new Date(2026, 9, 14, 17, 31)

  expect(getMarkIndex(episodes, afterEpisodeNine)).toBe(9)
})

test('an episode that airs in this moment has aired', () => {
  const episodes = createEpisodesByDay([1, 13, 14])

  expect(getMarkIndex(episodes, new Date(2026, 9, 13, 17, 30))).toBe(2)
  expect(getMarkIndex(episodes, new Date(2026, 9, 13, 17, 29))).toBe(1)
})

test('the summary of a strip counts the episodes of each status in the order of the legend', () => {
  const statuses = ['unmonitored', 'upcoming', 'missing', 'have', 'downloading', 'have', 'upcoming'] as const
  const episodes = [...statuses, 'upcoming' as const].map((status, index) => createEpisode(index + 1, { status }))

  expect(getStripSummary(2, episodes)).toBe(
    'Season 2: 2 in Sonarr, 1 downloading, 1 missing, 3 not aired yet, 1 not monitored',
  )
})

test('the summary of a strip leaves out a status without an episode and names the specials', () => {
  const episodes = [createEpisode(1), createEpisode(2), createEpisode(3, { status: 'missing' })]

  expect(getStripSummary(0, episodes)).toBe('Specials: 2 in Sonarr, 1 missing')
})

test('the tooltip of an aired episode has the code, the air time and the status label', () => {
  const episode = createEpisode(3, { status: 'missing', airTime: atLocalTime(2026, 10, 9, 17, 30) })

  expect(getCellTooltip(2, episode, NOW)).toEqual({ title: 'S02E03', body: 'Aired Fri 9 Oct, 17:30. Missing' })
})

test('the tooltip of a later episode says when it airs', () => {
  const episode = createEpisode(12, { status: 'upcoming', airTime: atLocalTime(2026, 10, 18, 15, 47) })

  expect(getCellTooltip(0, episode, NOW)).toEqual({ title: 'S00E12', body: 'Airs Sun 18 Oct, 15:47. Not aired yet' })
})

test('the tooltip of an episode of another year prints the year', () => {
  const episode = createEpisode(1, { airTime: atLocalTime(2025, 10, 18, 15, 47) })

  expect(getCellTooltip(1, episode, NOW).body).toBe('Aired Sat 18 Oct 2025, 15:47. In Sonarr')
})

test('an air time that is no date counts as no air date', () => {
  const episode = createEpisode(3, { status: 'upcoming', airTime: 'soon' })

  expect(getCellTooltip(1, episode, NOW).body).toBe('No air date yet. Not aired yet')
  expect(getMarkIndex([createEpisode(1), createEpisode(2), episode], NOW)).toBe(2)
})

test('the summary of a strip without an episode says so', () => {
  expect(getStripSummary(1, [])).toBe('Season 1: no episodes')
})

test('the tooltip of an episode without an air date gives no date', () => {
  const episode = createEpisode(8, { status: 'upcoming', airTime: null })

  expect(getCellTooltip(1, episode, NOW)).toEqual({ title: 'S01E08', body: 'No air date yet. Not aired yet' })
})

test('the source note of an episode in Sonarr names the source that delivered it', () => {
  expect(getEpisodeSourceNote(createEpisode(1, { winnerName: 'rutracker' }))).toBe('from rutracker')
})

test('the source note of a downloading episode names the source of the running job', () => {
  const episode = createEpisode(1, { status: 'downloading', winnerName: 'nyaa' })

  expect(getEpisodeSourceNote(episode)).toBe('from nyaa')
})

test('the source note gives the lead in hours before the runner-up', () => {
  const episode = createEpisode(1, { winnerName: 'rutracker', runnerUpName: 'exampletracker', leadHours: 3 })

  expect(getEpisodeSourceNote(episode)).toBe('from rutracker, 3 h before exampletracker')
})

test('a lead of 0 hours gives the note same check as', () => {
  const episode = createEpisode(1, { winnerName: 'rutracker', runnerUpName: 'exampletracker', leadHours: 0 })

  expect(getEpisodeSourceNote(episode)).toBe('from rutracker, same check as exampletracker')
})

test('two sources of one site are named with their rank', () => {
  const episode = createEpisode(1, { winnerName: 'rutracker #2', runnerUpName: 'rutracker #1', leadHours: 5 })

  expect(getEpisodeSourceNote(episode)).toBe('from rutracker #2, 5 h before rutracker #1')
})

test('the source note of a missing episode with several sources counts the sources that have it', () => {
  const episode = createEpisode(1, { status: 'missing', sourcesWith: 1, sourcesTotal: 2 })

  expect(getEpisodeSourceNote(episode)).toBe('1 of 2 sources have it')
})

test.each([
  ['a missing episode with one source', { status: 'missing', sourcesWith: 0, sourcesTotal: 1 }],
  ['a missing episode without a source', { status: 'missing', sourcesWith: 0, sourcesTotal: 0 }],
  ['an episode in Sonarr without a winner', { status: 'have', sourcesWith: 2, sourcesTotal: 2 }],
  ['an episode that has not aired', { status: 'upcoming', sourcesWith: 0, sourcesTotal: 2 }],
  ['an episode that is not monitored', { status: 'unmonitored', sourcesWith: 0, sourcesTotal: 2 }],
  ['an episode that has not aired but has a winner name', { status: 'upcoming', winnerName: 'rutracker' }],
  ['an episode that is not monitored but has a winner name', { status: 'unmonitored', winnerName: 'rutracker' }],
] as const)('the source note of %s is empty', (_case, fields) => {
  expect(getEpisodeSourceNote(createEpisode(1, fields))).toBe('')
})

test('the tooltip of an episode in Sonarr has the source note after the status label', () => {
  const episode = createEpisode(3, {
    airTime: atLocalTime(2026, 10, 9, 17, 30),
    winnerName: 'rutracker',
    runnerUpName: 'exampletracker',
    leadHours: 3,
  })

  expect(getCellTooltip(2, episode, NOW)).toEqual({
    title: 'S02E03',
    body: 'Aired Fri 9 Oct, 17:30. In Sonarr. From rutracker, 3 h before exampletracker',
  })
})

test('the tooltip of a missing episode says how many sources have it and promises no download', () => {
  const episode = createEpisode(3, {
    status: 'missing',
    airTime: atLocalTime(2026, 10, 9, 17, 30),
    sourcesWith: 1,
    sourcesTotal: 2,
  })

  const { body } = getCellTooltip(2, episode, NOW)

  expect(body).toBe('Aired Fri 9 Oct, 17:30. Missing. 1 of 2 sources have it')
  expect(body).not.toMatch(/download|next check/i)
})

test('the stalled banner counts whole days from the time that the state answer reports', () => {
  const series = createSeries({ isStalled: true, stalledSince: atLocalTime(2026, 10, 8, 19, 5) })

  expect(getStalledDays(series, NOW)).toBe(4)
})

test('the days of the stalled banner do not come from the newest change of a source', () => {
  const sources = [createSource({ changedAt: atLocalTime(2026, 10, 12, 8, 0) })]
  const series = createSeries({ isStalled: true, stalledSince: atLocalTime(2026, 10, 7, 8, 0), sources })

  expect(getStalledDays(series, NOW)).toBe(6)
})

test.each([
  ['is not stalled', { isStalled: false, stalledSince: atLocalTime(2026, 10, 8, 19, 5) }],
  ['has no time from which it is stalled', { isStalled: true, stalledSince: null }],
] as const)('a followed series that %s has no days of a stalled banner', (_case, fields) => {
  expect(getStalledDays(createSeries(fields), NOW)).toBeNull()
})

function createSource(fields: Partial<Source> = {}): Source {
  return {
    id: 1,
    siteName: 'exampletracker',
    label: 'exampletracker',
    name: 'Moonlit Harbor S01 1080p',
    topicUrl: null,
    infoHash: null,
    priority: 1,
    isPaused: false,
    error: null,
    needsMappingCheck: false,
    isStalled: false,
    checkedAt: atLocalTime(2026, 10, 13, 7, 30),
    changedAt: atLocalTime(2026, 10, 11, 7, 0),
    newestEpisode: null,
    winCount: 0,
    addedReason: null,
    ...fields,
  }
}

function createSeries(fields: Partial<FollowedSeries>): FollowedSeries {
  return {
    seriesId: 101,
    title: 'Moonlit Harbor',
    nyaa: null,
    seasons: [1],
    strips: [],
    missingCodes: [],
    isStalled: false,
    stalledSince: null,
    isAllPaused: false,
    failingSourceCount: 0,
    candidates: [],
    checkedAt: atLocalTime(2026, 10, 13, 7, 30),
    sources: [createSource()],
    ...fields,
  }
}

test('the meta line of a card names the seasons, the number of topic sources and the newest check', () => {
  const sources = [createSource(), createSource({ id: 2 }), createSource({ id: 3 })]
  const series = createSeries({ seasons: [0, 2], sources })

  expect(getCardMeta(series, NOW)).toEqual(['Specials, Season 2', '3 topic sources', 'Checked 30 min ago'])
})

test('the meta line says 1 topic source for one source and Not checked yet without a check', () => {
  const series = createSeries({ checkedAt: null })

  expect(getCardMeta(series, NOW)).toEqual(['Season 1', '1 topic source', 'Not checked yet'])
})

test('the meta line of a card without a topic source says 0 topic sources', () => {
  expect(getCardMeta(createSeries({ sources: [] }), NOW)).toEqual(['Season 1', '0 topic sources', 'Checked 30 min ago'])
})

test('the meta line of a card without a season has no part for the seasons', () => {
  expect(getCardMeta(createSeries({ seasons: [] }), NOW)).toEqual(['1 topic source', 'Checked 30 min ago'])
})

test('the helper text of the sources block depends on the number of sources', () => {
  expect(getSourcesHelperText(1)).toBe('Add a second topic to get each new episode from the tracker that has it first.')
  expect(getSourcesHelperText(2)).toBe(
    'Each new episode downloads from the source that has it first. A tie goes to the source with the higher priority, and then to the source with the higher rank.',
  )
})

test('a normal source row says when the source was checked and when it changed', () => {
  expect(getSourceMeta(createSource(), NOW)).toEqual({
    warning: null,
    texts: ['Checked 30 min ago', 'Changed 2 d ago'],
  })
})

test('a source that was never checked says so', () => {
  expect(getSourceMeta(createSource({ checkedAt: null }), NOW)).toEqual({ warning: null, texts: ['Not checked yet'] })
})

test('a source whose last check failed has a warning and the time of the check', () => {
  const source = createSource({ error: 'The tracker answered with the status 503.' })

  expect(getSourceMeta(source, NOW)).toEqual({ warning: 'The last check failed', texts: ['Checked 30 min ago'] })
})

test('a stalled source has the warning with the days since its last change, and the time of the check', () => {
  const source = createSource({ isStalled: true, changedAt: atLocalTime(2026, 10, 8, 19, 5) })

  expect(getSourceMeta(source, NOW)).toEqual({ warning: 'No change for 4 days', texts: ['Checked 30 min ago'] })
})

test('a stalled source that was never checked says so', () => {
  const source = createSource({ isStalled: true, changedAt: atLocalTime(2026, 10, 8, 19, 5), checkedAt: null })

  expect(getSourceMeta(source, NOW)).toEqual({ warning: 'No change for 4 days', texts: ['Not checked yet'] })
})

test('a stalled source whose last check failed shows only the failed check', () => {
  const source = createSource({ isStalled: true, error: 'The tracker answered with the status 503.' })

  expect(getSourceMeta(source, NOW)).toEqual({ warning: 'The last check failed', texts: ['Checked 30 min ago'] })
})

test.each([
  ['with a good last check', {}],
  ['whose last check failed', { error: 'The tracker answered with the status 503.' }],
  ['that was never checked', { checkedAt: null }],
  ['that is stalled', { isStalled: true }],
])('a disabled source %s says only that new episodes are skipped', (_case, fields) => {
  expect(getSourceMeta(createSource({ ...fields, isPaused: true }), NOW)).toEqual({
    warning: null,
    texts: ['Disabled. New episodes from this topic are skipped.'],
  })
})

test('the facts of the one source of a series have the newest episode and no wins', () => {
  const source = createSource({ newestEpisode: { seasonNumber: 2, episodeNumber: 10 }, winCount: 4 })

  expect(getSourceFacts(source, 1)).toEqual([{ value: 'S02E10', caption: 'newest' }])
})

test('the facts of a source among several sources have the number of wins', () => {
  const source = createSource({ newestEpisode: { seasonNumber: 0, episodeNumber: 3 }, winCount: 4 })

  expect(getSourceFacts(source, 2)).toEqual([
    { value: 'S00E03', caption: 'newest' },
    { value: '4', caption: 'wins' },
  ])
})

test('a source without a newest episode says No episode yet, and the caption of one win is singular', () => {
  expect(getSourceFacts(createSource({ winCount: 1 }), 3)).toEqual([
    { value: 'No episode yet', caption: 'newest' },
    { value: '1', caption: 'win' },
  ])
  expect(getSourceFacts(createSource({ winCount: 0 }), 3)[1]).toEqual({ value: '0', caption: 'wins' })
})

test('the key of a cell belongs to its series, and not to a series whose id starts with the same digits', () => {
  expect(isCellKeyOfSeries('101:S01E06', 101)).toBe(true)
  expect(isCellKeyOfSeries('101:S01E06', 10)).toBe(false)
  expect(isCellKeyOfSeries('101:S01E06', 1)).toBe(false)
  expect(isCellKeyOfSeries('10:S01E06', 101)).toBe(false)
})

test('a source row and a failed job banner with the same id keep their open state under different keys', () => {
  expect(getFailedJobKey(5)).not.toBe(getSourceDetailsKey(5))
  expect(getFailedJobKey(5)).not.toBe(getFailedJobKey(6))
})

const priorities = (...values: number[]) => values.map((priority) => ({ priority }))

test.each([
  ['before the sources with a lower priority', [5, 3, 1], 4, 1],
  ['after the sources with the same priority', [5, 3, 3, 1], 3, 3],
  ['after every source with a higher priority', [5, 3], 0, 2],
  ['at the first place when every source has a lower priority', [5, 3], 9, 0],
  ['after every source when all of them have its priority', [2, 2], 2, 2],
  ['alone when the series has no topic source', [], 0, 0],
])('the nyaa row stands %s', (_case, values, nyaaPriority, expected) => {
  expect(getNyaaIndex(priorities(...values), nyaaPriority)).toBe(expected)
})

test('a source has move actions only when another topic source has its priority, and the group ends are disabled', () => {
  const sources = priorities(5, 3, 3, 3, 1)

  expect(sources.map((_source, index) => getSourceMoves(sources, index))).toEqual([
    null,
    { canMoveUp: false, canMoveDown: true },
    { canMoveUp: true, canMoveDown: true },
    { canMoveUp: true, canMoveDown: false },
    null,
  ])
})

test('two sources with the same priority can move toward each other only', () => {
  const sources = priorities(2, 2)

  expect(getSourceMoves(sources, 0)).toEqual({ canMoveUp: false, canMoveDown: true })
  expect(getSourceMoves(sources, 1)).toEqual({ canMoveUp: true, canMoveDown: false })
})

test('a source alone in the list has no move actions', () => {
  expect(getSourceMoves(priorities(1), 0)).toBeNull()
})

test('the helper text of a series without a topic source does not say that the series has no sources', () => {
  expect(getSourcesHelperText(0)).toBe(
    'The series has no topic source. Add a topic to download new episodes automatically.',
  )
})

test.each([
  [true, 'Aired Sat 18 Oct 2025, 15:47. In Sonarr. Watched'],
  [false, 'Aired Sat 18 Oct 2025, 15:47. In Sonarr'],
  [undefined, 'Aired Sat 18 Oct 2025, 15:47. In Sonarr'],
] as const)('the tooltip of an episode with isWatched %p has the text Watched only for true', (isWatched, body) => {
  const episode = createEpisode(8, { airTime: atLocalTime(2025, 10, 18, 15, 47), isWatched })

  expect(getCellTooltip(1, episode, NOW).body).toBe(body)
})

test('the text Watched stands before the source note, and it changes no summary of a strip', () => {
  const airTime = atLocalTime(2026, 10, 9, 17, 30)
  const watched = createEpisode(3, { airTime, isWatched: true, winnerName: 'rutracker' })
  const unseen = createEpisode(3, { airTime, winnerName: 'rutracker' })

  expect(getCellTooltip(2, watched, NOW).body).toBe('Aired Fri 9 Oct, 17:30. In Sonarr. Watched. From rutracker')
  expect(getCellTooltip(2, unseen, NOW).body).toBe('Aired Fri 9 Oct, 17:30. In Sonarr. From rutracker')
  expect(getStripSummary(2, [watched, createEpisode(4, { isWatched: true })])).toBe(
    getStripSummary(2, [unseen, createEpisode(4)]),
  )
})

test('the strip view and the event texts carry the watched state', () => {
  const episode = createEpisode(5, { airTime: atLocalTime(2026, 10, 5, 17, 30), isWatched: true })

  expect(getStripView(1, [episode], NOW).episodes[0]).toMatchObject({
    isWatched: true,
    tooltipBody: 'Aired Mon 5 Oct, 17:30. In Sonarr. Watched',
  })
  const texts = getEventTexts('Moonlit Harbor', 1, { ...episode, airTime: atLocalTime(2026, 10, 5, 17, 30) }, NOW, 'UTC')
  expect(texts.ariaLabel.match(/Watched/g)).toHaveLength(1)
})
