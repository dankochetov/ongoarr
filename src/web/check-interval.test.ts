import { expect, test } from 'bun:test'
import { formatCheckInterval } from './check-interval'

test.each([
  [60, 'every hour'],
  [120, 'every 2 hours'],
  [600, 'every 10 hours'],
  [45, 'every 45 min'],
  [90, 'every 90 min'],
  [1, 'every 1 min'],
])('a check interval of %p minutes reads %p', (minutes, text) => {
  expect(formatCheckInterval(minutes)).toBe(text)
})
