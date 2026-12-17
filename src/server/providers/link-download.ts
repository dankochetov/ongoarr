import { OwnerError } from '../errors'
import { fetchWithDeadline } from '../http'
import { InvalidTorrentError, parseTorrent } from '../torrent'
import type { Torrent } from '../torrent'
import type { FetchedTorrent } from './provider'

const DEADLINE_SECONDS = 180
const MAX_REDIRECT_COUNT = 5

export function isHttpLink(link: string | null): link is string {
  return link !== null && URL.canParse(link) && /^https?:$/.test(new URL(link).protocol)
}

/** A failed download names the host and never the link, because the link can hold the Jackett API key. */
export function toDownloadError(url: string, reason: string): OwnerError {
  return new OwnerError(`The download from ${new URL(url).host} failed: ${reason}`)
}

/**
 * The address that the answer of a download link redirects to, or nothing when the answer holds the file.
 * An error status and a redirect to a link that is no http link are failures of the download link.
 */
export function getRedirectUrl(url: string, status: number, location: string | null): string | null {
  if (status >= 300 && status < 400 && location !== null) {
    const redirectUrl = URL.canParse(location, url) ? new URL(location, url).href : null
    if (isHttpLink(redirectUrl)) return redirectUrl
    throw toDownloadError(
      url,
      'the link leads to a magnet link or to another address that is no http address. Use the magnet link or the topic link of the release.',
    )
  }
  if (status < 200 || status >= 300) {
    throw toDownloadError(url, `the answer has the status ${status}. Check that the link still works.`)
  }
  return null
}

export type GetFile = (url: string) => Promise<Uint8Array>

/** The page of a nyaa release gives the address of its .torrent file. Every other link stays as it is. */
function getFileUrl(url: string): string {
  return url.replace(/^https?:\/\/nyaa\.si\/view\/(\d+)(?:[/?#].*)?$/, 'https://nyaa.si/download/$1.torrent')
}

/** A tracker can answer with a login page and a success status, so the parser checks every downloaded file. */
export async function getCheckedTorrent(link: string, getFile: GetFile): Promise<FetchedTorrent> {
  const url = getFileUrl(link)
  const torrentBytes = await getFile(url)
  let torrent: Torrent
  try {
    torrent = parseTorrent(torrentBytes)
  } catch (error) {
    if (!(error instanceof InvalidTorrentError)) throw error
    throw toDownloadError(
      url,
      'the answer is no valid .torrent file. A tracker answers like this when the link needs a login. Use the topic link of the release.',
    )
  }
  return { torrentBytes, torrent, downloadUrl: url }
}

/** Downloads the file of a link and follows its redirects. */
export async function getFile(url: string): Promise<Uint8Array> {
  let currentUrl = url
  // One signal gives the whole chain of redirects one deadline.
  const signal = AbortSignal.timeout(DEADLINE_SECONDS * 1000)
  const init = { method: 'GET', headers: { 'User-Agent': 'ongoarr' }, redirect: 'manual', signal } as const
  for (let redirectCount = 0; redirectCount <= MAX_REDIRECT_COUNT; redirectCount += 1) {
    const response = await fetchWithDeadline(new URL(currentUrl).host, currentUrl, init, DEADLINE_SECONDS)
    const redirectUrl = getRedirectUrl(currentUrl, response.status, response.headers.get('location'))
    if (redirectUrl === null) return response.bytes()
    currentUrl = redirectUrl
  }
  const reason = `the link redirects more than ${MAX_REDIRECT_COUNT} times. Use the topic link of the release.`
  throw toDownloadError(url, reason)
}

export const downloadTorrent = (url: string): Promise<FetchedTorrent> => getCheckedTorrent(url, getFile)
