import './LibraryTile.css'
import { Icon } from './Icon'
import { PageLink } from './PageLink'
import { Poster } from './Poster'

type LibraryTileProps = {
  title: string
  year: number | null
  isFollowed: boolean
  /** The mark at the top right of the poster: the count of missing episodes of a series, or 'No file' for a movie. */
  mark: { text: string; name: string } | null
  href: string
  posterUrl: string
  onOpen: () => void
}

export function LibraryTile({ title, year, isFollowed, mark, href, posterUrl, onOpen }: LibraryTileProps) {
  // The name of the link holds every fact of the tile, because the marks on the poster are short.
  const name = [title, year === null ? null : String(year), isFollowed ? 'followed' : null, mark?.name ?? null]
    .filter((fact) => fact !== null)
    .join(', ')
  return (
    <li className="library-tile">
      <PageLink href={href} className="library-tile-link" ariaLabel={name} onOpen={onOpen}>
        <span className="library-tile-poster">
          <Poster url={posterUrl} alt="" size="tile" />
          {isFollowed && (
            <span className="library-tile-followed" title="Followed">
              <Icon name="check" size="small" />
            </span>
          )}
          {mark !== null && (
            <span className="library-tile-mark" title={mark.name}>
              {mark.text}
            </span>
          )}
        </span>
        <span className="library-tile-title">{title}</span>
        {year !== null && <span className="library-tile-year">{year}</span>}
      </PageLink>
    </li>
  )
}
