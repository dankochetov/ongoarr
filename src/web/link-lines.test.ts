import { expect, test } from 'bun:test'
import type { PreviewAnswer } from './api'
import {
  arePlacesEqual,
  findEndMarkerAt,
  getLineRowKey,
  getLinesDrawing,
  getLinkLines,
  getPreviewDrawing,
  parseLineRowKey,
} from './link-lines'
import type { Box, LinePlaces, LineRow, LinkLine } from './link-lines'
import { applyMapperAction } from './mapper-actions'
import type { MapperAction } from './mapper-actions'
import { SEASON_FOLDERS_PREVIEW, TOP_FOLDER, createLoadedMapper, getNumberedPath } from './stories/preview-fixture'

const SEASON_ONE = `${TOP_FOLDER}/Season 1`
const EVERY_FOLDER = new Set([TOP_FOLDER, `${TOP_FOLDER}/Extras`, `${TOP_FOLDER}/Fonts`, SEASON_ONE])

/** The lines of the fixture of the mapper state after the given actions of the owner. */
function getLines(
  actions: MapperAction[] = [],
  expandedFolderIds: ReadonlySet<string> = EVERY_FOLDER,
  preview: PreviewAnswer = SEASON_FOLDERS_PREVIEW,
): LinkLine[] {
  const { step } = actions.reduce(applyMapperAction, createLoadedMapper(preview))
  if (step.kind !== 'loaded') throw new Error('The mapper shows no rows.')
  return getLinkLines(step, expandedFolderIds)
}

/** The episode and the state of each line of the file with the number text in its name, such as '08'. */
function getStates(lines: LinkLine[], numberText: string): [string, string][] {
  const linesOfFile = lines.filter((line) => line.path === getNumberedPath(numberText))
  return linesOfFile.map((line) => [line.code, line.state])
}

function toggleFile(numberText: string): MapperAction {
  return { kind: 'toggleFile', path: getNumberedPath(numberText) }
}

function setCode(numberText: string, text: string): MapperAction {
  return { kind: 'setCode', path: getNumberedPath(numberText), text }
}

test('every link has one line for each of its episodes, in the name order of the files', () => {
  const lines = getLines()

  // Ten files with bare numbers of season 2, with the second version, and then the 12 files of the folder.
  expect(lines).toHaveLength(22)
  expect(lines.slice(0, 3).map((line) => [line.path, line.code])).toEqual([
    [getNumberedPath('01'), 'S02E01'],
    [getNumberedPath('02'), 'S02E02'],
    [getNumberedPath('03'), 'S02E03'],
  ])
  expect(lines.at(-1)).toMatchObject({ path: `${SEASON_ONE}/Moonlit Harbor S01E12 [1080p].mkv`, code: 'S01E12' })
})

test('a line has the state of its file for that episode', () => {
  const lines = getLines()

  expect(getStates(lines, '08')).toEqual([['S02E08', 'downloads']])
  expect(getStates(lines, '01')).toEqual([['S02E01', 'inSonarr']])
  // A running job covers the episode of file 06, and the second version is not ticked.
  expect(getStates(lines, '06')).toEqual([['S02E06', 'notSelected']])
  expect(getStates(lines, '09v2')).toEqual([['S02E09', 'notSelected']])
})

test('the line of a ticked file to an episode that has not aired has the state for it', () => {
  expect(getStates(getLines([setCode('07', 'S02E11')]), '07')).toEqual([['S02E11', 'notAired']])
})

test('the lines of two ticked files to one episode have the state for a conflict', () => {
  const lines = getLines([toggleFile('09v2')])

  expect(getStates(lines, '09')).toEqual([['S02E09', 'conflict']])
  expect(getStates(lines, '09v2')).toEqual([['S02E09', 'conflict']])
  expect(getStates(lines, '08')).toEqual([['S02E08', 'downloads']])
})

test('one file with two episodes has two lines, and each line has the state for its own episode', () => {
  // File 08 is ticked. It shares S02E09 with the ticked file 09, and S02E10 has not aired.
  const lines = getLines([setCode('08', 'S02E09-E10')])

  expect(getStates(lines, '08')).toEqual([
    ['S02E09', 'conflict'],
    ['S02E10', 'notAired'],
  ])
})

