import type { Episode } from '../shared/episodes'
import { getLastPathPart } from '../shared/versions'
import type { Config } from './config'
import { OwnerError } from './errors'
import { isVideo } from './file-names'
import { fetchWithDeadline } from './http'
import type { ImportCheckAnswer, ImportCheck } from './import'
import { IMAGE_FILE_NAMES, createLibraryCalls, getImportCheckAnswer, parseSubtitleLanguages } from './library-http'
import type { LibraryImageKind } from './library-http'
import { pickLibraryOption } from './library-settings'
import type { SonarrReading } from './mapping'
import type { TorrentFile } from './torrent'

type SonarrSeason = {
  seasonNumber: number
  monitored: boolean
  statistics?: { episodeCount?: number; episodeFileCount?: number } | null
}

/** Sonarr can omit the season list and every other value besides the id and the title. */
export type SonarrSeries = {
  id: number
  tvdbId?: number
  title: string
  seasons?: SonarrSeason[]
  year?: number | null
  status?: string | null
  overview?: string | null
  /** The time when Sonarr added the series. */
  added?: string | null
  genres?: string[] | null
}

/**
 * The fields of a series that the service changes. Every other field keeps the value that Sonarr has.
 * The monitored seasons are the full list: every other season becomes unmonitored. Season 0 keeps its flag.
 */
export type SeriesChange = { monitorNewItems?: 'all'; monitoredSeasons?: readonly number[] }

/** A series of a lookup in the form that Sonarr returns. The add sends it back with the changed fields. */
type SonarrLookupSeries = {
  /** Sonarr gives 0 or nothing for a series that is not in the library. */
  id?: number | null
  tvdbId: number
  title: string
  year?: number | null
  status?: string | null
  remotePoster?: string | null
  images?: { coverType: string; remoteUrl?: string | null }[] | null
  seasons?: SonarrSeason[] | null
  genres?: string[] | null
}

/** A series that the add search found. */
export type FoundSeries = {
  tvdbId: number
  title: string
  year: number | null
  /** For example 'continuing', 'ended' or 'upcoming'. */
  status: string
  posterUrl: string | null
  /** The id of the series in the library, or nothing for a series that the library does not have. */
  seriesId: number | null
  /** The seasons without the specials of season 0. */
  seasonNumbers: number[]
  /** The anime check of the nyaa work: the id lists or the genre Anime. */
  isAnime: boolean
}

/** A series of a lookup before the service knows if it is an anime. */
export type LookedUpSeries = Omit<FoundSeries, 'isAnime'> & { genres: string[] }

export function toLookedUpSeries(series: SonarrLookupSeries): LookedUpSeries {
  const poster = series.images?.find((image) => image.coverType === 'poster')
  return {
    tvdbId: series.tvdbId,
    title: series.title,
    year: series.year || null,
    status: series.status ?? 'continuing',
    posterUrl: series.remotePoster || poster?.remoteUrl || null,
    seriesId: series.id || null,
    genres: series.genres ?? [],
    seasonNumbers: (series.seasons ?? [])
      .map((season) => season.seasonNumber)
      .filter((seasonNumber) => seasonNumber > 0)
      .sort((first, second) => first - second),
  }
}

export type AddSeriesRequest = { tvdbId: number; monitoredSeasons: readonly number[]; isFollowed: boolean }

/**
 * The body of the add. Sonarr starts no search for the new series. Every series is a standard series with season
 * folders, also an anime. The specials of season 0 are never monitored.
 */
export function buildAddSeriesBody(
  series: SonarrLookupSeries,
  request: AddSeriesRequest,
  settings: { rootFolderPath: string; qualityProfileId: number },
) {
  return {
    ...series,
    seasons: (series.seasons ?? []).map((season) => ({
      ...season,
      monitored: season.seasonNumber > 0 && request.monitoredSeasons.includes(season.seasonNumber),
    })),
    rootFolderPath: settings.rootFolderPath,
    qualityProfileId: settings.qualityProfileId,
    seriesType: 'standard',
    seasonFolder: true,
    monitored: true,
    ...(request.isFollowed ? { monitorNewItems: 'all' } : {}),
    addOptions: { searchForMissingEpisodes: false, searchForCutoffUnmetEpisodes: false },
  }
}

/** Applies a change to a series as Sonarr has it. The specials of season 0 keep their monitored flag. */
export function applySeriesChange(series: Record<string, unknown>, change: SeriesChange): Record<string, unknown> {
  const { monitoredSeasons, ...fields } = change
  if (monitoredSeasons === undefined) return { ...series, ...fields }
  const seasons = ((series.seasons ?? []) as SonarrSeason[]).map((season) => ({
    ...season,
    monitored: season.seasonNumber === 0 ? season.monitored : monitoredSeasons.includes(season.seasonNumber),
  }))
  return { ...series, ...fields, seasons }
}

