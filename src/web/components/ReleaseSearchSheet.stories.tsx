import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import type { CSSProperties } from 'react'
import { expect, fn, waitFor, within } from 'storybook/test'
import type { ReleaseSearchResult } from '../api'
import {
  applyOwnerTitles,
  applyPreviewRelease,
  applySearchResult,
  closeSearch,
  getSearchErrorKey,
  showMoreReleases,
  startSearch,
} from '../release-search'
import type { ReleaseSearch } from '../release-search'
import {
  expectClosedWithFocusOn,
  expectFocusRing,
  findOpenDialog,
  finishAnimationsNamed,
  getAnimationNames,
  getRealUser,
  getUser,
} from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import { POSTER_URL } from '../stories/posters'
import { createMovieRelease, createRelease, createSearchResult } from '../stories/state-fixture'
import { Button } from './Button'
import { ReleaseSearchSheet } from './ReleaseSearchSheet'

const TITLE = 'Moonlit Harbor, season 2'
const MISSING_CODES = ['S02E05', 'S02E06']
const SEARCH_ERROR = 'Sonarr did not answer within 300 seconds. Check that Sonarr is running, then try again.'
// More than 160 characters.
const LONG_SEARCH_ERROR =
  'rutracker: Jackett answered 401 to the search, because the API key is not valid any more. ' +
  'Open the settings of Jackett, copy the new key to JACKETT_API_KEY and search again.'

const PART_05 = createRelease({ id: 31, title: 'Moonlit Harbor - 05 [1080p]', coveredCodes: ['S02E05'], seeders: 40 })
// The preview of this release goes through a magnet link, and the release has no topic link.
const PART_06 = createRelease({
  id: 32,
  provider: 'kinozal',
  title: 'Moonlit Harbor - 06 [720p]',
  coveredCodes: ['S02E06'],
  seeders: 3,
  topicUrl: null,
  isMagnet: true,
})
const WHOLE_SEASON = createRelease({ id: 33, title: 'Moonlit Harbor S02 1080p WEB-DL' })
// The preview of this release read a Russian subtitle file and the files of seasons 2 and 3.
const DETECTED_PART_06 = {
  ...PART_06,
  facts: { ...PART_06.facts, subtitleLevel: { value: 'knownRussian', state: 'detected', origin: null } },
  coveredSeasons: { value: [2, 3], state: 'detected', origin: null },
} as const satisfies typeof PART_06

// Only the second answer names a recommended release.
const TWO_PARTS = createSearchResult({ missingCodes: MISSING_CODES, releases: [PART_05, PART_06] })
const RECOMMENDED_FIRST = createSearchResult({
  missingCodes: MISSING_CODES,
  releases: [WHOLE_SEASON, PART_05],
  recommendedId: 33,
})

const LOADING = startSearch(null, { seriesId: 101, seasonNumber: 2 })

function createAnswered(result: ReleaseSearchResult): ReleaseSearch {
  return applySearchResult(LOADING, LOADING.requestNumber, result)!
}

type ReleaseSearchSheetStoryProps = {
  /** The search at the start of the story, or nothing for a sheet that was never opened. */
  search: ReleaseSearch | null
  title: string
  /** The keys of the long texts that the page shows in full at the start of the story. */
  expandedKeys: ReadonlySet<string>
  onToggleDetails: (key: string) => void
  onPreview: (releaseId: number) => void
  onSearchAgain: () => void
  onChangeOwnerTitles: (titles: string[]) => void
  onClose: () => void
}

/**
 * Holds the search like the root component of the page. The first button opens the sheet for season 2, and each
 * opening is a new search. The two other buttons stand in for the answers of the first and of the second search.
 */
function ReleaseSearchSheetStory(props: ReleaseSearchSheetStoryProps) {
  const [search, setSearch] = useState(props.search)
  const [expandedKeys, setExpandedKeys] = useState(props.expandedKeys)
  const answer = (requestNumber: number, result: ReleaseSearchResult) =>
    setSearch((current) => applySearchResult(current, requestNumber, result))
  return (
    <>
      <Button
        label="Find 2 missing"
        onClick={() => setSearch((current) => startSearch(current, { seriesId: 101, seasonNumber: 2 }))}
      />
      <Button label="Let the first search answer" onClick={() => answer(1, TWO_PARTS)} />
      <Button label="Let the second search answer" onClick={() => answer(2, RECOMMENDED_FIRST)} />
      <Button
        label="Let the preview answer"
        onClick={() => setSearch((current) => applyPreviewRelease(current, DETECTED_PART_06))}
      />
      {search !== null && (
        <ReleaseSearchSheet
          isOpen={search.isOpen}
          title={props.title}
          posterUrl={POSTER_URL}
          status={search.status}
          providers={search.providers}
          missingCodes={search.missingCodes}
          isMovie={'movieId' in search.target}
          hasMovieFile={search.hasMovieFile}
          searchTitles={search.searchTitles}
          ownerTitles={search.ownerTitles}
          onChangeOwnerTitles={(titles) => {
            props.onChangeOwnerTitles(titles)
            setSearch(startSearch(applyOwnerTitles(search, titles), search.target))
          }}
          releases={search.releases}
          shownCount={search.shownCount}
          recommendedId={search.recommendedId}
          error={search.errorText}
          requestNumber={search.requestNumber}
          expandedKeys={expandedKeys}
          onToggleDetails={(key) => {
            props.onToggleDetails(key)
            setExpandedKeys((keys) => {
              const newKeys = new Set(keys)
              if (!newKeys.delete(key)) newKeys.add(key)
              return newKeys
            })
          }}
          onPreview={props.onPreview}
          onSearchAgain={() => {
            props.onSearchAgain()
            setSearch(startSearch(search, search.target))
          }}
          onShowMore={() => setSearch(showMoreReleases(search))}
          onClose={() => {
            props.onClose()
            setSearch(closeSearch(search))
          }}
        />
      )}
    </>
  )
}