test('one file with episodes across a season end has a line into each season', () => {
  const lines = getLines([setCode('07', 'S01E12-S02E01')])

  expect(getStates(lines, '07')).toEqual([
    ['S01E12', 'inSonarr'],
    ['S02E01', 'inSonarr'],
  ])
  const ends = lines.filter((line) => line.path === getNumberedPath('07')).map((line) => line.end)
  expect(ends).toEqual([
    { kind: 'episode', id: 'S01E12' },
    { kind: 'episode', id: 'S02E01' },
  ])
})

test('a line starts at the row of its file and ends at the row of its episode', () => {
  const line = getLines().find((candidate) => candidate.code === 'S01E03')!

  expect(line.start).toEqual({ kind: 'file', id: `${SEASON_ONE}/Moonlit Harbor S01E03 [1080p].mkv` })
  expect(line.end).toEqual({ kind: 'episode', id: 'S01E03' })
})

test('a line of a file in a collapsed folder starts at the row of that folder', () => {
  const lines = getLines([], new Set([TOP_FOLDER]))

  expect(lines.find((line) => line.code === 'S01E03')!.start).toEqual({ kind: 'folder', id: SEASON_ONE })
  expect(lines.find((line) => line.code === 'S02E08')!.start).toEqual({ kind: 'file', id: getNumberedPath('08') })
})

test('a collapsed folder hides the folders in it, so the line starts at the folder that has a row', () => {
  // The folder 'Season 1' is expanded for later, and the top folder above it is collapsed.
  const lines = getLines([], new Set([SEASON_ONE]))

  expect(lines).toHaveLength(22)
  for (const line of lines) expect(line.start).toEqual({ kind: 'folder', id: TOP_FOLDER })
})

test('a line of an episode in a collapsed season ends at the header of that season', () => {
  const lines = getLines([{ kind: 'toggleSeason', seasonNumber: 2 }])

  expect(lines.find((line) => line.code === 'S02E08')!.end).toEqual({ kind: 'season', id: 2 })
  expect(lines.find((line) => line.code === 'S01E03')!.end).toEqual({ kind: 'episode', id: 'S01E03' })
})

test('a file that the filter hides has no line', () => {
  const lines = getLines([{ kind: 'setFilter', filter: 'missing' }])

  expect(lines.map((line) => [line.path, line.code])).toEqual([
    [getNumberedPath('08'), 'S02E08'],
    [getNumberedPath('09'), 'S02E09'],
  ])
})

test('a link to an episode that the episode list does not hold has no line', () => {
  expect(getLines([], EVERY_FOLDER, { ...SEASON_FOLDERS_PREVIEW, episodes: [] })).toEqual([])
})

test('a file and a folder with the same id have different keys', () => {
  expect(getLineRowKey({ kind: 'file', id: 'Pack' })).not.toBe(getLineRowKey({ kind: 'folder', id: 'Pack' }))
})

test.each<LineRow>([
  { kind: 'file', id: 'Pack/Series: 01.mkv' },
  { kind: 'folder', id: 'Pack' },
  { kind: 'episode', id: 'S02E08' },
  { kind: 'season', id: 0 },
  { kind: 'season', id: 12 },
])('the key of the row %o gives the same row back', (row) => {
  expect(parseLineRowKey(getLineRowKey(row))).toEqual(row)
})

// These places stand in for the boxes that the lines view measures on the screen, because only a browser can
// measure them. The view is 1000 px wide. The lists of both columns show the part from 44 px to 444 px, and the
// middle column lies between them, from 400 px to 568 px.
const FILE_LIST: Box = { left: 0, top: 44, right: 400, bottom: 444 }
const EPISODE_LIST: Box = { left: 568, top: 44, right: 1000, bottom: 444 }

/** The box of a port of 16 by 16 px around a center. */
function createPort(x: number, y: number): Box {
  return { left: x - 8, top: y - 8, right: x + 8, bottom: y + 8 }
}

/** A line from the row of a file to the row of an episode. Its file is ticked, and its episode is missing. */
function createLine(path: string, code: string, fields: Partial<LinkLine> = {}): LinkLine {
  const rows = { start: { kind: 'file', id: path }, end: { kind: 'episode', id: code } } as const
  return { path, code, state: 'downloads', ...rows, ...fields }
}

type RowKind = LineRow['kind']

/**
 * The places with a port for each given row. A row is given by its kind, by its id and by the y of the center of
 * its port. The ports of the file column stand at x 368, and the ports of the episodes column stand at x 584.
 */
