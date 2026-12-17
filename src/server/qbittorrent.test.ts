import { expect, test } from 'bun:test'
import { OwnerError } from './errors'
import {
  callWithSession,
  checkLoginAnswer,
  createMissingCategory,
  createSharedRuns,
  getAddPlan,
  getMagnetPlan,
  getMagnetOrEntryTorrent,
  getPriorityChanges,
  hasToStartTorrent,
  isLoginAccepted,
  parseFileList,
  startWantedFiles,
  toListedTorrent,
} from './qbittorrent'

const INFO_HASH = '6df940d4d7a9b2ee26f994fb5a2ada787be46b5c'
const MAGNET_LINK = `magnet:?xt=urn:btih:${INFO_HASH}&dn=Moonlit+Harbor+S01`
const TOPIC_URL = 'https://exampletracker.org/forum/viewtopic.php?t=640001'
const REJECTED_LOGIN_TEXT = "qBittorrent rejected the login. Check QBIT_USERNAME and QBIT_PASSWORD in 'Settings'."

test.each([
  [200, 'Ok.'],
  [200, 'Ok.\n'],
  [200, ''],
  // qBittorrent 5.2 answers a good login without a body.
  [204, ''],
])('a login answer with the status %p and the body %p is accepted', (status, body) => {
  expect(isLoginAccepted(status, body)).toBe(true)
})

test.each([
  [200, 'Fails.'],
  [403, ''],
  [403, 'Ok.'],
  [401, 'Unauthorized'],
  [500, ''],
])('a login answer with the status %p and the body %p is rejected', (status, body) => {
  expect(isLoginAccepted(status, body)).toBe(false)
})

const SESSION_COOKIE = 'SID=invented-session; QBT_SID_8081=invented-second-session'

/**
 * No test calls qBittorrent. This function stands in for one call of the Web API. Like qBittorrent, it answers 403
 * unless the call carries every cookie of the login answer.
 */
function sendToStandIn(cookie: string): Promise<Response> {
  const isLoggedIn = cookie === SESSION_COOKIE
  return Promise.resolve(new Response(isLoggedIn ? '[]' : 'Forbidden', { status: isLoggedIn ? 200 : 403 }))
}

/** Stands in for the login call of qBittorrent. The names of the two cookies are invented. */
function logInToStandIn(): Promise<Response> {
  const headers = new Headers()
  headers.append('Set-Cookie', 'SID=invented-session; HttpOnly; SameSite=Strict; path=/')
  headers.append('Set-Cookie', 'QBT_SID_8081=invented-second-session; HttpOnly; path=/')
  return Promise.resolve(new Response('Ok.', { headers }))
}

function failTheCase(): Promise<never> {
  return Promise.reject(new Error('The case does not expect this call.'))
}

test('after a 403 answer the client logs in and repeats the call with every cookie of the login answer', async () => {
  const { response, cookie } = await callWithSession('', sendToStandIn, logInToStandIn)

  expect(response.status).toBe(200)
  expect(await response.text()).toBe('[]')
  expect(cookie).toBe(SESSION_COOKIE)
})

test('a call that qBittorrent accepts needs no login', async () => {
  const { response, cookie } = await callWithSession(SESSION_COOKIE, sendToStandIn, failTheCase)

  expect(response.status).toBe(200)
  expect(cookie).toBe(SESSION_COOKIE)
})

test('a session that ended is replaced by a new login', async () => {
  const { response, cookie } = await callWithSession('SID=ended-session', sendToStandIn, logInToStandIn)

  expect(response.status).toBe(200)
  expect(cookie).toBe(SESSION_COOKIE)
})

test('a call that gets 403 again after the login is repeated only one time', async () => {
  const sendForbidden = () => Promise.resolve(new Response('Forbidden', { status: 403 }))

  const { response } = await callWithSession('', sendForbidden, logInToStandIn)

  expect(response.status).toBe(403)
})

test.each([
  ['a wrong password in an older version', new Response('Fails.')],
  ['a status 403 with an empty body', new Response('', { status: 403 })],
  ['a status 401', new Response('Unauthorized', { status: 401 })],
])('%s is a rejected login, and the message names the two variables', async (_description, loginAnswer) => {
  const error = await callWithSession('', sendToStandIn, () => Promise.resolve(loginAnswer)).catch(
    (reason: unknown) => reason,
  )

  expect(error).toBeInstanceOf(OwnerError)
  expect((error as OwnerError).message).toBe(REJECTED_LOGIN_TEXT)
})

