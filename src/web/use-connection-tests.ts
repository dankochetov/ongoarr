import { useEffect, useRef, useState } from 'react'
import { TESTED_SERVICES, TEST_TARGETS } from '../shared/settings'
import type { TestTarget } from '../shared/settings'
import { sendTestNotificationsRequest, sendTestSettingsRequest } from './api'
import type { ConnectionTestResult, TestSettingsRequest } from './api'
import { getTestedService, toDoneState } from './connection-tests'
import type { TestStates } from './connection-tests'

type Generations = Record<TestTarget, number>

/**
 * Each service has a number that rises when its test starts, when a field of its group changes and when a save brings
 * a result. A result that arrives with an older number belongs to older values, so it is dropped.
 */
export function useConnectionTests(isOpen: boolean) {
  const [states, setStates] = useState<TestStates>({})
  const generations = useRef<Generations>(Object.fromEntries(TEST_TARGETS.map((target) => [target, 0])) as Generations)

  // A result that arrives after the close or before the next open belongs to a form that is gone.
  useEffect(() => {
    for (const target of TEST_TARGETS) generations.current[target] += 1
    if (isOpen) setStates({})
  }, [isOpen])

  async function test(service: TestTarget, request: Omit<TestSettingsRequest, 'service'>) {
    generations.current[service] += 1
    const generation = generations.current[service]
    setStates((current) => ({ ...current, [service]: { kind: 'running' } }))
    const result = service === 'notifications' ? await sendTestNotificationsRequest(request) : await sendTestSettingsRequest({ ...request, service })
    if (generations.current[service] !== generation) return
    setStates((current) => ({ ...current, [service]: toDoneState(result) }))
  }

  return {
    states,
    test,
    /** Drops every shown result. The owner calls it when the exit of 'Settings' has ended. */
    clear: () => setStates({}),
    // The test of the notifications sends a message, so 'Test all' leaves it out.
    testAll: (request: Omit<TestSettingsRequest, 'service'>) => TESTED_SERVICES.forEach((service) => void test(service, request)),

    /** Drops the result of the service that owns the setting, because the field no longer matches the tested values. */
    clearForSetting(name: string) {
      const service = getTestedService(name)
      if (service === null) return
      generations.current[service] += 1
      setStates(({ [service]: _dropped, ...others }) => others)
    },

    /**
     * Call it when a save starts. The function that it gives takes the test results of the save answer. A result shows only
     * when nothing else touched the test of its service while the save ran.
     */
    startSave(): (results: ConnectionTestResult[]) => void {
      const started = { ...generations.current }
      return (results) => {
        const fresh = results.filter(({ service }) => generations.current[service] === started[service])
        for (const { service } of fresh) generations.current[service] += 1
        setStates((current) => ({
          ...current,
          ...Object.fromEntries(fresh.map((result) => [result.service, toDoneState({ answer: result })])),
        }))
      }
    },
  }
}
