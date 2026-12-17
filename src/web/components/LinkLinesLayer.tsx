import './LinkLinesLayer.css'
import { getLastPathPart } from '../../shared/versions'
import { END_MARKER_RADIUS } from '../link-lines'
import type { DrawnLine } from '../link-lines'

/** A line that a drag plans. A refused drop plans one line, and it is red. */
type DrawnPreviewLine = Pick<DrawnLine, 'from' | 'to'> & { isRefused: boolean }

type LinkLinesLayerProps = {
  /** The lines with their places, measured from the top left corner of the layer. A later line lies on top. */
  lines: readonly DrawnLine[]
  /** The lines that a running drag plans. */
  previewLines?: readonly DrawnPreviewLine[]
  /** The line of the link whose episode end a drag holds. The layer does not draw it. */
  hiddenLine?: { path: string; code: string } | null
}

/** A curve that leaves the file row and reaches the episode row in a level direction. */
function getCurve({ from, to }: Pick<DrawnLine, 'from' | 'to'>): string {
  const reach = Math.max(40, (to.x - from.x) / 2)
  return `M${from.x} ${from.y} C${from.x + reach} ${from.y} ${to.x - reach} ${to.y} ${to.x} ${to.y}`
}

/**
 * Draws the link lines above the columns of the lines view. The layer takes no pointer event, so every click
 * reaches the row under a line. The rows of both columns say the same as the lines, so the layer is hidden
 * from assistive technology. The roles and the names of the lines only let a story find them.
 */
export function LinkLinesLayer({ lines, previewLines = [], hiddenLine = null }: LinkLinesLayerProps) {
  const shownLines = lines.filter((line) => line.path !== hiddenLine?.path || line.code !== hiddenLine.code)
  return (
    <svg
      className="link-lines-layer"
      data-dimmed={shownLines.some((line) => line.isHighlighted) || undefined}
      aria-hidden="true"
    >
      {shownLines.map((line) => (
        <g
          key={`${line.path}\n${line.code}`}
          className="link-line"
          role="group"
          aria-label={`${getLastPathPart(line.path)} to ${line.code}`}
          data-state={line.state}
          data-cut={line.isCut || undefined}
          data-highlighted={line.isHighlighted || undefined}
        >
          <path role="img" aria-label="Curve" d={getCurve(line)} />
          {line.hasEndMarker && (
            <circle role="img" aria-label="End marker" cx={line.to.x} cy={line.to.y} r={END_MARKER_RADIUS} />
          )}
        </g>
      ))}
      {previewLines.map((line, index) => (
        <g
          key={index}
          className="preview-line"
          role="group"
          aria-label={line.isRefused ? 'Link that is not possible' : 'Planned link'}
          data-refused={line.isRefused || undefined}
        >
          <path role="img" aria-label="Curve" d={getCurve(line)} />
        </g>
      ))}
    </svg>
  )
}
