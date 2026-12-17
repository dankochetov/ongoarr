import { useState } from 'react'
import { getTypedSecrets, hasFormChanges } from './settings-form'
import { getFirstStep, getMainLabel, getNextStep, getPreviousStep, getSaveOutcome, getStep, getStepNames, needsPick } from './setup'
import type { SetupStepId } from './setup'
import { useCloseQuestion, useSettingsSession } from './use-settings-screen'

/**
 * Everything that the setup needs. It has its own open state and its own place in the steps, so neither follows the
 * list of missing settings after the open. onSaved runs after a good save, so that the page can read the state again.
 */
export function useSetupScreen(onSaved: () => void) {
  const [isOpen, setIsOpen] = useState(false)
  const [step, setStep] = useState<SetupStepId>('sonarr')
  // The steps that already showed their pick. A step shows it one time, and the owner can continue without a pick.
  const [pickedSteps, setPickedSteps] = useState<SetupStepId[]>([])
  const [isContinuing, setIsContinuing] = useState(false)
  const session = useSettingsSession(isOpen, onSaved)
  const { data, form, tests } = session
  const close = useCloseQuestion(form.hasChanges, () => setIsOpen(false), session.clear)

  const { secret, secretName, group, isRequired } = getStep(step)
  const names = getStepNames(step)
  const stepEdits = Object.fromEntries(Object.entries(form.edits).filter(([name]) => names.includes(name)))
  const stepRemovals = form.removedSecrets.filter((name) => names.includes(name))
  const hasStepChanges = data.answer !== null && hasFormChanges(data.answer, stepEdits, stepRemovals)
  const testState = group === null ? undefined : tests.states[group as keyof typeof tests.states]
  const isTestFailed = testState?.kind === 'done' && testState.isPassed === false

  function goTo(id: SetupStepId | null) {
    if (id === null) return
    form.clearFailure()
    setStep(id)
  }

  /** A required step goes on only with its secret: the saved one, or the one that the owner typed. */
  function hasSecret(): boolean {
    if (secret === null || data.answer === null) return true
    const isKept = (data.answer.secrets[secret]?.isSet ?? false) && !form.removedSecrets.includes(secret)
    return isKept || secret in getTypedSecrets(form.edits)
  }

  async function onMain() {
    if (data.answer === null || isContinuing || form.isSaving) return
    if (isRequired && !hasSecret()) {
      form.showFailure(secret, `The ${secretName} is required. Type it here.`)
      return
    }
    if (hasStepChanges) {
      setIsContinuing(true)
      try {
        const result = await form.save()
        if (result.status !== 'saved' || getSaveOutcome(step, result.answer.tests) === 'stay') return
        if ((step === 'sonarr' || step === 'radarr') && !pickedSteps.includes(step)) {
          const lists = await session.reloadOptions()
          if (needsPick(result.answer, lists, step)) {
            setPickedSteps((current) => [...current, step])
            return
          }
        }
      } finally {
        setIsContinuing(false)
      }
    }
    goTo(getNextStep(step))
  }

  return {
    isOpen,
    /** Opens the setup at the first required step whose secret is missing. */
    open(missingNames: readonly string[]) {
      setStep(getFirstStep(missingNames))
      setPickedSteps([])
      setIsOpen(true)
    },
    ...close,
    step,
    answer: session.answer,
    options: session.options,
    errorText: data.errorText,
    isRetryBusy: data.isReloading,
    onRetry: data.reload,
    edits: form.edits,
    removedSecrets: form.removedSecrets,
    failure: form.failure,
    tests: tests.states,
    hasChanges: hasStepChanges,
    isBusy: form.isSaving || isContinuing,
    isPicking: pickedSteps.includes(step),
    mainLabel: getMainLabel({ hasChanges: hasStepChanges, isTestFailed }),
    onEdit: session.onEdit,
    onSetSecretRemoval: session.onSetSecretRemoval,
    onTest: session.onTest,
    onMain: () => void onMain(),
    onBack: () => goTo(getPreviousStep(step)),
    onSkip() {
      form.discard(names)
      // A result that is still shown after an edit belongs to typed values that were never saved.
      if (hasStepChanges) tests.clearForSetting(names[0]!)
      goTo(getNextStep(step))
    },
    onGoToStep: goTo,
  }
}
