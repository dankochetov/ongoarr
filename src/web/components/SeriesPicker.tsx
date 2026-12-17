import './SeriesPicker.css'
import { useEffect, useRef } from 'react'
import { EmptyState } from './EmptyState'
import { Poster } from './Poster'

export type PickableSeries = { id: number; title: string; posterUrl: string }

type SeriesPickerProps = {
  series: readonly PickableSeries[]
  onPick: (seriesId: number) => void
}

export function SeriesPicker({ series, onPick }: SeriesPickerProps) {
  const firstButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    firstButtonRef.current?.focus()
  }, [])

  return (
    <div className="series-picker">
      <p>Sonarr reads the episode numbers from the file names. It needs to know the series first.</p>
      {series.length === 0 ? (
        <EmptyState size="small" text="Sonarr has no series." />
      ) : (
        <div className="series-picker-grid">
          {series.map(({ id, title, posterUrl }, index) => (
            <button
              key={id}
              ref={index === 0 ? firstButtonRef : undefined}
              type="button"
              className="series-picker-button"
              onClick={() => onPick(id)}
            >
              <Poster url={posterUrl} alt="" size="pick" />
              <span>{title}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
