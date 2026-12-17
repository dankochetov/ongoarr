import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn } from 'storybook/test'
import { getIcon } from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import { Button } from './Button'
import { FollowSwitch } from './FollowSwitch'
import { MapperFooter } from './MapperFooter'

const meta = {
  title: 'Composites/MapperFooter',
  component: MapperFooter,
  args: { step: 'seriesPicker' },
  parameters: { layout: 'fullscreen' },
  // The place has a name, because the footer has no role of its own.
  decorators: [(Story) => <section aria-label="Footer place">{Story()}</section>],
} satisfies Meta<typeof MapperFooter>

export default meta
// The props differ by step. Storybook derives no story type from such props together with the args of the meta.
type Story = StoryObj<typeof MapperFooter>

export const SeriesPickerStep: Story = {
  play: async ({ canvas, globals }) => {
    const note = canvas.getByText('Nothing reaches qBittorrent before you confirm the files and start the download.')
    await expect(note).toBeVisible()
    if (globals.theme === 'dark') await expect(getComputedStyle(note).color).toBe(DARK_COLORS.textMuted)
  },
}

export const LoadingStep: Story = {
  args: { step: 'loading' },
  play: async ({ canvas }) => {
    // The bar of the footer stays, so the body above it keeps its height.
    const place = canvas.getByRole('region', { name: 'Footer place' })
    await expect(place.textContent).toBe('')
    await expect(place.getBoundingClientRect().height).toBeGreaterThan(0)
  },
}

const MAPPING_STEP = {
  step: 'mapping',
  selectedFileCount: 2,
  sizeText: '2.9 GB',
  conflictCount: 0,
  confirmButton: <Button label="Download 2 episodes" icon="download" variant="primary" onClick={fn()} />,
} as const

/** The facts of the footer as the owner reads them: each value with its caption. */
function getFacts(canvas: StoryCanvas): string[] {
  const captions = canvas.getAllByRole('term')
  return canvas.getAllByRole('definition').map((value, index) => `${value.textContent} ${captions[index]!.textContent}`)
}

export const MappingStep: Story = {
  args: MAPPING_STEP,
  play: async ({ canvas }) => {
    await expect(getFacts(canvas)).toEqual(['2 files', '2.9 GB with subtitles and fonts'])
    await expect(canvas.queryByRole('alert')).toBeNull()
    // The facts stand at the left of the confirm button, in one row.
    const facts = canvas.getByText('with subtitles and fonts').getBoundingClientRect()
    const button = canvas.getByRole('button', { name: 'Download 2 episodes' }).getBoundingClientRect()
    await expect(facts.right).toBeLessThan(button.left)
    await expect(facts.top).toBeLessThan(button.bottom)
    await expect(facts.bottom).toBeGreaterThan(button.top)
  },
}

const FOLLOW_LABEL = 'Add as a source for Moonlit Harbor'
const FOLLOW_SWITCH = (
  <FollowSwitch
    isChecked
    isDisabled={false}
    label={FOLLOW_LABEL}
    help="The service checks this topic and downloads new episodes."
    onChange={fn()}
  />
)

export const MappingStepForANewTopic: Story = {
  args: { ...MAPPING_STEP, followSwitch: FOLLOW_SWITCH },
  globals: { viewport: { value: 'width1440', isRotated: false } },
  play: async ({ canvas }) => {
    await expect(getFacts(canvas)).toEqual(['2 files', '2.9 GB with subtitles and fonts'])
    // Three columns in one row: the follow switch at the left edge, then the facts, then the confirm button.
    const followSwitch = canvas.getByRole('switch', { name: FOLLOW_LABEL }).getBoundingClientRect()
    const label = canvas.getByText(FOLLOW_LABEL).getBoundingClientRect()
    const firstFact = canvas.getAllByRole('definition')[0]!.getBoundingClientRect()
    const lastFact = canvas.getByText('with subtitles and fonts').getBoundingClientRect()
    const button = canvas.getByRole('button', { name: 'Download 2 episodes' }).getBoundingClientRect()
    // The footer has a padding of 24 px at each side of the window of 1440 px.
    await expect(followSwitch.left).toBe(24)
    await expect(button.right).toBe(1416)
    await expect(label.right).toBeLessThan(firstFact.left)
    await expect(lastFact.right).toBeLessThan(button.left)
    for (const column of [followSwitch, firstFact]) {
      await expect(column.top).toBeLessThan(button.bottom)
      await expect(column.bottom).toBeGreaterThan(button.top)
    }
  },
}

export const MappingStepForAnExistingSource: Story = {
  args: {
    ...MAPPING_STEP,
    confirmButton: <Button label="Save the mapping" icon="download" variant="primary" onClick={fn()} />,
  },
  globals: { viewport: { value: 'width1440', isRotated: false } },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole('switch')).toBeNull()
    await expect(getFacts(canvas)).toEqual(['2 files', '2.9 GB with subtitles and fonts'])
    // Two columns in one row, at the right edge: the facts and then the confirm button.
    const firstFact = canvas.getAllByRole('definition')[0]!.getBoundingClientRect()
    const lastFact = canvas.getByText('with subtitles and fonts').getBoundingClientRect()
    const button = canvas.getByRole('button', { name: 'Save the mapping' }).getBoundingClientRect()
    // The footer has a padding of 24 px at each side of the window of 1440 px.
    await expect(button.right).toBe(1416)
    await expect(lastFact.right).toBeLessThan(button.left)
    await expect(firstFact.top).toBeLessThan(button.bottom)
    await expect(firstFact.bottom).toBeGreaterThan(button.top)
  },
}

