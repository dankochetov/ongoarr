import { formatSingleCode } from '../shared/episodes'
import type { CodeErrorCause, SeasonAndEpisodeNumber } from '../shared/episodes'
import type { EpisodeStatus, PreviewFile } from './api'
import { formatSeasonName } from './formats'

type PreviewVideo = NonNullable<PreviewFile['video']>

export type FileState = 'downloads' | 'inSonarr' | 'notSelected' | 'conflict' | 'notAired' | 'notMapped' | 'extra'

/** The states that a file with a link can have. */
export type LinkedFileState = Exclude<FileState, 'notMapped' | 'extra'>

/** The one table of the labels of the file states. No label holds an episode code. */
export const FILE_STATE_LABELS: Record<FileState, string> = {
  downloads: 'Downloads',
  inSonarr: 'Already in Sonarr',
  notSelected: 'Linked, not selected',
  conflict: 'Conflict',
  notAired: 'Not aired yet',
  notMapped: 'Not mapped',
  extra: 'Extra',
}

/** The selected video files with the episodes of their links, in the form that the conflict rule takes. */
export function getSelectedFiles(
  files: readonly Pick<PreviewFile, 'path' | 'video'>[],
): { path: string; episodes: SeasonAndEpisodeNumber[] }[] {
  return files.flatMap(({ path, video }) => (video?.isSelected ? [{ path, episodes: video.episodes }] : []))
}

/**
 * The state of a video file. The statuses are those of the episodes of its link, and a file without a link
 * has none. An episode that the episode list does not hold has no status. A selected file is in a conflict
 * when it shares an episode with another selected file.
 */
export function getFileState(
  video: Pick<PreviewVideo, 'kind' | 'isSelected'>,
  linkStatuses: readonly (EpisodeStatus | undefined)[],
  isInConflict = false,
): FileState {
  if (linkStatuses.length === 0) return video.kind === 'extra' ? 'extra' : 'notMapped'
  return getLinkedFileState(video.isSelected, linkStatuses, isInConflict)
}

/**
 * The state of a linked video file for some episodes of its link. With all of them it is the state of the file,
 * and with one of them it is the state of the link line to that episode.
 */
export function getLinkedFileState(
  isSelected: boolean,
  linkStatuses: readonly (EpisodeStatus | undefined)[],
  isInConflict: boolean,
): LinkedFileState {
  if (!isSelected) return linkStatuses.every((status) => status === 'have') ? 'inSonarr' : 'notSelected'
  if (isInConflict) return 'conflict'
  return linkStatuses.includes('upcoming') ? 'notAired' : 'downloads'
}

function getEnds(numbers: readonly number[]): number[] {
  return numbers.length > 1 ? [numbers[0]!, numbers.at(-1)!] : [...numbers]
}

/**
 * The two parts of the reading text of a row: the read numbers as one text, such as '045' or '01-02', and
 * the first and the last absolute number of the linked episodes. A part without a number is empty.
 */
export function getReadingParts(
  readNumbers: readonly number[],
  absoluteNumbers: readonly number[],
  digitCount: number,
): { readText: string; absoluteEnds: number[] } {
  const readEnds = getEnds(readNumbers).map((number) => String(number).padStart(digitCount, '0'))
  return { readText: readEnds.join('-'), absoluteEnds: getEnds(absoluteNumbers) }
}

/** The reason of the preview answer, or the reason of the page for a link that the owner removed. */
export type RowReason = NonNullable<PreviewVideo['reason']> | { kind: 'linkRemovedByHand' }

export function getReasonText(reason: RowReason): string {
  switch (reason.kind) {
    case 'noNumber':
      return 'no episode number in the name'
    case 'noSuchEpisode':
      return reason.seasonOrigin === 'code'
        ? `Sonarr has no episode ${formatSingleCode(reason)}`
        : `${formatSeasonName(reason.seasonNumber)} has no episode ${reason.episodeNumber}`
    case 'noSuchAbsoluteNumber': {
      const start = `the start episode ${formatSingleCode(reason.startEpisode)}`
      return `Number ${reason.bareNumber} counted from ${start} is #${reason.absoluteNumber}, which no episode has`
    }
    case 'noSuchStartEpisode':
      return `Sonarr has no start episode ${formatSingleCode(reason.startEpisode)}`
    case 'linkRemovedByHand':
      return 'link removed by hand'
  }
}

/** What is wrong with a typed code, and what the owner can write in its place. */
export const CODE_ERROR_TEXTS: Record<CodeErrorCause, string> = {
  notACode: 'This is no episode code. Write a code such as S02E09, S02E09-E10 or S01E20-S02E01.',
  lastNotAfterFirst:
    'The last episode of the code does not come after the first. Write two different episodes of the series ' +
    'with the earlier one first, and do not join a special with an episode of another season.',
  noSuchEpisode: 'Sonarr has no such episode for this series. Check the season and the episode number.',
}

export const EXTRA_CAUSE_TEXTS: Record<NonNullable<PreviewVideo['extraCause']>, string> = {
  specialFlag: 'Sonarr reads the name as a special',
  decimalNumber: 'decimal number in place of the episode number',
  folderName: 'in a folder for extras',
  word: 'word for extras in the name',
}

/** What happens to a file that is not a video. Only a sidecar file has a video. */
export function getDownloadNote(kind: Exclude<PreviewFile['kind'], 'video'>, videoName: string | null): string {
  if (kind === 'sidecar') return `Downloads with ${videoName ?? 'its video'}`
  return kind === 'shared' ? 'Downloads with any selection' : 'Does not download'
}
