import { fetchWithDeadline } from './http'

const LATEST_RELEASE_URL = 'https://api.github.com/repos/dankochetov/ongoarr/releases/latest'
const DEADLINE_SECONDS = 10
const FIRST_CHECK_DELAY_MILLISECONDS = 30_000
const CHECK_INTERVAL_MILLISECONDS = 24 * 60 * 60 * 1000
const RETRY_INTERVAL_MILLISECONDS = 60 * 60 * 1000

/** The tag has the form v0.1.3. The url is the page of the release on GitHub. */
export type LatestRelease = { tag: string; url: string }

/** A release with a higher version than the running one. The version has no v prefix. */
export type NewerRelease = { version: string; url: string }

/** Throws when the release cannot be read. */
export type FetchLatestRelease = () => Promise<LatestRelease>

type Version = [major: number, minor: number, patch: number]

/** Accepts the forms 0.1.3 and v0.1.3. Any other text, a pre-release tag included, has no version. */
export function parseVersion(text: string): Version | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(text)
  return match === null ? null : [Number(match[1]), Number(match[2]), Number(match[3])]
}

export function isNewerVersion(candidate: string, running: string): boolean {
  const candidateParts = parseVersion(candidate)
  const runningParts = parseVersion(running)
  if (candidateParts === null || runningParts === null) return false
  for (let index = 0; index < 3; index += 1) {
    if (candidateParts[index]! !== runningParts[index]!) return candidateParts[index]! > runningParts[index]!
  }
  return false
}

/** The link goes to the page, so only an https address of github.com is accepted. */
function isGitHubAddress(text: string): boolean {
  try {
    const address = new URL(text)
    return address.protocol === 'https:' && address.hostname === 'github.com'
  } catch {
    return false
  }
}

export function readLatestRelease(text: string): LatestRelease {
  const body: unknown = JSON.parse(text)
  const { tag_name: tag, html_url: url } = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>
  if (typeof tag !== 'string' || typeof url !== 'string' || !isGitHubAddress(url)) {
    throw new Error('The answer of GitHub has no usable tag_name and html_url.')
  }
  return { tag, url }
}

/** Sends no data about the installation: the request has no version and no identifier. */
export async function fetchLatestRelease(): Promise<LatestRelease> {
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'ongoarr' }
  const response = await fetchWithDeadline('GitHub', LATEST_RELEASE_URL, { headers }, DEADLINE_SECONDS)
  if (!response.ok) throw new Error(`GitHub answered ${response.status}.`)
  return readLatestRelease(await response.text())
}

type ReleaseCheckParts = {
  runningVersion: string
  /** Read at each check and each answer, so that a change of the setting needs no restart. */
  isOn: () => boolean
  fetchLatest?: FetchLatestRelease
}

/**
 * Keeps the newest known release in memory. A failed check changes nothing and reports nothing, because missing
 * release information is no problem for the owner.
 */
export function createReleaseCheck({ runningVersion, isOn, fetchLatest = fetchLatestRelease }: ReleaseCheckParts) {
  let newerRelease: NewerRelease | null = null
  let running: Promise<boolean> | null = null
  let isStarted = false

  /** Returns whether the request worked. */
  async function read(): Promise<boolean> {
    try {
      const { tag, url } = await fetchLatest()
      newerRelease = isNewerVersion(tag, runningVersion) ? { version: tag.replace(/^v/, ''), url } : null
      return true
    } catch {
      // The last known result stays.
      return false
    }
  }

  /** Asks GitHub when the check is on, and returns whether the request worked. Calls that overlap share one request. */
  function check(): Promise<boolean> {
    if (!isOn()) return Promise.resolve(true)
    running ??= read().finally(() => {
      running = null
    })
    return running
  }

  function scheduleNext(delay: number) {
    setTimeout(async () => {
      const didWork = await check()
      scheduleNext(didWork ? CHECK_INTERVAL_MILLISECONDS : RETRY_INTERVAL_MILLISECONDS)
    }, delay)
  }

  return {
    check,
    getNewerRelease: (): NewerRelease | null => (isOn() ? newerRelease : null),
    /** Starts the only timer: the first check follows after a short delay, the next ones after one day each. After a failed check the next one follows after one hour. */
    start() {
      if (isStarted) return
      isStarted = true
      scheduleNext(FIRST_CHECK_DELAY_MILLISECONDS)
    },
  }
}

export type ReleaseCheck = ReturnType<typeof createReleaseCheck>