/** The follow switch keeps its label on one line, and the facts and the confirm button share one row at the right. */
async function expectReadableFollowSwitch(canvas: StoryCanvas, width: number) {
  const label = canvas.getByText(FOLLOW_LABEL)
  const lineHeight = Number.parseFloat(getComputedStyle(label).lineHeight)
  await expect(label.getBoundingClientRect().height).toBeLessThan(lineHeight * 1.5)
  const help = canvas.getByText(/^The service checks this topic/).getBoundingClientRect()
  const firstFact = canvas.getAllByRole('definition')[0]!.getBoundingClientRect()
  const button = canvas.getByRole('button', { name: 'Download 2 episodes' }).getBoundingClientRect()
  await expect(button.right).toBe(width - 24)
  await expect(firstFact.right).toBeLessThan(button.left)
  await expect(firstFact.top).toBeLessThan(button.bottom)
  await expect(firstFact.bottom).toBeGreaterThan(button.top)
  await expect(help.right).toBeLessThanOrEqual(width - 24)
}

export const NewTopicAt768TheFollowSwitchStaysReadable: Story = {
  args: { ...MAPPING_STEP, followSwitch: FOLLOW_SWITCH },
  globals: { viewport: { value: 'width768', isRotated: false } },
  play: async ({ canvas }) => expectReadableFollowSwitch(canvas, 768),
}

export const NewTopicAt900TheFollowSwitchStaysReadable: Story = {
  args: { ...MAPPING_STEP, followSwitch: FOLLOW_SWITCH },
  globals: { viewport: { value: 'width900', isRotated: false } },
  play: async ({ canvas }) => expectReadableFollowSwitch(canvas, 900),
}

export const NewTopicBelow768: Story = {
  args: { ...MAPPING_STEP, followSwitch: FOLLOW_SWITCH },
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas }) => {
    // One column: the follow switch, under it the facts, and under them the confirm button.
    const help = canvas.getByText(/^The service checks this topic/).getBoundingClientRect()
    const facts = canvas.getByText('with subtitles and fonts').getBoundingClientRect()
    const firstFact = canvas.getAllByRole('definition')[0]!.getBoundingClientRect()
    const button = canvas.getByRole('button', { name: 'Download 2 episodes' }).getBoundingClientRect()
    await expect(firstFact.top).toBeGreaterThanOrEqual(help.bottom)
    await expect(button.top).toBeGreaterThanOrEqual(facts.bottom)
    await expect([button.left, button.width]).toEqual([16, 343])
    // The help text wraps inside the footer.
    await expect(help.right).toBeLessThanOrEqual(359)
  },
}

export const OneFile: Story = {
  args: { ...MAPPING_STEP, selectedFileCount: 1, sizeText: '1.4 GB' },
  play: async ({ canvas }) => {
    await expect(getFacts(canvas)).toEqual(['1 file', '1.4 GB with subtitles and fonts'])
  },
}

export const ConflictFact: Story = {
  args: { ...MAPPING_STEP, selectedFileCount: 4, sizeText: '5.6 GB', conflictCount: 2 },
  play: async ({ canvas, globals }) => {
    await expect(getFacts(canvas)).toEqual(['4 files', '5.6 GB with subtitles and fonts', '2 conflicts'])
    const count = canvas.getAllByRole('definition')[2]!
    if (globals.theme === 'dark') await expect(getComputedStyle(count).color).toBe(DARK_COLORS.missing)
  },
}

export const OneConflict: Story = {
  args: { ...MAPPING_STEP, selectedFileCount: 2, conflictCount: 1 },
  play: async ({ canvas }) => {
    await expect(getFacts(canvas)).toEqual(['2 files', '2.9 GB with subtitles and fonts', '1 conflict'])
  },
}

const REFUSAL =
  'The download did not start. S02E09 has 2 selected files: Moonlit Harbor - 09 [1080p].mkv, ' +
  'Moonlit Harbor - 09v2 [1080p].mkv. Correct the mapping, then confirm it again.'

export const ErrorOfAFailedDownloadRequest: Story = {
  args: { ...MAPPING_STEP, requestError: REFUSAL },
  play: async ({ canvas, globals }) => {
    const error = canvas.getByRole('alert')
    await expect(error).toHaveTextContent(REFUSAL)
    await expect(error).toBeVisible()
    // The alert icon stands at the left of the text.
    const text = canvas.getByText(REFUSAL).getBoundingClientRect()
    await expect(getIcon(error, 'alert').getBoundingClientRect().right).toBeLessThan(text.left)
    if (globals.theme === 'dark') await expect(getComputedStyle(error).color).toBe(DARK_COLORS.missing)
    // The facts and the confirm button stay under the error text.
    const button = canvas.getByRole('button', { name: 'Download 2 episodes' })
    await expect(button.getBoundingClientRect().top).toBeGreaterThanOrEqual(error.getBoundingClientRect().bottom)
    await expect(getFacts(canvas)).toEqual(['2 files', '2.9 GB with subtitles and fonts'])
  },
}

export const Below768: Story = {
  args: MAPPING_STEP,
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas }) => {
    // One column: the confirm button stands under the facts and takes the width of the footer.
    const facts = canvas.getByText('with subtitles and fonts').getBoundingClientRect()
    const button = canvas.getByRole('button', { name: 'Download 2 episodes' }).getBoundingClientRect()
    await expect(button.top).toBeGreaterThanOrEqual(facts.bottom)
    // The footer has a padding of 16 px at each side of the window of 375 px.
    await expect([button.left, button.width]).toEqual([16, 343])
  },
}