const FIRST_FILE = { name: 'Moonlit Harbor S01/Moonlit Harbor - 01.mkv', size: 734003200 }
const SECOND_FILE = { name: 'Moonlit Harbor S01/Moonlit Harbor - 02.mkv', size: 734003201 }

/** The files in the form in which qBittorrent reports a new torrent: each file is wanted and has no data. */
function createNewTorrentFiles(...files: { name: string; size: number }[]) {
  return files.map((file) => ({ ...file, priority: 1, progress: 0 }))
}

test('status 404 or 409 on the file list means that qBittorrent does not know the torrent', () => {
  expect(parseFileList(404, 'Not Found')).toBeNull()
  expect(parseFileList(409, 'Conflict')).toBeNull()
})

test('an empty file list stays an empty list, and it is not the same as no value', () => {
  expect(parseFileList(200, '[]')).toEqual([])
})

test('a file list with files gives the files', () => {
  const body = JSON.stringify([
    { index: 0, name: FIRST_FILE.name, size: FIRST_FILE.size, progress: 0, priority: 1 },
    { index: 1, name: SECOND_FILE.name, size: SECOND_FILE.size, progress: 0.5, priority: 0 },
  ])

  expect(parseFileList(200, body)).toMatchObject([FIRST_FILE, SECOND_FILE])
})

test('every other error status on the file list is an error for the owner', () => {
  expect(() => parseFileList(500, 'The database is locked\n')).toThrow(
    new OwnerError(
      'qBittorrent answered 500 to torrents/files with the text "The database is locked". Check the qBittorrent log.',
    ),
  )
  expect(() => parseFileList(403, '')).toThrow(
    new OwnerError('qBittorrent answered 403 to torrents/files. Check the qBittorrent log.'),
  )
})

test.each([
  [200, 'Ok.'],
  [204, ''],
])('the login check accepts the status %p with the body %p', (status, body) => {
  expect(() => checkLoginAnswer(status, body)).not.toThrow()
})

test('the login check rejects the answer Fails. of a wrong user name or password', () => {
  expect(() => checkLoginAnswer(200, 'Fails.')).toThrow(new OwnerError(REJECTED_LOGIN_TEXT))
})

test('the login check names the status of an answer that is no login', () => {
  expect(() => checkLoginAnswer(404, 'Not Found')).toThrow(
    new OwnerError('qBittorrent answered 404 to auth/login with the text "Not Found". Check the qBittorrent log.'),
  )
  expect(() => checkLoginAnswer(403, '')).toThrow(new OwnerError('qBittorrent answered 403 to auth/login. Check the qBittorrent log.'))
})

test('an answer that is no JSON is an error for the owner that names the address variable', () => {
  expect(() => parseFileList(200, '<html><body>Another service</body></html>')).toThrow(
    new OwnerError(
      "qBittorrent answered to torrents/files with a text that is no JSON. Check QBIT_URL in 'Settings'. It must be the address of qBittorrent.",
    ),
  )
})

test('an entry of the torrent list has the fields of the answer of qBittorrent', () => {
  const entry = {
    hash: INFO_HASH,
    name: 'Moonlit Harbor S01 1080p',
    category: 'ongoarr',
    progress: 0.42,
    size: 4325462000,
    state: 'downloading',
    // 2026-10-12T08:00:00Z in seconds.
    added_on: 1791792000,
    num_seeds: 12,
    save_path: '/downloads/ongoarr',
    tracker: 'https://bt.exampletracker.org:2710/ann?uk=invented',
    num_leechs: 3,
  }

  expect(toListedTorrent(entry)).toEqual({
    infoHash: INFO_HASH,
    name: 'Moonlit Harbor S01 1080p',
    category: 'ongoarr',
    progress: 0.42,
    size: 4325462000,
    state: 'downloading',
    addedAt: '2026-10-12T08:00:00+00:00',
    seedCount: 12,
    savePath: '/downloads/ongoarr',
    tracker: 'bt.exampletracker.org',
  })
})

test('a missing category and a tracker value that is no link become empty texts', () => {
  const entry = { hash: INFO_HASH, name: 'Moonlit Harbor', progress: 1, size: 42, state: 'stalledUP' }

  expect(toListedTorrent(entry)).toEqual({
    infoHash: INFO_HASH,
    name: 'Moonlit Harbor',
    category: '',
    progress: 1,
    size: 42,
    state: 'stalledUP',
    addedAt: null,
    seedCount: null,
    savePath: '',
    tracker: '',
  })
  expect(toListedTorrent({ ...entry, category: null, tracker: '' })).toMatchObject({ category: '', tracker: '' })
  expect(toListedTorrent({ ...entry, tracker: '** [DHT] **' }).tracker).toBe('')
  expect(toListedTorrent({ ...entry, tracker: 'udp://tracker.example:1337/announce' }).tracker).toBe('tracker.example')
})

