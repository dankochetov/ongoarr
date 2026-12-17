import { useState } from 'react'
import { Menu } from './Menu'
import type { MenuItem } from './Menu'

type SourceMenuProps = {
  siteName: string
  /** The two link items exist only for a source with a topic link. */
  topicUrl: string | null
  /** The move items exist only when another topic source has the same priority. */
  moves: { canMoveUp: boolean; canMoveDown: boolean } | null
  isCheckBusy: boolean
  /** One move request makes both move items busy. */
  isMoveBusy: boolean
  /** A disabled source cannot be checked. */
  isPaused: boolean
  onCheck: () => void
  onMoveUp: () => void
  onMoveDown: () => void
  onCopyLink: (topicUrl: string) => void
  onRemove: () => void
}

export function SourceMenu(props: SourceMenuProps) {
  const { siteName, topicUrl, moves, isMoveBusy, onMoveUp, onMoveDown, onCopyLink, onRemove } = props
  const [isOpen, setIsOpen] = useState(false)
  const items: MenuItem[] = [
    {
      kind: 'button',
      label: 'Check this source now',
      icon: 'refresh',
      isDisabled: props.isPaused,
      isBusy: props.isCheckBusy,
      onSelect: props.onCheck,
    },
  ]
  if (moves !== null) {
    items.push(
      {
        kind: 'button',
        label: 'Move up',
        icon: 'up',
        isDisabled: !moves.canMoveUp,
        isBusy: isMoveBusy,
        onSelect: onMoveUp,
      },
      {
        kind: 'button',
        label: 'Move down',
        icon: 'down',
        isDisabled: !moves.canMoveDown,
        isBusy: isMoveBusy,
        onSelect: onMoveDown,
      },
    )
  }
  if (topicUrl !== null) {
    items.push(
      { kind: 'link', label: 'Open the topic page', icon: 'external', url: topicUrl },
      { kind: 'button', label: 'Copy the topic link', icon: 'copy', onSelect: () => onCopyLink(topicUrl) },
    )
  }
  items.push({ kind: 'button', label: 'Delete this source', icon: 'unfollow', isDanger: true, onSelect: onRemove })
  return (
    <Menu
      triggerLabel={`More actions for the ${siteName} source`}
      items={items}
      isOpen={isOpen}
      onOpenChange={setIsOpen}
    />
  )
}
