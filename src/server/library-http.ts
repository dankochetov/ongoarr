import { OwnerError } from './errors'
import { fetchWithDeadline, parseJsonAnswer } from './http'
import type { ImportCheckAnswer } from './import'
import type { LibraryOption } from './library-settings'
import { createReuseStore } from './reuse-store'
import { askUntil, systemClock } from './time'
import type { Clock } from './time'

const CALL_DEADLINE_SECONDS = 300
const IMAGE_DEADLINE_SECONDS = 60

/** Sonarr and Radarr keep the images of an item under the same file names. */
export type LibraryImageKind = 'poster' | 'backdrop'

export const IMAGE_FILE_NAMES: Record<LibraryImageKind, string> = { poster: 'poster-250.jpg', backdrop: 'fanart.jpg' }

const LARGE_POSTER_FILE_NAME = 'poster-500.jpg'

const COMMAND_WAIT = { pauseSeconds: 3, limitSeconds: 30 * 60 }

export type LibraryName = 'Sonarr' | 'Radarr'

/** The library, its base address, the name of the variable of that address and the API key. */
export type LibraryAccess = { name: LibraryName; url: string; urlVariable: string; apiKey: string }

export type QueryParameters = Record<string, string | number | readonly (string | number)[] | null | undefined>

/** A parameter without a value is omitted, and a list parameter repeats its key. */
export function buildLibraryUrl(baseUrl: string, endpoint: string, parameters: QueryParameters = {}): string {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(parameters)) {
    if (value === null || value === undefined) continue
    for (const item of typeof value === 'object' ? value : [value]) query.append(key, String(item))
  }
  const queryText = query.toString()
  return `${baseUrl}/api/v3/${endpoint}${queryText === '' ? '' : `?${queryText}`}`
}

/**
 * The method is stated on every call, and no default of the HTTP client is relied on.
 * Only a missing body means no body. An empty list and the number 0 are bodies.
 */
export function getLibraryMethod(body: unknown, method: string | undefined): string {
  return method ?? (body === undefined || body === null ? 'GET' : 'POST')
}

/** A library answers some calls with an empty body. That gives no value and is no error. */
export function parseLibraryBody(text: string, endpoint: string, library: Pick<LibraryAccess, 'name' | 'urlVariable'>) {
  return text === '' ? null : parseJsonAnswer(library.name, library.urlVariable, endpoint, text)
}

/** The endpoint is named without its parameters. */
export function toLibraryError(libraryName: LibraryName, status: number, endpoint: string, body: Uint8Array) {
  const bodyText = new TextDecoder().decode(body.subarray(0, 500))
  return new OwnerError(`${libraryName} answered ${status} to ${endpoint}: ${bodyText}`)
}

/** Sonarr and Radarr join the subtitle languages of a file with '/', such as 'English/Russian'. */
export function parseSubtitleLanguages(subtitles: string | null | undefined): string[] {
  return (subtitles ?? '').split('/').map((language) => language.trim()).filter((language) => language !== '')
}

/** A library answers the check request of one file with a list of one entry. */
export function getImportCheckAnswer(libraryName: LibraryName, body: unknown, path: string): ImportCheckAnswer {
  const answer: unknown = Array.isArray(body) ? body[0] : undefined
  if (answer === undefined || answer === null) {
    const advice = `Check the ${libraryName} log, then retry the job.`
    throw new OwnerError(`${libraryName} gave no answer to the import check of ${path}. ${advice}`)
  }
  return answer as ImportCheckAnswer
}

/** A command in the form that Sonarr and Radarr return. */
export type LibraryCommand = { id: number; status: string; message?: string | null }

function hasEnded(command: LibraryCommand): boolean {
  return !['queued', 'started'].includes(command.status)
}

