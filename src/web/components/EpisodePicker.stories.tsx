import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fn, waitFor, within } from 'storybook/test'
import type { PreviewAnswer } from '../api'
import { getSeasons } from '../episode-grid'
import type { Season } from '../episode-grid'
import {
  expectClosedWithFocusOn,
  expectWhileHovered,
  findOpenDialog,
  getRealUser,
  getUser,
} from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import { SEASON_FOLDERS_PREVIEW, getNumberedName } from '../stories/preview-fixture'
import { Button } from './Button'
import { Dialog } from './Dialog'
import { EpisodePicker } from './EpisodePicker'

type PickerEpisode = PreviewAnswer['episodes'][number]

const FILE_NAME = getNumberedName('08')
const PICKER_NAME = `Choose the episode for ${FILE_NAME}`
const MAPPER_NAME = 'Map files to episodes'

/** Sonarr has season 1. In season 2 it has the episodes 1 to 5, and the episodes 8 and 9 are missing. */
const TWO_SEASONS = getSeasons(SEASON_FOLDERS_PREVIEW.episodes)
const SPECIAL = { seasonNumber: 0, episodeNumber: 1, code: 'S00E01', status: 'have', absoluteNumber: null } as const
const WITH_SPECIALS = getSeasons<PickerEpisode>([SPECIAL, ...SEASON_FOLDERS_PREVIEW.episodes])
const EIGHT_SEASONS = getSeasons(
  [1, 2, 3, 4, 5, 6, 7, 8].flatMap((seasonNumber) =>
    TWO_SEASONS[0]!.episodes.map((episode, index): PickerEpisode => {
      const code = `S0${seasonNumber}${episode.code.slice(3)}`
      return { ...episode, seasonNumber, code, absoluteNumber: (seasonNumber - 1) * 12 + index + 1 }
    }),
  ),
)
const S02E08 = { seasonNumber: 2, episodeNumber: 8, code: 'S02E08', status: 'missing', absoluteNumber: 20 }

type PickerStoryProps = {
  isOpenAtStart: boolean
  title: string
  fileName?: string
  seasons: readonly Season<PickerEpisode>[]
  currentCodes: readonly string[]
  mode: 'fileLink' | 'single'
  /** The mapper is open under the picker, like on the page. */
  hasMapperBelow: boolean
  onPick: (episode: PickerEpisode, isAdded: boolean) => void
  onRemoveLink: () => void
  onClose: () => void
  onCloseMapper: () => void
}

/** Holds the open state like the mapper does. A pick and the button 'Remove the link' close the picker. */
function PickerStory(props: PickerStoryProps) {
  const { isOpenAtStart, mode, hasMapperBelow, onPick, onRemoveLink, onClose, onCloseMapper, ...content } = props
  const [isOpen, setIsOpen] = useState(isOpenAtStart)
  const pickerProps = {
    ...content,
    isOpen,
    onPick: (episode: PickerEpisode, isAdded: boolean) => {
      onPick(episode, isAdded)
      setIsOpen(false)
    },
    onClose: () => {
      onClose()
      setIsOpen(false)
    },
  }
  const removeLink = () => {
    onRemoveLink()
    setIsOpen(false)
  }
  const opener = <Button label="Open the picker" onClick={() => setIsOpen(true)} />
  return (
    <>
      {!hasMapperBelow && opener}
      <Dialog isOpen={hasMapperBelow} ariaLabel={MAPPER_NAME} closesOnBackdrop={false} onClose={onCloseMapper}>
        <div style={{ width: 900, height: 600, padding: 24 }}>{opener}</div>
      </Dialog>
      {mode === 'fileLink' ? (
        <EpisodePicker
          {...pickerProps}
          mode="fileLink"
          canRemoveLink={content.currentCodes.length > 0}
          onRemoveLink={removeLink}
        />
      ) : (
        <EpisodePicker {...pickerProps} mode="single" />
      )}
    </>
  )
}

