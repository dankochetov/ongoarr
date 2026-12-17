import { InvalidTorrentError, formatTorrent, parseTorrent } from './torrent'

const path = process.argv[2]
if (path === undefined) {
  console.error('The path of a .torrent file is missing. Run: bun run torrent <path>')
  process.exit(1)
}

try {
  console.log(formatTorrent(parseTorrent(await Bun.file(path).bytes())))
} catch (error) {
  if (!(error instanceof InvalidTorrentError)) throw error
  console.error(`${path}: ${error.message}`)
  process.exit(1)
}
