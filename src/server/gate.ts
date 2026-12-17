import type { ReleaseFacts } from '../shared/release-facts'
import { isLinkAccepted } from './checks'
import type { LinkToAccept } from './checks'
import type { Numbering, VideoMapping } from './mapping'
import type { ProviderName } from './providers/provider'
import { getBrokenRule } from './release-rules'

/** Automatic work uses no release with a lower resolution. The owner can pick any release on the page. */
export const AUTOMATIC_RESOLUTION_FLOOR = 1080

export type GateRelease = {
  provider: ProviderName
  facts: ReleaseFacts
  isMovie: boolean
  isForItem: boolean
}

type GateFile = { name: string; video: (LinkToAccept & Pick<VideoMapping, 'kind'>) | null }

/** The mapping of the release, and the numbering that it used. Every file in it counts as a new file. */
export type GateMapping = { result: { files: readonly GateFile[] }; numbering: Numbering; isNumberingUsed: boolean }

/** A mapping without files. The gate then decides only by the title data, because the files are known only after the download. */
export const WITHOUT_FILES: GateMapping = { result: { files: [] }, numbering: { kind: 'automatic' }, isNumberingUsed: false }

export type GateResult = { isPassed: true } | { isPassed: false; reason: string }

/** The release passes the gate, or it fails with the reason of the first condition that it does not meet. */
export function passesGate(release: GateRelease, mapping: GateMapping): GateResult {
  const reason = getGateFailure(release, mapping)
  return reason === null ? { isPassed: true } : { isPassed: false, reason }
}

function getGateFailure(release: GateRelease, mapping: GateMapping): string | null {
  const { facts } = release
  const brokenRule = getBrokenRule(facts, release)
  if (brokenRule !== null) return brokenRule
  const level = facts.subtitleLevel.value
  const isNyaaUnseen = release.provider === 'nyaa' && level === 'unseen'
  if (level !== 'knownRussian' && level !== 'englishOnly' && !isNyaaUnseen) {
    return 'The subtitles of the release are not known.'
  }
  if (facts.hasOriginalAudio.value === false) return 'The release lists audio tracks and names no original track.'
  const fileWithoutKnownPath = mapping.result.files.find(
    ({ video }) =>
      video?.kind === 'episodeFile' &&
      (video.episodes.length === 0 || !isLinkAccepted(video, mapping.numbering, mapping.isNumberingUsed)),
  )
  if (fileWithoutKnownPath !== undefined) return `The file ${fileWithoutKnownPath.name} has no known path to an episode.`
  const resolution = facts.resolution.value
  if (resolution === null) return 'The resolution of the release is not known.'
  if (resolution < AUTOMATIC_RESOLUTION_FLOOR) return `The resolution ${resolution}p is below ${AUTOMATIC_RESOLUTION_FLOOR}p.`
  return null
}
