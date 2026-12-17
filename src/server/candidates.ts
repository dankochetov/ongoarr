import { and, eq, isNull, ne, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { FileValues, Replacement } from '../shared/candidate-reasons'
import { compareBySeasonAndNumber, formatSingleCode } from '../shared/episodes'
import type { Episode, SeasonAndEpisodeNumber } from '../shared/episodes'
import { compareSubtitleLevels } from '../shared/release-facts'
import type { ReleaseFacts, SubtitleLevel } from '../shared/release-facts'
import { getProposedNumbering } from './anime-seasons'
import type { Db } from './db'
import { loadFollowedMovieIds, loadFollowedSeriesIds } from './db'
import {
  compareMovieReleases,
  compareSeriesReleases,
  getBrokenRule,
  getLibraryLevel,
  isBetterRelease,
  isForItem,
} from './release-rules'
import type { SeriesRelease } from './release-rules'
import { getRowWithLinks, isMagnetLink } from './release-search'
import type { FinishedRelease, KeptRelease, ReleaseAnswer } from './release-search'
import { candidates, dismissedReleases, jobs, sources } from './schema'
import type { Candidate } from './schema'
import type { MovieFile } from './radarr'
import type { EpisodeFile } from './sonarr'
import { findSourceOfNewTorrent, getReleaseKey } from './sources'
import { parseTitle } from './title-parser'

export const dismissRequestSchema = z.object({ candidateId: z.int() })
/** The rows of a release search that the owner skipped or closed. The add modal sends the flag 'from the add search'. */
export const searchCandidatesRequestSchema = z.object({ searchNumber: z.int(), isFromAddSearch: z.boolean() })

export type CandidateItem = { itemKind: Candidate['itemKind']; itemId: number }

/** A release that the service found for an item, before it is stored as a candidate. */
export type FoundRelease = Pick<
  Candidate,
  | 'provider'
  | 'topicKey'
  | 'infoHash'
  | 'title'
  | 'topicUrl'
  | 'downloadUrl'
  | 'seeders'
  | 'anidbId'
  | 'facts'
  | 'episodes'
  | 'proposedSeasonNumber'
  | 'size'
> &
  Partial<Pick<Candidate, 'joinedDownloadUrls'>>

/**
 * A row without an info hash shows a new torrent of its topic only by a new title or a new size. With the same title
 * and the same size, the candidate keeps the info hash and the failure of its last attempt. Otherwise the failure
 * ends. A search row without a size and a candidate without a stored size count as the same size. A search row without
 * a size keeps the stored size.
 */
const isSameTorrent = sql`${candidates.title} = excluded.title
  and (${candidates.size} is null or excluded.size is null or ${candidates.size} = excluded.size)`
const keepWithSameTorrent = {
  infoHash: sql`case when ${isSameTorrent} then ${candidates.infoHash} end`,
  failedGateInfoHash: sql`case when ${isSameTorrent} then ${candidates.failedGateInfoHash} end`,
  failedGateReason: sql`case when ${isSameTorrent} then ${candidates.failedGateReason} end`,
  size: sql`coalesce(excluded.size, ${candidates.size})`,
}

export function loadDismissedKeys(db: Pick<Db, 'select'>, item: CandidateItem): Set<string> {
  return new Set(
    db
      .select({ releaseKey: dismissedReleases.releaseKey })
      .from(dismissedReleases)
      .where(and(eq(dismissedReleases.itemKind, item.itemKind), eq(dismissedReleases.itemId, item.itemId)))
      .all()
      .map((row) => row.releaseKey),
  )
}

/**
 * Stores the releases as candidates of the item. A dismissed release, a release that is a source, a release that
 * a job downloads and a release with no topic key and no info hash are not stored. A candidate that is stored already gets the new values of its release and
 * keeps the time when the service first saw it.
 *
 * The identity of a movie release is its info hash. A movie row without an info hash, such as a kinozal row, has the
 * topic and the size as its identity. A movie topic with a new identity is a new release with a new first-seen time,
 * and it replaces the candidate of the earlier torrent of that topic. A dismissed topic stays dismissed with each
 * torrent.
 *
 * Gives the candidates that are new: a release whose row did not exist for the item.
 */
export function saveFoundReleases(
  db: Db,
  item: CandidateItem,
  releases: readonly FoundRelease[],
  { foundAt, isFromAddSearch }: { foundAt: string; isFromAddSearch: boolean },
): Candidate[] {
  return db.transaction((transaction) => {
    const saved: Candidate[] = []
    const dismissedKeys = loadDismissedKeys(transaction, item)
    const storedSources = item.itemKind === 'series' ? transaction.select().from(sources).all() : []
    const jobInfoHashes = new Set(transaction.select({ infoHash: jobs.infoHash }).from(jobs).all().map((job) => job.infoHash))
    for (const release of releases) {
      const topicOrHash = getReleaseKey(release)
      const isSource = findSourceOfNewTorrent(storedSources, item.itemId, release) !== undefined
      const isJob = release.infoHash !== null && jobInfoHashes.has(release.infoHash)
      if (topicOrHash === null || dismissedKeys.has(topicOrHash) || isSource || isJob) continue
      const isMovie = item.itemKind === 'movie'
      const movieKey = release.infoHash ?? (release.size === null ? topicOrHash : `${topicOrHash}#size=${release.size}`)
      const releaseKey = isMovie ? movieKey : topicOrHash
      if (isMovie && release.topicKey !== null) {
        transaction
          .delete(candidates)
          .where(
            and(
              eq(candidates.itemKind, item.itemKind),
              eq(candidates.itemId, item.itemId),
              eq(candidates.topicKey, release.topicKey),
              ne(candidates.releaseKey, releaseKey),
            ),
          )
          .run()
      }
      const isNew =
        transaction
          .select({ id: candidates.id })
          .from(candidates)
          .where(and(eq(candidates.itemKind, item.itemKind), eq(candidates.itemId, item.itemId), eq(candidates.releaseKey, releaseKey)))
          .get() === undefined
      const row = transaction
        .insert(candidates)
        .values({ ...item, ...release, releaseKey, firstSeenAt: foundAt, isFromAddSearch })
        .onConflictDoUpdate({
          target: [candidates.itemKind, candidates.itemId, candidates.releaseKey],
          set: release.infoHash === null ? { ...release, ...keepWithSameTorrent } : release,
        })
        .returning()
        .get()
      if (isNew) saved.push(row)
    }
    return saved
  })
}

/** A release with the values that the service judged from its row. */
export type JudgedRelease = { release: Pick<ReleaseAnswer, 'facts'>; kept: Pick<KeptRelease, 'row' | 'item' | 'coveredEpisodes'> }

/**
 * The subtitle level of each release topic. A level with the state 'unknown' is no level of the topic, so a later
 * check can still detect the level.
 */
export function getKnownSubtitleLevels(releases: readonly JudgedRelease[]): { topicKey: string; subtitleLevel: SubtitleLevel }[] {
  return releases.flatMap(({ release, kept }) => {
    const { topicKey } = kept.row
    const { value, state } = release.facts.subtitleLevel
    return topicKey === null || state === 'unknown' ? [] : [{ topicKey, subtitleLevel: value }]
  })
}

/**
 * The releases of a finished search that can become candidates: each release whose title is for the series or the
 * movie. A release of an anime season that the id lists do not know gets the proposed numbering.
 */
export function getFoundReleases(finished: readonly JudgedRelease[]): FoundRelease[] {
  return finished.flatMap(({ release, kept }) => {
    const { row, item } = kept
    const title = parseTitle(row.title, row.provider)
    if (!isForItem(title, item.searchTitles, item.years, row.anidbId !== undefined)) return []
    const proposed =
      'seriesId' in item && item.isAnime
        ? getProposedNumbering(title, item.animeSeasons, [...new Set(item.episodes.map((episode) => episode.seasonNumber))])
        : null
    return [
      {
        provider: row.provider,
        topicKey: row.topicKey,
        infoHash: row.infoHash,
        title: row.title,
        topicUrl: row.topicUrl,
        downloadUrl: row.downloadUrl,
        seeders: row.seeders,
        anidbId: row.anidbId ?? null,
        facts: release.facts,
        episodes: kept.coveredEpisodes ?? [],
        joinedDownloadUrls: row.joinedRows === undefined ? null : getRowWithLinks(row.joinedRows).map((part) => part.downloadUrl),
        proposedSeasonNumber: proposed?.seasonNumber ?? null,
        size: row.size,
      },
    ]
  })
}

/**
 * Stores the releases of a finished search as candidates: a release search when the owner skips or closes it, or a
 * daily search. A series or a movie that is not followed gets no candidates. Gives the candidates that are new.
 */
export function saveSearchCandidates(
  db: Db,
  finished: readonly FinishedRelease[],
  { foundAt, isFromAddSearch }: { foundAt: string; isFromAddSearch: boolean },
): Candidate[] {
  const item = finished[0]?.kept.item
  if (item === undefined) return []
  const candidateItem: CandidateItem =
    'movieId' in item ? { itemKind: 'movie', itemId: item.movieId } : { itemKind: 'series', itemId: item.seriesId }
  const followedIds = 'movieId' in item ? loadFollowedMovieIds(db) : loadFollowedSeriesIds(db)
  if (!followedIds.includes(candidateItem.itemId)) return []
  return saveFoundReleases(db, candidateItem, getFoundReleases(finished), { foundAt, isFromAddSearch })
}

/**
 * Stores the info hash and the reason of a failed attempt to make the candidate a source. The attempt failed the gate
 * or another check that fails again for the same torrent. The info hash of the candidate becomes the info hash of that
 * torrent, so a stale info hash from an earlier search starts no new attempt.
 *
 * Without an info hash, the release key of the candidate marks the failure. This is a failure without a torrent, such
 * as a refused download. removeFailuresWithoutTorrent ends it.
 */
export function saveFailedAttempt(db: Db, candidateId: number, infoHash: string | null, reason: string): void {
  const failure = infoHash === null ? { failedGateInfoHash: sql`${candidates.releaseKey}` } : { infoHash, failedGateInfoHash: infoHash }
  db.update(candidates)
    .set({ ...failure, failedGateReason: reason })
    .where(eq(candidates.id, candidateId))
    .run()
}

/** Removes the mark and the reason of each failure without a torrent from the candidates of the item. */
export function removeFailuresWithoutTorrent(db: Db, item: CandidateItem): void {
  db.update(candidates)
    .set({ failedGateInfoHash: null, failedGateReason: null })
    .where(
      and(
        eq(candidates.itemKind, item.itemKind),
        eq(candidates.itemId, item.itemId),
        eq(candidates.failedGateInfoHash, candidates.releaseKey),
        isNull(candidates.infoHash),
      ),
    )
    .run()
}

/** Stores the info hash of the torrent of the candidate. A job with this info hash then removes the candidate. */
export function saveCandidateInfoHash(db: Db, candidateId: number, infoHash: string): void {
  db.update(candidates).set({ infoHash }).where(eq(candidates.id, candidateId)).run()
}

/** The candidates of every series. */
export function loadSeriesCandidates(db: Db): Candidate[] {
  return db.select().from(candidates).where(eq(candidates.itemKind, 'series')).all()
}

/** The candidates of every movie. */
export function loadMovieCandidates(db: Db): Candidate[] {
  return db.select().from(candidates).where(eq(candidates.itemKind, 'movie')).all()
}

export function loadCandidates(db: Db, item: CandidateItem): Candidate[] {
  return db
    .select()
    .from(candidates)
    .where(and(eq(candidates.itemKind, item.itemKind), eq(candidates.itemId, item.itemId)))
    .all()
}

/**
 * The candidate becomes a dismissed release of its item. The dismissed key is the topic key, so that a later torrent
 * of the topic does not return. A candidate that is gone already changes nothing.
 */
export function dismissCandidate(db: Db, candidateId: number): void {
  db.transaction((transaction) => {
    const candidate = transaction.select().from(candidates).where(eq(candidates.id, candidateId)).get()
    if (candidate === undefined) return
    const { itemKind, itemId } = candidate
    const releaseKey = getReleaseKey(candidate) ?? candidate.releaseKey
    transaction.insert(dismissedReleases).values({ itemKind, itemId, releaseKey }).onConflictDoNothing().run()
    transaction.delete(candidates).where(eq(candidates.id, candidateId)).run()
  })
}

/** What the library has for a series: its episodes, its missing episodes and its episode files. */
export type CandidateLibraryState = {
  episodes: readonly Pick<Episode, 'seasonNumber' | 'episodeNumber' | 'episodeFileId'>[]
  missingEpisodes: readonly SeasonAndEpisodeNumber[]
  files: readonly Pick<EpisodeFile, 'id' | 'seasonNumber' | 'releaseGroup' | 'resolution' | 'subtitleLanguages'>[]
}

/** The answer holds no download link, because that link can hold the API key of an indexer. */
export type CandidateAnswer = Pick<Candidate, 'id' | 'provider' | 'title' | 'topicUrl' | 'seeders' | 'proposedSeasonNumber'> & {
  facts: ReleaseFacts
  /** The codes of the missing episodes that the candidate covers. */
  coveredCodes: string[]
  /** The files of the episodes that the candidate covers, or the file of the movie. */
  replacements: Replacement[]
  /** True if the candidate is better than a file of an episode that it covers, or than the file of the movie. */
  isBetterThanFile: boolean
  brokenRule: string | null
  /** True if the download link is a magnet link. The preview then waits for qBittorrent to get the file list. */
  isMagnet: boolean
}

function toCandidateAnswer(
  candidate: Candidate,
  fields: Pick<CandidateAnswer, 'proposedSeasonNumber' | 'coveredCodes' | 'replacements' | 'isBetterThanFile' | 'brokenRule'>,
): CandidateAnswer {
  const { id, provider, title, topicUrl, seeders, facts } = candidate
  return { id, provider, title, topicUrl, seeders, facts, ...fields, isMagnet: isMagnetLink(candidate.downloadUrl) }
}

function toFileValues(file: Pick<EpisodeFile, 'resolution' | 'subtitleLanguages'>): FileValues {
  return { subtitleLevel: getLibraryLevel(file.subtitleLanguages), resolution: file.resolution }
}

function getReleaseValues(facts: ReleaseFacts): FileValues {
  return { subtitleLevel: facts.subtitleLevel.value, resolution: facts.resolution.value }
}

/**
 * The values of the series sort for a candidate. The count covers the given missing episodes. The group of the library
 * comes from the given files of the seasons that the candidate covers.
 */
export function toSeriesRelease(
  candidate: Candidate,
  missingEpisodes: readonly SeasonAndEpisodeNumber[],
  files: readonly Pick<EpisodeFile, 'seasonNumber' | 'releaseGroup'>[],
): SeriesRelease {
  const coveredSeasons = new Set(candidate.episodes.map((episode) => episode.seasonNumber))
  const group = candidate.facts.group?.toLowerCase()
  return {
    facts: candidate.facts,
    seeders: candidate.seeders,
    // Only releases for the item become candidates.
    brokenRule: getBrokenRule(candidate.facts, { isMovie: false, isForItem: true }),
    coveredCount: candidate.episodes.filter((episode) =>
      missingEpisodes.some((missing) => compareBySeasonAndNumber(missing, episode) === 0),
    ).length,
    hasLibraryGroup:
      group !== undefined &&
      files.some((file) => coveredSeasons.has(file.seasonNumber) && file.releaseGroup?.toLowerCase() === group),
  }
}

/**
 * The candidates of a series that cover a missing episode or are better than the file of an episode that they cover,
 * in the series sort.
 */
export function getShownCandidates(
  candidatesOfSeries: readonly Candidate[],
  library: CandidateLibraryState,
): CandidateAnswer[] {
  const missingCodes = new Set(library.missingEpisodes.map(formatSingleCode))
  const filesById = new Map(library.files.map((file) => [file.id, file]))
  const filesByCode = new Map(
    library.episodes.flatMap((episode) => {
      const file = episode.episodeFileId === undefined ? undefined : filesById.get(episode.episodeFileId)
      return file === undefined ? [] : [[formatSingleCode(episode), file] as const]
    }),
  )
  const shown = candidatesOfSeries.flatMap((candidate) => {
    const coveredEpisodes = candidate.episodes.toSorted(compareBySeasonAndNumber)
    const coveredCodes = coveredEpisodes.map(formatSingleCode).filter((code) => missingCodes.has(code))
    const to = getReleaseValues(candidate.facts)
    const replacements = coveredEpisodes.flatMap((episode) => {
      const file = filesByCode.get(formatSingleCode(episode))
      if (file === undefined) return []
      const from = toFileValues(file)
      return [{ episode, isBetter: isBetterRelease(from, candidate.facts), from, to }]
    })
    const isBetterThanFile = replacements.some((replacement) => replacement.isBetter)
    if (coveredCodes.length === 0 && !isBetterThanFile) return []
    const sorted = toSeriesRelease(candidate, library.missingEpisodes, library.files)
    const { proposedSeasonNumber } = candidate
    const answer = toCandidateAnswer(candidate, {
      proposedSeasonNumber,
      coveredCodes,
      replacements,
      isBetterThanFile,
      brokenRule: sorted.brokenRule,
    })
    return [{ answer, sorted }]
  })
  return shown.sort((first, second) => compareSeriesReleases(first.sorted, second.sorted)).map(({ answer }) => answer)
}

/**
 * The candidates of a movie in the movie sort. A candidate shows until the movie has a file at the same or a higher
 * subtitle level and at least the same resolution. An unknown resolution counts as the lowest resolution.
 */
export function getShownMovieCandidates(candidatesOfMovie: readonly Candidate[], file: MovieFile | null): CandidateAnswer[] {
  const libraryFile = file === null ? null : toFileValues(file)
  const shown = candidatesOfMovie.flatMap((candidate) => {
    const { facts } = candidate
    const isCoveredByFile =
      libraryFile !== null &&
      compareSubtitleLevels(libraryFile.subtitleLevel, facts.subtitleLevel.value) >= 0 &&
      (libraryFile.resolution ?? -1) >= (facts.resolution.value ?? -1)
    if (isCoveredByFile) return []
    // Only releases for the item become candidates.
    const brokenRule = getBrokenRule(facts, { isMovie: true, isForItem: true })
    const isBetterThanFile = libraryFile !== null && isBetterRelease(libraryFile, facts)
    const replacements =
      libraryFile === null ? [] : [{ episode: null, isBetter: isBetterThanFile, from: libraryFile, to: getReleaseValues(facts) }]
    const answer = toCandidateAnswer(candidate, { proposedSeasonNumber: null, coveredCodes: [], replacements, isBetterThanFile, brokenRule })
    return [{ answer, sorted: { facts, brokenRule, seeders: candidate.seeders } }]
  })
  return shown.sort((first, second) => compareMovieReleases(first.sorted, second.sorted)).map(({ answer }) => answer)
}
