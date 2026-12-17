const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

function decodeBase32ToHex(text: string): string | undefined {
  let bits = ''
  for (const character of text.toUpperCase()) {
    const value = BASE32_ALPHABET.indexOf(character)
    if (value === -1) return undefined
    bits += value.toString(2).padStart(5, '0')
  }
  return bits.replace(/.{4}/g, (nibble) => Number.parseInt(nibble, 2).toString(16))
}

export type MagnetLink = {
  /** The BitTorrent v1 info hash as 40 hex characters in lower case. */
  infoHash: string
  /** The name inside the link, or nothing for a link without a name. */
  name: string | null
}

/**
 * Reads a magnet link. The hash is the text after 'xt=urn:btih:'. A hash of 40 characters is taken as hex
 * without a test of its digits, and a hash of 32 characters is decoded from base32.
 * Nothing for a text that is no magnet link and for a link without such a hash. A link with white space inside
 * gives nothing too, because qBittorrent reads each line of an added text as one more link.
 */
export function parseMagnetLink(link: string): MagnetLink | null {
  const hash = /^magnet:\S*$/i.test(link) ? /xt=urn:btih:([0-9a-zA-Z]+)/.exec(link)?.[1] : undefined
  const infoHash = hash?.length === 40 ? hash.toLowerCase() : hash?.length === 32 ? decodeBase32ToHex(hash) : undefined
  if (infoHash === undefined) return null
  const name = new URLSearchParams(link.slice(link.indexOf('?') + 1)).get('dn')?.trim()
  return { infoHash, name: name || null }
}
