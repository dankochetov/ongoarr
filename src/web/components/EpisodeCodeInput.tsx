import './EpisodeCodeInput.css'
import { useEffect, useId, useRef, useState } from 'react'

type EpisodeCodeOptionsProps = {
  id: string
  options: readonly { code: string; statusLabel: string }[]
}

/** The suggestions of the code fields. One list serves the fields of all rows, so the page holds each code one time. */
export function EpisodeCodeOptions({ id, options }: EpisodeCodeOptionsProps) {
  return (
    <datalist id={id}>
      {options.map((option) => (
        <option key={option.code} value={option.code} label={option.statusLabel} />
      ))}
    </datalist>
  )
}

// A press that becomes a drag ends with dragstart, and the browser sends no mouseup for it.
const PRESS_END_EVENTS = ['mouseup', 'dragstart']
const PRESS_EVENTS = ['mousedown', ...PRESS_END_EVENTS]

type EpisodeCodeInputProps = {
  /** The episode code of the link of the file. A file without a link has an empty value. */
  value: string
  /** The typed text of a wrong code and what is wrong with it. The field shows the text in place of the value. */
  wrongCode?: { text: string; error: string }
  fileName: string
  /** The id of the list of suggestions, which EpisodeCodeOptions draws. */
  optionsId: string
  isDisabled?: boolean
  tabIndex?: 0 | -1
  /** Reports the text of the field on Enter, and when the field loses the focus after a change. */
  onCommit: (text: string) => void
}

/**
 * The error line is no child of the field. The row of a file places it under the file name,
 * because the column of the field is too narrow for a sentence.
 */
export function EpisodeCodeInput(props: EpisodeCodeInputProps) {
  const { value, wrongCode, fileName, optionsId, isDisabled = false, tabIndex, onCommit } = props
  const errorId = useId()
  // The text that the owner typed and did not set yet.
  const [draft, setDraft] = useState<string | null>(null)
  const text = draft ?? wrongCode?.text ?? value
  const hasDraft = draft !== null
  const isPressRunning = useRef(false)

  // Only a field with a text that is not set needs to know whether a press of the main pointer button runs.
  useEffect(() => {
    if (!hasDraft) return
    const followPress = (event: Event) => {
      isPressRunning.current = event instanceof MouseEvent && event.type === 'mousedown' && event.button === 0
    }
    for (const type of PRESS_EVENTS) document.addEventListener(type, followPress, true)
    return () => {
      isPressRunning.current = false
      for (const type of PRESS_EVENTS) document.removeEventListener(type, followPress, true)
    }
  }, [hasDraft])

  function commit() {
    if (draft === null) return
    setDraft(null)
    onCommit(draft)
  }

  function commitAfterBlur() {
    // A press took the focus away, and a set code can move the control under the pointer. The browser picks
    // the target of the click when the press ends, so the code is set then, and that control gets the click.
    if (!isPressRunning.current) {
      commit()
      return
    }
    const pressEnd = new AbortController()
    const commitAtPressEnd = () => {
      pressEnd.abort()
      commit()
    }
    for (const type of PRESS_END_EVENTS) {
      document.addEventListener(type, commitAtPressEnd, { capture: true, signal: pressEnd.signal })
    }
  }

  return (
    <>
      <input
        className="episode-code-input"
        value={text}
        placeholder="None"
        list={optionsId}
        spellCheck={false}
        autoComplete="off"
        disabled={isDisabled}
        tabIndex={tabIndex}
        aria-label={`Episode code for ${fileName}`}
        aria-invalid={wrongCode !== undefined || undefined}
        aria-describedby={wrongCode === undefined ? undefined : errorId}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commitAfterBlur}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commit()
          if (event.key !== 'Escape' || (draft === null && wrongCode === undefined)) return
          // The key only restores the text of the link, so a dialog around the field stays open.
          event.preventDefault()
          event.stopPropagation()
          setDraft(null)
          if (wrongCode !== undefined) onCommit(value)
        }}
      />
      {/* The focus stays in the field after Enter, so only a status region that exists before announces the error. */}
      <span className="episode-code-error" id={errorId} role="status">
        {wrongCode?.error}
      </span>
    </>
  )
}
