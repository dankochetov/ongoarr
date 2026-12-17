import { expect, test } from 'bun:test'
import { getSearchQueries } from './providers/provider'
import { getSearchTitles } from './search-queries'

const SERIES = {
  title: 'Moonlit Harbor',
  alternateTitles: ['Harbor of the Moon', 'Лунная гавань', 'Tsuki no Minato', 'Гавань'],
  isAnime: false,
  ownerTitles: [],
}

test('the first Cyrillic alternate title comes first, then the main title, then the other alternate titles', () => {
  expect(getSearchTitles(SERIES)).toEqual([
    'Лунная гавань',
    'Moonlit Harbor',
    'Harbor of the Moon',
    'Tsuki no Minato',
    'Гавань',
  ])
})

test('a search sends at most 3 queries, and no query holds a season or an episode number', () => {
  const queries = getSearchQueries(getSearchTitles(SERIES))

  expect(queries).toEqual(['Лунная гавань', 'Moonlit Harbor', 'Harbor of the Moon'])
  for (const query of queries) expect(query).not.toMatch(/\d/)
})

test('a title that differs only in letter case or punctuation is not repeated', () => {
  const item = {
    title: 'Moonlit Harbor',
    alternateTitles: ['Moonlit harbor!', 'MOONLIT HARBOR'],
    isAnime: false,
    ownerTitles: [],
  }

  expect(getSearchTitles(item)).toEqual(['Moonlit Harbor'])
})

test('an anime gets no Russian title from the alternate titles', () => {
  expect(getSearchTitles({ ...SERIES, isAnime: true })).toEqual([
    'Moonlit Harbor',
    'Harbor of the Moon',
    'Лунная гавань',
    'Tsuki no Minato',
    'Гавань',
  ])
})

test("the owner's search titles come first, then the Cyrillic alternate title, then the main title, in at most 3 queries", () => {
  const item = { ...SERIES, ownerTitles: ['Gavan Luny', 'Harbor at Night'] }

  expect(getSearchTitles(item).slice(0, 4)).toEqual(['Gavan Luny', 'Harbor at Night', 'Лунная гавань', 'Moonlit Harbor'])
  expect(getSearchQueries(getSearchTitles(item))).toEqual(['Gavan Luny', 'Harbor at Night', 'Лунная гавань'])
  expect(getSearchQueries(getSearchTitles({ ...SERIES, ownerTitles: ['Gavan Luny'] }))).toEqual([
    'Gavan Luny',
    'Лунная гавань',
    'Moonlit Harbor',
  ])
})

test("an owner's search title that repeats a title of the library takes the place of that title", () => {
  const item = { ...SERIES, ownerTitles: ['moonlit harbor'] }

  expect(getSearchQueries(getSearchTitles(item))).toEqual(['moonlit harbor', 'Лунная гавань', 'Harbor of the Moon'])
})

test('an anime sends its Russian title, then its romaji title, then the main title, in at most 3 queries', () => {
  const item = { ...SERIES, isAnime: true, russianTitle: 'Гавань под луной', romajiTitle: 'Tsuki no Minato' }

  expect(getSearchTitles(item).slice(0, 4)).toEqual(['Гавань под луной', 'Tsuki no Minato', 'Moonlit Harbor', 'Harbor of the Moon'])
  expect(getSearchQueries(getSearchTitles(item))).toEqual(['Гавань под луной', 'Tsuki no Minato', 'Moonlit Harbor'])
})

// The movie 'The Cat in the Hat' sent its Hebrew alternate title as a query, and kinozal answered with its newest
// releases. Tracker titles use only Latin and Cyrillic letters, so another script can neither match nor search.
test('an alternate title in a script other than Latin or Cyrillic is no search title', () => {
  const movie = {
    title: 'The Cat in the Hat',
    alternateTitles: ['O Gatola da Cartola', 'חתול תעלול הסרט', 'القط فى القبعه', 'Dr. Seuss\' The Cat in the Hat', 'เหมียวแคทใส่หมวกโก้'],
    isAnime: false,
    ownerTitles: [],
  }
  expect(getSearchTitles(movie)).toEqual(['The Cat in the Hat', 'O Gatola da Cartola', "Dr. Seuss' The Cat in the Hat"])
})
