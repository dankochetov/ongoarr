import { expect, test } from 'bun:test'
import { InvalidTorrentError, formatTorrent, getMagnetInfoHash, parseTorrent } from './torrent'

/** One byte for each character, so that a fixture can hold bytes that are no valid UTF-8. */
function toBytes(text: string): Uint8Array {
  return Uint8Array.from(text, (character) => character.charCodeAt(0))
}

const PIECES = '6:pieces20:xxxxxxxxxxxxxxxxxxxx'

const SINGLE_FILE_INFO = `d6:lengthi42e4:name18:Paper Lanterns.mkv12:piece lengthi16384e${PIECES}e`

const SEVERAL_FILES_TORRENT =
  'd8:announce31:http://tracker.example/announce' +
  '7:comment55:https://exampletracker.org/forum/viewtopic.php?t=640001' +
  '4:infod5:filesl' +
  'd6:lengthi100e4:pathl23:Moonlit Harbor - 01.mkvee' +
  'd4:attr1:p6:lengthi5e4:pathl4:.pad1:5ee' +
  'd4:attr1:x6:lengthi7e4:pathl6:run.shee' +
  'd6:lengthi200e4:pathl4:Subs23:Moonlit Harbor - 01.assee' +
  'd6:lengthi5368709121e4:pathl23:Moonlit Harbor - 02.mkvee' +
  `e4:name18:Moonlit Harbor S0212:piece lengthi16384e${PIECES}ee`

test('a torrent with several files gives the info hash, the comment and one entry for each file', () => {
  expect(parseTorrent(toBytes(SEVERAL_FILES_TORRENT))).toEqual({
    infoHash: 'de0e55daf776f2a54d58e7be275512daaf0e05d5',
    name: 'Moonlit Harbor S02',
    comment: 'https://exampletracker.org/forum/viewtopic.php?t=640001',
    files: [
      { name: 'Moonlit Harbor S02/Moonlit Harbor - 01.mkv', size: 100 },
      { name: 'Moonlit Harbor S02/run.sh', size: 7 },
      { name: 'Moonlit Harbor S02/Subs/Moonlit Harbor - 01.ass', size: 200 },
      { name: 'Moonlit Harbor S02/Moonlit Harbor - 02.mkv', size: 5368709121 },
    ],
  })
})

test('a padding file is omitted, and a file with other attribute letters stays', () => {
  const names = parseTorrent(toBytes(SEVERAL_FILES_TORRENT)).files.map((file) => file.name)

  expect(names).not.toContain('Moonlit Harbor S02/.pad/5')
  expect(names).toContain('Moonlit Harbor S02/run.sh')
})

test('a torrent with one file gives one entry with the name of the torrent and its length', () => {
  expect(parseTorrent(toBytes(`d4:info${SINGLE_FILE_INFO}e`))).toEqual({
    infoHash: 'd5d7ddc5ba38bb72cf32ae0ffc6ebed14a23e6e5',
    name: 'Paper Lanterns.mkv',
    comment: '',
    files: [{ name: 'Paper Lanterns.mkv', size: 42 }],
  })
})

test('the info hash comes from the original bytes of an info value with unsorted keys', () => {
  const unsortedInfo = `d4:name18:Paper Lanterns.mkv6:lengthi42e12:piece lengthi16384e${PIECES}e`

  const torrent = parseTorrent(toBytes(`d4:info${unsortedInfo}e`))

  expect(torrent.infoHash).toBe('9ac6e5d42d4c22766be83ab1275f4364817da142')
  // The same dictionary with sorted keys is SINGLE_FILE_INFO, and it has another hash.
  expect(parseTorrent(toBytes(`d4:info${SINGLE_FILE_INFO}e`)).infoHash).toBe('d5d7ddc5ba38bb72cf32ae0ffc6ebed14a23e6e5')
  expect(torrent.files).toEqual([{ name: 'Paper Lanterns.mkv', size: 42 }])
})

test('the info hash comes from the original bytes of an integer with a leading zero', () => {
  const info = `d6:lengthi042e4:name18:Paper Lanterns.mkv12:piece lengthi16384e${PIECES}e`

  const torrent = parseTorrent(toBytes(`d4:info${info}e`))

  expect(torrent.infoHash).toBe('08cf186cb4424e3238b6431ddb3addd411dc83d7')
  expect(torrent.files).toEqual([{ name: 'Paper Lanterns.mkv', size: 42 }])
})