test('a magnet link that qBittorrent does not know is fetched through an entry that the preview removes again', () => {
  expect(getMagnetPlan(INFO_HASH, null)).toEqual({
    kind: 'fetchMetadata',
    // A removal of an entry always keeps its files.
    removal: { hashes: INFO_HASH, deleteFiles: 'false' },
  })
})

test('the plan for a magnet link whose torrent qBittorrent already has reads the entry and holds no removal', () => {
  expect(getMagnetPlan(INFO_HASH, createNewTorrentFiles(FIRST_FILE))).toEqual({ kind: 'readEntry' })
})

test('an entry that waits for its metadata is an existing entry too, and the plan holds no removal', () => {
  expect(getMagnetPlan(INFO_HASH, [])).toEqual({ kind: 'readEntry' })
})

type Calls = Parameters<typeof getMagnetOrEntryTorrent>[1]

/**
 * No test calls qBittorrent. These functions stand in for its calls and answer with the values of the case.
 * A call that the case does not give is an unexpected error, so an add or a removal that must not happen fails
 * the case. The clock is a counter that each pause moves forward, so no case waits.
 */
function createCalls(givenCalls: Partial<Calls>): Calls {
  let time = 0
  return {
    getCategories: failTheCase,
    createCategory: failTheCase,
    getEntry: failTheCase,
    getFiles: failTheCase,
    getComment: failTheCase,
    addMagnetLink: failTheCase,
    addTorrent: failTheCase,
    exportTorrent: failTheCase,
    removeEntry: failTheCase,
    setFilePriority: failTheCase,
    startTorrent: failTheCase,
    writeLogLine: failTheCase,
    getTime: () => time,
    wait: (milliseconds) => {
      time += milliseconds
      return Promise.resolve()
    },
    ...givenCalls,
  }
}

/** Answers each call with the next value of the list, and every later call with the last value. */
function answerInTurn<Value>(values: readonly Value[]): () => Promise<Value> {
  let callCount = 0
  return () => {
    const value = values[Math.min(callCount, values.length - 1)]!
    callCount += 1
    return Promise.resolve(value)
  }
}

const MAGNET_ORIGIN = { kind: 'magnet', url: MAGNET_LINK, infoHash: INFO_HASH } as const
const ENTRY_ORIGIN = { kind: 'qbittorrent', infoHash: INFO_HASH } as const

test('the preview of a magnet link that qBittorrent already has reads the entry and removes nothing', async () => {
  const calls = createCalls({
    getFiles: () => Promise.resolve(createNewTorrentFiles(FIRST_FILE, SECOND_FILE)),
    getEntry: () => Promise.resolve({ name: 'Moonlit Harbor S01' }),
    getComment: () => Promise.resolve(TOPIC_URL),
  })

  const found = await getMagnetOrEntryTorrent(MAGNET_ORIGIN, calls)

  expect(found).toEqual({
    torrent: { infoHash: INFO_HASH, name: 'Moonlit Harbor S01', comment: '', files: [FIRST_FILE, SECOND_FILE] },
    torrentBytes: null,
    downloadUrl: null,
    qbittorrentComment: TOPIC_URL,
  })
})

const MISSING_FILE_LIST_TEXT =
  'qBittorrent did not receive the file list of this magnet link within 90 seconds. A release with few seeds can need longer. Try again, or use the topic link or the .torrent file.'

test.each([
  ['a magnet link', MAGNET_ORIGIN],
  ['a torrent in qBittorrent', ENTRY_ORIGIN],
])('the preview of %s whose entry waits for its metadata waits for the file list', async (_description, origin) => {
  // The preview did not add this entry, so the case gives no add call and no remove call.
  const calls = createCalls({
    getFiles: answerInTurn([[], [], createNewTorrentFiles(FIRST_FILE, SECOND_FILE)]),
    getEntry: () => Promise.resolve({ name: 'Moonlit Harbor S01' }),
    getComment: () => Promise.resolve(''),
  })

  const found = await getMagnetOrEntryTorrent(origin, calls)

  expect(found).toEqual({
    torrent: { infoHash: INFO_HASH, name: 'Moonlit Harbor S01', comment: '', files: [FIRST_FILE, SECOND_FILE] },
    torrentBytes: null,
    downloadUrl: null,
    qbittorrentComment: '',
  })
})