const meta = {
  title: 'Screens/ReleaseSearchSheet',
  component: ReleaseSearchSheetStory,
  args: {
    search: createAnswered(TWO_PARTS),
    title: 'Moonlit Harbor, season 2',
    expandedKeys: new Set(),
    onToggleDetails: fn(),
    onPreview: fn(),
    onSearchAgain: fn(),
    onChangeOwnerTitles: fn(),
    onClose: fn(),
  },
  parameters: { layout: 'fullscreen' },
  beforeEach: async () => {
    // The real pointer rests where the story before left it, and a pointer over a button or a title changes its look.
    await (await getRealUser())?.unhover(document.body)
  },
  globals: { viewport: { value: 'width1440', isRotated: false } },
} satisfies Meta<typeof ReleaseSearchSheetStory>

export default meta
type Story = StoryObj<typeof meta>

const LOADING_TEXT = 'The service is searching the providers. This can take a minute.'

function getOpener(canvas: StoryCanvas) {
  return canvas.getByRole('button', { name: 'Find 2 missing' })
}

/** Presses a button that stands behind the open sheet, where only a script click reaches it. */
function pressBehindTheSheet(canvas: StoryCanvas, name: string) {
  canvas.getByRole<HTMLButtonElement>('button', { name }).click()
}

/** The cards of the releases, from top to bottom, after their entry, which starts with no opacity. */
async function findCards(canvas: StoryCanvas): Promise<HTMLElement[]> {
  const list = await canvas.findByRole('list', { name: 'Releases' })
  finishAnimationsNamed('release-result-card-enter')
  return within(list).getAllByRole('listitem')
}

/** The codes under the label 'Missing in Sonarr'. The chip of a code is the box around its text. */
function getMissingChips(canvas: StoryCanvas): HTMLElement[] {
  const field = within(canvas.getByText('Missing in Sonarr').parentElement!)
  return MISSING_CODES.map((code) => field.getByText(code).parentElement!)
}

export const Loading: Story = {
  args: { search: LOADING },
  play: async ({ canvas }) => {
    await findOpenDialog(canvas, TITLE)
    await expect(canvas.getByRole('status')).toHaveTextContent(LOADING_TEXT)
    const region = canvas.getByRole('region', { name: 'Releases' })
    await expect(region).toHaveAttribute('aria-busy', 'true')
    // Before the first answer the progress is unknown.
    const bar = within(region).getByRole('progressbar', { name: 'Search progress' })
    await expect(bar).not.toHaveAttribute('aria-valuenow')
    await expect(within(region).getByText('Starting the search')).toBeVisible()
  },
}

export const NothingIsMissing: Story = {
  args: { search: createAnswered(createSearchResult()) },
  play: async ({ canvas }) => {
    await findOpenDialog(canvas, TITLE)
    await expect(canvas.getByRole('heading', { level: 3, name: 'Nothing is missing' })).toBeVisible()
    await expect(
      canvas.getByText('Every aired, monitored episode of this season is in Sonarr or downloads.'),
    ).toBeVisible()
    await expect(canvas.queryByText('Missing in Sonarr')).toBeNull()
    await expect(canvas.queryByRole('list', { name: 'Releases' })).toBeNull()
    await waitFor(() => expect(canvas.getByRole('status')).toHaveTextContent('Nothing is missing.'))
  },
}

