import { z } from 'zod'
import { OwnerError } from './errors'
import { fetchWithDeadline } from './http'
import type { Log } from './log'

const SHIKIMORI_ANIME_URL = 'https://shikimori.io/api/animes/'
const DEADLINE_SECONDS = 20
const KEEP_MILLISECONDS = 24 * 60 * 60 * 1000
const FAILURE_KEEP_MILLISECONDS = 10 * 60 * 1000

const animeAnswerSchema = z.object({ russian: z.string().nullish() })

export type RussianTitleReader = (malId: number) => Promise<string | null>

async function readRussianTitle(malId: number): Promise<string | null> {
  const response = await fetchWithDeadline(
    'Shikimori',
    `${SHIKIMORI_ANIME_URL}${malId}`,
    { method: 'GET', headers: { 'User-Agent': 'ongoarr' } },
    DEADLINE_SECONDS,
  )
  if (!response.ok) throw new OwnerError(`Shikimori answered with the status ${response.status}.`)
  const parsed = animeAnswerSchema.safeParse(await response.json().catch(() => null))
  if (!parsed.success) throw new OwnerError('Shikimori answered with a text that has no anime.')
  return parsed.data.russian?.trim() || null
}

/**
 * Reads the Russian title of an anime season from the public Shikimori API by its MAL id. The service keeps each
 * answer for one day. A failed read gives no title for 10 minutes, so that a slow Shikimori does not hold every
 * search for the full deadline.
 */
export function createRussianTitleReader(now: () => Date, log: Pick<Log, 'warning'>): RussianTitleReader {
  const kept = new Map<number, { readAt: number; keepMilliseconds: number; title: Promise<string | null> }>()
  return (malId) => {
    const time = now().getTime()
    const entry = kept.get(malId)
    if (entry !== undefined && time - entry.readAt < entry.keepMilliseconds) return entry.title
    const title = readRussianTitle(malId).catch((error: unknown) => {
      kept.set(malId, { readAt: time, keepMilliseconds: FAILURE_KEEP_MILLISECONDS, title: Promise.resolve(null) })
      const reason = error instanceof Error ? error.message : String(error)
      log.warning(`The Russian title of the MAL id ${malId} could not be read. The search continues without it. ${reason}`)
      return null
    })
    kept.set(malId, { readAt: time, keepMilliseconds: KEEP_MILLISECONDS, title })
    return title
  }
}
