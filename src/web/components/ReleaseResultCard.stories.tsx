import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn } from 'storybook/test'
import { findAnimation, finishAnimationsNamed, getRealUser, getUser } from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import { createRelease } from '../stories/state-fixture'
import { ReleaseResultCard } from './ReleaseResultCard'

const TITLE = 'Moonlit Harbor S02 1080p WEB-DL'

const meta = {
  title: 'Composites/ReleaseResultCard',
  component: ReleaseResultCard,
  args: {
    release: createRelease(),
    missingCodes: ['S02E05', 'S02E06'],
    index: 0,
    isRecommended: false,
    onPreview: fn(),
  },
  // A card is an item of the list of releases.
  decorators: [(Story) => <ol style={{ width: 720 }}>{Story()}</ol>],
  globals: { viewport: { value: 'width1440', isRotated: false } },
  beforeEach: async () => {
    // The real pointer rests where the story before left it, and a pointer over a button or a title changes its look.
    await (await getRealUser())?.unhover(document.body)
  },
} satisfies Meta<typeof ReleaseResultCard>

export default meta
type Story = StoryObj<typeof meta>

/** Returns the card after its entry, which starts with no opacity. */
async function findCard(canvas: StoryCanvas): Promise<HTMLElement> {
  const card = await canvas.findByRole('listitem')
  finishAnimationsNamed('release-result-card-enter')
  return card
}

function getPreviewButton(canvas: StoryCanvas) {
  return canvas.getByRole('button', { name: 'Preview files' })
}

export const Recommended: Story = {
  args: { isRecommended: true },
  play: async ({ canvas, globals }) => {
    const card = await findCard(canvas)
    await expect(canvas.getByText('Covers 2 of 2 missing')).toBeVisible()
    await expect(canvas.getByText('100%')).toBeVisible()
    if (globals.theme === 'dark') {
      await expect(getComputedStyle(card).borderColor).toBe(DARK_COLORS.have)
      await expect(getComputedStyle(getPreviewButton(canvas)).backgroundColor).toBe(DARK_COLORS.accent)
    }
  },
}

export const Normal: Story = {
  play: async ({ canvas, userEvent, args, globals }) => {
    const card = await findCard(canvas)
    await expect(canvas.getByText('rutracker')).toBeVisible()
    if (globals.theme === 'dark') {
      await expect(getComputedStyle(card).borderColor).toBe(DARK_COLORS.border)
      await expect(getComputedStyle(getPreviewButton(canvas)).backgroundColor).toBe(DARK_COLORS.surface)
    }

    await (await getUser(userEvent)).click(getPreviewButton(canvas))

    await expect(args.onPreview).toHaveBeenCalledTimes(1)
    await expect(args.onPreview).toHaveBeenCalledWith(31)
  },
}

export const CoversAPart: Story = {
  args: {
    release: createRelease({ coveredCodes: ['S02E06'] }),
    missingCodes: ['S02E05', 'S02E06', 'S02E07'],
  },
  play: async ({ canvas, globals }) => {
    await findCard(canvas)
    await expect(canvas.getByText('Covers 1 of 3 missing')).toBeVisible()
    await expect(canvas.getByText('33%')).toBeVisible()
    const chipRow = canvas.getByRole('img', { name: 'Covers S02E06. Does not cover S02E05, S02E07.' })
    await expect(chipRow).toBeVisible()
    // The bar is 6 px high and stands 8 px above the chips. Its fill starts at the left end of its track.
    const chipRowBox = chipRow.getBoundingClientRect()
    const fill = document.elementFromPoint(chipRowBox.left + 4, chipRowBox.top - 11)!
    const track = document.elementFromPoint(chipRowBox.right - 4, chipRowBox.top - 11)!
    // The release covers one of the three missing episodes, so the fill takes one third of the track.
    await expect(track.getBoundingClientRect().width).toBe(686)
    await expect(fill.getBoundingClientRect().width).toBeCloseTo(228.67, 1)
    // The chip of a code is the box around its text.
    const chips = ['S02E05', 'S02E06', 'S02E07'].map((code) => canvas.getByText(code).parentElement!)
    for (const chip of chips) await expect(chip).toBeVisible()
    const looks = chips.map((chip) => getComputedStyle(chip))
    await expect(looks.map((look) => look.outlineStyle)).toEqual(['dashed', 'none', 'dashed'])
    if (globals.theme === 'dark') {
      await expect(looks[1]!.backgroundColor).toBe(DARK_COLORS.have)
      await expect(getComputedStyle(fill).backgroundColor).toBe(DARK_COLORS.have)
    }
  },
}

