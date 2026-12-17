import { sql } from 'drizzle-orm'
import { check, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import type { SeasonAndEpisodeNumber } from '../shared/episodes'
import type { LinkMadeByHand } from './mapping'
import type { ProviderName } from './providers/provider'
import type { ReleaseFacts, SubtitleLevel } from '../shared/release-facts'

/** A followed series can have no sources. Following ends only when the owner ends it. */
export const followedSeries = sqliteTable('followed_series', {
  seriesId: integer('series_id').primaryKey({ autoIncrement: false }),
  startedAt: text('started_at').notNull(),
  searchedAt: text('searched_at'),
  /** The priority of the nyaa source of the series, from 0 to 99. */
  nyaaPriority: integer('nyaa_priority').notNull().default(0),
  /** A disabled nyaa source gets no read and starts no job. */
  isNyaaEnabled: integer('is_nyaa_enabled', { mode: 'boolean' }).notNull().default(true),
  /** Whether the series was stalled at the end of the last round. No value means that no round has judged it yet. */
  wasStalled: integer('was_stalled', { mode: 'boolean' }),
})

export type FollowedSeries = typeof followedSeries.$inferSelect

export const followedMovies = sqliteTable('followed_movies', {
  movieId: integer('movie_id').primaryKey({ autoIncrement: false }),
  startedAt: text('started_at').notNull(),
  searchedAt: text('searched_at'),
  isFirstReadDone: integer('is_first_read_done', { mode: 'boolean' }).notNull().default(false),
})

export type FollowedMovie = typeof followedMovies.$inferSelect

/** Each source belongs to a followed series. */
export const sources = sqliteTable('sources', {
  /** No new source gets the id of a removed source, so a check that began before the removal writes nothing. */
  id: integer('id').primaryKey({ autoIncrement: true }),
  seriesId: integer('series_id').notNull(),
  topicUrl: text('topic_url'),
  topicKey: text('topic_key'),
  /** The link can hold the Jackett API key, so it never leaves the server. */
  downloadUrl: text('download_url'),
  name: text('name'),
  infoHash: text('info_hash'),
  /** The ranks of one series id are 1 to n without gaps. Rank 1 is the highest rank. */
  rank: integer('rank').notNull(),
  /** A whole number from 0 to 99. A source replaces a file only when its priority is higher than the priority of the file. */
  priority: integer('priority').notNull().default(1),
  isPaused: integer('is_paused', { mode: 'boolean' }).notNull().default(false),
  /** A source with an unconfirmed numbering has 'automatic'. */
  numberingKind: text('numbering_kind', { enum: ['automatic', 'season', 'absolute'] }).notNull().default('automatic'),
  numberingSeasonNumber: integer('numbering_season_number'),
  /** The start episode is stored only together with the numbering 'absolute'. */
  startSeasonNumber: integer('start_season_number'),
  startEpisodeNumber: integer('start_episode_number'),
  isNumberingConfirmed: integer('is_numbering_confirmed', { mode: 'boolean' }).notNull().default(false),
  isNumberingChosenByOwner: integer('is_numbering_chosen_by_owner', { mode: 'boolean' }).notNull().default(false),
  /** The flag is on when at least one link of the confirmed mapping came through the stored numbering. */
  isNumberingUsed: integer('is_numbering_used', { mode: 'boolean' }).notNull().default(false),
  /** The covered seasons are sorted. Season 0 is a valid entry. */
  seasons: text('seasons', { mode: 'json' }).$type<number[]>().notNull().default(sql`'[]'`),
  needsMappingCheck: integer('needs_mapping_check', { mode: 'boolean' }).notNull().default(false),
  /** The flag is on when the stored codes describe the torrent with the stored info hash. */
  areCodesRead: integer('are_codes_read', { mode: 'boolean' }).notNull().default(false),
  /** The list holds the paths, without the top folder, of the video files that had no link in the last accepted mapping. */
  acceptedUnmappedPaths: text('accepted_unmapped_paths', { mode: 'json' })
    .$type<string[]>()
    .notNull()
    .default(sql`'[]'`),
  linksMadeByHand: text('links_made_by_hand', { mode: 'json' }).$type<LinkMadeByHand[]>().notNull().default(sql`'[]'`),
  /** The anime season of the confirmed mapping. A check maps the files through it and never matches it again. */
  anidbId: integer('anidb_id'),
  checkedAt: text('checked_at'),
  changedAt: text('changed_at'),
  error: text('error'),
  createdAt: text('created_at').notNull(),
  /** A source has no provider when its tracker has no provider or when it has only a download link. */
  provider: text('provider').$type<ProviderName>(),
  /** The rutracker forum of the topic, when the service knows it. */
  forumId: integer('forum_id'),
  /** Empty for a source from before the migration, until a search row or a check gives the level. */
  subtitleLevel: text('subtitle_level').$type<SubtitleLevel>(),
  isAddedByService: integer('is_added_by_service', { mode: 'boolean' }).notNull().default(false),
  addedReason: text('added_reason', { enum: ['noActiveSource', 'stalled', 'russianOverEnglish'] }),
})

export type Source = typeof sources.$inferSelect

/** The table holds one entry for each episode of the current torrent of a source. */
export const storedCodes = sqliteTable(
  'stored_codes',
  {
    sourceId: integer('source_id').notNull(),
    seasonNumber: integer('season_number').notNull(),
    episodeNumber: integer('episode_number').notNull(),
    firstSeenAt: text('first_seen_at').notNull(),
    /** The episode was already in the torrent when the source was stored. */
    isSeenWhenStored: integer('is_seen_when_stored', { mode: 'boolean' }).notNull().default(false),
    /** A job of this source failed for the episode, and the torrent did not change after that. */
    isFailed: integer('is_failed', { mode: 'boolean' }).notNull().default(false),
  },
  (table) => [primaryKey({ columns: [table.sourceId, table.seasonNumber, table.episodeNumber] })],
)

export type StoredCode = typeof storedCodes.$inferSelect

export const jobs = sqliteTable(
  'jobs',
  {
    id: integer('id').primaryKey(),
    infoHash: text('info_hash').notNull(),
    seriesId: integer('series_id'),
    movieId: integer('movie_id'),
    name: text('name'),
    files: text('files').notNull(),
    state: text('state', { enum: ['downloading', 'imported', 'failed'] }).notNull(),
    message: text('message'),
    sourceId: integer('source_id'),
    /** The site name is copied when the job starts and stays when the source is removed. */
    siteName: text('site_name'),
    failedStep: text('failed_step', { enum: ['download', 'import'] }),
    isReplacement: integer('is_replacement', { mode: 'boolean' }).notNull().default(false),
    /** Who started the job. It is empty for a job from before the column. */
    origin: text('origin', { enum: ['owner', 'nyaa', 'service'] }),
    /** Is yes when the owner retried the job. Only the watch check before the import skips such a job. */
    isRetriedByOwner: integer('is_retried_by_owner', { mode: 'boolean' }).notNull().default(false),
    /**
     * The ids of the episodes that the import delivered. It is empty for a job from before the column, for a movie job
     * and for a job that did not import. An older imported job counts with all its episodes.
     */
    importedEpisodeIds: text('imported_episode_ids', { mode: 'json' }).$type<number[]>(),
    /** The subtitle level of the release when the job started. */
    subtitleLevel: text('subtitle_level').$type<SubtitleLevel>(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  () => [check('jobs_has_item', sql`series_id IS NOT NULL OR movie_id IS NOT NULL`)],
)

export type Job = typeof jobs.$inferSelect

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value'),
})

/** The search titles that the owner added to a series or a movie, in the order that the owner added them. */
export const searchTitles = sqliteTable(
  'search_titles',
  {
    itemKind: text('item_kind', { enum: ['series', 'movie'] }).notNull(),
    itemId: integer('item_id').notNull(),
    titles: text('titles', { mode: 'json' }).$type<string[]>().notNull(),
  },
  (table) => [primaryKey({ columns: [table.itemKind, table.itemId] })],
)

const itemKinds = ['series', 'movie'] as const

/**
 * A release that the service found for a followed item and took no action on. The release key is the topic key,
 * or else the info hash. One row exists for each item and release key.
 */
export const candidates = sqliteTable(
  'candidates',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    itemKind: text('item_kind', { enum: itemKinds }).notNull(),
    itemId: integer('item_id').notNull(),
    releaseKey: text('release_key').notNull(),
    provider: text('provider').$type<ProviderName>().notNull(),
    topicKey: text('topic_key'),
    infoHash: text('info_hash'),
    title: text('title').notNull(),
    topicUrl: text('topic_url'),
    /** The link can hold the Jackett API key, so it never leaves the server. */
    downloadUrl: text('download_url').notNull(),
    seeders: integer('seeders'),
    /** The size of the torrent in bytes, as the search row gives it. */
    size: integer('size'),
    /** The AniDB id of the nyaa search that found the release. */
    anidbId: integer('anidb_id'),
    facts: text('facts', { mode: 'json' }).$type<ReleaseFacts>().notNull(),
    /** The episodes that the release covers, as the search found them. */
    episodes: text('episodes', { mode: 'json' }).$type<SeasonAndEpisodeNumber[]>().notNull().default(sql`'[]'`),
    /** The download links of the nyaa releases that the search joined into this row, in episode order. */
    joinedDownloadUrls: text('joined_download_urls', { mode: 'json' }).$type<string[]>(),
    /** The TVDB season of the proposed numbering. The episode offset of a proposed numbering is always 0. */
    proposedSeasonNumber: integer('proposed_season_number'),
    firstSeenAt: text('first_seen_at').notNull(),
    /** The release came from the add search, or from the first daily read of a movie. It never downloads on its own. */
    isFromAddSearch: integer('is_from_add_search', { mode: 'boolean' }).notNull().default(false),
    failedGateInfoHash: text('failed_gate_info_hash'),
    failedGateReason: text('failed_gate_reason'),
  },
  (table) => [uniqueIndex('candidates_release').on(table.itemKind, table.itemId, table.releaseKey)],
)

export type Candidate = typeof candidates.$inferSelect

/** The release key is the topic key, or the info hash for a release without a topic. */
export const dismissedReleases = sqliteTable(
  'dismissed_releases',
  {
    itemKind: text('item_kind', { enum: itemKinds }).notNull(),
    itemId: integer('item_id').notNull(),
    releaseKey: text('release_key').notNull(),
  },
  (table) => [primaryKey({ columns: [table.itemKind, table.itemId, table.releaseKey] })],
)