export const Results: Story = {
  play: async ({ canvas, globals }) => {
    await findOpenDialog(canvas, TITLE)
    const chips = getMissingChips(canvas)
    for (const chip of chips) await expect(chip).toBeVisible()
    if (globals.theme === 'dark') await expect(getComputedStyle(chips[0]!).color).toBe(DARK_COLORS.missing)

    const cards = await findCards(canvas)
    await expect(cards).toHaveLength(2)
    await expect(within(cards[0]!).getByRole('link', { name: 'Moonlit Harbor - 05 [1080p]' })).toBeVisible()
    await expect(within(cards[0]!).getByText('rutracker')).toBeVisible()
    await expect(within(cards[0]!).getByText('Covers 1 of 2 missing')).toBeVisible()
    await expect(within(cards[1]!).getByText('Moonlit Harbor - 06 [720p]')).toBeVisible()
    await expect(within(cards[1]!).getByText('kinozal')).toBeVisible()
    // The answer has no recommended release.
    await expect(canvas.queryByText('Recommended')).toBeNull()
    await waitFor(() => expect(canvas.getByRole('status')).toHaveTextContent('2 releases found.'))
  },
}

export const APreviewShowsTheDetectedValuesOfItsRowInPlace: Story = {
  play: async ({ canvas }) => {
    await findOpenDialog(canvas, TITLE)
    const getValue = (card: HTMLElement, text: string) => within(card).getByText(text).closest('.release-value')
    const before = await findCards(canvas)
    await expect(getValue(before[1]!, 'Russian subtitles')).toHaveAttribute('data-state', 'assumed')

    pressBehindTheSheet(canvas, 'Let the preview answer')

    const after = await findCards(canvas)
    await expect(within(after[0]!).getByText('Moonlit Harbor - 05 [1080p]')).toBeVisible()
    await expect(within(after[1]!).getByText('Moonlit Harbor - 06 [720p]')).toBeVisible()
    await waitFor(() => expect(getValue(after[1]!, 'Russian subtitles')).toHaveAttribute('data-state', 'detected'))
    await expect(getValue(after[1]!, 'Seasons 2, 3')).toHaveAttribute('data-state', 'detected')
    await expect(getValue(after[0]!, 'Russian subtitles')).toHaveAttribute('data-state', 'assumed')
  },
}

