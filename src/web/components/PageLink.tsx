import type { ReactNode } from 'react'
import { isPlainClick } from '../route'

type PageLinkProps = {
  /** The address of the page. A click with a modifier key opens it like a normal link, for example in a new tab. */
  href: string
  /** Opens the page without a new load of the document. */
  onOpen: () => void
  className?: string
  ariaLabel?: string
  isCurrent?: boolean
  children: ReactNode
}

export function PageLink({ href, onOpen, className, ariaLabel, isCurrent = false, children }: PageLinkProps) {
  return (
    <a
      href={href}
      className={className}
      aria-label={ariaLabel}
      aria-current={isCurrent ? 'page' : undefined}
      onClick={(event) => {
        if (!isPlainClick(event)) return
        event.preventDefault()
        onOpen()
      }}
    >
      {children}
    </a>
  )
}
