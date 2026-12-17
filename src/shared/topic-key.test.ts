import { expect, test } from 'bun:test'
import { getTopicKey } from './topic-key'

test('the key is the label before the top-level domain, a colon and the topic id', () => {
  expect(getTopicKey('https://rutracker.org/forum/viewtopic.php?t=6877836')).toBe('rutracker:6877836')
})

test('the same topic on two domains gives one key', () => {
  expect(getTopicKey('https://kinozal.tv/details.php?id=2145828')).toBe('kinozal:2145828')
  expect(getTopicKey('https://kinozal.guru/details.php?id=2145828')).toBe('kinozal:2145828')
})

test('a topic link and the download link of the same topic give one key', () => {
  expect(getTopicKey('https://rutracker.org/forum/dl.php?t=6877836')).toBe('rutracker:6877836')
})

test('a host with a sub-domain gives the same key as the host without it', () => {
  expect(getTopicKey('https://forum.rutracker.org/forum/viewtopic.php?t=6877836')).toBe('rutracker:6877836')
})

test('the parameter t is read before the parameter id when both are numbers', () => {
  expect(getTopicKey('https://exampletracker.org/topic?id=9&t=10')).toBe('exampletracker:10')
})

test('an empty parameter t is skipped, and a numeric id is used', () => {
  expect(getTopicKey('https://exampletracker.org/topic?t=&id=5')).toBe('exampletracker:5')
})

test('an empty parameter t before a numeric parameter t counts like an absent one', () => {
  expect(getTopicKey('https://exampletracker.org/topic?t=&t=5&id=9')).toBe('exampletracker:5')
})

test('a parameter t that is no number is skipped, and a numeric id is used', () => {
  expect(getTopicKey('https://exampletracker.org/topic?t=latest&id=5')).toBe('exampletracker:5')
})

test.each([
  ['a Jackett download link', 'http://jackett:9117/dl/exampletracker/?jackett_apikey=k9x2m4q8&path=aW52ZW50ZWQ&file=x'],
  ['a missing value', undefined],
  ['a stored empty value', null],
  ['an empty text', ''],
  ['a text that is no URL', 'Moonlit Harbor S02 1080p'],
  ['a link without a scheme', 'rutracker.org/forum/viewtopic.php?t=6877836'],
  ['a magnet link', 'magnet:?xt=urn:btih:6df940d4d7a9b2ee26f994fb5a2ada787be46b5c&id=5'],
  ['a host with one label', 'http://tracker/viewtopic.php?t=5'],
  ['an id that is no number', 'https://exampletracker.org/topic?id=abc'],
  ['a link without a topic id', 'https://exampletracker.org/forum/index.php'],
])('%s gives no key and no error', (_description, link) => {
  expect(getTopicKey(link)).toBeNull()
})
