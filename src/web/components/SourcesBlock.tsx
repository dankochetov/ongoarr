import './SourcesBlock.css'
import { useId, useRef } from 'react'
import { getBusyKey } from '../actions'
import { isNewSource } from '../answer-changes'
import type { Source } from '../api'
import { getNyaaIndex, getSourceDetailsKey, getSourceMoves, getSourcesHelperText } from '../cards'
import type { SourceCallbacks } from '../cards'
import { PRIORITY_HELP_TEXT } from '../priority'
import { Button } from './Button'
import { NyaaRow } from './NyaaRow'
import { SourceRow } from './SourceRow'

type SourcesBlockProps = {
  seriesId: number
  /** The topic sources in the order of the API: the highest priority first, then by rank. */
  sources: readonly Source[]
  /** The nyaa source of a followed anime, or nothing. It stands after the topic sources with its priority or higher. */
  nyaa: { priority: number; isEnabled: boolean } | null
  /** The keys of the rows whose details are open. */
  expandedKeys: ReadonlySet<string>
  busyKeys: ReadonlySet<string>
  /**
   * The ids of the sources whose rows the page has shown, or nothing in the render of the first state answer.
   * A row whose source is missing from the set plays the entry animation.
   */
  shownSourceIds: ReadonlySet<number> | null
  now: Date
  onAddSource: () => void
} & SourceCallbacks

export function SourcesBlock(props: SourcesBlockProps) {
  const { sources, expandedKeys, busyKeys, now, onAddSource, onToggleDetails, onPauseToggle, onMoveSource } = props
  const headingId = useId()
  const headRef = useRef<HTMLDivElement>(null)
  const nyaaIndex = props.nyaa === null ? -1 : getNyaaIndex(sources, props.nyaa.priority)
  const rows = sources.map((source, index) => {
    const key = getSourceDetailsKey(source.id)
    return (
      <SourceRow
        key={source.id}
        source={source}
        rank={index + 1}
        sourceCount={sources.length}
        moves={getSourceMoves(sources, index)}
        isNew={isNewSource(props.shownSourceIds, source.id)}
        isExpanded={expandedKeys.has(key)}
        isPauseBusy={busyKeys.has(getBusyKey('pause', source.id))}
        isPriorityBusy={busyKeys.has(getBusyKey('priority', source.id))}
        isCheckBusy={busyKeys.has(getBusyKey('check', source.id))}
        isMoveBusy={busyKeys.has(getBusyKey('move', source.id))}
        now={now}
        onToggleDetails={() => onToggleDetails(key)}
        onPauseToggle={() => onPauseToggle(source.id, !source.isPaused)}
        onSavePriority={(priority) => props.onSavePriority(source.id, priority)}
        onOpenMapper={() => props.onOpenMapper(source.id)}
        onCheck={() => props.onCheckSource(source.id)}
        onMoveUp={() => onMoveSource(source.id, 'up')}
        onMoveDown={() => onMoveSource(source.id, 'down')}
        onCopyLink={props.onCopyLink}
        onRemove={() => {
          // The row disappears with this action, so the focus goes to 'Add a source' first.
          headRef.current!.querySelector('button')!.focus()
          props.onRemoveSource(source.id)
        }}
      />
    )
  })
  if (props.nyaa !== null) {
    const { priority, isEnabled } = props.nyaa
    rows.splice(
      nyaaIndex,
      0,
      <NyaaRow
        key="nyaa"
        priority={priority}
        isEnabled={isEnabled}
        isPriorityBusy={busyKeys.has(getBusyKey('nyaaPriority', props.seriesId))}
        isToggleBusy={busyKeys.has(getBusyKey('nyaaToggle', props.seriesId))}
        onSavePriority={(value) => props.onSaveNyaaPriority(props.seriesId, value)}
        onToggle={() => props.onToggleNyaa(props.seriesId, !isEnabled)}
      />,
    )
  }
  return (
    <section className="sources-block" aria-labelledby={headingId}>
      <div ref={headRef} className="sources-block-head">
        <div>
          <h4 id={headingId}>Sources</h4>
          <p>{getSourcesHelperText(sources.length)}</p>
          {rows.length > 0 && <p>{PRIORITY_HELP_TEXT}</p>}
        </div>
        <Button label="Add a source" icon="plus" variant="quiet" size={36} onClick={onAddSource} />
      </div>
      {/* Safari takes the list role away from a list without markers, so the role is written out. */}
      <ol className="sources-block-list" role="list">
        {rows}
      </ol>
    </section>
  )
}
