import './RangeControl.css'
import { useState } from 'react'
import { getSeasons } from '../episode-grid'
import { formatFileCount } from '../formats'
import type { MapperAction } from '../mapper-actions'
import { getDefaultRangeTarget, getFooterFacts } from '../mapper-files'
import type { MappedPreview } from '../mapper-files'
import { Button } from './Button'
import { EpisodePicker } from './EpisodePicker'
import { EpisodePickerButton } from './EpisodePickerButton'

type RangeControlProps = {
  /** The preview with the ticks of the moment. The control shows only while a video file is selected. */
  mapped: MappedPreview
  isDisabled?: boolean
  onAction: (action: MapperAction) => void
}

export function RangeControl({ mapped, isDisabled = false, onAction }: RangeControlProps) {
  const [pickedCode, setPickedCode] = useState<string | null>(null)
  const [isPickerOpen, setIsPickerOpen] = useState(false)
  // In a busy mapper the button of the control runs nothing, so the picker closes and stays closed.
  if (isDisabled && isPickerOpen) setIsPickerOpen(false)
  const { episodes } = mapped.preview
  const selectedVideoCount = getFooterFacts(mapped).selectedFileCount
  // A later preview can come without the picked episode. The picker then starts at its default again.
  const target = episodes.find((episode) => episode.code === pickedCode) ?? getDefaultRangeTarget(episodes)
  const pickerButtonName = 'Choose the episode to map from'
  return (
    <>
      {selectedVideoCount > 0 && (
        <div className="range-control" role="group" aria-label="Map the selected files">
          <span>Map from</span>
          <EpisodePickerButton
            episode={target ?? null}
            ariaLabel={target === undefined ? pickerButtonName : `${pickerButtonName}, now ${target.code}`}
            isDisabled={isDisabled}
            onOpen={() => setIsPickerOpen(true)}
          />
          <Button
            label={`Map ${formatFileCount(selectedVideoCount)}`}
            isDisabled={isDisabled || target === undefined}
            onClick={() => {
              if (target !== undefined) onAction({ kind: 'mapSelectedFiles', target })
            }}
          />
        </div>
      )}
      {/* A dialog must stay in the tree to run its exit, so the picker stands outside the condition. */}
      <EpisodePicker
        isOpen={isPickerOpen}
        title="Map from episode"
        seasons={getSeasons(episodes)}
        currentCodes={target === undefined ? [] : [target.code]}
        mode="single"
        onPick={(episode) => {
          setPickedCode(episode.code)
          setIsPickerOpen(false)
        }}
        onClose={() => setIsPickerOpen(false)}
      />
    </>
  )
}
