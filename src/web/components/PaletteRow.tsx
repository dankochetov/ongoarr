import './PaletteRow.css'
import { Icon } from './Icon'
import type { IconName } from './icons'
import { Poster } from './Poster'

type PaletteRowProps = {
  /** The text field of the palette names the selected row by this id. */
  id: string
  label: string
  sub?: string
  icon?: IconName
  /** The poster stands in place of the icon. Without an address it shows what a failed image shows. */
  posterUrl?: string | null
  /** The heading of the group, for the first row of that group. The group takes its name from the id of the heading. */
  groupHeading?: { id: string; text: string }
  isSelected: boolean
  isDisabled: boolean
  onRun: () => void
  /** The pointer moved over the row. */
  onSelect: () => void
}

/** The palette keeps the focus in its text field, so a row is an option of the list and takes no focus. */
export function PaletteRow(props: PaletteRowProps) {
  const { id, label, sub, icon, posterUrl, groupHeading, isSelected, isDisabled, onRun, onSelect } = props
  return (
    <>
      {groupHeading !== undefined && (
        <li id={groupHeading.id} className="palette-group-heading" role="presentation">
          {groupHeading.text}
        </li>
      )}
      <li
        id={id}
        className="palette-row"
        role="option"
        aria-selected={isSelected}
        aria-disabled={isDisabled || undefined}
        onMouseMove={isDisabled ? undefined : onSelect}
        onClick={isDisabled ? undefined : onRun}
      >
        <span className="palette-row-tile">
          {posterUrl !== undefined ? (
            <Poster url={posterUrl} alt="" size="option" />
          ) : (
            icon !== undefined && <Icon name={icon} />
          )}
        </span>
        <span className="palette-row-texts">
          <span className="palette-row-label">{label}</span>
          {sub !== undefined && <span className="palette-row-sub">{sub}</span>}
        </span>
        <span className="palette-row-arrow">
          <Icon name="arrow" size="small" />
        </span>
      </li>
    </>
  )
}
