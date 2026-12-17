import type { StoryContext } from '@storybook/react-vite'
import { expect, waitFor, within } from 'storybook/test'
import type { IconName } from '../components/icons'
import { getContrastRatio } from './contrast'
import { DARK_COLORS } from './dark-colors'

/** True in the story tests, false inside Storybook. Vitest runs the stories in the mode 'test'. */
export const isStoryTest = import.meta.env.MODE === 'test'

export function countRunningAnimations(element: HTMLElement): number {
  return element.getAnimations({ subtree: true }).filter((animation) => animation.playState === 'running').length
}

/**
 * For a story with the tag 'reduced-motion'. Storybook cannot ask the browser for reduced motion,
 * so there the animations still run. The story test runs such a story in a browser that asks for it.
 * Returns whether the motion is reduced.
 */
export async function expectNoMotionWhenReduced(element: HTMLElement): Promise<boolean> {
  const isMotionReduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  if (isStoryTest) await expect(isMotionReduced).toBe(true)
  await waitFor(() => expect(countRunningAnimations(element)).toBe(isMotionReduced ? 0 : 1))
  return isMotionReduced
}

/**
 * For a story with the tag 'forced-colors'. Storybook cannot turn on the forced colors of the system, so there the
 * story asserts nothing. The story test runs such a story in a browser with forced colors.
 * Returns whether the colors are forced.
 */
export async function expectForcedColors(): Promise<boolean> {
  const isForced = matchMedia('(forced-colors: active)').matches
  if (isStoryTest) await expect(isForced).toBe(true)
  return isForced
}

/**
 * The parts of the look of an element that forced colors can keep: the background, the shadow and the outline.
 * Two elements with the same text look the same exactly when these parts are equal.
 * Forced colors give every background of the page the color of the page and keep its opacity. So a background with
 * no opacity, or with the color of the page, counts as the page.
 */
export function getDrawnLook(element: Element): string {
  const style = getComputedStyle(element)
  const [red, green, blue, opacity = 1] = style.backgroundColor.match(/[\d.]+/g)!.map(Number)
  const pageColor = getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g)!.slice(0, 3).join()
  const isPage = opacity === 0 || [red, green, blue].join() === pageColor
  const background = isPage ? 'page' : `rgb(${red}, ${green}, ${blue})`
  const outline = style.outlineStyle === 'none' ? 'none' : `${style.outlineStyle} ${style.outlineColor}`
  return [background, style.backgroundImage, style.boxShadow, outline].join(' | ')
}

/** The story tests run in the dark theme, so a color is asserted only there. */
export async function expectFocusRing(element: HTMLElement, theme: unknown) {
  await expect(element).toHaveFocus()
  const style = getComputedStyle(element)
  await expect(style.outlineStyle).toBe('solid')
  await expect(style.outlineWidth).toBe('2px')
  await expect(style.outlineOffset).toBe('2px')
  if (theme === 'dark') await expect(style.outlineColor).toBe(DARK_COLORS.accent)
}

/**
 * Returns the real keyboard and pointer of the browser, which only the story tests have. Inside Storybook it returns
 * nothing. A script event reaches a control behind a modal dialog and does not move the focus like a real click does.
 */
export async function getRealUser() {
  if (!isStoryTest) return undefined
  return (await import('vitest/browser')).userEvent
}

export type StoryCanvas = StoryContext['canvas']
type ScriptUser = StoryContext['userEvent']

type User = {
  click(element: Element, options?: { force?: boolean; position?: { x: number; y: number } }): Promise<unknown>
  keyboard(text: string): Promise<unknown>
  tab(options?: { shift?: boolean }): Promise<unknown>
  /** Removes the text of a field, and leaves the focus in the field. */
  clear(element: Element): Promise<unknown>
  /** Types into a field. The text can name keys, such as '{Enter}'. */
  type(element: Element, text: string): Promise<unknown>
}

/** Returns the real user in the story tests and the script user of Storybook inside Storybook. */
export async function getUser(scriptUser: ScriptUser): Promise<User> {
  return (await getRealUser()) ?? scriptUser
}

