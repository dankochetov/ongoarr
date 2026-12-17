import { z } from 'zod'
import { compareBySeasonAndNumber, formatEpisodeCode, formatSingleCode, getAbsoluteNumbers } from '../shared/episodes'
import type { Episode, EpisodeStatus, SeasonAndEpisodeNumber } from '../shared/episodes'
import { compareInNameOrder } from '../shared/name-order'
import type { SubtitleLevel } from '../shared/release-facts'
import { getDefaultSelection, getNamesWithoutConflict } from '../shared/selection'
import type { FileWithKind } from '../shared/selection'
import { getTopicKey } from '../shared/topic-key'
import type { EpisodeWatchStates, WatchState } from './jellyfin'
import { buildIsKept } from './watch-states'
import { findReleaseAnimeSeason } from './anime-seasons'
import { loadCandidates } from './candidates'
import type { CandidateItem } from './candidates'
import type { AnimeSeason } from './anime-seasons'
import { getMappingParameters } from './checks'
import { hasRussianSubtitleFile } from './detection'
import { loadFollowedSeriesIds, loadJobs, loadSources } from './db'
import type { Db } from './db'
import { getEpisodeStatus } from './episode-status'
import { OwnerError } from './errors'
import { getFileKinds } from './file-kinds'
import { readFileName } from './file-names'
import { getDownloadingEpisodeIds, parseJob } from './jobs'
import type { ParsedJob, Services } from './jobs'
import { mapFiles } from './mapping'
import { getProviderName, getSearchQueries } from './providers/provider'
import type { ReleaseRow } from './providers/provider'
import type { MappingResult, Numbering, SonarrReading, VideoMapping } from './mapping'
import {
  buildMovieSearchItem,
  buildWithRussianTitle,
  getDetectedRelease,
  getReleaseInput,
  getRowWithLinks,
} from './release-search'
import type { KeptLink, KeptRelease, KeptReleaseStore, ReleaseAnswer } from './release-search'
import { getMovieTitles } from './radarr'
import type { RadarrClient } from './radarr'
import type { Candidate, Source } from './schema'
import { getSonarrReadings } from './sonarr'
import { canBeFollowed, findSourceOfTorrentInSeries, getSource, getSourceTorrentRequest } from './sources'
import { parseTitle } from './title-parser'
import type { TitleFacts } from './title-parser'
import { getMagnetInfoHash, parseTorrent } from './torrent'
import type { Torrent, TorrentFile } from './torrent'

export const startEpisodeSchema = z.object({ seasonNumber: z.int().min(0), episodeNumber: z.int().min(1) })

export const infoHashSchema = z.string().regex(/^[0-9a-f]{40}$/)

const inputSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('torrentFile'), data: z.base64() }),
  // A topic link, a download link of an indexer or a direct torrent link.
  z.object({ kind: z.literal('link'), url: z.string() }),
  z.object({ kind: z.literal('magnet'), url: z.string() }),
  // A torrent that qBittorrent has.
  z.object({ kind: z.literal('qbittorrent'), infoHash: infoHashSchema }),
  // A result of the last release search, by the id that the server gave it.
  z.object({ kind: z.literal('searchResult'), id: z.int() }),
  // The current torrent of a source, by the id of the source.
  z.object({ kind: z.literal('source'), sourceId: z.int() }),
])

const itemInputSchema = z.discriminatedUnion('kind', [
  ...inputSchema.options,
  // A candidate of the series or of the movie, by its id.
  z.object({ kind: z.literal('candidate'), id: z.int() }),
])

export const previewRequestSchema = z.object({
  seriesId: z.int(),
  input: itemInputSchema.optional(),
  numbering: z
    .discriminatedUnion('kind', [
      z.object({ kind: z.literal('automatic') }),
      z.object({ kind: z.literal('season'), seasonNumber: z.int().min(1) }),
      z.object({ kind: z.literal('absolute'), startEpisode: startEpisodeSchema }),
    ])
    .optional(),
  /** On for a numbering that the owner chose, and off for a default. */
  isNumberingChosenByOwner: z.boolean().optional(),
  /** A later preview names the info hash of the kept preview. */
  infoHash: infoHashSchema.optional(),
  /**
   * On when the owner starts a replacement. The default selection then also takes each monitored episode that has a
   * file in the searched season, or in a season that the candidate covers.
   */
  isReplacement: z.boolean().optional(),
})

