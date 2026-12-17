import { loadCandidates, toSeriesRelease } from './candidates'
import type { CandidateItem } from './candidates'
import type { Db } from './db'
import { getErrorText } from './errors'
import type { Services } from './jobs'
import { compareMovieReleases, compareSeriesReleases, getBrokenRule } from './release-rules'
import type { Candidate } from './schema'

type Entry = {
  item: CandidateItem
  /** The new candidates by id, in the order of saving. */
  candidates: Map<number, Candidate>
  runningSearches: number
}

/**
 * The new candidates that the work of one round saved, for each followed series and movie. Each item gets at most one
 * notification. An item without a running search gets it when the round closes. An item with a running search gets it
 * when its last search ends, so the loop never waits for a search.
 */
export type RoundCandidates = {
  add: (saved: readonly Candidate[]) => void
  /** Gives the function that ends the search. Call it when the search saved its rows or failed. */
  startSearch: (item: CandidateItem) => () => void
  /** The work of the round is done. It never throws. */
  close: () => void
}

/** For a read that is no part of a round, such as the search of the owner or a check by hand. */
export const NO_ROUND_CANDIDATES: RoundCandidates = { add: () => {}, startSearch: () => () => {}, close: () => {} }

function sortBestFirst(item: CandidateItem, candidates: Candidate[]): Candidate[] {
  if (item.itemKind === 'series') {
    return candidates.toSorted((first, second) =>
      compareSeriesReleases(toSeriesRelease(first, [], []), toSeriesRelease(second, [], [])),
    )
  }
  const toSort = ({ facts, seeders }: Candidate) => ({ facts, seeders, brokenRule: getBrokenRule(facts, { isMovie: true, isForItem: true }) })
  return candidates.toSorted((first, second) => compareMovieReleases(toSort(first), toSort(second)))
}

export function createRoundCandidates(db: Db, services: Pick<Services, 'sendNotification' | 'log' | 'secrets'>): RoundCandidates {
  const entries = new Map<string, Entry>()
  let isClosed = false

  function getEntry(item: CandidateItem): Entry {
    const key = `${item.itemKind}:${item.itemId}`
    let entry = entries.get(key)
    if (entry === undefined) {
      entry = { item: { itemKind: item.itemKind, itemId: item.itemId }, candidates: new Map(), runningSearches: 0 }
      entries.set(key, entry)
    }
    return entry
  }

  function send(entry: Entry) {
    if (entry.runningSearches > 0) return
    entries.delete(`${entry.item.itemKind}:${entry.item.itemId}`)
    const { item } = entry
    try {
      // A candidate that became a source or a job, or that the owner dismissed, is no longer stored.
      const stored = new Map(loadCandidates(db, item).map((candidate) => [candidate.id, candidate]))
      const kept = [...entry.candidates.keys()].flatMap((id) => stored.get(id) ?? [])
      if (kept.length === 0) return
      const names = sortBestFirst(item, kept).map(({ title }) => title)
      services.sendNotification({ kind: 'newCandidates', item: { kind: item.itemKind, id: item.itemId }, count: names.length, names })
    } catch (error) {
      services.log.warning(`The notification for the new candidates of the ${item.itemKind} ${item.itemId} was not built: ${getErrorText(error, services.secrets)}`)
    }
  }

  return {
    add(saved) {
      for (const candidate of saved) getEntry(candidate).candidates.set(candidate.id, candidate)
    },
    startSearch(item) {
      const entry = getEntry(item)
      entry.runningSearches += 1
      let isEnded = false
      return () => {
        if (isEnded) return
        isEnded = true
        entry.runningSearches -= 1
        if (isClosed) send(entry)
      }
    },
    close() {
      isClosed = true
      for (const entry of [...entries.values()]) send(entry)
    },
  }
}
