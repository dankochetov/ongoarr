import { readBuildId } from './build-id'
import { createApp, createServiceReleaseSearches } from './app'
import { runConnectionTest } from './connection-test'
import { getMissingSettingError, getMissingSettings, getSecrets } from './config'
import type { Config, Environment } from './config'
import { followMonitoredMoviesOnFirstStart } from './db'
import type { Db } from './db'
import { createRefusingClient } from './errors'
import { drawCard as drawCardWithTakumi } from './notification-card'
import type { DrawCard } from './notification-card'
import { createNotificationSender, postPhotoToTelegram, postToTelegram, sendTestMessage } from './notifications'
import type { KeptPreviews } from './preview'
import { createReleaseCheck } from './release-check'
import type { FetchLatestRelease } from './release-check'
import { isServiceChanged } from './settings'
import { version } from '../../package.json'
import type { PostMessage, PostPhoto } from './notifications'
import type { Services } from './jobs'
import type { Log } from './log'
import type { ReleaseSearches } from './release-search'
import type { MissingSetting } from '../shared/settings'
import { toStoredTime } from './time'

export type Clients = Pick<Services, 'sonarr' | 'radarr' | 'qbittorrent' | 'jellyfin' | 'providers'>

export type BuildClients = (config: Config, log: Log) => Clients

export type SharedServices = Pick<Services, 'getAnimeLists' | 'getRussianTitle' | 'now' | 'wait' | 'runLocked'>

type Build = {
  config: Config
  missingSettings: MissingSetting[]
  services: Services
  releaseSearches: ReleaseSearches
  app: ReturnType<typeof createApp>
}

type RuntimeParts = {
  db: Db
  config: Config
  environment: Environment
  buildClients: BuildClients
  shared: SharedServices
  log: Log
  /** The list that the log reads. The runtime adds the secrets of each new config to it and removes none. */
  secrets: string[]
  postMessage?: PostMessage
  postPhoto?: PostPhoto
  drawCard?: DrawCard
  fetchLatestRelease?: FetchLatestRelease
}

/**
 * Holds the build of the current config. A replace builds the services and the app again. The provider registry and the
 * release searches stay while no Jackett setting changed. The kept previews and the notification sender stay always.
 */
export function createRuntime(parts: RuntimeParts) {
  const { db, environment, buildClients, shared, log, secrets, postMessage = postToTelegram, postPhoto = postPhotoToTelegram, drawCard = drawCardWithTakumi, fetchLatestRelease } = parts
  const buildId = readBuildId()
  let nextRoundTime: Date | null = null
  const keptPreviews: KeptPreviews = new Map()
  // The check reads the switch from the current config, so one check object serves every build.
  const releaseCheck = createReleaseCheck({
    runningVersion: version,
    isOn: () => current.config.isUpdateCheckOn,
    fetchLatest: fetchLatestRelease,
  })
  const notifications = createNotificationSender({
    db,
    getConfig: () => current.config,
    getClients: () => current.services,
    log,
    secrets,
    now: shared.now,
    post: postMessage,
    postPhoto,
    drawCard,
  })

  function addSecrets(config: Config) {
    for (const secret of getSecrets(config)) {
      if (secret !== '' && !secrets.includes(secret)) secrets.push(secret)
    }
  }

  function followMovies(services: Services) {
    const { radarr } = services
    if (radarr === null) return
    followMonitoredMoviesOnFirstStart(db, () => radarr.getMovies(), toStoredTime(shared.now())).catch((error: unknown) => {
      log.error('The monitored movies of Radarr could not be followed. The next start tries again.', error)
    })
  }

  /** A service without its secret gets a client that refuses every call, so that no request leaves the service. */
  function buildServiceClients(config: Config): Clients {
    const clients = buildClients(config, log)
    return {
      ...clients,
      sonarr: config.sonarrApiKey === '' ? createRefusingClient(getMissingSettingError('SONARR_API_KEY')) : clients.sonarr,
      qbittorrent:
        config.qbittorrentPassword === '' ? createRefusingClient(getMissingSettingError('QBIT_PASSWORD')) : clients.qbittorrent,
    }
  }

  function build(config: Config, previous?: Build): Build {
    addSecrets(config)
    const missingSettings = getMissingSettings(config)
    const clients = buildServiceClients(config)
    const keptSearches = previous !== undefined && !isServiceChanged('jackett', previous.config, config) ? previous : undefined
    const services: Services = {
      ...clients,
      providers: keptSearches?.services.providers ?? clients.providers,
      ...shared,
      log,
      secrets,
      recycleBins: { librariesWithoutPath: null },
      sendNotification: notifications.send,
    }
    const releaseSearches = keptSearches?.releaseSearches ?? createServiceReleaseSearches(db, services)
    const app = createApp({
      db,
      services,
      checkIntervalMinutes: config.checkIntervalMinutes,
      missingSettings,
      allowedHosts: config.allowedHosts,
      buildId,
      getNewerRelease: releaseCheck.getNewerRelease,
      releaseSearches,
      keptPreviews,
      settings: {
        environment,
        getConfig: () => current.config,
        replaceConfig: replace,
        testService: (service, testedConfig) => runConnectionTest(service, testedConfig, buildClients, log, secrets),
        testNotifications: (testedConfig) => sendTestMessage(testedConfig, { db, secrets, post: postMessage }),
      },
    })
    return { config, missingSettings, services, releaseSearches, app }
  }

  function replace(config: Config) {
    const previous = current
    current = build(config, previous)
    if (nextRoundTime !== null && config.checkIntervalMinutes !== previous.config.checkIntervalMinutes) {
      nextRoundTime = new Date(shared.now().getTime() + config.checkIntervalMinutes * 60_000)
    }
    if (previous.services.radarr === null) followMovies(current.services)
    if (!previous.config.isUpdateCheckOn && config.isUpdateCheckOn) void releaseCheck.check()
  }

  let current = build(parts.config)
  followMovies(current.services)

  return {
    notifications,
    releaseCheck,
    getCurrent: () => current,
    getNextRoundTime: () => nextRoundTime,
    saveNextRoundTime: (time: Date) => {
      nextRoundTime = time
    },
    fetch: (request: Request) => current.app.fetch(request),
    replace,
  }
}

export type Runtime = ReturnType<typeof createRuntime>
