import {
  compareBySeasonAndNumber,
  findEpisodeRun,
  getAbsoluteNumbers,
  getSeriesOrder,
  mapStoredCode,
} from '../shared/episodes'
import type { Episode, SeasonAndEpisodeNumber } from '../shared/episodes'
import { compareInNameOrder } from '../shared/name-order'
import { findFirstVersion } from '../shared/versions'
import { getTvdbEpisodes } from './anime-seasons'
import type { AnimeSeason, TvdbEpisode } from './anime-seasons'
import { isVideo, readFileName } from './file-names'
import type { ExtraCause, FileNameReading } from './file-names'
import type { TorrentFile } from './torrent'

/**
 * Sonarr's reading of one name: the parsedEpisodeInfo part of its parse answer. A missing reading and an empty
 * one mean that Sonarr read nothing. The rules never use the season and the episode numbers of a reading,
 * because Sonarr can read 'Series.145' as season 1, episode 45.
 */
export type SonarrReading = {
  seasonNumber?: number | null
  episodeNumbers?: number[] | null
  absoluteEpisodeNumbers?: number[] | null
  specialAbsoluteEpisodeNumbers?: number[] | null
  special?: boolean | null
}

/** The way in which the bare numbers of a torrent are read. */
export type Numbering =
  | { kind: 'automatic' }
  | { kind: 'season'; seasonNumber: number; isChosenByOwner: boolean }
  | { kind: 'absolute'; startEpisode: SeasonAndEpisodeNumber; isChosenByOwner: boolean }

/** A stored link that the owner made by hand. An empty code means that the owner removed the link. */
export type LinkMadeByHand = {
  /** The path of the video file without the top folder of the torrent. */
  path: string
  code: string
}

export type MappingInput = {
  files: readonly TorrentFile[]
  /** By the name of the file. */
  sonarrReadings: Readonly<Record<string, SonarrReading | null | undefined>>
  /** The season that the title parser reads from the torrent name or the topic title. */
  releaseSeason: number | null
  /** The top folder of a file is not a season folder when it has this name. */
  torrentName: string | null
  /** The anime season of the release. Under a numbering that the owner chose, it plays no role. */
  animeSeason: AnimeSeason | null
  episodes: readonly Episode[]
  seriesTitles: readonly string[]
  numbering: Numbering
  /** The single season of the source. */
  sourceSeason: number | null
  linksMadeByHand: readonly LinkMadeByHand[]
}

export type SeasonOrigin = 'numbering' | 'word' | 'folder' | 'releaseName' | 'source'

type OriginalSeason = { seasonNumber: number; seasonOrigin: SeasonOrigin }

export type Reading =
  | { way: 'explicitCode' }
  | ({ way: 'bareNumberWithSeason' } & OriginalSeason)
  | { way: 'absoluteNumber' }
  | { way: 'idLists' }
  | { way: 'linkMadeByHand' }
  | { way: 'linkRemovedByHand' }

/** The reason of an unmapped file, as a kind with values. The page writes the sentence. */
export type UnmappedReason =
  | { kind: 'noNumber' }
  | { kind: 'noSuchEpisode'; seasonNumber: number; episodeNumber: number; seasonOrigin: SeasonOrigin | 'code' }
  | { kind: 'noSuchAbsoluteNumber'; bareNumber: number; startEpisode: SeasonAndEpisodeNumber; absoluteNumber: number }
  | { kind: 'noSuchStartEpisode'; startEpisode: SeasonAndEpisodeNumber }

export type VideoMapping = {
  kind: 'episodeFile' | 'extra' | 'secondVersion'
  extraCause: ExtraCause | 'specialFlag' | null
  /** For a second version, the path of its first version. Every other file has none. */
  firstVersionPath: string | null
  bareNumbers: number[]
  /** The episode numbers of the explicit code of the name. A name without an explicit code has none. */
  numbersOfExplicitCode: number[]
  version: number | null
  /** The link: the episodes of the file in series order. An empty list means that the file has no link. */
  episodes: Episode[]
  reading: Reading | null
  isLinkedThroughNumbering: boolean
  /** The season of the 'Season N' word or of the season folder of the file, also when another season was used. */
  nameSeason: number | null
  reason: UnmappedReason | null
}

type LinkOfBareNumbers = Pick<VideoMapping, 'episodes' | 'reading' | 'isLinkedThroughNumbering' | 'reason'>

export type MappedFile = TorrentFile & { video: VideoMapping | null }

export type MappingResult = {
  /** Every file of the torrent, in name order. */
  files: MappedFile[]
  /** Under 'Automatic': where the season of the bare numbers came from, and the numbering that this gives. */
  automatic: { origin: 'folder' | 'releaseName' | 'source' | 'idLists' | 'noSeasonFound'; numbering: Numbering } | null
}

