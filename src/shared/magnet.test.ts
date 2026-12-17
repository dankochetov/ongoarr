import { expect, test } from 'bun:test'
import { parseMagnetLink } from './magnet'

const INFO_HASH = '6df940d4d7a9b2ee26f994fb5a2ada787be46b5c'

test('a magnet link with a 40-character hash in upper case gives the hash in lower case', () => {
  expect(parseMagnetLink('magnet:?xt=urn:btih:6DF940D4D7A9B2EE26F994FB5A2ADA787BE46B5C')?.infoHash).toBe(INFO_HASH)
})

test('a magnet link with a base32 hash gives the same hash as 40 hex characters', () => {
  expect(parseMagnetLink('magnet:?xt=urn:btih:NX4UBVGXVGZO4JXZST5VUKW2PB56I224')?.infoHash).toBe(INFO_HASH)
  expect(parseMagnetLink('magnet:?dn=x&xt=urn:btih:nx4ubvgxvgzo4jxzst5vukw2pb56i224&tr=udp')?.infoHash).toBe(INFO_HASH)
})

test.each([
  ['a hash of 39 characters', 'magnet:?xt=urn:btih:6df940d4d7a9b2ee26f994fb5a2ada787be46b5'],
  ['a hash of 41 characters', 'magnet:?xt=urn:btih:6df940d4d7a9b2ee26f994fb5a2ada787be46b5c0'],
  ['a link without the xt part', 'magnet:?dn=Moonlit+Harbor'],
  ['a 32-character hash with a letter outside base32', 'magnet:?xt=urn:btih:1X4UBVGXVGZO4JXZST5VUKW2PB56I224'],
  ['a text that is no magnet link', `https://exampletracker.org/forum/viewtopic.php?xt=urn:btih:${INFO_HASH}`],
  ['a magnet link with more text after it', `magnet:?xt=urn:btih:${INFO_HASH} and more text`],
  ['two magnet links on two lines', `magnet:?xt=urn:btih:${INFO_HASH}\nmagnet:?xt=urn:btih:${INFO_HASH}`],
  ['an empty text', ''],
])('%s gives no magnet link', (_description, link) => {
  expect(parseMagnetLink(link)).toBeNull()
})

test('the name inside a magnet link is decoded', () => {
  const link = `magnet:?xt=urn:btih:${INFO_HASH}&dn=Moonlit+Harbor%20S01%20%5B1080p%5D&tr=udp%3A%2F%2Ftracker.example%3A1337`

  expect(parseMagnetLink(link)).toEqual({ infoHash: INFO_HASH, name: 'Moonlit Harbor S01 [1080p]' })
})

test.each([
  ['no name', `magnet:?xt=urn:btih:${INFO_HASH}&tr=udp%3A%2F%2Ftracker.example%3A1337`],
  ['an empty name', `magnet:?xt=urn:btih:${INFO_HASH}&dn=`],
  ['a name of spaces', `magnet:?xt=urn:btih:${INFO_HASH}&dn=+%20`],
])('a magnet link with %s has no name', (_description, link) => {
  expect(parseMagnetLink(link)).toEqual({ infoHash: INFO_HASH, name: null })
})
