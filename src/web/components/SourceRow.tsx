import './SourceRow.css'
import { useId, useRef, useState } from 'react'
import type { Source } from '../api'
import { getSourceFacts, getSourceMeta, getSourceNameId } from '../cards'
import { FactList } from './FactList'
import { Icon } from './Icon'
import { IconButton } from './IconButton'
import { MappingCheckMark } from './MappingCheckMark'
import { PriorityField } from './PriorityField'
import { SourceMenu } from './SourceMenu'
import { Tag } from './Tag'
import { useSavedPriority } from './use-saved-priority'

type SourceRowProps = {
  source: Source
  /** The place of the source among the topic sources, in the order of priority and then rank. */
  rank: number
  /** The number of topic sources of the followed series. */
  sourceCount: number
  /** The move actions exist only when another topic source has the same priority. */
  moves: { canMoveUp: boolean; canMoveDown: boolean } | null
  /** The source arrived after the first draw of its list, so the row plays its entry animation. */
  isNew: boolean
  isExpanded: boolean
  isPauseBusy: boolean
  isPriorityBusy: boolean
  isCheckBusy: boolean
  isMoveBusy: boolean
  now: Date
  onToggleDetails: () => void
  onPauseToggle: () => void
  /** Saves a valid priority that differs from the stored one and returns whether the service accepted it. */
  onSavePriority: (priority: number) => Promise<boolean>
  /** Opens the mapper for the source. Only a source with the mark 'Mapping needs a check' shows the button. */
  onOpenMapper: () => void
  onCheck: () => void
  onMoveUp: () => void
  onMoveDown: () => void
  onCopyLink: (topicUrl: string) => void
  onRemove: () => void
}

const ADDED_REASON_TEXTS: Record<NonNullable<Source['addedReason']>, string> = {
  noActiveSource: 'no active source for this season',
  stalled: 'series stalled',
  russianOverEnglish: 'Russian subtitles over English',
}

export function SourceRow(props: SourceRowProps) {
  const { source, rank, sourceCount, isNew, isExpanded, now, onToggleDetails } = props
  const detailsId = useId()
  // A browser starts the animation of an element again when the element moves in the list.
  // The row enters only one time, so the animation is taken away at its end.
  const [isEntering, setIsEntering] = useState(isNew)
  const nameRef = useRef<HTMLButtonElement>(null)
  const name = source.name ?? 'No release name'
  const meta = getSourceMeta(source, now)
  const priority = useSavedPriority(source.priority, props.isPriorityBusy, props.onSavePriority)

  // The menu puts the focus on its own button before it reports. After a move the focus belongs on the name button.
  const withFocusOnName = (reportMove: () => void) => () => {
    nameRef.current!.focus()
    reportMove()
  }

  return (
    <li
      className="source-row"
      data-entering={isEntering || undefined}
      data-paused={source.isPaused || undefined}
      onAnimationEnd={(event) => {
        if (event.animationName === 'source-row-enter') setIsEntering(false)
      }}
    >
      <Tag kind="site" text={source.siteName} rank={sourceCount > 1 ? rank : undefined} />
      <div className="source-row-main">
        <button
          ref={nameRef}
          id={getSourceNameId(source.id)}
          type="button"
          className="source-row-name"
          aria-expanded={isExpanded}
          aria-controls={isExpanded ? detailsId : undefined}
          title={name}
          onClick={onToggleDetails}
        >
          {name}
        </button>
        <p className="source-row-meta">
          {meta.warning !== null && (
            <span className="source-row-warning">
              <Icon name="alert" size="extraSmall" />
              {meta.warning}
            </span>
          )}
          {meta.texts.map((text) => (
            <span key={text}>{text}</span>
          ))}
        </p>
        {source.addedReason !== null && (
          <p className="source-row-added">Added by the service: {ADDED_REASON_TEXTS[source.addedReason]}.</p>
        )}
        {source.needsMappingCheck && <MappingCheckMark onOpen={props.onOpenMapper} />}
      </div>
      <FactList items={getSourceFacts(source, sourceCount)} />
      <PriorityField
        label={`Priority of the ${source.siteName} source`}
        shortLabel="Priority"
        text={priority.text}
        errorText={priority.errorText}
        isBusy={priority.isBusy}
        onTextChange={priority.onTextChange}
        onEnd={priority.onEnd}
        onCancel={priority.onCancel}
      />
      <div className="source-row-actions">
        <IconButton
          icon={source.isPaused ? 'play' : 'pause'}
          ariaLabel={`${source.isPaused ? 'Enable' : 'Disable'} the ${source.siteName} source`}
          isPressed={source.isPaused}
          isBusy={props.isPauseBusy}
          onClick={props.onPauseToggle}
        />
        <SourceMenu
          siteName={source.siteName}
          topicUrl={source.topicUrl}
          moves={props.moves}
          isCheckBusy={props.isCheckBusy}
          isMoveBusy={props.isMoveBusy}
          isPaused={source.isPaused}
          onCheck={props.onCheck}
          onMoveUp={withFocusOnName(props.onMoveUp)}
          onMoveDown={withFocusOnName(props.onMoveDown)}
          onCopyLink={props.onCopyLink}
          onRemove={props.onRemove}
        />
      </div>
      {isExpanded && (
        <div className="source-row-details" id={detailsId}>
          <p className="source-row-release">{name}</p>
          {source.infoHash !== null && <p className="source-row-hash">Info hash {source.infoHash}</p>}
          {source.error !== null && <p className="source-row-error">{source.error}</p>}
          {source.topicUrl !== null && (
            <a href={source.topicUrl} target="_blank" rel="noreferrer">
              Open the topic page
            </a>
          )}
        </div>
      )}
    </li>
  )
}
