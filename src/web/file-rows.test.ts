import { expect, test } from 'bun:test'
import { getConflicts } from '../shared/conflicts'
import { getDownloadNote, getFileState, getReadingParts, getReasonText, getSelectedFiles } from './file-rows'
import { createVideoFile } from './stories/preview-fixture'

const EPISODE_FILE = { kind: 'episodeFile', isSelected: false } as const
const SELECTED_FILE = { kind: 'episodeFile', isSelected: true } as const

test('a selected file downloads', () => {
  expect(getFileState(SELECTED_FILE, ['missing'])).toBe('downloads')
  expect(getFileState(SELECTED_FILE, ['missing', 'have'])).toBe('downloads')
})

test('a selected file with an episode that has not aired has the state for it', () => {
  expect(getFileState(SELECTED_FILE, ['missing', 'upcoming'])).toBe('notAired')
})

test('a file that is not selected is already in Sonarr only when every episode has a file', () => {
  expect(getFileState(EPISODE_FILE, ['have'])).toBe('inSonarr')
  expect(getFileState(EPISODE_FILE, ['have', 'have'])).toBe('inSonarr')
  expect(getFileState(EPISODE_FILE, ['have', 'missing'])).toBe('notSelected')
})

test('a file whose episode a running job covers is linked and not selected', () => {
  expect(getFileState(EPISODE_FILE, ['downloading'])).toBe('notSelected')
})

test('a second version of a missing episode is linked and not selected', () => {
  expect(getFileState({ kind: 'secondVersion', isSelected: false }, ['missing'])).toBe('notSelected')
})

test('a video file without a link is not mapped, and an extra without a link is an extra', () => {
  expect(getFileState(EPISODE_FILE, [])).toBe('notMapped')
  expect(getFileState({ kind: 'extra', isSelected: false }, [])).toBe('extra')
})

test('an extra with a link has the state of a linked file', () => {
  expect(getFileState({ kind: 'extra', isSelected: true }, ['missing'])).toBe('downloads')
  expect(getFileState({ kind: 'extra', isSelected: false }, ['have'])).toBe('inSonarr')
})

test('a link to an episode that the episode list does not hold is linked and not selected', () => {
  expect(getFileState(EPISODE_FILE, [undefined])).toBe('notSelected')
})

test('a selected file that shares an episode with another selected file has the state for a conflict', () => {
  expect(getFileState(SELECTED_FILE, ['missing'], true)).toBe('conflict')
  expect(getFileState(SELECTED_FILE, ['missing', 'upcoming'], true)).toBe('conflict')
})

test('a file that is not selected is in no conflict, also when its episode has one', () => {
  expect(getFileState(EPISODE_FILE, ['missing'], true)).toBe('notSelected')
  expect(getFileState(EPISODE_FILE, ['have'], true)).toBe('inSonarr')
})

/** A video file with its link. Each episode is written as its season number and its episode number. */
function createLinkedFile(path: string, episodes: [number, number][], isSelected = true) {
  return createVideoFile(path, 700, {
    episodes: episodes.map(([seasonNumber, episodeNumber]) => ({ seasonNumber, episodeNumber })),
    isSelected,
  })
}

test('a file that is not selected makes no conflict', () => {
  const files = [createLinkedFile('Series - 09.mkv', [[2, 9]]), createLinkedFile('Series - 09v2.mkv', [[2, 9]], false)]

  expect(getConflicts(getSelectedFiles(files))).toEqual([])
})

test('two selected files on one episode are a conflict, and a file that is not a video is no selected file', () => {
  const files = [
    createLinkedFile('Series - 09.mkv', [[2, 9]]),
    { path: 'Series - 09.eng.ass', video: null },
    createLinkedFile('Series - 09v2.mkv', [[2, 9]]),
  ]

  expect(getConflicts(getSelectedFiles(files))).toEqual([
    { code: 'S02E09', paths: ['Series - 09.mkv', 'Series - 09v2.mkv'] },
  ])
})

test('a bare number with a link prints the read number and the absolute number', () => {
  expect(getReadingParts([45], [45], 3)).toEqual({ readText: '045', absoluteEnds: [45] })
  expect(getReadingParts([8], [20], 2)).toEqual({ readText: '08', absoluteEnds: [20] })
})

test('several numbers print the range of the read numbers and the range of the absolute numbers', () => {
  expect(getReadingParts([1, 2], [1, 2], 2)).toEqual({ readText: '01-02', absoluteEnds: [1, 2] })
  expect(getReadingParts([9, 10, 11], [21, 22, 23], 2)).toEqual({ readText: '09-11', absoluteEnds: [21, 23] })
})

test('a name with an explicit code prints the absolute numbers alone', () => {
  expect(getReadingParts([], [45], 2)).toEqual({ readText: '', absoluteEnds: [45] })
})

test('a read number without a link and a link to a special print the read number alone', () => {
  expect(getReadingParts([13], [], 2)).toEqual({ readText: '13', absoluteEnds: [] })
})

test('a file without a read number and without a link prints nothing', () => {
  expect(getReadingParts([], [], 2)).toEqual({ readText: '', absoluteEnds: [] })
})

test('a read number that is longer than the digit count is printed in full', () => {
  expect(getReadingParts([145], [145], 2)).toEqual({ readText: '145', absoluteEnds: [145] })
})

test('a name without a number gets the reason that the name has no episode number', () => {
  expect(getReasonText({ kind: 'noNumber' })).toBe('no episode number in the name')
})

test('the reason for a bare number that the season does not have names the season and the number', () => {
  const reason = { kind: 'noSuchEpisode', seasonNumber: 2, episodeNumber: 13, seasonOrigin: 'releaseName' } as const

  expect(getReasonText(reason)).toBe('Season 2 has no episode 13')
})

test('the reason for an explicit code that Sonarr does not have names the code of the episode', () => {
  const reason = { kind: 'noSuchEpisode', seasonNumber: 2, episodeNumber: 13, seasonOrigin: 'code' } as const

  expect(getReasonText(reason)).toBe('Sonarr has no episode S02E13')
})

test('the reason for an absolute number that no episode has names the number and the start episode', () => {
  const startEpisode = { seasonNumber: 9, episodeNumber: 1 }
  const reason = { kind: 'noSuchAbsoluteNumber', bareNumber: 5, startEpisode, absoluteNumber: 172 } as const

  expect(getReasonText(reason)).toBe('Number 5 counted from the start episode S09E01 is #172, which no episode has')
})

test('the reason for a start episode that Sonarr does not have names the start episode', () => {
  const reason = { kind: 'noSuchStartEpisode', startEpisode: { seasonNumber: 9, episodeNumber: 1 } } as const

  expect(getReasonText(reason)).toBe('Sonarr has no start episode S09E01')
})

test('a link that the owner removed gets its own reason', () => {
  expect(getReasonText({ kind: 'linkRemovedByHand' })).toBe('link removed by hand')
})

test('a file that is not a video says with what it downloads', () => {
  expect(getDownloadNote('sidecar', 'Moonlit Harbor - 08.mkv')).toBe('Downloads with Moonlit Harbor - 08.mkv')
  expect(getDownloadNote('shared', null)).toBe('Downloads with any selection')
  expect(getDownloadNote('other', null)).toBe('Does not download')
  expect(getDownloadNote('sidecar', null)).toBe('Downloads with its video')
})