export const TheRecommendedReleaseIsMarked: Story = {
  args: { search: createAnswered(RECOMMENDED_FIRST) },
  play: async ({ canvas, globals }) => {
    await findOpenDialog(canvas, TITLE)
    const section = canvas.getByRole('region', { name: 'Recommended' })
    finishAnimationsNamed('release-result-card-enter')
    const recommended = within(section).getByRole('listitem')
    await expect(within(recommended).getByText('Moonlit Harbor S02 1080p WEB-DL')).toBeVisible()
    await expect(within(recommended).getByText('Covers 2 of 2 missing')).toBeVisible()
    // The list below the section holds the other releases.
    const [other] = await findCards(canvas)
    await expect(within(other!).getByText('Moonlit Harbor - 05 [1080p]')).toBeVisible()
    await expect(section.compareDocumentPosition(other!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // The recommended release has its own border and a primary button.
    if (globals.theme === 'dark') {
      const getButtonColor = (card: HTMLElement) =>
        getComputedStyle(within(card).getByRole('button', { name: 'Preview files' })).backgroundColor
      await expect(getComputedStyle(recommended).borderColor).toBe(DARK_COLORS.have)
      await expect(getButtonColor(recommended)).toBe(DARK_COLORS.accent)
      await expect(getButtonColor(other!)).toBe(DARK_COLORS.surface)
    }
  },
}

export const NoRecommendedSectionWhenNoReleaseQualifies: Story = {
  args: {
    search: createAnswered(
      createSearchResult({
        missingCodes: MISSING_CODES,
        releases: [{ ...PART_05, brokenRule: 'The release has no subtitles.' }],
      }),
    ),
  },
  play: async ({ canvas }) => {
    await findOpenDialog(canvas, TITLE)
    await expect(await findCards(canvas)).toHaveLength(1)
    await expect(canvas.queryByRole('region', { name: 'Recommended' })).toBeNull()
    await expect(canvas.queryByRole('heading', { name: 'Recommended' })).toBeNull()
  },
}

export const AReleaseThatBreaksARuleIsLastWithItsReason: Story = {
  args: {
    search: createAnswered(
      createSearchResult({
        missingCodes: MISSING_CODES,
        releases: [PART_05, PART_06, { ...WHOLE_SEASON, brokenRule: 'The title does not match.' }],
      }),
    ),
  },
  play: async ({ canvas }) => {
    await findOpenDialog(canvas, TITLE)
    const cards = await findCards(canvas)
    const last = cards.at(-1)!
    await expect(within(last).getByText('Moonlit Harbor S02 1080p WEB-DL')).toBeVisible()
    await expect(within(last).getByText('Breaks a release rule')).toBeVisible()
    await expect(within(last).getByText('The title does not match.')).toBeVisible()
    for (const card of cards.slice(0, -1)) await expect(within(card).queryByText('Breaks a release rule')).toBeNull()
  },
}

export const ReleasesWhenNothingIsMissing: Story = {
  args: { search: createAnswered(createSearchResult({ releases: [createRelease({ coveredCodes: [] })] })) },
  play: async ({ canvas }) => {
    await findOpenDialog(canvas, TITLE)
    const cards = await findCards(canvas)
    await expect(cards).toHaveLength(1)
    await expect(canvas.queryByText('Missing in Sonarr')).toBeNull()
    await expect(canvas.queryByRole('heading', { level: 3, name: 'Nothing is missing' })).toBeNull()
    await waitFor(() => expect(canvas.getByRole('status')).toHaveTextContent('1 release found.'))
  },
}

export const MissingEpisodesAndNoRelease: Story = {
  args: { search: createAnswered(createSearchResult({ missingCodes: MISSING_CODES })) },
  play: async ({ canvas }) => {
    await findOpenDialog(canvas, TITLE)
    for (const chip of getMissingChips(canvas)) await expect(chip).toBeVisible()
    await expect(canvas.getByRole('heading', { level: 3, name: 'No release found' })).toBeVisible()
    await expect(canvas.getByText('No provider has a release of this series.')).toBeVisible()
    await expect(canvas.queryByRole('list', { name: 'Releases' })).toBeNull()
    await waitFor(() => expect(canvas.getByRole('status')).toHaveTextContent('No release found.'))
  },
}

export const LongErrorThatThePageShowsInFull: Story = {
  args: {
    search: createAnswered({ errorText: LONG_SEARCH_ERROR }),
    expandedKeys: new Set([getSearchErrorKey(LOADING.requestNumber)]),
  },
  play: async ({ canvas, userEvent, args }) => {
    await findOpenDialog(canvas, TITLE)
    const banner = canvas.getByRole('alert')
    const button = within(banner).getByRole('button', { name: 'Show less' })
    await expect(button).toHaveAttribute('aria-expanded', 'true')

    await (await getUser(userEvent)).click(button)

    await expect(args.onToggleDetails).toHaveBeenCalledWith(getSearchErrorKey(LOADING.requestNumber))
    await expect(within(banner).getByRole('button', { name: 'Show the full message' })).toHaveAttribute(
      'aria-expanded',
      'false',
    )
  },
}

export const FailedWithSearchAgain: Story = {
  args: { search: createAnswered({ errorText: SEARCH_ERROR }) },
  play: async ({ canvas, userEvent, args, globals }) => {
    const sheet = await findOpenDialog(canvas, TITLE)
    const banner = canvas.getByRole('alert')
    await expect(within(banner).getByText('The search did not finish')).toBeVisible()
    await expect(within(banner).getByText(SEARCH_ERROR)).toBeVisible()
    if (globals.theme === 'dark') await expect(getComputedStyle(banner).backgroundColor).toBe(DARK_COLORS.missingTint)
    // The alert of the banner announces the failure, so the status region does not repeat it.
    await waitFor(() => expect(canvas.getByRole('status')).toHaveTextContent(''))

    await (await getUser(userEvent)).click(within(banner).getByRole('button', { name: 'Search again' }))

    await expect(args.onSearchAgain).toHaveBeenCalledTimes(1)
    await expect(await canvas.findByRole('status')).toHaveTextContent(LOADING_TEXT)
    await expect(canvas.queryByRole('alert')).toBeNull()
    // The pressed button is gone. The focus stays inside the sheet.
    await expect(document.activeElement).not.toBe(document.body)
    await expect(sheet).toContainElement(document.activeElement as HTMLElement)
  },
}

export const TheStatusRegionStaysAndTellsTheEndOfTheSearch: Story = {
  args: { search: LOADING },
  play: async ({ canvas }) => {
    await findOpenDialog(canvas, TITLE)
    const region = canvas.getByRole('status')
    await waitFor(() => expect(region).toHaveTextContent(LOADING_TEXT))

    pressBehindTheSheet(canvas, 'Let the first search answer')

    // The same region stays in the sheet, so assistive technology reads the end of the search.
    await waitFor(() => expect(region).toHaveTextContent('2 releases found.'))
    await expect(region).toBeInTheDocument()
  },
}

export const Head: Story = {
  play: async ({ canvas }) => {
    const sheet = await findOpenDialog(canvas, TITLE)
    await expect(canvas.getByText('Find another release')).toBeVisible()
    await expect(sheet).toContainElement(canvas.getByRole('heading', { level: 2, name: TITLE }))
    // The poster has no name for assistive technology, because the title beside it names the series.
    const poster = canvas.getByRole<HTMLImageElement>('presentation')
    await waitFor(() => expect(poster.naturalWidth).toBeGreaterThan(0))
    await expect(poster.getBoundingClientRect().width).toBe(40)
    await expect(canvas.getByRole('button', { name: 'Close' })).toBeVisible()
  },
}

export const AtMost800Wide: Story = {
  play: async ({ canvas }) => {
    const box = (await findOpenDialog(canvas, TITLE)).getBoundingClientRect()
    await expect(window.innerWidth).toBe(1440)
    await expect(box.width).toBe(800)
    await expect(box.right).toBe(1440)
    await expect(box.height).toBe(window.innerHeight)
  },
}

export const FullWidthBelow768: Story = {
  globals: { viewport: { value: 'width767', isRotated: false } },
  play: async ({ canvas }) => {
    const sheet = await findOpenDialog(canvas, TITLE)
    await expect(window.innerWidth).toBe(767)
    await expect(sheet.getBoundingClientRect().width).toBe(767)
    const [card] = await findCards(canvas)
    await expect(card!.getBoundingClientRect().right).toBeLessThanOrEqual(767)
    await expect(sheet.scrollWidth).toBeLessThanOrEqual(sheet.clientWidth)
  },
}

export const PreviewFilesReportsTheIdOfTheRelease: Story = {
  args: { search: null },
  // The exit takes long here, so that it still runs when the story looks at it.
  decorators: [
    (Story) => (
      <div style={{ '--duration-medium': '5000ms' } as CSSProperties}>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvas, userEvent, args }) => {
    await (await getUser(userEvent)).click(getOpener(canvas))
    const sheet = await findOpenDialog(canvas, TITLE)
    await expect(canvas.getByRole('button', { name: 'Close' })).toHaveFocus()
    pressBehindTheSheet(canvas, 'Let the first search answer')
    const cards = await findCards(canvas)

    within(cards[1]!).getByRole<HTMLElement>('button', { name: 'Preview files' }).click()

    await waitFor(() => expect(getAnimationNames(sheet)).toEqual(['sheet-slide-out']))
    const exit = sheet.getAnimations()[0]!
    await expect(args.onClose).toHaveBeenCalledTimes(1)
    // The id is reported only when the sheet is closed, so the mapper that it opens gets the focus of the page.
    await expect(args.onPreview).not.toHaveBeenCalled()
    await expect(sheet.open).toBe(true)

    exit.finish()

    await waitFor(() => expect(args.onPreview).toHaveBeenCalledWith(32))
    await expect(args.onPreview).toHaveBeenCalledTimes(1)
    await expectClosedWithFocusOn(canvas, getOpener(canvas))
  },
}

export const TheAnswerOfAnOlderSearchIsDropped: Story = {
  args: { search: null },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await user.click(getOpener(canvas))
    await findOpenDialog(canvas, TITLE)
    await user.keyboard('{Escape}')
    await expectClosedWithFocusOn(canvas, getOpener(canvas))
    // The second opening starts a second search, and the first search still runs.
    await user.click(getOpener(canvas))
    await findOpenDialog(canvas, TITLE)

    pressBehindTheSheet(canvas, 'Let the first search answer')

    await expect(canvas.getByRole('status')).toHaveTextContent(LOADING_TEXT)
    await expect(canvas.queryByRole('list', { name: 'Releases' })).toBeNull()

    pressBehindTheSheet(canvas, 'Let the second search answer')

    const section = await canvas.findByRole('region', { name: 'Recommended' })
    finishAnimationsNamed('release-result-card-enter')
    await expect(within(section).getByText('Moonlit Harbor S02 1080p WEB-DL')).toBeVisible()
    await expect(canvas.queryByText('Moonlit Harbor - 06 [720p]')).toBeNull()
  },
}

export const ClosedDuringASearch: Story = {
  args: { search: null },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await user.click(getOpener(canvas))
    await findOpenDialog(canvas, TITLE)
    await expect(canvas.getByRole('status')).toHaveTextContent(LOADING_TEXT)

    await user.click(canvas.getByRole('button', { name: 'Close' }))

    await expectClosedWithFocusOn(canvas, getOpener(canvas))
    await expect(args.onClose).toHaveBeenCalledTimes(1)

    await user.click(canvas.getByRole('button', { name: 'Let the first search answer' }))

    // The late answer opens nothing, and the next opening starts with a new search.
    await expect(canvas.queryByRole('dialog')).toBeNull()
    await user.click(getOpener(canvas))
    await findOpenDialog(canvas, TITLE)
    await expect(canvas.getByRole('status')).toHaveTextContent(LOADING_TEXT)
    await expect(canvas.queryByRole('list', { name: 'Releases' })).toBeNull()
  },
}

