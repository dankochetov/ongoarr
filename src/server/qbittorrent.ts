import { getDownloadFiles } from '../shared/selection'
import type { Config } from './config'
import { OwnerError } from './errors'
import { getFileKinds } from './file-kinds'
import { fetchWithDeadline, parseJsonAnswer } from './http'
import type { Log } from './log'
import type { OriginContent, TorrentOrigin } from './preview'
import { askUntil, systemClock, toStoredTime } from './time'
import type { Clock } from './time'
import { parseTorrent } from './torrent'

const LOGIN_DEADLINE_SECONDS = 30
const CALL_DEADLINE_SECONDS = 60
const CATEGORY = 'ongoarr'
const FILE_LIST_WAIT = { pauseSeconds: 2, limitSeconds: 90 }
const ADDED_FILE_LIST_WAIT = { pauseSeconds: 2, limitSeconds: 60 }
const REMOVAL_WAIT = { pauseSeconds: 1, limitSeconds: 30 }

/** qBittorrent 5.2 answers a good login with the status 204 and no body. Older versions answer 'Ok.'. */
export function isLoginAccepted(status: number, body: string): boolean {
  return status >= 200 && status < 300 && ['', 'Ok.'].includes(body.trim())
}

/**
 * The cookie names of the qBittorrent versions in use are not known, so every cookie of the login answer
 * is sent back.
 */
export async function callWithSession(
  cookie: string,
  send: (cookie: string) => Promise<Response>,
  logIn: () => Promise<Response>,
): Promise<{ response: Response; cookie: string }> {
  const response = await send(cookie)
  if (response.status !== 403) return { response, cookie }
  const loginAnswer = await logIn()
  if (!isLoginAccepted(loginAnswer.status, await loginAnswer.text())) {
    throw new OwnerError("qBittorrent rejected the login. Check QBIT_USERNAME and QBIT_PASSWORD in 'Settings'.")
  }
  const newCookie = loginAnswer.headers
    .getSetCookie()
    .map((value) => value.split(';')[0]!.trim())
    .join('; ')
  return { response: await send(newCookie), cookie: newCookie }
}

/** qBittorrent answers a wrong user name or password with the status 200 and the text 'Fails.'. */
export function checkLoginAnswer(status: number, body: string) {
  if (isLoginAccepted(status, body)) return
  if (status >= 200 && status < 300) throw new OwnerError("qBittorrent rejected the login. Check QBIT_USERNAME and QBIT_PASSWORD in 'Settings'.")
  throw toQbittorrentError(status, 'auth/login', body)
}

function toQbittorrentError(status: number, endpoint: string, body: string): OwnerError {
  const text = body.slice(0, 500).trim()
  const quotedText = text === '' ? '' : ` with the text "${text}"`
  return new OwnerError(`qBittorrent answered ${status} to ${endpoint}${quotedText}. Check the qBittorrent log.`)
}

type QbittorrentFile = {
  name: string
  size: number
  /** The position of the file in the torrent. An older version of qBittorrent omits the field. */
  index?: number | null
  /** The priority 0 means that qBittorrent does not download the file. */
  priority: number
  /** From 0 to 1. */
  progress: number
}

/**
 * The file list call has three results that stay apart. No value: qBittorrent does not know the torrent.
 * An empty list: a magnet link that waits for its metadata. A list: a torrent with files.
 */
export function parseFileList(status: number, body: string): QbittorrentFile[] | null {
  if (status === 404 || status === 409) return null
  if (status < 200 || status >= 300) throw toQbittorrentError(status, 'torrents/files', body)
  return parseJsonAnswer('qBittorrent', 'QBIT_URL', 'torrents/files', body) as QbittorrentFile[]
}

/** An older version of qBittorrent can omit a field. */
type QbittorrentEntry = {
  hash: string
  name: string
  category?: string | null
  progress: number
  size: number
  state: string
  /** The time when the torrent was added, in seconds since 1970. */
  added_on?: number | null
  num_seeds?: number | null
  save_path?: string | null
  tracker?: string | null
}

export type ListedTorrent = {
  infoHash: string
  name: string
  /** An empty text for a torrent without a category. */
  category: string
  /** From 0 to 1. */
  progress: number
  size: number
  state: string
  addedAt: string | null
  seedCount: number | null
  savePath: string
  /** The host name of the tracker, or an empty text when the tracker value is no link. */
  tracker: string
}

