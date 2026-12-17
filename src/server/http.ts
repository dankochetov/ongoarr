import { OwnerError } from './errors'

export function toCallError(service: string, error: unknown, deadlineSeconds: number): OwnerError {
  if (error instanceof DOMException && error.name === 'TimeoutError') {
    return new OwnerError(
      `${service} did not answer within ${deadlineSeconds} seconds. Check that ${service} is running, then try again.`,
    )
  }
  const reason = error instanceof Error ? error.message : String(error)
  return new OwnerError(
    `${service} cannot be reached (${reason}). Check that ${service} is running and that its address is correct.`,
  )
}

export function parseJsonAnswer(service: string, addressVariable: string, endpoint: string, text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    throw new OwnerError(
      `${service} answered to ${endpoint} with a text that is no JSON. Check ${addressVariable} in 'Settings'. It must be the address of ${service}.`,
    )
  }
}

/**
 * The deadline covers the whole request, the body included, so the returned response is already read into memory.
 * A response with an error status is returned like every other response, and the caller writes its error text.
 * A caller that passes its own signal shares one deadline between several requests.
 */
export async function fetchWithDeadline(
  service: string,
  url: string | URL,
  init: RequestInit,
  deadlineSeconds: number,
): Promise<Response> {
  let response: Response
  let body: Uint8Array
  try {
    response = await fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(deadlineSeconds * 1000) })
    body = await response.bytes()
  } catch (error) {
    throw toCallError(service, error, deadlineSeconds)
  }
  return new Response(body, { status: response.status, headers: response.headers })
}
