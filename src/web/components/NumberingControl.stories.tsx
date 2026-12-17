import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import type { ComponentProps } from 'react'
import { expect, fn, waitFor, within } from 'storybook/test'
import type { PreviewAnswer, PreviewResult } from '../api'
import { getSeasons } from '../episode-grid'
import { applyPreviewResult, getShownNumbering, startPreviewOverRows } from '../mapper-state'
import type { LaterPreviewCause, RequestNumbering } from '../mapper-state'
import {
  countRunningAnimations,
  expectClosedWithFocusOn,
  expectFocusRing,
  findAnimation,
  findOpenDialog,
  getUser,
} from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import { SEASON_FOLDERS_PREVIEW, createLoadedMapper } from '../stories/preview-fixture'
import { MapperToolsBar } from './MapperToolsBar'
import { NumberingControl } from './NumberingControl'
import { NumberingLine } from './NumberingLine'

const SPECIAL = { seasonNumber: 0, episodeNumber: 1, code: 'S00E01', status: 'have', absoluteNumber: null } as const
/** A series with one special and two seasons of 12 episodes. The first episode of the series is S01E01. */
const PREVIEW: PreviewAnswer = { ...SEASON_FOLDERS_PREVIEW, episodes: [SPECIAL, ...SEASON_FOLDERS_PREVIEW.episodes] }
const SEASONS = getSeasons(PREVIEW.episodes)
const SEASON_TWO = { kind: 'season', seasonNumber: 2 } as const
const PICKER_NAME = 'Number 1 is episode'

function startAt(seasonNumber: number, episodeNumber: number): RequestNumbering {
  return { kind: 'absolute', startEpisode: { seasonNumber, episodeNumber } }
}

type ControlProps = ComponentProps<typeof NumberingControl>

/**
 * Holds the mapper state like the page does, and stands in for the preview request. The answer of the stand-in
 * names the numbering of the request as the choice of the owner, like the server does.
 */
function ControlInAMapper({ value, onChange, onStartEpisodeChange }: ControlProps) {
  const asChoice = (numbering: RequestNumbering): PreviewAnswer['numbering'] =>
    numbering.kind === 'automatic' ? numbering : { ...numbering, isChosenByOwner: true }
  const [state, setState] = useState(() => createLoadedMapper({ ...PREVIEW, numbering: asChoice(value) }))
  const { step } = state
  if (step.kind !== 'loaded') return null
  const shownNumbering = getShownNumbering({ ...state, step })
  const start = (cause: LaterPreviewCause) => setState((current) => startPreviewOverRows(current, cause))
  const answer = (result: PreviewResult) =>
    setState((current) => applyPreviewResult(current, current.id, current.requestNumber, result)!)
  return (
    <>
      <NumberingControl
        seasons={SEASONS}
        value={shownNumbering}
        isLoading={step.laterPreview?.isLoading ?? false}
        onChange={(numbering) => {
          onChange(numbering)
          start({ kind: 'setNumbering', numbering })
        }}
        onStartEpisodeChange={(startEpisode) => {
          onStartEpisodeChange(startEpisode)
          start({ kind: 'setStartEpisode', startEpisode })
        }}
      />
      <button type="button" onClick={() => answer({ answer: { ...PREVIEW, numbering: asChoice(shownNumbering) } })}>
        Let the preview load
      </button>
      <button type="button" onClick={() => answer({ errorText: 'Sonarr did not answer.' })}>
        Let the preview fail
      </button>
    </>
  )
}

const meta = {
  title: 'Composites/NumberingControl',
  component: NumberingControl,
  args: {
    seasons: SEASONS,
    value: { kind: 'automatic' },
    isLoading: false,
    onChange: fn(),
    onStartEpisodeChange: fn(),
  },
} satisfies Meta<typeof NumberingControl>

export default meta
type Story = StoryObj<typeof meta>

const IN_A_MAPPER = { render: (args: ControlProps) => <ControlInAMapper {...args} /> }

function getSelect(canvas: StoryCanvas) {
  return canvas.getByRole<HTMLSelectElement>('combobox', { name: 'Numbering' })
}

