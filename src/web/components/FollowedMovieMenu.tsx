import { useState } from 'react'
import { Menu } from './Menu'

type FollowedMovieMenuProps = {
  movieTitle: string
  isUnfollowBusy: boolean
  onFindRelease: () => void
  onUnfollow: () => void
}

export function FollowedMovieMenu({ movieTitle, isUnfollowBusy, onFindRelease, onUnfollow }: FollowedMovieMenuProps) {
  const [isOpen, setIsOpen] = useState(false)
  return (
    <Menu
      triggerLabel={`More actions for ${movieTitle}`}
      items={[
        { kind: 'button', label: 'Find a release', icon: 'search', onSelect: onFindRelease },
        {
          kind: 'button',
          label: 'Stop following the movie',
          icon: 'unfollow',
          isDanger: true,
          isBusy: isUnfollowBusy,
          onSelect: onUnfollow,
        },
      ]}
      isOpen={isOpen}
      onOpenChange={setIsOpen}
    />
  )
}
