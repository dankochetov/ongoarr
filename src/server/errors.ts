import { HTTPException } from 'hono/http-exception'
import { removeSecrets } from './secrets'

/** Carries a message that is written for the owner. Every other error counts as unexpected. */
export class OwnerError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 = 400,
  ) {
    super(message)
    this.name = 'OwnerError'
  }
}

/** A refusal of one setting. The page shows the message at the field of that setting. */
export class SettingError extends OwnerError {
  constructor(
    message: string,
    readonly setting: string,
  ) {
    super(message)
  }
}

export function getErrorText(error: unknown, secrets: readonly string[]): string {
  const text = error instanceof OwnerError ? error.message : `Unexpected error: ${String(error)}`
  return removeSecrets(text, secrets)
}

export type ErrorAnswer = { status: 400 | 404 | 500; body: { error: string; setting?: string } }

export function toErrorAnswer(error: unknown, secrets: readonly string[]): ErrorAnswer {
  // Hono's JSON validator throws this exception for a body that it cannot parse.
  if (error instanceof HTTPException && error.status === 400) {
    return { status: 400, body: { error: 'The request body is not valid JSON. Send a JSON object.' } }
  }
  const status = error instanceof OwnerError ? error.status : 500
  const body = { error: getErrorText(error, secrets) }
  return { status, body: error instanceof SettingError ? { ...body, setting: error.setting } : body }
}

/** The same error with the texts of the request removed from its message. It drops the stack and the cause. */
export function hideSecrets(error: unknown, secrets: readonly string[]): Error {
  if (error instanceof SettingError) return new SettingError(removeSecrets(error.message, secrets), removeSecrets(error.setting, secrets))
  if (error instanceof OwnerError) return new OwnerError(removeSecrets(error.message, secrets), error.status)
  return new Error(removeSecrets(String(error), secrets))
}

/** Every call is rejected with the error, so that no request leaves the service. Only for a client whose methods all return a promise. */
export function createRefusingClient<Client extends object>(error: OwnerError): Client {
  return new Proxy({} as Client, {
    // A property that is no method must read as missing, so that the client is not taken for a promise.
    get: (_target, property) => (typeof property === 'string' && property !== 'then' ? () => Promise.reject(error) : undefined),
  })
}
