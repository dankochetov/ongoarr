import './MoreLinksPill.css'
import { Icon } from './Icon'

type MoreLinksPillProps = {
  /** The number of linked rows outside the visible part of the column. Without one the pill is not drawn. */
  count: number
  column: 'files' | 'episodes'
  direction: 'up' | 'down'
  isDisabled?: boolean
  onClick: () => void
}

const NOUNS = { files: ['file', 'files'], episodes: ['episode', 'episodes'] }

export function MoreLinksPill({ count, column, direction, isDisabled, onClick }: MoreLinksPillProps) {
  if (count === 0) return null
  return (
    <button type="button" className="more-links-pill" disabled={isDisabled} onClick={onClick}>
      <Icon name={direction} size="extraSmall" />
      {`${count} linked ${NOUNS[column][count === 1 ? 0 : 1]} ${direction === 'up' ? 'above' : 'below'}`}
    </button>
  )
}