function createPlaces(rows: Partial<Record<RowKind, Record<string, number>>>): LinePlaces {
  const ports = (Object.keys(rows) as RowKind[]).flatMap((kind) =>
    Object.entries(rows[kind]!).map(([id, y]) => {
      const x = kind === 'file' || kind === 'folder' ? 368 : 584
      const row: LineRow = kind === 'season' ? { kind, id: Number(id) } : { kind, id }
      return [getLineRowKey(row), createPort(x, y)]
    }),
  )
  return { ports: Object.fromEntries(ports), fileList: FILE_LIST, episodeList: EPISODE_LIST, seasonHeaders: [] }
}

test('a line runs from the center of the port of its file to the center of the port of its episode', () => {
  const places = createPlaces({ file: { 'a.mkv': 100 }, episode: { S01E01: 200 } })

  const { lines, hiddenRows } = getLinesDrawing([createLine('a.mkv', 'S01E01')], places, null)

  expect(lines).toEqual([
    {
      path: 'a.mkv',
      code: 'S01E01',
      state: 'downloads',
      from: { x: 368, y: 100 },
      to: { x: 584, y: 200 },
      isCut: false,
      hasEndMarker: true,
      isHighlighted: false,
    },
  ])
  expect(hiddenRows).toEqual({
    files: { up: { count: 0, nearestRow: null }, down: { count: 0, nearestRow: null } },
    episodes: { up: { count: 0, nearestRow: null }, down: { count: 0, nearestRow: null } },
  })
})

test('a line whose file is scrolled out of view starts at the edge of the file column and keeps its end marker', () => {
  const lines = [createLine('above.mkv', 'S01E01'), createLine('below.mkv', 'S01E02')]
  const places = createPlaces({ file: { 'above.mkv': 20, 'below.mkv': 500 }, episode: { S01E01: 100, S01E02: 136 } })

  const drawing = getLinesDrawing(lines, places, null)

  // The line stays 4 px inside the visible part of the list.
  expect(drawing.lines.map(({ from, isCut, hasEndMarker }) => [from, isCut, hasEndMarker])).toEqual([
    [{ x: 400, y: 48 }, true, true],
    [{ x: 400, y: 440 }, true, true],
  ])
  expect(drawing.hiddenRows.files).toEqual({
    up: { count: 1, nearestRow: { kind: 'file', id: 'above.mkv' } },
    down: { count: 1, nearestRow: { kind: 'file', id: 'below.mkv' } },
  })
})

test('a line whose episode is scrolled out of view ends at the edge of its column and has no end marker', () => {
  const lines = [createLine('a.mkv', 'S01E01'), createLine('b.mkv', 'S01E30')]
  const places = createPlaces({ file: { 'a.mkv': 100, 'b.mkv': 152 }, episode: { S01E01: 10, S01E30: 460 } })

  const drawing = getLinesDrawing(lines, places, null)

  expect(drawing.lines.map(({ to, isCut, hasEndMarker }) => [to, isCut, hasEndMarker])).toEqual([
    [{ x: 568, y: 48 }, true, false],
    [{ x: 568, y: 440 }, true, false],
  ])
  expect(drawing.hiddenRows.episodes).toEqual({
    up: { count: 1, nearestRow: { kind: 'episode', id: 'S01E01' } },
    down: { count: 1, nearestRow: { kind: 'episode', id: 'S01E30' } },
  })
})

test('a file row with the center of its port at the edge of its list is still visible', () => {
  const lines = [createLine('a.mkv', 'S01E01'), createLine('b.mkv', 'S01E02')]
  const places = createPlaces({ file: { 'a.mkv': 44, 'b.mkv': 444 }, episode: { S01E01: 100, S01E02: 136 } })

  const drawn = getLinesDrawing(lines, places, null).lines

  expect(drawn.map(({ from, isCut }) => [from, isCut])).toEqual([
    [{ x: 368, y: 44 }, false],
    [{ x: 368, y: 444 }, false],
  ])
})

