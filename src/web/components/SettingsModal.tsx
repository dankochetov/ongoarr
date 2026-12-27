import './SettingsModal.css'
import { useId, useRef, useState } from 'react'
import type { TestTarget } from '../../shared/settings'
import type { NewerRelease, SettingsAnswer, SettingsOptionsAnswer } from '../api'
import { copyText } from '../clipboard'
import { isAnyTestRunning } from '../connection-tests'
import type { TestStates } from '../connection-tests'
import type { InstallState } from '../install'
import type { CloseAnswer } from '../settings-close'
import type { Edits } from '../settings-form'
import { buildSettingsGroups, hasFieldFailure } from '../settings-view'
import { getImageTagSentence } from '../update-notice'
import { useFocusFailedField } from '../use-focus-failed-field'
import type { NumberedFailure } from '../use-settings-form'
import { Button } from './Button'
import { CloseSettingsConfirm } from './CloseSettingsConfirm'
import { Dialog } from './Dialog'
import { IconButton } from './IconButton'
import { InstallDialog } from './InstallDialog'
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
  /** A release that is newer than the running version. It comes from the state answer. */
  newerRelease?: NewerRelease | null
  /** The row 'Install as app' shows only while the page does not run as an installed app. */
  install: InstallState
  onPromptInstall: () => Promise<boolean>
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

const UPDATE_COMMAND = 'docker compose pull && docker compose up -d'

function UpdateNotice({ release, runningVersion }: { release: NewerRelease; runningVersion: string }) {
  const tagSentence = getImageTagSentence(runningVersion, release.version)
  const [copyResult, setCopyResult] = useState<'copied' | 'refused' | null>(null)
  return (
    <div className="settings-modal-update">
      <p>
        Version {release.version} is available.{' '}
        <a href={release.url} target="_blank" rel="noreferrer">
          Release notes
        </a>
      </p>
      {tagSentence !== null && <p>{tagSentence}</p>}
      <div className="settings-modal-command">
        <code>{UPDATE_COMMAND}</code>
        <Button
          label="Copy"
          icon="copy"
          size={32}
          accessibleName="Copy the update command"
          onClick={async () => setCopyResult((await copyText(UPDATE_COMMAND)) ? 'copied' : 'refused')}
        />
      </div>
      <p className="settings-hint" role="status">
        {copyResult === 'copied' && 'Copied.'}
        {copyResult === 'refused' && 'The browser refused to copy. Select the command and copy it by hand.'}
      </p>
    </div>
  )
}

export function SettingsModal(props: SettingsModalProps) {
  const { isOpen, answer, options, errorText, edits, removedSecrets, failure, hasChanges, isSaving, isSaved, tests } = props
  const titleId = useId()
  const bodyRef = useRef<HTMLFormElement>(null)
  const [isInstallOpen, setIsInstallOpen] = useState(false)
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
        {!props.install.isInstalled && (
          <div className="settings-modal-install">
            <Button label="Install as app" icon="download" onClick={() => setIsInstallOpen(true)} />
            <p className="settings-hint">Shows how to add Ongoarr to the home screen of this device.</p>
          </div>
        )}
        <p className="settings-modal-version">
          Ongoarr {answer.version}
          {' · '}
          <a href={answer.sourceUrl} target="_blank" rel="noreferrer">
            Source code
          </a>
        </p>
        {props.newerRelease != null && <UpdateNotice release={props.newerRelease} runningVersion={answer.version} />}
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
      <InstallDialog isOpen={isInstallOpen} install={props.install} onClose={() => setIsInstallOpen(false)} onPrompt={props.onPromptInstall} />
    </>
  )
}
