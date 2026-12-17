import { expect, waitFor } from 'storybook/test'
import { formatSingleCode } from '../../shared/episodes'
import type { PreviewAnswer, PreviewFile } from '../api'
import type { PickableSeries } from '../components/SeriesPicker'
import { applyMapperAction } from '../mapper-actions'
import { applyDownloadResult, startDownload } from '../mapper-state'
import type { MapperState } from '../mapper-state'
import { getFileTreeRows, getOverlap, getRealUser, isStoryTest } from './assertions'
import type { StoryCanvas } from './assertions'
import { REFUSAL_TEXT } from './mapper-screen'
import { PREVIEW_ANSWER, SERIES_LIST, createLoadedMapper, createVideoFile } from './preview-fixture'

/** The smallest target of a row is the code field with 36 px. */
const MIN_TARGET_HEIGHT = 36

const COLLECTION = 'Moonlit Harbor Complete Collection [WEB-DL 1080p]'
const LONG_TITLE = ' - The Harbor Lights Return After a Very Long Winter and Everybody Waits for the Ships'

/** The title of the series needs at least three lines in the head of a window of 430 px. */
export const LONG_SERIES_TITLE =
  'Moonlit Harbor: The Extremely Long Story of the Lighthouse Keepers Who Wait Every Winter for the Ships That Never Return'

/** The series list of the fixture with the long title for the series of the mapper. */
export const LONG_TITLE_SERIES_LIST: PickableSeries[] = SERIES_LIST.map((series) =>
  series.id === 101 ? { ...series, title: LONG_SERIES_TITLE } : series,
)

/** A title that is higher than any head can be in a window of a phone. */
export const EXTREME_SERIES_TITLE = Array(4).fill(LONG_SERIES_TITLE).join(' ')

export const EXTREME_TITLE_SERIES_LIST: PickableSeries[] = SERIES_LIST.map((series) =>
  series.id === 101 ? { ...series, title: EXTREME_SERIES_TITLE } : series,
)

const LONG_RELEASE_NAME = `${COLLECTION} Extended Directors Cut Remastered Edition With Commentary and Every Bonus Feature`

/** The sizes of the windows of phones: the width and the height. */
export const WINDOW_SIZES = [
  [320, 568],
  [360, 640],
  [375, 667],
  [375, 900],
  [390, 844],
  [412, 915],
  [430, 932],
  [667, 375],
  [375, 350],
] as const

type ManyFilesOptions = {
  /** Every name holds a long title, so that a row needs two lines for its name. */
  hasLongNames?: boolean
  /** The number of videos without a number in their name. They have no link. */
  unmappedCount?: number
  /** The videos stand in this number of folders 'Season 1', 'Season 2' and so on. */
  seasonCount?: number
  /** The release name needs several lines when the owner shows it in full. */
  hasLongReleaseName?: boolean
}

function pad(number: number): string {
  return String(number).padStart(2, '0')
}

/** The path of the video of the episode with the number, in the folder of its season. */
function getManyFilesPath(index: number, { hasLongNames = false, seasonCount = 1 }: ManyFilesOptions = {}): string {
  const title = hasLongNames ? LONG_TITLE : ''
  return `${COLLECTION}/Season ${(index % seasonCount) + 1}/Moonlit Harbor - S01E${pad(index + 1)}${title}.mkv`
}

/** A preview with the number of videos. Sonarr is missing every linked episode, so every linked video is ticked. */
export function createManyFilesPreview(fileCount: number, options: ManyFilesOptions = {}): PreviewAnswer {
  const { hasLongNames = false, unmappedCount = 0, seasonCount = 1, hasLongReleaseName = false } = options
  const linkedCount = fileCount - unmappedCount
  const indexes = Array.from({ length: fileCount }, (_, index) => index)
  const files: PreviewFile[] = indexes.map((index) => {
    if (index >= linkedCount) {
      const title = hasLongNames ? LONG_TITLE : ''
      const path = `${COLLECTION}/Season ${(index % seasonCount) + 1}/Staff talk ${index - linkedCount + 1}${title}.mkv`
      return createVideoFile(path, 700_000_000, {
        reading: null,
        reason: { kind: 'noNumber' },
      })
    }
    const episode = { seasonNumber: 1, episodeNumber: index + 1 }
    return createVideoFile(getManyFilesPath(index, options), 1_400_000_000, {
      numbersOfExplicitCode: [episode.episodeNumber],
      episodes: [episode],
      code: formatSingleCode(episode),
      isSelected: true,
    })
  })
  return {
    ...PREVIEW_ANSWER,
    releaseName: hasLongReleaseName ? LONG_RELEASE_NAME : COLLECTION,
    fileCount,
    totalSize: fileCount * 1_400_000_000,
    files: files.toSorted((first, second) => first.path.localeCompare(second.path)),
    episodes: indexes.slice(0, linkedCount).map((index) => ({
      seasonNumber: 1,
      episodeNumber: index + 1,
      code: formatSingleCode({ seasonNumber: 1, episodeNumber: index + 1 }),
      status: 'missing',
      absoluteNumber: index + 1,
    })),
  }
}

