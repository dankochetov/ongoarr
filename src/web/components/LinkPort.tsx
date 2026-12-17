import './LinkPort.css'
import { LINE_PORT_ATTRIBUTES } from '../link-lines'
import { startDragOnMove } from './start-drag-on-move'

type LinkPortProps = {
  /** The port of a folder is a square. */
  variant: 'file' | 'folder'
  isLinked?: boolean
  /** True after a press on the port, until the row is disarmed. */
  isArmed?: boolean
  /** The state of the row of the port. A linked port has its own look in a row that downloads or has a conflict. */
  rowState?: 'downloads' | 'conflict' | 'other'
  ariaLabel: string
  isDisabled?: boolean
  tabIndex?: 0 | -1
  /** Reports a press on the port. A press on an armed port disarms its row. */
  onArm: () => void
  /** Reports the move of the pointer that starts a drag from the port: 5 px from the place of the press. */
  onDragStart?: (move: PointerEvent) => void
}

/** The dot at the end of a row of the file tree. The link lines of the row start at it. */
export function LinkPort(props: LinkPortProps) {
  const { variant, isLinked = false, isArmed = false, rowState = 'other', ariaLabel, isDisabled = false } = props
  const { onArm, onDragStart } = props
  return (
    <button
      type="button"
      className="link-port"
      data-variant={variant}
      data-linked={isLinked || undefined}
      data-row-state={rowState}
      {...LINE_PORT_ATTRIBUTES}
      aria-label={ariaLabel}
      aria-pressed={isArmed}
      disabled={isDisabled}
      tabIndex={props.tabIndex}
      onClick={onArm}
      onPointerDown={(event) => !isDisabled && onDragStart && startDragOnMove(event.nativeEvent, onDragStart)}
    />
  )
}
