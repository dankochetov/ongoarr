import './Card.css'
import type { ReactNode } from 'react'

type CardProps = {
  children: ReactNode
  /** The highlight after a jump to the card. */
  isFlashing?: boolean
}

export function Card({ children, isFlashing = false }: CardProps) {
  return (
    <div className="card" data-flashing={isFlashing || undefined}>
      {children}
    </div>
  )
}
