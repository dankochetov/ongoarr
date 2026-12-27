import { expect, test } from 'bun:test'
import { getImageTagSentence } from './update-notice'

test('a patch release needs no new image tag', () => {
  expect(getImageTagSentence('0.1.2', '0.1.3')).toBeNull()
})

test('a new minor version needs the image tag of its minor version', () => {
  expect(getImageTagSentence('0.1.2', '0.2.0')).toBe('Change the image tag in compose.yml to 0.2 first.')
  expect(getImageTagSentence('0.9.4', '0.10.1')).toBe('Change the image tag in compose.yml to 0.10 first.')
})

test('a new major version needs the image tag of its major and minor version', () => {
  expect(getImageTagSentence('0.1.2', '1.0.0')).toBe('Change the image tag in compose.yml to 1.0 first.')
})

test('a version that does not parse gives no sentence', () => {
  expect(getImageTagSentence('0.1.2', 'next')).toBeNull()
})
