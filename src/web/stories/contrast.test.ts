import { expect, test } from 'bun:test'
import { getContrastRatio } from './contrast'

test('black on white has the contrast 21 and the same color has 1', () => {
  expect(getContrastRatio('rgb(0, 0, 0)', 'rgb(255, 255, 255)')).toBeCloseTo(21, 5)
  expect(getContrastRatio('rgb(61, 220, 151)', 'rgb(61, 220, 151)')).toBeCloseTo(1, 5)
})

test.each([
  ['rgb(0 0 0)', 'rgb(255 255 255)'],
  ['rgba(0, 0, 0, 1)', 'rgb(255, 255, 255 / 100%)'],
])('the colors %s and %s are opaque', (first, second) => {
  expect(getContrastRatio(first, second)).toBeCloseTo(21, 5)
})

test.each([
  ['rgba(0, 0, 0, 0)', 'a transparent color'],
  ['rgba(61, 220, 151, 0.2)', 'a color with a low alpha'],
  ['rgb(61 220 151 / 50%)', 'a color with a percent alpha'],
  ['transparent', 'the word transparent'],
  ['color(srgb 0.2 0.8 0.5)', 'a color in another form'],
  ['oklch(0.8 0.1 150)', 'a color in another form'],
  ['', 'an empty text'],
])('the color "%s" (%s) gives an error that names the color', (color) => {
  expect(() => getContrastRatio(color, 'rgb(255, 255, 255)')).toThrow(`The color "${color}" is not fully opaque`)
  expect(() => getContrastRatio('rgb(255, 255, 255)', color)).toThrow(`The color "${color}" is not fully opaque`)
})
