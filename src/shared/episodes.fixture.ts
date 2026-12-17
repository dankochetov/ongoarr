import type { Episode } from './episodes'

type EpisodeDetails = Partial<Pick<Episode, 'absoluteEpisodeNumber' | 'hasFile' | 'episodeFileId' | 'monitored' | 'airDateUtc'>>

/** An invented episode in the form that Sonarr returns: monitored, aired long ago and without a file. */
export function createEpisode(seasonNumber: number, episodeNumber: number, details: EpisodeDetails = {}): Episode {
  return {
    id: seasonNumber * 1000 + episodeNumber,
    seasonNumber,
    episodeNumber,
    hasFile: false,
    monitored: true,
    airDateUtc: '2020-01-05T15:00:00Z',
    ...details,
  }
}

/** Seasons from season 1 on. The position of an episode counts from 1 through all seasons. */
function createSeasons(
  episodeCounts: number[],
  getDetails: (seasonNumber: number, position: number) => EpisodeDetails,
): Episode[] {
  let position = 0
  return episodeCounts.flatMap((episodeCount, seasonIndex) =>
    Array.from({ length: episodeCount }, (_, episodeIndex) => {
      position += 1
      return createEpisode(seasonIndex + 1, episodeIndex + 1, getDetails(seasonIndex + 1, position))
    }),
  )
}

/**
 * The fixture 'long series': the seasons 1 to 16 carry the absolute numbers 1 to 366, season 17 carries
 * 367 to 379, and two specials have no absolute number.
 */
export function createLongSeries(): Episode[] {
  const episodeCounts = [20, 21, 22, 28, 18, 22, 20, 16, 22, 16, 7, 17, 36, 51, 26, 24, 13]
  return [
    createEpisode(0, 1),
    createEpisode(0, 2, { absoluteEpisodeNumber: null }),
    ...createSeasons(episodeCounts, (_, position) => ({ absoluteEpisodeNumber: position })),
  ]
}

/**
 * The fixture 'no absolute numbers': four seasons with 13, 12, 25 and 12 episodes.
 * Sonarr sends no absolute number: the odd seasons omit the key, and the even seasons carry null.
 */
export function createUnnumberedSeries(): Episode[] {
  return createSeasons([13, 12, 25, 12], (seasonNumber) =>
    seasonNumber % 2 === 0 ? { absoluteEpisodeNumber: null } : {},
  )
}

/** The fixture 'two seasons': season 1 has 12 episodes with files, and season 2 has 12 episodes without files. */
export function createTwoSeasons(): Episode[] {
  return createSeasons([12, 12], (seasonNumber, position) => ({
    absoluteEpisodeNumber: position,
    hasFile: seasonNumber === 1,
  }))
}

/** The fixture 'uneven absolute numbers': one season whose 8 episodes carry 1, 2, 3, 3, 4, 6, 7 and 8. */
export function createUnevenlyNumberedSeason(): Episode[] {
  const absoluteNumbers = [1, 2, 3, 3, 4, 6, 7, 8]
  return createSeasons([8], (_, position) => ({ absoluteEpisodeNumber: absoluteNumbers[position - 1] }))
}
