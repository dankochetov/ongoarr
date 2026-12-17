import { describe, expect, test } from 'bun:test'
import { createInventedJellyfin } from './jellyfin.fixture'
import type { InventedItem } from './jellyfin.fixture'
import { createPageWatchStates } from './page-watch-states'
import { trackPageReads } from './page-watch-states.fixture'
import { createServices } from './services.fixture'

const MINUTE = 60 * 1000
const EPISODE = { seasonNumber: 1, episodeNumber: 1 }

function createItem(isFinished: boolean): InventedItem {
  return { season: 1, number: 1, userData: { 'user-1': { Played: isFinished } } }
}

/** Two series in Jellyfin. The first TVDB id has a finished episode, the second has an unwatched one. */
function createCase() {
  const clock = { time: Date.parse('2026-10-13T08:00:00Z') }
  const jellyfin = createInventedJellyfin({
    userIds: ['user-1'],
    series: [
      { id: 'item-a', tvdbId: '555', items: [createItem(true)] },
      { id: 'item-b', tvdbId: '556', items: [createItem(false)] },
    ],
  })
  const { services, logEntries } = createServices({ now: () => new Date(clock.time), jellyfin: jellyfin.client })
  const reads = trackPageReads(services)
  const store = createPageWatchStates(services)
  const warnings = () => logEntries.filter((entry) => entry.level === 'warning').map((entry) => entry.message)
  const advance = (milliseconds: number) => {
    clock.time += milliseconds
  }
  return { store, reads, jellyfin, logEntries, warnings, advance }
}

describe('the kept states and the entries', () => {
  test.each([
    [4, 'watched', 1],
    [6, 'watched', 2],
    [70, undefined, 2],
  ] as const)(
    'after %d minutes without a request the answer has %s, and Jellyfin was read %d times',
    async (minutes, expected, readCount) => {
      const { store, reads, advance } = createCase()
      store.get(1, 555)
      await reads.settle()
      expect(store.get(1, 555)?.(EPISODE)).toBe('watched')

      advance(minutes * MINUTE)

      expect(store.get(1, 555)?.(EPISODE)).toBe(expected)
      await reads.settle()
      expect(reads.getStartedCount()).toBe(readCount)
    },
  )

  test('the states end one hour after the last good read, also while the page asks and the reads fail', async () => {
    const { store, reads, jellyfin, advance } = createCase()
    store.get(1, 555)
    await reads.settle()
    jellyfin.answers.failingEndpoint = 'Users'

    const answers: (string | undefined)[] = []
    for (let minute = 1; minute <= 61; minute += 1) {
      advance(MINUTE)
      answers[minute] = store.get(1, 555)?.(EPISODE)
      await reads.settle()
    }

    expect(answers[59]).toBe('watched')
    expect(answers[60]).toBeUndefined()
  })

  test.each([
    [30, 1],
    [61, 2],
  ])('a series that nobody asked for during %d minutes logs its error %d times in all', async (minutes, lineCount) => {
    const { store, reads, jellyfin, warnings, advance } = createCase()
    jellyfin.answers.failingEndpoint = 'Users'
    store.get(1, 555)
    await reads.settle()
    advance(minutes * MINUTE)

    store.get(1, 555)
    await reads.settle()

    expect(reads.getStartedCount()).toBe(2)
    expect(warnings()).toHaveLength(lineCount)
  })
})

describe('the TVDB id of a series', () => {
  test('a new id starts without the states of the old id, and its read starts at once', async () => {
    const { store, reads, advance } = createCase()
    store.get(1, 555)
    await reads.settle()
    advance(MINUTE)

    expect(store.get(1, 556)).toBeUndefined()
    await reads.settle()

    expect(reads.getStartedCount()).toBe(2)
    expect(store.get(1, 556)?.(EPISODE)).toBe('unwatched')
  })

  test('the answer of an old read that ends after the change of the id changes nothing', async () => {
    const { store, reads, jellyfin, advance } = createCase()
    let release = () => {}
    jellyfin.answers.holdAnswers = new Promise<void>((resolve) => {
      release = resolve
    })
    store.get(1, 555)
    await reads.waitForStarts(1)
    advance(MINUTE)
    expect(store.get(1, 556)).toBeUndefined()

    release()
    await reads.settle()

    expect(store.get(1, 556)?.(EPISODE)).toBe('unwatched')
    expect(reads.getStartedCount()).toBe(2)
    expect(reads.getMaxActiveCount()).toBe(1)
  })

  test('a change of the id and back while the first read runs gives one more read for the first id', async () => {
    const { store, reads, jellyfin, advance } = createCase()
    let release = () => {}
    jellyfin.answers.holdAnswers = new Promise<void>((resolve) => {
      release = resolve
    })
    store.get(1, 555)
    await reads.waitForStarts(1)
    advance(MINUTE)
    expect(store.get(1, 556)).toBeUndefined()
    expect(store.get(1, 555)).toBeUndefined()

    release()
    await reads.settle()

    expect(store.get(1, 555)?.(EPISODE)).toBe('watched')
    expect(reads.getStartedCount()).toBe(2)
    expect(reads.getMaxActiveCount()).toBe(1)
  })

  test('a series without an id shows nothing, and a later id does not get the old states', async () => {
    const { store, reads, advance } = createCase()
    store.get(1, 555)
    await reads.settle()
    advance(MINUTE)

    expect(store.get(1, null)).toBeUndefined()
    expect(store.get(1, 555)).toBeUndefined()
    await reads.settle()

    expect(reads.getStartedCount()).toBe(2)
    expect(store.get(1, 555)?.(EPISODE)).toBe('watched')
  })
})

describe('the log lines of failed reads', () => {
  test('a problem of one series is logged one time, also when the other series is read well between its failures', async () => {
    const { store, reads, jellyfin, warnings, advance } = createCase()
    // Only the episode list of the item 'item-a' fails.
    jellyfin.answers.failingEndpoint = 'Shows/item-a'
    const readBoth = async () => {
      advance(5 * MINUTE)
      store.get(1, 555)
      store.get(2, 556)
      await reads.settle()
    }

    for (let interval = 1; interval <= 4; interval += 1) await readBoth()

    expect(reads.getStartedCount()).toBe(8)
    expect(warnings()).toHaveLength(1)
    expect(warnings()[0]).toStartWith('Jellyfin could not be read for the checkmarks of the series with the TVDB id 555,')
    expect(warnings()[0]).toContain('Jellyfin answered 500 to Shows/item-a/Episodes')
    expect(warnings()[0]).toContain('Check JELLYFIN_URL')

    // A good read of the series clears its problem, so the same problem is logged again later.
    jellyfin.answers.failingEndpoint = undefined
    await readBoth()
    jellyfin.answers.failingEndpoint = 'Shows/item-a'
    await readBoth()
    expect(warnings()).toHaveLength(2)

    // Another text of the series is logged.
    jellyfin.answers.failingEndpoint = 'Users'
    await readBoth()
    expect(warnings()).toHaveLength(4)
  })

  test('a changed item id in the error text is the same problem, and it is logged one time', async () => {
    const { store, reads, jellyfin, warnings, advance } = createCase()
    jellyfin.answers.failingEndpoint = 'Shows/item-a'
    store.get(1, 555)
    await reads.settle()

    jellyfin.answers.series[0]!.id = 'item-c'
    jellyfin.answers.failingEndpoint = 'Shows/item-c'
    advance(5 * MINUTE)
    store.get(1, 555)
    await reads.settle()

    expect(reads.getStartedCount()).toBe(2)
    expect(warnings()).toHaveLength(1)
  })
})
