import './MovieFileRow.css'
import type { MovieFileFacts } from '../api'
import { getFileFacts } from '../movie-states'

type MovieFileRowProps = {
  file: MovieFileFacts | null
  /** False under a heading that already names the file. The default is true. */
  hasLabel?: boolean
}

/** The file of a movie in the library, or a line that says that the movie has no file. */
export function MovieFileRow({ file, hasLabel = true }: MovieFileRowProps) {
  if (file === null) return <p className="movie-file-row">Radarr has no file of this movie.</p>
  return (
    <p className="movie-file-row">
      {hasLabel && <b>File</b>}
      {getFileFacts(file).map((fact) => (
        <span key={fact}>{fact}</span>
      ))}
    </p>
  )
}
