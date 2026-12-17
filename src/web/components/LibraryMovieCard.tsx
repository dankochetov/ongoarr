import './LibraryItemCard.css'
import { useState } from 'react'
import type { MovieDetail } from '../api'
import { Card } from './Card'
import { Menu } from './Menu'
import { MovieFileRow } from './MovieFileRow'

type LibraryMovieCardProps = {
  /** A movie that is not followed. It has no candidates and no hint. */
  movie: MovieDetail
  isFollowBusy: boolean
  onFindRelease: () => void
  onFollow: () => void
}

const TITLE_ID = 'library-movie-card-title'

export function LibraryMovieCard({ movie, isFollowBusy, onFindRelease, onFollow }: LibraryMovieCardProps) {
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  return (
    <article className="library-item-card" aria-labelledby={TITLE_ID}>
      <Card>
        <div className="library-item-card-content">
          <div className="library-item-card-head">
            <div>
              <h3 id={TITLE_ID}>File</h3>
              <p className="help-text">
                The service does not follow this movie. Each download starts from a release search.
              </p>
            </div>
            <Menu
              triggerLabel={`More actions for ${movie.title}`}
              items={[
                { kind: 'button', label: 'Find a release', icon: 'search', onSelect: onFindRelease },
                { kind: 'button', label: 'Follow', icon: 'plus', isBusy: isFollowBusy, onSelect: onFollow },
              ]}
              isOpen={isMenuOpen}
              onOpenChange={setIsMenuOpen}
            />
          </div>
          <MovieFileRow file={movie.file} hasLabel={false} />
        </div>
      </Card>
    </article>
  )
}