export function createManyFilesMapper(fileCount: number, options: ManyFilesOptions = {}): MapperState {
  return createLoadedMapper(createManyFilesPreview(fileCount, options))
}

/** A mapper in which each video without a number is ticked, and the owner pressed the confirm button. */
export function createMapperWithProblems(fileCount: number, options: ManyFilesOptions): MapperState {
  const preview = createManyFilesPreview(fileCount, options)
  const unmapped = preview.files.filter(({ video }) => video !== null && video.episodes.length === 0)
  const toggles = unmapped.map(({ path }) => ({ kind: 'toggleFile', path } as const))
  return [...toggles, { kind: 'showProblems' } as const].reduce(applyMapperAction, createLoadedMapper(preview))
}

/** A mapper in which the follow priority holds a text that is no number. The footer shows the error. */
export function createMapperWithPriorityError(state: MapperState): MapperState {
  return applyMapperAction(state, { kind: 'setFollowPriority', text: '' })
}

/** A mapper in which the download request was refused. The footer shows the text of the refusal. */
export function createRefusedMapper(state: MapperState): MapperState {
  return applyDownloadResult(startDownload(state), state.id, {
    errorText: REFUSAL_TEXT,
  })!
}

/** Only the story tests can change the size of the window. */
export async function changeWindow(width: number, height: number) {
  if (!isStoryTest) return
  const { page } = await import('vitest/browser')
  await page.viewport(width, height)
}

/** The part of the window in which a person sees rows: from the top of the scroll area down to the footer. */
export type RowsSight = { top: number; bottom: number; height: number }

export function getScrollerOf(element: Element): HTMLElement {
  for (let parent = element.parentElement; parent !== null; parent = parent.parentElement) {
    const { overflowY, display } = getComputedStyle(parent)
    // The style tells which box scrolls, also when its content is too short to scroll now. A box with the display
    // 'contents' has no box of its own, so it does not scroll.
    if ((overflowY === 'auto' || overflowY === 'scroll') && display !== 'contents') return parent
  }
  return document.documentElement
}

export function getFooterOf(mapper: HTMLElement): HTMLElement {
  return mapper.querySelector<HTMLElement>('.mapper-footer')!
}

/** The part of the scroll area that the footer does not cover and that lies inside the window. */
export function getSightOf(scroller: HTMLElement, footer: HTMLElement): RowsSight {
  const box = scroller.getBoundingClientRect()
  const footerTop = footer.getBoundingClientRect().top
  const top = Math.max(box.top, 0)
  const bottom = Math.min(box.bottom, footerTop > top ? footerTop : box.bottom, window.innerHeight)
  return { top, bottom, height: Math.max(0, bottom - top) }
}

/** Scrolls the scroll area so that the top of the element stands at the top of the sight. */
export function scrollToTop(element: Element, scroller: HTMLElement, sight: RowsSight) {
  scroller.scrollTop += element.getBoundingClientRect().top - sight.top
}

/** The parts of a row that a person presses. The target of a check box is its label. */
export function getTargetsOf(row: Element): HTMLElement[] {
  const controls = row.querySelectorAll<HTMLElement>('input[type="checkbox"], .episode-code-input, button')
  return [...controls].map((control) => {
    return control instanceof HTMLInputElement ? control.labels?.[0] ?? control : control
  })
}

/**
 * Scrolls to each row in turn, as a person does who reads the list from the top to the bottom, and collects what
 * is wrong: a row that is not completely inside the sight, and a part of the row that another box covers.
 */
