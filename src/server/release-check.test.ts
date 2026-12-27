import { expect, test } from 'bun:test'
import { createReleaseCheck, isNewerVersion, readLatestRelease } from './release-check'
import type { LatestRelease } from './release-check'

const RELEASE_URL = 'https://github.com/dankochetov/ongoarr/releases/tag/v0.1.3'

test('a higher version is newer, also across ten', () => {
  expect(isNewerVersion('0.1.3', '0.1.2')).toBe(true)
  expect(isNewerVersion('0.2.0', '0.1.9')).toBe(true)
  expect(isNewerVersion('1.0.0', '0.9.9')).toBe(true)
  expect(isNewerVersion('0.10.0', '0.9.0')).toBe(true)
})

test('an equal or lower version is not newer', () => {
  expect(isNewerVersion('0.1.2', '0.1.2')).toBe(false)
  expect(isNewerVersion('0.1.1', '0.1.2')).toBe(false)
  expect(isNewerVersion('0.9.0', '0.10.0')).toBe(false)
})

test('the prefix v is accepted', () => {
  expect(isNewerVersion('v0.1.3', '0.1.2')).toBe(true)
  expect(isNewerVersion('v0.1.3', 'v0.1.3')).toBe(false)
})

test('a tag that does not parse is no newer version', () => {
  for (const tag of ['', 'latest', 'v1', 'v1.2', 'v1.2.3-rc1', 'v1.2.3.4', 'v1.x.3']) {
    expect(isNewerVersion(tag, '0.1.2')).toBe(false)
  }
})

test('the answer of GitHub gives the tag and the page of the release', () => {
  expect(readLatestRelease(JSON.stringify({ tag_name: 'v0.1.3', html_url: RELEASE_URL, name: 'Other field' }))).toEqual({
    tag: 'v0.1.3',
    url: RELEASE_URL,
  })
})

test('an answer that is no JSON, has no fields or has a foreign link is refused', () => {
  expect(() => readLatestRelease('<html>')).toThrow()
  expect(() => readLatestRelease('null')).toThrow()
  expect(() => readLatestRelease(JSON.stringify({ tag_name: 'v0.1.3' }))).toThrow()
  expect(() => readLatestRelease(JSON.stringify({ tag_name: 'v0.1.3', html_url: 'javascript:alert(1)' }))).toThrow()
  expect(() => readLatestRelease(JSON.stringify({ tag_name: 'v0.1.3', html_url: 'https://example.com/x' }))).toThrow()
})

function createCheck(answers: (LatestRelease | Error)[], isOn = { value: true }) {
  let requestCount = 0
  const check = createReleaseCheck({
    runningVersion: '0.1.2',
    isOn: () => isOn.value,
    fetchLatest: async () => {
      const answer = answers[Math.min(requestCount, answers.length - 1)]!
      requestCount += 1
      if (answer instanceof Error) throw answer
      return answer
    },
  })
  return { check, getRequestCount: () => requestCount, isOn }
}

test('a newer release is found and reported without the prefix v', async () => {
  const { check } = createCheck([{ tag: 'v0.1.3', url: RELEASE_URL }])

  expect(check.getNewerRelease()).toBeNull()
  await check.check()

  expect(check.getNewerRelease()).toEqual({ version: '0.1.3', url: RELEASE_URL })
})

test('the same version as the running one reports no release', async () => {
  const { check } = createCheck([{ tag: 'v0.1.2', url: RELEASE_URL }])

  await check.check()

  expect(check.getNewerRelease()).toBeNull()
})

test('a failed check keeps the last result and throws nothing', async () => {
  const { check } = createCheck([{ tag: 'v0.1.3', url: RELEASE_URL }, new Error('rate limit')])

  await check.check()
  await check.check()

  expect(check.getNewerRelease()).toEqual({ version: '0.1.3', url: RELEASE_URL })
})

test('a failed first check leaves no release', async () => {
  const { check } = createCheck([new Error('offline')])

  await check.check()

  expect(check.getNewerRelease()).toBeNull()
})

test('while the setting is off the check sends no request and reports no release', async () => {
  const { check, getRequestCount, isOn } = createCheck([{ tag: 'v0.1.3', url: RELEASE_URL }], { value: false })

  await check.check()
  expect(getRequestCount()).toBe(0)
  expect(check.getNewerRelease()).toBeNull()

  isOn.value = true
  await check.check()
  expect(check.getNewerRelease()).not.toBeNull()

  isOn.value = false
  expect(check.getNewerRelease()).toBeNull()
  await check.check()
  expect(getRequestCount()).toBe(1)
})

test('checks that overlap share one request', async () => {
  const { check, getRequestCount } = createCheck([{ tag: 'v0.1.3', url: RELEASE_URL }])

  await Promise.all([check.check(), check.check()])

  expect(getRequestCount()).toBe(1)
})