export type PreviewRequest = z.infer<typeof previewRequestSchema>

/** What the server keeps in memory for a previewed torrent, under its info hash. */
export type KeptPreview = {
  /** The bytes of the .torrent file, when the server has them. */
  torrentBytes: Uint8Array | null
  /** Every file of the torrent. A download request is checked against this list before qBittorrent is called. */
  files: readonly TorrentFile[]
  releaseName: string
  topicUrl: string | null
  /** The link that served the torrent. It can hold the API key of an indexer, so it never leaves the server. */
  downloadUrl: string | null
  /** The AniDB id of the anime season that the preview used. A confirm stores it on the source. */
  anidbId: number | null
  /** The subtitle level of the search result or the candidate that the preview came from. A new source stores it. */
  subtitleLevel?: SubtitleLevel
  /** The rutracker forum of the search result that the preview came from. A new source stores it. */
  forumId?: number
  /** The torrents of a joined nyaa row. The files of the preview are the files of all of them. */
  parts?: readonly TorrentPart[]
}

/** One torrent of a joined nyaa row. A download starts one job for each torrent that has a selected file. */
export type TorrentPart = Pick<KeptPreview, 'torrentBytes' | 'files' | 'releaseName'> & { infoHash: string }

/** The previews that the server keeps in memory under their info hash, until a download of one succeeded. */
export type KeptPreviews = Map<string, KeptPreview>

/**
 * Runs a download with the preview that the server kept under the info hash. Only a download that succeeded
 * drops the entry, so the owner can repeat a failed download without a new preview. Without an entry the
 * download is refused, also when qBittorrent has the torrent.
 */
export async function runWithKeptPreview<Result>(
  keptPreviews: KeptPreviews,
  infoHash: string,
  run: (kept: KeptPreview) => Promise<Result>,
): Promise<Result> {
  const kept = keptPreviews.get(infoHash)
  if (kept === undefined) {
    throw new OwnerError('The service no longer holds the preview of this torrent. Preview the torrent again.')
  }
  const result = await run(kept)
  keptPreviews.delete(infoHash)
  return result
}

/** The numbering of the request with its flag 'chosen by the owner'. Without a numbering it is 'Automatic'. */
export function getRequestNumbering(request: PreviewRequest): Numbering {
  const { numbering, isNumberingChosenByOwner: isChosenByOwner = false } = request
  if (numbering === undefined || numbering.kind === 'automatic') return { kind: 'automatic' }
  return { ...numbering, isChosenByOwner }
}

/**
 * The numbering in use for a preview is the first of these that exists: the choice of the owner, the stored
 * numbering of the source that the torrent belongs to, the default of the request. A source with an unconfirmed
 * numbering stores 'Automatic', and that does not count as a stored numbering here. The stored numbering has the
 * origin 'source'. For every other numbering this rule names no origin.
 */
export function getNumberingInUse(
  request: PreviewRequest,
  storedNumbering: Numbering | null,
): { numbering: Numbering; origin: 'source' | null } {
  const isChoiceOfOwner = request.numbering !== undefined && request.isNumberingChosenByOwner === true
  if (!isChoiceOfOwner && storedNumbering !== null && storedNumbering.kind !== 'automatic') {
    return { numbering: storedNumbering, origin: 'source' }
  }
  return { numbering: getRequestNumbering(request), origin: null }
}

/**
 * The bytes that the server has, with the link that served them, or the place that the server must ask:
 * a link to download from, a magnet link for qBittorrent, a torrent that qBittorrent has, or a source.
 */
export type TorrentOrigin =
  | { kind: 'bytes'; torrentBytes: Uint8Array; downloadUrl: string | null }
  | { kind: 'link'; url: string }
  | { kind: 'magnet'; url: string; infoHash: string }
  | { kind: 'qbittorrent'; infoHash: string }
  | { kind: 'source'; sourceId: number }

