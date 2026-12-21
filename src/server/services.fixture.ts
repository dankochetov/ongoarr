import { EMPTY_ANIME_LISTS } from './anime-lists'
import { createJellyfinClient } from './jellyfin'
import { createLock } from './jobs'
import type { Services } from './jobs'
import { startWantedFiles } from './qbittorrent'
import type { Download, ListedTorrent, QbittorrentClient } from './qbittorrent'
import type { Provider, ProviderName } from './providers/provider'
import { createProviderRegistry } from './providers/registry'
import type { RadarrClient } from './radarr'
import type { SonarrClient } from './sonarr'
import type { TorrentFile } from './torrent'

export function failTheCase(): never {
  throw new Error('The case does not expect this call.')
}

export type LogEntry = { level: 'info' | 'warning' | 'error'; message: string; error?: unknown }

export type GivenServices = Partial<Omit<Services, 'sonarr' | 'radarr' | 'qbittorrent'>> & {
  sonarr?: Partial<SonarrClient>
  /** Without this field, movies are off. */
  radarr?: Partial<RadarrClient>
  qbittorrent?: Partial<QbittorrentClient>
}

/**
 * No test calls Sonarr, qBittorrent, a provider or a tracker. The services of a case answer with the values of the case,
 * and a call that the case does not give fails the case. The log keeps its lines for the case, and the lock is
 * the real lock.
 */
export function createServices(given: GivenServices = {}) {
  const logEntries: LogEntry[] = []
  const { sonarr, radarr, qbittorrent, ...others } = given
  const log: Services['log'] = {
    info: (message) => {
      logEntries.push({ level: 'info', message })
    },
    warning: (message) => {
      logEntries.push({ level: 'warning', message })
    },
    error: (message, error) => {
      logEntries.push({ level: 'error', message, error })
    },
  }
  const services: Services = {
    sonarr: {
      getSeries: failTheCase,
      getEpisodes: failTheCase,
      getEpisodesByIds: failTheCase,
      getEpisodeFiles: failTheCase,
      getSeriesDetails: failTheCase,
      sendImportCheck: failTheCase,
      runCommand: failTheCase,
      getTitles: failTheCase,
      getStatusOfSeries: failTheCase,
      getTitlesAndStatus: failTheCase,
      updateSeries: failTheCase,
      parse: failTheCase,
      getImage: failTheCase,
      getLargePoster: failTheCase,
      lookupSeries: failTheCase,
      addSeries: failTheCase,
      getRootFolders: failTheCase,
      getQualityProfiles: failTheCase,
      getRecycleBin: failTheCase,
      ...sonarr,
    },
    radarr:
      radarr === undefined
        ? null
        : {
            getRootFolders: failTheCase,
            getQualityProfiles: failTheCase,
            getRecycleBin: failTheCase,
            runCommand: failTheCase,
            getMovies: failTheCase,
            getMovie: failTheCase,
            getMovieFile: failTheCase,
            lookupMovies: failTheCase,
            addMovie: failTheCase,
            setMonitored: failTheCase,
            sendImportCheck: failTheCase,
            getImage: failTheCase,
            getLargePoster: failTheCase,
            ...radarr,
          },
    qbittorrent: {
      checkLogin: failTheCase,
      getTorrents: failTheCase,
      getTorrent: failTheCase,
      createMissingCategory: failTheCase,
      getProgress: failTheCase,
      startWantedFiles: failTheCase,
      startTorrent: failTheCase,
      getMagnetOrEntryTorrent: failTheCase,
      ...qbittorrent,
    },
    providers: createProviderRegistry([], failTheCase),
    getAnimeLists: () => EMPTY_ANIME_LISTS,
    getRussianTitle: async () => null,
    // A case without its own Jellyfin has an empty key, so every watch state is not known.
    jellyfin: createJellyfinClient({ jellyfinUrl: 'http://jellyfin:8096', jellyfinApiKey: '' }, log),
    log,
    secrets: ['invented-sonarr-key', 'invented-radarr-key', 'invented-qbittorrent-password', 'invented-jackett-key', 'invented-jellyfin-key'],
    now: () => new Date('2026-10-13T08:00:00.250Z'),
    wait: failTheCase,
    runLocked: createLock(),
    recycleBins: { librariesWithoutPath: [] },
    sendNotification: () => {},
    ...others,
  }
  return { services, logEntries }
}

