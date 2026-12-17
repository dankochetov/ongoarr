import { useEffect, useState } from 'react'
import type { TestTarget } from '../shared/settings'
import { useSettingsData } from './use-settings-data'
import { answerCloseQuestion, getCloseStep } from './settings-close'
import type { CloseAnswer, CloseQuestion } from './settings-close'
import { buildSettingsRequest, changesLibraryAccess } from './settings-form'
import { useConnectionTests } from './use-connection-tests'
import { useSettingsForm } from './use-settings-form'
import { useSettingsOptions } from './use-settings-options'

/**
 * The form, the answer, the lists and the tests that 'Settings' and the setup share. The answer shows only while its
 * modal is open or leaves, so the two modals never draw the same fields (and the same ids) at the same time.
 * onSaved runs after a good save, so that the page can read the state again.
 */
export function useSettingsSession(isOpen: boolean, onSaved: () => void) {
  const data = useSettingsData(isOpen)
  const { options, reload: reloadOptions } = useSettingsOptions(isOpen)
  const tests = useConnectionTests(isOpen)
  const form = useSettingsForm(data.answer, isOpen, () => {
    const showTests = tests.startSave()
    return ({ tests: results, ...settings }, request) => {
      data.replaceAnswer(settings)
      onSaved()
      showTests(results)
      if (changesLibraryAccess(request)) void reloadOptions()
    }
  })
  const [hasContent, setHasContent] = useState(false)
  useEffect(() => {
    if (isOpen) setHasContent(true)
  }, [isOpen])
  const getRequest = () => (data.answer === null ? null : buildSettingsRequest(data.answer, form.edits, form.removedSecrets))

  return {
    data,
    options,
    reloadOptions,
    tests,
    form,
    answer: isOpen || hasContent ? data.answer : null,
    /** The texts and the results go when the exit of the modal has ended, so the content does not change while it fades. */
    clear() {
      form.reset()
      tests.clear()
      setHasContent(false)
    },
    onEdit(name: string, text: string) {
      form.edit(name, text)
      tests.clearForSetting(name)
    },
    onSetSecretRemoval(name: string, isRemoved: boolean) {
      form.setSecretRemoval(name, isRemoved)
      tests.clearForSetting(name)
    },
    onTest(service: TestTarget) {
      const request = getRequest()
      if (request === null) return
      const isDone = tests.test(service, request)
      // A test message that arrives clears the last sending error on the server.
      if (service === 'notifications') void isDone.then(data.reload)
    },
    onTestAll() {
      const request = getRequest()
      if (request !== null) tests.testAll(request)
    },
  }
}

/**
 * A close with unsaved texts asks 'Close without saving?' first, and a reload or a closed tab asks the browser to
 * confirm. onClose closes the modal. clear runs when the exit has ended.
 */
export function useCloseQuestion(hasChanges: boolean, onClose: () => void, clear: () => void) {
  const [question, setQuestion] = useState<CloseQuestion>(null)

  useEffect(() => {
    if (!hasChanges) return
    const askBrowser = (event: BeforeUnloadEvent) => event.preventDefault()
    addEventListener('beforeunload', askBrowser)
    return () => removeEventListener('beforeunload', askBrowser)
  }, [hasChanges])

  return {
    onRequestClose(isClosedByBrowser: boolean) {
      const step = getCloseStep({ hasChanges, isClosedByBrowser, question })
      if (step === 'ask') setQuestion('asking')
      if (step === 'close') {
        if (isClosedByBrowser) {
          // The browser has closed the dialog without an exit, so no end follows.
          setQuestion((current) => answerCloseQuestion(current, 'keepEditing'))
          clear()
        }
        onClose()
      }
    },
    onExitEnd: clear,
    closeQuestion: {
      isOpen: question === 'asking',
      onAnswer: (answer: CloseAnswer) => setQuestion((current) => answerCloseQuestion(current, answer)),
      /** The question has left the screen, so the focus is back in the modal and the answer can run. */
      onEnd() {
        if (question === null) return
        setQuestion(null)
        if (question === 'close') onClose()
      },
    },
  }
}

/** Everything that 'Settings' needs. */
export function useSettingsScreen(isOpen: boolean, onClose: () => void, onSaved: () => void) {
  const session = useSettingsSession(isOpen, onSaved)
  const { data, form, tests } = session
  const close = useCloseQuestion(form.hasChanges, onClose, session.clear)
  return {
    isOpen,
    ...close,
    answer: session.answer,
    options: session.options,
    errorText: data.errorText,
    isRetryBusy: data.isReloading,
    onRetry: data.reload,
    edits: form.edits,
    removedSecrets: form.removedSecrets,
    failure: form.failure,
    hasChanges: form.hasChanges,
    isSaving: form.isSaving,
    isSaved: form.isSaved,
    tests: tests.states,
    onEdit: session.onEdit,
    onSetSecretRemoval: session.onSetSecretRemoval,
    onSave: () => void form.save(),
    onTest: session.onTest,
    onTestAll: session.onTestAll,
  }
}