test('an entry whose file list stays empty for 90 seconds fails with the ways to continue', async () => {
  const calls = createCalls({
    getFiles: () => Promise.resolve([]),
    getEntry: () => Promise.resolve({ name: 'Moonlit Harbor S01' }),
    getComment: () => Promise.resolve(''),
  })

  const error = await getMagnetOrEntryTorrent(MAGNET_ORIGIN, calls).catch((reason: unknown) => reason)

  expect(error).toBeInstanceOf(OwnerError)
  expect((error as OwnerError).message).toBe(MISSING_FILE_LIST_TEXT)
})

test('an entry that goes away during the wait for its file list is gone, and nothing is added for it', async () => {
  const calls = createCalls({ getFiles: answerInTurn([[], [], null]), getEntry: () => Promise.resolve(null) })

  const error = await getMagnetOrEntryTorrent(MAGNET_ORIGIN, calls).catch((reason: unknown) => reason)

  expect(error).toBeInstanceOf(OwnerError)
  expect((error as OwnerError).message).toBe('qBittorrent no longer has this torrent.')
})

/** One byte for each character. */
function toBytes(text: string): Uint8Array {
  return Uint8Array.from(text, (character) => character.charCodeAt(0))
}

const TORRENT_BYTES = toBytes('d4:infod6:lengthi42e4:name18:Moonlit Harbor.mkvee')

test('a magnet link that qBittorrent does not know gives the bytes of its .torrent file', async () => {
  const calls = createCalls({
    // No value before the add, then an entry that waits for its metadata, then the file list.
    getFiles: answerInTurn([null, null, [], [], createNewTorrentFiles({ name: 'Moonlit Harbor.mkv', size: 42 })]),
    addMagnetLink: () => Promise.resolve(),
    exportTorrent: () => Promise.resolve(TORRENT_BYTES),
    removeEntry: () => Promise.resolve(),
    getEntry: () => Promise.resolve(null),
  })

  const found = await getMagnetOrEntryTorrent(MAGNET_ORIGIN, calls)

  expect(found.torrentBytes).toEqual(TORRENT_BYTES)
  expect(found.torrent).toMatchObject({ name: 'Moonlit Harbor.mkv', files: [{ name: 'Moonlit Harbor.mkv', size: 42 }] })
  expect(found).toMatchObject({ downloadUrl: null, qbittorrentComment: '' })
})

test('two previews of one magnet link at the same time share one run, and both get the bytes', async () => {
  // One invented qBittorrent serves both previews. It refuses a second add of the link, and its entry gets
  // the file list at the third question. After the shared run the owner stops qBittorrent.
  let hasEntry = false
  let isRunning = true
  let questionCount = 0
  const stopError = new OwnerError('qBittorrent cannot be reached (Unable to connect).')
  const calls = createCalls({
    getFiles: () => {
      if (!hasEntry) return Promise.resolve(null)
      questionCount += 1
      return Promise.resolve(questionCount < 3 ? [] : createNewTorrentFiles({ name: 'Moonlit Harbor.mkv', size: 42 }))
    },
    addMagnetLink: () => {
      if (!isRunning) return Promise.reject(stopError)
      if (hasEntry) return Promise.reject(new OwnerError('qBittorrent answered 409 to torrents/add.'))
      hasEntry = true
      return Promise.resolve()
    },
    exportTorrent: () => Promise.resolve(TORRENT_BYTES),
    removeEntry: () => {
      hasEntry = false
      return Promise.resolve()
    },
    getEntry: () => Promise.resolve(hasEntry ? { name: MAGNET_LINK } : null),
  })
  const shareRun = createSharedRuns<Awaited<ReturnType<typeof getMagnetOrEntryTorrent>>>()
  const preview = () => shareRun(INFO_HASH, () => getMagnetOrEntryTorrent(MAGNET_ORIGIN, calls))

  const [first, second] = await Promise.all([preview(), preview()])

  expect(first.torrentBytes).toEqual(TORRENT_BYTES)
  expect(second.torrentBytes).toEqual(TORRENT_BYTES)
  expect(hasEntry).toBe(false)

  // A preview after the end of the shared run starts a new run, so it gets the error of the stopped qBittorrent.
  isRunning = false
  expect(await preview().catch((reason: unknown) => reason)).toBe(stopError)
})

test('a magnet link without a file list after 90 seconds fails with the ways to continue', async () => {
  const calls = createCalls({
    getFiles: answerInTurn([null, []]),
    addMagnetLink: () => Promise.resolve(),
    removeEntry: () => Promise.resolve(),
    // qBittorrent removes an entry in the background, so the entry is still there at the first question.
    getEntry: answerInTurn([{ name: MAGNET_LINK }, null]),
  })

  const error = await getMagnetOrEntryTorrent(MAGNET_ORIGIN, calls).catch((reason: unknown) => reason)

  expect(error).toBeInstanceOf(OwnerError)
  expect((error as OwnerError).message).toBe(MISSING_FILE_LIST_TEXT)
})