/** One series in the form that Sonarr returns. Sonarr can omit a list and the year. */
type SonarrSeriesDetails = SonarrSeries & {
  /** Sonarr gives -1 or nothing as the season of a title for every season. */
  alternateTitles?: { title: string; seasonNumber?: number | null; sceneSeasonNumber?: number | null }[] | null
  year?: number | null
}

/** What the release search needs of a series. The alternate titles are in the order of Sonarr. */
export type SeriesDetails = {
  title: string
  alternateTitles: string[]
  genres: string[]
  year: number | null
  tvdbId: number | null
}

/**
 * An alternate title for one season, such as 'Moonlit Harbor S02', is left out, because a search query holds
 * no season number.
 */
export function toSeriesDetails(series: SonarrSeriesDetails): SeriesDetails {
  const forEverySeason = (series.alternateTitles ?? []).filter(
    (alternate) => (alternate.seasonNumber ?? -1) < 0 && (alternate.sceneSeasonNumber ?? -1) < 0,
  )
  const [title = series.title, ...alternateTitles] = getSeriesTitles({ ...series, alternateTitles: forEverySeason })
  return { title, alternateTitles, genres: series.genres ?? [], year: series.year || null, tvdbId: series.tvdbId || null }
}

/** One episode file in the form that Sonarr returns. Sonarr can omit every value other than the ids. */
type SonarrEpisodeFile = {
  id: number
  seasonNumber: number
  releaseGroup?: string | null
  sceneName?: string | null
  quality?: { quality?: { resolution?: number | null } | null } | null
  mediaInfo?: { subtitles?: string | null } | null
}

export type EpisodeFile = {
  id: number
  seasonNumber: number
  releaseGroup: string | null
  /** The height of the picture in lines, such as 1080. */
  resolution: number | null
  /** The library subtitle list. Sonarr names a language by its name or by its code. */
  subtitleLanguages: string[]
  sceneName: string | null
}

export function toEpisodeFile(file: SonarrEpisodeFile): EpisodeFile {
  return {
    id: file.id,
    seasonNumber: file.seasonNumber,
    releaseGroup: file.releaseGroup || null,
    resolution: file.quality?.quality?.resolution || null,
    subtitleLanguages: parseSubtitleLanguages(file.mediaInfo?.subtitles),
    sceneName: file.sceneName || null,
  }
}

/** The title of a series and each alternate title that Sonarr has, without empty texts. */
export function getSeriesTitles(series: SonarrSeriesDetails): string[] {
  const titles = [series.title, ...(series.alternateTitles ?? []).map((alternate) => alternate.title)]
  return titles.filter((title) => typeof title === 'string' && title !== '')
}

/**
 * Sonarr's readings for a mapping: one for each video file, under the name of the file. Sonarr never reads the
 * torrent name. Sonarr needs the base name of a file as the title and a slash before the full name as the path.
 */
export async function getSonarrReadings(
  parseName: (title: string, path?: string) => Promise<SonarrReading | null>,
  files: readonly TorrentFile[],
): Promise<Record<string, SonarrReading | null>> {
  const sonarrReadings: Record<string, SonarrReading | null> = {}
  for (const file of files.filter((item) => isVideo(item.name))) {
    sonarrReadings[file.name] = await parseName(getLastPathPart(file.name), `/${file.name}`)
  }
  return sonarrReadings
}

export type SonarrClient = ReturnType<typeof createSonarrClient>