/**
 * Clicks on the backdrop of a modal dialog, at the place of a control behind it. Inside Storybook a script click
 * on the dialog element stands in, because the browser sends a click on the backdrop to that element.
 */
export async function clickBackdrop(dialog: HTMLElement, controlBehind: HTMLElement, scriptUser: ScriptUser) {
  const realUser = await getRealUser()
  if (realUser === undefined) await scriptUser.click(dialog)
  else await realUser.click(controlBehind, { force: true })
}

/** Returns the open dialog with the name after its entry animation, which can move the box and fades it in. */
export async function findOpenDialog(
  canvas: StoryCanvas,
  name: string,
  role: 'dialog' | 'alertdialog' = 'dialog',
): Promise<HTMLDialogElement> {
  const dialog = await canvas.findByRole<HTMLDialogElement>(role, { name })
  await waitFor(() => expect(dialog.getAnimations()).toHaveLength(0))
  return dialog
}

export async function expectClosedWithFocusOn(canvas: StoryCanvas, opener: HTMLElement) {
  await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull())
  await expect(opener).toHaveFocus()
}

export function getAnimationNames(element: Element, pseudoElement?: string): string[] {
  return element
    .getAnimations({ subtree: pseudoElement !== undefined })
    .filter((animation) => (animation.effect as KeyframeEffect).pseudoElement === (pseudoElement ?? null))
    .filter((animation) => (animation.effect as KeyframeEffect).target === element)
    .map((animation) => (animation as CSSAnimation).animationName)
}

/**
 * Moves the real pointer of the browser onto the element and calls the assertion. Only the story tests can do this.
 * In Storybook a play function sends script events, which do not set :hover, so the assertion is skipped there.
 */
export async function expectWhileHovered(element: HTMLElement, assertLook: () => Promise<void>) {
  const realUser = await getRealUser()
  if (realUser === undefined) return
  await realUser.hover(element)
  try {
    await assertLook()
  } finally {
    await realUser.unhover(element)
  }
}

/** A running or finished CSS animation of the element or of an element inside it, by the name of its keyframes. */
export function findAnimation(element: Element, name: string): CSSAnimation | undefined {
  const animations = element.getAnimations({ subtree: true }) as CSSAnimation[]
  return animations.find((animation) => animation.animationName === name)
}

/** Waits for the animation with the name and ends it at once, so that no story waits for its time. */
export async function finishAnimation(element: Element, name: string): Promise<void> {
  const animation = await waitFor(() => {
    const found = findAnimation(element, name)
    if (found === undefined) throw new Error(`No animation ${name} runs.`)
    return found
  })
  animation.finish()
}

/** Waits for the CSS animations with the name inside the element, and returns the elements that they animate. */
export async function findAnimatedElements(element: Element, name: string): Promise<(Element | null)[]> {
  return waitFor(() => {
    const animations = element.getAnimations({ subtree: true }) as CSSAnimation[]
    const found = animations.filter((animation) => animation.animationName === name)
    if (found.length === 0) throw new Error(`No animation ${name} runs.`)
    return found.map((animation) => (animation.effect as KeyframeEffect).target)
  })
}

/** The icon with the name inside the element. The query includes icons, which are hidden from assistive technology. */
export function getIcon(element: HTMLElement, name: IconName): HTMLElement {
  return within(element).getByRole('img', { name, hidden: true })
}

/**
 * The checkmark in the cell can be seen. It and each parent up to the cell are visible and fully opaque, and its stroke
 * is fully opaque and has at least 3:1 against the background of the cell.
 */
export async function expectCheckmarkInView(cell: HTMLElement) {
  const svg = cell.querySelector('.watched-check svg')!
  for (let element: Element | null = svg.querySelector('path'); element !== null; element = element.parentElement) {
    const style = getComputedStyle(element)
    await expect([element.tagName, style.visibility, style.opacity, style.display === 'none']).toEqual([
      element.tagName,
      'visible',
      '1',
      false,
    ])
    if (element === cell) break
  }
  await expect(getContrastRatio(getComputedStyle(svg).stroke, getComputedStyle(cell).backgroundColor)).toBeGreaterThanOrEqual(3)
}

