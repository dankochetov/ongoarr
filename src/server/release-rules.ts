import { compareSubtitleLevels } from '../shared/release-facts'
import type { Fact, ReleaseFacts, SubtitleLevel } from '../shared/release-facts'
import { normalizeTitle } from '../shared/titles'
import type { ProviderName } from './providers/provider'
import type { NumberRange, TitleFacts } from './title-parser'

export type ItemKind = { isMovie: boolean; isAnime: boolean }

export type ReleaseToSort = {
  facts: Pick<ReleaseFacts, 'subtitleLevel' | 'resolution'>
  brokenRule: string | null
  seeders: number | null
}

export type MovieRelease = ReleaseToSort

export type SeriesRelease = ReleaseToSort & {
  /** The count of missing episodes of the searched season that the release covers. */
  coveredCount: number
  /** True if the group of the release is the group of the episode files of the season in the library. */
  hasLibraryGroup: boolean
}

export type LibraryFile = { subtitleLevel: SubtitleLevel; resolution: number | null }

const UNKNOWN = { state: 'unknown', origin: null } as const
const CINEMA_RIP_KINDS = new Set(['CAM', 'TeleSync', 'TeleCine'])
// A rutracker audio tag is a kind of voice track or a language code. Every language other than Russian counts as the original track.
// A count of voice tracks can stand before the kind, such as '2x MVO' or '2 x MVO'.
const NOT_ORIGINAL_AUDIO_TAG = /^(?:\d+\s*[xх]\s*)?(?:Dub|MVO|DVO|AVO|VO|RUS)\b/

export function getReleaseFacts(title: TitleFacts, provider: ProviderName, item: ItemKind): ReleaseFacts {
  return {
    subtitleLevel: getSubtitleLevel(title, provider, item),
    hasOriginalAudio: getOriginalAudio(title, provider),
    resolution:
      title.resolution === null ? { value: null, ...UNKNOWN } : { value: title.resolution, state: 'assumed', origin: `${provider} title` },
    ripKind: title.ripKind,
    isDiscImage: title.isDiscImage,
    isRaw: provider === 'nyaa' && (title.hasRawWord || (title.group?.endsWith('Raws') ?? false)),
    group: title.group,
    editionWords: title.editionWords,
  }
}

function getSubtitleLevel(title: TitleFacts, provider: ProviderName, item: ItemKind): Fact<SubtitleLevel> {
  // Only a track list gives the subtitles of a nyaa release.
  if (provider === 'nyaa' || title.subtitleTags === null) return { value: 'unseen', ...UNKNOWN }
  if (title.subtitleTags.length === 0) {
    // A kinozal title never names the original audio, so a title without the tag СТ can still have subtitles.
    if (provider === 'kinozal') return { value: 'unseen', ...UNKNOWN }
    return { value: 'none', state: 'assumed', origin: `rutracker tags ${title.audioTags!.join(' + ')}` }
  }
  const levels = title.subtitleTags.map((tag) => ({ tag, level: readSubtitleTag(tag, provider, item) }))
  for (const level of ['knownRussian', 'englishOnly'] as const) {
    const match = levels.find((entry) => entry.level === level)
    if (match) return { value: level, state: 'assumed', origin: `${provider} tag ${match.tag}` }
  }
  return { value: 'unseen', ...UNKNOWN }
}

function readSubtitleTag(tag: string, provider: ProviderName, item: ItemKind): SubtitleLevel {
  if (provider === 'kinozal') return 'knownRussian'
  // The other subtitle tag of rutracker is a hardsub tag, such as 'Русский хардсаб'.
  if (!tag.startsWith('Sub')) return 'knownRussian'
  // Rutracker writes the languages with or without parentheses, such as 'Sub (Rus, Eng)' or 'Sub rus'.
  const languages = tag.replace(/^Sub\s*/, '').replace(/[()]/g, '').trim()
  // A bare Sub means Russian subtitles only in a rutracker title of an anime item.
  if (languages === '') return item.isAnime ? 'knownRussian' : 'unseen'
  if (/\bRus\b/i.test(languages)) return 'knownRussian'
  if (/\bEng\b/i.test(languages)) return 'englishOnly'
  return 'unseen'
}

