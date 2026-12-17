import { compareBySeasonAndNumber, formatCodeList, formatSingleCode } from '../shared/episodes'
import type { Episode } from '../shared/episodes'
import { getLastPathPart } from '../shared/versions'
import { OwnerError } from './errors'
import { parseStoredFiles } from './jobs'
import type { StoredJobFile } from './jobs'
import type { Job } from './schema'
import type { LibraryCommand, LibraryName } from './library-http'
import type { MovieFile } from './radarr'

type LibraryQuality = { quality: { id: number; name: string } }
type LibraryLanguage = { id: number; name: string }

// The placeholders of a check request. The library answers with the quality and the languages that it reads from the file.
const UNKNOWN_QUALITY = { quality: { id: 0, name: 'Unknown' }, revision: { version: 1, real: 0, isRepack: false } }
const UNKNOWN_LANGUAGE: LibraryLanguage = { id: 0, name: 'Unknown' }
const IGNORED_REJECTION_TEXT = 'review file name or manually import'
// The service decides replacements, so the quality profile of the library has no vote on them.
const UPGRADE_REJECTION_TEXT = 'upgrade for existing'

/** The check request of Sonarr's manual import for one file. */
export type ImportCheck = {
  path: string
  seriesId: number
  episodeIds: number[]
  quality: LibraryQuality
  languages: LibraryLanguage[]
  releaseType: string
}

/** The check request of Radarr's manual import for one file. */
export type MovieImportCheck = { path: string; movieId: number; quality: LibraryQuality; languages: LibraryLanguage[] }

/** The answer of Sonarr or Radarr to the check request of one file. The library can omit a key that has no value. */
export type ImportCheckAnswer = {
  quality: LibraryQuality
  languages: LibraryLanguage[]
  releaseGroup?: string | null
  indexerFlags?: number | null
  releaseType?: string | null
  rejections?: { reason: string }[] | null
}

type ImportItem = ImportCheck & {
  /** The first part of the file name, or nothing for a file outside a folder. */
  folderName: string | null
  releaseGroup: string | null
  indexerFlags: number
}

type MovieImportItem = MovieImportCheck & { folderName: string | null; releaseGroup: string | null; indexerFlags: number }

/**
 * The library tracks no download for these files, so its mode 'auto' would move a file out of the torrent.
 * The mode 'copy' makes a hardlink, and qBittorrent keeps its data.
 */
export type ImportCommand = { name: 'ManualImport'; importMode: 'copy'; files: ImportItem[] }

export type MovieImportCommand = { name: 'ManualImport'; importMode: 'copy'; files: MovieImportItem[] }

export type JobResult =
  | {
      state: 'imported'
      message: string
      /** The ids of the episodes that the import delivered. A movie job has none. */
      importedEpisodeIds: number[] | null
    }
  | { state: 'failed'; message: string; failedStep: NonNullable<Job['failedStep']> }

/**
 * The path is the save path of the torrent, one slash and the file name. It is joined as text and not cleaned,
 * because Sonarr must get the path under which qBittorrent saved the file.
 */
export function buildImportCheck(seriesId: number, file: StoredJobFile, savePath: string): ImportCheck {
  return {
    path: joinSavePath(savePath, file.name),
    seriesId,
    episodeIds: file.episode_ids,
    quality: UNKNOWN_QUALITY,
    languages: [UNKNOWN_LANGUAGE],
    releaseType: file.release_type ?? 'unknown',
  }
}

function joinSavePath(savePath: string, fileName: string): string {
  return `${savePath}${savePath.endsWith('/') ? '' : '/'}${fileName}`
}

export function buildMovieImportCheck(movieId: number, file: StoredJobFile, savePath: string): MovieImportCheck {
  return { path: joinSavePath(savePath, file.name), movieId, quality: UNKNOWN_QUALITY, languages: [UNKNOWN_LANGUAGE] }
}

type CheckedFile = { file: StoredJobFile; check: ImportCheck; answer: ImportCheckAnswer }

