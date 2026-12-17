import { compareBySeasonAndNumber } from '../shared/episodes'
import type { Episode } from '../shared/episodes'
import type { AnimeSeason } from './anime-seasons'
import { WORD_CHARACTER } from './file-names'
import { getStoredPath, mapFiles } from './mapping'
import { parseTitle } from './title-parser'
import type { TorrentFile } from './torrent'

const SUBTITLE_FILE = /\.(?:srt|ass|ssa|sub|idx|sup|vtt)$/i
// The letters 'ru' inside another word, such as 'forum' or 'Krusty', do not count.
const RUSSIAN_WORD = new RegExp(`(?<!${WORD_CHARACTER})(?:rus|ru)(?!${WORD_CHARACTER})`, 'iu')

/** The values that the file list of a torrent gives. Each value is detected. */
export type FileListDetection = {
  /** The episodes that the video files link to through a known path, in series order. Null when no video file links. */
  coveredEpisodes: Episode[] | null
  /** True if a subtitle file names Russian. False says nothing, because a video file can hold subtitles. */
  hasRussianSubtitleFile: boolean
  /** The release group in the name of the first video file that is not an extra, in name order. */
  group: string | null
}

/** True if a subtitle file of the file list names Russian. The top folder of the torrent does not count. */
export function hasRussianSubtitleFile(files: readonly Pick<TorrentFile, 'name'>[]): boolean {
  return files.some((file) => SUBTITLE_FILE.test(file.name) && RUSSIAN_WORD.test(getStoredPath(file.name)))
}

/**
 * Reads the covered episodes, a Russian subtitle file and the group from the file list of a torrent. Without an
 * anime season, only an episode code, a season word or a season folder in the path gives a link. The season in
 * the torrent name does not count.
 */
export function detectFromFileList(
  files: readonly TorrentFile[],
  episodes: readonly Episode[],
  animeSeason: AnimeSeason | null,
  seriesTitles: readonly string[],
): FileListDetection {
  const mapping = mapFiles({
    files,
    sonarrReadings: {},
    releaseSeason: null,
    torrentName: null,
    animeSeason,
    episodes,
    seriesTitles,
    numbering: { kind: 'automatic' },
    sourceSeason: null,
    linksMadeByHand: [],
  })
  const episodeFiles = mapping.files.flatMap(({ name, video }) => (video?.kind === 'episodeFile' ? [{ name, video }] : []))
  const linked = episodeFiles.flatMap((file) => (file.video.isLinkedThroughNumbering ? [] : file.video.episodes))
  const covered = new Map(linked.map((episode) => [episode.id, episode]))
  // A file without a link still names the group.
  const firstName = episodeFiles[0]?.name
  return {
    coveredEpisodes: covered.size === 0 ? null : [...covered.values()].sort(compareBySeasonAndNumber),
    hasRussianSubtitleFile: hasRussianSubtitleFile(files),
    group: firstName === undefined ? null : parseTitle(firstName.slice(firstName.lastIndexOf('/') + 1), 'nyaa').group,
  }
}
