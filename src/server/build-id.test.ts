import { afterAll, expect, test } from 'bun:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp, createServiceReleaseSearches } from './app'
import { readBuildId } from './build-id'
import { openTestDatabase } from './db.fixture'
import { createServices } from './services.fixture'

const directory = await mkdtemp(join(tmpdir(), 'ongoarr-build-id-'))
afterAll(() => rm(directory, { recursive: true, force: true }))

test('the build id changes with the content of the built page', async () => {
  const path = join(directory, 'index.html')
  await writeFile(path, '<script src="/assets/index-aaa.js"></script>')
  const first = readBuildId(path)
  await writeFile(path, '<script src="/assets/index-bbb.js"></script>')
  expect(first).not.toBe('')
  expect(readBuildId(path)).not.toBe(first)
})

test('the build id is empty when the built page is missing', () => {
  expect(readBuildId(join(directory, 'missing.html'))).toBe('')
})

async function readStateBuildId(buildId?: string): Promise<unknown> {
  const db = openTestDatabase()
  const { services } = createServices({ sonarr: { getSeries: () => Promise.resolve([]) } })
  const app = createApp({ db, services, checkIntervalMinutes: 15, releaseSearches: createServiceReleaseSearches(db, services), buildId })
  return ((await (await app.request('/api/state')).json()) as { buildId: unknown }).buildId
}

test('the state answer carries the build id, or an empty string without one', async () => {
  expect(await readStateBuildId('abc123')).toBe('abc123')
  expect(await readStateBuildId()).toBe('')
})
