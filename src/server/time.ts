export function now(): Date {
  return new Date()
}

/** Every stored time is UTC with seconds and '+00:00'. With one form, two stored times compare as texts. */
export function toStoredTime(time: Date): string {
  return `${time.toISOString().slice(0, 19)}+00:00`
}

/** A sequence gets its clock as an argument, so a test runs the sequence without real time. */
export type Clock = {
  /** The current time in milliseconds. */
  getTime: () => number
  wait: (milliseconds: number) => Promise<void>
}

export const systemClock: Clock = {
  getTime: () => now().getTime(),
  wait: (milliseconds) => Bun.sleep(milliseconds),
}

/** Asks again after each pause until the answer is final or the time limit has passed. It asks at least one time. */
export async function askUntil<Answer>(
  ask: () => Promise<Answer>,
  isFinal: (answer: Answer) => boolean,
  { pauseSeconds, limitSeconds }: { pauseSeconds: number; limitSeconds: number },
  clock: Clock,
): Promise<Answer> {
  const deadline = clock.getTime() + limitSeconds * 1000
  for (;;) {
    const answer = await ask()
    if (isFinal(answer) || clock.getTime() > deadline) return answer
    await clock.wait(pauseSeconds * 1000)
  }
}
