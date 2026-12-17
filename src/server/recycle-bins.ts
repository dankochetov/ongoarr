import { getErrorText } from './errors'
import type { Services } from './jobs'

export type LibraryName = 'Sonarr' | 'Radarr'

/**
 * The libraries whose recycle bin path is empty. It is null until the first read of the paths succeeds. Without a
 * recycle bin path, Sonarr and Radarr delete a replaced file permanently.
 */
export type RecycleBinCheck = { librariesWithoutPath: LibraryName[] | null; readAt?: number }

/** While a path is missing, a state answer reads the paths again at most this often. */
const STATE_READ_INTERVAL_MS = 30_000

/** Reads the recycle bin paths again. A failed read keeps the result of the last read. */
export async function checkRecycleBins(services: Services): Promise<void> {
  const libraries: { name: LibraryName; client: Pick<Services['sonarr'], 'getRecycleBin'> }[] = [
    { name: 'Sonarr', client: services.sonarr },
    ...(services.radarr === null ? [] : [{ name: 'Radarr' as const, client: services.radarr }]),
  ]
  services.recycleBins.readAt = services.now().getTime()
  try {
    const paths = await Promise.all(libraries.map(({ client }) => client.getRecycleBin()))
    services.recycleBins.librariesWithoutPath = libraries
      .filter((_, index) => paths[index]!.trim() === '')
      .map(({ name }) => name)
  } catch (error) {
    services.log.warning(`The recycle bin paths could not be read: ${getErrorText(error, services.secrets)}`)
  }
}

/**
 * True when every library has a recycle bin path, so that the service can replace a file without the owner. False
 * before the first read of the paths succeeds.
 */
export function areRecycleBinsSet(services: Pick<Services, 'recycleBins'>): boolean {
  return services.recycleBins.librariesWithoutPath?.length === 0
}

/**
 * Reads the paths again for a state answer while a path is missing, so that the page shows the change of the owner
 * before the next round. When every path is set, only the rounds read them.
 */
export async function checkRecycleBinsForState(services: Services): Promise<void> {
  if (areRecycleBinsSet(services)) return
  const readAt = services.recycleBins.readAt
  if (readAt !== undefined && services.now().getTime() - readAt < STATE_READ_INTERVAL_MS) return
  await checkRecycleBins(services)
}
