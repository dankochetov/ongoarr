import './SegmentedControl.css'

export type SegmentedItem = {
  key: string
  label: string
  count?: number
  /** The bad tone prints the count in the warning color. */
  tone?: 'default' | 'bad'
}

type SegmentedControlProps = {
  items: readonly SegmentedItem[]
  /** Without a selected key the buttons are plain action buttons and none is pressed. */
  selectedKey?: string
  ariaLabel: string
  isDisabled?: boolean
  onSelect: (key: string) => void
}

export function SegmentedControl({ items, selectedKey, ariaLabel, isDisabled = false, onSelect }: SegmentedControlProps) {
  return (
    <div className="segmented-control" role="group" aria-label={ariaLabel}>
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          aria-pressed={selectedKey === undefined ? undefined : selectedKey === item.key}
          data-tone={item.tone}
          disabled={isDisabled}
          onClick={() => onSelect(item.key)}
        >
          {item.label}
          {item.count !== undefined && <span className="segmented-control-count">{item.count}</span>}
        </button>
      ))}
    </div>
  )
}
