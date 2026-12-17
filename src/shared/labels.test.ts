import { expect, test } from 'bun:test'
import { getLabels } from './labels'

test('two sources of one site carry the rank in their labels, and a source alone on its site has its site name', () => {
  const labels = getLabels([
    { id: 11, siteName: 'rutracker', rank: 1 },
    { id: 12, siteName: 'nyaa', rank: 2 },
    { id: 13, siteName: 'rutracker', rank: 3 },
  ])

  expect([...labels]).toEqual([
    [11, 'rutracker #1'],
    [12, 'nyaa'],
    [13, 'rutracker #3'],
  ])
})

test('one source has its site name as the label', () => {
  const labels = getLabels([{ id: 11, siteName: 'rutracker', rank: 1 }])

  expect([...labels]).toEqual([[11, 'rutracker']])
})
