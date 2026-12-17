import { expect, test } from 'bun:test'
import { createApp, createServiceReleaseSearches } from './app'
import { openTestDatabase } from './db.fixture'
import { createServices } from './services.fixture'

function createHealthApp(parts: { allowedHosts?: string[]; missingSettings?: Parameters<typeof createApp>[0]['missingSettings'] } = {}) {
  const db = openTestDatabase()
  const { services, logEntries } = createServices({ sonarr: { getSeries: () => Promise.resolve([]) } })
  const app = createApp({
    db,
    services,
    checkIntervalMinutes: 15,
    releaseSearches: createServiceReleaseSearches(db, services),
    ...parts,
  })
  return { db, app, logEntries }
}

test('a readable database answers 200 with a short status', async () => {
  const { app } = createHealthApp()

  const response = await app.request('/health')

  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ status: 'ok' })
})

test('a closed database answers 503 with no detail, and the cause goes to the log', async () => {
  const { app, db, logEntries } = createHealthApp()
  db.$client.close()

  const response = await app.request('/health')

  expect(response.status).toBe(503)
  expect(await response.json()).toEqual({ status: 'unhealthy' })
  expect(logEntries.some((entry) => entry.level === 'error' && entry.error !== undefined)).toBe(true)
})

test('a database without its tables answers 503', async () => {
  const { app, db } = createHealthApp()
  db.$client.run('drop table sources')

  expect((await app.request('/health')).status).toBe(503)
})

test('missing settings do not change the answer', async () => {
  const { app } = createHealthApp({ missingSettings: [{ name: 'SONARR_API_KEY', label: 'API key of Sonarr' }] })

  expect((await app.request('/health')).status).toBe(200)
})

test('the address answers for every host while other paths refuse a host that is not listed', async () => {
  const { app } = createHealthApp({ allowedHosts: ['ongoarr.example.test'] })

  expect((await app.request('/health', { headers: { Host: 'other.example.test' } })).status).toBe(200)
  expect((await app.request('/health')).status).toBe(200)
  expect((await app.request('/api/state', { headers: { Host: 'other.example.test' } })).status).toBe(403)
})