const LONG_TITLE = Array(12).fill('[InventedGroup] Moonlit Harbor - Season 2 [1080p WEB-DL x265 AAC]').join(' ')

export const LongTitleIsCut: Story = {
  args: { release: createRelease({ title: LONG_TITLE, topicUrl: null }) },
  play: async ({ canvas }) => {
    await findCard(canvas)
    const title = canvas.getByText(LONG_TITLE)
    await expect(title).toBeVisible()
    // Three lines of 12 px text with a line height of 1.6.
    await expect(title.getBoundingClientRect().height).toBeCloseTo(57.6, 0)
    await expect(title.scrollHeight).toBeGreaterThan(title.clientHeight)
  },
}

export const TitleIsALinkToTheTopicPage: Story = {
  play: async ({ canvas }) => {
    await findCard(canvas)
    const link = canvas.getByRole('link', { name: TITLE })
    await expect(link).toHaveAttribute('href', 'https://exampletracker.org/forum/viewtopic.php?t=640001')
    await expect(link).toHaveAttribute('target', '_blank')
    await expect(link.getBoundingClientRect().height).toBeGreaterThanOrEqual(24)
  },
}

export const WithoutATopicLink: Story = {
  args: { release: createRelease({ topicUrl: null }) },
  play: async ({ canvas }) => {
    await findCard(canvas)
    await expect(canvas.getByText(TITLE)).toBeVisible()
    await expect(canvas.queryByRole('link')).toBeNull()
  },
}

export const SeedsAndSizeAsFacts: Story = {
  play: async ({ canvas }) => {
    await findCard(canvas)
    await expect(canvas.getAllByRole('term').map((term) => term.textContent)).toEqual(['seeds', 'size'])
    await expect(canvas.getAllByRole('definition').map((value) => value.textContent)).toEqual(['12', '4.3 GB'])
  },
}

export const OneSeedIsSingular: Story = {
  args: { release: createRelease({ seeders: 1 }) },
  play: async ({ canvas }) => {
    await findCard(canvas)
    await expect(canvas.getAllByRole('term').map((term) => term.textContent)).toEqual(['seed', 'size'])
    await expect(canvas.getAllByRole('definition').map((value) => value.textContent)).toEqual(['1', '4.3 GB'])
  },
}

export const MissingSeedsAndSize: Story = {
  args: { release: createRelease({ seeders: null, size: null }) },
  play: async ({ canvas }) => {
    await findCard(canvas)
    await expect(canvas.getAllByRole('definition').map((value) => value.textContent)).toEqual(['Unknown', 'Unknown'])
    await expect(canvas.getByText('rutracker')).toBeVisible()
  },
}

export const NothingIsMissing: Story = {
  args: { release: createRelease({ coveredCodes: [] }), missingCodes: [] },
  play: async ({ canvas }) => {
    await findCard(canvas)
    await expect(canvas.queryByText(/missing/)).toBeNull()
    await expect(canvas.queryByRole('img')).toBeNull()
    await expect(canvas.getByRole('button', { name: 'Preview files' })).toBeVisible()
  },
}

