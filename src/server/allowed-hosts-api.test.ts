import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp, createServiceReleaseSearches } from './app'
import { readConfig } from './config'
import { loadOwnerSearchTitles } from './db'
import { openTestDatabase } from './db.fixture'
import { createServices } from './services.fixture'

const REQUIRED = { SONARR_API_KEY: 'a', QBIT_PASSWORD: 'b', JACKETT_API_KEY: 'c' }

const originalDirectory = process.cwd()
const workDirectory = mkdtempSync(join(tmpdir(), 'ongoarr-hosts-'))

// The static files and the page come from ./dist of the working directory.
beforeAll(() => {
  mkdirSync(join(workDirectory, 'dist/assets'), { recursive: true })
  writeFileSync(join(workDirectory, 'dist/index.html'), '<!doctype html><title>Ongoarr</title>')
  writeFileSync(join(workDirectory, 'dist/assets/app.js'), 'console.log(1)')
  process.chdir(workDirectory)
})

afterAll(() => {
  process.chdir(originalDirectory)
  rmSync(workDirectory, { recursive: true, force: true })
})

function createHostApp(allowedHosts: string) {
  const db = openTestDatabase()
  const { services, logEntries } = createServices({ sonarr: { getSeries: () => Promise.resolve([]) } })
  const app = createApp({
    db,
    services,
    checkIntervalMinutes: 15,
    releaseSearches: createServiceReleaseSearches(db, services),
    allowedHosts: readConfig({ ...REQUIRED, ALLOWED_HOSTS: allowedHosts }).allowedHosts,
  })
  const get = (path: string, host?: string) => app.request(path, host === undefined ? {} : { headers: { Host: host } })
  const saveTitles = (host?: string) =>
    app.request('/api/search-titles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(host === undefined ? {} : { Host: host }) },
      body: JSON.stringify({ seriesId: 7, titles: ['Moonlit Harbor'] }),
    })
  return { db, logEntries, get, saveTitles }
}

const PATHS = ['/library', '/assets/app.js', '/api/state', '/api/no-such-route']

test.each(['', ' , ,'])('the value "%s" accepts every host, also a request without a Host header', async (value) => {
  const { get } = createHostApp(value)

  expect((await get('/library', 'anything.example.test')).status).toBe(200)
  expect((await get('/library')).status).toBe(200)
})

test('a listed host is accepted with any port and in any letter case', async () => {
  const { get } = createHostApp('ongoarr.example.test')

  for (const host of ['ongoarr.example.test', 'Ongoarr.Example.TEST:8080', 'ongoarr.example.test:1']) {
    expect((await get('/library', host)).status).toBe(200)
  }
})

test('entries are trimmed, empty entries are ignored, and a repeated entry is harmless', async () => {
  const { get } = createHostApp(' Alpha.test , ,beta.test,alpha.test ')

  expect((await get('/library', 'alpha.test')).status).toBe(200)
  expect((await get('/library', 'beta.test')).status).toBe(200)
  expect((await get('/library', 'gamma.test')).status).toBe(403)
})

test.each(PATHS)('another host gets 403 and a text that names the host and ALLOWED_HOSTS for %s', async (path) => {
  const { get } = createHostApp('ongoarr.example.test')

  const response = await get(path, 'evil.example.test:8080')

  expect(response.status).toBe(403)
  expect(response.headers.get('Content-Type')).toStartWith('text/plain')
  const text = await response.text()
  expect(text).toContain('evil.example.test:8080')
  expect(text).toContain('ALLOWED_HOSTS')
})

test('a request that changes something is refused before it changes anything', async () => {
  const { db, saveTitles } = createHostApp('ongoarr.example.test')

  expect((await saveTitles('evil.example.test')).status).toBe(403)
  expect(loadOwnerSearchTitles(db, 'series', 7)).toEqual([])

  expect((await saveTitles('ongoarr.example.test')).status).toBe(200)
  expect(loadOwnerSearchTitles(db, 'series', 7)).toEqual(['Moonlit Harbor'])
})

test('a request without a Host header is refused when a limit is set', async () => {
  const { get } = createHostApp('ongoarr.example.test')

  const response = await get('/library')

  expect(response.status).toBe(403)
  expect(await response.text()).toContain('Host header')
})

test('localhost, an IPv4 address and an IPv6 address can be listed', async () => {
  const { get } = createHostApp('localhost,192.168.1.20,[::1],2001:DB8::5')

  for (const host of ['localhost:8080', '192.168.1.20:8080', '[::1]:8080', '[::1]', '[2001:db8::5]:80']) {
    expect((await get('/library', host)).status).toBe(200)
  }
  for (const host of ['192.168.1.21', '[::2]:8080', '::1']) {
    expect((await get('/library', host)).status).toBe(403)
  }
})

test('a host that only starts like a listed host is refused', async () => {
  const { get } = createHostApp('ongoarr.example.test')

  for (const host of ['ongoarr.example.test.evil.test', 'xongoarr.example.test', 'ongoarr.example.test:80:90', 'ongoarr.example.test@evil.test']) {
    expect((await get('/library', host)).status).toBe(403)
  }
})

test('a refused request writes one short line to the log, whatever the Host header holds', async () => {
  const { get, logEntries } = createHostApp('ongoarr.example.test')
  const header = `evil.test${'a'.repeat(5000)}\t\u0007x`

  const response = await get('/library', header)

  expect(response.status).toBe(403)
  expect((await response.text()).length).toBeLessThan(400)
  expect(logEntries).toHaveLength(1)
  expect(logEntries[0]!.level).toBe('warning')
  expect(logEntries[0]!.message).toMatch(/^[\x20-\x7e]{1,300}$/)
})

test('an accepted request writes nothing to the log', async () => {
  const { get, logEntries } = createHostApp('ongoarr.example.test')

  await get('/library', 'ongoarr.example.test')

  expect(logEntries).toEqual([])
})
