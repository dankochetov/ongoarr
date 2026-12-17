import { expect, test } from 'bun:test'
import {
  countWholeDays,
  formatDateTime,
  formatDayCount,
  formatEpisodeCount,
  formatEpisodeLabel,
  formatFileCount,
  formatReleaseDate,
  formatRelativeTime,
  formatSeasonLabel,
  formatSeasonName,
  formatSize,
  formatVideoCount,
  getSeriesTitle,
} from './formats'
import { atLocalTime } from './stories/state-fixture'

const NOW = new Date('2026-10-13T08:00:00Z')

test.each([
  ['2026-10-13T07:59:01+00:00', 'just now'],
  ['2026-10-13T07:59:00+00:00', '1 min ago'],
  ['2026-10-13T07:01:00+00:00', '59 min ago'],
  ['2026-10-13T07:00:01+00:00', '59 min ago'],
  ['2026-10-13T07:00:00+00:00', '1 h ago'],
  ['2026-10-12T09:00:00+00:00', '23 h ago'],
  ['2026-10-12T08:00:01+00:00', '23 h ago'],
  ['2026-10-12T08:00:00+00:00', '1 d ago'],
  ['2026-10-03T08:00:00+00:00', '10 d ago'],
])('the time %p is printed as %p at 08:00 on 2026-10-13', (time, text) => {
  expect(formatRelativeTime(time, NOW)).toBe(text)
})

test('a time of this moment and a time after the clock of the page are printed as just now', () => {
  expect(formatRelativeTime('2026-10-13T08:00:00+00:00', NOW)).toBe('just now')
  expect(formatRelativeTime('2026-10-13T08:00:05+00:00', NOW)).toBe('just now')
})

test.each([
  [1500000000, '1.5 GB'],
  [1000000000, '1.0 GB'],
  [999999999, '1000 MB'],
  [1000000, '1 MB'],
  [999999, '1000 KB'],
  [1499, '1 KB'],
  [0, '0 KB'],
])('a size of %p bytes is printed as %p', (bytes, text) => {
  expect(formatSize(bytes)).toBe(text)
})

test('one file is counted in the singular, and every other number of files in the plural', () => {
  expect(formatFileCount(1)).toBe('1 file')
  expect(formatFileCount(0)).toBe('0 files')
  expect(formatFileCount(12)).toBe('12 files')
})

test('one video is counted in the singular, and every other number of videos in the plural', () => {
  expect(formatVideoCount(1)).toBe('1 video')
  expect(formatVideoCount(0)).toBe('0 videos')
  expect(formatVideoCount(24)).toBe('24 videos')
})

test('one episode is counted in the singular, and every other number of episodes in the plural', () => {
  expect(formatEpisodeCount(1)).toBe('1 episode')
  expect(formatEpisodeCount(0)).toBe('0 episodes')
  expect(formatEpisodeCount(12)).toBe('12 episodes')
})

test('a season is named Season N, and season 0 is named Specials', () => {
  expect(formatSeasonName(2)).toBe('Season 2')
  expect(formatSeasonName(10)).toBe('Season 10')
  expect(formatSeasonName(0)).toBe('Specials')
})

test('a followed series without a title in the state answer prints Unknown series', () => {
  expect(getSeriesTitle(null)).toBe('Unknown series')
  expect(getSeriesTitle('Moonlit Harbor')).toBe('Moonlit Harbor')
})

const LOCAL_NOW = new Date(2026, 9, 13, 8, 0)

test.each([
  [atLocalTime(2026, 10, 18, 15, 47), 'Sun 18 Oct, 15:47'],
  [atLocalTime(2026, 10, 9, 17, 30), 'Fri 9 Oct, 17:30'],
  [atLocalTime(2026, 1, 1, 0, 0), 'Thu 1 Jan, 00:00'],
  [atLocalTime(2026, 3, 3, 9, 5), 'Tue 3 Mar, 09:05'],
  [atLocalTime(2026, 12, 31, 23, 59), 'Thu 31 Dec, 23:59'],
  [atLocalTime(2026, 6, 20, 13, 0), 'Sat 20 Jun, 13:00'],
])('the time %p in the current year is printed as %p, in English and with 24 hours', (time, text) => {
  expect(formatDateTime(time, LOCAL_NOW)).toBe(text)
})