/** A provider that is on and can download. Its search fails the case. */
export function createInventedProvider(name: ProviderName, getTorrent: Provider['getTorrent']): Provider {
  return { name, capabilities: ['titleSearch', 'torrentDownload'], searchTitle: failTheCase, getTorrent }
}

type EntryFile = { name: string; size: number; priority: number; progress: number }

export type InventedEntry = { files: EntryFile[]; isStarted: boolean }

/** The files in the form in which qBittorrent reports a new torrent: each file is wanted and has no data. */
export function toNewEntryFiles(files: readonly TorrentFile[]): EntryFile[] {
  return files.map(({ name, size }) => ({ name, size, priority: 1, progress: 0 }))
}

/** The priority of each file of an entry by the file name. A torrent that qBittorrent does not have gives nothing. */
export function getPriorities(entry: InventedEntry | undefined): Record<string, number> | null {
  return entry === undefined ? null : Object.fromEntries(entry.files.map((file) => [file.name, file.priority]))
}

/**
 * No test calls qBittorrent. This object stands in for qBittorrent with one entry for each torrent that it has, and
 * the start of the wanted files is the real code. An add gives the entry the files that the case gives for the info
 * hash, because qBittorrent reads them from the .torrent bytes. A removal takes the entry away.
 */
export function createInventedQbittorrent(
  torrentFiles: Record<string, readonly TorrentFile[]>,
  entries = new Map<string, InventedEntry>(),
) {
  const getCalls = (infoHash: string): Parameters<typeof startWantedFiles>[1] => ({
    getCategories: failTheCase,
    createCategory: failTheCase,
    getEntry: () => Promise.resolve(entries.has(infoHash) ? { name: infoHash } : null),
    getFiles: () => Promise.resolve(entries.get(infoHash)?.files ?? null),
    getComment: failTheCase,
    addMagnetLink: failTheCase,
    addTorrent: () => {
      entries.set(infoHash, { files: toNewEntryFiles(torrentFiles[infoHash] ?? failTheCase()), isStarted: false })
      return Promise.resolve()
    },
    exportTorrent: failTheCase,
    removeEntry: () => {
      entries.delete(infoHash)
      return Promise.resolve()
    },
    setFilePriority: (_infoHash, positions, priority) => {
      const entry = entries.get(infoHash)!
      entry.files = entry.files.map((file, place) => (positions.includes(place) ? { ...file, priority } : file))
      return Promise.resolve()
    },
    startTorrent: () => {
      entries.get(infoHash)!.isStarted = true
      return Promise.resolve()
    },
    writeLogLine: failTheCase,
    getTime: () => 0,
    wait: failTheCase,
  })
  const getTorrent = (infoHash: string): Promise<ListedTorrent | null> => {
    const entry = entries.get(infoHash)
    if (entry === undefined) return Promise.resolve(null)
    return Promise.resolve({
      infoHash,
      name: infoHash,
      category: 'ongoarr',
      progress: 0,
      size: entry.files.reduce((sum, file) => sum + file.size, 0),
      state: entry.isStarted ? 'downloading' : 'stoppedDL',
      addedAt: null,
      seedCount: null,
      savePath: '/downloads/ongoarr',
      tracker: '',
    })
  }
  return {
    entries,
    client: {
      startWantedFiles: (download: Download) => startWantedFiles(download, getCalls(download.infoHash)),
      getTorrent,
      startTorrent: (infoHash: string) => getCalls(infoHash).startTorrent(infoHash),
    },
  }
}
