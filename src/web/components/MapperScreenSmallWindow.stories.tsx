import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor, within } from 'storybook/test'
import { getFileTreeRows, getUser, isStoryTest } from '../stories/assertions'
import { MAPPER_SCREEN_META, MapperScreenStory, findMapper, getConfirmButton } from '../stories/mapper-screen'
import {
  EXTREME_SERIES_TITLE,
  EXTREME_TITLE_SERIES_LIST,
  LONG_SERIES_TITLE,
  LONG_TITLE_SERIES_LIST,
  WINDOW_SIZES,
  changeWindow,
  createManyFilesMapper,
  createMapperWithPriorityError,
  createMapperWithProblems,
  createRefusedMapper,
  expectNoProblems,
  findOverlaps,
  findRowProblems,
  findStrayBoxes,
  getFooterOf,
  getScrollerOf,
  getSightOf,
  showTheReleaseNameInFull,
} from '../stories/small-window'

const meta = {
  ...MAPPER_SCREEN_META,
  title: 'Screens/MapperScreen/SmallWindow',
} satisfies Meta<typeof MapperScreenStory>

export default meta
type Story = StoryObj<typeof meta>
type PlayContext = Parameters<NonNullable<Story['play']>>[0]

/** A series with several sources gives the follow switch its longest help text. */
const MANY_SOURCES = 5

/** From this height of the window on, the head stands above the scroll area. A lower window scrolls the head with it. */
const HEAD_KEEPS_ITS_PLACE_FROM = 640

/** The head scrolls by itself when it is higher than this share of the window. */
const HEAD_LIMIT = 0.29

/** The button 'Show the file' of a problem is a link button. 24 px is the smallest target size of the page. */
const LEAST_LINK_BUTTON_HEIGHT = 24

const LONG_MAPPING_TITLE = `Map files to episodes of ${LONG_SERIES_TITLE}`

const SMALL_FOLDERS = { seasonCount: 2, unmappedCount: 3 }
const MAPPER_WITH_25_FILES = createManyFilesMapper(25, SMALL_FOLDERS)
const MAPPER_WITH_LONG_NAMES = createManyFilesMapper(25, {
  ...SMALL_FOLDERS,
  hasLongNames: true,
})
const MAPPER_WITH_LONG_RELEASE_NAME = createManyFilesMapper(25, { ...SMALL_FOLDERS, hasLongReleaseName: true })
const MAPPER_WITH_EVERY_MESSAGE = createRefusedMapper(
  createMapperWithPriorityError(createMapperWithProblems(25, { ...SMALL_FOLDERS, hasLongReleaseName: true })),
)

const MAPPER_WITH_LONG_NAMES_AND_EVERY_MESSAGE = createRefusedMapper(
  createMapperWithPriorityError(
    createManyFilesMapper(25, { ...SMALL_FOLDERS, hasLongNames: true, hasLongReleaseName: true }),
  ),
)

/**
 * The head stands above the scroll area or scrolls with it, by the height of the window. A head that stands above the
 * area scrolls by itself when it is higher than its share of the window, and only a story with a long title allows that.
 */
async function expectTheHeadPlace(mapper: HTMLElement, scroller: HTMLElement, mayHeadScroll: boolean) {
  const head = mapper.querySelector<HTMLElement>('.mapper-head')!
  const isScrolledByItself = head.scrollHeight > head.clientHeight + 1
  if (window.innerHeight < HEAD_KEEPS_ITS_PLACE_FROM) {
    await expect([scroller.contains(head), isScrolledByItself]).toEqual([true, false])
    return
  }
  await expect(scroller.contains(head)).toBe(false)
  if (!mayHeadScroll) await expect(isScrolledByItself).toBe(false)
  await expect(head.getBoundingClientRect().bottom).toBeLessThanOrEqual(scroller.getBoundingClientRect().top + 0.5)
  await expect(head.getBoundingClientRect().height).toBeLessThanOrEqual(window.innerHeight * HEAD_LIMIT + 1)
  // The head keeps its place, and the close button stays within reach, also at the end of the rows.
  scroller.scrollTop = scroller.scrollHeight
  const box = head.getBoundingClientRect()
  await expect(box.top).toBe(0)
  // A head that scrolls by itself can show another part. The browser scrolls it to the control that has the focus.
  if (isScrolledByItself) return
  const close = within(head).getByRole('button', { name: 'Close' }).getBoundingClientRect()
  await expect(
    head.contains(document.elementFromPoint(close.left + close.width / 2, close.top + close.height / 2)),
  ).toBe(true)
}

/** The footer stands outside of the scroll area, at the bottom of the window. */
async function expectTheFooterKeepsItsPlace(footer: HTMLElement) {
  const box = footer.getBoundingClientRect()
  await expect([box.left, box.right, box.bottom]).toEqual([0, window.innerWidth, window.innerHeight])
}