export function findRowProblems(
  rows: readonly HTMLElement[],
  footer: HTMLElement,
  minTargetHeight = MIN_TARGET_HEIGHT,
): string[] {
  const scroller = getScrollerOf(rows[0]!)
  const problems: string[] = []
  for (const [index, row] of rows.entries()) {
    const sight = getSightOf(scroller, footer)
    scrollToTop(row, scroller, sight)
    const box = row.getBoundingClientRect()
    const label = `row ${index + 1} of ${rows.length}`
    if (box.top < sight.top - 0.5 || box.bottom > sight.bottom + 0.5) {
      problems.push(`${label} is ${box.height} px high, and the sight is ${sight.height} px high`)
      continue
    }
    for (const target of getTargetsOf(row)) {
      const targetBox = target.getBoundingClientRect()
      const hit = document.elementFromPoint(targetBox.left + targetBox.width / 2, targetBox.top + targetBox.height / 2)
      if (!target.contains(hit)) problems.push(`${label}: a ${target.tagName} is covered by ${hit?.className}`)
      if (targetBox.right > window.innerWidth) problems.push(`${label}: a ${target.tagName} leaves the window`)
      if (targetBox.height < minTargetHeight - 0.5) {
        problems.push(`${label}: a ${target.tagName} is ${targetBox.height} px high`)
      }
    }
  }
  return problems
}

/** True when the owner can scroll the box. The scroll position goes back to its place. */
function canScroll(box: HTMLElement): boolean {
  const place = box.scrollTop
  box.scrollTop = place === 0 ? 1 : 0
  const isScrolled = box.scrollTop !== place
  box.scrollTop = place
  return isScrolled
}

/** The boxes of the parts of the mapper that stand one under the other must not share an area. */
export function findOverlaps(mapper: HTMLElement): string[] {
  const parts = ['.mapper-head', '.mapper-tools', '.mapper-banner', '.mapper-body', '.problem-list', '.mapper-footer']
    .map((selector) => mapper.querySelector<HTMLElement>(selector))
    .filter((part) => part !== null)
  const scroller = getScrollerOf(mapper.querySelector('.mapper-body')!)
  // The parts that scroll can stand outside of the scroll area, and only the part inside it is drawn.
  const area = scroller.getBoundingClientRect()
  const drawn = parts.filter((part) => {
    const box = part.getBoundingClientRect()
    return box.bottom > area.top && box.top < area.bottom
  })
  const overlaps = drawn.flatMap((part, index) =>
    drawn
      .slice(index + 1)
      .filter((other) => getOverlap(part, other) > 0 && !part.contains(other) && !other.contains(part))
      .map((other) => `${part.className} overlaps ${other.className}`),
  )
  // A part whose content is higher than its box shows the rest over the next part, unless the owner can scroll it.
  const cutOff = parts
    .filter((part) => !scroller.contains(part) || drawn.includes(part))
    .filter((part) => part.scrollHeight > part.clientHeight + 1 && !canScroll(part))
    .map((part) => `${part.className} is ${part.clientHeight} px high and has ${part.scrollHeight} px of content`)
  return [...overlaps, ...cutOff]
}

/** True when the owner can scroll the box sideways. The scroll position goes back to its place. */
function canScrollSideways(box: HTMLElement): boolean {
  if (box.scrollWidth <= box.clientWidth) return false
  const place = box.scrollLeft
  box.scrollLeft = place === 0 ? 1 : 0
  const isScrolled = box.scrollLeft !== place
  box.scrollLeft = place
  return isScrolled
}

/** True when a box of the mapper around the element can scroll sideways. The owner then reaches the element. */
function isReachableSideways(element: HTMLElement, mapper: HTMLElement, cache: Map<HTMLElement, boolean>): boolean {
  for (let parent = element.parentElement; parent !== null && parent !== mapper; parent = parent.parentElement) {
    if (!cache.has(parent)) cache.set(parent, canScrollSideways(parent))
    if (cache.get(parent)) return true
  }
  return false
}

/** Shows the release name of the head in full, so that it needs several lines. */
export async function showTheReleaseNameInFull(
  mapper: HTMLElement,
  user: { click: (element: Element) => Promise<unknown> },
) {
  const name = mapper.querySelector<HTMLElement>('.mapper-release-name')!
  await user.click(name)
  await expect(name).toHaveAttribute('aria-expanded', 'true')
}

/** A part of the mapper whose box reaches over the left or the right edge of the window. */
export function findStrayBoxes(mapper: HTMLElement): string[] {
  const cache = new Map<HTMLElement, boolean>()
  return [...mapper.querySelectorAll<HTMLElement>('*')]
    .filter((element) => {
      const box = element.getBoundingClientRect()
      const isOutside = box.width > 1 && (box.left < -0.5 || box.right > window.innerWidth + 0.5)
      return isOutside && !isReachableSideways(element, mapper, cache)
    })
    .map((element) => `${element.tagName} ${element.className} leaves the window`)
}

export async function expectNoProblems(problems: readonly string[]) {
  await expect(problems.slice(0, 3).join('; ')).toBe('')
}