function getControl(canvas: StoryCanvas) {
  return canvas.getByRole('group', { name: 'Numbering of the bare numbers' })
}

function findStartButton(canvas: StoryCanvas) {
  return canvas.findByRole('button', { name: /^Number 1 is episode: / })
}

function queryStartButton(canvas: StoryCanvas) {
  return canvas.queryByRole('button', { name: /^Number 1 is episode: / })
}

/** The stand-in buttons get a call without a pointer, so that the focus stays where the owner left it. */
function press(canvas: StoryCanvas, name: string) {
  canvas.getByRole<HTMLButtonElement>('button', { name }).click()
}

export const AutomaticIsSelected: Story = {
  play: async ({ canvas }) => {
    const select = getSelect(canvas)
    await expect(select).toHaveDisplayValue('Automatic')
    await expect(select.getBoundingClientRect().height).toBe(40)
    await expect(getControl(canvas)).toHaveAttribute('aria-busy', 'false')
    await expect(queryStartButton(canvas)).toBeNull()
  },
}

export const SeasonIsSelectedWithOneOptionForEachSeasonAboveZero: Story = {
  args: { value: SEASON_TWO },
  play: async ({ canvas, userEvent, args }) => {
    const select = getSelect(canvas)
    await expect(select).toHaveDisplayValue('Season 2')
    // The series has a special, and the list has no option for the specials.
    await expect([...select.options].map((option) => option.text)).toEqual([
      'Automatic',
      'Season 1',
      'Season 2',
      'Absolute numbers',
    ])

    await userEvent.selectOptions(select, 'Season 1')

    await expect(args.onChange).toHaveBeenCalledWith({ kind: 'season', seasonNumber: 1 })
    await expect(args.onStartEpisodeChange).not.toHaveBeenCalled()
  },
}

export const AbsoluteNumbersIsSelectedAndTheSecondControlAppears: Story = {
  ...IN_A_MAPPER,
  play: async ({ canvas, userEvent, args }) => {
    const select = getSelect(canvas)
    await expect(queryStartButton(canvas)).toBeNull()

    await userEvent.selectOptions(select, 'Absolute numbers')

    await expect(args.onChange).toHaveBeenCalledWith({ kind: 'absolute' })
    await expect(select).toHaveDisplayValue('Absolute numbers')
    const startButton = await findStartButton(canvas)
    // The closed picker carries the same text as its title, after the label of the control.
    await expect(canvas.getAllByText('Number 1 is episode')[0]).toBeVisible()
    // The two controls stand on one line.
    await expect(startButton.getBoundingClientRect().bottom).toBe(select.getBoundingClientRect().bottom)
    await expect(select).toHaveFocus()
  },
}

export const StartEpisodeAtItsDefault: Story = {
  args: { value: startAt(1, 1) },
  play: async ({ canvas }) => {
    // The first episode of the series is the first episode of season 1, and no special.
    const startButton = await findStartButton(canvas)
    await expect(startButton).toHaveAccessibleName('Number 1 is episode: S01E01')
    await expect(within(startButton).getByText('S01E01')).toBeVisible()
    await expect(within(startButton).getByText('#1')).toBeVisible()
  },
}