test('the text 4:info inside the comment does not move the byte range of the info value', () => {
  const torrent = parseTorrent(toBytes(`d7:comment32:see 4:infod4:name3:abce for more4:info${SINGLE_FILE_INFO}e`))

  expect(torrent.infoHash).toBe('d5d7ddc5ba38bb72cf32ae0ffc6ebed14a23e6e5')
  expect(torrent.comment).toBe('see 4:infod4:name3:abce for more')
  expect(torrent.name).toBe('Paper Lanterns.mkv')
})

test('bytes inside pieces that are no valid UTF-8 cause no error and are part of the hash', () => {
  const binaryPieces = '\xff\xfe\x80\xc3('.repeat(4)
  const info = `d6:lengthi42e4:name18:Paper Lanterns.mkv12:piece lengthi16384e6:pieces20:${binaryPieces}e`

  expect(parseTorrent(toBytes(`d4:info${info}e`)).infoHash).toBe('120197433747ac25df0cf8c969c6a187f1effdb0')
})

test('the keys name.utf-8, comment.utf-8 and path.utf-8 win over the plain keys', () => {
  const torrent = parseTorrent(
    toBytes(
      'd7:comment5:plain13:comment.utf-87:unicode' +
        '4:infod5:filesld6:lengthi1e4:pathl5:plaine10:path.utf-8l7:unicode5:a.mkveee' +
        '4:name5:plain10:name.utf-87:unicodeee',
    ),
  )

  expect(torrent.name).toBe('unicode')
  expect(torrent.comment).toBe('unicode')
  expect(torrent.files).toEqual([{ name: 'unicode/unicode/a.mkv', size: 1 }])
})

test('bytes in a name that are no valid UTF-8 become the replacement character', () => {
  const torrent = parseTorrent(toBytes('d4:infod6:lengthi1e4:name7:a\xffb.mkvee'))

  expect(torrent.name).toBe('a�b.mkv')
  expect(torrent.files).toEqual([{ name: 'a�b.mkv', size: 1 }])
})

test('a byte order mark at the start of a name is kept', () => {
  const torrent = parseTorrent(toBytes('d4:infod6:lengthi1e4:name8:\xef\xbb\xbfa.mkvee'))

  expect(torrent.name).toBe('﻿a.mkv')
  expect(torrent.name).toHaveLength(6)
})

test.each([
  ['an HTML login page', '<html><body>Please log in: <a href="/login">here</a></body></html>'],
  ['empty input', ''],
  ['a dictionary that ends too early', 'd4:infoi1e'],
  ['a top-level list', 'l4:infod6:lengthi1e4:name5:a.mkvee'],
  ['a top-level text', '4:info'],
  ['a missing info key', 'd7:comment3:abce'],
  ['an info value that is no dictionary', 'd4:infoi1ee'],
  ['a missing name', 'd4:infod6:lengthi1eee'],
  ['a single file without a length', 'd4:infod4:name5:a.mkvee'],
  ['a file entry without a length', 'd4:infod5:filesld4:pathl5:a.mkveee4:name1:aee'],
  ['a file entry without a path', 'd4:infod5:filesld6:lengthi1eee4:name1:aee'],
  ['a length that is a text', 'd4:infod6:length1:14:name5:a.mkvee'],
  ['a dictionary key that is no text', 'di1e4:infoe'],
])('%s gives the one error for data that is no torrent', (_description, data) => {
  expect(() => parseTorrent(toBytes(data))).toThrow(InvalidTorrentError)
  expect(() => parseTorrent(toBytes(data))).toThrow('The data is not a valid .torrent file.')
})

test.each([
  ['an integer without its end mark', 'd4:infod6:lengthi42'],
  ['a text that is shorter than its stated length', 'd4:infod6:lengthi1e4:name9:a.mkv'],
  ['a text without a colon', 'd4:infod6:lengthi1e4name5a.mkvee'],
  ['a list without its end mark', 'd4:infod5:filesld6:lengthi1e4:pathl5:a.mkvee'],
  ['a dictionary without its end mark', 'd4:infod6:lengthi1e4:name5:a.mkv'],
])('input that ends too early is refused: %s', (_description, data) => {
  expect(() => parseTorrent(toBytes(data))).toThrow(InvalidTorrentError)
})

