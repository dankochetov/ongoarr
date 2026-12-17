import { useEffect, useRef, useState } from 'react'
import { askForWaitingPreview, createWaitingPreview, getQuestionEnd, getWaitStatus } from './mapper-state'
import type { DiscardAnswer, DiscardQuestion, MapperState, WaitingPreview } from './mapper-state'

type DiscardQuestionCalls = {
  loadPreview: (state: MapperState) => void
  close: () => void
  changeSeries: () => void
}

/**
 * Owns the question 'Discard the mapping?' and a new preview that waits for its answer, for example of a dropped
 * file. The mapper screen asks before a close or a change of the series of a mapper with unsaved work, and this
 * hook asks before a new preview takes the place of such a mapper. The answer runs when the question has left the
 * screen.
 */
export function useDiscardQuestion(mapper: MapperState | null, calls: DiscardQuestionCalls) {
  const [question, setQuestion] = useState<DiscardQuestion | null>(null)
  const [waitingPreview, setWaitingPreview] = useState<WaitingPreview | null>(null)
  // A dropped file is read after later renders, so its preview reads the newest mapper here.
  const newestMapper = useRef(mapper)
  useEffect(() => {
    newestMapper.current = mapper
  })

  function openPreviewOrAsk(state: MapperState) {
    const next = createWaitingPreview(newestMapper.current, state)
    setWaitingPreview(next)
    if (next === null) calls.loadPreview(state)
  }

  // A question whose mapper is gone closes, and nothing runs at its end. It counts as answered, so a mapper that
  // opens during its exit does not show it again.
  if (mapper === null && question?.answer === null) setQuestion({ ...question, answer: 'keepEditing' })
  const status = getWaitStatus(waitingPreview, mapper)
  const asked = askForWaitingPreview(question, status)
  if (asked !== question) setQuestion(asked)
  useEffect(() => {
    // The mapper under the preview is gone. The rule runs again, because another mapper can be open by now.
    // A question that closes returns the focus to the control that had it, so the preview opens after that.
    if (status === 'ready' && question === null && waitingPreview !== null) openPreviewOrAsk(waitingPreview.state)
  })

  return {
    openPreviewOrAsk,
    discardQuestion: question,
    onAskToDiscard: (cause: 'close' | 'changeSeries') => setQuestion({ cause, answer: null }),
    // The question is closing after the first answer, so a second answer changes nothing.
    onAnswerQuestion: (answer: DiscardAnswer) =>
      setQuestion((current) => (current?.answer === null ? { ...current, answer } : current)),
    onQuestionEnd() {
      if (question === null) return
      setQuestion(null)
      const end = getQuestionEnd(question, status)
      if (end === 'loadPreview' || end === 'dropPreview') setWaitingPreview(null)
      if (end === 'loadPreview' && waitingPreview !== null) calls.loadPreview(waitingPreview.state)
      if (end === 'close') calls.close()
      if (end === 'changeSeries') calls.changeSeries()
    },
  }
}