test('an episode row is visible only when its whole end marker lies inside the list', () => {
  // An end marker reaches 7 px from its center, and the list shows the part from 44 px to 444 px.
  const lines = [
    createLine('a.mkv', 'S01E01'),
    createLine('b.mkv', 'S01E02'),
    createLine('c.mkv', 'S01E11'),
    createLine('d.mkv', 'S01E12'),
  ]
  const places = createPlaces({
    file: { 'a.mkv': 100, 'b.mkv': 152, 'c.mkv': 204, 'd.mkv': 256 },
    episode: { S01E01: 50, S01E02: 51, S01E11: 437, S01E12: 438 },
  })

  const drawing = getLinesDrawing(lines, places, null)

  expect(drawing.lines.map(({ to, hasEndMarker }) => [to, hasEndMarker])).toEqual([
    [{ x: 568, y: 50 }, false],
    [{ x: 584, y: 51 }, true],
    [{ x: 584, y: 437 }, true],
    [{ x: 568, y: 438 }, false],
  ])
  expect(drawing.hiddenRows.episodes).toEqual({
    up: { count: 1, nearestRow: { kind: 'episode', id: 'S01E01' } },
    down: { count: 1, nearestRow: { kind: 'episode', id: 'S01E12' } },
  })
})

test('an episode row under a sticky season header is not visible, and its line does not reach the header', () => {
  const places: LinePlaces = {
    ...createPlaces({ file: { 'a.mkv': 100, 'b.mkv': 152 }, episode: { S01E03: 70, S01E04: 106 } }),
    // The header of season 1 sticks to the top of the list and covers the row of S01E03.
    seasonHeaders: [{ left: 576, top: 44, right: 992, bottom: 88 }],
  }

  const drawing = getLinesDrawing([createLine('a.mkv', 'S01E03'), createLine('b.mkv', 'S01E04')], places, null)

  expect(drawing.lines.map(({ to, hasEndMarker }) => [to, hasEndMarker])).toEqual([
    [{ x: 568, y: 70 }, false],
    [{ x: 584, y: 106 }, true],
  ])
  expect(drawing.hiddenRows.episodes.up).toEqual({ count: 1, nearestRow: { kind: 'episode', id: 'S01E03' } })
})

test('an episode row whose end marker would touch the sticky season header is not visible', () => {
  const places: LinePlaces = {
    ...createPlaces({
      file: { 'a.mkv': 100, 'b.mkv': 152, 'c.mkv': 204 },
      episode: { S01E03: 90, S01E04: 94, S01E05: 95 },
    }),
    // The header ends at 88 px. An end marker reaches 7 px from its center, so only the last row is clear of it.
    seasonHeaders: [{ left: 576, top: 44, right: 992, bottom: 88 }],
  }
  const lines = [createLine('a.mkv', 'S01E03'), createLine('b.mkv', 'S01E04'), createLine('c.mkv', 'S01E05')]

  const drawing = getLinesDrawing(lines, places, null)

  expect(drawing.lines.map(({ to, hasEndMarker }) => [to, hasEndMarker])).toEqual([
    [{ x: 568, y: 90 }, false],
    [{ x: 568, y: 94 }, false],
    [{ x: 584, y: 95 }, true],
  ])
  expect(drawing.hiddenRows.episodes.up).toEqual({ count: 2, nearestRow: { kind: 'episode', id: 'S01E04' } })
})

test('the header of a collapsed season is visible only when its whole end marker lies inside the list', () => {
  const lines = [
    createLine('a.mkv', 'S02E03', { end: { kind: 'season', id: 2 } }),
    createLine('b.mkv', 'S03E01', { end: { kind: 'season', id: 3 } }),
  ]
  const places = createPlaces({ file: { 'a.mkv': 100, 'b.mkv': 152 }, season: { 2: 437, 3: 440 } })

  const drawing = getLinesDrawing(lines, places, null)

  expect(drawing.lines.map(({ to, hasEndMarker }) => [to, hasEndMarker])).toEqual([
    [{ x: 584, y: 437 }, true],
    [{ x: 568, y: 440 }, false],
  ])
  expect(drawing.hiddenRows.episodes.down).toEqual({ count: 1, nearestRow: { kind: 'season', id: 3 } })
})

test('a line to a collapsed season ends with its end marker at the port of the season header', () => {
  const line = createLine('a.mkv', 'S02E03', { end: { kind: 'season', id: 2 } })
  const places: LinePlaces = {
    ...createPlaces({ file: { 'a.mkv': 100 }, season: { 2: 110 } }),
    seasonHeaders: [{ left: 576, top: 88, right: 992, bottom: 132 }],
  }

  const [drawn] = getLinesDrawing([line], places, null).lines

  expect([drawn!.to, drawn!.isCut, drawn!.hasEndMarker]).toEqual([{ x: 584, y: 110 }, false, true])
})

