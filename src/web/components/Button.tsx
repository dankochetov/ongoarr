import './Button.css'
import { Icon } from './Icon'
import type { IconName } from './icons'

type ButtonProps = {
  label: string
  /** The name for assistive technology, when the label alone does not say what the button acts on. It starts with the label. */
  accessibleName?: string
  icon?: IconName
  variant?: 'default' | 'primary' | 'quiet' | 'danger' | 'link'
  /** The smallest height in px. A link has no box, and the size 32 only makes its text smaller. */
  size?: 40 | 36 | 32
  isDisabled?: boolean
  keepsFocusWhenDisabled?: boolean
  isBusy?: boolean
  /** For a button that opens and closes a part of the page. Assistive technology reads the value. */
  isExpanded?: boolean
  tabIndex?: 0 | -1
  onClick: () => void
}

export function Button({
  label,
  accessibleName,
  icon,
  variant = 'default',
  size = 40,
  isDisabled = false,
  keepsFocusWhenDisabled = false,
  isBusy = false,
  isExpanded,
  tabIndex,
  onClick,
}: ButtonProps) {
  const shownIcon = isBusy ? 'refresh' : icon
  const ignoresClicks = isBusy || (isDisabled && keepsFocusWhenDisabled)
  return (
    <button
      type="button"
      className="button"
      data-variant={variant}
      data-size={size}
      disabled={isDisabled && !keepsFocusWhenDisabled}
      tabIndex={tabIndex}
      // A browser takes the focus away from a button that gets the disabled attribute.
      // A busy button must keep the focus, so it is disabled only for assistive technology and ignores clicks.
      aria-disabled={ignoresClicks || undefined}
      aria-label={accessibleName}
      aria-busy={isBusy || undefined}
      aria-expanded={isExpanded}
      onClick={ignoresClicks ? undefined : onClick}
    >
      {shownIcon !== undefined && <Icon name={shownIcon} size="small" isSpinning={isBusy} />}
      {label}
    </button>
  )
}
