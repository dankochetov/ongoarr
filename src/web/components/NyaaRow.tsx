import './SourceRow.css'
import { IconButton } from './IconButton'
import { PriorityField } from './PriorityField'
import { Tag } from './Tag'
import { useSavedPriority } from './use-saved-priority'

type NyaaRowProps = {
  priority: number
  isEnabled: boolean
  isPriorityBusy: boolean
  isToggleBusy: boolean
  /** Saves a valid priority that differs from the stored one and returns whether the service accepted it. */
  onSavePriority: (priority: number) => Promise<boolean>
  onToggle: () => void
}

/** The row of the nyaa source. It has no topic, so it has no name button, no check, no move and no delete. */
export function NyaaRow(props: NyaaRowProps) {
  const { isEnabled } = props
  const priority = useSavedPriority(props.priority, props.isPriorityBusy, props.onSavePriority)
  return (
    <li className="source-row" data-kind="nyaa" data-paused={!isEnabled || undefined}>
      <Tag kind="site" text="nyaa" />
      <div className="source-row-main">
        <p className="source-row-label">The nyaa list</p>
        <p className="source-row-meta">
          <span>
            {isEnabled
              ? 'Enabled. The service reads the nyaa list about every hour when an episode is missing or can be replaced.'
              : 'Disabled. The service reads no releases and starts no download. Its files keep their priority.'}
          </span>
        </p>
      </div>
      <PriorityField
        label="Priority of the nyaa source"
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
          icon={isEnabled ? 'pause' : 'play'}
          ariaLabel={`${isEnabled ? 'Disable' : 'Enable'} the nyaa source`}
          isPressed={!isEnabled}
          isBusy={props.isToggleBusy}
          onClick={props.onToggle}
        />
      </div>
    </li>
  )
}
