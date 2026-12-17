import './CountBadge.css'

type CountBadgeProps = {
  count: number
}

/** The count is for the eye only. The button that carries the badge names the count in its accessible name. */
export function CountBadge({ count }: CountBadgeProps) {
  if (count === 0) return null
  return (
    <span className="count-badge" aria-hidden="true">
      {count}
    </span>
  )
}
