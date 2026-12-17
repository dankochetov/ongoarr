import { expect, test } from 'bun:test'
import { createEpisode } from '../shared/episodes.fixture'
import { OwnerError } from './errors'
import { buildImportCheck, getImportResult, runImport, runMovieImport, getImportPlan } from './import'
import { UPGRADE_REJECTIONS } from './import-rejections.fixture'
import type { ImportCheckAnswer, ImportCalls, MovieImportCalls, MovieImportCheck, MovieImportCommand } from './import'
import { parseStoredFiles } from './jobs'

const SAVE_PATH = '/downloads/ongoarr'
const FOLDER = 'Moonlit Harbor S02 1080p'
const FILE_03 = { name: `${FOLDER}/Moonlit Harbor - 03.mkv`, code: 'S02E03', episode_ids: [2003] }
const FILE_04 = { name: `${FOLDER}/Moonlit Harbor - 04.mkv`, code: 'S02E04', episode_ids: [2004] }
const PATH_03 = '/downloads/ongoarr/Moonlit Harbor S02 1080p/Moonlit Harbor - 03.mkv'
const PATH_04 = '/downloads/ongoarr/Moonlit Harbor S02 1080p/Moonlit Harbor - 04.mkv'

const UNKNOWN_QUALITY = { quality: { id: 0, name: 'Unknown' }, revision: { version: 1, real: 0, isRepack: false } }
const UNKNOWN_LANGUAGE = { id: 0, name: 'Unknown' }
const WEBDL_1080P = {
  quality: { id: 3, name: 'WEBDL-1080p', source: 'web', resolution: 1080 },
  revision: { version: 1, real: 0, isRepack: false },
}
const JAPANESE = { id: 8, name: 'Japanese' }

/** The answer of Sonarr to the check request of a file that it accepts. */
const ACCEPTED: ImportCheckAnswer = {
  quality: WEBDL_1080P,
  languages: [JAPANESE],
  releaseGroup: 'HarborSubs',
  indexerFlags: 1,
  releaseType: 'seasonPack',
  rejections: [],
}

function rejectWith(...reasons: string[]): ImportCheckAnswer {
  return { ...ACCEPTED, rejections: reasons.map((reason) => ({ reason, type: 'permanent' })) }
}

test('the check request of a file holds its path, its episodes, its release type and both placeholders', () => {
  const check = buildImportCheck(101, { ...FILE_03, release_type: 'seasonPack' }, SAVE_PATH)

  expect(check).toEqual({
    path: PATH_03,
    seriesId: 101,
    episodeIds: [2003],
    quality: UNKNOWN_QUALITY,
    languages: [UNKNOWN_LANGUAGE],
    releaseType: 'seasonPack',
  })
})

test('a file without a stored release type is checked with the release type unknown', () => {
  expect(buildImportCheck(101, FILE_03, SAVE_PATH).releaseType).toBe('unknown')
})

test.each([
  ['/downloads/ongoarr/', PATH_03],
  // The path is joined as text. Nothing in it is cleaned, also not the separator of another system.
  ['D:\\Torrents\\my series', 'D:\\Torrents\\my series/Moonlit Harbor S02 1080p/Moonlit Harbor - 03.mkv'],
])('the save path %p and the file name are joined with one slash', (savePath, path) => {
  expect(buildImportCheck(101, FILE_03, savePath).path).toBe(path)
})

function checkFile(file: typeof FILE_03, answer: ImportCheckAnswer) {
  return { file, check: buildImportCheck(101, file, SAVE_PATH), answer }
}

test('the import command has the copy mode and one item for each file that Sonarr accepts', () => {
  const { command } = getImportPlan([checkFile(FILE_03, ACCEPTED), checkFile(FILE_04, ACCEPTED)], false)

  expect(command).toMatchObject({ name: 'ManualImport', importMode: 'copy' })
  expect(command.files.map((item) => item.path)).toEqual([PATH_03, PATH_04])
})

