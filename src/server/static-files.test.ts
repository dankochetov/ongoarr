import { afterAll, beforeAll, expect, test } from 'bun:test'
import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp, createServiceReleaseSearches } from './app'
import { openTestDatabase } from './db.fixture'
import { createServices } from './services.fixture'

const PUBLIC_FOLDER = join(import.meta.dir, '../web/public')
const originalDirectory = process.cwd()
let workDirectory = ''

// The server reads ./dist from its working directory. The build copies the public folder into dist unchanged.
beforeAll(() => {
  workDirectory = mkdtempSync(join(tmpdir(), 'ongoarr-static-'))
  cpSync(PUBLIC_FOLDER, join(workDirectory, 'dist'), { recursive: true })
  process.chdir(workDirectory)
})

afterAll(() => {
  process.chdir(originalDirectory)
  rmSync(workDirectory, { recursive: true, force: true })
})

const EXPECTED_TYPES: Record<string, string[]> = {
  '/icon.svg': ['image/svg+xml'],
  '/icon-animated.svg': ['image/svg+xml'],
  '/icon-192.png': ['image/png'],
  '/icon-512.png': ['image/png'],
  '/icon-maskable-512.png': ['image/png'],
  '/apple-touch-icon.png': ['image/png'],
  '/favicon.ico': ['image/x-icon', 'image/vnd.microsoft.icon'],
  '/manifest.webmanifest': ['application/manifest+json'],
}

test.each(Object.entries(EXPECTED_TYPES))('the server sends %s with the right content type', async (path, types) => {
  const db = openTestDatabase()
  const { services } = createServices({})
  const app = createApp({ db, services, checkIntervalMinutes: 15, releaseSearches: createServiceReleaseSearches(db, services) })

  const answer = await app.request(path)

  expect(answer.status).toBe(200)
  expect(types).toContain((answer.headers.get('Content-Type') ?? '').split(';')[0])
  expect((await answer.arrayBuffer()).byteLength).toBeGreaterThan(0)
})
