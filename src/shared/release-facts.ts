/** From the highest level to the lowest. */
export const SUBTITLE_LEVELS = ['knownRussian', 'unseen', 'englishOnly', 'none'] as const

export type SubtitleLevel = (typeof SUBTITLE_LEVELS)[number]

export type FactState = 'detected' | 'assumed' | 'unknown'

/** A value and the way that the service knows it. */
export type Fact<Value> = {
  value: Value
  state: FactState
  /** The title, tag or tracker rule that gave an assumed value, such as 'rutracker tag Sub'. */
  origin: string | null
}

export type ReleaseFacts = {
  subtitleLevel: Fact<SubtitleLevel>
  /** False if the tags list audio tracks and name no original track. Null if nothing tells. */
  hasOriginalAudio: Fact<boolean | null>
  /** The height of the picture in lines, such as 1080. */
  resolution: Fact<number | null>
  /** The kind of rip that the title names, such as 'WEB-DL', 'CAM' or 'TeleSync'. */
  ripKind: string | null
  isDiscImage: boolean
  isRaw: boolean
  group: string | null
  editionWords: string[]
}

/** A positive number if the first level is higher than the second level. */
export function compareSubtitleLevels(first: SubtitleLevel, second: SubtitleLevel): number {
  return SUBTITLE_LEVELS.indexOf(second) - SUBTITLE_LEVELS.indexOf(first)
}