function getOriginalAudio(title: TitleFacts, provider: ProviderName): Fact<boolean | null> {
  const audioTags = provider === 'rutracker' ? (title.audioTags ?? []) : []
  if (audioTags.length > 0 && !audioTags.some(isOriginalAudioTag)) {
    return { value: false, state: 'assumed', origin: `rutracker tags ${audioTags.join(' + ')}` }
  }
  const subtitleTag = title.subtitleTags?.[0]
  if (subtitleTag) return { value: true, state: 'assumed', origin: `${provider} tag ${subtitleTag}` }
  const originalTag = audioTags.find(isOriginalAudioTag)
  if (originalTag) return { value: true, state: 'assumed', origin: `rutracker tag ${originalTag}` }
  return { value: null, ...UNKNOWN }
}

function isOriginalAudioTag(tag: string): boolean {
  return !NOT_ORIGINAL_AUDIO_TAG.test(tag)
}

/** The reason of the first release rule that the release breaks, or null if it breaks none. */
export function getBrokenRule(facts: ReleaseFacts, item: { isMovie: boolean; isForItem: boolean }): string | null {
  if (facts.subtitleLevel.value === 'none') return 'The release has no subtitles.'
  if (item.isMovie && facts.ripKind && CINEMA_RIP_KINDS.has(facts.ripKind)) return `The release is a copy from a cinema (${facts.ripKind}).`
  if (item.isMovie && facts.isDiscImage) return 'The release is a disc image.'
  if (!item.isForItem) return 'The title does not match.'
  if (facts.isRaw) return 'The release is raw and has no subtitles.'
  return null
}

/**
 * True if one title of the release equals a search title of the item, and the years of the release fit the years of the item.
 * A release without years, or an item without years, fits.
 */
export function isForItem(title: TitleFacts, searchTitles: readonly string[], years: NumberRange | null, isFoundById: boolean): boolean {
  if (isFoundById) return true
  const searched = new Set(searchTitles.map(normalizeTitle))
  if (!title.titles.some((name) => searched.has(normalizeTitle(name)))) return false
  return !title.years || !years || (title.years.first <= years.last && title.years.last >= years.first)
}

export function compareMovieReleases(first: MovieRelease, second: MovieRelease): number {
  return compareRuleAndQuality(first, second) || compareSeeders(first, second)
}

export function compareSeriesReleases(first: SeriesRelease, second: SeriesRelease): number {
  return (
    compareRuleAndQuality(first, second) ||
    second.coveredCount - first.coveredCount ||
    Number(second.hasLibraryGroup) - Number(first.hasLibraryGroup) ||
    compareSeeders(first, second)
  )
}

function compareRuleAndQuality(first: ReleaseToSort, second: ReleaseToSort): number {
  return (
    Number(first.brokenRule !== null) - Number(second.brokenRule !== null) ||
    compareSubtitleLevels(second.facts.subtitleLevel.value, first.facts.subtitleLevel.value) ||
    (second.facts.resolution.value ?? -1) - (first.facts.resolution.value ?? -1)
  )
}

function compareSeeders(first: ReleaseToSort, second: ReleaseToSort): number {
  return (second.seeders ?? -1) - (first.seeders ?? -1)
}

/** True if the two lists hold the same edition words, without regard to order and letter case. */
export function isSameVersion(firstWords: readonly string[], secondWords: readonly string[]): boolean {
  const normalize = (words: readonly string[]) => [...new Set(words.map((word) => word.toLowerCase()))].sort().join('\n')
  return normalize(firstWords) === normalize(secondWords)
}

/** The level of a library file. Sonarr and Radarr can name a language by its name or by its code. */
export function getLibraryLevel(subtitleLanguages: readonly string[]): SubtitleLevel {
  const languages = subtitleLanguages.map((language) => language.trim().toLowerCase())
  if (languages.some((language) => ['ru', 'rus', 'russian'].includes(language))) return 'knownRussian'
  if (languages.some((language) => ['en', 'eng', 'english'].includes(language))) return 'englishOnly'
  return 'unseen'
}

export function isBetterRelease(libraryFile: LibraryFile, facts: Pick<ReleaseFacts, 'subtitleLevel' | 'resolution'>): boolean {
  // Unseen subtitles can be English only too, so only known Russian subtitles improve on English subtitles.
  if (libraryFile.subtitleLevel === 'englishOnly' && facts.subtitleLevel.value === 'unseen') return false
  const levelOrder = compareSubtitleLevels(facts.subtitleLevel.value, libraryFile.subtitleLevel)
  return levelOrder > 0 || (levelOrder === 0 && (facts.resolution.value ?? -1) > (libraryFile.resolution ?? -1))
}
