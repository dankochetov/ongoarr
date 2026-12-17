import './WatchedCheck.css'
import { Icon } from './Icon'

/**
 * The checkmark of an episode that a user watched. It sits in the top right corner of its parent, which must be
 * positioned. The name of the parent says "Watched", so the checkmark is hidden from assistive technology.
 */
export function WatchedCheck() {
  return (
    <span className="watched-check">
      <Icon name="check" size="extraSmall" />
    </span>
  )
}