test('a pill counts each file and each episode one time, and it names the nearest hidden row', () => {
  // File a has two episodes. The three hidden episode rows above stand at 30 px, 10 px and -26 px.
  const lines = [
    createLine('a.mkv', 'S01E01'),
    createLine('a.mkv', 'S01E02'),
    createLine('b.mkv', 'S01E02'),
    createLine('c.mkv', 'S01E03'),
    createLine('d.mkv', 'S01E09'),
  ]
  const places = createPlaces({
    file: { 'a.mkv': -60, 'b.mkv': -8, 'c.mkv': 100, 'd.mkv': 480 },
    episode: { S01E01: -26, S01E02: 10, S01E03: 30, S01E09: 246 },
  })

  const { hiddenRows } = getLinesDrawing(lines, places, null)

  expect(hiddenRows).toEqual({
    files: {
      up: { count: 2, nearestRow: { kind: 'file', id: 'b.mkv' } },
      down: { count: 1, nearestRow: { kind: 'file', id: 'd.mkv' } },
    },
    episodes: {
      up: { count: 3, nearestRow: { kind: 'episode', id: 'S01E03' } },
      down: { count: 0, nearestRow: null },
    },
  })
})

test('the files of a collapsed folder that is scrolled out of view count as files, and the row is the folder', () => {
  const folder = { kind: 'folder', id: 'Pack/Season 1' } as const
  const lines = [
    createLine('Pack/Season 1/a.mkv', 'S01E01', { start: folder }),
    createLine('Pack/Season 1/b.mkv', 'S01E02', { start: folder }),
    createLine('Pack/Season 1/c.mkv', 'S01E03', { start: folder }),
  ]
  const places = createPlaces({
    folder: { 'Pack/Season 1': 470 },
    episode: { S01E01: 100, S01E02: 136, S01E03: 172 },
  })

  const { hiddenRows } = getLinesDrawing(lines, places, null)

  expect(hiddenRows.files.down).toEqual({ count: 3, nearestRow: folder })
})

test('a line stands out with the row of its file, with the row of its episode and with the row where it starts', () => {
  const folder = { kind: 'folder', id: 'Pack' } as const
  const lines = [
    createLine('a.mkv', 'S01E01'),
    createLine('a.mkv', 'S01E02'),
    createLine('b.mkv', 'S01E02'),
    createLine('Pack/c.mkv', 'S01E03', { start: folder }),
  ]
  const places = createPlaces({
    file: { 'a.mkv': 100, 'b.mkv': 152 },
    folder: { Pack: 204 },
    episode: { S01E01: 100, S01E02: 136, S01E03: 172 },
  })
  const getHighlights = (row: LineRow | null) => {
    const standOutKey = row === null ? null : getLineRowKey(row)
    return getLinesDrawing(lines, places, standOutKey).lines.map((line) => line.isHighlighted)
  }

  expect(getHighlights({ kind: 'file', id: 'a.mkv' })).toEqual([true, true, false, false])
  expect(getHighlights({ kind: 'episode', id: 'S01E02' })).toEqual([false, true, true, false])
  expect(getHighlights(folder)).toEqual([false, false, false, true])
  expect(getHighlights({ kind: 'file', id: 'without-a-link.mkv' })).toEqual([false, false, false, false])
  expect(getHighlights(null)).toEqual([false, false, false, false])
})

test('the lines of selected files are drawn last, so that their end markers lie on top', () => {
  const lines = [
    createLine('a.mkv', 'S01E01', { state: 'downloads' }),
    createLine('b.mkv', 'S01E01', { state: 'notSelected' }),
    createLine('c.mkv', 'S01E02', { state: 'conflict' }),
    createLine('d.mkv', 'S01E02', { state: 'inSonarr' }),
    createLine('e.mkv', 'S01E03', { state: 'notAired' }),
  ]
  const places = createPlaces({
    file: { 'a.mkv': 100, 'b.mkv': 152, 'c.mkv': 204, 'd.mkv': 256, 'e.mkv': 308 },
    episode: { S01E01: 100, S01E02: 136, S01E03: 172 },
  })

  const drawn = getLinesDrawing(lines, places, null).lines

  expect(drawn.map((line) => line.path)).toEqual(['b.mkv', 'd.mkv', 'a.mkv', 'c.mkv', 'e.mkv'])
})