test('a magnet link that qBittorrent does not accept fails with the error of the add call', async () => {
  const addError = new OwnerError('qBittorrent answered 500 to torrents/add. Check the qBittorrent log.')
  const calls = createCalls({
    getFiles: () => Promise.resolve(null),
    addMagnetLink: () => Promise.reject(addError),
    // qBittorrent accepts the removal of an entry that it does not have, and the entry is gone at the first question.
    removeEntry: () => Promise.resolve(),
    getEntry: () => Promise.resolve(null),
    wait: failTheCase,
  })

  const error = await getMagnetOrEntryTorrent(MAGNET_ORIGIN, calls).catch((reason: unknown) => reason)

  expect(error).toBe(addError)
})

test('a torrent in qBittorrent is read from its entry with the comment that qBittorrent reports', async () => {
  const calls = createCalls({
    getFiles: () => Promise.resolve(createNewTorrentFiles(FIRST_FILE)),
    getEntry: () => Promise.resolve({ name: 'Moonlit Harbor S01' }),
    getComment: () => Promise.resolve(TOPIC_URL),
  })

  const found = await getMagnetOrEntryTorrent(ENTRY_ORIGIN, calls)

  expect(found).toEqual({
    torrent: { infoHash: INFO_HASH, name: 'Moonlit Harbor S01', comment: '', files: [FIRST_FILE] },
    torrentBytes: null,
    downloadUrl: null,
    qbittorrentComment: TOPIC_URL,
  })
})

test.each([
  ['no file list and no entry', null, null],
  ['a file list and no entry', createNewTorrentFiles(FIRST_FILE), null],
  ['an entry and no file list', null, { name: 'Moonlit Harbor S01' }],
])('a torrent with %s is gone from qBittorrent, and nothing is added for it', async (_description, files, entry) => {
  const calls = createCalls({ getFiles: () => Promise.resolve(files), getEntry: () => Promise.resolve(entry) })

  const error = await getMagnetOrEntryTorrent(ENTRY_ORIGIN, calls).catch((reason: unknown) => reason)

  expect(error).toBeInstanceOf(OwnerError)
  expect((error as OwnerError).message).toBe('qBittorrent no longer has this torrent.')
})

const KEPT_BYTES = toBytes('d4:infod4:name18:Moonlit Harbor S01ee')

test.each([
  [
    'no answer for the info hash adds the torrent and removes nothing',
    null,
    { kind: 'addTorrent', torrentBytes: KEPT_BYTES, removal: null },
  ],
  [
    'an empty file list removes the entry and adds the torrent',
    [],
    // A removal of an entry always keeps its files.
    { kind: 'addTorrent', torrentBytes: KEPT_BYTES, removal: { hashes: INFO_HASH, deleteFiles: 'false' } },
  ],
  ['a file list with files uses the entry and adds nothing', createNewTorrentFiles(FIRST_FILE), { kind: 'useEntry' }],
] as const)('%s', (_behavior, files, plan) => {
  expect(getAddPlan(INFO_HASH, files, KEPT_BYTES)).toEqual(plan)
})

test('a torrent that qBittorrent has with files is used also when the service holds no .torrent bytes', () => {
  expect(getAddPlan(INFO_HASH, createNewTorrentFiles(FIRST_FILE), null)).toEqual({ kind: 'useEntry' })
})

test.each([
  ['no answer for the info hash', null],
  ['an empty file list', []],
])('%s without kept .torrent bytes is refused with the advice to preview again', (_description, files) => {
  expect(() => getAddPlan(INFO_HASH, files, null)).toThrow(
    new OwnerError('qBittorrent has no file list for this torrent. Preview it again.'),
  )
})

const WANTED = 'Moonlit Harbor S01/Moonlit Harbor - 01.mkv'
const NOT_WANTED = 'Moonlit Harbor S01/Moonlit Harbor - 02.mkv'

function createFileWithState(name: string, fields: { index?: number; priority: number; progress: number }) {
  return { name, size: 734003200, ...fields }
}