export const EntryDelayGrowsWithTheIndex: Story = {
  tags: ['both-motion-settings'],
  render: (args) => (
    <>
      {[0, 1, 2, 30].map((index) => (
        <ReleaseResultCard key={index} {...args} release={createRelease({ id: 31 + index })} index={index} />
      ))}
    </>
  ),
  play: async ({ canvas }) => {
    const cards = await canvas.findAllByRole('listitem')
    const timings = cards.map((card) => findAnimation(card, 'release-result-card-enter')!.effect!.getComputedTiming())

    // One step of the stagger is 40 ms, and the delay stops growing after ten steps, so the last card of a long
    // list does not stay invisible for seconds. Under reduced motion no card waits.
    const isMotionReduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    await expect(timings.map((timing) => timing.delay)).toEqual(isMotionReduced ? [0, 0, 0, 0] : [0, 40, 80, 400])
    const durations = isMotionReduced ? [1, 1, 1, 1] : [360, 360, 360, 360]
    await expect(timings.map((timing) => timing.duration)).toEqual(durations)
    await expect(timings.map((timing) => timing.iterations)).toEqual([1, 1, 1, 1])

    finishAnimationsNamed('release-result-card-enter')
    for (const card of cards) await expect(card).toBeVisible()
  },
}

export const ValuesWithTheirStates: Story = {
  args: {
    release: createRelease({
      facts: {
        ...createRelease().facts,
        resolution: { value: 2160, state: 'detected', origin: null },
        hasOriginalAudio: { value: null, state: 'unknown', origin: null },
      },
    }),
  },
  play: async ({ canvas }) => {
    await findCard(canvas)
    const assumedValues = canvas.getAllByRole('button', { name: /Assumed from/ })
    const assumed = assumedValues.map((value) => value.getAttribute('aria-label'))
    await expect(assumed).toEqual([
      'Russian subtitles. Assumed from the rutracker tag Sub (Rus).',
      'Season 2. Assumed from the rutracker title.',
    ])
    await expect(canvas.getByText('2160p').closest('.release-value')).toHaveTextContent('2160p, detected')
    await expect(canvas.getByText('Audio unknown').closest('.release-value')).toHaveTextContent(
      'Audio unknown, not known',
    )
  },
}

export const ListsEverySeasonThatItCovers: Story = {
  args: {
    release: createRelease({ coveredSeasons: { value: [1, 2, 3], state: 'assumed', origin: 'rutracker title' } }),
  },
  play: async ({ canvas }) => {
    await findCard(canvas)
    await expect(canvas.getByRole('button', { name: /^Seasons 1, 2, 3\./ })).toBeVisible()
  },
}

export const NamesTheSpecialsAmongTheSeasons: Story = {
  args: { release: createRelease({ coveredSeasons: { value: [0, 1], state: 'assumed', origin: 'rutracker title' } }) },
  play: async ({ canvas }) => {
    await findCard(canvas)
    await expect(canvas.getByRole('button', { name: /^Specials, Season 1\./ })).toBeVisible()
  },
}

export const UnknownSeasons: Story = {
  args: {
    release: createRelease({ coveredSeasons: { value: [], state: 'unknown', origin: null }, coveredCodes: [] }),
  },
  play: async ({ canvas }) => {
    await findCard(canvas)
    await expect(canvas.getByText('Seasons unknown').closest('.release-value')).toHaveTextContent(
      'Seasons unknown, not known',
    )
  },
}

export const ShowsTheReasonOfABrokenRule: Story = {
  args: { release: createRelease({ brokenRule: 'The title does not match.' }) },
  play: async ({ canvas }) => {
    await findCard(canvas)
    await expect(canvas.getByText('Breaks a release rule')).toBeVisible()
    await expect(canvas.getByText('The title does not match.')).toBeVisible()
  },
}

export const NoReasonWithoutABrokenRule: Story = {
  play: async ({ canvas }) => {
    await findCard(canvas)
    await expect(canvas.queryByText('Breaks a release rule')).toBeNull()
  },
}
