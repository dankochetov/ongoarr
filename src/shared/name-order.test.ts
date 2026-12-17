import { expect, test } from 'bun:test'
import { compareInNameOrder } from './name-order'

function sortInNameOrder(paths: string[]): string[] {
  return paths.toSorted(compareInNameOrder)
}

test('a run of digits is compared as a number', () => {
  expect(sortInNameOrder(['Series - 10.mkv', 'Series - 9.mkv', 'Series - 100.mkv'])).toEqual([
    'Series - 9.mkv',
    'Series - 10.mkv',
    'Series - 100.mkv',
  ])
})

test('the comparison ignores the letter case', () => {
  expect(sortInNameOrder(['C.mkv', 'b.mkv', 'A.mkv'])).toEqual(['A.mkv', 'b.mkv', 'C.mkv'])
})

test('the full path is compared, so the files of one folder stay together', () => {
  expect(sortInNameOrder(['Pack/Season 10/01.mkv', 'Pack/Season 2/02.mkv', 'Pack/Season 2/01.mkv'])).toEqual([
    'Pack/Season 2/01.mkv',
    'Pack/Season 2/02.mkv',
    'Pack/Season 10/01.mkv',
  ])
})

test('a digit against another character is compared by its code unit', () => {
  // The point and the slash come before the digits.
  expect(sortInNameOrder(['Movie2.mkv', 'Movie.mkv'])).toEqual(['Movie.mkv', 'Movie2.mkv'])
  expect(sortInNameOrder(['Series2/a.mkv', 'Series/a.mkv'])).toEqual(['Series/a.mkv', 'Series2/a.mkv'])
  // The letters come after the digits.
  expect(sortInNameOrder(['Series a.mkv', 'Series 2.mkv'])).toEqual(['Series 2.mkv', 'Series a.mkv'])
})

test('two paths that are equal in the comparison keep the sequence of the torrent', () => {
  expect(sortInNameOrder(['b.mkv', 'A.MKV', 'a.mkv', 'x01.mkv', 'x1.mkv'])).toEqual([
    'A.MKV',
    'a.mkv',
    'b.mkv',
    'x01.mkv',
    'x1.mkv',
  ])
  expect(sortInNameOrder(['x1.mkv', 'x01.mkv', 'a.mkv', 'A.MKV'])).toEqual(['a.mkv', 'A.MKV', 'x1.mkv', 'x01.mkv'])
})

test('a run of digits that is longer than a safe integer is compared exactly', () => {
  expect(sortInNameOrder(['90071992547409930.mkv', '90071992547409929.mkv'])).toEqual([
    '90071992547409929.mkv',
    '90071992547409930.mkv',
  ])
})

test('letters are compared by their code units and not by a locale', () => {
  // A locale puts 'ä' next to 'a'. By code units it comes after 'z'.
  expect(sortInNameOrder(['ä.mkv', 'z.mkv', 'a.mkv'])).toEqual(['a.mkv', 'z.mkv', 'ä.mkv'])
})

test('a shorter path comes before a longer path with the same start', () => {
  expect(sortInNameOrder(['Series - 03 extra.mkv', 'Series - 03'])).toEqual(['Series - 03', 'Series - 03 extra.mkv'])
})
