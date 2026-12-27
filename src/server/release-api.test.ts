import { expect, test } from 'bun:test'
import { version } from '../../package.json'
import { createApp, createServiceReleaseSearches } from './app'
import { openTestDatabase } from './db.fixture'
import type { NewerRelease } from './release-check'
import { createServices } from './services.fixture'

async function readState(getNewerRelease?: () => NewerRelease | null) {
  const db = openTestDatabase()
  const { services } = createServices({ sonarr: { getSeries: () => Promise.resolve([]) } })
  const app = createApp({ db, services, checkIntervalMinutes: 15, releaseSearches: createServiceReleaseSearches(db, services), getNewerRelease })
  return (await (await app.request('/api/state')).json()) as { version: string; newerRelease: NewerRelease | null }
}

test('the state answer holds the running version and no release by default', async () => {
  expect(await readState()).toMatchObject({ version, newerRelease: null })
})

test('the state answer holds the newer release when one is known', async () => {
  const release = { version: '99.0.0', url: 'https://github.com/dankochetov/ongoarr/releases/tag/v99.0.0' }

  expect(await readState(() => release)).toMatchObject({ version, newerRelease: release })
})