export const OneProgressBarCountsTheProvidersWhileTheSearchRuns: Story = {
  args: {
    search: applySearchResult(LOADING, LOADING.requestNumber, {
      answer: {
        providers: [
          { provider: 'rutracker', state: 'done', count: 4 },
          { provider: 'kinozal', state: 'reading' },
        ],
        result: null,
      },
    }),
  },
  play: async ({ canvas }) => {
    await findOpenDialog(canvas, TITLE)
    // One of two providers ended. The detection after the last provider is the third step.
    const region = canvas.getByRole('region', { name: 'Releases' })
    await expect(region).toHaveAttribute('aria-busy', 'true')
    await expect(within(region).getByRole('progressbar', { name: 'Search progress' })).toHaveAttribute('aria-valuenow', '33')
    await expect(within(region).getByText('Searching kinozal')).toBeVisible()
    await expect(canvas.queryByRole('list', { name: 'Providers' })).toBeNull()
    await expect(canvas.queryByRole('list', { name: 'Releases' })).toBeNull()
  },
}

export const AfterTheLastProviderTheBarNamesTheReadOfTheFileLists: Story = {
  args: {
    search: applySearchResult(LOADING, LOADING.requestNumber, {
      answer: {
        providers: [
          { provider: 'rutracker', state: 'done', count: 4 },
          { provider: 'kinozal', state: 'done', count: 2 },
        ],
        result: null,
      },
    }),
  },
  play: async ({ canvas }) => {
    await findOpenDialog(canvas, TITLE)
    const region = canvas.getByRole('region', { name: 'Releases' })
    await expect(within(region).getByRole('progressbar', { name: 'Search progress' })).toHaveAttribute('aria-valuenow', '67')
    await expect(within(region).getByText('Reading the file lists of the first releases')).toBeVisible()
  },
}