/** Gives the command in the state in which the library ended it. Every status other than 'completed' is an end too. */
export async function waitForCommand(
  libraryName: LibraryName,
  getCommand: () => Promise<LibraryCommand>,
  clock: Clock,
): Promise<LibraryCommand> {
  const command = await askUntil(getCommand, hasEnded, COMMAND_WAIT, clock)
  if (!hasEnded(command)) throw new OwnerError(`The ${libraryName} import did not finish within 30 minutes.`)
  return command
}

type CallOptions = { parameters?: QueryParameters; body?: unknown; method?: string }

/**
 * The calls that Sonarr and Radarr share. The API key travels only in a request header, so no address in a log line
 * or in an error text holds it.
 */
export function createLibraryCalls(library: LibraryAccess, fetchAnswer: typeof fetchWithDeadline = fetchWithDeadline) {
  // The lifetime 0 keeps no answer. Only reads with the same address at the same time share one request.
  const reuseRead = createReuseStore<unknown>(0)

  function call(endpoint: string, options: CallOptions = {}): Promise<unknown> {
    const url = buildLibraryUrl(library.url, endpoint, options.parameters)
    const send = () => sendCall(url, endpoint, options)
    return getLibraryMethod(options.body, options.method) === 'GET' ? reuseRead(url, Date.now(), send) : send()
  }

  async function sendCall(url: string, endpoint: string, options: CallOptions): Promise<unknown> {
    const hasBody = options.body !== undefined && options.body !== null
    const response = await fetchAnswer(
      library.name,
      url,
      {
        method: getLibraryMethod(options.body, options.method),
        headers: { 'X-Api-Key': library.apiKey, 'Content-Type': 'application/json' },
        body: hasBody ? JSON.stringify(options.body) : undefined,
      },
      CALL_DEADLINE_SECONDS,
    )
    if (!response.ok) throw toLibraryError(library.name, response.status, endpoint, await response.bytes())
    return parseLibraryBody(await response.text(), endpoint, library)
  }

  async function getImage(endpoint: string): Promise<Uint8Array<ArrayBuffer> | null> {
    try {
      const url = buildLibraryUrl(library.url, endpoint)
      const init = { method: 'GET', headers: { 'X-Api-Key': library.apiKey } }
      const response = await fetchWithDeadline(library.name, url, init, IMAGE_DEADLINE_SECONDS)
      return response.ok ? new Uint8Array(await response.arrayBuffer()) : null
    } catch {
      return null
    }
  }

  return {
    call,

    async getRootFolders(): Promise<LibraryOption[]> {
      const folders = ((await call('rootfolder')) ?? []) as { id: number; path: string }[]
      return folders.map(({ id, path }) => ({ id, name: path }))
    },

    async getQualityProfiles(): Promise<LibraryOption[]> {
      const profiles = ((await call('qualityprofile')) ?? []) as LibraryOption[]
      return profiles.map(({ id, name }) => ({ id, name }))
    },

    /** The recycle bin path of the media management settings. With an empty path, the library deletes a replaced file. */
    async getRecycleBin(): Promise<string> {
      const settings = (await call('config/mediamanagement')) as { recycleBin?: string | null }
      return settings.recycleBin ?? ''
    },

    /** Starts a command and waits until the library ended it. */
    async runCommand(command: { name: string }): Promise<LibraryCommand> {
      const { id } = (await call('command', { body: command })) as LibraryCommand
      return waitForCommand(library.name, async () => (await call(`command/${id}`)) as LibraryCommand, systemClock)
    },

    /** The bytes of an image, or nothing when the library has no such image or does not answer. */
    getImage,

    /** The poster in the width of 500 pixels, or the poster that the page uses when the library has no larger one. */
    async getLargePoster(itemId: number): Promise<Uint8Array<ArrayBuffer> | null> {
      return (await getImage(`mediacover/${itemId}/${LARGE_POSTER_FILE_NAME}`)) ?? getImage(`mediacover/${itemId}/${IMAGE_FILE_NAMES.poster}`)
    },
  }
}