/** The part of the window in which the rows of the mapper are seen. */
export function getRowsSight(canvas: StoryCanvas): RowsSight {
  const list = canvas.getByRole('region', { name: 'Torrent' }).querySelector<HTMLElement>('li')!
  return getSightOf(getScrollerOf(list), getFooterOf(list.closest('dialog')!))
}

/** The box of the element lies in the sight, and the middle of the element is not covered by another box. */
export function findHiddenPart(element: HTMLElement, sight: RowsSight): string | null {
  const box = element.getBoundingClientRect()
  if (box.top < sight.top - 0.5 || box.bottom > sight.bottom + 0.5) {
    return `the box of the element is [${box.top}, ${box.bottom}] and the sight is [${sight.top}, ${sight.bottom}]`
  }
  const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
  return element.contains(hit) ? null : `${hit?.className} covers the element`
}

/**
 * An element whose box does not scroll but whose scroll position is not zero. Nobody can scroll it back. The style
 * tells whether the owner can scroll a box, and a script can move a box that the owner cannot.
 */
export function findHiddenScrolled(root: HTMLElement): string[] {
  return [root, ...root.querySelectorAll<HTMLElement>('*')]
    .filter((element) => element.scrollTop > 0 && !['auto', 'scroll'].includes(getComputedStyle(element).overflowY))
    .map((element) => `${element.className} is scrolled to ${element.scrollTop}`)
}

/** The index of the first row that a person sees at the top of the rows. */
export function getTopRowIndex(canvas: StoryCanvas): number {
  const { top } = getRowsSight(canvas)
  return getFileTreeRows(canvas).findIndex((row) => row.getBoundingClientRect().bottom > top + 0.5)
}

/** Reads the top row after the next frame, because a script scroll sends its scroll event at the next frame. */
export async function readTopRowIndex(canvas: StoryCanvas): Promise<number> {
  await new Promise((resolve) => requestAnimationFrame(resolve))
  return getTopRowIndex(canvas)
}

/** After a change of the window, the row that stood at the top stays at the top, within one row. */
export async function expectTheTopRowStays(canvas: StoryCanvas, rowIndex: number) {
  await waitFor(() => expect(Math.abs(getTopRowIndex(canvas) - rowIndex)).toBeLessThanOrEqual(1))
}

/** The focused element lies completely in the sight of the rows, and no other box covers its middle. */
export async function expectTheFocusInSight(canvas: StoryCanvas) {
  const focused = document.activeElement as HTMLElement
  await waitFor(() => expect(findHiddenPart(focused, getRowsSight(canvas))).toBeNull())
}

/** The parts of the mapper that a turn of the wheel over the rows moves. */
export type MovedParts = { rows: boolean; tools: boolean; head: boolean }

/** Turns the real wheel over a row in the sight and tells which parts of the mapper move with the rows. */
export async function turnTheWheelOverTheRows(canvas: StoryCanvas, mapper: HTMLElement): Promise<MovedParts> {
  const rows = getFileTreeRows(canvas)
  const tools = mapper.querySelector<HTMLElement>('.mapper-tools')!
  const head = mapper.querySelector<HTMLElement>('.mapper-head')!
  const getTops = () => [rows[0]!, tools, head].map((part) => part.getBoundingClientRect().top)
  const before = getTops()
  const user = (await getRealUser())!
  await user.wheel(rows[Math.min(getTopRowIndex(canvas) + 1, rows.length - 1)]!, { delta: { y: 60 } })
  await waitFor(() => expect(getTops()[0]).not.toBe(before[0]))
  const [, toolsTop, headTop] = getTops()
  return { rows: true, tools: toolsTop !== before[1], head: headTop !== before[2] }
}

/**
 * Every control and every file name of the rows lies inside the window, or the owner can scroll it into view. The
 * window as a whole does not scroll sideways.
 */
export function findSidewaysProblems(rows: readonly HTMLElement[]): string[] {
  const problems: string[] = []
  for (const [index, row] of rows.entries()) {
    const parts = [...getTargetsOf(row), ...row.querySelectorAll<HTMLElement>('.file-row-name')]
    for (const part of parts) {
      part.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      const box = part.getBoundingClientRect()
      const label = `row ${index + 1}: a ${part.tagName} ${part.className}`
      if (box.left < -0.5 || box.right > window.innerWidth + 0.5) {
        problems.push(`${label} is at [${box.left}, ${box.right}] in a window of ${window.innerWidth} px`)
      }
    }
  }
  if (document.documentElement.scrollWidth > window.innerWidth) problems.push('the page scrolls sideways')
  return problems
}
