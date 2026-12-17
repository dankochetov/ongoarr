import './PlaceholderBlock.css'

type PlaceholderBlockProps = {
  /** The height of one block in px. */
  height: number
  count?: number
}

export function PlaceholderBlock({ height, count = 1 }: PlaceholderBlockProps) {
  return (
    <div className="placeholder-column" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="placeholder-block" style={{ height }} />
      ))}
    </div>
  )
}
