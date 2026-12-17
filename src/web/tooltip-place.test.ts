import { expect, test } from 'bun:test'
import { getTooltipPlace } from './tooltip-place'

const WINDOW_WIDTH = 1440
const TOOLTIP = { width: 200, height: 50 }

test('the tooltip stands above the middle of its target with 8 px distance', () => {
  const target = { left: 600, right: 628, top: 300, bottom: 332 }

  expect(getTooltipPlace(target, TOOLTIP, WINDOW_WIDTH)).toEqual({ left: 514, top: 242 })
})

test('the tooltip stands below its target when the space above is too small', () => {
  // The tooltip needs 50 px and two distances of 8 px above the target, which is 66 px.
  const targetWithTooLittleSpace = { left: 600, right: 628, top: 65, bottom: 97 }
  const targetWithEnoughSpace = { left: 600, right: 628, top: 66, bottom: 98 }

  expect(getTooltipPlace(targetWithTooLittleSpace, TOOLTIP, WINDOW_WIDTH)).toEqual({ left: 514, top: 105 })
  expect(getTooltipPlace(targetWithEnoughSpace, TOOLTIP, WINDOW_WIDTH)).toEqual({ left: 514, top: 8 })
})

test('the tooltip keeps 8 px distance to the left edge of the window', () => {
  expect(getTooltipPlace({ left: 0, right: 28, top: 300, bottom: 332 }, TOOLTIP, WINDOW_WIDTH).left).toBe(8)
})

test('the tooltip keeps 8 px distance to the right edge of the window', () => {
  expect(getTooltipPlace({ left: 1412, right: 1440, top: 300, bottom: 332 }, TOOLTIP, WINDOW_WIDTH).left).toBe(1232)
})
