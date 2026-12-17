import { useState } from 'react'
import { Menu } from './Menu'

type FollowedSeriesMenuProps = {
  seriesTitle: string
  onAddSource: () => void
  onFindRelease: () => void
  onUnfollow: () => void
}

export function FollowedSeriesMenu({ seriesTitle, onAddSource, onFindRelease, onUnfollow }: FollowedSeriesMenuProps) {
  const [isOpen, setIsOpen] = useState(false)
  return (
    <Menu
      triggerLabel={`More actions for ${seriesTitle}`}
      items={[
        { kind: 'button', label: 'Add a source', icon: 'plus', onSelect: onAddSource },
        { kind: 'button', label: 'Find another release', icon: 'swap', onSelect: onFindRelease },
        { kind: 'button', label: 'Stop following the series', icon: 'unfollow', isDanger: true, onSelect: onUnfollow },
      ]}
      isOpen={isOpen}
      onOpenChange={setIsOpen}
    />
  )
}
