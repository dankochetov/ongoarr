import './IconButton.css'
import type { ReactNode, Ref } from 'react'
import { Icon } from './Icon'
import type { IconName } from './icons'

type IconButtonProps = {
  ref?: Ref<HTMLButtonElement>
  icon: IconName
  ariaLabel: string
  /** Makes the button a toggle. Without a value the button has no pressed state. */
  isPressed?: boolean
  isDisabled?: boolean
  isBusy?: boolean
  /** A count badge for the top right corner. */
  badge?: ReactNode
  /** A mark that places itself in a corner of the button. */
  indicator?: ReactNode
  onClick: () => void
  /** A class that gives the button its place. */
  className?: string
}

export function IconButton({
  ref,
  icon,
  ariaLabel,
  isPressed,
  isDisabled = false,
  isBusy = false,
  badge,
  indicator,
  onClick,
  className,
}: IconButtonProps) {
  return (
    <button
      ref={ref}
      type="button"
      className={className === undefined ? 'icon-button' : `icon-button ${className}`}
      aria-label={ariaLabel}
      aria-pressed={isPressed}
      disabled={isDisabled}
      // A busy button keeps the focus, so it is disabled only for assistive technology and ignores clicks.
      aria-disabled={isBusy || undefined}
      aria-busy={isBusy || undefined}
      onClick={isBusy ? undefined : onClick}
    >
      <Icon name={isBusy ? 'refresh' : icon} isSpinning={isBusy} />
      {badge !== undefined && <span className="icon-button-badge">{badge}</span>}
      {indicator}
    </button>
  )
}
