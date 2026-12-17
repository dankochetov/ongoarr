import type { SeasonAndEpisodeNumber } from '../shared/episodes'
import { getDefault } from '../shared/settings'
import type { Config } from './config'
import { OwnerError, getErrorText } from './errors'
import { fetchWithDeadline, parseJsonAnswer } from './http'
import type { Log } from './log'

// A call can run under the lock of the service, so a slow Jellyfin must not hold it for long.
const CALL_DEADLINE_SECONDS = 15

/** What Jellyfin says about one episode or one movie. Anything that Jellyfin does not show clearly is 'unknown'. */
export type WatchState = 'watched' | 'unwatched' | 'unknown'

/** The watch state of an episode. An episode that Jellyfin does not have is 'unknown'. */
export type EpisodeWatchStates = (episode: SeasonAndEpisodeNumber) => WatchState

/** The watch states of a series from Jellyfin, or the error text of a failed read. A read gives no banner problem. */
export type PageStatesRead = { kind: 'read'; getState: EpisodeWatchStates } | { kind: 'failed'; errorText: string }

/**
 * Why the service cannot read watch states now. It is null after a successful read. The key page is the address of
 * the page where an administrator creates a key, or null while the address is the default, which a browser cannot open.
 */
export type JellyfinProblem = { kind: 'keyIsEmpty'; keyPageUrl: string | null } | { kind: 'readFailed'; errorText: string }

function getKeyPageUrl(jellyfinUrl: string): string | null {
  const baseUrl = jellyfinUrl.replace(/\/+$/, '')
  return baseUrl === getDefault('JELLYFIN_URL') ? null : `${baseUrl}/web/#/dashboard/keys`
}

type JellyfinUserData = { Played?: boolean | null }

type JellyfinItem = {
  Id: string
  ProviderIds?: Record<string, string> | null
  ParentIndexNumber?: number | null
  IndexNumber?: number | null
  IndexNumberEnd?: number | null
  LocationType?: string | null
  UserData?: JellyfinUserData | null
}

/** Only a Played value that is a boolean says something. Every other answer is not known. */
function getUserState(item: JellyfinItem): WatchState {
  const played = item.UserData?.Played
  if (played === true) return 'watched'
  return played === false ? 'unwatched' : 'unknown'
}

/**
 * Joins the states that the users have for one episode or movie. One watched user wins. Without one, one unknown
 * state makes the result unknown, because that user could have watched the item. Without any state it is unknown.
 */
function joinWatchStates(states: readonly WatchState[]): WatchState {
  if (states.includes('watched')) return 'watched'
  if (states.length === 0 || states.includes('unknown')) return 'unknown'
  return 'unwatched'
}

export type JellyfinClient = ReturnType<typeof createJellyfinClient>

/**
 * Reads the watch states from Jellyfin. A read never throws and keeps nothing: a failed read gives 'unknown' for every
 * item. The API key travels only in the Authorization header. The client keeps only the problem of the last read of
 * a decision, and it logs a problem only when the problem changes. A read for the page (readPageStates) changes
 * neither the problem nor the log, so the banner follows the reads that decide about files.
 */