test('a wanted file with the priority 0 gets the priority 1, and another priority of a wanted file stays', () => {
  const files = [
    createFileWithState(WANTED, { index: 0, priority: 0, progress: 0 }),
    createFileWithState('Moonlit Harbor S01/Moonlit Harbor - 03.mkv', { index: 1, priority: 6, progress: 0 }),
    createFileWithState('Moonlit Harbor S01/Moonlit Harbor - 04.mkv', { index: 2, priority: 1, progress: 0.5 }),
  ]

  expect(getPriorityChanges(files, new Set(files.map((file) => file.name)), new Set())).toEqual({
    positionsToEnable: [0],
    positionsToDisable: [],
  })
})

test('a file that is not wanted gets the priority 0 only when it has no data and is not at 0 already', () => {
  const files = [
    createFileWithState(NOT_WANTED, { index: 0, priority: 1, progress: 0 }),
    createFileWithState('Moonlit Harbor S01/Moonlit Harbor - 03.mkv', { index: 1, priority: 1, progress: 0.25 }),
    createFileWithState('Moonlit Harbor S01/Moonlit Harbor - 04.mkv', { index: 2, priority: 7, progress: 1 }),
    createFileWithState('Moonlit Harbor S01/Moonlit Harbor - 05.mkv', { index: 3, priority: 0, progress: 0 }),
  ]

  expect(getPriorityChanges(files, new Set(), new Set())).toEqual({ positionsToEnable: [], positionsToDisable: [0] })
})

test('the position of a file is the index field of qBittorrent, or else its place in the list', () => {
  const withIndex = [
    createFileWithState(NOT_WANTED, { index: 7, priority: 1, progress: 0 }),
    createFileWithState(WANTED, { index: 3, priority: 0, progress: 0 }),
  ]
  const withoutIndex = [
    createFileWithState(NOT_WANTED, { priority: 1, progress: 0 }),
    createFileWithState(WANTED, { priority: 0, progress: 0 }),
  ]

  expect(getPriorityChanges(withIndex, new Set([WANTED]), new Set())).toEqual({
    positionsToEnable: [3],
    positionsToDisable: [7],
  })
  expect(getPriorityChanges(withoutIndex, new Set([WANTED]), new Set())).toEqual({
    positionsToEnable: [1],
    positionsToDisable: [0],
  })
})

test('a file that another downloading job of the torrent needs keeps its priority, also without data', () => {
  const fileOfOtherJob = 'Moonlit Harbor S01/Moonlit Harbor - 03.mkv'
  const files = [
    createFileWithState(WANTED, { index: 0, priority: 0, progress: 0 }),
    createFileWithState(NOT_WANTED, { index: 1, priority: 1, progress: 0 }),
    createFileWithState(fileOfOtherJob, { index: 2, priority: 1, progress: 0 }),
  ]

  expect(getPriorityChanges(files, new Set([WANTED]), new Set([fileOfOtherJob]))).toEqual({
    positionsToEnable: [0],
    positionsToDisable: [1],
  })
})

test('the torrent starts only when a wanted file is incomplete', () => {
  const files = [
    createFileWithState(WANTED, { priority: 1, progress: 1 }),
    createFileWithState(NOT_WANTED, { priority: 0, progress: 0 }),
  ]
  const almostComplete = [createFileWithState(WANTED, { priority: 1, progress: 0.999 })]

  expect(hasToStartTorrent(files, new Set([WANTED]))).toBe(false)
  expect(hasToStartTorrent(almostComplete, new Set([WANTED]))).toBe(true)
  expect(hasToStartTorrent(files, new Set([WANTED, NOT_WANTED]))).toBe(true)
  expect(hasToStartTorrent([], new Set([WANTED]))).toBe(false)
})

const FOLDER = 'Moonlit Harbor S01'
const VIDEO_01 = `${FOLDER}/Moonlit Harbor - 01.mkv`
const VIDEO_02 = `${FOLDER}/Moonlit Harbor - 02.mkv`
/** Two videos with one subtitle file each, a font and an archive of more than 100 MB that belongs to no video. */
const TORRENT_FILES = [
  { name: `${FOLDER}/Extras.zip`, size: 200 * 1024 * 1024 },
  { name: `${FOLDER}/Fonts/Harbor.ttf`, size: 250000 },
  { name: VIDEO_01, size: 734003200 },
  { name: `${FOLDER}/Moonlit Harbor - 01.rus.ass`, size: 40000 },
  { name: VIDEO_02, size: 734003201 },
  { name: `${FOLDER}/Moonlit Harbor - 02.rus.ass`, size: 40001 },
]

type ListedFile = ReturnType<typeof createNewTorrentFiles>[number]

/**
 * No test calls qBittorrent. This object stands in for it with the entry of one torrent. It changes the entry
 * like qBittorrent does: an add gives the entry the files of the .torrent file, and a removal takes the entry away.
 * The entry at the start is the file list of the case, or nothing for a torrent that qBittorrent does not know.
 */
