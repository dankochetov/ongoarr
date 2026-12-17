import './PriorityField.css'
import { useEffect, useId, useRef } from 'react'
import { MAX_PRIORITY, MIN_PRIORITY } from '../priority'

type PriorityFieldProps = {
  /** An id that another part of the page can find. Without it the field makes one. */
  id?: string
  /** The full name of the field for assistive technology, for example 'Priority of the rutracker source'. */
  label: string
  /** A short text for the screen. Without it the screen shows the label. */
  shortLabel?: string
  text: string
  /** The plain message about the text. The field links to it. */
  errorText: string | null
  /** The id of a help text that the field also links to. */
  helpId?: string
  /** A busy field keeps its focus and its text, and it ignores typing. */
  isBusy?: boolean
  onTextChange: (text: string) => void
  /** Called on Enter and on the loss of the focus. A field of a row saves here. */
  onEnd?: () => void
  /** Called on Escape. A field of a row gives the stored value back here. */
  onCancel?: () => void
}

/** The number field of every priority: 0 to 99. The text is checked by the owner of the field, not by the browser. */
export function PriorityField(props: PriorityFieldProps) {
  const { label, shortLabel, text, errorText, isBusy = false } = props
  const generatedId = useId()
  const id = props.id ?? generatedId
  const errorId = `${id}-error`
  const inputRef = useRef<HTMLInputElement>(null)

  // A wheel over a focused number field changes its value, and the page scroll must not do that. The browser reads
  // the event as passive in React, so the listener is added here.
  useEffect(() => {
    const input = inputRef.current!
    const stopWheel = (event: WheelEvent) => {
      if (document.activeElement === input) event.preventDefault()
    }
    input.addEventListener('wheel', stopWheel, { passive: false })
    return () => input.removeEventListener('wheel', stopWheel)
  }, [])

  return (
    <div className="priority-field">
      <div className="priority-field-control">
        <label htmlFor={id}>
          {shortLabel === undefined ? (
            label
          ) : (
            <>
              <span className="visually-hidden">{label}</span>
              <span aria-hidden="true">{shortLabel}</span>
            </>
          )}
        </label>
        <input
          ref={inputRef}
          id={id}
          type="number"
          min={MIN_PRIORITY}
          max={MAX_PRIORITY}
          step={1}
          value={text}
          readOnly={isBusy}
          aria-busy={isBusy || undefined}
          aria-invalid={errorText === null ? undefined : true}
          aria-describedby={getDescribedBy(errorText === null ? undefined : errorId, props.helpId)}
          onChange={(event) => props.onTextChange(event.target.value)}
          onBlur={props.onEnd}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && props.onEnd !== undefined) {
              event.preventDefault()
              props.onEnd()
            } else if (event.key === 'Escape' && props.onCancel !== undefined) {
              props.onCancel()
            }
          }}
        />
      </div>
      {errorText !== null && (
        <p id={errorId} className="priority-field-error">
          {errorText}
        </p>
      )}
    </div>
  )
}

function getDescribedBy(...ids: (string | undefined)[]): string | undefined {
  const present = ids.filter((id) => id !== undefined)
  return present.length === 0 ? undefined : present.join(' ')
}
