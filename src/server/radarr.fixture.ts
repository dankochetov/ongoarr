export const RADARR_ACCESS = {
  radarrUrl: 'http://radarr:7878',
  radarrApiKey: 'invented-radarr-key',
  radarrRootFolder: '',
  radarrQualityProfile: '',
}

export type SentRadarrRequest = { url: string; method: string | undefined; body: unknown }

/** No test calls Radarr. This function stands in for the network and answers each endpoint with the given value. */
export function createAnsweringRadarrFetch(answers: Record<string, unknown>) {
  const requests: SentRadarrRequest[] = []
  const fetchAnswer = async (_service: string, url: string | URL, init: RequestInit) => {
    requests.push({ url: String(url), method: init.method, body: init.body ? JSON.parse(String(init.body)) : null })
    await Promise.resolve()
    const endpoint = new URL(url).pathname.replace('/api/v3/', '')
    return new Response(JSON.stringify(answers[`${init.method} ${endpoint}`] ?? null))
  }
  return { requests, fetchAnswer }
}