export function createSonarrClient(
  config: Pick<Config, 'sonarrUrl' | 'sonarrApiKey' | 'sonarrRootFolder' | 'sonarrQualityProfile'>,
  fetchAnswer: typeof fetchWithDeadline = fetchWithDeadline,
) {
  const access = { name: 'Sonarr', url: config.sonarrUrl, urlVariable: 'SONARR_URL', apiKey: config.sonarrApiKey } as const
  const { call, getRootFolders, getQualityProfiles, getRecycleBin, runCommand, getImage, getLargePoster } = createLibraryCalls(
    access,
    fetchAnswer,
  )

  return {
    getRootFolders,
    getQualityProfiles,
    getRecycleBin,

    /** The series that Sonarr finds for a search text. A term such as 'tvdb:81189' finds one series by its id. */
    async lookupSeries(term: string): Promise<LookedUpSeries[]> {
      const found = ((await call('series/lookup', { parameters: { term } })) ?? []) as SonarrLookupSeries[]
      return found.map(toLookedUpSeries)
    },

    /** Adds a series to Sonarr and gives its id in the library. */
    async addSeries(request: AddSeriesRequest): Promise<number> {
      const [found, rootFolders, qualityProfiles] = await Promise.all([
        call('series/lookup', { parameters: { term: `tvdb:${request.tvdbId}` } }),
        getRootFolders(),
        getQualityProfiles(),
      ])
      const series = ((found ?? []) as SonarrLookupSeries[]).find((item) => item.tvdbId === request.tvdbId)
      if (series === undefined) {
        throw new OwnerError(`Sonarr found no series with the TVDB id ${request.tvdbId}. Search again, then add the series.`)
      }
      const rootFolder = pickLibraryOption(config.sonarrRootFolder, rootFolders, 'Sonarr', 'SONARR_ROOT_FOLDER')
      const profile = pickLibraryOption(config.sonarrQualityProfile, qualityProfiles, 'Sonarr', 'SONARR_QUALITY_PROFILE')
      const settings = { rootFolderPath: rootFolder.name, qualityProfileId: profile.id }
      const added = (await call('series', { body: buildAddSeriesBody(series, request, settings) })) as { id: number }
      return added.id
    },

    async getSeries(): Promise<SonarrSeries[]> {
      return ((await call('series')) ?? []) as SonarrSeries[]
    },

    async getEpisodes(seriesId: number): Promise<Episode[]> {
      return ((await call('episode', { parameters: { seriesId } })) ?? []) as Episode[]
    },

    async getEpisodesByIds(episodeIds: readonly number[]): Promise<Episode[]> {
      return ((await call('episode', { parameters: { episodeIds } })) ?? []) as Episode[]
    },

    /** The episode files of one series with their release group, resolution and library subtitle list. */
    async getEpisodeFiles(seriesId: number): Promise<EpisodeFile[]> {
      const files = ((await call('episodefile', { parameters: { seriesId } })) ?? []) as SonarrEpisodeFile[]
      return files.map(toEpisodeFile)
    },

    /** Sonarr's check of one file for the manual import. */
    async sendImportCheck(check: ImportCheck): Promise<ImportCheckAnswer> {
      return getImportCheckAnswer('Sonarr', await call('manualimport', { body: [check] }), check.path)
    },

    runCommand,

    /** The titles of one series. Sonarr answers 404 for an id that it does not have. */
    async getTitles(seriesId: number): Promise<string[]> {
      return getSeriesTitles((await call(`series/${seriesId}`)) as SonarrSeriesDetails)
    },

    /** The titles, the status and the TVDB id of one series. Sonarr answers 404 for an id that it does not have. */
    async getTitlesAndStatus(seriesId: number): Promise<{ titles: string[]; status: string; tvdbId: number | null }> {
      const series = (await call(`series/${seriesId}`)) as SonarrSeriesDetails & { status: string }
      return { titles: getSeriesTitles(series), status: series.status, tvdbId: series.tvdbId || null }
    },

    /** The titles, the genres, the year and the TVDB id of one series. Sonarr answers 404 for an id that it does not have. */
    async getSeriesDetails(seriesId: number): Promise<SeriesDetails> {
      return toSeriesDetails((await call(`series/${seriesId}`)) as SonarrSeriesDetails)
    },

    /** Sonarr replaces the whole series on an update, so the update sends the series as Sonarr has it now. */
    async updateSeries(seriesId: number, change: SeriesChange): Promise<void> {
      const series = (await call(`series/${seriesId}`)) as Record<string, unknown>
      await call(`series/${seriesId}`, { body: applySeriesChange(series, change), method: 'PUT' })
    },

    /** The status of one series, for example 'continuing' or 'ended'. */
    async getStatusOfSeries(seriesId: number): Promise<string> {
      return ((await call(`series/${seriesId}`)) as { status: string }).status
    },

    /** Sonarr's reading of a file name, or nothing when Sonarr read nothing. */
    async parse(title: string, path?: string): Promise<SonarrReading | null> {
      const parameters = { title, path }
      const answer = (await call('parse', { parameters })) as { parsedEpisodeInfo?: SonarrReading } | null
      return answer?.parsedEpisodeInfo ?? null
    },

    /**
     * The JPEG bytes of the poster in the width of 250 pixels or of the backdrop in full size. It gives nothing
     * when Sonarr has no such image.
     */
    getImage(seriesId: number, kind: LibraryImageKind): Promise<Uint8Array<ArrayBuffer> | null> {
      return getImage(`mediacover/${seriesId}/${IMAGE_FILE_NAMES[kind]}`)
    },

    /** The poster in a larger size for the card of a notification. */
    getLargePoster,
  }
}
