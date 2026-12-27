import { createAnimeListStore, downloadListText, EMPTY_ANIME_LISTS } from './anime-lists'
import { createRussianTitleReader } from './anime-titles'
import { getNotificationProblem, getSecrets, readStartConfig, readStartSettings } from './config'
import { applyMigrations, openDatabase, removeSecretFromJobMessages } from './db'
import type { Db } from './db'
import { OwnerError } from './errors'
import { createLock } from './jobs'
import { createJellyfinClient } from './jellyfin'
import { createLog } from './log'
import { runLoop } from './loop'
import { loadSavedSettings } from './settings'
import { createRuntime } from './runtime'
import type { BuildClients } from './runtime'
import { createConfiguredProviders } from './providers/registry'
import { createQbittorrentClient } from './qbittorrent'
import { createRadarrClient } from './radarr'
import { createSonarrClient } from './sonarr'
import { now, systemClock } from './time'

function exitOnOwnerError<Result>(read: () => Result): Result {
  try {
    return read()
  } catch (error) {
    if (!(error instanceof OwnerError)) throw error
    createLog([]).error(error.message)
    process.exit(1)
  }
}

// The log reads this list for each line, so the secrets that the config gives are added below.
const secrets: string[] = []
const log = createLog(secrets)

// The port and the path of the database come from the environment alone, because the database opens before the
// saved settings can be read.
const { port, dbPath } = exitOnOwnerError(() => readStartSettings(process.env))

let db: Db
try {
  db = openDatabase(dbPath)
  const appliedCount = applyMigrations(db)
  if (appliedCount > 0) log.info(`The database was migrated. Applied migrations: ${appliedCount}.`)
} catch (error) {
  log.error(`The database ${dbPath} could not be opened or migrated, so the service ends. The reason follows.`, error)
  process.exit(1)
}

const config = exitOnOwnerError(() => readStartConfig(process.env, loadSavedSettings(db), log))
secrets.push(...getSecrets(config).filter((secret) => secret !== ''))
removeSecretFromJobMessages(db, config.jackettApiKey)
const notificationProblem = getNotificationProblem(config)
if (notificationProblem !== null) log.error(`${notificationProblem.message} The service sends no notification until this is fixed.`)

const HOUR_MILLISECONDS = 60 * 60 * 1000
const animeLists = createAnimeListStore(downloadListText)
async function refreshAnimeLists() {
  let failure: unknown
  try {
    await animeLists.refresh()
  } catch (error) {
    failure = error
  }
  const hasLists = animeLists.getLists() !== EMPTY_ANIME_LISTS
  if (failure !== undefined) {
    const next = hasLists
      ? 'The service keeps the lists of the last download and tries again in one day.'
      : 'No anime id lists are loaded yet. The service tries again in one hour.'
    log.error(`The anime id lists could not be downloaded. ${next}`, failure)
  }
  setTimeout(refreshAnimeLists, hasLists ? 24 * HOUR_MILLISECONDS : HOUR_MILLISECONDS)
}
void refreshAnimeLists()

const buildClients: BuildClients = (config, log) => ({
  sonarr: createSonarrClient(config),
  radarr: config.radarrApiKey === '' ? null : createRadarrClient(config),
  qbittorrent: createQbittorrentClient(config, log),
  jellyfin: createJellyfinClient(config, log),
  providers: createConfiguredProviders(config),
})

const runtime = createRuntime({
  db,
  config,
  environment: process.env,
  buildClients,
  log,
  secrets,
  shared: {
    getAnimeLists: animeLists.getLists,
    getRussianTitle: createRussianTitleReader(now, log),
    now,
    wait: systemClock.wait,
    runLocked: createLock(),
  },
})

void runLoop(db, runtime)
runtime.releaseCheck.start()

// Docker stops a container with SIGTERM. A running job continues in qBittorrent.
process.on('SIGTERM', () => process.exit(0))

const server = Bun.serve({
  port,
  fetch(request, server) {
    // The default idle limit of 10 seconds would cut a request that waits for Sonarr or qBittorrent.
    if (new URL(request.url).pathname.startsWith('/api/')) server.timeout(request, 0)
    return runtime.fetch(request)
  },
})

log.info(`Listening on port ${server.port}.`)
