import './Switch.css'

type SwitchProps = {
  id: string
  label: string
  /** The help text also gives the reason when the switch is disabled. */
  help: string
  isChecked: boolean
  isDisabled?: boolean
  onChange: (isChecked: boolean) => void
}

export function Switch({ id, label, help, isChecked, isDisabled = false, onChange }: SwitchProps) {
  return (
    <div className="switch-row">
      <input
        type="checkbox"
        role="switch"
        className="switch"
        id={id}
        checked={isChecked}
        disabled={isDisabled}
        aria-describedby={`${id}-help`}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="switch-text">
        <label htmlFor={id}>{label}</label>
        <span id={`${id}-help`} className="help-text">
          {help}
        </span>
      </span>
    </div>
  )
}
