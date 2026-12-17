import './SettingsModal.css'
import './SetupModal.css'
import { useEffect, useId, useLayoutEffect, useRef } from 'react'
import type { TestTarget } from '../../shared/settings'
import type { SettingsAnswer, SettingsOptionsAnswer } from '../api'
import type { TestStates } from '../connection-tests'
import type { CloseAnswer } from '../settings-close'
import type { Edits } from '../settings-form'
import { hasFieldFailure } from '../settings-view'
import { SERVICE_STEP_COUNT, SETUP_STEPS, getPartStatus, getStep, getStepGroup, getStepNumber } from '../setup'
import type { PartStatus, SetupStep, SetupStepId } from '../setup'
import { useFocusFailedField } from '../use-focus-failed-field'
import type { NumberedFailure } from '../use-settings-form'
import { Button } from './Button'
import { Card } from './Card'
import { CloseSettingsConfirm } from './CloseSettingsConfirm'
import { Dialog } from './Dialog'
import { IconButton } from './IconButton'
import { LoadFailure } from './LoadFailure'
import { PlaceholderBlock } from './PlaceholderBlock'
import { ProgressBar } from './ProgressBar'
import { SettingsGroupSection } from './SettingsGroupSection'
import { SmallLabel } from './SmallLabel'

type SetupModalProps = {
  isOpen: boolean
  step: SetupStepId
  answer: SettingsAnswer | null
  options: SettingsOptionsAnswer | null
  errorText: string | null
  isRetryBusy: boolean
  onRetry: () => void
  edits: Edits
  removedSecrets: readonly string[]
  failure: NumberedFailure | null
  /** The test of each service: running, or its result. A service without a state has no test to show. */
  tests: TestStates
  /** True when the fields of this step have unsaved changes. */
  hasChanges: boolean
  isBusy: boolean
  /** True while the step shows the root folder and the quality profile for a pick. */
  isPicking: boolean
  /** The text of the main button. */
  mainLabel: string
  onEdit: (name: string, text: string) => void
  onSetSecretRemoval: (name: string, isRemoved: boolean) => void
  onTest: (service: TestTarget) => void
  /** Reports the main button and the Enter key in a field. */
  onMain: () => void
  onBack: () => void
  onSkip: () => void
  onGoToStep: (step: SetupStepId) => void
  /**
   * Reports that the owner or the browser asks to close the setup. With isClosedByBrowser the browser has closed the
   * dialog by itself, so nothing can keep it open.
   */
  onRequestClose: (isClosedByBrowser: boolean) => void
  /** Reports that the exit animation ended and that the setup is closed. The focus is back on the page then. */
  onExitEnd: () => void
  /** The question 'Close without saving?'. */
  closeQuestion: {
    isOpen: boolean
    onAnswer: (answer: CloseAnswer) => void
    onEnd: () => void
  }
}

const STATUS_TEXT: Record<PartStatus, string> = { set: 'Set', notSet: 'Not set', failed: 'Failed its last test' }

const PART_STEPS = SETUP_STEPS.filter((step) => step.group !== null)

type Part = { step: SetupStep; status: PartStatus }

function getParts(answer: SettingsAnswer, tests: TestStates): Part[] {
  return PART_STEPS.map((step) => ({ step, status: getPartStatus(step.id, answer, tests) }))
}

function getSummaryText(parts: readonly Part[]): string {
  const getRequired = (status: PartStatus) => parts.filter((part) => part.step.isRequired && part.status === status).map(({ step }) => step.title).join(', ')
  const missing = getRequired('notSet')
  const failed = getRequired('failed')
  const first =
    missing !== ''
      ? `The service does no work until these required parts are set: ${missing}.`
      : failed !== ''
        ? `These required parts failed their last test: ${failed}. Go back and correct them, because the service cannot work without them.`
        : 'The service is ready. It starts its first round within about 30 seconds.'
  return `${first} To change a value later, use 'Settings' (the gear in the top bar).`
}

function Summary({ parts, onGoToStep }: { parts: readonly Part[]; onGoToStep: (step: SetupStepId) => void }) {
  return (
    <Card>
      <ul className="setup-parts" aria-label="Parts of the service">
        {parts.map(({ step, status }) => (
          <li key={step.id} className="setup-part" data-status={status}>
            <span className="setup-part-name">{step.title}</span>
            <span className="setup-part-status">{STATUS_TEXT[status]}</span>
            {((step.isRequired && status === 'notSet') || status === 'failed') && (
              <Button label="Go to step" accessibleName={`Go to step ${step.title}`} variant="quiet" size={32} onClick={() => onGoToStep(step.id)} />
            )}
          </li>
        ))}
      </ul>
    </Card>
  )
}