/**
 * Where the torrent of a preview request comes from. The info hash of a later preview is only the key of the kept
 * preview, and it is never read as a torrent in qBittorrent. The input is read again when the server kept no bytes
 * under that key. A search result needs its kept release, also when the server kept the bytes of its torrent.
 */
export function getTorrentOrigin(
  request: Pick<PreviewRequest, 'input'>,
  kept: Pick<KeptPreview, 'torrentBytes' | 'downloadUrl'> | undefined,
  keptRelease?: KeptLink,
): TorrentOrigin {
  const { input } = request
  if (input === undefined) {
    throw new OwnerError('Paste a magnet link or a link, choose a .torrent file or pick a torrent from qBittorrent.')
  }
  if (input.kind === 'searchResult' || input.kind === 'candidate') {
    return getTorrentOrigin({ ...request, input: getReleaseInput(keptRelease) }, kept)
  }
  if (kept !== undefined && kept.torrentBytes !== null) {
    return { kind: 'bytes', torrentBytes: kept.torrentBytes, downloadUrl: kept.downloadUrl }
  }
  if (input.kind === 'link' || input.kind === 'qbittorrent' || input.kind === 'source') return input
  if (input.kind === 'magnet') return { ...input, infoHash: getMagnetInfoHash(input.url) }
  return { kind: 'bytes', torrentBytes: new Uint8Array(Buffer.from(input.data, 'base64')), downloadUrl: null }
}

/** The torrent of a preview with what the server keeps of it. */
export type OriginContent = {
  torrent: Torrent
  /** Nothing for a torrent that the server read from its entry in qBittorrent. */
  torrentBytes: Uint8Array | null
  /** The link that served the bytes. A magnet link is no download link. */
  downloadUrl: string | null
  /** The comment that qBittorrent reports for its entry. An empty text for every other torrent. */
  qbittorrentComment: string
}

/**
 * The topic link of a preview is the first of these that gives a topic key: the input when it is a link,
 * the topic link of the search result or of the source, the comment of the torrent file, the comment that
 * qBittorrent reports for the torrent. The kept link of a search result is no input link, so it never becomes
 * the topic link.
 */
export function getTopicUrl(
  input: PreviewRequest['input'],
  fileComment: string,
  qbittorrentComment: string,
  carriedTopicUrl: string | null = null,
): string | null {
  const inputUrl = input?.kind === 'link' ? input.url : null
  const candidates = [inputUrl, carriedTopicUrl, fileComment, qbittorrentComment]
  return candidates.find((candidate) => getTopicKey(candidate) !== null) ?? null
}

export type PreviewEpisode = SeasonAndEpisodeNumber & {
  code: string
  status: EpisodeStatus
  /**
   * What Jellyfin says about the file of the episode. Only the preview of a replacement has it, and only for an
   * episode that has a file.
   */
  watchState?: WatchState
  /** A special has no absolute number. */
  absoluteNumber: number | null
}

export type PreviewVideo = Omit<VideoMapping, 'episodes'> & {
  /** The link: the episodes of the file in series order. Each of them is in the episode list of the answer. */
  episodes: SeasonAndEpisodeNumber[]
  /** The episode code of the link, or nothing for a file without a link. */
  code: string | null
  /** Whether the default selection selects the file. */
  isSelected: boolean
}

export type PreviewFile = {
  /** The full path inside the torrent. */
  path: string
  size: number
  kind: 'video' | 'sidecar' | 'shared' | 'other'
  /** The video that a sidecar file belongs to. */
  videoPath: string | null
  video: PreviewVideo | null
}

/** The answer holds no download link. */
export type PreviewAnswer = {
  infoHash: string
  releaseName: string
  topicUrl: string | null
  totalSize: number
  fileCount: number
  numbering: Numbering
  /**
   * The origin 'source' when the numbering in use is the stored numbering of a source. The origin 'proposed' when it
   * is the proposed numbering of a candidate, which the owner did not confirm yet.
   */
  numberingOrigin: 'source' | 'proposed' | null
  /** Under 'Automatic': where the season of the bare numbers came from, and the numbering that this gives. */
  automatic: MappingResult['automatic']
  /** The season that the title parser reads from the torrent name or the topic title. */
  releaseSeason: number | null
  canBeFollowed: boolean
  /** The source of the chosen series that the torrent belongs to. */
  sourceId: number | null
  /** The status of the chosen series in Sonarr, for example 'continuing' or 'ended'. */
  seriesStatus: string
  isSeriesFollowed: boolean
  /** Every file of the torrent, in name order. */
  files: PreviewFile[]
  episodes: PreviewEpisode[]
  /** For a search result, its release with the values that the file list gives. Null for every other input. */
  searchRelease: ReleaseAnswer | null
}