function createInventedQbittorrent(entryFiles: ListedFile[] | null, givenCalls: Partial<Calls> = {}) {
  const state = {
    files: entryFiles,
    isStarted: false,
    logLines: [] as string[],
  }
  const calls = createCalls({
    getFiles: () => Promise.resolve(state.files),
    getEntry: () => Promise.resolve(state.files === null ? null : { name: FOLDER }),
    removeEntry: () => {
      state.files = null
      return Promise.resolve()
    },
    addTorrent: () => {
      state.files = createNewTorrentFiles(...TORRENT_FILES)
      return Promise.resolve()
    },
    setFilePriority: (_infoHash, positions, priority) => {
      state.files = state.files!.map((file, place) => (positions.includes(place) ? { ...file, priority } : file))
      return Promise.resolve()
    },
    startTorrent: () => {
      state.isStarted = true
      return Promise.resolve()
    },
    writeLogLine: (line) => {
      state.logLines.push(line)
    },
    ...givenCalls,
  })
  return { state, calls }
}

function getPriorities(files: ListedFile[] | null): Record<string, number> {
  return Object.fromEntries((files ?? []).map((file) => [file.name.slice(FOLDER.length + 1), file.priority]))
}

const DOWNLOAD = {
  infoHash: INFO_HASH,
  torrentBytes: KEPT_BYTES,
  selectedNames: [VIDEO_01],
  downloadingFileNames: [],
  seriesTitles: ['Moonlit Harbor'],
}

/** The selected video, its subtitle file and the font download. Every other file does not. */
const PRIORITIES_FOR_VIDEO_01 = {
  'Extras.zip': 0,
  'Fonts/Harbor.ttf': 1,
  'Moonlit Harbor - 01.mkv': 1,
  'Moonlit Harbor - 01.rus.ass': 1,
  'Moonlit Harbor - 02.mkv': 0,
  'Moonlit Harbor - 02.rus.ass': 0,
}

test('a torrent that qBittorrent does not know is added, gets its file priorities and starts', async () => {
  const { state, calls } = createInventedQbittorrent(null)

  await startWantedFiles(DOWNLOAD, calls)

  expect(getPriorities(state.files)).toEqual(PRIORITIES_FOR_VIDEO_01)
  expect(state.isStarted).toBe(true)
  expect(state.logLines).toEqual([])
})

test('an entry without a file list is replaced by the torrent, which gets its file priorities and starts', async () => {
  const { state, calls } = createInventedQbittorrent([])

  await startWantedFiles(DOWNLOAD, calls)

  expect(getPriorities(state.files)).toEqual(PRIORITIES_FOR_VIDEO_01)
  expect(state.isStarted).toBe(true)
  expect(state.logLines).toEqual([`Replacing the entry for ${INFO_HASH}, which has no file list.`])
})

test('a torrent that qBittorrent has with files is used: nothing is added, and files with data stay', async () => {
  // The owner downloaded the second video with its subtitle file before, and switched the first video off.
  const entryFiles = createNewTorrentFiles(...TORRENT_FILES).map((file) => {
    if (file.name.includes(' - 02')) return { ...file, progress: 1 }
    return file.name === VIDEO_01 ? { ...file, priority: 0 } : file
  })
  const { state, calls } = createInventedQbittorrent(entryFiles, { addTorrent: failTheCase, removeEntry: failTheCase })

  await startWantedFiles({ ...DOWNLOAD, torrentBytes: null }, calls)

  expect(getPriorities(state.files)).toEqual({
    ...PRIORITIES_FOR_VIDEO_01,
    'Moonlit Harbor - 02.mkv': 1,
    'Moonlit Harbor - 02.rus.ass': 1,
  })
  expect(state.isStarted).toBe(true)
})

test('a second download from one torrent leaves the files of its downloading job switched on', async () => {
  const { state, calls } = createInventedQbittorrent(null)
  await startWantedFiles(DOWNLOAD, calls)

  await startWantedFiles({ ...DOWNLOAD, selectedNames: [VIDEO_02], downloadingFileNames: [VIDEO_01] }, calls)

  // The first video and its subtitle file have no data yet, and the first job still needs them.
  expect(getPriorities(state.files)).toEqual({
    ...PRIORITIES_FOR_VIDEO_01,
    'Moonlit Harbor - 02.mkv': 1,
    'Moonlit Harbor - 02.rus.ass': 1,
  })
})