test('an import item takes the quality, the languages and the release group from the answer of Sonarr', () => {
  const plan = getImportPlan([checkFile(FILE_03, ACCEPTED)], false)

  expect(plan.command.files).toEqual([
    {
      path: PATH_03,
      folderName: 'Moonlit Harbor S02 1080p',
      seriesId: 101,
      episodeIds: [2003],
      quality: WEBDL_1080P,
      languages: [JAPANESE],
      releaseGroup: 'HarborSubs',
      indexerFlags: 1,
      releaseType: 'seasonPack',
    },
  ])
  expect(plan.notes).toEqual([])
})

test('an answer without a release group, indexer flags and a release type gives nothing, 0 and unknown', () => {
  const { command } = getImportPlan([checkFile(FILE_03, { quality: WEBDL_1080P, languages: [JAPANESE] })], false)

  expect(command.files[0]).toMatchObject({ releaseGroup: null, indexerFlags: 0, releaseType: 'unknown' })
})

test('the folder name is the first part of the file name, and a file outside a folder has none', () => {
  const nested = { ...FILE_03, name: 'Moonlit Harbor/Season 2/Moonlit Harbor - 03.mkv' }
  const single = { ...FILE_03, name: 'Moonlit Harbor - 03.mkv' }

  const { command } = getImportPlan([checkFile(nested, ACCEPTED), checkFile(single, ACCEPTED)], false)

  expect(command.files.map((item) => item.folderName)).toEqual(['Moonlit Harbor', null])
})

test.each([
  'Unable to read the episode from the name. Review file name or manually import',
  'REVIEW FILE NAME OR MANUALLY IMPORT',
])('the rejection %p is ignored, and the file is imported', (reason) => {
  const plan = getImportPlan([checkFile(FILE_03, rejectWith(reason))], false)

  expect(plan.command.files.map((item) => item.path)).toEqual([PATH_03])
  expect(plan.notes).toEqual([])
})

test('every other rejection skips the file, and the note names its code and the reasons', () => {
  const rejected = rejectWith('Not an upgrade for the existing episode file', 'The file is a sample')

  const plan = getImportPlan([checkFile(FILE_03, ACCEPTED), checkFile(FILE_04, rejected)], false)

  expect(plan.command.files.map((item) => item.path)).toEqual([PATH_03])
  expect(plan.notes).toEqual([
    'S02E04 was skipped: Not an upgrade for the existing episode file; The file is a sample.',
  ])
})

test('a file with an ignored rejection and another rejection is skipped, and the note names the other one', () => {
  const rejected = rejectWith('Review file name or manually import', 'The file is a sample')

  const plan = getImportPlan([checkFile(FILE_04, rejected)], false)

  expect(plan.command.files).toEqual([])
  expect(plan.notes).toEqual(['S02E04 was skipped: The file is a sample.'])
})

test.each(UPGRADE_REJECTIONS.sonarr)('a replacement job keeps a file with the rejection %p', (reason) => {
  const plan = getImportPlan([checkFile(FILE_03, rejectWith(reason))], true)

  expect(plan.command.files.map((item) => item.path)).toEqual([PATH_03])
  expect(plan.notes).toEqual([])
})

test.each(UPGRADE_REJECTIONS.sonarr)('a normal job omits a file with the rejection %p', (reason) => {
  const plan = getImportPlan([checkFile(FILE_03, rejectWith(reason))], false)

  expect(plan.command.files).toEqual([])
  expect(plan.notes).toEqual([`S02E03 was skipped: ${reason}.`])
})

test('a replacement job omits a file with an upgrade rejection and another rejection', () => {
  const plan = getImportPlan([checkFile(FILE_03, rejectWith(UPGRADE_REJECTIONS.sonarr[0], 'Sample'))], true)

  expect(plan.command.files).toEqual([])
  expect(plan.notes).toEqual(['S02E03 was skipped: Sample.'])
})

test('an answer without a list of rejections is accepted', () => {
  const plan = getImportPlan([checkFile(FILE_03, { ...ACCEPTED, rejections: null })], false)

  expect(plan.command.files).toHaveLength(1)
})

test('the job is imported when Sonarr reports a file for at least one of its episodes', () => {
  const episodes = [createEpisode(2, 3, { hasFile: true }), createEpisode(2, 4)]

  expect(getImportResult(episodes, [])).toEqual({ state: 'imported', message: 'Imported S02E03.', importedEpisodeIds: [2003] })
})

