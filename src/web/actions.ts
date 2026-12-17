import type { CheckResult, Job } from './api'
import type { ToastContent } from './components/Toast'
import { getRetryToastText } from './failed-jobs'
import { getSeriesTitle } from './formats'
import { sendRequest } from './request-errors'
import type { RequestResponse } from './request-errors'

type ActionEffects = {
  /** Gets the keys of every running action after each change. */
  onBusyChange: (busyKeys: ReadonlySet<string>) => void
  onError: (errorText: string) => void
  /** Runs after every request that was sent, with success and with failure. */
  onEnd: () => void
}

/**
 * Every action of the page. 'check' is the check of one source, 'checkNow' is the check of one followed series,
 * 'priority' saves the priority of a source, 'nyaaPriority' and 'nyaaToggle' change the nyaa source of a series,
 * 'retry' runs a failed job again, 'monitor' changes the monitored seasons of a series, and 'dismiss' dismisses a
 * candidate. A series and a movie can have the same id, so the following of a movie has its own action names.
 */
export type ActionName =
  | 'pause'
  | 'priority'
  | 'nyaaPriority'
  | 'nyaaToggle'
  | 'move'
  | 'remove'
  | 'follow'
  | 'unfollow'
  | 'followMovie'
  | 'unfollowMovie'
  | 'check'
  | 'checkNow'
  | 'retry'
  | 'monitor'
  | 'dismiss'

/** The key of one action on one target in the set of the running actions. */
export function getBusyKey(action: ActionName, targetId: number): string {
  return `${action}:${targetId}`
}

export function findRetryBusyJobId(jobs: readonly Pick<Job, 'id'>[], busyKeys: ReadonlySet<string>): number | null {
  return jobs.find((job) => busyKeys.has(getBusyKey('retry', job.id)))?.id ?? null
}

/** The one way in which the page runs an action. A busy state belongs to one action on one target. */
export function createActionRunner(effects: ActionEffects) {
  const busyKeys = new Set<string>()
  const setBusy = (key: string, isBusy: boolean) => {
    if (isBusy) busyKeys.add(key)
    else busyKeys.delete(key)
    effects.onBusyChange(new Set(busyKeys))
  }

  return {
    /**
     * Sends the request of an action and returns whether the service accepted it. The answer of an accepted
     * request goes to onAnswer. A busy action sends nothing.
     */
    async run<Answer>(
      action: ActionName,
      targetId: number,
      send: () => Promise<RequestResponse<Answer>>,
      onAnswer?: (answer: Answer) => void,
    ): Promise<boolean> {
      const key = getBusyKey(action, targetId)
      if (busyKeys.has(key)) return false
      setBusy(key, true)
      const result = await sendRequest(send)
      if ('answer' in result) onAnswer?.(result.answer)
      setBusy(key, false)
      if ('errorText' in result) effects.onError(result.errorText)
      effects.onEnd()
      return 'answer' in result
    },
  }
}

function addJobSentence(message: string, results: readonly CheckResult[]): string {
  return results.some((result) => result.outcome === 'startedJob') ? `${message} A download started.` : message
}

/** The toast of a retry that the service accepted. */
export function buildRetryToast(job: Pick<Job, 'failedStep'>): ToastContent {
  return { message: getRetryToastText(job), tone: 'neutral', icon: 'refresh' }
}

/** The toast of 'Check this source now', built from the result of the check. */
export function buildSourceCheckToast(result: CheckResult): ToastContent {
  if (result.outcome === 'failed') return { message: `The check failed. ${result.error}`, tone: 'bad', icon: 'alert' }
  return { message: addJobSentence('Checked the source.', [result]), tone: 'good', icon: 'check' }
}

/** The toast of 'Check now', built from one result for each checked source. A failed check is never a success. */
export function buildCheckNowToast(seriesTitle: string | null, results: readonly CheckResult[]): ToastContent {
  const title = getSeriesTitle(seriesTitle)
  const failedCount = results.filter((result) => result.outcome === 'failed').length
  if (failedCount > 0) {
    const message = `${title}: ${failedCount} of ${results.length} checks failed.`
    return { message: addJobSentence(message, results), tone: 'bad', icon: 'alert' }
  }
  const message = `${title}: checked ${results.length === 1 ? '1 source' : `${results.length} sources`}.`
  return { message: addJobSentence(message, results), tone: 'good', icon: 'check' }
}