type CheckedMovieFile = { file: StoredJobFile; check: MovieImportCheck; answer: ImportCheckAnswer }

function getRejectionReasons(answer: ImportCheckAnswer, isReplacement: boolean): string[] {
  const ignoredTexts = isReplacement ? [IGNORED_REJECTION_TEXT, UPGRADE_REJECTION_TEXT] : [IGNORED_REJECTION_TEXT]
  return (answer.rejections ?? [])
    .map((rejection) => rejection.reason)
    .filter((reason) => !ignoredTexts.some((text) => reason.toLowerCase().includes(text)))
}

/** The fields of an import item that come from the file name and from the answer of the library. */
function getAnsweredFields(file: StoredJobFile, answer: ImportCheckAnswer) {
  return {
    folderName: file.name.includes('/') ? file.name.split('/')[0]! : null,
    quality: answer.quality,
    languages: answer.languages,
    releaseGroup: answer.releaseGroup ?? null,
    indexerFlags: answer.indexerFlags ?? 0,
  }
}

/**
 * The import command, and one note for each file that Sonarr rejects. An item of the command takes the quality
 * and the languages from the answer of Sonarr. With the placeholders of the check request, Sonarr would record
 * every file with an unknown quality and an unknown language.
 */
export function getImportPlan(
  checkedFiles: readonly CheckedFile[],
  isReplacement: boolean,
): { command: ImportCommand; notes: string[] } {
  const items: ImportItem[] = []
  const notes: string[] = []
  for (const { file, check, answer } of checkedFiles) {
    const reasons = getRejectionReasons(answer, isReplacement)
    if (reasons.length > 0) {
      notes.push(`${file.code} was skipped: ${reasons.join('; ')}.`)
      continue
    }
    items.push({ ...check, ...getAnsweredFields(file, answer), releaseType: answer.releaseType ?? 'unknown' })
  }
  return { command: { name: 'ManualImport', importMode: 'copy', files: items }, notes }
}

/** The import command of a movie job, and one note for each file that Radarr rejects. */
export function getMovieImportPlan(
  checkedFiles: readonly CheckedMovieFile[],
  isReplacement: boolean,
): {
  command: MovieImportCommand
  notes: string[]
} {
  const items: MovieImportItem[] = []
  const notes: string[] = []
  for (const { file, check, answer } of checkedFiles) {
    const reasons = getRejectionReasons(answer, isReplacement)
    if (reasons.length > 0) {
      notes.push(`${getLastPathPart(file.name)} was skipped: ${reasons.join('; ')}.`)
      continue
    }
    items.push({ ...check, ...getAnsweredFields(file, answer) })
  }
  return { command: { name: 'ManualImport', importMode: 'copy', files: items }, notes }
}

/**
 * The end of a job after its import. The episodes are the episodes of the imported files in the form that Sonarr
 * reports after the import command. The job counts as imported when at least one of them has a file.
 */
export function getImportResult(episodes: readonly Episode[], notes: readonly string[]): JobResult {
  const importedEpisodes = episodes.filter((episode) => episode.hasFile).sort(compareBySeasonAndNumber)
  const codes = importedEpisodes.map(formatSingleCode)
  if (codes.length === 0) {
    const message = notes.length === 0 ? 'Sonarr imported nothing.' : notes.join(' ')
    return { state: 'failed', message, failedStep: 'import' }
  }
  const message = [`Imported ${formatCodeList(codes)}.`, ...notes].join(' ')
  return { state: 'imported', message, importedEpisodeIds: importedEpisodes.map((episode) => episode.id) }
}

/**
 * The end of a movie job after its import. The job counts as imported when Radarr reports a file for the movie after
 * the command, and that file is a different file from the file before the command.
 */