/** Whether the chevron in the element is turned to the side. An unturned chevron points down and is wider than high. */
export function isChevronTurned(element: HTMLElement): boolean {
  const box = getIcon(element, 'chevron').getBoundingClientRect()
  return box.height > box.width
}

/**
 * The open tooltip with the title. The tooltip has no role and is hidden from assistive technology, so only the text
 * of its first line finds it.
 */
export function queryTooltip(title: string): HTMLElement | null {
  return within(document.body).queryByText(title)?.parentElement ?? null
}

/** The element is the topmost thing at its own center, so no layer and no backdrop covers it there. */
export async function expectNotCovered(element: Element): Promise<void> {
  const box = element.getBoundingClientRect()
  const topmost = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
  await expect(element.contains(topmost)).toBe(true)
}

/**
 * The element is clipped to one pixel. It is still drawn, so assistive technology reads it.
 * An element that is not drawn at all has no size.
 */
export async function expectHiddenFromViewOnly(element: Element): Promise<void> {
  const box = element.getBoundingClientRect()
  await expect([box.width, box.height]).toEqual([1, 1])
}

/** Ends every CSS animation of the page with the name, for example an entry that starts with no opacity. */
export function finishAnimationsNamed(name: string): void {
  for (const animation of document.getAnimations() as CSSAnimation[]) {
    if (animation.animationName === name) animation.finish()
  }
}

/** The toast stack inside the container with the toast that holds the text, after the entry of the toast. */
export async function findStackWithToast(container: HTMLElement, text: string): Promise<HTMLElement> {
  const stack = await within(container).findByRole('status', { name: 'Messages' })
  await within(stack).findByText(text)
  // The entry starts with no opacity.
  finishAnimationsNamed('toast-enter')
  return stack
}

/** The time in milliseconds after which the first toast of the stack closes. */
export function getTimerDuration(stack: HTMLElement): unknown {
  return findAnimation(stack, 'toast-timer')!.effect!.getComputedTiming().duration
}

export function getFileTreeRows(canvas: StoryCanvas): HTMLElement[] {
  return within(canvas.getByRole('region', { name: 'Torrent' })).getAllByRole('listitem')
}

/**
 * The file tree shows exactly the expected rows, from top to bottom. Each row is given by its depth and by the name
 * of its folder or of its file. A row at the top level has the depth 0.
 */
export async function expectFileTreeRows(canvas: StoryCanvas, expected: readonly (readonly [number, string])[]) {
  const rows = getFileTreeRows(canvas)
  await expect(rows.map((row) => Number(row.getAttribute('aria-level')) - 1)).toEqual(expected.map(([depth]) => depth))
  for (const [index, [, name]] of expected.entries()) await expect(within(rows[index]!).getByText(name)).toBeVisible()
}

export function getFileTreeRowByName(canvas: StoryCanvas, name: string): HTMLElement {
  const row = getFileTreeRows(canvas).find((candidate) => within(candidate).queryByText(name) !== null)
  if (row === undefined) throw new Error(`The file tree has no row with the name ${name}.`)
  return row
}

/**
 * The texts of the row of the file tree that holds the name, as the owner reads them: one text for each part.
 * The text of a code field is no text of the row. A story reads it as the value of the field.
 */
export function getFileTreeRowTexts(canvas: StoryCanvas, name: string): string[] {
  return getElementTexts(getFileTreeRowByName(canvas, name))
}

/** The texts of a row as the owner reads them. The browser puts each part of a row on a line of its own. */
export function getElementTexts(row: HTMLElement): string[] {
  return row.innerText.split('\n').filter((text) => text !== '')
}

/** The check box, the code field and the button of the episode picker of the video row with the name. */
export function getRowControls(canvas: StoryCanvas, name: string) {
  const row = within(getFileTreeRowByName(canvas, name))
  return {
    checkbox: row.getByRole<HTMLInputElement>('checkbox', { name: `Select ${name}` }),
    codeField: row.getByRole<HTMLInputElement>('combobox', { name: `Episode code for ${name}` }),
    // Only a row of the list view has this button, so the row is asked for it when a story reads it.
    get pickerButton() {
      return row.getByRole('button', { name: `Choose the episode for ${name}` })
    },
  }
}