export function toListedTorrent(entry: QbittorrentEntry): ListedTorrent {
  const tracker = entry.tracker ?? ''
  return {
    infoHash: entry.hash,
    name: entry.name,
    category: entry.category ?? '',
    progress: entry.progress,
    size: entry.size,
    state: entry.state,
    addedAt: typeof entry.added_on === 'number' ? toStoredTime(new Date(entry.added_on * 1000)) : null,
    seedCount: entry.num_seeds ?? null,
    savePath: entry.save_path ?? '',
    tracker: URL.canParse(tracker) ? new URL(tracker).hostname : '',
  }
}

/** The fields of the one remove call of the client. No value of this type tells qBittorrent to delete the files. */
type Removal = { hashes: string; deleteFiles: 'false' }

type MagnetPlan = { kind: 'readEntry' } | { kind: 'fetchMetadata'; removal: Removal }

/**
 * What the preview of a magnet link does, from the file list that qBittorrent reports for the info hash of the link.
 * Only an entry that the preview adds itself is removed again. Without this guard the preview would remove
 * a torrent that the owner already has.
 */
export function getMagnetPlan(infoHash: string, files: readonly QbittorrentFile[] | null): MagnetPlan {
  // An empty list is an entry that waits for its metadata. Only no value means that qBittorrent has no entry.
  if (files !== null) return { kind: 'readEntry' }
  return { kind: 'fetchMetadata', removal: { hashes: infoHash, deleteFiles: 'false' } }
}

type AddPlan =
  | { kind: 'useEntry' }
  /** The removal takes an entry without files away before the add. */
  | { kind: 'addTorrent'; torrentBytes: Uint8Array; removal: Removal | null }

/**
 * What the start of a download does with the file list that qBittorrent reports for the info hash.
 * An entry without files is what a magnet link left. It holds no data, and qBittorrent cannot learn the files
 * of a torrent that it already has, so the .torrent file replaces that entry.
 */
export function getAddPlan(
  infoHash: string,
  files: readonly QbittorrentFile[] | null,
  torrentBytes: Uint8Array | null,
): AddPlan {
  if (hasFiles(files)) return { kind: 'useEntry' }
  if (torrentBytes === null) {
    throw new OwnerError('qBittorrent has no file list for this torrent. Preview it again.')
  }
  const removal: Removal | null = files === null ? null : { hashes: infoHash, deleteFiles: 'false' }
  return { kind: 'addTorrent', torrentBytes, removal }
}

/**
 * The positions of the files whose priority the start of a download changes. A file that is not wanted and
 * has data keeps its priority, so a download from a torrent that qBittorrent already has changes nothing on disk.
 * A file that another downloading job of the torrent needs keeps its priority too, also without data.
 */
export function getPriorityChanges(
  files: readonly QbittorrentFile[],
  wantedNames: ReadonlySet<string>,
  namesOfOtherJobs: ReadonlySet<string>,
): { positionsToEnable: number[]; positionsToDisable: number[] } {
  const listed = files.map((file, place) => ({ ...file, position: file.index ?? place }))
  const getPositions = (isChanged: (file: QbittorrentFile) => boolean) =>
    listed.filter(isChanged).map((file) => file.position)
  const isNeeded = (file: QbittorrentFile) => wantedNames.has(file.name) || namesOfOtherJobs.has(file.name)
  return {
    positionsToEnable: getPositions((file) => wantedNames.has(file.name) && file.priority === 0),
    positionsToDisable: getPositions((file) => !isNeeded(file) && file.priority !== 0 && file.progress === 0),
  }
}

export function hasToStartTorrent(files: readonly QbittorrentFile[], wantedNames: ReadonlySet<string>): boolean {
  return files.some((file) => wantedNames.has(file.name) && file.progress < 1)
}

type Calls = Clock & {
  getCategories: () => Promise<Record<string, unknown>>
  createCategory: (name: string, savePath: string) => Promise<void>
  getEntry: (infoHash: string) => Promise<Pick<QbittorrentEntry, 'name'> | null>
  getFiles: (infoHash: string) => Promise<QbittorrentFile[] | null>
  /** The comment that qBittorrent reports for a torrent, or an empty text. */
  getComment: (infoHash: string) => Promise<string>
  addMagnetLink: (url: string) => Promise<void>
  /** Adds the .torrent file as a stopped torrent. */
  addTorrent: (torrentBytes: Uint8Array) => Promise<void>
  /** Gives the bytes of the .torrent file of a torrent whose metadata qBittorrent has. */
  exportTorrent: (infoHash: string) => Promise<Uint8Array>
  removeEntry: (removal: Removal) => Promise<void>
  setFilePriority: (infoHash: string, positions: readonly number[], priority: 0 | 1) => Promise<void>
  startTorrent: (infoHash: string) => Promise<void>
  writeLogLine: (line: string) => void
}

