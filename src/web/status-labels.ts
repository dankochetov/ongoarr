import type { EpisodeStatus } from './api'

/** The one table of the status labels, in the order of the legend. */
export const STATUS_LABELS: Record<EpisodeStatus, string> = {
  have: 'In Sonarr',
  downloading: 'Downloading',
  missing: 'Missing',
  upcoming: 'Not aired yet',
  unmonitored: 'Not monitored',
}

/** The text for an episode that a user watched. */
export const WATCHED_LABEL = 'Watched'

type NamedEpisode = { code: string; absoluteNumber: number | null; status: EpisodeStatus }

/** The name of an episode for assistive technology: its code, its absolute number when it has one, and its status. */
export function getEpisodeName({ code, absoluteNumber, status }: NamedEpisode): string {
  return [code, ...(absoluteNumber === null ? [] : [`#${absoluteNumber}`]), STATUS_LABELS[status]].join(', ')
}