/** Scrolls to every row, one after the other, and checks each row, the end of the list and the confirm button. */
async function expectTheMapperCanBeUsed(
  { canvas }: Pick<PlayContext, 'canvas'>,
  title: string,
  mayHeadScroll: boolean,
) {
  const mapper = await findMapper(canvas, title)
  const footer = getFooterOf(mapper)
  const rows = getFileTreeRows(canvas)
  const scroller = getScrollerOf(rows[0]!)

  scroller.scrollTop = 0
  await expectNoProblems(findOverlaps(mapper))
  await expectNoProblems(findStrayBoxes(mapper))
  await expectTheHeadPlace(mapper, scroller, mayHeadScroll)
  scroller.scrollTop = 0
  // The area is as high as the highest row, so that a person sees each row from its top to its bottom.
  const sight = getSightOf(scroller, footer)
  const highestRow = Math.max(...rows.map((row) => row.getBoundingClientRect().height))
  await expect(sight.height).toBeGreaterThanOrEqual(highestRow)
  await expect(footer.getBoundingClientRect().height).toBeLessThanOrEqual(window.innerHeight / 2 + 1)
  await expectTheFooterKeepsItsPlace(footer)

  await expectNoProblems(findRowProblems(rows, footer))

  // The last thing in the scroll area is the problem list, or the last row when the mapper has no problem list.
  const list = canvas.queryByRole('group', { name: /stops? the download$/ })
  // The list can be higher than the sight, so each problem must be reachable on its own.
  const lastParts = list === null ? [rows.at(-1)!] : [...list.querySelectorAll<HTMLElement>('li')]
  await expectNoProblems(findRowProblems(lastParts, footer, list === null ? undefined : LEAST_LINK_BUTTON_HEIGHT))
  scroller.scrollTop = scroller.scrollHeight
  const lastBox = lastParts.at(-1)!.getBoundingClientRect()
  await expect(lastBox.bottom).toBeLessThanOrEqual(getSightOf(scroller, footer).bottom + 0.5)
  await expectTheFooterKeepsItsPlace(footer)
  await expectTheConfirmButtonIsReachable(canvas)
  await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
  await expect(mapper.scrollWidth).toBe(window.innerWidth)
  scroller.scrollTop = 0
}

async function expectTheConfirmButtonIsReachable(canvas: PlayContext['canvas']) {
  const button = getConfirmButton(canvas)
  button.scrollIntoView({ block: 'nearest' })
  const box = button.getBoundingClientRect()
  const { innerWidth, innerHeight } = window
  await expect([box.left >= 0, box.top >= 0, box.right <= innerWidth, box.bottom <= innerHeight]).toEqual([
    true,
    true,
    true,
    true,
  ])
  await expect(box.height).toBeGreaterThanOrEqual(40)
  const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
  await expect(button.contains(hit)).toBe(true)
}

/**
 * Runs the checks in every size of a phone. Only the story tests can change the size of the window. Storybook shows
 * the story in its viewport, so there the checks run once, in the size of the window that the story has.
 */
async function expectTheMapperCanBeUsedAtEverySize(
  context: PlayContext,
  title = 'Map files to episodes of Moonlit Harbor',
  mayHeadScroll = false,
) {
  await findMapper(context.canvas, title)
  const failures: string[] = []
  const sizes = isStoryTest ? WINDOW_SIZES : [[window.innerWidth, window.innerHeight] as const]
  for (const [width, height] of sizes) {
    await changeWindow(width, height)
    await waitFor(() => expect([window.innerWidth, window.innerHeight]).toEqual([width, height]))
    try {
      await expectTheMapperCanBeUsed(context, title, mayHeadScroll)
    } catch (error) {
      failures.push(`${width}x${height}: ${error instanceof Error ? error.message : error}`)
    }
  }
  await expect(failures.join('\n')).toBe('')
}

const FIRST_SIZE = { viewport: { value: 'height568', isRotated: false } }

export const EveryRowCanBeUsedAtEverySize: Story = {
  args: { state: MAPPER_WITH_25_FILES, sourceCount: 2 },
  globals: FIRST_SIZE,
  play: (context) => expectTheMapperCanBeUsedAtEverySize(context),
}

export const APriorityErrorLeavesEveryRowUsableAtEverySize: Story = {
  args: {
    state: createMapperWithPriorityError(MAPPER_WITH_25_FILES),
    sourceCount: 2,
  },
  globals: FIRST_SIZE,
  play: async (context) => {
    await context.canvas.findByText('Enter a whole number from 0 to 99.')
    await expectTheMapperCanBeUsedAtEverySize(context)
  },
}

export const TheProblemListLeavesEveryRowUsableAtEverySize: Story = {
  args: { state: createMapperWithProblems(25, SMALL_FOLDERS), sourceCount: 2 },
  globals: FIRST_SIZE,
  play: (context) => expectTheMapperCanBeUsedAtEverySize(context),
}