test.each([
  [atLocalTime(2025, 10, 18, 15, 47), 'Sat 18 Oct 2025, 15:47'],
  [atLocalTime(2025, 12, 31, 23, 59), 'Wed 31 Dec 2025, 23:59'],
  [atLocalTime(2027, 1, 1, 0, 0), 'Fri 1 Jan 2027, 00:00'],
])('the time %p outside the current year is printed with its year as %p', (time, text) => {
  expect(formatDateTime(time, LOCAL_NOW)).toBe(text)
})

test.each([
  [2, 'S2'],
  [0, 'SP'],
  [17, 'S17'],
])('the short label of season %p is %p', (seasonNumber, label) => {
  expect(formatSeasonLabel(seasonNumber)).toBe(label)
})

const NOW_IN_UTC = new Date('2026-10-13T08:00:00Z')

test.each([
  ['2026-10-18T06:47:00Z', 'Asia/Tokyo', 'Sun 18 Oct, 15:47'],
  // The day and the year are those of the time zone too.
  ['2026-10-17T20:00:00Z', 'Asia/Tokyo', 'Sun 18 Oct, 05:00'],
  ['2026-12-31T15:30:00Z', 'Asia/Tokyo', 'Fri 1 Jan 2027, 00:30'],
  ['2026-10-18T06:47:00Z', 'UTC', 'Sun 18 Oct, 06:47'],
  ['2026-10-18T03:47:00Z', 'America/New_York', 'Sat 17 Oct, 23:47'],
  // The clocks of New York change from 02:00 to 03:00 on 8 March 2026.
  ['2026-03-08T06:30:00Z', 'America/New_York', 'Sun 8 Mar, 01:30'],
  ['2026-03-08T07:30:00Z', 'America/New_York', 'Sun 8 Mar, 03:30'],
])('the time %p is printed in the time zone %p as %p', (time, timeZone, text) => {
  expect(formatDateTime(time, NOW_IN_UTC, timeZone)).toBe(text)
})

test('the current year is the year of the time zone', () => {
  // In Tokyo this moment is 01:00 on 1 January 2027.
  const now = new Date('2026-12-31T16:00:00Z')

  expect(formatDateTime('2027-01-01T03:00:00Z', now, 'Asia/Tokyo')).toBe('Fri 1 Jan, 12:00')
  expect(formatDateTime('2026-12-31T03:00:00Z', now, 'Asia/Tokyo')).toBe('Thu 31 Dec 2026, 12:00')
})

test('the label of an episode has its number with two digits, and the label of a special starts with SP', () => {
  expect(formatEpisodeLabel({ seasonNumber: 9, episodeNumber: 1 })).toBe('E01')
  expect(formatEpisodeLabel({ seasonNumber: 1, episodeNumber: 168 })).toBe('E168')
  expect(formatEpisodeLabel({ seasonNumber: 0, episodeNumber: 3 })).toBe('SP03')
})

test.each([
  ['2026-10-12T08:00:01+00:00', 0],
  ['2026-10-12T08:00:00+00:00', 1],
  ['2026-10-10T08:00:01+00:00', 2],
  ['2026-10-10T08:00:00+00:00', 3],
  ['2026-10-08T19:05:00+00:00', 4],
])('the time %p is %p whole days before 08:00 on 2026-10-13', (time, count) => {
  expect(countWholeDays(time, NOW)).toBe(count)
})

test('a time after the clock of the page counts 0 days', () => {
  expect(countWholeDays('2026-10-14T08:00:00+00:00', NOW)).toBe(0)
})

test('a count of days is printed in the singular for 1 and in the plural for every other number', () => {
  expect([0, 1, 2, 12].map(formatDayCount)).toEqual(['0 days', '1 day', '2 days', '12 days'])
})

test('a release date prints its day in UTC, because Radarr gives the date as midnight in UTC', () => {
  expect(formatReleaseDate('2026-12-01T00:00:00Z')).toBe('1 Dec 2026')
})