test.each([
  ['Sonarr reports no file for any episode', [createEpisode(2, 3), createEpisode(2, 4)]],
  ['no file was handed to Sonarr', []],
])('the job fails with "Sonarr imported nothing." when %s', (_description, episodes) => {
  expect(getImportResult(episodes, [])).toEqual({
    state: 'failed',
    message: 'Sonarr imported nothing.',
    failedStep: 'import',
  })
})

test('a failed job whose files were skipped has the notes about them as its message', () => {
  const notes = ['S02E03 was skipped: The file is a sample.', 'S02E04 was skipped: Not an upgrade.']

  expect(getImportResult([createEpisode(2, 3)], notes)).toEqual({
    state: 'failed',
    message: 'S02E03 was skipped: The file is a sample. S02E04 was skipped: Not an upgrade.',
    failedStep: 'import',
  })
})

test('the message of an imported job lists the imported codes and then the notes about skipped files', () => {
  const episodes = [createEpisode(2, 3, { hasFile: true })]

  expect(getImportResult(episodes, ['S02E04 was skipped: The file is a sample.']).message).toBe(
    'Imported S02E03. S02E04 was skipped: The file is a sample.',
  )
})

test('the message of a job with more than six imported codes has the short form of the code list', () => {
  const episodes = [1, 2, 3, 4, 5, 6, 7].map((number) => createEpisode(1, number, { hasFile: true }))

  expect(getImportResult(episodes, []).message).toBe('Imported 7 episodes, S01E01 to S01E07.')
})

test('the imported codes are sorted as numbers', () => {
  // A sort of the codes as texts puts S01E100 before S01E99.
  const episodes = [[1, 100], [2, 1], [1, 99], [1, 9]].map(([seasonNumber, episodeNumber]) =>
    createEpisode(seasonNumber!, episodeNumber!, { hasFile: true }),
  )

  expect(getImportResult(episodes, []).message).toBe('Imported S01E09, S01E99, S01E100, S02E01.')
})

function failTheCase(): never {
  throw new Error('The case does not expect this call.')
}

/**
 * No test calls Sonarr. This object stands in for its manual import. It answers the check of a file with the answer
 * that the case gives for the path. Like Sonarr, it gives a file to each episode of a command that it completes.
 */
function createInventedSonarr(
  answersByPath: Record<string, ImportCheckAnswer>,
  givenCalls: Partial<ImportCalls> = {},
): ImportCalls {
  const episodes = [createEpisode(2, 3), createEpisode(2, 4), createEpisode(2, 5)]
  return {
    sendImportCheck: (check) => Promise.resolve(answersByPath[check.path]!),
    runCommand: (command) => {
      const importedIds = command.files.flatMap((item) => item.episodeIds)
      for (const episode of episodes) episode.hasFile ||= importedIds.includes(episode.id)
      return Promise.resolve({ id: 7, status: 'completed' })
    },
    getEpisodesByIds: (episodeIds) => Promise.resolve(episodes.filter((episode) => episodeIds.includes(episode.id))),
    ...givenCalls,
  }
}

// Rows that older versions stored can lack a release type. The second file has none.
const STORED_FILES = `[{"name": "${FILE_03.name}", "code": "S02E03", "episode_ids": [2003], "release_type": "multiEpisode"}, {"name": "${FILE_04.name}", "code": "S02E04-E05", "episode_ids": [2004, 2005]}]`
const JOB = { seriesId: 101, files: STORED_FILES, isReplacement: false }

test('each file of a files value without a release type gives its own check request', () => {
  const checks = parseStoredFiles(STORED_FILES).map((file) => buildImportCheck(101, file, SAVE_PATH))

  expect(checks).toEqual([
    {
      path: PATH_03,
      seriesId: 101,
      episodeIds: [2003],
      quality: UNKNOWN_QUALITY,
      languages: [UNKNOWN_LANGUAGE],
      releaseType: 'multiEpisode',
    },
    {
      path: PATH_04,
      seriesId: 101,
      episodeIds: [2004, 2005],
      quality: UNKNOWN_QUALITY,
      languages: [UNKNOWN_LANGUAGE],
      releaseType: 'unknown',
    },
  ])
})

