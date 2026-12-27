import './Banner.css'
import type { ComponentProps } from 'react'
import { Button } from './Button'
import { ExpandableMessage } from './ExpandableMessage'
import { Icon } from './Icon'
import { IconButton } from './IconButton'
import type { IconName } from './icons'

type BannerProps = {
  tone: 'warn' | 'bad' | 'info'
  icon: IconName
  title: string
  /** Without a message the banner shows only its title. */
  message?: string
  /** A link-style button that stands on the line of the title. */
  titleAction?: { label: string; onClick: () => void }
  /** Each button gets the height of 36 px, unless its size says another height. */
  actions?: ComponentProps<typeof Button>[]
  /** A link in the row of the actions. It opens in a new tab. */
  link?: { label: string; href: string }
  /** An alert is read out at once. A note is read like the text around it. */
  role: 'note' | 'alert'
  isExpanded: boolean
  /** Adds a button 'Dismiss' that calls this function. Without it the banner cannot be closed. */
  onDismiss?: () => void
  /** Disables the button that expands a long message. Each action carries its own flag. */
  isDisabled?: boolean
  onToggle: () => void
}

export function Banner(props: BannerProps) {
  const { tone, icon, title, message, titleAction, actions = [], link, role, isExpanded, onDismiss, isDisabled, onToggle } = props
  return (
    <div className="banner" data-tone={tone} data-dismissible={onDismiss !== undefined || undefined} role={role}>
      <Icon name={icon} />
      <div>
        <p className="banner-title">
          {title}
          {titleAction !== undefined && (
            <>
              {' '}
              <Button variant="link" {...titleAction} />
            </>
          )}
        </p>
        {message !== undefined && <ExpandableMessage text={message} isExpanded={isExpanded} isDisabled={isDisabled} onToggle={onToggle} />}
        {(actions.length > 0 || link !== undefined) && (
          <div className="banner-actions">
            {actions.map((action) => (
              <Button key={action.label} size={36} {...action} />
            ))}
            {link !== undefined && (
              <a className="button" data-size={36} href={link.href} target="_blank" rel="noreferrer">
                {link.label}
              </a>
            )}
          </div>
        )}
      </div>
      {onDismiss !== undefined && <IconButton className="banner-dismiss" icon="close" ariaLabel="Dismiss" onClick={onDismiss} />}
    </div>
  )
}