export const StartEpisodeThatTheOwnerChanged: Story = {
  ...IN_A_MAPPER,
  args: { value: startAt(1, 1) },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const startButton = await findStartButton(canvas)

    await user.click(startButton)

    const picker = await findOpenDialog(canvas, PICKER_NAME)
    await expect(within(picker).getByRole('button', { name: 'S01E01, #1, In Sonarr', pressed: true })).toHaveFocus()
    // The picker offers series order without the specials. It has no hint and no button that removes a link.
    const seasonHeads = within(picker).getAllByRole('heading', { level: 3 })
    await expect(seasonHeads.map((heading) => heading.textContent)).toEqual(['Season 1', 'Season 2'])
    await expect(within(picker).queryByText(/Shift/)).toBeNull()
    await expect(within(picker).queryByRole('button', { name: 'Remove the link' })).toBeNull()

    await user.click(within(picker).getByRole('button', { name: 'S02E08, #20, Missing' }))

    await expectClosedWithFocusOn(canvas, startButton)
    await expect(args.onStartEpisodeChange).toHaveBeenCalledWith({ seasonNumber: 2, episodeNumber: 8 })
    await expect(args.onChange).not.toHaveBeenCalled()
    await expect(startButton).toHaveAccessibleName('Number 1 is episode: S02E08')
    await expect(within(startButton).getByText('S02E08')).toBeVisible()
    await expect(within(startButton).getByText('#20')).toBeVisible()

    // The focus stays on the changed control after the preview loaded.
    press(canvas, 'Let the preview load')
    await waitFor(() => expect(getControl(canvas)).toHaveAttribute('aria-busy', 'false'))
    await expect(startButton).toHaveFocus()
    await expect(within(startButton).getByText('#20')).toBeVisible()
  },
}

export const NoStartEpisodeControlForAutomaticAndForASeason: Story = {
  ...IN_A_MAPPER,
  args: { value: startAt(1, 1) },
  play: async ({ canvas, userEvent }) => {
    const select = getSelect(canvas)
    await findStartButton(canvas)

    await userEvent.selectOptions(select, 'Season 2')
    await expect(queryStartButton(canvas)).toBeNull()

    await userEvent.selectOptions(select, 'Automatic')
    await expect(select).toHaveDisplayValue('Automatic')
    await expect(queryStartButton(canvas)).toBeNull()
  },
}

export const StoredNumberingOfAnExistingSource: Story = {
  // The source stores 'Absolute numbers' with the start episode S02E01, and the preview opens with it.
  args: { value: startAt(2, 1) },
  play: async ({ canvas }) => {
    await expect(getSelect(canvas)).toHaveDisplayValue('Absolute numbers')
    const startButton = await findStartButton(canvas)
    await expect(within(startButton).getByText('S02E01')).toBeVisible()
    await expect(within(startButton).getByText('#13')).toBeVisible()
  },
}

export const SeasonOfAReleaseSearch: Story = {
  args: { value: SEASON_TWO },
  play: async ({ canvas }) => {
    await expect(getSelect(canvas)).toHaveDisplayValue('Season 2')
    await expect(queryStartButton(canvas)).toBeNull()
  },
}

export const BusyMarkWhileThePreviewLoadsAgain: Story = {
  ...IN_A_MAPPER,
  play: async ({ canvas, userEvent }) => {
    const select = getSelect(canvas)
    const control = getControl(canvas)
    await expect(countRunningAnimations(control)).toBe(0)

    await userEvent.selectOptions(select, 'Season 2')

    await expect(control).toHaveAttribute('aria-busy', 'true')
    await expect(countRunningAnimations(control)).toBe(1)
    // The control shows the pick of the owner and stays in use during the load.
    await expect(select).toHaveDisplayValue('Season 2')
    await expect(select).toBeEnabled()
    await expect(select).toHaveFocus()
    const widthWhileBusy = control.getBoundingClientRect().width

    press(canvas, 'Let the preview load')

    await waitFor(() => expect(control).toHaveAttribute('aria-busy', 'false'))
    await expect(countRunningAnimations(control)).toBe(0)
    await expect(select).toHaveDisplayValue('Season 2')
    await expect(select).toHaveFocus()
    // The mark has its place also while nothing loads, so the text next to the control does not move.
    await expect(control.getBoundingClientRect().width).toBe(widthWhileBusy)
  },
}

export const ALaterPreviewFailedAndTheControlShowsTheNumberingOfTheOldRows: Story = {
  ...IN_A_MAPPER,
  play: async ({ canvas, userEvent }) => {
    const select = getSelect(canvas)
    await userEvent.selectOptions(select, 'Season 2')
    await expect(select).toHaveDisplayValue('Season 2')

    press(canvas, 'Let the preview fail')

    await waitFor(() => expect(select).toHaveDisplayValue('Automatic'))
    await expect(getControl(canvas)).toHaveAttribute('aria-busy', 'false')
    await expect(select).toHaveFocus()
  },
}