const KINOZAL_ERROR = 'Jackett answered 500 to the search.'

export const OneProviderFailedAndTheOtherShowsItsReleases: Story = {
  args: {
    search: createAnswered(
      createSearchResult({ missingCodes: MISSING_CODES, releases: [PART_05, WHOLE_SEASON] }, [
        { provider: 'rutracker', state: 'done', count: 2 },
        { provider: 'kinozal', state: 'failed', errorText: KINOZAL_ERROR },
      ]),
    ),
  },
  play: async ({ canvas }) => {
    await findOpenDialog(canvas, TITLE)
    const cards = await findCards(canvas)
    await expect(cards).toHaveLength(2)
    const notice = canvas.getByRole('note')
    await expect(within(notice).getByText('The search on kinozal failed')).toBeVisible()
    await expect(
      within(notice).getByText(`kinozal: ${KINOZAL_ERROR} The list shows the releases of the other providers.`),
    ).toBeVisible()
    const lines = within(canvas.getByRole('list', { name: 'Providers' })).getAllByRole('listitem')
    await expect(lines.map((line) => line.textContent)).toEqual([
      'rutracker found 2 releases.',
      'The search on kinozal failed.',
    ])
  },
}

const NYAA_FALLBACK_ERROR =
  'The list by AniDB id failed, so the search read the RSS feed by title. feed.animetosho.net answered with the status 503.'

export const NyaaReadItsRssFeedAfterAFailedListRead: Story = {
  args: {
    search: createAnswered(
      createSearchResult({ missingCodes: MISSING_CODES, releases: [PART_05, WHOLE_SEASON] }, [
        { provider: 'rutracker', state: 'done', count: 1 },
        { provider: 'nyaa', state: 'done', count: 1, errorText: NYAA_FALLBACK_ERROR },
      ]),
    ),
  },
  play: async ({ canvas }) => {
    await findOpenDialog(canvas, TITLE)
    await expect(await findCards(canvas)).toHaveLength(2)
    const notice = canvas.getByRole('note')
    await expect(within(notice).getByText('A read on nyaa failed, so nyaa searched by title')).toBeVisible()
    await expect(within(notice).getByText(`nyaa: ${NYAA_FALLBACK_ERROR}`)).toBeVisible()
    const lines = within(canvas.getByRole('list', { name: 'Providers' })).getAllByRole('listitem')
    await expect(lines.map((line) => line.textContent)).toEqual([
      'rutracker found 1 release.',
      'nyaa found 1 release by title, because a read failed.',
    ])
  },
}

export const AFailedProviderShowsWhenNothingIsMissing: Story = {
  args: {
    search: createAnswered(
      createSearchResult({}, [
        { provider: 'rutracker', state: 'done', count: 0 },
        { provider: 'kinozal', state: 'failed', errorText: KINOZAL_ERROR },
      ]),
    ),
  },
  play: async ({ canvas }) => {
    await findOpenDialog(canvas, TITLE)
    await expect(canvas.getByRole('heading', { level: 3, name: 'Nothing is missing' })).toBeVisible()
    const notice = canvas.getByRole('note')
    await expect(within(notice).getByText('The search on kinozal failed')).toBeVisible()
    await expect(within(notice).getByText(`kinozal: ${KINOZAL_ERROR}`)).toBeVisible()
    const lines = within(canvas.getByRole('list', { name: 'Providers' })).getAllByRole('listitem')
    await expect(lines.map((line) => line.textContent)).toEqual([
      'rutracker found 0 releases.',
      'The search on kinozal failed.',
    ])
    await expect(canvas.getByRole('button', { name: 'Search again' })).toBeVisible()
  },
}

