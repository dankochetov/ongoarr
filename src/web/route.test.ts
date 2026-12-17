import { expect, test } from 'bun:test'
import { getSeriesDetailPath } from '../shared/detail-paths'
import { parseRoute } from './route'

test('each address gives its page', () => {
  expect(parseRoute('/')).toEqual({ page: 'onAir' })
  expect(parseRoute('/library')).toEqual({ page: 'library' })
  expect(parseRoute('/library/')).toEqual({ page: 'library' })
  expect(parseRoute('/library/series/101')).toEqual({ page: 'seriesDetail', seriesId: 101 })
  expect(parseRoute('/library/movies/7')).toEqual({ page: 'movieDetail', movieId: 7 })
})

test('the address of a detail page gives that detail page again', () => {
  expect(parseRoute(getSeriesDetailPath(202))).toEqual({ page: 'seriesDetail', seriesId: 202 })
})

test('an unknown address gives the main page', () => {
  for (const path of ['/settings', '/settings/', '/settings/keys', '/library/series', '/library/series/abc', '/library/books/1', '/library/series/1/x']) {
    expect(parseRoute(path)).toEqual({ page: 'onAir' })
  }
})
