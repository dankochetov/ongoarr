import { expect, test } from 'bun:test'
import { createApp, createServiceReleaseSearches } from './app'
import { openTestDatabase } from './db.fixture'
import { createServices } from './services.fixture'

function createCompressionApp() {
  const db = openTestDatabase()
  const { services } = createServices({ sonarr: { getSeries: () => Promise.resolve([]) } })
  return createApp({
    db,
    services,
    checkIntervalMinutes: 15,
    releaseSearches: createServiceReleaseSearches(db, services),
  })
}

test('a JSON answer is compressed for a client that accepts gzip, and the body decodes to the same JSON', async () => {
  const app = createCompressionApp()
  const plain = await app.request('/api/state')
  const expected = await plain.json()

  const response = await app.request('/api/state', { headers: { 'Accept-Encoding': 'gzip' } })

  expect(response.status).toBe(200)
  expect(response.headers.get('Content-Encoding')).toBe('gzip')
  expect(response.headers.get('Vary')).toContain('Accept-Encoding')
  const decoded = Bun.gunzipSync(new Uint8Array(await response.arrayBuffer()))
  expect(JSON.parse(new TextDecoder().decode(decoded))).toEqual(expected)
})

test('a JSON answer is not compressed for a client that sends no Accept-Encoding header', async () => {
  const response = await createCompressionApp().request('/api/state')

  expect(response.headers.get('Content-Encoding')).toBeNull()
})