function getSearchRelease(keptRelease: KeptRelease | undefined, torrent: Torrent): ReleaseAnswer | null {
  return keptRelease === undefined ? null : getDetectedRelease(keptRelease, torrent.files)
}

export type PreviewInput = {
  torrent: Torrent
  kept: Pick<KeptPreview, 'topicUrl' | 'downloadUrl'>
  /** The title and the alternate titles of the series. */
  seriesTitles: readonly string[]
  episodes: readonly Episode[]
  releaseSeason: number | null
  /** The anime season that the release matches. */
  animeSeason: AnimeSeason | null
  /** Sonarr's reading of each video file, by the name of the file. */
  sonarrReadings: Readonly<Record<string, SonarrReading | null>>
  numbering: Numbering
  numberingOrigin: PreviewAnswer['numberingOrigin']
  /** The source of the chosen series that the torrent belongs to. Its single season and its links take part. */
  source: Source | null
  jobs: readonly ParsedJob[]
  now: Date
  /** The seasons in which the default selection also takes each monitored episode that has a file. */
  replacementSeasons?: readonly number[]
  /** The watch states of a preview of a replacement. Without them the preview gives no watch state. */
  getWatchState?: EpisodeWatchStates
}

type TorrentPreview = Omit<PreviewAnswer, 'seriesStatus' | 'isSeriesFollowed' | 'searchRelease'>

export function buildPreviewAnswer(input: PreviewInput): TorrentPreview {
  const { torrent, kept, seriesTitles, episodes, numbering } = input
  const { releaseSeason } = input
  const { sourceSeason, linksMadeByHand } =
    input.source === null ? { sourceSeason: null, linksMadeByHand: [] } : getMappingParameters(input.source)
  const mapping = mapFiles({
    files: torrent.files,
    sonarrReadings: input.sonarrReadings,
    releaseSeason,
    torrentName: torrent.name,
    animeSeason: input.animeSeason,
    episodes,
    seriesTitles,
    numbering,
    sourceSeason,
    linksMadeByHand,
  })
  const downloadingIds = getDownloadingEpisodeIds(input.jobs)
  const getStatus = (episode: Episode) => getEpisodeStatus(episode, input.now, downloadingIds)
  const statuses = new Map(episodes.map((episode) => [episode.id, getStatus(episode)]))
  const absoluteNumbers = getAbsoluteNumbers(episodes)
  const withStatus = (episode: Episode) => ({ ...episode, status: statuses.get(episode.id)! })
  const fileKinds = new Map(getFileKinds(torrent.files, seriesTitles).map((file) => [file.name, file]))
  const linkedFiles = mapping.files.flatMap(({ name, video }) =>
    video === null ? [] : [{ name, kind: video.kind, episodes: video.episodes.map(withStatus) }],
  )
  const replacementSeasons = input.replacementSeasons ?? []
  const { getWatchState } = input
  const isKept = getWatchState === undefined ? () => false : buildIsKept(episodes, getWatchState)
  const selectedNames =
    replacementSeasons.length > 0
      ? getNamesWithoutConflict(
          // A file that holds an episode that must stay takes no part in the choice, so another file can give a missing one.
          linkedFiles.filter((file) => !file.episodes.some(isKept)),
          (episode) =>
            episode.status === 'missing' ||
            (episode.status === 'have' && episode.monitored && replacementSeasons.includes(episode.seasonNumber)),
        )
      : getDefaultSelection(linkedFiles)

  return {
    infoHash: torrent.infoHash,
    releaseName: torrent.name,
    topicUrl: kept.topicUrl,
    totalSize: torrent.files.reduce((size, file) => size + file.size, 0),
    fileCount: torrent.files.length,
    numbering,
    numberingOrigin: input.numberingOrigin,
    automatic: mapping.automatic,
    releaseSeason,
    canBeFollowed: canBeFollowed(kept),
    sourceId: input.source?.id ?? null,
    files: mapping.files.map(({ name, size, video }) => {
      const fileKind = fileKinds.get(name)!
      return {
        path: name,
        size,
        kind: fileKind.kind,
        videoPath: fileKind.kind === 'sidecar' ? fileKind.videoName : null,
        video:
          video === null
            ? null
            : {
                ...video,
                episodes: video.episodes.map(({ seasonNumber, episodeNumber }) => ({ seasonNumber, episodeNumber })),
                code: video.episodes.length === 0 ? null : formatEpisodeCode(video.episodes, episodes),
                isSelected: selectedNames.has(name),
              },
      }
    }),
    episodes: episodes.toSorted(compareBySeasonAndNumber).map((episode) => ({
      seasonNumber: episode.seasonNumber,
      episodeNumber: episode.episodeNumber,
      code: formatSingleCode(episode),
      status: statuses.get(episode.id)!,
      ...(getWatchState !== undefined && episode.hasFile ? { watchState: getWatchState(episode) } : {}),
      absoluteNumber: absoluteNumbers.get(episode.id) ?? null,
    })),
  }
}