export function getMovieImportResult(
  fileBefore: MovieFile | null,
  fileAfter: MovieFile | null,
  notes: readonly string[],
): JobResult {
  if (fileAfter === null || fileAfter.id === fileBefore?.id) {
    const message = notes.length === 0 ? 'Radarr imported nothing.' : notes.join(' ')
    return { state: 'failed', message, failedStep: 'import' }
  }
  return { state: 'imported', message: ['Imported the movie file.', ...notes].join(' '), importedEpisodeIds: null }
}

type EndedCommand = Pick<LibraryCommand, 'status' | 'message'>

/** The outgoing calls of an import. All of them go to Sonarr. */
export type ImportCalls = {
  sendImportCheck: (check: ImportCheck) => Promise<ImportCheckAnswer>
  /** Starts a command and gives it in the state in which Sonarr ended it. */
  runCommand: (command: ImportCommand) => Promise<EndedCommand>
  getEpisodesByIds: (episodeIds: readonly number[]) => Promise<Episode[]>
}

/** The outgoing calls of the import of a movie job. All of them go to Radarr. */
export type MovieImportCalls = {
  sendImportCheck: (check: MovieImportCheck) => Promise<ImportCheckAnswer>
  /** Starts a command and gives it in the state in which Radarr ended it. */
  runCommand: (command: MovieImportCommand) => Promise<EndedCommand>
  getMovieFile: (movieId: number) => Promise<MovieFile | null>
}

function checkCommandEnd(libraryName: LibraryName, { status, message }: EndedCommand): void {
  if (status === 'completed') return
  const quotedMessage = message ? ` with the message "${message}"` : ''
  throw new OwnerError(`The ${libraryName} import ended as ${status}${quotedMessage}. Check the ${libraryName} log.`)
}

/**
 * Imports the files of a job through the manual import of Sonarr in two steps: Sonarr checks each file,
 * and one command imports the files that it accepts.
 */
export async function runImport(
  job: Pick<Job, 'files' | 'isReplacement'> & { seriesId: number },
  savePath: string,
  calls: ImportCalls,
): Promise<JobResult> {
  const checkedFiles: CheckedFile[] = []
  for (const file of parseStoredFiles(job.files)) {
    const check = buildImportCheck(job.seriesId, file, savePath)
    checkedFiles.push({ file, check, answer: await calls.sendImportCheck(check) })
  }
  const { command, notes } = getImportPlan(checkedFiles, job.isReplacement)
  if (command.files.length === 0) return getImportResult([], notes)

  const episodeIds = command.files.flatMap((item) => item.episodeIds)
  const episodesBefore = job.isReplacement ? await calls.getEpisodesByIds(episodeIds) : []
  checkCommandEnd('Sonarr', await calls.runCommand(command))
  // A replaced episode had a file before the command, so only a new file id shows that Sonarr imported the new file.
  const isNewFile = (episode: Episode) =>
    !job.isReplacement ||
    episodesBefore.find((before) => before.id === episode.id)?.episodeFileId !== episode.episodeFileId
  return getImportResult((await calls.getEpisodesByIds(episodeIds)).filter(isNewFile), notes)
}

/** Imports the files of a movie job through the manual import of Radarr, in the same two steps as for Sonarr. */
export async function runMovieImport(
  job: Pick<Job, 'files' | 'isReplacement'> & { movieId: number },
  savePath: string,
  calls: MovieImportCalls,
): Promise<JobResult> {
  const checkedFiles: CheckedMovieFile[] = []
  for (const file of parseStoredFiles(job.files)) {
    const check = buildMovieImportCheck(job.movieId, file, savePath)
    checkedFiles.push({ file, check, answer: await calls.sendImportCheck(check) })
  }
  const { command, notes } = getMovieImportPlan(checkedFiles, job.isReplacement)
  if (command.files.length === 0) return getMovieImportResult(null, null, notes)

  const fileBefore = await calls.getMovieFile(job.movieId)
  checkCommandEnd('Radarr', await calls.runCommand(command))
  return getMovieImportResult(fileBefore, await calls.getMovieFile(job.movieId), notes)
}
