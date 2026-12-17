import './ProgressBar.css'
import type { CSSProperties } from 'react'

type ProgressBarProps = {
  /** From 0 to 1, or null when the progress is not known. */
  fraction: number | null
  ariaLabel: string
  /** The cover tone only repeats a number that stands next to the bar, so it is hidden from assistive technology. */
  tone?: 'download' | 'cover'
}

export function ProgressBar({ fraction, ariaLabel, tone = 'download' }: ProgressBarProps) {
  const isCover = tone === 'cover'
  const isKnown = fraction !== null
  return (
    <div
      className="progress-bar"
      data-tone={tone}
      data-unknown={isKnown ? undefined : true}
      role={isCover ? undefined : 'progressbar'}
      aria-hidden={isCover || undefined}
      aria-label={isCover ? undefined : ariaLabel}
      aria-valuemin={isKnown && !isCover ? 0 : undefined}
      aria-valuemax={isKnown && !isCover ? 100 : undefined}
      aria-valuenow={isKnown && !isCover ? Math.round(fraction * 100) : undefined}
    >
      <span className="progress-bar-fill" style={{ '--fraction': fraction ?? 0 } as CSSProperties} />
    </div>
  )
}