const meta = {
  title: 'Composites/EpisodePicker',
  component: PickerStory,
  args: {
    isOpenAtStart: true,
    title: 'Choose the episode',
    fileName: FILE_NAME,
    seasons: TWO_SEASONS,
    currentCodes: ['S02E08'],
    mode: 'fileLink',
    hasMapperBelow: false,
    onPick: fn(),
    onRemoveLink: fn(),
    onClose: fn(),
    onCloseMapper: fn(),
  },
  globals: { viewport: { value: 'width1440', isRotated: false } },
  beforeEach: async () => {
    // The real pointer rests where the story before left it, and a cell under the pointer has another background.
    await (await getRealUser())?.unhover(document.body)
  },
} satisfies Meta<typeof PickerStory>

export default meta
type Story = StoryObj<typeof meta>

const findPicker = (canvas: StoryCanvas, name = PICKER_NAME) => findOpenDialog(canvas, name)

function getCell(picker: HTMLElement, name: string): HTMLElement {
  return within(picker).getByRole('button', { name })
}

export const OneGridForEachSeason: Story = {
  play: async ({ canvas }) => {
    const picker = await findPicker(canvas)
    await expect(within(picker).getByText('Choose the episode')).toBeVisible()
    await expect(within(picker).getByRole('heading', { name: FILE_NAME })).toBeVisible()
    const seasonNames = within(picker).getAllByRole('heading', { level: 3 })
    await expect(seasonNames.map((heading) => heading.textContent)).toEqual(['Season 1', 'Season 2'])
    // Twelve episodes in each season.
    const cells = within(within(picker).getByRole('group', { name: 'Episodes' })).getAllByRole('button')
    await expect(cells).toHaveLength(24)

    // A cell shows the episode number, the absolute number and the status.
    const cell = getCell(picker, 'S02E08, #20, Missing')
    await expect(cell).toHaveTextContent(/^E08#20$/)
    await expect(within(cell).getByRole('img', { name: 'Missing' })).toBeVisible()
    const cellInSonarr = getCell(picker, 'S01E12, #12, In Sonarr')
    await expect(within(cellInSonarr).getByRole('img', { name: 'In Sonarr' })).toBeVisible()
    await expect(getCell(picker, 'S02E06, #18, Downloading')).toBeVisible()
    await expect(getCell(picker, 'S02E10, #22, Not aired yet')).toBeVisible()
    for (const each of cells) await expect(each.getBoundingClientRect().height).toBeGreaterThanOrEqual(24)
  },
}

export const TheCurrentEpisodeIsPressed: Story = {
  play: async ({ canvas, globals }) => {
    const picker = await findPicker(canvas)
    await expect(within(picker).getAllByRole('button', { pressed: true })).toEqual([
      getCell(picker, 'S02E08, #20, Missing'),
    ])
    const pressedStyle = getComputedStyle(getCell(picker, 'S02E08, #20, Missing'))
    const otherStyle = getComputedStyle(getCell(picker, 'S02E09, #21, Missing'))
    await expect(pressedStyle.backgroundColor).not.toBe(otherStyle.backgroundColor)
    if (globals.theme === 'dark') await expect(pressedStyle.borderColor).toBe(DARK_COLORS.accent)
  },
}

export const TheFocusStartsOnTheCurrentEpisode: Story = {
  play: async ({ canvas }) => {
    const picker = await findPicker(canvas)
    await expect(getCell(picker, 'S02E08, #20, Missing')).toHaveFocus()
  },
}

export const NoCurrentEpisode: Story = {
  args: { currentCodes: [] },
  play: async ({ canvas }) => {
    const picker = await findPicker(canvas)
    await expect(getCell(picker, 'S01E01, #1, In Sonarr')).toHaveFocus()
    await expect(within(picker).queryByRole('button', { pressed: true })).toBeNull()
  },
}

export const TheFourArrowKeysMoveTheFocus: Story = {
  args: { currentCodes: [] },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const picker = await findPicker(canvas)
    const expectFocusAfter = async (key: string, name: string) => {
      await user.keyboard(`{${key}}`)
      await expect(getCell(picker, name)).toHaveFocus()
    }
    // The picker is 560 px wide, so each grid has four columns.
    await expectFocusAfter('ArrowRight', 'S01E02, #2, In Sonarr')
    await expectFocusAfter('ArrowDown', 'S01E06, #6, In Sonarr')
    await expectFocusAfter('ArrowLeft', 'S01E05, #5, In Sonarr')
    await expectFocusAfter('ArrowUp', 'S01E01, #1, In Sonarr')
    // The first cell has no cell above it and no cell before it.
    await expectFocusAfter('ArrowUp', 'S01E01, #1, In Sonarr')
    await expectFocusAfter('ArrowLeft', 'S01E01, #1, In Sonarr')

    // The keys go on from one season to the next.
    await user.keyboard('{ArrowDown}{ArrowDown}')
    await expect(getCell(picker, 'S01E09, #9, In Sonarr')).toHaveFocus()
    await expectFocusAfter('ArrowDown', 'S02E01, #13, In Sonarr')
    await expectFocusAfter('ArrowLeft', 'S01E12, #12, In Sonarr')
    await expectFocusAfter('ArrowRight', 'S02E01, #13, In Sonarr')

    // The grid is one stop of the Tab key.
    await user.tab()
    await expect(within(picker).getByRole('group', { name: 'Episodes' })).not.toContainElement(
      document.activeElement as HTMLElement,
    )
  },
}