export function createJellyfinClient(
  config: Pick<Config, 'jellyfinUrl' | 'jellyfinApiKey'>,
  log: Pick<Log, 'warning' | 'info'>,
  fetchAnswer: typeof fetchWithDeadline = fetchWithDeadline,
) {
  const hasKey = config.jellyfinApiKey !== ''
  let lastErrorText: string | null = null

  async function call(endpoint: string, parameters: Record<string, string> = {}): Promise<unknown> {
    const query = new URLSearchParams(parameters).toString()
    const url = `${config.jellyfinUrl}/${endpoint}${query === '' ? '' : `?${query}`}`
    const headers = { Authorization: `MediaBrowser Token="${config.jellyfinApiKey}"` }
    const response = await fetchAnswer('Jellyfin', url, { method: 'GET', headers }, CALL_DEADLINE_SECONDS)
    if (!response.ok) {
      const bodyText = new TextDecoder().decode((await response.bytes()).subarray(0, 200))
      throw new OwnerError(
        `Jellyfin answered ${response.status} to ${endpoint}: ${bodyText}. Check JELLYFIN_URL and JELLYFIN_API_KEY in 'Settings', then read the Jellyfin log.`,
      )
    }
    return parseJsonAnswer('Jellyfin', 'JELLYFIN_URL', endpoint, await response.text())
  }

  /** A list without its Items, or with fewer Items than its count, could hide a watched state of one user. */
  async function getItems(endpoint: string, parameters: Record<string, string>): Promise<JellyfinItem[]> {
    const answer = (await call(endpoint, parameters)) as { Items?: unknown; TotalRecordCount?: unknown } | null
    const items = answer?.Items
    if (!Array.isArray(items) || (typeof answer?.TotalRecordCount === 'number' && answer.TotalRecordCount > items.length)) {
      throw new OwnerError(
        `Jellyfin gave an incomplete list of items for ${endpoint}. Check JELLYFIN_URL in 'Settings' and read the Jellyfin log, then wait for the next check.`,
      )
    }
    return items as JellyfinItem[]
  }

  /** Each user and each Jellyfin item with the provider id gives its own answer, so one library file can show twice. */
  async function readUserItems(
    kind: 'Series' | 'Movie',
    providerName: 'Tvdb' | 'Tmdb',
    providerId: number,
  ): Promise<{ userId: string; item: JellyfinItem }[][]> {
    const users = await call('Users')
    if (!Array.isArray(users)) {
      throw new OwnerError("Jellyfin gave no list of users. Check JELLYFIN_URL in 'Settings' and read the Jellyfin log, then wait for the next check.")
    }
    const result: { userId: string; item: JellyfinItem }[][] = []
    for (const { Id: userId } of users as { Id: string }[]) {
      const parameters = { userId, recursive: 'true', includeItemTypes: kind, fields: 'ProviderIds' }
      const items = (await getItems('Items', parameters)).filter(
        (item) => item.ProviderIds?.[providerName] === String(providerId),
      )
      result.push(items.map((item) => ({ userId, item })))
    }
    return result
  }

  async function readSeriesStates(tvdbId: number): Promise<EpisodeWatchStates> {
    const statesByCode = new Map<string, WatchState[]>()
    for (const userItems of await readUserItems('Series', 'Tvdb', tvdbId)) {
      for (const { userId, item } of userItems) {
        const parameters = { userId, fields: 'ProviderIds' }
        for (const episode of await getItems(`Shows/${item.Id}/Episodes`, parameters)) {
          // A virtual item has no file, so it says nothing about a watched file.
          const { ParentIndexNumber: season, IndexNumber: first } = episode
          if (episode.LocationType === 'Virtual' || season === undefined || season === null) continue
          if (first === undefined || first === null) continue
          const last = Math.max(first, episode.IndexNumberEnd ?? 0)
          for (let number = first; number <= last; number += 1) {
            const key = `${season}:${number}`
            statesByCode.set(key, [...(statesByCode.get(key) ?? []), getUserState(episode)])
          }
        }
      }
    }
    return (episode) => joinWatchStates(statesByCode.get(`${episode.seasonNumber}:${episode.episodeNumber}`) ?? [])
  }

  /** Runs a read. A failure is stored for the banner, and the caller gets the fallback. */
  async function guard<Result>(read: () => Promise<Result>, fallback: Result): Promise<Result> {
    try {
      const result = await read()
      if (lastErrorText !== null) log.info('Jellyfin was read again. Watch states are known.')
      lastErrorText = null
      return result
    } catch (error) {
      const errorText = getErrorText(error, [config.jellyfinApiKey])
      if (errorText !== lastErrorText) log.warning(`Jellyfin could not be read, so no file is replaced: ${errorText}`)
      lastErrorText = errorText
      return fallback
    }
  }

  return {
    /** Throws the failure of the read. It keeps no problem and logs nothing. */
    async checkAccess(): Promise<void> {
      if (!Array.isArray(await call('Users'))) {
        throw new OwnerError("Jellyfin gave no list of users. Check JELLYFIN_URL in 'Settings' and read the Jellyfin log, then test again.")
      }
    },

    /** The problem of the last read, or of the empty key. The banner shows it. */
    getProblem(): JellyfinProblem | null {
      if (!hasKey) return { kind: 'keyIsEmpty', keyPageUrl: getKeyPageUrl(config.jellyfinUrl) }
      return lastErrorText === null ? null : { kind: 'readFailed', errorText: lastErrorText }
    },

    /** One read of a series by its TVDB id, for a decision. The result answers for every episode of the series. */
    readEpisodeStates(tvdbId: number | null): Promise<EpisodeWatchStates> {
      const unknown: EpisodeWatchStates = () => 'unknown'
      if (!hasKey || tvdbId === null) return Promise.resolve(unknown)
      return guard(() => readSeriesStates(tvdbId), unknown)
    },

    /**
     * One read of a series by its TVDB id, for the page only. A failed read is an answer of its own, and it does not
     * touch the problem of the banner.
     */
    async readPageStates(tvdbId: number | null): Promise<PageStatesRead> {
      if (!hasKey || tvdbId === null) return { kind: 'read', getState: () => 'unknown' }
      try {
        return { kind: 'read', getState: await readSeriesStates(tvdbId) }
      } catch (error) {
        return { kind: 'failed', errorText: getErrorText(error, [config.jellyfinApiKey]) }
      }
    },

    /** One read of a movie by its TMDB id. */
    readMovieState(tmdbId: number | null): Promise<WatchState> {
      if (!hasKey || tmdbId === null) return Promise.resolve('unknown')
      return guard(async () => {
        const states = (await readUserItems('Movie', 'Tmdb', tmdbId))
          .flat()
          .filter(({ item }) => item.LocationType !== 'Virtual')
          .map(({ item }) => getUserState(item))
        return joinWatchStates(states)
      }, 'unknown' as WatchState)
    },
  }
}
