import { expect, test } from 'bun:test'
import { createApp, createServiceReleaseSearches } from './app'
import { openTestDatabase } from './db.fixture'
import { createServices } from './services.fixture'
import type { StateAnswer } from './state'

function createStateApp() {
  const paths = { sonarr: '', radarr: '' }
  let time = new Date('2026-10-13T08:00:00Z').getTime()
  const db = openTestDatabase()
  const { services } = createServices({
    now: () => new Date(time),
    sonarr: { getSeries: () => Promise.resolve([]), getRecycleBin: () => Promise.resolve(paths.sonarr) },
    radarr: { getMovies: () => Promise.resolve([]), getRecycleBin: () => Promise.resolve(paths.radarr) },
  })
  services.recycleBins.librariesWithoutPath = ['Sonarr', 'Radarr']
  const app = createApp({
    db,
    services,
    checkIntervalMinutes: 60,
    releaseSearches: createServiceReleaseSearches(db, services),
  })
  const getLibrariesWithoutPath = async () =>
    ((await (await app.request('/api/state')).json()) as StateAnswer).librariesWithoutRecycleBin
  return { paths, getLibrariesWithoutPath, moveTime: (milliseconds: number) => (time += milliseconds) }
}

test('the state answer shows a recycle bin path that the owner set after the last round', async () => {
  const { paths, getLibrariesWithoutPath } = createStateApp()
  paths.sonarr = '/media/.recycle/sonarr'
  paths.radarr = '/media/.recycle/radarr'

  expect(await getLibrariesWithoutPath()).toEqual([])
})

test('while a path is missing, the state answers read the paths at most once in 30 seconds', async () => {
  const { paths, getLibrariesWithoutPath, moveTime } = createStateApp()
  expect(await getLibrariesWithoutPath()).toEqual(['Sonarr', 'Radarr'])

  paths.sonarr = '/media/.recycle/sonarr'
  moveTime(10_000)
  expect(await getLibrariesWithoutPath()).toEqual(['Sonarr', 'Radarr'])

  moveTime(20_000)
  expect(await getLibrariesWithoutPath()).toEqual(['Radarr'])
})
