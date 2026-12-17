import './Icon.css'
import { ICON_SHAPES } from './icons'
import type { IconName } from './icons'

type IconProps = {
  name: IconName
  /** Without a size the icon is 20 px wide. */
  size?: 'small' | 'extraSmall' | 'large'
  isSpinning?: boolean
}

/**
 * The control or the text around an icon says what it means, so the icon is hidden from assistive technology.
 * The role and the name of its shapes only let a story find it by the name of the icon.
 */
export function Icon({ name, size, isSpinning = false }: IconProps) {
  return (
    <svg
      className="icon"
      data-size={size}
      data-spinning={isSpinning || undefined}
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <g role="img" aria-label={name}>
        {ICON_SHAPES[name]}
      </g>
    </svg>
  )
}
