import { SETTINGS, TEST_TARGETS } from '../shared/settings'
import type { TestTarget } from '../shared/settings'
import type { ConnectionTestResult } from './api'
import type { RequestResult } from './request-errors'

/** The state of the test of one service. A service that was not tested, or whose result was dropped, has no state. */
export type TestState = { kind: 'running' } | { kind: 'done'; isPassed: boolean | null; message: string }

export type TestStates = Partial<Record<TestTarget, TestState>>

export function getTestedService(name: string): TestTarget | null {
  const group = SETTINGS.find((setting) => setting.name === name)?.group
  return TEST_TARGETS.find((target) => target === group) ?? null
}

export function toDoneState(result: RequestResult<ConnectionTestResult>): TestState {
  if ('answer' in result) return { kind: 'done', isPassed: result.answer.isPassed, message: result.answer.message }
  return { kind: 'done', isPassed: false, message: result.errorText }
}

export type TestSummary = { outcome: 'running' | 'passed' | 'failed' | 'off'; text: string }

/** The text next to a test button. The word at the start says the outcome without the color. */
export function summarizeTest(state: TestState | undefined): TestSummary | null {
  if (state === undefined) return null
  if (state.kind === 'running') return { outcome: 'running', text: 'Testing.' }
  if (state.isPassed === null) return { outcome: 'off', text: `Not tested. ${state.message}` }
  return state.isPassed ? { outcome: 'passed', text: `Passed. ${state.message}` } : { outcome: 'failed', text: `Failed. ${state.message}` }
}

export function isAnyTestRunning(states: TestStates): boolean {
  return Object.values(states).some((state) => state.kind === 'running')
}