/** A repeat changes nothing, so the loop can run this step again after a pass that failed. */
export async function createMissingCategory(calls: Pick<Calls, 'getCategories' | 'createCategory'>): Promise<void> {
  if (!Object.hasOwn(await calls.getCategories(), CATEGORY)) await calls.createCategory(CATEGORY, '')
}

const MISSING_FILE_LIST_TEXT = `qBittorrent did not receive the file list of this magnet link within ${FILE_LIST_WAIT.limitSeconds} seconds. A release with few seeds can need longer. Try again, or use the topic link or the .torrent file.`

/**
 * Turns a magnet link into the bytes of its .torrent file. Only a BitTorrent client can do this, so qBittorrent
 * fetches the metadata from the swarm. The entry is removed afterwards, also after an error, so that qBittorrent
 * holds nothing of a preview.
 */
async function getMagnetTorrent(url: string, infoHash: string, removal: Removal, calls: Calls): Promise<Uint8Array> {
  try {
    // qBittorrent can have the entry also after a failed add call, for example when its answer came too late.
    await calls.addMagnetLink(url)
    if (!hasFiles(await askUntil(() => calls.getFiles(infoHash), hasFiles, FILE_LIST_WAIT, calls))) {
      throw new OwnerError(MISSING_FILE_LIST_TEXT)
    }
    return await calls.exportTorrent(infoHash)
  } finally {
    await calls.removeEntry(removal)
    // qBittorrent removes an entry in the background, and it refuses to add the same hash until that is done.
    await askUntil(() => calls.getEntry(infoHash), (entry) => entry === null, REMOVAL_WAIT, calls)
  }
}

function isWaitingForMetadata(files: readonly QbittorrentFile[] | null): boolean {
  return files !== null && files.length === 0
}

function hasFiles<File>(files: readonly File[] | null): files is readonly File[] {
  return files !== null && files.length > 0
}

/**
 * A magnet link gives the bytes of its .torrent file. When qBittorrent already has the torrent of the link,
 * the torrent is read from that entry, like a torrent in qBittorrent. An entry that waits for its metadata
 * belongs to the owner or to another preview. The preview waits for the file list of that entry, and it adds
 * and removes nothing.
 */
export async function getMagnetOrEntryTorrent(
  origin: Extract<TorrentOrigin, { kind: 'magnet' | 'qbittorrent' }>,
  calls: Calls,
): Promise<OriginContent> {
  const { infoHash } = origin
  let files = await calls.getFiles(infoHash)
  if (origin.kind === 'magnet') {
    const plan = getMagnetPlan(infoHash, files)
    if (plan.kind === 'fetchMetadata') {
      const torrentBytes = await getMagnetTorrent(origin.url, infoHash, plan.removal, calls)
      return { torrent: parseTorrent(torrentBytes), torrentBytes, downloadUrl: null, qbittorrentComment: '' }
    }
  }
  if (isWaitingForMetadata(files)) {
    const isFinal = (answer: QbittorrentFile[] | null) => !isWaitingForMetadata(answer)
    files = await askUntil(() => calls.getFiles(infoHash), isFinal, FILE_LIST_WAIT, calls)
    if (isWaitingForMetadata(files)) throw new OwnerError(MISSING_FILE_LIST_TEXT)
  }
  const entry = await calls.getEntry(infoHash)
  if (entry === null || files === null) throw new OwnerError('qBittorrent no longer has this torrent.')
  const torrent = { infoHash, name: entry.name, comment: '', files: files.map(({ name, size }) => ({ name, size })) }
  return { torrent, torrentBytes: null, downloadUrl: null, qbittorrentComment: await calls.getComment(infoHash) }
}

export type Download = {
  infoHash: string
  /** The bytes of the .torrent file, or nothing for a torrent that the server read from its entry in qBittorrent. */
  torrentBytes: Uint8Array | null
  /** The names of the selected video files. */
  selectedNames: readonly string[]
  /** The names of the video files of the jobs that download from this torrent at this moment. */
  downloadingFileNames: readonly string[]
  /** The title and the alternate titles of the series. The sidecar files of a video depend on them. */
  seriesTitles: readonly string[]
}

/**
 * Starts the download of the selected video files, of their sidecar files and of every shared file.
 * The torrent is added only when qBittorrent has no entry with files for it, and no step removes data.
 */
