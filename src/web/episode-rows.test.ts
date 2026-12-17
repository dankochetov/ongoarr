import { expect, test } from 'bun:test'
import type { PreviewAnswer } from './api'
import { getColumnSeasons, getPressAction } from './episode-rows'
import type { ColumnSeason } from './episode-rows'
import { applyMapperAction } from './mapper-actions'
import type { MapperAction } from './mapper-actions'
import { getMapperCounts } from './mapper-files'
import type { ArmedPort, MappedPreview, PressTarget } from './mapper-files'
import { SEASON_FOLDERS_PREVIEW, TOP_FOLDER, createLoadedMapper, getNumberedPath } from './stories/preview-fixture'

/** The fixture of the mapper state after the given actions of the owner. */
function getMapped(preview: PreviewAnswer, ...actions: MapperAction[]): MappedPreview {
  const { step } = actions.reduce(applyMapperAction, createLoadedMapper(preview))
  if (step.kind !== 'loaded') throw new Error('The mapper shows no rows.')
  return step
}

/** The number of linked files, the number of selected files and the conflict mark of one episode row. */
function getFacts(seasons: ColumnSeason[], code: string): [number, number, boolean] {
  const episode = seasons.flatMap((season) => season.episodes).find((candidate) => candidate.code === code)!
  return [episode.linkedFileCount, episode.selectedFileCount, episode.isConflict]
}

function getConflictCodes(seasons: ColumnSeason[]): string[] {
  const episodes = seasons.flatMap((season) => season.episodes)
  return episodes.filter((episode) => episode.isConflict).map((episode) => episode.code)
}

function toggleFile(numberText: string): MapperAction {
  return { kind: 'toggleFile', path: getNumberedPath(numberText) }
}

function setCode(numberText: string, text: string): MapperAction {
  return { kind: 'setCode', path: getNumberedPath(numberText), text }
}

test('the seasons 0, 9 and 10 stand in the order 9, 10, Specials', () => {
  const episodes: PreviewAnswer['episodes'] = [
    { seasonNumber: 10, episodeNumber: 1, code: 'S10E01', status: 'upcoming', absoluteNumber: 190 },
    { seasonNumber: 0, episodeNumber: 1, code: 'S00E01', status: 'have', absoluteNumber: null },
    { seasonNumber: 9, episodeNumber: 2, code: 'S09E02', status: 'missing', absoluteNumber: 169 },
    { seasonNumber: 9, episodeNumber: 1, code: 'S09E01', status: 'have', absoluteNumber: 168 },
  ]

  const seasons = getColumnSeasons(getMapped({ ...SEASON_FOLDERS_PREVIEW, files: [], episodes }))

  expect(seasons.map((season) => season.seasonNumber)).toEqual([9, 10, 0])
  expect(seasons[0]!.episodes.map((episode) => episode.code)).toEqual(['S09E01', 'S09E02'])
})

test('a series without episodes has no season', () => {
  expect(getColumnSeasons(getMapped({ ...SEASON_FOLDERS_PREVIEW, episodes: [] }))).toEqual([])
})

test('an episode row carries the episode of the preview answer', () => {
  const [seasonOne] = getColumnSeasons(getMapped(SEASON_FOLDERS_PREVIEW))

  expect(seasonOne!.episodes[2]).toEqual({
    seasonNumber: 1,
    episodeNumber: 3,
    code: 'S01E03',
    status: 'have',
    absoluteNumber: 3,
    linkedFileCount: 1,
    selectedFileCount: 0,
    isConflict: false,
  })
})

test('an episode row counts its linked files and the selected files among them', () => {
  const seasons = getColumnSeasons(getMapped(SEASON_FOLDERS_PREVIEW))

  // File 08 is ticked. The files 09 and 09v2 share an episode, and only file 09 is ticked.
  expect(getFacts(seasons, 'S02E08')).toEqual([1, 1, false])
  expect(getFacts(seasons, 'S02E09')).toEqual([2, 1, false])
  expect(getFacts(seasons, 'S02E06')).toEqual([1, 0, false])
  expect(getFacts(seasons, 'S02E10')).toEqual([0, 0, false])
})

test('a link made by hand counts for its new episodes and no longer for the old one', () => {
  const seasons = getColumnSeasons(getMapped(SEASON_FOLDERS_PREVIEW, setCode('07', 'S02E10-E11')))

  expect(getFacts(seasons, 'S02E07')).toEqual([0, 0, false])
  // The new episodes have not aired, so the rule 'tick after a change of links' ticks the file.
  expect(getFacts(seasons, 'S02E10')).toEqual([1, 1, false])
  expect(getFacts(seasons, 'S02E11')).toEqual([1, 1, false])
})

