import './column-rows.css'
import './EpisodeRow.css'
import type { EpisodeFacts } from '../episode-rows'
import { formatEpisodeLabel, formatFileCount } from '../formats'
import { LINE_PORT_ATTRIBUTES, getLineRowAttributes } from '../link-lines'
import type { ArmedPort } from '../mapper-files'
import { WATCHED_LABEL, getEpisodeName } from '../status-labels'
import { AbsoluteNumberTag } from './AbsoluteNumberTag'
import { StatusSwatch } from './StatusSwatch'
import { Tag } from './Tag'

type EpisodeRowProps = {
  episode: EpisodeFacts
  /** True after a press on the row. Its lines then stand out. */
  isHighlighted: boolean
  /** The kind of the armed row of the file tree. The name of the row then starts with the action of a press. */
  armedKind?: ArmedPort['kind']
  /** True while a drag is over the row. It is the only row that shows a highlight during a drag. */
  isDropTarget?: boolean
  /** The episodes column is one stop of the Tab key, and one of its rows is that stop. */
  tabIndex?: 0 | -1
  isDisabled?: boolean
  /** Reports a press on the row, and whether the Shift key was down. */
  onPress: (isShiftHeld: boolean) => void
}

const WATCH_LABELS = { watched: WATCHED_LABEL, unknown: 'Watch status is not known' } as const

const ARMED_NAME_STARTS = { file: 'Link to ', folder: 'Map the videos of the folder from ' }

/** The label of the row prints no season, so the accessible name holds the full code and every fact of the row. */
function getRowName(episode: EpisodeFacts, armedKind: ArmedPort['kind'] | undefined): string {
  const { linkedFileCount, selectedFileCount, isConflict } = episode
  const parts = [getEpisodeName(episode)]
  if (linkedFileCount > 0) parts.push(`${linkedFileCount} linked ${linkedFileCount === 1 ? 'file' : 'files'}`)
  if (episode.watchState === 'watched' || episode.watchState === 'unknown') parts.push(WATCH_LABELS[episode.watchState])
  if (isConflict) parts.push(`conflict of ${selectedFileCount} selected files`)
  if (selectedFileCount > 0) parts.push('downloads')
  return `${armedKind === undefined ? '' : ARMED_NAME_STARTS[armedKind]}${parts.join(', ')}`
}

export function EpisodeRow(props: EpisodeRowProps) {
  const { episode, isHighlighted, armedKind, isDropTarget, tabIndex, isDisabled, onPress } = props
  const { linkedFileCount, selectedFileCount, isConflict, status, watchState } = episode
  return (
    <button
      type="button"
      className="column-row episode-row"
      aria-label={getRowName(episode, armedKind)}
      aria-pressed={isHighlighted}
      tabIndex={tabIndex}
      disabled={isDisabled}
      data-conflict={isConflict || undefined}
      data-drop-target={isDropTarget || undefined}
      {...getLineRowAttributes({ kind: 'episode', id: episode.code })}
      onClick={(event) => onPress(event.shiftKey)}
      onKeyDown={(event) => {
        // Not every browser passes the Shift key on to the click that the Enter key makes.
        if (event.key !== 'Enter' || !event.shiftKey) return
        event.preventDefault()
        onPress(true)
      }}
    >
      <span
        className="column-row-port"
        data-linked={linkedFileCount > 0 || undefined}
        {...LINE_PORT_ATTRIBUTES}
        aria-hidden="true"
      />
      <span className="episode-row-label">
        {formatEpisodeLabel(episode)}
        <AbsoluteNumberTag absoluteNumber={episode.absoluteNumber} />
      </span>
      <StatusSwatch status={status} size="mapper" />
      <span className="episode-row-notes">
        {(watchState === 'watched' || watchState === 'unknown') && <Tag kind="note" text={WATCH_LABELS[watchState]} />}
        {linkedFileCount > 1 && <Tag kind="note" text={formatFileCount(linkedFileCount)} />}
        {isConflict && <Tag kind="note" tone="bad" text={`${selectedFileCount} selected`} />}
        {selectedFileCount > 0 && <Tag kind="note" tone="get" icon="download" text="Downloads" />}
      </span>
    </button>
  )
}