export async function startWantedFiles(download: Download, calls: Calls): Promise<void> {
  const { infoHash, selectedNames } = download
  let files: readonly QbittorrentFile[] | null = await calls.getFiles(infoHash)
  const plan = getAddPlan(infoHash, files, download.torrentBytes)
  if (plan.kind === 'addTorrent') {
    if (plan.removal !== null) {
      calls.writeLogLine(`Replacing the entry for ${infoHash}, which has no file list.`)
      await calls.removeEntry(plan.removal)
      // qBittorrent removes an entry in the background, and it refuses to add the same hash until that is done.
      const entry = await askUntil(() => calls.getEntry(infoHash), (answer) => answer === null, REMOVAL_WAIT, calls)
      if (entry !== null) {
        throw new OwnerError('qBittorrent still holds the old entry of this torrent. Try again in a minute.')
      }
    }
    await calls.addTorrent(plan.torrentBytes)
    files = await askUntil(() => calls.getFiles(infoHash), hasFiles, ADDED_FILE_LIST_WAIT, calls)
  }
  if (!hasFiles(files)) throw new OwnerError('qBittorrent did not add the torrent. Check the qBittorrent log.')

  const listedNames = new Set(files.map((file) => file.name))
  const unknownNames = selectedNames.filter((name) => !listedNames.has(name))
  if (unknownNames.length > 0) {
    throw new OwnerError(`qBittorrent does not list these files: ${unknownNames.join(', ')}.`)
  }
  const fileKinds = getFileKinds(files, download.seriesTitles)
  const getNamesToDownload = (videoNames: readonly string[]) =>
    new Set(getDownloadFiles(fileKinds, new Set(videoNames)).map((file) => file.name))
  const wantedNames = getNamesToDownload(selectedNames)
  const namesOfOtherJobs = getNamesToDownload(download.downloadingFileNames)
  const { positionsToEnable, positionsToDisable } = getPriorityChanges(files, wantedNames, namesOfOtherJobs)
  if (positionsToEnable.length > 0) await calls.setFilePriority(infoHash, positionsToEnable, 1)
  if (positionsToDisable.length > 0) await calls.setFilePriority(infoHash, positionsToDisable, 0)
  if (hasToStartTorrent(files, wantedNames)) await calls.startTorrent(infoHash)
}

/**
 * Calls with the same key that overlap in time share one run and its result. A second preview of one torrent
 * sends no second add this way, and the removal after the first preview takes no entry from the second one.
 */
export function createSharedRuns<Value>() {
  const runs = new Map<string, Promise<Value>>()
  return (key: string, start: () => Promise<Value>): Promise<Value> => {
    const sharedRun = runs.get(key) ?? start().finally(() => runs.delete(key))
    runs.set(key, sharedRun)
    return sharedRun
  }
}

export type QbittorrentClient = ReturnType<typeof createQbittorrentClient>

/**
 * One client with one session serves the whole process. The password travels only in the login request,
 * and the cookies of the session live only in this object.
 */
