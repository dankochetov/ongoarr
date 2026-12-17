import { removeRepeatedTitles } from '../shared/titles'
import type { SeriesDetails } from './sonarr'

const CYRILLIC = /\p{Script=Cyrillic}/u
// Tracker titles use only these two scripts, so a title in another script can neither match nor search.
const OTHER_SCRIPT = /[^\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Common}\p{Script=Inherited}]/u

type SearchItem = Pick<SeriesDetails, 'title' | 'alternateTitles'> & {
  isAnime: boolean
  /** The search titles that the owner added to the item. */
  ownerTitles: readonly string[]
  /** The Russian title of an anime from Shikimori. */
  russianTitle?: string | null
  /** The romaji title of an anime from the ScudLee list. */
  romajiTitle?: string | null
}

/**
 * The search titles of an item: the owner's own search titles, the Russian title, the romaji title of an anime, the
 * main title of the library, then the alternate titles of the library. The Russian title of an item that is not
 * anime is its first alternate title with Cyrillic letters. A title that differs from an earlier title only in letter
 * case or punctuation is dropped, and so is an alternate title in a script other than Latin or Cyrillic.
 */
export function getSearchTitles(item: SearchItem): string[] {
  const russianTitle = item.isAnime ? item.russianTitle : item.alternateTitles.find((title) => CYRILLIC.test(title))
  return removeRepeatedTitles([
    ...item.ownerTitles,
    russianTitle ?? undefined,
    item.romajiTitle ?? undefined,
    item.title,
    ...item.alternateTitles.filter((title) => !OTHER_SCRIPT.test(title)),
  ])
}
