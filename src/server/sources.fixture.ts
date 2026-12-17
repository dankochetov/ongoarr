import type { Source } from './schema'
import type { NewSource } from './sources'

/** Creates a source in the state that the migration gives it. All data is invented. */
export function createSource(fields: Partial<Source>): Source {
  return {
    id: 1,
    seriesId: 101,
    topicUrl: 'https://exampletracker.org/forum/viewtopic.php?t=640001',
    topicKey: 'exampletracker:640001',
    downloadUrl: null,
    name: 'Moonlit Harbor S01 1080p',
    infoHash: '0123456789abcdef0123456789abcdef01234567',
    rank: 1,
    priority: 1,
    isPaused: false,
    numberingKind: 'automatic',
    numberingSeasonNumber: null,
    startSeasonNumber: null,
    startEpisodeNumber: null,
    isNumberingConfirmed: false,
    isNumberingChosenByOwner: false,
    isNumberingUsed: false,
    seasons: [1],
    needsMappingCheck: false,
    areCodesRead: false,
    acceptedUnmappedPaths: [],
    linksMadeByHand: [],
    anidbId: null,
    checkedAt: null,
    changedAt: null,
    error: null,
    createdAt: '2026-01-10T12:00:00+00:00',
    provider: null,
    forumId: null,
    subtitleLevel: null,
    isAddedByService: false,
    addedReason: null,
    ...fields,
  }
}

/** Creates a source before it is stored, for the series 101. All data is invented. */
export function createNewSource(fields: Partial<NewSource> = {}): NewSource {
  const { id, rank, provider, ...newSource } = createSource({
    topicUrl: 'https://exampletracker.org/forum/viewtopic.php?t=640002',
    topicKey: 'exampletracker:640002',
    infoHash: 'c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00',
  })
  return { ...newSource, ...fields }
}
