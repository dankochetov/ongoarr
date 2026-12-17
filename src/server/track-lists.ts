import type { SubtitleLevel } from '../shared/release-facts'

/** One subtitle track of a nyaa release, as the nyaa index reports it before download. */
export type SubtitleTrack = {
  /** The language code of the track, such as 'rus' or 'eng'. */
  languageCode: string | null
  isForced: boolean
  /** The name that the group gave the track, such as 'Signs'. */
  name: string | null
}

// A track of signs or a forced track holds only a part of the speech. Groups name such a track in English or in Russian.
const PARTIAL_TRACK_NAME = /signs|forced|форсир|надпис/iu
const RUSSIAN_CODES = new Set(['rus', 'ru'])
const ENGLISH_CODES = new Set(['eng', 'en'])

function isFullTrack(track: SubtitleTrack): boolean {
  return !track.isForced && !(track.name !== null && PARTIAL_TRACK_NAME.test(track.name))
}

/**
 * The subtitle level of a nyaa release by its track list. A release without a track list is at the level unseen.
 * A list without a full Russian track and without a full English track gives none, also when it has tracks in other
 * languages.
 */
export function getSubtitleLevel(trackList: readonly SubtitleTrack[] | null): SubtitleLevel {
  if (trackList === null) return 'unseen'
  const languages = new Set(trackList.filter(isFullTrack).map((track) => track.languageCode?.toLowerCase() ?? ''))
  if ([...RUSSIAN_CODES].some((code) => languages.has(code))) return 'knownRussian'
  if ([...ENGLISH_CODES].some((code) => languages.has(code))) return 'englishOnly'
  return 'none'
}