const DEFAULT_START_EPISODE: SeasonAndEpisodeNumber = { seasonNumber: 1, episodeNumber: 1 }

/** A source stores the path of a file without the top folder of the torrent. A torrent with one file has no folder. */
export function getStoredPath(name: string): string {
  const slash = name.indexOf('/')
  return slash === -1 ? name : name.slice(slash + 1)
}

/** Season 0 never counts as a season for a bare number. */
function toSeason(seasonNumber: number | null): number | null {
  return seasonNumber !== null && seasonNumber > 0 ? seasonNumber : null
}

/**
 * The episode numbers of an explicit code that Sonarr does not have. Only the episode list says how many
 * episodes a code over a season end names, so such a code gives its first and its last number.
 */
function getNumbersOfUnknownCode(first: SeasonAndEpisodeNumber, last: SeasonAndEpisodeNumber): number[] {
  if (first.seasonNumber !== last.seasonNumber) return [first.episodeNumber, last.episodeNumber]
  return Array.from({ length: last.episodeNumber - first.episodeNumber + 1 }, (_, index) => first.episodeNumber + index)
}

export function mapFiles(input: MappingInput): MappingResult {
  const { episodes, numbering } = input
  const seriesOrder = getSeriesOrder(episodes)
  const absoluteNumbers = getAbsoluteNumbers(episodes)
  const firstEpisode = seriesOrder[0] ?? DEFAULT_START_EPISODE
  const firstOfSeries = { seasonNumber: firstEpisode.seasonNumber, episodeNumber: firstEpisode.episodeNumber }

  // Under 'Automatic' the release name gives the season of a bare number, and after it the single season of the source.
  const releaseSeason = toSeason(input.releaseSeason)
  const sourceSeason = toSeason(input.sourceSeason)
  const automaticSeason: OriginalSeason | null =
    releaseSeason !== null
      ? { seasonNumber: releaseSeason, seasonOrigin: 'releaseName' }
      : sourceSeason !== null
        ? { seasonNumber: sourceSeason, seasonOrigin: 'source' }
        : null
  const numberingSeason: OriginalSeason | null =
    numbering.kind === 'season' && toSeason(numbering.seasonNumber) !== null
      ? { seasonNumber: numbering.seasonNumber, seasonOrigin: 'numbering' }
      : null

  const isAnimeSeasonUsed = numbering.kind === 'automatic' || !numbering.isChosenByOwner
  const animeSeason = isAnimeSeasonUsed ? input.animeSeason : null
  const nameReadings = new Map(
    input.files
      .filter((file) => isVideo(file.name))
      .map((file) => [file.name, readFileName(file.name, input.seriesTitles, input.torrentName)]),
  )
  // The codes of a release of one anime season name one season. In a pack of several seasons, in a code over a
  // season end and in a code of season 0, a code keeps its TVDB reading. An absolute TVDB season has no season
  // for a code, so there a code also keeps its TVDB reading.
  const codeSeasons = new Set(
    [...nameReadings.values()].flatMap(({ explicitCode }) =>
      explicitCode === null ? [] : [explicitCode.first.seasonNumber, explicitCode.last.seasonNumber],
    ),
  )
  const animeSeasonOfCodes =
    animeSeason !== null &&
    animeSeason.tvdbSeason !== 'absolute' &&
    codeSeasons.size === 1 &&
    !codeSeasons.has(0) &&
    !codeSeasons.has(animeSeason.tvdbSeason)
      ? animeSeason
      : null

  function mapVideo(file: TorrentFile): VideoMapping {
    const nameReading = nameReadings.get(file.name)!
    const base: VideoMapping = {
      kind: 'episodeFile',
      extraCause: null,
      firstVersionPath: null,
      bareNumbers: [],
      numbersOfExplicitCode: [],
      version: nameReading.version,
      episodes: [],
      reading: null,
      isLinkedThroughNumbering: false,
      nameSeason: nameReading.wordSeason ?? nameReading.folderSeason,
      reason: null,
    }

    // A stored link made by hand comes before every rule, and no rule changes it.
    const storedLink = input.linksMadeByHand.find((link) => link.path === getStoredPath(file.name))
    if (storedLink !== undefined) return { ...base, ...mapStoredCode(storedLink.code, episodes) }

    // An extra gets no link and no read number. Sonarr sets the special flag also for a decimal number,
    // so the decimal number is asked first.
    const sonarrReading = input.sonarrReadings[file.name] ?? {}
    const hasSpecialNumber = (sonarrReading.specialAbsoluteEpisodeNumbers ?? []).length > 0
    const sonarrCause = hasSpecialNumber ? 'decimalNumber' : sonarrReading.special ? 'specialFlag' : null
    const extraCause = sonarrCause ?? nameReading.extraCause
    if (extraCause !== null) return { ...base, kind: 'extra', extraCause }

    // Only the pattern of the service decides whether a name has an explicit code. No numbering moves such a code.
    const code = nameReading.explicitCode
    if (code !== null && animeSeasonOfCodes !== null) {
      const numbers = getNumbersOfUnknownCode(code.first, code.last)
      return { ...base, numbersOfExplicitCode: numbers, ...mapThroughAnimeSeason(numbers, animeSeasonOfCodes) }
    }
    if (code !== null) {
      const { first, last } = code
      const run = findEpisodeRun(first, last, episodes)
      const reading: Reading = { way: 'explicitCode' }
      if ('episodes' in run) {
        const numbersOfExplicitCode = run.episodes.map((episode) => episode.episodeNumber)
        return { ...base, numbersOfExplicitCode, episodes: run.episodes, reading }
      }
      const reason: UnmappedReason = { kind: 'noSuchEpisode', ...run.missing, seasonOrigin: 'code' }
      return { ...base, numbersOfExplicitCode: getNumbersOfUnknownCode(first, last), reading, reason }
    }

    // The bare numbers are Sonarr's absolute numbers, or else the numbers that the reader of the service finds.
    const sonarrNumbers = (sonarrReading.absoluteEpisodeNumbers ?? []).filter((number) => number >= 1)
    const bareNumbers =
      sonarrNumbers.length > 0 ? sonarrNumbers.toSorted((first, second) => first - second) : nameReading.bareNumbers
    if (bareNumbers.length === 0) return { ...base, reason: { kind: 'noNumber' } }
    if (animeSeason !== null) return { ...base, bareNumbers, ...mapThroughAnimeSeason(bareNumbers, animeSeason) }

    const season = findSeason(nameReading)
    const link = season === null ? mapAsAbsoluteNumbers(bareNumbers) : mapWithSeason(bareNumbers, season, nameReading)
    return { ...base, bareNumbers, ...link }
  }

  /** The season of a bare number is the first of these that exists. Without one, the number is an absolute number. */
  function findSeason(nameReading: FileNameReading): OriginalSeason | null {
    if (numbering.kind !== 'automatic' && numbering.isChosenByOwner) return numberingSeason
    if (nameReading.wordSeason !== null) return { seasonNumber: nameReading.wordSeason, seasonOrigin: 'word' }
    if (nameReading.folderSeason !== null) return { seasonNumber: nameReading.folderSeason, seasonOrigin: 'folder' }
    return numbering.kind === 'automatic' ? automaticSeason : numberingSeason
  }

  /** A season is strict: every bare number must be an episode number of the season. */
  function mapWithSeason(
    bareNumbers: number[],
    { seasonNumber, seasonOrigin }: OriginalSeason,
    nameReading: FileNameReading,
  ): LinkOfBareNumbers {
    const reading: Reading = { way: 'bareNumberWithSeason', seasonNumber, seasonOrigin }
    const missingNumber = bareNumbers.find(
      (episodeNumber) =>
        !episodes.some((episode) => compareBySeasonAndNumber(episode, { seasonNumber, episodeNumber }) === 0),
    )
    const run = findEpisodeRun(
      { seasonNumber, episodeNumber: bareNumbers[0]! },
      { seasonNumber, episodeNumber: bareNumbers.at(-1)! },
      episodes,
    )
    if (missingNumber !== undefined || 'missing' in run) {
      const episodeNumber = missingNumber ?? bareNumbers[0]!
      const reason: UnmappedReason = { kind: 'noSuchEpisode', seasonNumber, episodeNumber, seasonOrigin }
      return { episodes: [], reading, isLinkedThroughNumbering: false, reason }
    }
    // A word or a folder that names the season carries the link also without the numbering.
    const isSeasonNamedByFile = nameReading.wordSeason === seasonNumber || nameReading.folderSeason === seasonNumber
    return { episodes: run.episodes, reading, isLinkedThroughNumbering: !isSeasonNamedByFile, reason: null }
  }

  /** Each number is an episode of the anime season. If one number gives no Sonarr episode, the file has no link. */
  function mapThroughAnimeSeason(numbers: number[], season: AnimeSeason): LinkOfBareNumbers {
    const reading: Reading = { way: 'idLists' }
    const linked: Episode[] = []
    for (const number of numbers) {
      for (const tvdbEpisode of getTvdbEpisodes(season, number)) {
        const episode = findTvdbEpisode(tvdbEpisode)
        if (episode !== undefined) {
          linked.push(episode)
          continue
        }
        // The id lists give an absolute number, so the reason counts that number from the first episode of the series.
        const reason: UnmappedReason =
          'absoluteNumber' in tvdbEpisode
            ? {
                kind: 'noSuchAbsoluteNumber',
                bareNumber: tvdbEpisode.absoluteNumber,
                startEpisode: firstOfSeries,
                absoluteNumber: tvdbEpisode.absoluteNumber,
              }
            : { kind: 'noSuchEpisode', ...tvdbEpisode, seasonOrigin: 'code' }
        return { episodes: [], reading, isLinkedThroughNumbering: false, reason }
      }
    }
    const episodesInOrder = [...new Set(linked)].sort(compareBySeasonAndNumber)
    return { episodes: episodesInOrder, reading, isLinkedThroughNumbering: false, reason: null }
  }

  function findTvdbEpisode(tvdbEpisode: TvdbEpisode): Episode | undefined {
    if ('seasonNumber' in tvdbEpisode) {
      return episodes.find((episode) => compareBySeasonAndNumber(episode, tvdbEpisode) === 0)
    }
    // When two episodes carry the number, the first in series order wins.
    return seriesOrder.find((episode) => absoluteNumbers.get(episode.id) === tvdbEpisode.absoluteNumber)
  }

  /** The bare number n is the episode whose absolute number is the one of the start episode plus n minus 1. */
  function mapAsAbsoluteNumbers(bareNumbers: number[]): LinkOfBareNumbers {
    const reading: Reading = { way: 'absoluteNumber' }
    const unmapped = (reason: UnmappedReason) => ({ episodes: [], reading, isLinkedThroughNumbering: false, reason })
    const startEpisode = numbering.kind === 'absolute' ? numbering.startEpisode : firstOfSeries
    const start = seriesOrder.find((episode) => compareBySeasonAndNumber(episode, startEpisode) === 0)
    const startNumber = start === undefined ? undefined : absoluteNumbers.get(start.id)
    if (startNumber === undefined) return unmapped({ kind: 'noSuchStartEpisode', startEpisode })

    // The lowest and the highest number give the ends of the link, with every episode between them.
    const ends: number[] = []
    for (const bareNumber of [bareNumbers[0]!, bareNumbers.at(-1)!]) {
      const absoluteNumber = startNumber + bareNumber - 1
      // When two episodes carry the number, the first in series order wins.
      const index = seriesOrder.findIndex((episode) => absoluteNumbers.get(episode.id) === absoluteNumber)
      if (index === -1) return unmapped({ kind: 'noSuchAbsoluteNumber', bareNumber, startEpisode, absoluteNumber })
      ends.push(index)
    }
    const run = seriesOrder.slice(Math.min(...ends), Math.max(...ends) + 1)
    return { episodes: run, reading, isLinkedThroughNumbering: true, reason: null }
  }

  const files: MappedFile[] = [...input.files]
    .sort((first, second) => compareInNameOrder(first.name, second.name))
    .map((file) => ({ ...file, video: isVideo(file.name) ? mapVideo(file) : null }))
  markSecondVersions(files)

  if (numbering.kind !== 'automatic') return { files, automatic: null }
  if (animeSeason !== null) {
    const { tvdbSeason } = animeSeason
    const numberingOfAnimeSeason: Numbering =
      tvdbSeason === 'absolute' || tvdbSeason === 0
        ? { kind: 'absolute', startEpisode: firstOfSeries, isChosenByOwner: false }
        : { kind: 'season', seasonNumber: tvdbSeason, isChosenByOwner: false }
    return { files, automatic: { origin: 'idLists', numbering: numberingOfAnimeSeason } }
  }
  // The origin 'folder' also stands for a 'Season N' word of a file name.
  const hasFileWithSeasonFromItsName = files.some((file) => {
    const reading = file.video?.reading
    if (reading?.way !== 'bareNumberWithSeason') return false
    return reading.seasonOrigin === 'word' || reading.seasonOrigin === 'folder'
  })
  const originWithoutNames =
    automaticSeason === null ? 'noSeasonFound' : automaticSeason.seasonOrigin === 'source' ? 'source' : 'releaseName'
  return {
    files,
    automatic: {
      origin: hasFileWithSeasonFromItsName ? 'folder' : originWithoutNames,
      numbering:
        automaticSeason === null
          ? { kind: 'absolute', startEpisode: firstOfSeries, isChosenByOwner: false }
          : { kind: 'season', seasonNumber: automaticSeason.seasonNumber, isChosenByOwner: false },
    },
  }
}

/**
 * The caller passes the files in name order. When no first version is in the folder of the file, findFirstVersion
 * takes the first one in this order.
 */
function markSecondVersions(files: MappedFile[]): void {
  const videos = files.flatMap(({ name, video }) => {
    if (video === null) return []
    const ids = video.episodes.map((episode) => episode.id)
    return [{ video, path: name, version: video.version, linkKey: ids.length === 0 ? null : ids.join(',') }]
  })
  for (const item of videos) {
    const firstVersion = findFirstVersion(item, videos)
    if (firstVersion === undefined) continue
    item.video.kind = 'secondVersion'
    item.video.firstVersionPath = firstVersion.path
  }
}
