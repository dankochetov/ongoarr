import { expect, test } from 'bun:test'
import { getTestedService, isAnyTestRunning, summarizeTest, toDoneState } from './connection-tests'

test('each setting of a service belongs to the test of that service, and other settings to none', () => {
  expect(getTestedService('SONARR_URL')).toBe('sonarr')
  expect(getTestedService('QBIT_PASSWORD')).toBe('qbittorrent')
  expect(getTestedService('PROVIDERS')).toBe('jackett')
  expect(getTestedService('RUTRACKER_FORUMS')).toBe('jackett')
  expect(getTestedService('TELEGRAM_BOT_TOKEN')).toBe('notifications')
  expect(getTestedService('NOTIFY_FAILED_JOBS')).toBe('notifications')
  expect(getTestedService('CHECK_INTERVAL_MINUTES')).toBeNull()
  expect(getTestedService('PORT')).toBeNull()
  expect(getTestedService('NOT_A_SETTING')).toBeNull()
})

test('a refused test is a failed test with the text of the refusal', () => {
  expect(toDoneState({ errorText: 'Type the API key of Sonarr again, then save.', setting: 'SONARR_API_KEY' })).toEqual({
    kind: 'done',
    isPassed: false,
    message: 'Type the API key of Sonarr again, then save.',
  })
  expect(toDoneState({ answer: { service: 'radarr', isPassed: null, message: 'Radarr is off.' } })).toEqual({
    kind: 'done',
    isPassed: null,
    message: 'Radarr is off.',
  })
})

test('the summary starts with a word for each outcome', () => {
  expect(summarizeTest(undefined)).toBeNull()
  expect(summarizeTest({ kind: 'running' })).toEqual({ outcome: 'running', text: 'Testing.' })
  expect(summarizeTest({ kind: 'done', isPassed: true, message: 'Sonarr accepted the API key.' })).toEqual({
    outcome: 'passed',
    text: 'Passed. Sonarr accepted the API key.',
  })
  expect(summarizeTest({ kind: 'done', isPassed: false, message: 'Sonarr answered 401.' })).toEqual({
    outcome: 'failed',
    text: 'Failed. Sonarr answered 401.',
  })
  expect(summarizeTest({ kind: 'done', isPassed: null, message: 'Radarr is off.' })).toEqual({
    outcome: 'off',
    text: 'Not tested. Radarr is off.',
  })
})

test('the page knows when a test still runs', () => {
  expect(isAnyTestRunning({})).toBe(false)
  expect(isAnyTestRunning({ sonarr: { kind: 'done', isPassed: true, message: 'Passed.' } })).toBe(false)
  expect(isAnyTestRunning({ sonarr: { kind: 'done', isPassed: true, message: 'Passed.' }, jackett: { kind: 'running' } })).toBe(true)
})