export const Below768PxFirstRowOfTheToolsBarAtTheFullWidth: Story = {
  args: { value: startAt(2, 8) },
  render: (args) => (
    <MapperToolsBar
      filter="all"
      counts={{ all: 24, missing: 2, notMapped: 1, conflicts: 0 }}
      canUndo
      canRedo
      isNarrow
      numberingControl={<NumberingControl {...args} />}
      numberingLine={
        <NumberingLine numbering="absolute" origin="yourChoice" startEpisode={{ code: 'S02E08', absoluteNumber: 20 }} />
      }
      isLoadingAgain={false}
      rangeControl={null}
      onAction={() => {}}
      onAskSonarrAgain={() => {}}
    />
  ),
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas }) => {
    const control = getControl(canvas).getBoundingClientRect()
    const select = getSelect(canvas).getBoundingClientRect()
    const startButton = (await findStartButton(canvas)).getBoundingClientRect()
    const filters = canvas.getByRole('group', { name: 'Show files' }).getBoundingClientRect()
    await expect([control.left, control.width]).toEqual([0, 375])
    await expect(control.bottom).toBeLessThanOrEqual(filters.top)
    // The two controls share the whole row, and the select takes the width that the start episode leaves.
    await expect(select.left).toBe(0)
    await expect(select.width).toBeGreaterThan(200)
    await expect(startButton.left).toBeGreaterThan(select.right)
    await expect(startButton.right).toBe(375)
    await expect(document.documentElement.scrollWidth).toBe(375)
  },
}

/** The box of a label is as wide as its field, so this measures the text of the label alone. */
function getTextBox(label: HTMLElement): DOMRect {
  const text = document.createRange()
  text.selectNodeContents(label)
  return text.getBoundingClientRect()
}

export const Below768PxTheBusyMarkStandsOnTheLabelLineOfTheSelect: Story = {
  args: { value: startAt(2, 8), isLoading: true },
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas }) => {
    const spin = findAnimation(getControl(canvas), 'icon-spin')!
    const mark = (spin.effect as KeyframeEffect).target!.getBoundingClientRect()
    const select = getSelect(canvas).getBoundingClientRect()
    const startButton = (await findStartButton(canvas)).getBoundingClientRect()
    // The mark stands above the select, between the texts of the two labels.
    await expect(mark.left).toBeGreaterThanOrEqual(getTextBox(canvas.getByText('Numbering')).right)
    await expect(mark.right).toBeLessThanOrEqual(getTextBox(canvas.getAllByText(PICKER_NAME)[0]!).left)
    await expect(mark.bottom).toBeLessThanOrEqual(select.top)
    // The mark takes no width from the controls: only the gap of 8 px separates them.
    await expect(startButton.left - select.right).toBe(8)
    await expect(startButton.right).toBe(375)
    await expect(document.documentElement.scrollWidth).toBe(375)
  },
}

export const At320PxTheSelectShowsAbsoluteNumbersInFull: Story = {
  args: { value: startAt(2, 8), isLoading: true },
  // The mapper leaves 16 px free on each side of its tools bar.
  decorators: [(Story) => <div style={{ padding: '0 16px' }}>{Story()}</div>],
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'width320', isRotated: false } },
  play: async ({ canvas }) => {
    const select = getSelect(canvas)
    await expect(select).toHaveDisplayValue('Absolute numbers')
    // The browser draws the text in the fallback font until the web font has loaded.
    await document.fonts.ready
    // The same select without text, at its own width, has only the borders, the padding and the room for the arrow.
    // A select with text rounds the text width up to whole pixels, so it would ask for more room than the text takes.
    const selectWithoutText = select.cloneNode(false) as HTMLSelectElement
    selectWithoutText.append(new Option(''))
    selectWithoutText.style.cssText = 'position: absolute; width: auto; visibility: hidden'
    const text = document.createElement('span')
    text.textContent = 'Absolute numbers'
    const { font } = getComputedStyle(select)
    text.style.cssText = `position: absolute; visibility: hidden; white-space: pre; font: ${font}`
    select.after(selectWithoutText, text)
    const roomForText = select.getBoundingClientRect().width - selectWithoutText.getBoundingClientRect().width
    const textWidth = text.getBoundingClientRect().width
    selectWithoutText.remove()
    text.remove()
    await expect(roomForText).toBeGreaterThanOrEqual(textWidth)
    await expect((await findStartButton(canvas)).getBoundingClientRect().right).toBe(304)
    await expect(document.documentElement.scrollWidth).toBe(320)
  },
}

