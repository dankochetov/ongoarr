import { parseMagnetLink } from '../shared/magnet'
import { OwnerError } from './errors'

/** Every failure of torrent parsing gives this one error, so that a caller can tell it from every other error. */
export class InvalidTorrentError extends OwnerError {
  constructor() {
    super('The data is not a valid .torrent file.')
    this.name = 'InvalidTorrentError'
  }
}

export type TorrentFile = { name: string; size: number }

export type Torrent = { infoHash: string; name: string; comment: string; files: TorrentFile[] }

type Dictionary = Map<string, BencodeValue>

// A text stays bytes until a field is read, because the pieces value is binary.
type BencodeValue = number | Uint8Array | BencodeValue[] | Dictionary

type Decoded = { value: BencodeValue; end: number }

const INTEGER_START = 'i'.charCodeAt(0)
const LIST_START = 'l'.charCodeAt(0)
const DICTIONARY_START = 'd'.charCodeAt(0)
const END_MARK = 'e'.charCodeAt(0)
const COLON = ':'.charCodeAt(0)

// A real torrent nests a few levels. The limit keeps crafted data from using up the call stack.
const MAX_DEPTH = 100

// Each byte becomes one character, so two different keys never become the same text.
const singleByteDecoder = new TextDecoder('latin1')

// The decoder keeps a leading byte order mark, so that a name equals the name in qBittorrent.
const utf8Decoder = new TextDecoder('utf-8', { ignoreBOM: true })

function parseDigits(data: Uint8Array, start: number, end: number, pattern: RegExp): number {
  const text = singleByteDecoder.decode(data.subarray(start, end))
  // Number() reads '', '1e3', '0x10' and ' 1' as numbers, so the text is tested first.
  if (!pattern.test(text)) throw new InvalidTorrentError()
  // Number('-0') is the negative zero.
  const value = Number(text) || 0
  if (!Number.isSafeInteger(value)) throw new InvalidTorrentError()
  return value
}

function findByte(data: Uint8Array, byte: number, start: number): number {
  const index = data.indexOf(byte, start)
  if (index === -1) throw new InvalidTorrentError()
  return index
}

function decode(data: Uint8Array, start: number, depth: number): Decoded {
  if (depth > MAX_DEPTH) throw new InvalidTorrentError()
  const kind = data[start]
  if (kind === INTEGER_START) {
    const end = findByte(data, END_MARK, start)
    return { value: parseDigits(data, start + 1, end, /^-?\d+$/), end: end + 1 }
  }
  if (kind === LIST_START) {
    const items: BencodeValue[] = []
    let index = start + 1
    while (data[index] !== END_MARK) {
      const item = decode(data, index, depth + 1)
      items.push(item.value)
      index = item.end
    }
    return { value: items, end: index + 1 }
  }
  if (kind === DICTIONARY_START) {
    const dictionary: Dictionary = new Map()
    const end = decodeEntries(data, start, depth, (key, entry) => dictionary.set(key, entry.value))
    return { value: dictionary, end }
  }
  const colon = findByte(data, COLON, start)
  const end = colon + 1 + parseDigits(data, start, colon, /^\d+$/)
  if (end > data.length) throw new InvalidTorrentError()
  return { value: data.subarray(colon + 1, end), end }
}

/** Returns the index after the end mark of the dictionary that starts at the given index. */
function decodeEntries(
  data: Uint8Array,
  start: number,
  depth: number,
  onEntry: (key: string, entry: Decoded, entryStart: number) => void,
): number {
  let index = start + 1
  while (data[index] !== END_MARK) {
    const key = decode(data, index, depth + 1)
    if (!(key.value instanceof Uint8Array)) throw new InvalidTorrentError()
    const entry = decode(data, key.end, depth + 1)
    onEntry(singleByteDecoder.decode(key.value), entry, key.end)
    index = entry.end
  }
  return index + 1
}

function requireDictionary(value: BencodeValue | undefined): Dictionary {
  if (!(value instanceof Map)) throw new InvalidTorrentError()
  return value
}

function requireList(value: BencodeValue | undefined): BencodeValue[] {
  if (!Array.isArray(value)) throw new InvalidTorrentError()
  return value
}

function requireSize(value: BencodeValue | undefined): number {
  if (typeof value !== 'number' || value < 0) throw new InvalidTorrentError()
  return value
}

function requireText(value: BencodeValue | undefined): string {
  if (!(value instanceof Uint8Array)) throw new InvalidTorrentError()
  return utf8Decoder.decode(value)
}

// The '.utf-8' form of a key wins when its text is not empty.
function readText(dictionary: Dictionary, key: string): string {
  for (const candidate of [dictionary.get(`${key}.utf-8`), dictionary.get(key)]) {
    if (candidate !== undefined && requireText(candidate) !== '') return requireText(candidate)
  }
  return ''
}

function readFiles(info: Dictionary, name: string): TorrentFile[] {
  if (!info.has('files')) return [{ name, size: requireSize(info.get('length')) }]
  const files: TorrentFile[] = []
  for (const item of requireList(info.get('files'))) {
    const entry = requireDictionary(item)
    // qBittorrent hides the padding files of BEP 47, so they must not move the places of the other files.
    const attributes = entry.get('attr')
    if (attributes instanceof Uint8Array && singleByteDecoder.decode(attributes).includes('p')) continue
    const unicodeParts = entry.get('path.utf-8')
    const parts = Array.isArray(unicodeParts) && unicodeParts.length > 0 ? unicodeParts : requireList(entry.get('path'))
    files.push({ name: [name, ...parts.map(requireText)].join('/'), size: requireSize(entry.get('length')) })
  }
  return files
}

export function parseTorrent(data: Uint8Array): Torrent {
  if (data[0] !== DICTIONARY_START) throw new InvalidTorrentError()
  const top: Dictionary = new Map()
  let infoHash = ''
  decodeEntries(data, 0, 0, (key, entry, entryStart) => {
    top.set(key, entry.value)
    // The hash covers the bytes exactly like they stand in the file. Encoding the dictionary again
    // gives another hash for a torrent with unsorted keys or an integer in an unusual form.
    if (key === 'info') {
      infoHash = new Bun.CryptoHasher('sha1').update(data.subarray(entryStart, entry.end)).digest('hex')
    }
  })
  const info = requireDictionary(top.get('info'))
  const name = readText(info, 'name')
  if (name === '') throw new InvalidTorrentError()
  return { infoHash, name, comment: readText(top, 'comment'), files: readFiles(info, name) }
}

export function formatTorrent(torrent: Torrent): string {
  return [`Info hash: ${torrent.infoHash}`, ...torrent.files.map((file) => `${file.name} (${file.size} bytes)`)].join(
    '\n',
  )
}

export function getMagnetInfoHash(link: string): string {
  const magnet = parseMagnetLink(link)
  if (magnet === null) throw new OwnerError('The magnet link has no BitTorrent v1 info hash.')
  return magnet.infoHash
}
