import './Field.css'
import type { ReactNode } from 'react'

type FieldProps = {
  label: string
  children: ReactNode
}

/** A label element, so that a select inside it gets the label as its name. */
export function Field({ label, children }: FieldProps) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
    </label>
  )
}
