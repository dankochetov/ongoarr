import './SeasonSwitches.css'
import type { DetailStrip } from '../api'
import { formatEpisodeCount, formatSeasonName } from '../formats'
import { Card } from './Card'
import { Switch } from './Switch'

type SeasonSwitchesProps = {
  strips: readonly DetailStrip[]
  /** True while a change of the monitored seasons runs. */
  isDisabled: boolean
  /** True for the switches of a followed series, which stand in a card of their own below the series card. */
  hasCard?: boolean
  onChange: (seasonNumber: number, isMonitored: boolean) => void
}

export function SeasonSwitches({ strips, isDisabled, hasCard = false, onChange }: SeasonSwitchesProps) {
  if (strips.length === 0) return null
  const switches = (
    <fieldset className="season-switches" aria-describedby="season-switches-help">
      <legend>Monitored seasons</legend>
      <p id="season-switches-help" className="help-text">
        Only a monitored season has missing episodes. Sonarr keeps this setting.
      </p>
      {strips.map(({ seasonNumber, isMonitored, episodes }) => (
        <Switch
          key={seasonNumber}
          id={`season-switch-${seasonNumber}`}
          label={formatSeasonName(seasonNumber)}
          help={formatEpisodeCount(episodes.length)}
          isChecked={isMonitored}
          isDisabled={isDisabled}
          onChange={(isChecked) => onChange(seasonNumber, isChecked)}
        />
      ))}
    </fieldset>
  )
  if (!hasCard) return switches
  return (
    <Card>
      <div className="season-switches-card">{switches}</div>
    </Card>
  )
}