type ScreenPoint = { x: number; y: number }

export function getCenter(element: Element): ScreenPoint {
  const box = element.getBoundingClientRect()
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 }
}

/** The place of the ring at the start of an episode row, where the end marker of a line stands. */
export function getRingCenter(row: HTMLElement): ScreenPoint {
  return { x: row.getBoundingClientRect().left + 8, y: getCenter(row).y }
}

/**
 * The line of a link as the screen shows it: its group, its curve, its end marker when it has one, and both ends
 * of the curve as places of the window. The line is found by its name, which names the file and the episode.
 * The layer of the lines is hidden from assistive technology, so the queries include hidden elements.
 */
export function getLineOnScreen(canvas: StoryCanvas, fileName: string, code: string) {
  const group = canvas.getByRole('group', { name: `${fileName} to ${code}`, hidden: true })
  const endMarker = within(group).queryByRole<SVGCircleElement & HTMLElement>('img', {
    name: 'End marker',
    hidden: true,
  })
  return { group, ...getCurveOnScreen(group), endMarker }
}

/** The curve of a line, and both of its ends as places of the window. */
function getCurveOnScreen(group: HTMLElement) {
  const curve = within(group).getByRole<SVGPathElement & HTMLElement>('img', { name: 'Curve', hidden: true })
  const getPoint = (length: number): ScreenPoint => {
    const { x, y } = curve.getPointAtLength(length).matrixTransform(curve.getScreenCTM()!)
    return { x, y }
  }
  return { curve, start: getPoint(0), end: getPoint(curve.getTotalLength()) }
}

/** The preview lines of a running drag, in the order of the drawing. A line that is not possible is red. */
export function getPreviewLinesOnScreen(canvas: StoryCanvas) {
  const names = /^(Planned link|Link that is not possible)$/
  return canvas.queryAllByRole('group', { name: names, hidden: true }).map((group) => {
    const isRefused = group.getAttribute('aria-label') !== 'Planned link'
    return { isRefused, ...getCurveOnScreen(group) }
  })
}

/** The names of the lines of the links, which name the file and the episode of each line. */
export function queryLinkLineTitles(canvas: StoryCanvas): string[] {
  const groups = canvas.queryAllByRole('group', { name: / to S\d+E\d+$/, hidden: true })
  return groups.map((group) => group.getAttribute('aria-label')!)
}

/** The row of an episode in the episodes column, by its code. The name of the row starts with the code. */
export function getEpisodeRow(canvas: StoryCanvas, code: string): HTMLElement {
  return canvas.getByRole('button', { name: new RegExp(`^${code},`) })
}

/** The download mark of an episode row with a selected file. It is an icon with the name 'Downloads'. */
export function getDownloadMark(episodeRow: HTMLElement): HTMLElement {
  return within(episodeRow).getByRole('img', { name: 'Downloads' })
}

/** The header of a season in the episodes column, by its title, such as 'Season 2' or 'Specials'. */
export function getSeasonHeader(canvas: StoryCanvas, title: string): HTMLElement {
  return canvas.getByRole('button', { name: new RegExp(`^${title} \\d+ episodes?`) })
}

/** The port at the end of the row of a video file in the lines view. */
export function getFilePort(canvas: StoryCanvas, fileName: string): HTMLElement {
  return canvas.getByRole('button', { name: `Link ${fileName} to an episode` })
}

/** An armed row of the file tree has an outline of 2 px, and a row that is not armed has none. */
export async function expectArmedOutline(row: HTMLElement, isArmed: boolean) {
  const { outlineStyle, outlineWidth } = getComputedStyle(row)
  if (isArmed) await expect([outlineStyle, outlineWidth]).toEqual(['solid', '2px'])
  else await expect(outlineStyle).toBe('none')
}

/** The view switch of the tools bar of the mapper, as a place to search for its buttons. */
export function getViewSwitch(canvas: StoryCanvas) {
  return within(canvas.getByRole('group', { name: 'View' }))
}

/** The scrolling list of the episodes column. */
export function getEpisodeList(canvas: StoryCanvas): HTMLElement {
  return canvas.getByRole('group', { name: 'Episodes' })
}

