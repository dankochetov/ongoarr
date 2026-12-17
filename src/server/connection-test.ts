import type { ConnectionTestResult, TestedService } from '../shared/settings'
import { getSecrets } from './config'
import type { Config } from './config'
import { OwnerError, getErrorText } from './errors'
import type { Log } from './log'
import { removeSecrets } from './secrets'
import type { BuildClients, Clients } from './runtime'

const TEST_DEADLINE_MILLISECONDS = 15_000

const SERVICE_NAMES: Record<TestedService, string> = {
  sonarr: 'Sonarr',
  radarr: 'Radarr',
  qbittorrent: 'qBittorrent',
  jellyfin: 'Jellyfin',
  jackett: 'Jackett',
}

type Outcome = Pick<ConnectionTestResult, 'isPassed' | 'message'>

const passed = (message: string): Outcome => ({ isPassed: true, message })

function getMissingKeyOutcome(service: TestedService, config: Config): Outcome | null {
  const name = SERVICE_NAMES[service]
  if (service === 'sonarr' && config.sonarrApiKey === '') return failedForKey(name, 'API key')
  if (service === 'qbittorrent' && config.qbittorrentPassword === '') return failedForKey(name, 'password')
  if (service === 'jackett' && config.jackettApiKey === '') return failedForKey(name, 'API key')
  if (service === 'radarr' && config.radarrApiKey === '') {
    return { isPassed: null, message: 'Radarr is off, because it has no API key. Movies are off.' }
  }
  if (service === 'jellyfin' && config.jellyfinApiKey === '') {
    return { isPassed: null, message: 'Jellyfin is off, because it has no API key. No watch state is known.' }
  }
  return null
}

function failedForKey(name: string, label: string): Outcome {
  return { isPassed: false, message: `The ${label} of ${name} is not set. Type it, then test again.` }
}

async function checkJackett({ providers }: Clients): Promise<Outcome> {
  const checks = providers.providers.flatMap((provider) => (provider.checkIndexer === undefined ? [] : [provider.checkIndexer()]))
  if (checks.length === 0) {
    return { isPassed: null, message: 'No provider that is on uses Jackett, so nothing was tested.' }
  }
  const results = await Promise.allSettled(checks)
  const failures = results.flatMap((result) => (result.status === 'rejected' ? [getErrorText(result.reason, [])] : []))
  if (failures.length > 0) return { isPassed: false, message: [...new Set(failures)].join(' ') }
  const indexers = results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []))
  return passed(`Jackett accepted the API key and has ${indexers.length === 1 ? 'the indexer' : 'the indexers'} ${indexers.join(', ')}.`)
}

async function runCheck(service: TestedService, clients: Clients): Promise<Outcome> {
  switch (service) {
    case 'sonarr':
      await clients.sonarr.getRootFolders()
      return passed('Sonarr accepted the API key.')
    case 'radarr':
      await clients.radarr?.getRootFolders()
      return passed('Radarr accepted the API key.')
    case 'qbittorrent':
      await clients.qbittorrent.checkLogin()
      return passed('qBittorrent accepted the user name and the password.')
    case 'jellyfin':
      await clients.jellyfin.checkAccess()
      return passed('Jellyfin accepted the API key.')
    case 'jackett':
      return checkJackett(clients)
  }
}

function withDeadline<Value>(work: Promise<Value>, service: TestedService, deadlineMilliseconds: number): Promise<Value> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<never>((_resolve, reject) => {
    const name = SERVICE_NAMES[service]
    timer = setTimeout(
      () => reject(new OwnerError(`${name} did not answer within ${Math.round(deadlineMilliseconds / 1000)} seconds. Check that ${name} is running, then test again.`)),
      deadlineMilliseconds,
    )
  })
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer))
}

/** Tests one service with new clients that are dropped afterwards. The message holds no secret. */
export async function runConnectionTest(
  service: TestedService,
  config: Config,
  buildClients: BuildClients,
  log: Log,
  secrets: readonly string[],
  deadlineMilliseconds = TEST_DEADLINE_MILLISECONDS,
): Promise<ConnectionTestResult> {
  const hiddenTexts = [...secrets, ...getSecrets(config)]
  try {
    const outcome =
      getMissingKeyOutcome(service, config) ??
      (await withDeadline(runCheck(service, buildClients(config, log)), service, deadlineMilliseconds))
    return { service, ...outcome, message: removeSecrets(outcome.message, hiddenTexts) }
  } catch (error) {
    return { service, isPassed: false, message: getErrorText(error, hiddenTexts) }
  }
}