export const KeyboardTabReachesBothControlsAndAKeyChangesTheOption: Story = {
  ...IN_A_MAPPER,
  args: { value: startAt(1, 1) },
  play: async ({ canvas, userEvent, args, globals }) => {
    const user = await getUser(userEvent)
    const select = getSelect(canvas)
    const startButton = await findStartButton(canvas)

    await user.tab()
    await expectFocusRing(select, globals.theme)
    await user.tab()
    await expectFocusRing(startButton, globals.theme)

    // The select is the control of the browser, so the arrow keys work like in every select of the system.
    // On macOS they open its list, which a browser without a window does not draw. The first letter of a label
    // changes the option on every system.
    await user.tab({ shift: true })
    await user.keyboard('s')

    await expect(args.onChange).toHaveBeenCalledWith({ kind: 'season', seasonNumber: 1 })
    await expect(select).toHaveDisplayValue('Season 1')
    await expect(select).toHaveFocus()
    await expect(queryStartButton(canvas)).toBeNull()
  },
}

export const Below768PxTheSelectHas16PxText: Story = {
  args: { value: startAt(2, 8) },
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'width320', isRotated: false } },
  play: async ({ canvas }) => {
    // iOS Safari zooms the page when a select with smaller text gets the focus.
    await expect(getComputedStyle(getSelect(canvas)).fontSize).toBe('16px')
    await expect(document.documentElement.scrollWidth).toBe(320)
  },
}

export const DisabledInABusyMapper: Story = {
  args: { value: startAt(2, 8), isDisabled: true },
  play: async ({ canvas, userEvent }) => {
    await expect(getSelect(canvas)).toBeDisabled()
    // The select has the look of every other disabled control.
    await expect(getComputedStyle(getSelect(canvas)).opacity).toBe('0.5')
    await expect(getComputedStyle(getSelect(canvas)).cursor).toBe('not-allowed')
    const startButton = await findStartButton(canvas)
    await expect(startButton).toBeDisabled()

    await userEvent.click(startButton)

    await expect(canvas.queryByRole('dialog')).toBeNull()
  },
}

export const ASeasonThatTheSeriesDoesNotHaveStaysInTheList: Story = {
  // The numbering as it stands goes with a change of the series, and the other series can lack that season.
  args: {
    seasons: SEASONS.filter((season) => season.seasonNumber !== 1),
    value: { kind: 'season', seasonNumber: 1 },
  },
  play: async ({ canvas }) => {
    const select = getSelect(canvas)
    await expect(select).toHaveDisplayValue('Season 1')
    await expect([...select.options].map((option) => option.text)).toEqual([
      'Automatic',
      'Season 1',
      'Season 2',
      'Absolute numbers',
    ])
  },
}

export const AStartEpisodeThatSonarrDoesNotHave: Story = {
  args: { value: startAt(9, 1) },
  play: async ({ canvas, userEvent }) => {
    const startButton = await findStartButton(canvas)
    await expect(startButton).toHaveTextContent(/^Choose$/)
    await expect(startButton).toHaveAccessibleName('Number 1 is episode: Choose')

    await (await getUser(userEvent)).click(startButton)

    // No episode is the current one, so the focus starts on the first episode.
    const picker = await findOpenDialog(canvas, PICKER_NAME)
    await expect(within(picker).getByRole('button', { name: 'S01E01, #1, In Sonarr' })).toHaveFocus()
    await expect(within(picker).queryByRole('button', { pressed: true })).toBeNull()
  },
}