/** The texts of the pills that count the linked rows outside the visible part of a column. */
export function queryPills(canvas: StoryCanvas): string[] {
  const pills = canvas.queryAllByRole('button', { name: /linked (files?|episodes?) (above|below)$/ })
  return pills.map((pill) => pill.textContent)
}

/** The area in square px that the boxes of two elements share. */
export function getOverlap(first: Element, second: Element): number {
  const [one, other] = [first.getBoundingClientRect(), second.getBoundingClientRect()]
  const width = Math.min(one.right, other.right) - Math.max(one.left, other.left)
  const height = Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top)
  return Math.max(0, width) * Math.max(0, height)
}

/** True when the middle of the element lies inside the box of the scrolling list. */
export function isInView(element: Element, list: Element): boolean {
  const { y } = getCenter(element)
  const box = list.getBoundingClientRect()
  return y >= box.top && y <= box.bottom
}

/**
 * Presses a button that stands in for the page. Such a button is behind the open mapper, where only a script click
 * reaches it.
 */
export function pressBehindTheMapper(canvas: StoryCanvas, name: string) {
  canvas.getByRole<HTMLButtonElement>('button', { name }).click()
}

/**
 * The facts of the footer as the owner reads them: each value with its caption. The facts of the head stand first
 * in the mapper, and the first fact of the footer has the caption 'file' or 'files'.
 */
export function getFooterFactTexts(canvas: StoryCanvas): string[] {
  const captions = canvas.getAllByRole('term').map((caption) => caption.textContent)
  const values = canvas.getAllByRole('definition').map((value) => value.textContent)
  const firstIndex = captions.findIndex((caption) => /^files?$/.test(caption))
  return captions.slice(firstIndex).map((caption, index) => `${values[firstIndex + index]} ${caption}`)
}

export function findProblemList(canvas: StoryCanvas, title = 'One problem stops the download'): Promise<HTMLElement> {
  return canvas.findByRole('group', { name: title })
}

export async function expectNoProblemList(canvas: StoryCanvas) {
  await waitFor(() => expect(canvas.queryByRole('group', { name: /stops? the download$/ })).toBeNull())
}

type PointerOptions = Pick<PointerEventInit, 'shiftKey' | 'altKey' | 'pointerType' | 'buttons'>

function sendPointerEvent(type: string, target: Element, place: ScreenPoint, options: PointerOptions) {
  const isDown = type === 'pointerdown' || type === 'pointermove'
  const init = { pointerId: 1, isPrimary: true, pointerType: 'mouse', button: 0, buttons: isDown ? 1 : 0, ...options }
  const bubbling = { bubbles: true, cancelable: true, composed: true }
  target.dispatchEvent(new PointerEvent(type, { ...bubbling, ...init, clientX: place.x, clientY: place.y }))
}

/**
 * A pointer that the story moves with script events. The real pointer of the browser can click and hover, but it
 * cannot hold the button down while it moves. Each event goes to the element at its place, like a real one.
 */
export const scriptPointer = {
  press(target: Element, place: ScreenPoint = getCenter(target), options: PointerOptions = {}) {
    sendPointerEvent('pointerdown', target, place, options)
  },
  move(place: ScreenPoint, options: PointerOptions = {}) {
    sendPointerEvent('pointermove', document.elementFromPoint(place.x, place.y) ?? document.body, place, options)
  },
  release(place: ScreenPoint, options: PointerOptions = {}) {
    sendPointerEvent('pointerup', document.elementFromPoint(place.x, place.y) ?? document.body, place, options)
  },
  cancel(place: ScreenPoint, options: PointerOptions = {}) {
    sendPointerEvent('pointercancel', document.elementFromPoint(place.x, place.y) ?? document.body, place, options)
  },
}

/** The rows of the episodes column that show the look of a drop target. Only the row under a drag shows it. */
export function getDropTargetRows(canvas: StoryCanvas): HTMLElement[] {
  const rows = within(getEpisodeList(canvas)).getAllByRole('button')
  return rows.filter((row) => getComputedStyle(row).outlineStyle === 'dashed')
}
