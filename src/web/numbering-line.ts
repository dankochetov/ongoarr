import { formatSingleCode } from '../shared/episodes'
import type { PreviewAnswer } from './api'

type OriginOfSeason = 'yourChoice' | 'releaseSearch' | 'source' | 'proposed'

export type NumberingFacts =
  | {
      numbering: 'automatic'
      origin: 'releaseName' | 'folder' | 'source' | 'idLists' | 'noSeasonFound'
      /** The season of the release name or of the source. */
      season?: number
    }
  | { numbering: 'season'; origin: OriginOfSeason; season: number }
  | {
      numbering: 'absolute'
      /** A release search gives only a season as its default, so no 'Absolute numbers' comes from one. */
      origin: 'yourChoice' | 'source'
      /** A start episode that Sonarr does not have has no absolute number. */
      startEpisode: { code: string; absoluteNumber: number | null }
    }

/**
 * The server reports the origin under 'Automatic' and for the stored numbering of a source. For every other
 * 'Season N' and 'Absolute numbers' the page writes the origin: the choice of the owner, or else the default
 * of a release search for a season and the source for absolute numbers.
 */
export function getNumberingFacts(
  preview: Pick<PreviewAnswer, 'numbering' | 'numberingOrigin' | 'automatic' | 'episodes'>,
): NumberingFacts {
  const { numbering, numberingOrigin, automatic } = preview
  if (numbering.kind === 'automatic') {
    const found = automatic?.numbering
    return {
      numbering: 'automatic',
      origin: automatic?.origin ?? 'noSeasonFound',
      season: found?.kind === 'season' ? found.seasonNumber : undefined,
    }
  }
  if (numbering.kind === 'season') {
    const origin = numberingOrigin ?? (numbering.isChosenByOwner ? 'yourChoice' : 'releaseSearch')
    return { numbering: 'season', origin, season: numbering.seasonNumber }
  }
  // Only an anime season gets a proposed numbering, and that numbering is always 'Season N'.
  const origin = numberingOrigin === null && numbering.isChosenByOwner ? 'yourChoice' : 'source'
  const code = formatSingleCode(numbering.startEpisode)
  const absoluteNumber = preview.episodes.find((episode) => episode.code === code)?.absoluteNumber ?? null
  return { numbering: 'absolute', origin, startEpisode: { code, absoluteNumber } }
}

const ORIGIN_SENTENCES: Record<OriginOfSeason, string> = {
  yourChoice: 'This numbering is your choice.',
  releaseSearch: 'This numbering comes from the release search.',
  source: 'This numbering comes from the source.',
  proposed:
    'The service proposes this numbering because the anime id lists do not know this season. ' +
    'Nothing downloads until you confirm it.',
}

export function getNumberingLine(facts: NumberingFacts): string {
  if (facts.numbering === 'season') {
    return `Bare numbers are episodes of season ${facts.season}. ${ORIGIN_SENTENCES[facts.origin]}`
  }
  if (facts.numbering === 'absolute') {
    const { code, absoluteNumber } = facts.startEpisode
    const startEpisode = absoluteNumber === null ? code : `${code} #${absoluteNumber}`
    const numbering = `Bare numbers are absolute numbers that count from the start episode ${startEpisode}.`
    return `${numbering} ${ORIGIN_SENTENCES[facts.origin]}`
  }
  if (facts.origin === 'idLists') {
    return (
      'Bare numbers are episodes of the anime season of the release. ' +
      'The anime id lists give the TVDB episode of each number.'
    )
  }
  // The season can differ from file to file, so this line names no season number.
  if (facts.origin === 'folder') {
    return "The season of a bare number comes from a 'Season N' word of a folder or of a file name."
  }
  if (facts.origin === 'noSeasonFound' || facts.season === undefined) {
    return 'Bare numbers are absolute numbers that count from the first episode of the series. No season was found.'
  }
  const origin = facts.origin === 'source' ? 'is the single season of the source' : 'comes from the release name'
  return `Bare numbers are episodes of season ${facts.season}. The season ${origin}.`
}
