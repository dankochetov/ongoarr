import './SettingsModal.css'
import { useId, useRef } from 'react'
import type { TestTarget } from '../../shared/settings'
import type { SettingsAnswer, SettingsOptionsAnswer } from '../api'
import { isAnyTestRunning } from '../connection-tests'
import type { TestStates } from '../connection-tests'
import type { CloseAnswer } from '../settings-close'
import type { Edits } from '../settings-form'
import { buildSettingsGroups, hasFieldFailure } from '../settings-view'
import { useFocusFailedField } from '../use-focus-failed-field'
import type { NumberedFailure } from '../use-settings-form'
import { Button } from './Button'
import { CloseSettingsConfirm } from './CloseSettingsConfirm'
import { Dialog } from './Dialog'
import { IconButton } from './IconButton'
import { LoadFailure } from './LoadFailure'
import { PlaceholderBlock } from './PlaceholderBlock'
import { SettingsGroupSection } from './SettingsGroupSection'

type SettingsModalProps = {
  isOpen: boolean
  answer: SettingsAnswer | null
  options: SettingsOptionsAnswer | null
  errorText: string | null
  isRetryBusy: boolean
  onRetry: () => void
  edits: Edits
  removedSecrets: readonly string[]
  failure: NumberedFailure | null
  hasChanges: boolean
  isSaving: boolean
  isSaved: boolean
  onEdit: (name: string, text: string) => void
  onSetSecretRemoval: (name: string, isRemoved: boolean) => void
  onSave: () => void
  /** The test of each service: running, or its result. A service without a state has no test to show. */
  tests: TestStates
  onTest: (service: TestTarget) => void
  onTestAll: () => void
  /**
   * Reports that the owner or the browser asks to close 'Settings'. With isClosedByBrowser the browser has closed the
   * dialog by itself, so nothing can keep it open.
   */
  onRequestClose: (isClosedByBrowser: boolean) => void
  /** Reports that the exit animation ended and that 'Settings' is closed. The focus is back on the page then. */
  onExitEnd: () => void
  /** The question 'Close without saving?'. */
  closeQuestion: {
    isOpen: boolean
    onAnswer: (answer: CloseAnswer) => void
    onEnd: () => void
  }
}

export function SettingsModal(props: SettingsModalProps) {
  const { isOpen, answer, options, errorText, edits, removedSecrets, failure, hasChanges, isSaving, isSaved, tests } = props
  const titleId = useId()
  const bodyRef = useRef<HTMLFormElement>(null)
  useFocusFailedField(bodyRef, failure)

  const save = () => {
    if (hasChanges && !isSaving) props.onSave()
  }
  const groups = answer === null ? [] : buildSettingsGroups(answer, edits)
  const isFailureAtField = hasFieldFailure(groups, failure)

  let body
  if (answer === null && errorText !== null) {
    body = <LoadFailure message={errorText} isRetryBusy={props.isRetryBusy} onRetry={props.onRetry} />
  } else if (answer === null) {
    body = <PlaceholderBlock height={160} count={3} />
  } else {
    const form = { answer, options, edits, removedSecrets, failure, tests, onEdit: props.onEdit, onSetSecretRemoval: props.onSetSecretRemoval, onTest: props.onTest, onEnter: save }
    body = (
      <>
        <p className="settings-modal-intro">A saved value replaces the environment variable. Leave a field empty to remove it. A secret is never shown.</p>
        {groups.map((group) => (
          <SettingsGroupSection key={group.group} group={group} form={form} />
        ))}
        <p className="settings-modal-version">
          Ongoarr {answer.version}
          {' · '}
          <a href={answer.sourceUrl} target="_blank" rel="noreferrer">
            Source code
          </a>
        </p>
      </>
    )
  }

  return (
    <>
      <Dialog
        isOpen={isOpen}
        ariaLabelledBy={titleId}
        closesOnBackdrop
        className="settings-modal"
        onClose={props.onRequestClose}
        onExitEnd={props.onExitEnd}
      >
        <div className="settings-modal-head">
          <h2 id={titleId}>Settings</h2>
          <IconButton icon="close" ariaLabel="Close" onClick={() => props.onRequestClose(false)} />
        </div>
        <form
          ref={bodyRef}
          className="settings-modal-body"
          aria-labelledby={titleId}
          aria-busy={answer === null || undefined}
          onSubmit={(event) => {
            event.preventDefault()
            save()
          }}
        >
          {body}
        </form>
        {answer !== null && (
          <div className="settings-modal-foot">
            {failure !== null && !isFailureAtField && (
              <p role="alert" className="settings-error">
                {failure.errorText}
              </p>
            )}
            <div className="settings-modal-actions">
              <p role="status" aria-label="Save result" className="settings-modal-saved">
                {isSaved ? 'Saved' : ''}
              </p>
              <Button label="Test all" isBusy={isAnyTestRunning(tests)} onClick={props.onTestAll} />
              <Button label="Save" variant="primary" isDisabled={!hasChanges} keepsFocusWhenDisabled isBusy={isSaving} onClick={save} />
            </div>
          </div>
        )}
      </Dialog>
      <CloseSettingsConfirm {...props.closeQuestion} />
    </>
  )
}