test('a line whose row has no port on the screen is not drawn', () => {
  const places = createPlaces({ file: { 'a.mkv': 100 }, episode: { S01E01: 100 } })
  const lines = [createLine('a.mkv', 'S01E01'), createLine('a.mkv', 'S01E02'), createLine('b.mkv', 'S01E01')]

  const drawn = getLinesDrawing(lines, places, null).lines

  expect(drawn.map((line) => [line.path, line.code])).toEqual([['a.mkv', 'S01E01']])
})

test('a preview line runs between the ports of its two rows, and a row out of view cuts it like a line', () => {
  const places = createPlaces({ folder: { Pack: 100 }, episode: { S01E01: 200, S01E02: 500 } })
  const previewLines = [
    { start: { kind: 'folder', id: 'Pack' }, end: { kind: 'episode', id: 'S01E01' } },
    { start: { kind: 'folder', id: 'Pack' }, end: { kind: 'episode', id: 'S01E02' } },
  ] as const

  const lines = getPreviewDrawing(previewLines, places)

  expect(lines.map(({ from, to }) => [from, to])).toEqual([
    [{ x: 368, y: 100 }, { x: 584, y: 200 }],
    [{ x: 368, y: 100 }, { x: 568, y: 440 }],
  ])
})

test('an end marker is found within a target of 24 px, and the line on top wins where two markers meet', () => {
  const places = createPlaces({ file: { 'a.mkv': 100, 'b.mkv': 130 }, episode: { S01E01: 200 } })
  const { lines } = getLinesDrawing(
    [createLine('a.mkv', 'S01E01', { state: 'downloads' }), createLine('b.mkv', 'S01E01', { state: 'notSelected' })],
    places,
    null,
  )

  // Both markers stand at the center of the port of the episode, (584, 200).
  expect(findEndMarkerAt(lines, { x: 584, y: 200 })?.path).toBe('a.mkv')
  expect(findEndMarkerAt(lines, { x: 594, y: 206 })?.code).toBe('S01E01')
  expect(findEndMarkerAt(lines, { x: 572, y: 200 })?.code).toBe('S01E01')
  expect(findEndMarkerAt(lines, { x: 597, y: 200 })).toBeUndefined()
  expect(findEndMarkerAt(lines, { x: 584, y: 213 })).toBeUndefined()
})

test('a line whose episode is scrolled out of view has no end marker to find', () => {
  const places = createPlaces({ file: { 'a.mkv': 100 }, episode: { S01E01: 500 } })
  const { lines } = getLinesDrawing([createLine('a.mkv', 'S01E01')], places, null)

  expect(findEndMarkerAt(lines, lines[0]!.to)).toBeUndefined()
})

test('a measurement that finds every row, list and season header at its place is equal to the one before', () => {
  const rows = { file: { 'a.mkv': 100 }, episode: { S01E01: 200, S01E02: 240 } }
  const places = { ...createPlaces(rows), seasonHeaders: [createPort(584, 20)] }

  expect(arePlacesEqual(places, { ...createPlaces(rows), seasonHeaders: [createPort(584, 20)] })).toBe(true)
  expect(arePlacesEqual(null, null)).toBe(true)
})

test('a row at a new place, a new row, a new header or a missing list makes the measurements differ', () => {
  const places = createPlaces({ file: { 'a.mkv': 100 }, episode: { S01E01: 200 } })

  expect(arePlacesEqual(places, createPlaces({ file: { 'a.mkv': 100 }, episode: { S01E01: 201 } }))).toBe(false)
  expect(arePlacesEqual(places, createPlaces({ file: { 'a.mkv': 100 }, episode: { S01E02: 200 } }))).toBe(false)
  const withSecondRow = createPlaces({ file: { 'a.mkv': 100 }, episode: { S01E01: 200, S01E02: 240 } })
  expect(arePlacesEqual(places, withSecondRow)).toBe(false)
  expect(arePlacesEqual(places, { ...places, seasonHeaders: [createPort(584, 20)] })).toBe(false)
  expect(arePlacesEqual(places, { ...places, episodeList: { ...EPISODE_LIST, bottom: EPISODE_LIST.bottom - 1 } })).toBe(
    false,
  )
  expect(arePlacesEqual(places, null)).toBe(false)
})
