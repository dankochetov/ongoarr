import { removeSecrets } from './secrets'
import { now, toStoredTime } from './time'

export type LogLevel = 'INFO' | 'WARNING' | 'ERROR'

function formatTrace(error: unknown): string {
  if (!(error instanceof Error)) return String(error)
  const trace = error.stack || String(error)
  // Drizzle reports a failed statement with the SQLite error as the cause, and the stack does not name a cause.
  return error.cause === undefined ? trace : `${trace}\nCaused by: ${formatTrace(error.cause)}`
}

export function formatLogLine(
  time: Date,
  level: LogLevel,
  message: string,
  secrets: readonly string[],
  error?: unknown,
): string {
  const trace = error === undefined ? '' : `\n${formatTrace(error)}`
  return removeSecrets(`${toStoredTime(time)} ${level} ${message}${trace}`, secrets)
}

export type Log = ReturnType<typeof createLog>

export function createLog(secrets: readonly string[]) {
  const write = (level: LogLevel, message: string, error?: unknown) =>
    console.error(formatLogLine(now(), level, message, secrets, error))
  return {
    info: (message: string) => write('INFO', message),
    warning: (message: string) => write('WARNING', message),
    error: (message: string, error?: unknown) => write('ERROR', message, error),
  }
}
