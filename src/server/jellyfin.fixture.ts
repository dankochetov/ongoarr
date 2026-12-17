import { createJellyfinClient } from './jellyfin'
import type { Log } from './log'

export const JELLYFIN_KEY = 'invented-jellyfin-key'

/** A field that is null stands for a value that Jellyfin leaves out. A case can also give a value of the wrong type. */
export type InventedUserData = { Played?: unknown }

/** One Jellyfin item of an episode or a movie, as Jellyfin lists it for one user. */
export type InventedItem = {
  season?: number
  number?: number
  numberEnd?: number
  locationType?: string
  /** Jellyfin sends the playback position of a started item, and the service does not read it. */
  playbackPositionTicks?: number
  /** The user data by user id. A user that is not listed gets no UserData. */
  userData: Record<string, InventedUserData>
}

export type InventedSeries = { id: string; tvdbId?: string; tmdbId?: string; kind?: 'Series' | 'Movie'; items: InventedItem[] }

export type InventedJellyfin = {
  userIds: string[]
  /** The ids of the users that see each series or movie. Without an entry every user sees it. */
  visibleTo?: Record<string, string[]>
  series: InventedSeries[]
  /** The endpoint (with its query) that fails, for example 'Users'. */
  failingEndpoint?: string
  /** One user gets an incomplete list from the series and movie lists ('Items') or from the episode list ('Shows'). */
  incompleteAnswer?: { userId: string; endpoint: 'Items' | 'Shows'; kind: 'withoutItems' | 'cutShort' }
  /** The answer of 'Users' is no list. */
  hasUsersWithoutList?: boolean
  /** Each request waits for this promise before it gets its answer. A promise that never ends is a hanging Jellyfin. */
  holdAnswers?: Promise<void>
}

/**
 * No test calls Jellyfin. This stands in for the network with the Jellyfin 10.11 answers. It records each request
 * so that a case can show that no call was made, and that no address holds the key.
 */
export function createInventedJellyfin(jellyfin: InventedJellyfin, log: Pick<Log, 'warning' | 'info'> = noLog) {
  const requests: { url: string; authorization: string | null }[] = []
  const fetchAnswer = async (_service: string, url: string | URL, init: RequestInit) => {
    await Promise.resolve()
    const address = new URL(url)
    const authorization = new Headers(init.headers).get('Authorization')
    requests.push({ url: String(url), authorization })
    await jellyfin.holdAnswers
    const endpoint = address.pathname.slice(1)
    if (jellyfin.failingEndpoint !== undefined && endpoint.startsWith(jellyfin.failingEndpoint)) {
      return new Response('Server error', { status: 500 })
    }
    const userId = address.searchParams.get('userId')
    if (endpoint === 'Users') {
      return Response.json(jellyfin.hasUsersWithoutList ? {} : jellyfin.userIds.map((Id) => ({ Id, Name: `User ${Id}` })))
    }
    // The real server gives the count of all items next to the items.
    const listAnswer = (items: unknown[]) => {
      const fault = jellyfin.incompleteAnswer
      if (fault === undefined || fault.userId !== userId || !endpoint.startsWith(fault.endpoint)) {
        return Response.json({ Items: items, TotalRecordCount: items.length })
      }
      return fault.kind === 'withoutItems'
        ? Response.json({ TotalRecordCount: items.length })
        : Response.json({ Items: items, TotalRecordCount: items.length + 1 })
    }
    const isVisible = (series: InventedSeries) => jellyfin.visibleTo?.[series.id]?.includes(userId ?? '') ?? true
    if (endpoint === 'Items') {
      const kind = address.searchParams.get('includeItemTypes')
      const items = jellyfin.series
        .filter((series) => (series.kind ?? 'Series') === kind && isVisible(series))
        .map((series) => ({
          Id: series.id,
          ProviderIds: { ...(series.tvdbId ? { Tvdb: series.tvdbId } : {}), ...(series.tmdbId ? { Tmdb: series.tmdbId } : {}) },
          ...(kind === 'Movie' ? toEpisodeItem(series.items[0]!, userId) : {}),
        }))
      return listAnswer(items)
    }
    const seriesId = endpoint.split('/')[1]
    const series = jellyfin.series.find((item) => item.id === seriesId)!
    return listAnswer(series.items.map((item) => ({ Id: `${series.id}-${item.number}`, ...toEpisodeItem(item, userId) })))
  }
  const client = createJellyfinClient({ jellyfinUrl: 'http://jellyfin:8096', jellyfinApiKey: JELLYFIN_KEY }, log, fetchAnswer)
  // A case can change the answers while the client stays the same.
  return { client, requests, answers: jellyfin }
}

function toEpisodeItem(item: InventedItem, userId: string | null) {
  const data = item.userData[userId ?? '']
  return {
    ParentIndexNumber: item.season,
    IndexNumber: item.number,
    IndexNumberEnd: item.numberEnd,
    LocationType: item.locationType ?? 'FileSystem',
    ...(data === undefined ? {} : { UserData: { PlaybackPositionTicks: item.playbackPositionTicks, ...data } }),
  }
}

const noLog = { warning: () => {}, info: () => {} }

/** The id of the user in the invented Jellyfin of a case. */
export const USER_ID = 'user-1'

/**
 * A Jellyfin with one user and one series. It has each given episode, and the user watched the listed ones.
 * Without a TVDB id Jellyfin has no series that matches.
 */
export function createJellyfinOfEpisodes(
  tvdbId: number | null,
  episodes: readonly { seasonNumber: number; episodeNumber: number }[],
  watched: readonly { seasonNumber: number; episodeNumber: number }[] = [],
) {
  const createItems = (watchedEpisodes: typeof watched) =>
    episodes.map((episode) => ({
      season: episode.seasonNumber,
      number: episode.episodeNumber,
      userData: {
        [USER_ID]: {
          Played: watchedEpisodes.some(
            (item) => item.seasonNumber === episode.seasonNumber && item.episodeNumber === episode.episodeNumber,
          ),
        },
      },
    }))
  const invented = createInventedJellyfin({
    userIds: [USER_ID],
    series: tvdbId === null ? [] : [{ id: 'series-1', tvdbId: String(tvdbId), items: createItems(watched) }],
  })
  return {
    ...invented,
    /** Changes the answers, so that exactly the given episodes are watched. The client stays the same. */
    setWatched(watchedEpisodes: typeof watched) {
      const [series] = invented.answers.series
      if (series !== undefined) series.items = createItems(watchedEpisodes)
    },
  }
}

export const INVENTED_TVDB_ID = 555

/** A Jellyfin that has the first 3 seasons of 40 episodes each for one series, and the user watched none of them. */
export function createJellyfinOfEveryEpisode(tvdbId: number | null = INVENTED_TVDB_ID) {
  const episodes = [1, 2, 3].flatMap((seasonNumber) =>
    Array.from({ length: 40 }, (_, index) => ({ seasonNumber, episodeNumber: index + 1 })),
  )
  return createJellyfinOfEpisodes(tvdbId, episodes)
}

/** A Jellyfin with one user and one movie. The user watched the movie, or not. */
export function createJellyfinOfMovie(tmdbId: number | null, isWatched = false) {
  return createInventedJellyfin({
    userIds: [USER_ID],
    series:
      tmdbId === null
        ? []
        : [{ id: 'movie-1', kind: 'Movie', tmdbId: String(tmdbId), items: [{ userData: { [USER_ID]: { Played: isWatched } } }] }],
  })
}
