import './DetailPage.css'
import { useState } from 'react'
import type { ReactNode } from 'react'
import { LIBRARY_PATH } from '../../shared/detail-paths'
import { LoadFailure } from './LoadFailure'
import { PageLink } from './PageLink'
import { PlaceholderBlock } from './PlaceholderBlock'
import { Poster } from './Poster'

/** The head facts of a series or of a movie. */
export type DetailItem = { title: string; year: number | null; overview: string | null; statusText: string | null }

type DetailPageProps = {
  /** The series or the movie, or nothing before the first answer. */
  item: DetailItem | null
  /** The name of the page before the first answer, 'Series' or 'Movie'. */
  kindName: string
  /** The error text of the last detail request when it failed. */
  errorText: string | null
  isRetryBusy: boolean
  posterUrl: string
  backdropUrl: string
  /** Returns to the grid of the Library page. */
  onBack: () => void
  onRetry: () => void
  /** The card content of the item. */
  children: ReactNode
}

const TITLE_ID = 'detail-page-title'

function Backdrop({ url }: { url: string }) {
  const [failedUrl, setFailedUrl] = useState<string>()
  if (failedUrl === url) return null
  return (
    <div className="detail-page-backdrop" aria-hidden="true">
      <img src={url} alt="" onError={() => setFailedUrl(url)} />
    </div>
  )
}

export function DetailPage(props: DetailPageProps) {
  const { item, errorText } = props
  let content
  if (item !== null) {
    const facts = [item.year, item.statusText]
    content = (
      <>
        <div className="detail-page-head">
          <Poster url={props.posterUrl} alt={`Poster of ${item.title}`} size="detail" />
          <div className="detail-page-text">
            <h2 id={TITLE_ID}>{item.title}</h2>
            <p className="detail-page-facts">
              {facts
                .filter((fact) => fact !== null)
                .map((fact) => (
                  <span key={fact}>{fact}</span>
                ))}
            </p>
            {item.overview !== null && <p className="detail-page-overview">{item.overview}</p>}
          </div>
        </div>
        {props.children}
      </>
    )
  } else if (errorText !== null) {
    content = <LoadFailure message={errorText} isRetryBusy={props.isRetryBusy} onRetry={props.onRetry} />
  } else content = <PlaceholderBlock height={300} count={2} />

  return (
    <section
      className="detail-page"
      aria-labelledby={item === null ? undefined : TITLE_ID}
      aria-label={item === null ? props.kindName : undefined}
      aria-busy={(item === null && errorText === null) || undefined}
    >
      <Backdrop url={props.backdropUrl} />
      <PageLink href={LIBRARY_PATH} className="detail-page-back" onOpen={props.onBack}>
        Back to the library
      </PageLink>
      {content}
    </section>
  )
}
