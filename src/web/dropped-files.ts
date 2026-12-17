import { normalizeTitle } from '../shared/titles'
import type { ToastContent } from './components/Toast'

type DragEventFacts = {
  type: 'dragenter' | 'dragleave' | 'drop' | 'dragend'
  hasFiles: boolean
}

/**
 * The number of parts of the page that a drag with files is over. The drop overlay shows while it is above 0.
 * A drag enters a part of the page before it leaves the part that it was over, so one flag would flicker.
 */
export function applyDragEvent(depth: number, event: DragEventFacts): number {
  if (event.type === 'drop' || event.type === 'dragend') return 0
  if (!event.hasFiles) return depth
  return event.type === 'dragenter' ? depth + 1 : Math.max(0, depth - 1)
}

type DroppedFileChoice = {
  /** The index of the file that is previewed, or nothing when no file can be previewed. */
  fileIndex: number | null
  toast: ToastContent | null
}

/** The first dropped file whose name ends in '.torrent' is previewed. Every other file is named in a toast. */
export function findTorrentFile(fileNames: readonly string[]): DroppedFileChoice | null {
  if (fileNames.length === 0) return null
  const fileIndex = fileNames.findIndex((name) => name.toLowerCase().endsWith('.torrent'))
  if (fileIndex === -1) {
    const message = `${fileNames[0]} is not a .torrent file. Choose a file that ends in .torrent.`
    return { fileIndex: null, toast: { message, tone: 'bad', icon: 'alert' } }
  }
  const ignoredNames = fileNames.filter((_name, index) => index !== fileIndex)
  if (ignoredNames.length === 0) return { fileIndex, toast: null }
  const message = `Previewing ${fileNames[fileIndex]}. These files were ignored: ${ignoredNames.join(', ')}.`
  return { fileIndex, toast: { message, tone: 'neutral', icon: 'alert' } }
}

export const UNREADABLE_FILE_TOAST: ToastContent = {
  message: 'The browser could not read this file. Try to choose it again.',
  tone: 'bad',
  icon: 'alert',
}

/**
 * The id of the series whose full title is in the name, without regard to upper and lower case.
 * A title counts only as whole words, so a title inside a longer word and one word of a title never decide.
 * Nothing when no title or more than one title is in the name.
 */
export function findSeriesInName(name: string, series: readonly { id: number; title: string }[]): number | null {
  const paddedName = ` ${normalizeTitle(name)} `
  const matches = series.filter(({ title }) => {
    const normalizedTitle = normalizeTitle(title)
    return normalizedTitle !== '' && paddedName.includes(` ${normalizedTitle} `)
  })
  return matches.length === 1 ? matches[0]!.id : null
}
