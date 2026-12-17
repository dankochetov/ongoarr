/** The question 'Close without saving?': open ('asking'), or on its way out with the answer that closed it. */
export type CloseQuestion = 'asking' | 'keepEditing' | 'close' | null

export type CloseAnswer = 'keepEditing' | 'close'

type CloseRequest = { hasChanges: boolean; isClosedByBrowser: boolean; question: CloseQuestion }

/** With isClosedByBrowser the dialog is already closed, so nothing can keep 'Settings' open. */
export function getCloseStep({ hasChanges, isClosedByBrowser, question }: CloseRequest): 'close' | 'ask' | 'wait' {
  if (isClosedByBrowser) return 'close'
  if (question !== null) return 'wait'
  return hasChanges ? 'ask' : 'close'
}

/** The question closes after its first answer, so a second answer changes nothing. */
export function answerCloseQuestion(question: CloseQuestion, answer: CloseAnswer): CloseQuestion {
  return question === 'asking' ? answer : question
}