export const AFailedProviderAndNoReleaseOfTheOthers: Story = {
  args: {
    search: createAnswered(
      createSearchResult({ missingCodes: MISSING_CODES }, [
        { provider: 'rutracker', state: 'done', count: 0 },
        { provider: 'kinozal', state: 'failed', errorText: KINOZAL_ERROR },
      ]),
    ),
  },
  play: async ({ canvas }) => {
    await findOpenDialog(canvas, TITLE)
    await expect(canvas.getByRole('heading', { level: 3, name: 'No release found' })).toBeVisible()
    await expect(canvas.getByText('The providers that answered have no release of this series.')).toBeVisible()
    // The notice does not point to a list, because no list shows.
    await expect(within(canvas.getByRole('note')).getByText(`kinozal: ${KINOZAL_ERROR}`)).toBeVisible()
  },
}

export const SearchAgainAfterAResult: Story = {
  play: async ({ canvas, userEvent, args, globals }) => {
    const sheet = await findOpenDialog(canvas, TITLE)
    await findCards(canvas)
    const user = await getUser(userEvent)
    canvas.getByRole('button', { name: 'Close' }).focus()

    await user.tab()
    await expectFocusRing(canvas.getByRole('button', { name: 'Search again' }), globals.theme)
    await user.keyboard('{Enter}')

    await expect(args.onSearchAgain).toHaveBeenCalledTimes(1)
    await expect(await canvas.findByRole('status')).toHaveTextContent(LOADING_TEXT)
    await expect(canvas.queryByRole('list', { name: 'Releases' })).toBeNull()
    await expect(sheet).toContainElement(document.activeElement as HTMLElement)
  },
}

const WITH_RUSSIAN_TITLE = createSearchResult({
  missingCodes: MISSING_CODES,
  releases: [PART_05],
  searchTitles: ['Лунная гавань', 'Moonlit Harbor'],
})

export const TheOwnerAddsAndRemovesASearchTitle: Story = {
  args: { search: createAnswered(WITH_RUSSIAN_TITLE) },
  play: async ({ canvas, userEvent, args, globals }) => {
    await findOpenDialog(canvas, TITLE)
    const section = canvas.getByRole('region', { name: 'Search titles' })
    const getTitles = () => within(section).getAllByRole('listitem').map((item) => item.textContent)
    await expect(getTitles()).toEqual(['Лунная гавань', 'Moonlit Harbor'])
    // A title of the library has no remove button.
    await expect(within(section).queryByRole('button', { name: /Remove/ })).toBeNull()
    const field = within(section).getByRole('textbox', { name: 'New search title' })
    const addButton = within(section).getByRole('button', { name: 'Add the search title' })
    await expect(addButton).toBeDisabled()
    const user = await getUser(userEvent)

    await user.click(field)
    await user.keyboard('Gavan Luny{Enter}')

    await expect(args.onChangeOwnerTitles).toHaveBeenLastCalledWith(['Gavan Luny'])
    await expect(await canvas.findByRole('status')).toHaveTextContent(LOADING_TEXT)
    await expect(getTitles()).toEqual(['Gavan Luny', 'Лунная гавань', 'Moonlit Harbor'])
    await expect(field).toHaveValue('')
    await expect(field).toHaveFocus()

    // The list stays while the new search runs, so the owner can remove the title at once.
    await user.tab({ shift: true })
    const removeButton = within(section).getByRole('button', { name: 'Remove the search title Gavan Luny' })
    await expectFocusRing(removeButton, globals.theme)
    await user.keyboard('{Enter}')

    await expect(args.onChangeOwnerTitles).toHaveBeenLastCalledWith([])
    await expect(args.onChangeOwnerTitles).toHaveBeenCalledTimes(2)
    await expect(getTitles()).toEqual(['Лунная гавань', 'Moonlit Harbor'])
    await expect(field).toHaveFocus()
  },
}

const EVERY_PROVIDER_FAILED_WITH_OWNER_TITLE = createSearchResult(
  { searchTitles: ['Gavan Luny', 'Moonlit Harbor'], ownerTitles: ['Gavan Luny'] },
  [{ provider: 'rutracker', state: 'failed', errorText: 'Jackett did not answer within 180 seconds.' }],
)