export const FileModeWithALink: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const picker = await findPicker(canvas)

    await (await getUser(userEvent)).click(within(picker).getByRole('button', { name: 'Remove the link' }))

    await expect(args.onRemoveLink).toHaveBeenCalledTimes(1)
    await expect(args.onPick).not.toHaveBeenCalled()
    await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull())
  },
}

export const FileModeWithoutALink: Story = {
  args: { currentCodes: [] },
  play: async ({ canvas }) => {
    const picker = await findPicker(canvas)
    await expect(within(picker).queryByRole('button', { name: 'Remove the link' })).toBeNull()
    await expect(within(picker).getByText('A click with Shift adds a second episode to the file.')).toBeVisible()
  },
}

export const FileModeWithTheHintForShift: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const picker = await findPicker(canvas)
    await expect(within(picker).getByText('A click with Shift adds a second episode to the file.')).toBeVisible()

    await user.keyboard('{Shift>}')
    await user.click(getCell(picker, 'S02E09, #21, Missing'))
    await user.keyboard('{/Shift}')

    const episode = { seasonNumber: 2, episodeNumber: 9, code: 'S02E09', status: 'missing', absoluteNumber: 21 }
    await expect(args.onPick).toHaveBeenCalledWith(episode, true)
  },
}

export const SingleModeForTheStartEpisode: Story = {
  args: { title: 'Number 1 is episode', fileName: undefined, mode: 'single' },
  play: async ({ canvas }) => {
    const picker = await findPicker(canvas, 'Number 1 is episode')
    await expect(within(picker).getByRole('heading', { name: 'Number 1 is episode' })).toBeVisible()
    // The caller gives the seasons above 0 only.
    const seasonNames = within(picker).getAllByRole('heading', { level: 3 })
    await expect(seasonNames.map((heading) => heading.textContent)).toEqual(['Season 1', 'Season 2'])
    await expect(getCell(picker, 'S02E08, #20, Missing')).toHaveFocus()
    await expect(within(picker).queryByText(/Shift/)).toBeNull()
    await expect(within(picker).queryByRole('button', { name: 'Remove the link' })).toBeNull()
  },
}

export const SingleModeForTheRangeControl: Story = {
  args: { title: 'Map from episode', fileName: undefined, mode: 'single', seasons: WITH_SPECIALS },
  play: async ({ canvas, userEvent, args }) => {
    const picker = await findPicker(canvas, 'Map from episode')
    // Every season, with the specials last.
    const seasonNames = within(picker).getAllByRole('heading', { level: 3 })
    await expect(seasonNames.map((heading) => heading.textContent)).toEqual(['Season 1', 'Season 2', 'Specials'])
    // A special has no absolute number.
    await expect(getCell(picker, 'S00E01, In Sonarr')).toHaveTextContent(/^SP01$/)
    await expect(within(picker).queryByText(/Shift/)).toBeNull()
    await expect(within(picker).queryByRole('button', { name: 'Remove the link' })).toBeNull()

    await (await getUser(userEvent)).click(getCell(picker, 'S02E08, #20, Missing'))

    await expect(args.onPick).toHaveBeenCalledWith(S02E08, false)
  },
}

