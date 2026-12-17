/** The body of an error answer. The typed client does not know the error answers, so their body is read as plain text. */
function parseErrorBody(bodyText: string): { error?: string; setting?: string } {
  try {
    const body: unknown = JSON.parse(bodyText)
    if (typeof body !== 'object' || body === null) return {}
    const error = 'error' in body && typeof body.error === 'string' && body.error ? body.error : undefined
    const setting = 'setting' in body && typeof body.setting === 'string' ? body.setting : undefined
    return { error, setting }
  } catch {
    // A proxy or a stopped service answers without JSON.
    return {}
  }
}

const getStatusText = (status: number) => `The service answered with status ${status}.`

export function getRequestErrorText(answer: { status: number; bodyText: string } | null): string {
  if (answer === null) return 'The service did not answer. Check that Ongoarr is running, then try again.'
  return parseErrorBody(answer.bodyText).error ?? getStatusText(answer.status)
}

export function getRequestErrorSetting(bodyText: string): string | null {
  return parseErrorBody(bodyText).setting ?? null
}

/** The response of a call of the typed client. Every route answers a success with the status 200. */
export type RequestResponse<Answer> = { status: number; json: () => Promise<Answer>; text: () => Promise<string> }

/**
 * The answer of a request, or the error text of a request that failed. An error of a request about settings also
 * names the setting that the service refused.
 */
export type RequestResult<Answer> = { answer: Answer } | { errorText: string; setting?: string }

export async function sendRequest<Answer>(
  send: () => Promise<RequestResponse<Answer>>,
): Promise<RequestResult<Answer>> {
  try {
    const response = await send()
    if (response.status === 200) return { answer: await response.json() }
    const bodyText = await response.text()
    const { error, setting } = parseErrorBody(bodyText)
    const errorText = error ?? getStatusText(response.status)
    return setting === undefined ? { errorText } : { errorText, setting }
  } catch {
    return { errorText: getRequestErrorText(null) }
  }
}