/** The single season that the title parser reads from the torrent name, or else from the topic title. */
export function getReleaseSeason(torrentName: string, topicTitle: Pick<TitleFacts, 'seasons'> | null): number | null {
  const seasonLists = [parseTitle(torrentName, 'nyaa').seasons, topicTitle?.seasons ?? []]
  return seasonLists.find((seasons) => seasons.length === 1)?.[0] ?? null
}

type TorrentSource = {
  input: PreviewRequest['input']
  origin: TorrentOrigin
  /** The search result or the candidate of the input. */
  release: { row: Pick<ReleaseRow, 'provider' | 'topicUrl'> } | undefined
  /** The source of the input, for an input of the kind 'source'. */
  sourceOfInput: Source | undefined
  /** The titles of the series or of the movie. The provider uses the first ones as its queries. */
  titles: readonly string[]
}

/**
 * Gets the torrent of a preview. The torrent comes from qBittorrent for a magnet link and a torrent that qBittorrent
 * has, and through the provider of the topic for a link, a search result and a source. A link without a provider is
 * downloaded directly.
 */
async function fetchTorrent(
  services: Services,
  torrentSource: TorrentSource,
): Promise<{ torrent: Torrent; kept: KeptPreview }> {
  const { providers, qbittorrent } = services
  const { origin, release, sourceOfInput, titles } = torrentSource
  const releaseTopicUrl = release?.row.topicUrl ?? null
  let content: OriginContent
  if (origin.kind === 'magnet' || origin.kind === 'qbittorrent') {
    content = await qbittorrent.getMagnetOrEntryTorrent(origin)
  } else {
    const queries = getSearchQueries(titles)
    const fetched =
      origin.kind === 'link'
        ? await providers.getTorrent(release?.row.provider ?? getProviderName(getTopicKey(origin.url)), {
            url: origin.url,
            topicUrl: releaseTopicUrl,
            queries,
          })
        : origin.kind === 'source'
          ? await providers.getTorrent(sourceOfInput!.provider, getSourceTorrentRequest(sourceOfInput!, titles))
          : { ...origin, torrent: parseTorrent(origin.torrentBytes) }
    content = { ...fetched, qbittorrentComment: '' }
  }
  const { torrent } = content
  const carriedTopicUrl = releaseTopicUrl ?? sourceOfInput?.topicUrl ?? null
  const kept = {
    torrentBytes: content.torrentBytes,
    files: torrent.files,
    releaseName: torrent.name,
    topicUrl: getTopicUrl(torrentSource.input, torrent.comment, content.qbittorrentComment, carriedTopicUrl),
    downloadUrl: content.downloadUrl,
    anidbId: null,
  }
  return { torrent, kept }
}

