import { expect, test } from 'bun:test'
import { applyDragEvent, findTorrentFile, findSeriesInName } from './dropped-files'

test('the overlay shows for a drag that carries files and hides when the drag leaves the window', () => {
  let depth = applyDragEvent(0, { type: 'dragenter', hasFiles: true })
  expect(depth).toBe(1)
  // The drag enters a part of the page before it leaves the part that it was over.
  depth = applyDragEvent(depth, { type: 'dragenter', hasFiles: true })
  depth = applyDragEvent(depth, { type: 'dragleave', hasFiles: true })
  expect(depth).toBe(1)
  depth = applyDragEvent(depth, { type: 'dragleave', hasFiles: true })
  expect(depth).toBe(0)
})

test('a drag without files shows no overlay', () => {
  expect(applyDragEvent(0, { type: 'dragenter', hasFiles: false })).toBe(0)
  expect(applyDragEvent(0, { type: 'dragleave', hasFiles: false })).toBe(0)
})

test.each(['drop', 'dragend'] as const)('the overlay hides after the event %p', (type) => {
  expect(applyDragEvent(2, { type, hasFiles: true })).toBe(0)
})

test('a leave without an enter keeps the overlay hidden', () => {
  expect(applyDragEvent(0, { type: 'dragleave', hasFiles: true })).toBe(0)
})

test('one dropped torrent file is previewed without a toast', () => {
  expect(findTorrentFile(['Moonlit Harbor S01.torrent'])).toEqual({ fileIndex: 0, toast: null })
  expect(findTorrentFile(['MOONLIT.TORRENT'])).toEqual({ fileIndex: 0, toast: null })
})

test('of several dropped files the first torrent file is previewed, and the toast names every other file', () => {
  const names = ['notes.txt', 'Moonlit Harbor S01.torrent', 'Paper Lanterns S02.torrent', 'cover.jpg']

  expect(findTorrentFile(names)).toEqual({
    fileIndex: 1,
    toast: {
      message:
        'Previewing Moonlit Harbor S01.torrent. These files were ignored: notes.txt, Paper Lanterns S02.torrent, cover.jpg.',
      tone: 'neutral',
      icon: 'alert',
    },
  })
})

test('a dropped file of another type gives a toast in the bad tone and no preview', () => {
  expect(findTorrentFile(['cover.jpg', 'notes.txt'])).toEqual({
    fileIndex: null,
    toast: {
      message: 'cover.jpg is not a .torrent file. Choose a file that ends in .torrent.',
      tone: 'bad',
      icon: 'alert',
    },
  })
  expect(findTorrentFile(['torrent'])?.fileIndex).toBeNull()
  expect(findTorrentFile(['Moonlit Harbor S01.torrent.txt'])?.fileIndex).toBeNull()
})

test('a drop without a file gives nothing', () => {
  expect(findTorrentFile([])).toBeNull()
})

const SERIES = [
  { id: 101, title: 'Moonlit Harbor' },
  { id: 202, title: 'Paper Lanterns' },
  { id: 404, title: 'Bleach' },
  { id: 405, title: 'Bleach: Thousand-Year Blood War' },
]

test('the series of a name is the one series whose full title is in the name', () => {
  expect(findSeriesInName('[Group] Moonlit Harbor S01 1080p.torrent', SERIES)).toBe(101)
  expect(findSeriesInName('paper lanterns - season 2.torrent', SERIES)).toBe(202)
})

test('a name with dots or underscores in place of spaces holds the title too', () => {
  expect(findSeriesInName('Moonlit.Harbor.S01.1080p.torrent', SERIES)).toBe(101)
  expect(findSeriesInName('PAPER_LANTERNS_S02.torrent', SERIES)).toBe(202)
})

test('the signs between the words of a title do not count', () => {
  const series = [{ id: 405, title: 'Bleach: Thousand-Year Blood War' }]

  expect(findSeriesInName('Bleach.Thousand.Year.Blood.War.S01.torrent', series)).toBe(405)
  expect(findSeriesInName('[Group] Bleach - Thousand-Year Blood War (01-13).torrent', series)).toBe(405)
})

test('a title in another script is found like a title in Latin letters', () => {
  const series = [{ id: 9, title: 'Лунная гавань' }]

  expect(findSeriesInName('Лунная.гавань.S01.1080p.torrent', series)).toBe(9)
  expect(findSeriesInName('Лунная S01.torrent', series)).toBeNull()
})

test('a title inside a longer word is not in the name', () => {
  expect(findSeriesInName('Fairy Tail - 01.torrent', [{ id: 7, title: 'Air' }])).toBeNull()
  expect(findSeriesInName('Someone.S01.1080p.torrent', [{ id: 8, title: 'One' }])).toBeNull()
  expect(findSeriesInName('One - 01.torrent', [{ id: 8, title: 'One' }])).toBe(8)
})

test('one word of a title is not enough', () => {
  expect(findSeriesInName('Harbor Lights S01.torrent', SERIES)).toBeNull()
  expect(findSeriesInName('Lanterns.torrent', SERIES)).toBeNull()
})

test('a title that fits two series is not enough', () => {
  expect(findSeriesInName('Bleach Thousand-Year Blood War 01-13.torrent', SERIES)).toBeNull()
  expect(findSeriesInName('Bleach: Thousand-Year Blood War - 01.torrent', SERIES)).toBeNull()
  expect(findSeriesInName('Moonlit Harbor and Paper Lanterns.torrent', SERIES)).toBeNull()
})

test('a name without a title, and a series without a title, give no series', () => {
  expect(findSeriesInName('Glass Orchard S01.torrent', SERIES)).toBeNull()
  expect(findSeriesInName('Glass Orchard S01.torrent', [{ id: 1, title: '' }])).toBeNull()
  expect(findSeriesInName('anything.torrent', [])).toBeNull()
})