export const TheOwnerAddsASearchTitleAfterEveryProviderFailed: Story = {
  args: { search: createAnswered(EVERY_PROVIDER_FAILED_WITH_OWNER_TITLE) },
  play: async ({ canvas, userEvent, args }) => {
    await findOpenDialog(canvas, TITLE)
    const section = canvas.getByRole('region', { name: 'Search titles' })
    const user = await getUser(userEvent)

    await user.click(within(section).getByRole('textbox', { name: 'New search title' }))
    await user.keyboard('gavan-luny{Enter}')

    // The new title replaces the title that it repeats in letter case or punctuation.
    await expect(args.onChangeOwnerTitles).toHaveBeenLastCalledWith(['gavan-luny'])
    const titles = within(section).getAllByRole('listitem').map((item) => item.textContent)
    await expect(titles).toEqual(['gavan-luny', 'Moonlit Harbor'])
  },
}

export const ASearchTitleWithoutALetterOrADigitCannotBeAdded: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await findOpenDialog(canvas, TITLE)
    const section = canvas.getByRole('region', { name: 'Search titles' })
    const user = await getUser(userEvent)

    await user.click(within(section).getByRole('textbox', { name: 'New search title' }))
    await user.keyboard(' -- {Enter}')

    await expect(within(section).getByRole('button', { name: 'Add the search title' })).toBeDisabled()
    await expect(args.onChangeOwnerTitles).not.toHaveBeenCalled()
  },
}

const MANY_RELEASES = Array.from({ length: 23 }, (_, index) =>
  createRelease({ id: 100 + index, title: `Moonlit Harbor - ${String(index + 1).padStart(2, '0')} [1080p]` }),
)

export const ShowMoreAddsTheOtherReleasesInOrder: Story = {
  args: { search: createAnswered(createSearchResult({ missingCodes: MISSING_CODES, releases: MANY_RELEASES })) },
  play: async ({ canvas, userEvent, globals }) => {
    await findOpenDialog(canvas, TITLE)
    const getTitles = async () => (await findCards(canvas)).map((card) => within(card).getByRole('link').textContent)
    await expect(await getTitles()).toEqual(MANY_RELEASES.slice(0, 20).map((release) => release.title))
    const user = await getUser(userEvent)
    canvas.getAllByRole('button', { name: 'Preview files' }).at(-1)!.focus()

    await user.tab()
    await expectFocusRing(canvas.getByRole('button', { name: 'Show 3 more releases' }), globals.theme)
    await user.keyboard('{Enter}')

    await waitFor(async () => expect(await getTitles()).toEqual(MANY_RELEASES.map((release) => release.title)))
    await expect(canvas.queryByRole('button', { name: /more release/ })).toBeNull()
    // The focus goes to the first added release, so the keyboard continues from there.
    await expect(canvas.getByRole('link', { name: MANY_RELEASES[20]!.title })).toHaveFocus()
  },
}

const MOVIE_SEARCH = startSearch(null, { movieId: 707 })
const MOVIE_CAMRIP = createMovieRelease({
  id: 52,
  title: 'Тихая орбита / Quiet Orbit [2026, фантастика, CAMRip] Sub (Rus)',
  brokenRule: 'The release is a copy from a cinema (CAM).',
})

export const TheSearchOfAMovieThatHasAFile: Story = {
  args: {
    title: 'Quiet Orbit',
    search: applySearchResult(
      MOVIE_SEARCH,
      MOVIE_SEARCH.requestNumber,
      createSearchResult({ hasMovieFile: true, releases: [createMovieRelease(), MOVIE_CAMRIP], recommendedId: 51 }),
    ),
  },
  play: async ({ canvas, userEvent, args }) => {
    await findOpenDialog(canvas, 'Quiet Orbit')
    await expect(
      canvas.getByText('Radarr has a file of this movie.'),
    ).toBeVisible()
    // A movie has no missing episodes and no seasons.
    await expect(canvas.queryByText('Missing in Sonarr')).toBeNull()
    await expect(canvas.queryByText(/Season/)).toBeNull()
    const recommended = canvas.getByRole('heading', { level: 3, name: 'Recommended' }).parentElement!
    finishAnimationsNamed('release-result-card-enter')
    const [last] = await findCards(canvas)
    await expect(last).toHaveTextContent('The release is a copy from a cinema (CAM).')

    await (await getUser(userEvent)).click(within(recommended).getByRole('button', { name: 'Preview files' }))

    await waitFor(() => expect(args.onPreview).toHaveBeenCalledWith(51))
  },
}

export const AMovieWithoutARelease: Story = {
  args: {
    title: 'Quiet Orbit',
    search: applySearchResult(MOVIE_SEARCH, MOVIE_SEARCH.requestNumber, createSearchResult()),
  },
  play: async ({ canvas }) => {
    await findOpenDialog(canvas, 'Quiet Orbit')
    await expect(canvas.getByRole('heading', { level: 3, name: 'No release found' })).toBeVisible()
    await expect(canvas.getByText('No provider has a release of this movie.')).toBeVisible()
    await expect(canvas.queryByText('Nothing is missing')).toBeNull()
  },
}