test('a torrent whose wanted files are all complete is not started, and the start still succeeds', async () => {
  const entryFiles = createNewTorrentFiles(...TORRENT_FILES).map((file) => ({ ...file, progress: 1 }))
  const { state, calls } = createInventedQbittorrent(entryFiles, { startTorrent: failTheCase })

  await startWantedFiles({ ...DOWNLOAD, selectedNames: [VIDEO_01, VIDEO_02] }, calls)

  expect(state.isStarted).toBe(false)
  // Every file has data, so no file loses its priority.
  expect(Object.values(getPriorities(state.files))).toEqual([1, 1, 1, 1, 1, 1])
})

function getStartError(...parameters: Parameters<typeof startWantedFiles>): Promise<unknown> {
  return startWantedFiles(...parameters).catch((reason: unknown) => reason)
}

test.each([
  ['a torrent that qBittorrent does not know', null],
  ['an entry without a file list', []],
])('%s cannot be started without kept .torrent bytes, and nothing changes', async (_description, entryFiles) => {
  const { state, calls } = createInventedQbittorrent(entryFiles, { addTorrent: failTheCase, removeEntry: failTheCase })

  const error = await getStartError({ ...DOWNLOAD, torrentBytes: null }, calls)

  expect(error).toEqual(new OwnerError('qBittorrent has no file list for this torrent. Preview it again.'))
  expect(state.files).toEqual(entryFiles)
  expect(state.isStarted).toBe(false)
})

test('an old entry that qBittorrent still holds after 30 seconds stops the start, and nothing is added', async () => {
  const { state, calls } = createInventedQbittorrent([], {
    removeEntry: () => Promise.resolve(),
    addTorrent: failTheCase,
  })

  const error = await getStartError(DOWNLOAD, calls)

  expect(error).toEqual(
    new OwnerError('qBittorrent still holds the old entry of this torrent. Try again in a minute.'),
  )
  expect(state.isStarted).toBe(false)
})

test.each([
  ['no entry', null],
  ['an entry without a file list', []],
])('%s after the add means that qBittorrent did not add the torrent', async (_description, filesAfterAdd) => {
  const { state, calls } = createInventedQbittorrent(null, {
    addTorrent: () => {
      state.files = filesAfterAdd
      return Promise.resolve()
    },
  })

  const error = await getStartError(DOWNLOAD, calls)

  expect(error).toEqual(new OwnerError('qBittorrent did not add the torrent. Check the qBittorrent log.'))
  expect(state.isStarted).toBe(false)
})

test('selected files that qBittorrent does not list are refused by name, and no priority changes', async () => {
  const entryFiles = createNewTorrentFiles(...TORRENT_FILES)
  const { state, calls } = createInventedQbittorrent(entryFiles)
  const selectedNames = [`${FOLDER}/Moonlit Harbor - 08.mkv`, VIDEO_01, `${FOLDER}/Moonlit Harbor - 09.mkv`]

  const error = await getStartError({ ...DOWNLOAD, selectedNames }, calls)

  expect(error).toEqual(
    new OwnerError(
      `qBittorrent does not list these files: ${FOLDER}/Moonlit Harbor - 08.mkv, ${FOLDER}/Moonlit Harbor - 09.mkv.`,
    ),
  )
  expect(state.files).toEqual(entryFiles)
  expect(state.isStarted).toBe(false)
})

/**
 * No test calls qBittorrent. These functions stand in for its category calls. They hold the categories of the case
 * and add a created category to them, like qBittorrent does.
 */
function createInventedCategories(categories: Record<string, { name: string; savePath: string }>) {
  const calls: Parameters<typeof createMissingCategory>[0] = {
    getCategories: () => Promise.resolve(categories),
    createCategory: (name, savePath) => {
      categories[name] = { name, savePath }
      return Promise.resolve()
    },
  }
  return { categories, calls }
}

test('the category of the service is created with an empty save path when qBittorrent does not have it', async () => {
  const { categories, calls } = createInventedCategories({ films: { name: 'films', savePath: '/downloads/films' } })

  await createMissingCategory(calls)

  expect(categories).toEqual({
    films: { name: 'films', savePath: '/downloads/films' },
    ongoarr: { name: 'ongoarr', savePath: '' },
  })
})

test('a category that qBittorrent already has is not created again and keeps its save path', async () => {
  const { categories, calls } = createInventedCategories({
    ongoarr: { name: 'ongoarr', savePath: '/downloads/series' },
  })

  await createMissingCategory({ ...calls, createCategory: failTheCase })

  expect(categories).toEqual({ ongoarr: { name: 'ongoarr', savePath: '/downloads/series' } })
})
