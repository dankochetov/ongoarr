import './AbsoluteNumberTag.css'

type AbsoluteNumberTagProps = {
  /** A special has no absolute number. */
  absoluteNumber: number | null
}

export function AbsoluteNumberTag({ absoluteNumber }: AbsoluteNumberTagProps) {
  if (absoluteNumber === null) return null
  return <span className="absolute-number-tag">#{absoluteNumber}</span>
}