test('a job whose files Sonarr all accepts is imported, and the message names the codes of its episodes', async () => {
  const calls = createInventedSonarr({ [PATH_03]: ACCEPTED, [PATH_04]: ACCEPTED })

  const result = await runImport(JOB, SAVE_PATH, calls)

  expect(result).toEqual({
    state: 'imported',
    message: 'Imported S02E03, S02E04, S02E05.',
    importedEpisodeIds: [2003, 2004, 2005],
  })
})

test('a file that Sonarr rejects is not imported, and the message of the job names it', async () => {
  const calls = createInventedSonarr({ [PATH_03]: rejectWith('The file is a sample'), [PATH_04]: ACCEPTED })

  const result = await runImport(JOB, SAVE_PATH, calls)

  expect(result).toEqual({
    state: 'imported',
    message: 'Imported S02E04, S02E05. S02E03 was skipped: The file is a sample.',
    importedEpisodeIds: [2004, 2005],
  })
})

test('a job whose files Sonarr all rejects starts no command and fails with the notes', async () => {
  const answers = { [PATH_03]: rejectWith('The file is a sample'), [PATH_04]: rejectWith('Not an upgrade') }
  const calls = createInventedSonarr(answers, { runCommand: failTheCase, getEpisodesByIds: failTheCase })

  const result = await runImport(JOB, SAVE_PATH, calls)

  expect(result).toEqual({
    state: 'failed',
    message: 'S02E03 was skipped: The file is a sample. S02E04-E05 was skipped: Not an upgrade.',
    failedStep: 'import',
  })
})

test('a command that Sonarr completes without a file for any episode fails the job', async () => {
  const calls = createInventedSonarr(
    { [PATH_03]: ACCEPTED, [PATH_04]: ACCEPTED },
    { runCommand: () => Promise.resolve({ id: 7, status: 'completed' }) },
  )

  expect(await runImport(JOB, SAVE_PATH, calls)).toEqual({
    state: 'failed',
    message: 'Sonarr imported nothing.',
    failedStep: 'import',
  })
})

test.each([
  [
    { id: 7, status: 'failed', message: 'The disk is full' },
    'The Sonarr import ended as failed with the message "The disk is full". Check the Sonarr log.',
  ],
  [{ id: 7, status: 'aborted', message: null }, 'The Sonarr import ended as aborted. Check the Sonarr log.'],
  [{ id: 7, status: 'cancelled' }, 'The Sonarr import ended as cancelled. Check the Sonarr log.'],
])('the command %p fails the import with its status and its message', async (command, errorText) => {
  const calls = createInventedSonarr(
    { [PATH_03]: ACCEPTED, [PATH_04]: ACCEPTED },
    { runCommand: () => Promise.resolve(command), getEpisodesByIds: failTheCase },
  )

  const error = await runImport(JOB, SAVE_PATH, calls).catch((reason: unknown) => reason)

  expect(error).toEqual(new OwnerError(errorText))
})

/** Sonarr answers with the episode S02E03 and the file id that the case gives before and after the command. */
function createReplacingSonarr(fileIdAfterCommand: number): ImportCalls {
  const episode = createEpisode(2, 3, { hasFile: true, episodeFileId: 50 })
  return {
    sendImportCheck: () => Promise.resolve(rejectWith(UPGRADE_REJECTIONS.sonarr[0])),
    runCommand: () => {
      episode.episodeFileId = fileIdAfterCommand
      return Promise.resolve({ id: 7, status: 'completed' })
    },
    getEpisodesByIds: () => Promise.resolve([{ ...episode }]),
  }
}

const REPLACEMENT_JOB = { seriesId: 101, files: JSON.stringify([FILE_03]), isReplacement: true }

test('a replacement job is imported when Sonarr gives the episode a new file', async () => {
  const result = await runImport(REPLACEMENT_JOB, SAVE_PATH, createReplacingSonarr(51))

  expect(result).toEqual({ state: 'imported', message: 'Imported S02E03.', importedEpisodeIds: [2003] })
})

test('a replacement job fails when Sonarr completes the command and keeps the old file', async () => {
  const result = await runImport(REPLACEMENT_JOB, SAVE_PATH, createReplacingSonarr(50))

  expect(result).toEqual({ state: 'failed', message: 'Sonarr imported nothing.', failedStep: 'import' })
})

