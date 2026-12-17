import { expect, test } from 'bun:test'
import { getEpisodeName } from './status-labels'

test('the name of an episode holds its code, its absolute number and the label of its status', () => {
  expect(getEpisodeName({ code: 'S09E01', absoluteNumber: 168, status: 'missing' })).toBe('S09E01, #168, Missing')
  expect(getEpisodeName({ code: 'S02E10', absoluteNumber: 22, status: 'upcoming' })).toBe('S02E10, #22, Not aired yet')
})

test('the name of an episode without an absolute number holds its code and the label of its status', () => {
  expect(getEpisodeName({ code: 'S00E01', absoluteNumber: null, status: 'have' })).toBe('S00E01, In Sonarr')
})