export function createQbittorrentClient(
  config: Pick<Config, 'qbittorrentUrl' | 'qbittorrentUsername' | 'qbittorrentPassword'>,
  log: Pick<Log, 'info'>,
) {
  let cookie = ''

  function logIn(): Promise<Response> {
    const body = new URLSearchParams({ username: config.qbittorrentUsername, password: config.qbittorrentPassword })
    const url = `${config.qbittorrentUrl}/api/v2/auth/login`
    return fetchWithDeadline('qBittorrent', url, { method: 'POST', body }, LOGIN_DEADLINE_SECONDS)
  }

  /** With the bytes of a .torrent file the call is a multipart form that holds the file. */
  async function send(
    method: 'GET' | 'POST',
    endpoint: string,
    values: Record<string, string>,
    torrentBytes?: Uint8Array,
  ): Promise<Response> {
    const form = new URLSearchParams(values)
    const query = method === 'GET' && form.size > 0 ? `?${form}` : ''
    let body: URLSearchParams | FormData | undefined = method === 'POST' ? form : undefined
    if (torrentBytes !== undefined) {
      body = new FormData()
      for (const [key, value] of form) body.set(key, value)
      body.set('torrents', new Blob([torrentBytes], { type: 'application/x-bittorrent' }), 'upload.torrent')
    }
    const sendWithCookie = (sessionCookie: string) =>
      fetchWithDeadline(
        'qBittorrent',
        `${config.qbittorrentUrl}/api/v2/${endpoint}${query}`,
        { method, headers: sessionCookie === '' ? undefined : { Cookie: sessionCookie }, body },
        CALL_DEADLINE_SECONDS,
      )
    const result = await callWithSession(cookie, sendWithCookie, logIn)
    cookie = result.cookie
    return result.response
  }

  async function call(
    method: 'GET' | 'POST',
    endpoint: string,
    values: Record<string, string>,
    torrentBytes?: Uint8Array,
  ): Promise<Response> {
    const response = await send(method, endpoint, values, torrentBytes)
    if (!response.ok) throw toQbittorrentError(response.status, endpoint, await response.text())
    return response
  }

  async function getJson(endpoint: string, values: Record<string, string>): Promise<unknown> {
    return parseJsonAnswer('qBittorrent', 'QBIT_URL', endpoint, await (await call('GET', endpoint, values)).text())
  }

  const calls: Calls = {
    async getCategories() {
      return (await getJson('torrents/categories', {})) as Record<string, unknown>
    },
    async createCategory(name, savePath) {
      await call('POST', 'torrents/createCategory', { category: name, savePath })
    },
    async getEntry(infoHash) {
      return ((await getJson('torrents/info', { hashes: infoHash })) as QbittorrentEntry[])[0] ?? null
    },
    async getFiles(infoHash) {
      const response = await send('GET', 'torrents/files', { hash: infoHash })
      return parseFileList(response.status, await response.text())
    },
    async getComment(infoHash) {
      return ((await getJson('torrents/properties', { hash: infoHash })) as { comment?: string | null }).comment || ''
    },
    async addMagnetLink(url) {
      const fields = { category: CATEGORY, contentLayout: 'Original', urls: url, stopCondition: 'MetadataReceived' }
      await call('POST', 'torrents/add', fields)
    },
    async addTorrent(torrentBytes) {
      // qBittorrent 5 reads the field 'stopped', and older versions read the field 'paused'.
      const fields = { category: CATEGORY, contentLayout: 'Original', stopped: 'true', paused: 'true' }
      await call('POST', 'torrents/add', fields, torrentBytes)
    },
    async exportTorrent(infoHash) {
      return (await call('GET', 'torrents/export', { hash: infoHash })).bytes()
    },
    async removeEntry(removal) {
      await call('POST', 'torrents/delete', removal)
    },
    async setFilePriority(infoHash, positions, priority) {
      await call('POST', 'torrents/filePrio', { hash: infoHash, id: positions.join('|'), priority: String(priority) })
    },
    async startTorrent(infoHash) {
      const response = await send('POST', 'torrents/start', { hashes: infoHash })
      // qBittorrent 4 has no start call. It answers 404 and starts a torrent through its resume call.
      if (response.status === 404) await call('POST', 'torrents/resume', { hashes: infoHash })
      else if (!response.ok) throw toQbittorrentError(response.status, 'torrents/start', await response.text())
    },
    writeLogLine: log.info,
    ...systemClock,
  }

  const shareRun = createSharedRuns<OriginContent>()

  return {
    /** Logs in with the user name and the password. A call with a session cookie cannot prove them. */
    async checkLogin(): Promise<void> {
      const answer = await logIn()
      checkLoginAnswer(answer.status, await answer.text())
    },

    /** Every torrent of qBittorrent in every category. */
    async getTorrents(): Promise<ListedTorrent[]> {
      return ((await getJson('torrents/info', {})) as QbittorrentEntry[]).map(toListedTorrent)
    },

    async getTorrent(infoHash: string): Promise<ListedTorrent | null> {
      const entry = ((await getJson('torrents/info', { hashes: infoHash })) as QbittorrentEntry[])[0]
      return entry === undefined ? null : toListedTorrent(entry)
    },

    createMissingCategory: () => createMissingCategory(calls),

    /** The progress, from 0 to 1, of each of these torrents that qBittorrent has, by info hash. It takes one call. */
    async getProgress(infoHashes: readonly string[]): Promise<Map<string, number>> {
      const entries = (await getJson('torrents/info', { hashes: infoHashes.join('|') })) as QbittorrentEntry[]
      return new Map(entries.map((entry) => [entry.hash, entry.progress]))
    },

    startWantedFiles: (download: Download) => startWantedFiles(download, calls),

    startTorrent: (infoHash: string) => calls.startTorrent(infoHash),

    getMagnetOrEntryTorrent: (origin: Parameters<typeof getMagnetOrEntryTorrent>[0]) =>
      shareRun(origin.infoHash, () => getMagnetOrEntryTorrent(origin, calls)),
  }
}