test('a job whose stored files are no list fails without a call to Sonarr', async () => {
  const calls = { sendImportCheck: failTheCase, runCommand: failTheCase, getEpisodesByIds: failTheCase }

  const result = await runImport({ ...JOB, files: 'null' }, SAVE_PATH, calls)

  expect(result).toEqual({ state: 'failed', message: 'Sonarr imported nothing.', failedStep: 'import' })
})

const MOVIE_FOLDER = 'Quiet Orbit 2026 1080p'
const MOVIE_PATH = `/downloads/ongoarr/${MOVIE_FOLDER}/Quiet Orbit 2026 1080p.mkv`
const SAMPLE_PATH = `/downloads/ongoarr/${MOVIE_FOLDER}/sample.mkv`
const EXTRA_PATH = `/downloads/ongoarr/${MOVIE_FOLDER}/Quiet.Orbit.Extended.mkv`
const MOVIE_JOB = {
  movieId: 707,
  isReplacement: false,
  files: JSON.stringify([
    { name: `${MOVIE_FOLDER}/Quiet Orbit 2026 1080p.mkv` },
    { name: `${MOVIE_FOLDER}/sample.mkv` },
    { name: `${MOVIE_FOLDER}/Quiet.Orbit.Extended.mkv` },
  ]),
}
const MOVIE_FILE = {
  id: 31,
  movieId: 707,
  resolution: 1080,
  subtitleLanguages: ['English'],
  releaseGroup: 'HarborSubs',
  edition: null,
  sceneName: null,
}

/**
 * No test calls Radarr. This object stands in for its manual import. It records each check and each command, and it
 * answers the check of a file with the answer that the case gives for the path. Like Radarr, it gives the movie a
 * file when it completes a command with at least one file.
 */
function createInventedRadarr(answersByPath: Record<string, ImportCheckAnswer>) {
  const checks: MovieImportCheck[] = []
  const commands: MovieImportCommand[] = []
  let hasFile = false
  const calls: MovieImportCalls = {
    sendImportCheck: (check) => {
      checks.push(check)
      return Promise.resolve(answersByPath[check.path]!)
    },
    runCommand: (command) => {
      commands.push(command)
      hasFile ||= command.files.length > 0
      return Promise.resolve({ id: 8, status: 'completed' })
    },
    getMovieFile: () => Promise.resolve(hasFile ? MOVIE_FILE : null),
  }
  return { calls, checks, commands }
}

test('the check of a movie file sends the movie id, a quality object and a language list', async () => {
  const { calls, checks } = createInventedRadarr({ [MOVIE_PATH]: ACCEPTED, [SAMPLE_PATH]: ACCEPTED, [EXTRA_PATH]: ACCEPTED })

  await runMovieImport(MOVIE_JOB, SAVE_PATH, calls)

  expect(checks[0]).toEqual({ path: MOVIE_PATH, movieId: 707, quality: UNKNOWN_QUALITY, languages: [UNKNOWN_LANGUAGE] })
})

test('the movie import command has the copy mode, omits a rejected file and keeps a file with the ignored rejection', async () => {
  const { calls, commands } = createInventedRadarr({
    [MOVIE_PATH]: ACCEPTED,
    [SAMPLE_PATH]: rejectWith('Sample'),
    [EXTRA_PATH]: rejectWith('Unable to read the movie from the name. Review file name or manually import'),
  })

  const result = await runMovieImport(MOVIE_JOB, SAVE_PATH, calls)

  expect(commands).toEqual([
    {
      name: 'ManualImport',
      importMode: 'copy',
      files: [MOVIE_PATH, EXTRA_PATH].map((path) => ({
        path,
        folderName: MOVIE_FOLDER,
        movieId: 707,
        quality: WEBDL_1080P,
        languages: [JAPANESE],
        releaseGroup: 'HarborSubs',
        indexerFlags: 1,
      })),
    },
  ])
  expect(result).toEqual({
    state: 'imported',
    message: 'Imported the movie file. sample.mkv was skipped: Sample.',
    importedEpisodeIds: null,
  })
})

