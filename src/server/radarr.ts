import type { Config } from './config'
import { OwnerError } from './errors'
import { fetchWithDeadline } from './http'
import type { ImportCheckAnswer, MovieImportCheck } from './import'
import { IMAGE_FILE_NAMES, createLibraryCalls, getImportCheckAnswer, parseSubtitleLanguages } from './library-http'
import type { LibraryImageKind } from './library-http'
import { pickLibraryOption } from './library-settings'

/** One movie file in the form that Radarr returns. Radarr can omit every value other than the ids. */
type RadarrMovieFile = {
  id: number
  movieId: number
  releaseGroup?: string | null
  edition?: string | null
  sceneName?: string | null
  quality?: { quality?: { resolution?: number | null } | null } | null
  mediaInfo?: { subtitles?: string | null } | null
}

export type MovieFile = {
  id: number
  movieId: number
  /** The height of the picture in lines, such as 1080. */
  resolution: number | null
  /** The library subtitle list. Radarr names a language by its name or by its code. */
  subtitleLanguages: string[]
  releaseGroup: string | null
  edition: string | null
  sceneName: string | null
}

export function toMovieFile(file: RadarrMovieFile): MovieFile {
  return {
    id: file.id,
    movieId: file.movieId,
    resolution: file.quality?.quality?.resolution || null,
    subtitleLanguages: parseSubtitleLanguages(file.mediaInfo?.subtitles),
    releaseGroup: file.releaseGroup || null,
    edition: file.edition || null,
    sceneName: file.sceneName || null,
  }
}

/** One movie in the form that Radarr returns. The list of movies holds the file of each movie that has one. */
type RadarrMovie = {
  id: number
  title: string
  tmdbId?: number | null
  imdbId?: string | null
  year?: number | null
  /** For example 'tba', 'announced', 'inCinemas' or 'released'. */
  status?: string | null
  monitored?: boolean | null
  movieFile?: RadarrMovieFile | null
  originalTitle?: string | null
  alternateTitles?: { title?: string | null }[] | null
  overview?: string | null
  added?: string | null
  digitalRelease?: string | null
}

export type Movie = {
  id: number
  title: string
  tmdbId: number | null
  imdbId: string | null
  year: number | null
  status: string
  isMonitored: boolean
  file: MovieFile | null
  /** The original title, then the alternate titles of Radarr. */
  alternateTitles: string[]
  overview: string | null
  /** The time when Radarr added the movie. */
  addedAt: string | null
  /** The digital release date that Radarr knows. */
  digitalRelease: string | null
}

export function toMovie(movie: RadarrMovie): Movie {
  return {
    id: movie.id,
    title: movie.title,
    tmdbId: movie.tmdbId || null,
    imdbId: movie.imdbId || null,
    year: movie.year || null,
    status: movie.status ?? 'tba',
    isMonitored: movie.monitored ?? false,
    file: movie.movieFile ? toMovieFile(movie.movieFile) : null,
    alternateTitles: [movie.originalTitle, ...(movie.alternateTitles ?? []).map((item) => item.title)].filter(
      (title): title is string => Boolean(title),
    ),
    overview: movie.overview || null,
    addedAt: movie.added || null,
    digitalRelease: movie.digitalRelease || null,
  }
}

/** The titles that name the movie in a torrent: the main title, then the other titles. */
export function getMovieTitles(movie: Pick<Movie, 'title' | 'alternateTitles'>): string[] {
  return [movie.title, ...movie.alternateTitles]
}

/** A movie of a lookup in the form that Radarr returns. The add sends it back with the changed fields. */
type RadarrLookupMovie = RadarrMovie & {
  tmdbId: number
  remotePoster?: string | null
  images?: { coverType: string; remoteUrl?: string | null }[] | null
}

/** A movie that the add search found. */
export type FoundMovie = {
  tmdbId: number
  title: string
  year: number | null
  status: string
  posterUrl: string | null
  /** The id of the movie in the library, or nothing for a movie that the library does not have. */
  movieId: number | null
}

export function toFoundMovie(movie: RadarrLookupMovie): FoundMovie {
  const poster = movie.images?.find((image) => image.coverType === 'poster')
  return {
    tmdbId: movie.tmdbId,
    title: movie.title,
    year: movie.year || null,
    status: movie.status ?? 'tba',
    posterUrl: movie.remotePoster || poster?.remoteUrl || null,
    movieId: movie.id || null,
  }
}

export type AddMovieRequest = { tmdbId: number; isFollowed: boolean }

