import type { Job } from './schema'

type JobFields = Partial<Job> & {
  /** The episodes of the job. Without the field files, the job gets one file with a code for each of these ids. */
  episodeIds?: number[]
}

/** The code of an episode whose id is its season number times 1000 plus its episode number. */
function getCodeOfId(episodeId: number): string {
  const pad = (number: number) => String(number).padStart(2, '0')
  return `S${pad(Math.floor(episodeId / 1000))}E${pad(episodeId % 1000)}`
}

/** A stored job in the form of the jobs table. All data is invented. */
export function createJob({ episodeIds = [2003], ...fields }: JobFields): Job {
  const files = episodeIds.map((id) => {
    const code = getCodeOfId(id)
    return { name: `Series/Series ${code}.mkv`, code, episode_ids: [id] }
  })
  return {
    id: 1,
    infoHash: '0123456789abcdef0123456789abcdef01234567',
    seriesId: 101,
    movieId: null,
    name: 'Series S02 1080p',
    files: JSON.stringify(files),
    state: 'imported',
    message: null,
    sourceId: null,
    siteName: null,
    failedStep: null,
    isReplacement: false,
    origin: null,
    isRetriedByOwner: false,
    importedEpisodeIds: null,
    subtitleLevel: null,
    createdAt: '2026-10-10T08:00:00+00:00',
    updatedAt: '2026-10-10T08:30:00+00:00',
    ...fields,
  }
}