test.each([
  ['an integer without digits', 'ie'],
  ['an integer with only a minus sign', 'i-e'],
  ['the integer 0x10', 'i0x10e'],
  ['an integer with a space before the digits', 'i 1e'],
  ['an integer with a space after the digits', 'i1 e'],
])('%s is refused and does not become a number', (_description, integer) => {
  expect(() => parseTorrent(toBytes(`d4:infod6:length${integer}4:name5:a.mkvee`))).toThrow(InvalidTorrentError)
})

// Each text stands at the end of a complete info value, so only the form of its length can refuse the torrent.
// An integer cannot hold '1e3', because it ends at its first letter e. The length covers that form.
test.each([
  ['a length without digits', ':'],
  ['the length 1e0', '1e0:a'],
  ['the length 0x5', '0x5:abcde'],
  ['a length with a space', ' 5:abcde'],
  ['a negative length', '-5:abcde'],
])('%s is refused and does not become a number', (_description, text) => {
  expect(() => parseTorrent(toBytes(`d4:infod6:lengthi1e4:name5:a.mkv4:note${text}ee`))).toThrow(InvalidTorrentError)
})

test('a text with the length 0 is an empty text and no error', () => {
  expect(parseTorrent(toBytes('d4:infod6:lengthi1e4:name5:a.mkv4:note0:ee')).name).toBe('a.mkv')
})

test('an empty name.utf-8 and an empty comment.utf-8 give way to the plain keys', () => {
  const torrent = parseTorrent(
    toBytes('d7:comment5:plain13:comment.utf-80:4:infod6:lengthi1e4:name5:a.mkv10:name.utf-80:ee'),
  )

  expect(torrent.name).toBe('a.mkv')
  expect(torrent.comment).toBe('plain')
})

test('an empty path.utf-8 list gives way to the plain path', () => {
  const torrent = parseTorrent(toBytes('d4:infod5:filesld6:lengthi1e4:pathl5:a.mkve10:path.utf-8leee4:name4:Showee'))

  expect(torrent.files).toEqual([{ name: 'Show/a.mkv', size: 1 }])
})

test('a file with the size 0 is listed', () => {
  expect(parseTorrent(toBytes('d4:infod6:lengthi0e4:name5:a.mkvee')).files).toEqual([{ name: 'a.mkv', size: 0 }])
})

test('the size -0 is the size 0', () => {
  const size = parseTorrent(toBytes('d4:infod6:lengthi-0e4:name5:a.mkvee')).files[0]?.size

  expect(Object.is(size, 0)).toBe(true)
})

test('a negative size is refused', () => {
  expect(() => parseTorrent(toBytes('d4:infod6:lengthi-5e4:name5:a.mkvee'))).toThrow(InvalidTorrentError)
  expect(() =>
    parseTorrent(toBytes('d4:infod5:filesld6:lengthi-5e4:pathl5:a.mkveee4:name4:Showee')),
  ).toThrow(InvalidTorrentError)
})

test('lists that are nested very deeply give the one error and no crash', () => {
  const data = `d4:infod6:lengthi1e4:name5:a.mkv4:deep${'l'.repeat(100_000)}${'e'.repeat(100_000)}ee`

  expect(() => parseTorrent(toBytes(data))).toThrow(InvalidTorrentError)
})

test('the torrent command prints the info hash and every file with its name and its size', () => {
  expect(formatTorrent(parseTorrent(toBytes(SEVERAL_FILES_TORRENT)))).toBe(
    [
      'Info hash: de0e55daf776f2a54d58e7be275512daaf0e05d5',
      'Moonlit Harbor S02/Moonlit Harbor - 01.mkv (100 bytes)',
      'Moonlit Harbor S02/run.sh (7 bytes)',
      'Moonlit Harbor S02/Subs/Moonlit Harbor - 01.ass (200 bytes)',
      'Moonlit Harbor S02/Moonlit Harbor - 02.mkv (5368709121 bytes)',
    ].join('\n'),
  )
})

test('a magnet link gives its info hash, and a link without a BitTorrent v1 info hash is refused', () => {
  expect(getMagnetInfoHash('magnet:?xt=urn:btih:6DF940D4D7A9B2EE26F994FB5A2ADA787BE46B5C&dn=Moonlit+Harbor')).toBe(
    '6df940d4d7a9b2ee26f994fb5a2ada787be46b5c',
  )
  expect(() => getMagnetInfoHash('magnet:?dn=Moonlit+Harbor')).toThrow(
    'The magnet link has no BitTorrent v1 info hash.',
  )
})
