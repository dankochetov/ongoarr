import './ReleaseResultCard.css'
import type { CSSProperties } from 'react'
import type { SubtitleLevel } from '../../shared/release-facts'
import type { Release } from '../api'
import { formatSeasonName, formatSize } from '../formats'
import { Button } from './Button'
import { FactList } from './FactList'
import type { Fact } from './FactList'
import { ProgressBar } from './ProgressBar'
import { ReleaseValue } from './ReleaseValue'
import { Tag } from './Tag'

type ReleaseResultCardProps = {
  release: Release
  /** The codes of the missing episodes of the searched season. The list is empty when nothing is missing. */
  missingCodes: readonly string[]
  /** The place of the card in the list. The entry of each next card starts one step later, up to ten steps. */
  index: number
  isRecommended: boolean
  onPreview: (releaseId: number) => void
}

const UNKNOWN = 'Unknown'

const SUBTITLE_TEXTS: Record<SubtitleLevel, string> = {
  knownRussian: 'Russian subtitles',
  unseen: 'Subtitles unseen',
  englishOnly: 'English subtitles only',
  none: 'No subtitles',
}

function getAudioText(hasOriginalAudio: boolean | null): string {
  if (hasOriginalAudio === null) return 'Audio unknown'
  return hasOriginalAudio ? 'Original audio' : 'No original audio'
}

function getSeasonsText(seasons: readonly number[]): string {
  if (seasons.length === 0) return 'Seasons unknown'
  const parts = seasons.includes(0) ? [formatSeasonName(0)] : []
  const numbered = seasons.filter((season) => season !== 0)
  if (numbered.length === 1) parts.push(formatSeasonName(numbered[0]!))
  if (numbered.length > 1) parts.push(`Seasons ${numbered.join(', ')}`)
  return parts.join(', ')
}

type ReleaseValuesProps = {
  facts: Release['facts']
  /** A release of the release search has the seasons that it covers. A candidate has none. */
  coveredSeasons?: Release['coveredSeasons']
}

/** The values of a release, each in the look of its state. */
function ReleaseValues({ facts, coveredSeasons = null }: ReleaseValuesProps) {
  const { subtitleLevel, resolution, hasOriginalAudio } = facts
  return (
    <div className="release-result-card-values">
      <ReleaseValue
        text={SUBTITLE_TEXTS[subtitleLevel.value]}
        state={subtitleLevel.state}
        origin={subtitleLevel.origin}
      />
      <ReleaseValue
        text={resolution.value === null ? 'Resolution unknown' : `${resolution.value}p`}
        state={resolution.state}
        origin={resolution.origin}
      />
      <ReleaseValue
        text={getAudioText(hasOriginalAudio.value)}
        state={hasOriginalAudio.state}
        origin={hasOriginalAudio.origin}
      />
      {coveredSeasons !== null && (
        <ReleaseValue
          text={getSeasonsText(coveredSeasons.value)}
          state={coveredSeasons.state}
          origin={coveredSeasons.origin}
        />
      )}
    </div>
  )
}

type ReleaseHeadProps = {
  release: Pick<Release, 'provider' | 'facts' | 'title' | 'topicUrl' | 'brokenRule'> &
    Partial<Pick<Release, 'coveredSeasons'>>
}

export function ReleaseHead({ release }: ReleaseHeadProps) {
  const { title, topicUrl } = release
  return (
    <>
      <div className="release-result-card-top">
        <span className="release-result-card-provider">{release.provider}</span>
        <ReleaseValues facts={release.facts} coveredSeasons={release.coveredSeasons} />
      </div>
      <p className="release-result-card-title">
        {topicUrl === null ? (
          <span>{title}</span>
        ) : (
          <a href={topicUrl} target="_blank" rel="noreferrer">
            {title}
          </a>
        )}
      </p>
      {release.brokenRule !== null && (
        <p className="release-result-card-rule">
          <Tag kind="note" tone="bad" text="Breaks a release rule" />
          <span>{release.brokenRule}</span>
        </p>
      )}
    </>
  )
}

export function getSeedersFact(seeders: number | null): Fact {
  return { value: seeders === null ? UNKNOWN : String(seeders), caption: seeders === 1 ? 'seed' : 'seeds' }
}

export function ReleaseResultCard({ release, missingCodes, index, isRecommended, onPreview }: ReleaseResultCardProps) {
  const { coveredCodes } = release
  const share = missingCodes.length === 0 ? 0 : coveredCodes.length / missingCodes.length
  const otherCodes = missingCodes.filter((code) => !coveredCodes.includes(code))
  // A chip reads the status of its look to assistive technology: 'In Sonarr' or 'Not aired yet'.
  // Here the two looks mean covered and not covered, so this text stands in place of the chips.
  const codesText =
    `Covers ${coveredCodes.join(', ')}.` + (otherCodes.length === 0 ? '' : ` Does not cover ${otherCodes.join(', ')}.`)
  return (
    <li
      className="release-result-card"
      data-recommended={isRecommended || undefined}
      style={{ '--index': index } as CSSProperties}
    >
      <ReleaseHead release={release} />
      {missingCodes.length > 0 && (
        <div className="release-result-card-cover">
          <p>
            <span>
              Covers {coveredCodes.length} of {missingCodes.length} missing
            </span>
            <span>{Math.round(share * 100)}%</span>
          </p>
          <ProgressBar fraction={share} ariaLabel="Covered part of the missing episodes" tone="cover" />
          <div className="release-result-card-codes" role="img" aria-label={codesText}>
            {missingCodes.map((code) => (
              <Tag key={code} kind="code" text={code} status={coveredCodes.includes(code) ? 'have' : 'upcoming'} />
            ))}
          </div>
        </div>
      )}
      <div className="release-result-card-foot">
        <FactList
          items={[
            getSeedersFact(release.seeders),
            { value: release.size === null ? UNKNOWN : formatSize(release.size), caption: 'size' },
          ]}
        />
        <Button
          label="Preview files"
          icon="arrow"
          variant={isRecommended ? 'primary' : 'default'}
          onClick={() => onPreview(release.id)}
        />
      </div>
    </li>
  )
}
