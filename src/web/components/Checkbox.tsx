import './Checkbox.css'

type CheckboxProps = {
  isChecked: boolean
  /** The mixed state of a folder in which some files are ticked. */
  isMixed?: boolean
  isDisabled?: boolean
  ariaLabel: string
  tabIndex?: 0 | -1
  onChange: (isChecked: boolean) => void
}

export function Checkbox(props: CheckboxProps) {
  const { isChecked, isMixed = false, isDisabled = false, ariaLabel, tabIndex, onChange } = props
  return (
    <label className="checkbox">
      <input
        type="checkbox"
        // The mixed state has no attribute. The browser reads it from the property of the element.
        ref={(input) => {
          if (input !== null) input.indeterminate = isMixed
        }}
        checked={isChecked}
        disabled={isDisabled}
        tabIndex={tabIndex}
        aria-label={ariaLabel}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  )
}
