import './NumberingControl.css'
import { useState } from 'react'
import { formatSingleCode } from '../../shared/episodes'
import type { SeasonAndEpisodeNumber } from '../../shared/episodes'
import type { PreviewAnswer } from '../api'
import type { Season } from '../episode-grid'
import { formatSeasonName } from '../formats'
import type { NumberingOption, RequestNumbering } from '../mapper-state'
import { EpisodePicker } from './EpisodePicker'
import { EpisodePickerButton } from './EpisodePickerButton'
import { Field } from './Field'
import { Icon } from './Icon'

type PickerEpisode = PreviewAnswer['episodes'][number]

type NumberingControlProps = {
  /** Every season of the series. The control offers the seasons above 0, because a bare number is no special. */
  seasons: readonly Season<PickerEpisode>[]
  value: RequestNumbering
  isLoading: boolean
  isDisabled?: boolean
  onChange: (numbering: NumberingOption) => void
  onStartEpisodeChange: (startEpisode: SeasonAndEpisodeNumber) => void
}

const START_EPISODE_LABEL = 'Number 1 is episode'

/** The value of an option is the kind of the numbering, or the season number for a 'Season N'. */
function parseOptionValue(value: string): NumberingOption {
  if (value === 'automatic' || value === 'absolute') return { kind: value }
  return { kind: 'season', seasonNumber: Number(value) }
}

export function NumberingControl(props: NumberingControlProps) {
  const { value, isLoading, isDisabled = false, onChange, onStartEpisodeChange } = props
  const [isPickerOpen, setIsPickerOpen] = useState(false)
  // In a busy mapper a pick would start nothing, so the picker closes and stays closed.
  if (isDisabled && isPickerOpen) setIsPickerOpen(false)
  const seasons = props.seasons.filter((season) => season.seasonNumber > 0)
  const seasonNumbers = seasons.map((season) => season.seasonNumber)
  // A season that the series does not have stays in the list while it is the numbering in use.
  if (value.kind === 'season' && !seasonNumbers.includes(value.seasonNumber)) seasonNumbers.push(value.seasonNumber)
  seasonNumbers.sort((first, second) => first - second)
  const startCode = value.kind === 'absolute' ? formatSingleCode(value.startEpisode) : null
  const episodes = seasons.flatMap((season) => season.episodes)
  const startEpisode = episodes.find((episode) => episode.code === startCode) ?? null

  return (
    <div className="numbering-control" role="group" aria-label="Numbering of the bare numbers" aria-busy={isLoading}>
      <Field label="Numbering">
        <select
          value={value.kind === 'season' ? value.seasonNumber : value.kind}
          disabled={isDisabled}
          onChange={(event) => onChange(parseOptionValue(event.target.value))}
        >
          <option value="automatic">Automatic</option>
          {seasonNumbers.map((seasonNumber) => (
            <option key={seasonNumber} value={seasonNumber}>
              {formatSeasonName(seasonNumber)}
            </option>
          ))}
          <option value="absolute">Absolute numbers</option>
        </select>
      </Field>
      {value.kind === 'absolute' && (
        <Field label={START_EPISODE_LABEL}>
          <EpisodePickerButton
            episode={startEpisode}
            ariaLabel={`${START_EPISODE_LABEL}: ${startEpisode?.code ?? 'Choose'}`}
            isDisabled={isDisabled}
            onOpen={() => setIsPickerOpen(true)}
          />
        </Field>
      )}
      <span className="numbering-control-busy">{isLoading && <Icon name="refresh" size="small" isSpinning />}</span>
      <EpisodePicker
        isOpen={isPickerOpen}
        title={START_EPISODE_LABEL}
        seasons={seasons}
        currentCodes={startCode === null ? [] : [startCode]}
        mode="single"
        onPick={({ seasonNumber, episodeNumber }) => {
          setIsPickerOpen(false)
          onStartEpisodeChange({ seasonNumber, episodeNumber })
        }}
        onClose={() => setIsPickerOpen(false)}
      />
    </div>
  )
}