export const ADownloadErrorLeavesEveryRowUsableAtEverySize: Story = {
  args: { state: createRefusedMapper(MAPPER_WITH_25_FILES), sourceCount: 2 },
  globals: FIRST_SIZE,
  play: async (context) => {
    await context.canvas.findByText(/The download did not start/)
    await expectTheMapperCanBeUsedAtEverySize(context)
  },
}

export const TheLongestHelpTextOfTheFollowSwitchLeavesEveryRowUsableAtEverySize: Story = {
  args: { state: MAPPER_WITH_25_FILES, sourceCount: MANY_SOURCES },
  globals: FIRST_SIZE,
  play: async (context) => {
    const mapper = await findMapper(context.canvas, 'Map files to episodes of Moonlit Harbor')
    await expect(within(getFooterOf(mapper)).getByText(/Each new episode downloads/)).toBeVisible()
    await expectTheMapperCanBeUsedAtEverySize(context)
  },
}

export const OneFileCanBeUsedAtEverySize: Story = {
  args: { state: createManyFilesMapper(1), sourceCount: 2 },
  globals: FIRST_SIZE,
  play: (context) => expectTheMapperCanBeUsedAtEverySize(context),
}

export const TwoHundredFilesCanBeUsedAtEverySize: Story = {
  args: {
    state: createManyFilesMapper(200, { seasonCount: 4 }),
    sourceCount: 2,
  },
  globals: FIRST_SIZE,
  play: (context) => expectTheMapperCanBeUsedAtEverySize(context),
}

export const LongNamesCanBeUsedAtEverySize: Story = {
  args: { state: MAPPER_WITH_LONG_NAMES, sourceCount: 2 },
  globals: FIRST_SIZE,
  play: (context) => expectTheMapperCanBeUsedAtEverySize(context),
}

export const UnmappedFilesCanBeUsedAtEverySize: Story = {
  args: {
    state: createManyFilesMapper(30, { seasonCount: 3, unmappedCount: 12 }),
    sourceCount: 2,
  },
  globals: FIRST_SIZE,
  play: (context) => expectTheMapperCanBeUsedAtEverySize(context),
}

/** The title needs several lines, and the release name is shown in full. */
async function showTheReleaseNameInFullOfTheLongTitle({ canvas, userEvent }: PlayContext) {
  const user = await getUser(userEvent)
  await showTheReleaseNameInFull(await findMapper(canvas, LONG_MAPPING_TITLE), user)
}

export const ALongSeriesTitleLeavesEveryRowUsableAtEverySize: Story = {
  args: {
    state: MAPPER_WITH_LONG_RELEASE_NAME,
    sourceCount: 2,
    seriesList: LONG_TITLE_SERIES_LIST,
  },
  globals: FIRST_SIZE,
  play: async (context) => {
    await showTheReleaseNameInFullOfTheLongTitle(context)
    await expectTheMapperCanBeUsedAtEverySize(context, LONG_MAPPING_TITLE, true)
  },
}

export const ALongSeriesTitleWithEveryMessageLeavesEveryRowUsableAtEverySize: Story = {
  args: {
    state: MAPPER_WITH_EVERY_MESSAGE,
    sourceCount: MANY_SOURCES,
    seriesList: LONG_TITLE_SERIES_LIST,
  },
  globals: FIRST_SIZE,
  play: async (context) => {
    await showTheReleaseNameInFullOfTheLongTitle(context)
    await expectTheMapperCanBeUsedAtEverySize(context, LONG_MAPPING_TITLE, true)
  },
}

export const ALongTitleWithLongNamesAndEveryMessageLeavesEveryRowUsableAtEverySize: Story = {
  args: {
    state: MAPPER_WITH_LONG_NAMES_AND_EVERY_MESSAGE,
    sourceCount: MANY_SOURCES,
    seriesList: LONG_TITLE_SERIES_LIST,
  },
  globals: FIRST_SIZE,
  play: async (context) => {
    await showTheReleaseNameInFullOfTheLongTitle(context)
    await expectTheMapperCanBeUsedAtEverySize(context, LONG_MAPPING_TITLE, true)
  },
}

/** The head and the footer are higher than their shares of the window, and each scrolls by itself. */
export const AnExtremelyLongSeriesTitleLeavesEveryRowUsableAtEverySize: Story = {
  args: {
    state: MAPPER_WITH_LONG_RELEASE_NAME,
    sourceCount: 2,
    seriesList: EXTREME_TITLE_SERIES_LIST,
  },
  globals: FIRST_SIZE,
  play: (context) =>
    expectTheMapperCanBeUsedAtEverySize(context, `Map files to episodes of ${EXTREME_SERIES_TITLE}`, true),
}
