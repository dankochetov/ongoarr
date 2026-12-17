import { expect, test } from 'bun:test'
import { removeSecrets } from './secrets'

const sonarrApiKey = '3f9a1c0de5b84c7a9d2e6f1b0a4c8e77'
const qbittorrentPassword = 'correct horse & battery'
const jackettApiKey = 'k9x2m4q8w1z7r5t3v6y0b8n4c2j1h5g3'
const secrets = [sonarrApiKey, qbittorrentPassword, jackettApiKey]

test('a cleaned text does not contain the Jackett API key of a failed download link', () => {
  const text = `The download of http://jackett:9117/dl/exampletracker/?jackett_apikey=${jackettApiKey}&path=aW52ZW50ZWQ&file=Moonlit+Harbor failed: the tracker answered 404.`

  const cleaned = removeSecrets(text, secrets)

  expect(cleaned).toBe(
    'The download of http://jackett:9117/dl/exampletracker/?jackett_apikey=[secret]&path=aW52ZW50ZWQ&file=Moonlit+Harbor failed: the tracker answered 404.',
  )
})

test('a cleaned text does not contain the Sonarr API key', () => {
  const text = `Sonarr answered 401 to /api/v3/series: {"error": "The key ${sonarrApiKey} is not valid"}`

  const cleaned = removeSecrets(text, secrets)

  expect(cleaned).toBe('Sonarr answered 401 to /api/v3/series: {"error": "The key [secret] is not valid"}')
})

test('a cleaned text does not contain the qBittorrent password, plain or encoded for a link or for a form', () => {
  const text =
    'qBittorrent refused "correct horse & battery", ?password=correct%20horse%20%26%20battery and username=admin&password=correct+horse+%26+battery'

  const cleaned = removeSecrets(text, secrets)

  expect(cleaned).toBe('qBittorrent refused "[secret]", ?password=[secret] and username=admin&password=[secret]')
})

test('a secret that contains a shorter secret leaves no part of itself', () => {
  const cleaned = removeSecrets('The key is abcdef123456.', ['abcdef', 'abcdef123456'])

  expect(cleaned).toBe('The key is [secret].')
})

test('a text without a secret value stays unchanged', () => {
  expect(removeSecrets('Sonarr imported nothing.', secrets)).toBe('Sonarr imported nothing.')
})
