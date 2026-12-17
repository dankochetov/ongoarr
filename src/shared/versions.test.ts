import { expect, test } from 'bun:test'
import { findFirstVersion } from './versions'

type File = { path: string; version: number | null; linkKey: string | null }

const FIRST: File = { path: 'Pack/Series - 09.mkv', version: null, linkKey: 'S02E09' }
const SECOND: File = { path: 'Pack/Series - 09v2.mkv', version: 2, linkKey: 'S02E09' }

test('a file with a version suffix has the file without a suffix and with the same link as its first version', () => {
  expect(findFirstVersion(SECOND, [FIRST, SECOND])).toBe(FIRST)
})

test('a file without a suffix, a file without a link and a file with another link have no first version', () => {
  expect(findFirstVersion(FIRST, [FIRST, SECOND])).toBeUndefined()
  expect(findFirstVersion({ ...SECOND, linkKey: null }, [{ ...FIRST, linkKey: null }])).toBeUndefined()
  expect(findFirstVersion({ ...SECOND, linkKey: 'S02E10' }, [FIRST])).toBeUndefined()
})

test('two files with a suffix and no file without one have no first version', () => {
  const third = { ...SECOND, path: 'Pack/Series - 09v3.mkv', version: 3 }

  expect(findFirstVersion(third, [SECOND, third])).toBeUndefined()
})

test('the first version of the same folder wins over an earlier one of another folder', () => {
  const inOtherFolder = { ...FIRST, path: 'Pack/Batch/Series - 09.mkv' }

  expect(findFirstVersion(SECOND, [inOtherFolder, FIRST, SECOND])).toBe(FIRST)
  expect(findFirstVersion(SECOND, [inOtherFolder, SECOND])).toBe(inOtherFolder)
})
