import { buildAnimeLists, parseFribbList, parseScudLeeList } from './anime-lists'

/**
 * Invented lists in the form of the Fribb list and the ScudLee list. The ids are not real.
 * The Fribb file wraps the entries with a note, so the text of the list is the entries alone.
 */
const fribbFixture: { entries: unknown[] } = await Bun.file(new URL('./anime-lists.fribb.fixture.json', import.meta.url)).json()

export const FRIBB_LIST_TEXT = JSON.stringify(fribbFixture.entries)
export const SCUDLEE_LIST_TEXT = await Bun.file(new URL('./anime-lists.scudlee.fixture.xml', import.meta.url)).text()
export const FIXTURE_LISTS = buildAnimeLists(parseFribbList(FRIBB_LIST_TEXT), parseScudLeeList(SCUDLEE_LIST_TEXT))

export const TVDB_IDS = { bleach: 990201, danDaDan: 990301, openRange: 990101 }
