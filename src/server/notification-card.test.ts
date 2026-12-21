import { expect, test } from 'bun:test'
import { Renderer } from '@takumi-rs/core'
import { drawCard } from './notification-card'
import type { CardContent } from './notification-content'

const CARD: CardContent = { color: '#3ddc97', status: 'Episodes 4-6', secondLine: 'Season 1', title: 'The Apothecary Diaries' }

function getJpegSize(bytes: Uint8Array): { width: number; height: number } {
  expect([bytes[0], bytes[1]]).toEqual([0xff, 0xd8])
  for (let index = 2; index < bytes.length; ) {
    const marker = bytes[index + 1]!
    const length = (bytes[index + 2]! << 8) | bytes[index + 3]!
    if (marker >= 0xc0 && marker <= 0xc2) {
      return { height: (bytes[index + 5]! << 8) | bytes[index + 6]!, width: (bytes[index + 7]! << 8) | bytes[index + 8]! }
    }
    index += 2 + length
  }
  throw new Error('The JPEG has no size.')
}

async function drawPlainImage(color: string): Promise<Uint8Array> {
  return new Renderer().render(`<div style="width:300px;height:450px;background:${color}"></div>`, { width: 300, height: 450, format: 'jpeg' })
}

test('a card without poster and backdrop is a JPEG of 1200 by 630', async () => {
  const bytes = await drawCard(CARD, { poster: null, backdrop: null })
  expect(getJpegSize(bytes)).toEqual({ width: 1200, height: 630 })
})

test('a card with a poster and a backdrop is a JPEG of 1200 by 630', async () => {
  const bytes = await drawCard(CARD, { poster: await drawPlainImage('#a33'), backdrop: await drawPlainImage('#33a') })
  expect(getJpegSize(bytes)).toEqual({ width: 1200, height: 630 })
})

test('two items with the same text and different posters give different cards', async () => {
  const red = await drawCard(CARD, { poster: await drawPlainImage('#e22'), backdrop: null })
  const blue = await drawCard(CARD, { poster: await drawPlainImage('#22e'), backdrop: null })
  const redAgain = await drawCard(CARD, { poster: await drawPlainImage('#e22'), backdrop: null })
  expect(Buffer.from(red).equals(Buffer.from(blue))).toBe(false)
  expect(Buffer.from(red).equals(Buffer.from(redAgain))).toBe(true)
})

test('two items with different titles give different cards', async () => {
  const first = await drawCard({ ...CARD, title: 'Tom and Jerry' }, { poster: null, backdrop: null })
  const second = await drawCard({ ...CARD, title: 'Nichijou' }, { poster: null, backdrop: null })
  expect(Buffer.from(first).equals(Buffer.from(second))).toBe(false)
})

test.each([
  ['an entity', 'Tom &amp; Jerry', 'Tom & Jerry'],
  ['a tag', 'Tom <i>and</i> Jerry', 'Tom and Jerry'],
  ['quotes', 'Tom "and" Jerry', 'Tom and Jerry'],
])('a title with %s is drawn as its own characters', async (_name, markup, meaning) => {
  const typed = await drawCard({ ...CARD, title: markup }, { poster: null, backdrop: null })
  const typedAgain = await drawCard({ ...CARD, title: markup }, { poster: null, backdrop: null })
  const parsed = await drawCard({ ...CARD, title: meaning }, { poster: null, backdrop: null })
  expect(Buffer.from(typed).equals(Buffer.from(typedAgain))).toBe(true)
  // If the markup were parsed, the picture would equal the picture of its meaning.
  expect(Buffer.from(typed).equals(Buffer.from(parsed))).toBe(false)
})

test('a panel without a poster draws the title in it', async () => {
  const withTitle = await drawCard(CARD, { poster: null, backdrop: null })
  const withoutTitle = await drawCard({ ...CARD, title: null }, { poster: null, backdrop: null })
  expect(Buffer.from(withTitle).equals(Buffer.from(withoutTitle))).toBe(false)
})

test('a card without a title and without a second line is drawn', async () => {
  const bytes = await drawCard({ color: '#ff7466', status: 'Import failed', secondLine: null, title: null }, { poster: null, backdrop: null })
  expect(getJpegSize(bytes)).toEqual({ width: 1200, height: 630 })
})
