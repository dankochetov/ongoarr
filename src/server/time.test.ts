import { expect, test } from 'bun:test'
import { toStoredTime } from './time'

test('a stored time is UTC with seconds and the suffix +00:00', () => {
  expect(toStoredTime(new Date('2026-03-01T18:30:00.000Z'))).toBe('2026-03-01T18:30:00+00:00')
})

test('a stored time has no milliseconds and no letter Z', () => {
  expect(toStoredTime(new Date('2026-03-01T18:30:00.987Z'))).toBe('2026-03-01T18:30:00+00:00')
})

test('a time from another time zone is stored in UTC', () => {
  expect(toStoredTime(new Date('2026-03-01T20:30:00+02:00'))).toBe('2026-03-01T18:30:00+00:00')
})

test('a time that the database already holds and a new stored time compare as texts like their moments', () => {
  const timeInTheDatabase = '2026-03-01T18:30:00+00:00'
  const laterInTheSameSecond = toStoredTime(new Date('2026-03-01T18:30:00.900Z'))
  const nineSecondsLater = toStoredTime(new Date('2026-03-01T18:30:09.000Z'))
  const tenSecondsLater = toStoredTime(new Date('2026-03-01T18:30:10.000Z'))
  const oneDayEarlier = toStoredTime(new Date('2026-02-28T23:59:59.999Z'))

  expect(laterInTheSameSecond === timeInTheDatabase).toBe(true)
  expect(nineSecondsLater > timeInTheDatabase).toBe(true)
  expect(tenSecondsLater > nineSecondsLater).toBe(true)
  expect(oneDayEarlier < timeInTheDatabase).toBe(true)
})