/**
 * Gets the torrent of each release of a joined nyaa row, or takes the torrents of the earlier preview. The preview
 * shows the files of all torrents under the info hash of the last torrent. The kept preview has no download link,
 * because one source follows one torrent and the row has several.
 */
async function fetchJoinedTorrents(
  services: Services,
  row: Pick<ReleaseRow, 'provider' | 'topicUrl'>,
  downloadUrls: readonly string[],
  titles: readonly string[],
  earlierParts: readonly TorrentPart[] | undefined,
): Promise<{ torrent: Torrent; kept: KeptPreview }> {
  const parts =
    earlierParts ??
    (await Promise.all(
      downloadUrls.map(async (downloadUrl) => {
        const origin = getTorrentOrigin({ input: getReleaseInput({ row: { downloadUrl } }) }, undefined)
        const torrentSource = { input: undefined, origin, release: { row }, sourceOfInput: undefined, titles }
        const { torrent, kept } = await fetchTorrent(services, torrentSource)
        const { infoHash, files, name: releaseName } = torrent
        return { infoHash, torrentBytes: kept.torrentBytes, files, releaseName }
      }),
    ))
  const last = parts.at(-1)!
  const files = parts.flatMap((part) => part.files)
  const torrent = { infoHash: last.infoHash, name: last.releaseName, comment: '', files }
  const { releaseName } = last
  const kept = { torrentBytes: null, files, releaseName, topicUrl: row.topicUrl, downloadUrl: null, anidbId: null, parts }
  return { torrent, kept }
}

/**
 * A Russian subtitle file in the torrent raises the level of the title, as in the release search. Only the track list
 * gives the level of a nyaa release.
 */
function getDetectedCandidateLevel(candidate: Candidate, files: readonly TorrentFile[]): SubtitleLevel {
  const isRussianFound = candidate.provider !== 'nyaa' && hasRussianSubtitleFile(files)
  return isRussianFound ? 'knownRussian' : candidate.facts.subtitleLevel.value
}

/** Throws the error with the status 404 for an id that no candidate of the item has. */
function getCandidate(db: Db, item: CandidateItem, candidateId: number): Candidate {
  const candidate = loadCandidates(db, item).find((stored) => stored.id === candidateId)
  if (candidate === undefined) {
    throw new OwnerError(`The ${item.itemKind} has no candidate with the id ${candidateId}. Reload the page and try again.`, 404)
  }
  return candidate
}

/** Without a numbering in the request, the preview of a candidate uses the proposed numbering of the candidate. */
function withProposedNumbering(request: PreviewRequest, candidate: Candidate | undefined): PreviewRequest {
  const seasonNumber = candidate?.proposedSeasonNumber ?? null
  if (seasonNumber === null || request.numbering !== undefined) return request
  return { ...request, numbering: { kind: 'season', seasonNumber }, isNumberingChosenByOwner: false }
}

/** The searched season of a search result, or the seasons that a candidate covers. */
function getReplacementSeasons(
  request: PreviewRequest,
  keptRelease: KeptRelease | undefined,
  candidate: Candidate | undefined,
): number[] {
  if (request.isReplacement !== true) return []
  if (candidate !== undefined) return [...new Set(candidate.episodes.map((episode) => episode.seasonNumber))]
  if (keptRelease !== undefined && 'seasonNumber' in keptRelease.item) return [keptRelease.item.seasonNumber]
  return []
}

/**
 * Loads the preview of a request and keeps its torrent under the info hash. The torrent comes from the kept
 * preview of a later request, or else from the input.
 */
