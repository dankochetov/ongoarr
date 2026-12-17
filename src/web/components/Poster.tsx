import './Poster.css'
import { useState } from 'react'
import { Icon } from './Icon'

type PosterProps = {
  /** Without an address the poster shows what it shows for an image that failed to load. */
  url: string | null
  alt: string
  /**
   * The place: a card, a timeline label, a sheet head, a palette row, a button of the series picker, a tile of the
   * Library page or the head of a detail page.
   */
  size: 'card' | 'lane' | 'head' | 'option' | 'pick' | 'tile' | 'detail'
}

export function Poster({ url, alt, size }: PosterProps) {
  const [failedUrl, setFailedUrl] = useState<string>()
  const hasFailed = url === null || failedUrl === url
  // Cards and tiles stand in long lists. Their image loads near the view, and a failed image keeps its empty box,
  // so the list keeps its layout.
  const isListItem = size === 'card' || size === 'tile'

  if (hasFailed && size === 'option') return <Icon name="tv" />
  if (hasFailed && !isListItem) return null
  return (
    <span className="poster" data-size={size}>
      {url !== null && !hasFailed && (
        <img
          src={url}
          alt={alt}
          width={250}
          height={390}
          loading={isListItem ? 'lazy' : undefined}
          onError={() => setFailedUrl(url)}
        />
      )}
    </span>
  )
}