/** The body of the add. Radarr starts no search for the new movie, and it monitors the movie only while it is followed. */
export function buildAddMovieBody(
  movie: RadarrLookupMovie,
  request: AddMovieRequest,
  settings: { rootFolderPath: string; qualityProfileId: number },
) {
  return {
    ...movie,
    rootFolderPath: settings.rootFolderPath,
    qualityProfileId: settings.qualityProfileId,
    monitored: request.isFollowed,
    addOptions: { searchForMovie: false },
  }
}

export type RadarrClient = ReturnType<typeof createRadarrClient>

export function createRadarrClient(
  config: Pick<Config, 'radarrUrl' | 'radarrApiKey' | 'radarrRootFolder' | 'radarrQualityProfile'>,
  fetchAnswer: typeof fetchWithDeadline = fetchWithDeadline,
) {
  const access = { name: 'Radarr', url: config.radarrUrl, urlVariable: 'RADARR_URL', apiKey: config.radarrApiKey } as const
  const { call, getRootFolders, getQualityProfiles, getRecycleBin, runCommand, getImage, getLargePoster } = createLibraryCalls(
    access,
    fetchAnswer,
  )

  return {
    getRootFolders,
    getQualityProfiles,
    getRecycleBin,
    runCommand,

    /** Every movie of Radarr with its file. */
    async getMovies(): Promise<Movie[]> {
      return (((await call('movie')) ?? []) as RadarrMovie[]).map(toMovie)
    },

    /** One movie with its file. Radarr answers 404 for an id that it does not have. */
    async getMovie(movieId: number): Promise<Movie> {
      return toMovie((await call(`movie/${movieId}`)) as RadarrMovie)
    },

    /** The file of one movie, or nothing for a movie without a file. */
    async getMovieFile(movieId: number): Promise<MovieFile | null> {
      const files = ((await call('moviefile', { parameters: { movieId } })) ?? []) as RadarrMovieFile[]
      return files[0] === undefined ? null : toMovieFile(files[0])
    },

    /** The movies that Radarr finds for a search text. A term such as 'tmdb:603' finds one movie by its id. */
    async lookupMovies(term: string): Promise<FoundMovie[]> {
      const found = ((await call('movie/lookup', { parameters: { term } })) ?? []) as RadarrLookupMovie[]
      return found.map(toFoundMovie)
    },

    /** Adds a movie to Radarr and gives its id in the library. */
    async addMovie(request: AddMovieRequest): Promise<number> {
      const [found, rootFolders, qualityProfiles] = await Promise.all([
        call('movie/lookup', { parameters: { term: `tmdb:${request.tmdbId}` } }),
        getRootFolders(),
        getQualityProfiles(),
      ])
      const movie = ((found ?? []) as RadarrLookupMovie[]).find((item) => item.tmdbId === request.tmdbId)
      if (movie === undefined) {
        throw new OwnerError(`Radarr found no movie with the TMDB id ${request.tmdbId}. Search again, then add the movie.`)
      }
      const rootFolder = pickLibraryOption(config.radarrRootFolder, rootFolders, 'Radarr', 'RADARR_ROOT_FOLDER')
      const profile = pickLibraryOption(config.radarrQualityProfile, qualityProfiles, 'Radarr', 'RADARR_QUALITY_PROFILE')
      const settings = { rootFolderPath: rootFolder.name, qualityProfileId: profile.id }
      const added = (await call('movie', { body: buildAddMovieBody(movie, request, settings) })) as { id: number }
      return added.id
    },

    /** Radarr replaces the whole movie on an update, so the update sends the movie as Radarr has it now. */
    async setMonitored(movieId: number, isMonitored: boolean): Promise<void> {
      const movie = (await call(`movie/${movieId}`)) as Record<string, unknown>
      await call(`movie/${movieId}`, { body: { ...movie, monitored: isMonitored }, method: 'PUT' })
    },

    /** Radarr's check of one file for the manual import. */
    async sendImportCheck(check: MovieImportCheck): Promise<ImportCheckAnswer> {
      return getImportCheckAnswer('Radarr', await call('manualimport', { body: [check] }), check.path)
    },

    /** The JPEG bytes of the image, or nothing when Radarr has no such image. */
    getImage(movieId: number, kind: LibraryImageKind): Promise<Uint8Array<ArrayBuffer> | null> {
      return getImage(`mediacover/${movieId}/${IMAGE_FILE_NAMES[kind]}`)
    },

    /** The poster in a larger size for the card of a notification. */
    getLargePoster,
  }
}