test('a movie job is imported when Radarr reports a file for the movie after the command', async () => {
  const { calls } = createInventedRadarr({ [MOVIE_PATH]: ACCEPTED, [SAMPLE_PATH]: ACCEPTED, [EXTRA_PATH]: ACCEPTED })

  expect(await runMovieImport(MOVIE_JOB, SAVE_PATH, calls)).toEqual({
    state: 'imported',
    message: 'Imported the movie file.',
    importedEpisodeIds: null,
  })
})

test('a movie job fails when Radarr reports no file for the movie after the command', async () => {
  const { calls } = createInventedRadarr({ [MOVIE_PATH]: ACCEPTED, [SAMPLE_PATH]: ACCEPTED, [EXTRA_PATH]: ACCEPTED })

  const result = await runMovieImport(MOVIE_JOB, SAVE_PATH, { ...calls, getMovieFile: () => Promise.resolve(null) })

  expect(result).toEqual({ state: 'failed', message: 'Radarr imported nothing.', failedStep: 'import' })
})

test('a movie job fails when Radarr reports after the command the same file that the movie had before', async () => {
  const { calls } = createInventedRadarr({ [MOVIE_PATH]: ACCEPTED, [SAMPLE_PATH]: ACCEPTED, [EXTRA_PATH]: ACCEPTED })

  const result = await runMovieImport(MOVIE_JOB, SAVE_PATH, { ...calls, getMovieFile: () => Promise.resolve(MOVIE_FILE) })

  expect(result).toEqual({ state: 'failed', message: 'Radarr imported nothing.', failedStep: 'import' })
})

test('a movie job is imported when Radarr replaces the file that the movie had before', async () => {
  const { calls } = createInventedRadarr({ [MOVIE_PATH]: ACCEPTED, [SAMPLE_PATH]: ACCEPTED, [EXTRA_PATH]: ACCEPTED })
  const filesInOrder = [MOVIE_FILE, { ...MOVIE_FILE, id: 32 }]

  const result = await runMovieImport(MOVIE_JOB, SAVE_PATH, {
    ...calls,
    getMovieFile: () => Promise.resolve(filesInOrder.shift()!),
  })

  expect(result).toEqual({ state: 'imported', message: 'Imported the movie file.', importedEpisodeIds: null })
})

test('a movie command that does not complete fails the import with the name of Radarr', async () => {
  const { calls } = createInventedRadarr({ [MOVIE_PATH]: ACCEPTED, [SAMPLE_PATH]: ACCEPTED, [EXTRA_PATH]: ACCEPTED })
  const runCommand = () => Promise.resolve({ id: 8, status: 'failed', message: 'The disk is full' })

  const error = await runMovieImport(MOVIE_JOB, SAVE_PATH, { ...calls, runCommand }).catch((reason: unknown) => reason)

  expect(error).toEqual(
    new OwnerError('The Radarr import ended as failed with the message "The disk is full". Check the Radarr log.'),
  )
})

/** Radarr rejects the movie file with the reason of the case, and it rejects the sample and the extra. */
function createUpgradeRejectingRadarr(reason: string) {
  return createInventedRadarr({
    [MOVIE_PATH]: rejectWith(reason),
    [SAMPLE_PATH]: rejectWith('Sample'),
    [EXTRA_PATH]: rejectWith('Sample'),
  })
}

test.each(UPGRADE_REJECTIONS.radarr)('a replacement movie job keeps a file with the rejection %p', async (reason) => {
  const { calls, commands } = createUpgradeRejectingRadarr(reason)

  const result = await runMovieImport({ ...MOVIE_JOB, isReplacement: true }, SAVE_PATH, calls)

  expect(commands.flatMap((command) => command.files.map((item) => item.path))).toEqual([MOVIE_PATH])
  expect(result.state).toBe('imported')
})

test.each(UPGRADE_REJECTIONS.radarr)('a normal movie job omits a file with the rejection %p', async (reason) => {
  const { calls, commands } = createUpgradeRejectingRadarr(reason)

  const result = await runMovieImport(MOVIE_JOB, SAVE_PATH, calls)

  expect(commands).toEqual([])
  expect(result.state).toBe('failed')
})