export async function runPreview(
  db: Db,
  services: Services,
  request: PreviewRequest,
  keptPreviews: KeptPreviews,
  keptReleases: Pick<KeptReleaseStore, 'findRelease'>,
): Promise<PreviewAnswer> {
  const { sonarr } = services
  // An id that no source has is refused first, also when the server kept the bytes of the torrent.
  const sourceOfInput =
    request.input?.kind === 'source' ? getSource(loadSources(db), request.input.sourceId) : undefined
  const earlierPreview = request.infoHash === undefined ? undefined : keptPreviews.get(request.infoHash)
  const keptRelease = request.input?.kind === 'searchResult' ? keptReleases.findRelease(request.input.id) : undefined
  const candidate = request.input?.kind === 'candidate' ? getCandidate(db, { itemKind: 'series', itemId: request.seriesId }, request.input.id) : undefined
  const release = keptRelease ?? (candidate === undefined ? undefined : { row: candidate })
  const origin = getTorrentOrigin(request, earlierPreview, release)
  const { titles: seriesTitles, status: seriesStatus, tvdbId } = await sonarr.getTitlesAndStatus(request.seriesId)
  const titles = keptRelease?.item.searchTitles ?? seriesTitles
  const joinedRows = keptRelease?.row.joinedRows
  const joinedDownloadUrls =
    joinedRows === undefined
      ? (candidate?.joinedDownloadUrls ?? [])
      : getRowWithLinks(joinedRows).map((row) => row.downloadUrl)
  const { torrent, kept: newPreview } =
    release !== undefined && joinedDownloadUrls.length > 1
      ? await fetchJoinedTorrents(services, release.row, joinedDownloadUrls, titles, earlierPreview?.parts)
      : await fetchTorrent(services, { input: request.input, origin, release, sourceOfInput, titles })
  keptPreviews.set(torrent.infoHash, newPreview)

  const episodes = await sonarr.getEpisodes(request.seriesId)
  const sonarrReadings = await getSonarrReadings(sonarr.parse, torrent.files)
  const topicTitle = release === undefined ? null : parseTitle(release.row.title, release.row.provider)
  const anidbId = keptRelease?.row.anidbId ?? candidate?.anidbId ?? undefined
  const releaseOfSeason = { torrentName: torrent.name, topicTitle, anidbId }
  // The id lists do not know the anime season of a proposed numbering.
  const animeSeason =
    candidate?.proposedSeasonNumber == null
      ? findReleaseAnimeSeason(services.getAnimeLists(), tvdbId, releaseOfSeason)
      : null
  newPreview.anidbId = animeSeason?.anidbId ?? null
  const searchRelease = getSearchRelease(keptRelease, torrent)
  // A level with the state 'unknown' is no level of the release, so the new source keeps an empty level.
  const subtitleLevel = (searchRelease ?? candidate)?.facts.subtitleLevel
  if (subtitleLevel !== undefined && subtitleLevel.state !== 'unknown') newPreview.subtitleLevel = subtitleLevel.value
  const forumId = keptRelease?.row.forumId ?? null
  if (forumId !== null) newPreview.forumId = forumId
  // A fetch can last minutes, so the sources are read again for the source that the torrent belongs to. The torrents
  // of a joined row belong to no source, also when a source has the info hash of one of them.
  const source =
    newPreview.parts === undefined
      ? (findSourceOfTorrentInSeries(loadSources(db), request.seriesId, { ...newPreview, infoHash: torrent.infoHash }) ??
        null)
      : null
  const storedNumbering = source === null ? null : getMappingParameters(source).numbering
  const requestInUse = withProposedNumbering(request, candidate)
  const inUse = getNumberingInUse(requestInUse, storedNumbering)
  const { numbering } = inUse
  const numberingOrigin = inUse.origin ?? (requestInUse !== request ? 'proposed' : null)
  const isSeriesFollowed = loadFollowedSeriesIds(db).includes(request.seriesId)
  // Only the owner's preview of a replacement asks Jellyfin. The automatic work must run when Jellyfin is off.
  const getWatchState =
    request.isReplacement === true && episodes.some((episode) => episode.hasFile)
      ? await services.jellyfin.readEpisodeStates(tvdbId)
      : undefined
  const torrentPreview = buildPreviewAnswer({
    torrent,
    kept: newPreview,
    seriesTitles,
    episodes,
    releaseSeason: getReleaseSeason(torrent.name, topicTitle),
    animeSeason,
    sonarrReadings,
    numbering,
    numberingOrigin,
    source,
    jobs: loadJobs(db).map(parseJob),
    now: services.now(),
    replacementSeasons: getReplacementSeasons(request, keptRelease, candidate),
    getWatchState,
  })
  return { ...torrentPreview, seriesStatus, isSeriesFollowed, searchRelease }
}