test('two selected files on one episode give the conflict mark to that episode alone', () => {
  const seasons = getColumnSeasons(getMapped(SEASON_FOLDERS_PREVIEW, toggleFile('09v2')))

  expect(getFacts(seasons, 'S02E09')).toEqual([2, 2, true])
  expect(getConflictCodes(seasons)).toEqual(['S02E09'])
})

test('the episodes column marks the same episodes that the filter Conflicts counts', () => {
  // Three ticked files on S02E09 and two ticked files on S02E08.
  const mapped = getMapped(SEASON_FOLDERS_PREVIEW, toggleFile('09v2'), setCode('07', 'S02E08-E09'))

  const seasons = getColumnSeasons(mapped)

  expect(getConflictCodes(seasons)).toEqual(['S02E08', 'S02E09'])
  expect(getFacts(seasons, 'S02E09')).toEqual([3, 3, true])
  expect(getMapperCounts(mapped).conflicts).toBe(2)
})

test('a season header counts its missing episodes and those of them that a selected file covers', () => {
  const getCounts = (...actions: MapperAction[]) =>
    getColumnSeasons(getMapped(SEASON_FOLDERS_PREVIEW, ...actions)).map((season) => [
      season.episodes.length,
      season.missingCount,
      season.coveredCount,
    ])

  // Sonarr has every episode of season 1. In season 2 the episodes 8 and 9 are missing.
  expect(getCounts()).toEqual([
    [12, 0, 0],
    [12, 2, 2],
  ])
  expect(getCounts(toggleFile('09'))).toEqual([
    [12, 0, 0],
    [12, 2, 1],
  ])
  expect(getCounts({ kind: 'selectNone' })).toEqual([
    [12, 0, 0],
    [12, 2, 0],
  ])
})

test('a missing episode with two selected files is covered one time', () => {
  const [, seasonTwo] = getColumnSeasons(getMapped(SEASON_FOLDERS_PREVIEW, toggleFile('09v2')))

  expect([seasonTwo!.missingCount, seasonTwo!.coveredCount]).toEqual([2, 2])
})

const FILE_07: ArmedPort = { kind: 'file', id: getNumberedPath('07') }
const TOP_FOLDER_PORT: ArmedPort = { kind: 'folder', id: TOP_FOLDER }
const S02E08: PressTarget = { kind: 'episode', episode: { seasonNumber: 2, episodeNumber: 8 } }
const SEASON_TWO: PressTarget = { kind: 'season', seasonNumber: 2 }

test('with nothing armed a press highlights an episode, and a press on a season header toggles its season', () => {
  expect(getPressAction(null, S02E08, false)).toEqual({ kind: 'highlightEpisode', code: 'S02E08' })
  expect(getPressAction(null, S02E08, true)).toEqual({ kind: 'highlightEpisode', code: 'S02E08' })
  expect(getPressAction(null, SEASON_TWO, false)).toEqual({ kind: 'toggleSeason', seasonNumber: 2 })
})

test('with an armed file a press on an episode links the file, and a press with Shift adds the episode', () => {
  const link = { path: getNumberedPath('07'), episode: { seasonNumber: 2, episodeNumber: 8 } }

  expect(getPressAction(FILE_07, S02E08, false)).toEqual({ kind: 'linkFile', ...link })
  expect(getPressAction(FILE_07, S02E08, true)).toEqual({ kind: 'addEpisode', ...link })
})

test('a press on a special names the special, with nothing armed and with an armed file', () => {
  const special = { seasonNumber: 0, episodeNumber: 3 }
  const target: PressTarget = { kind: 'episode', episode: special }

  expect(getPressAction(null, target, false)).toEqual({ kind: 'highlightEpisode', code: 'S00E03' })
  expect(getPressAction(FILE_07, target, false)).toEqual({
    kind: 'linkFile',
    path: getNumberedPath('07'),
    episode: special,
  })
})

test.each([
  ['an armed file on a season header', FILE_07, SEASON_TWO],
  ['an armed folder on an episode', TOP_FOLDER_PORT, S02E08],
  ['an armed folder on a season header', TOP_FOLDER_PORT, SEASON_TWO],
] as const)('a press with %s reports the armed row and the target', (_, armedPort, target) => {
  expect(getPressAction(armedPort, target, false)).toEqual({ kind: 'mapFromPort', port: armedPort, target })
  expect(getPressAction(armedPort, target, true)).toEqual({ kind: 'mapFromPort', port: armedPort, target })
})