export const Hover: Story = {
  play: async ({ canvas, globals }) => {
    const picker = await findPicker(canvas)
    const cell = getCell(picker, 'S02E09, #21, Missing')
    const backgroundAtRest = getComputedStyle(cell).backgroundColor
    await expectWhileHovered(cell, async () => {
      if (globals.theme === 'dark') await expect(getComputedStyle(cell).backgroundColor).toBe(DARK_COLORS.surfaceRaised)
      else await expect(getComputedStyle(cell).backgroundColor).not.toBe(backgroundAtRest)
    })
  },
}

export const ManySeasonsScroll: Story = {
  args: { seasons: EIGHT_SEASONS, currentCodes: ['S08E12'] },
  play: async ({ canvas }) => {
    const picker = await findPicker(canvas)
    const body = within(picker).getByRole('group', { name: 'Episodes' })
    await expect(body.scrollHeight).toBeGreaterThan(body.clientHeight)
    // The window is 900 px high. The picker leaves 96 px of it free and is 640 px high at most.
    await expect(picker.getBoundingClientRect().height).toBe(640)
    // The focus is on the current episode, and the body scrolled to it. The head and the foot stay in view.
    const current = getCell(picker, 'S08E12, #96, In Sonarr')
    await expect(current).toHaveFocus()
    await expect(body.scrollTop).toBeGreaterThan(0)
    const pickerBox = picker.getBoundingClientRect()
    await expect(current.getBoundingClientRect().bottom).toBeLessThanOrEqual(pickerBox.bottom)
    await expect(within(picker).getByRole('button', { name: 'Close' })).toBeVisible()
    await expect(within(picker).getByRole('button', { name: 'Remove the link' })).toBeVisible()
  },
}

export const Below768PxTheDialogFitsTheWidth: Story = {
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas }) => {
    const picker = await findPicker(canvas)
    const box = picker.getBoundingClientRect()
    // The picker leaves 16 px at each side and 16 px above.
    await expect([box.left, box.width, box.top]).toEqual([16, 343, 16])
    const body = within(picker).getByRole('group', { name: 'Episodes' })
    await expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth)
    for (const cell of within(body).getAllByRole('button')) {
      await expect(cell.scrollWidth).toBeLessThanOrEqual(cell.clientWidth)
    }
  },
}

export const APickClosesThePicker: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const picker = await findPicker(canvas)

    await (await getUser(userEvent)).click(getCell(picker, 'S02E08, #20, Missing'))

    // A click without the Shift key reports the episode alone.
    await expect(args.onPick).toHaveBeenCalledWith(S02E08, false)
    await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull())
    await expect(args.onClose).not.toHaveBeenCalled()
  },
}

export const EscapeClosesOnlyThePicker: Story = {
  args: { isOpenAtStart: false, hasMapperBelow: true },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const mapper = await findOpenDialog(canvas, MAPPER_NAME)
    await user.click(within(mapper).getByRole('button', { name: 'Open the picker' }))
    await findPicker(canvas)

    await user.keyboard('{Escape}')

    await waitFor(() => expect(canvas.queryByRole('dialog', { name: PICKER_NAME })).toBeNull())
    await expect(args.onClose).toHaveBeenCalledTimes(1)
    await expect(args.onCloseMapper).not.toHaveBeenCalled()
    await expect(mapper).toBeVisible()
    await expect(within(mapper).getByRole('button', { name: 'Open the picker' })).toHaveFocus()
  },
}

export const TheFocusIsBackOnTheButtonThatOpenedIt: Story = {
  args: { isOpenAtStart: false },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const opener = canvas.getByRole('button', { name: 'Open the picker' })
    await user.click(opener)
    const picker = await findPicker(canvas)

    await user.click(within(picker).getByRole('button', { name: 'Close' }))

    await expectClosedWithFocusOn(canvas, opener)
  },
}