export function SetupModal(props: SetupModalProps) {
  const { isOpen, step: stepId, answer, options, errorText, edits, removedSecrets, failure, tests, isBusy, isPicking } = props
  const titleId = useId()
  const bodyRef = useRef<HTMLFormElement>(null)
  const stepTitleRef = useRef<HTMLHeadingElement>(null)
  const earlier = useRef({ stepId, isOpen: false })
  useFocusFailedField(bodyRef, failure)

  // A step change removes the focused control or gives it another action. The title of the step keeps the focus in the
  // modal, and the body starts at its top.
  useLayoutEffect(() => {
    const before = earlier.current
    earlier.current = { stepId, isOpen }
    if (!isOpen || (before.isOpen && before.stepId === stepId)) return
    stepTitleRef.current?.focus()
    bodyRef.current?.scrollTo(0, 0)
  }, [stepId, isOpen])

  // The sentence of the pick appears while the focus is on the button, so it takes the focus and a screen reader reads it.
  const pickRef = useRef<HTMLParagraphElement>(null)
  const earlierPick = useRef({ stepId, isPicking })
  useEffect(() => {
    const before = earlierPick.current
    earlierPick.current = { stepId, isPicking }
    // A step that is entered with its pick keeps the focus on its title.
    if (isPicking && !before.isPicking && before.stepId === stepId) pickRef.current?.focus()
  }, [isPicking, stepId])

  const step = getStep(stepId)
  const isEnd = stepId === 'end'
  const group = answer === null ? null : getStepGroup(answer, edits, stepId, isPicking)
  const isFailureAtField = group !== null && hasFieldFailure([group], failure)
  const stepNumber = getStepNumber(stepId)
  const stepLabel = isEnd ? 'Summary' : `Step ${stepNumber} of ${SERVICE_STEP_COUNT}`
  const parts = answer === null ? [] : getParts(answer, tests)
  const isFinished = parts.every((part) => !part.step.isRequired || part.status === 'set')
  const title = isEnd ? (isFinished ? 'Ready' : 'Not finished') : step.title
  const intro = isEnd ? (answer === null ? '' : getSummaryText(parts)) : step.intro

  let content
  if (answer === null && errorText !== null) {
    content = <LoadFailure message={errorText} isRetryBusy={props.isRetryBusy} onRetry={props.onRetry} />
  } else if (answer === null) {
    content = <PlaceholderBlock height={160} count={2} />
  } else if (isEnd) {
    content = <Summary parts={parts} onGoToStep={props.onGoToStep} />
  } else if (group !== null) {
    const form = {
      answer,
      options,
      edits,
      removedSecrets,
      failure,
      tests,
      onEdit: props.onEdit,
      onSetSecretRemoval: props.onSetSecretRemoval,
      onTest: props.onTest,
      onEnter: props.onMain,
    }
    content = (
      <>
        {isPicking && (
          <p ref={pickRef} tabIndex={-1} role="status" className="setup-pick">
            {step.title} has more than one value. Pick one.
          </p>
        )}
        <SettingsGroupSection group={group} form={form} />
      </>
    )
  }

  return (
    <>
      <Dialog
        isOpen={isOpen}
        ariaLabelledBy={titleId}
        closesOnBackdrop
        className="settings-modal setup-modal"
        onClose={props.onRequestClose}
        onExitEnd={props.onExitEnd}
      >
        <div className="settings-modal-head setup-head">
          <div className="setup-titles">
            <p role="status" className="setup-step-label">
              <SmallLabel text={stepLabel} tone="muted" />
            </p>
            <h2 id={titleId}>Set up Ongoarr</h2>
          </div>
          <IconButton icon="close" ariaLabel="Close" onClick={() => props.onRequestClose(false)} />
          <div className="setup-progress">
            <ProgressBar fraction={isEnd ? 1 : stepNumber / SERVICE_STEP_COUNT} ariaLabel="Setup progress" tone="cover" />
          </div>
        </div>
        <form
          ref={bodyRef}
          className="settings-modal-body"
          aria-labelledby={titleId}
          aria-busy={answer === null || undefined}
          onSubmit={(event) => {
            event.preventDefault()
            props.onMain()
          }}
        >
          <div className="setup-step-head">
            <h3 ref={stepTitleRef} tabIndex={-1} className="setup-step-title">
              {title}
            </h3>
            {intro !== '' && <p className="settings-modal-intro">{intro}</p>}
          </div>
          {content}
        </form>
        <div className="settings-modal-foot">
          {failure !== null && !isFailureAtField && (
            <p role="alert" className="settings-error">
              {failure.errorText}
            </p>
          )}
          <div className="setup-actions">
            {stepId !== 'sonarr' && <Button label="Back" variant="quiet" isDisabled={isBusy} onClick={props.onBack} />}
            <span className="setup-actions-gap" />
            {!step.isRequired && !isEnd && <Button label="Skip" isDisabled={isBusy} onClick={props.onSkip} />}
            <Button
              label={isEnd ? 'Finish' : props.mainLabel}
              variant="primary"
              isBusy={isBusy}
              isDisabled={answer === null}
              onClick={isEnd ? () => props.onRequestClose(false) : props.onMain}
            />
          </div>
        </div>
      </Dialog>
      <CloseSettingsConfirm {...props.closeQuestion} />
    </>
  )
}