export const moviePreviewRequestSchema = z.object({ movieId: z.int(), input: itemInputSchema })

export type MoviePreviewRequest = z.infer<typeof moviePreviewRequestSchema>

export type MoviePreviewFile = FileWithKind & {
  /** True for a video file that is not the movie, such as a sample or a trailer. */
  isExtra: boolean
  /** Whether the default selection selects the file. Only a video file can be selected. */
  isSelected: boolean
}

/** The answer holds no download link. */
export type MoviePreviewAnswer = {
  infoHash: string
  releaseName: string
  topicUrl: string | null
  totalSize: number
  /** Every file of the torrent, in name order. */
  files: MoviePreviewFile[]
  /** For a search result, its release with the values that the file list gives. Null for every other input. */
  searchRelease: ReleaseAnswer | null
}

/**
 * The preview of a movie torrent. The default selection is the one video file that is not an extra. Its sidecar
 * files download with it. A torrent with more than one such video file has no default selection.
 */
export function buildMoviePreview(
  torrent: Torrent,
  kept: Pick<KeptPreview, 'topicUrl'>,
  movieTitles: readonly string[],
): Omit<MoviePreviewAnswer, 'searchRelease'> {
  const files = getFileKinds(torrent.files, movieTitles).toSorted((first, second) =>
    compareInNameOrder(first.name, second.name),
  )
  const isExtra = (file: FileWithKind) =>
    file.kind === 'video' && readFileName(file.name, movieTitles).extraCause !== null
  const movieFiles = files.filter((file) => file.kind === 'video' && !isExtra(file))
  const selectedName = movieFiles.length === 1 ? movieFiles[0]!.name : null
  return {
    infoHash: torrent.infoHash,
    releaseName: torrent.name,
    topicUrl: kept.topicUrl,
    totalSize: torrent.files.reduce((size, file) => size + file.size, 0),
    files: files.map((file) => ({ ...file, isExtra: isExtra(file), isSelected: file.name === selectedName })),
  }
}

/**
 * Loads the preview of a movie torrent and keeps the torrent under its info hash. The kept preview gets the subtitle
 * level of the search result or the candidate after the read of the file list. The job of the movie stores that level.
 */
export async function runMoviePreview(
  db: Db,
  radarr: RadarrClient,
  services: Services,
  request: MoviePreviewRequest,
  keptPreviews: KeptPreviews,
  keptReleases: Pick<KeptReleaseStore, 'findRelease'>,
  ownerTitles: readonly string[],
): Promise<MoviePreviewAnswer> {
  const { input } = request
  if (input.kind === 'source') {
    throw new OwnerError('A movie has no sources. Search for a release of the movie, then preview it.')
  }
  const keptRelease = input.kind === 'searchResult' ? keptReleases.findRelease(input.id) : undefined
  const candidate =
    input.kind === 'candidate' ? getCandidate(db, { itemKind: 'movie', itemId: request.movieId }, input.id) : undefined
  const release = keptRelease ?? (candidate === undefined ? undefined : { row: candidate })
  const origin = getTorrentOrigin(request, undefined, release)
  const movie = await radarr.getMovie(request.movieId)
  // The queries come in the order of the release search, so that the provider finds the topic again.
  const buildItem = (russianTitle: string | null) =>
    buildMovieSearchItem(movie, ownerTitles, services.getAnimeLists(), russianTitle)
  const searchTitles =
    keptRelease?.item.searchTitles ?? (await buildWithRussianTitle(buildItem, services.getRussianTitle)).searchTitles
  const torrentSource = { input, origin, release, sourceOfInput: undefined, titles: searchTitles }
  const { torrent, kept } = await fetchTorrent(services, torrentSource)
  keptPreviews.set(torrent.infoHash, kept)
  const searchRelease = getSearchRelease(keptRelease, torrent)
  const subtitleLevel =
    searchRelease?.facts.subtitleLevel.value ?? (candidate && getDetectedCandidateLevel(candidate, torrent.files))
  if (subtitleLevel !== undefined) kept.subtitleLevel = subtitleLevel
  return { ...buildMoviePreview(torrent, kept, getMovieTitles(movie)), searchRelease }
}
