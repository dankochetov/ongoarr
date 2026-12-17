import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, within } from 'storybook/test'
import { getFileTreeRowByName, getFileTreeRows, getRealUser, getRowControls, getUser } from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import { MapperRowsWithState } from '../stories/MapperRowsWithState'
import { DARK_COLORS } from '../stories/dark-colors'
import {
  PREVIEW_WITH_NESTED_UNMAPPED_FILE,
  SEASON_FOLDERS_PREVIEW,
  createLoadedMapper,
  getNumberedName,
  getNumberedPath,
} from '../stories/preview-fixture'
import { EpisodeCodeInput, EpisodeCodeOptions } from './EpisodeCodeInput'

const FILE_NAME = 'Moonlit Harbor - 03.mkv'
const FIELD_NAME = `Episode code for ${FILE_NAME}`
const NO_CODE_ERROR = 'This is no episode code. Write a code such as S02E09, S02E09-E10 or S01E20-S02E01.'

const OPTIONS = [
  { code: 'S02E08', statusLabel: 'Missing' },
  { code: 'S02E09', statusLabel: 'Missing' },
  { code: 'S02E10', statusLabel: 'Not aired yet' },
]

const onAction = fn()
const onOpenPicker = fn()

const meta = {
  title: 'Primitives/EpisodeCodeInput',
  component: EpisodeCodeInput,
  args: { value: 'S02E03', fileName: FILE_NAME, optionsId: 'story-code-options', onCommit: fn() },
  // The field and its error line are two parts. The row of a file gives each its place, and so does this column.
  // A story with the whole file tree brings its own rows and its own list of suggestions.
  decorators: [
    (Story, { parameters }) =>
      parameters.isWholeTree ? (
        Story()
      ) : (
        <div style={{ display: 'grid', justifyItems: 'start', gap: 4, width: 480 }}>
          {Story()}
          <EpisodeCodeOptions id="story-code-options" options={OPTIONS} />
        </div>
      ),
  ],
  globals: { viewport: { value: 'width1440', isRotated: false } },
  beforeEach: async () => {
    onAction.mockReset()
    onOpenPicker.mockReset()
    // The real pointer rests where the story before left it, and a row under the pointer has another background.
    await (await getRealUser())?.unhover(document.body)
  },
} satisfies Meta<typeof EpisodeCodeInput>

export default meta
type Story = StoryObj<typeof meta>

function getField(canvas: StoryCanvas): HTMLInputElement {
  return canvas.getByRole('combobox', { name: FIELD_NAME })
}

export const EmptyWithThePlaceholderNone: Story = {
  args: { value: '' },
  play: async ({ canvas }) => {
    const field = getField(canvas)
    await expect(field).toHaveValue('')
    await expect(field).toHaveAttribute('placeholder', 'None')
    await expect(field).toBeValid()
    await expect(field.getBoundingClientRect().height).toBeGreaterThanOrEqual(24)
  },
}

export const OneEpisodeCode: Story = {
  play: async ({ canvas }) => {
    const field = getField(canvas)
    await expect(field).toHaveValue('S02E03')
    await expect(field.getBoundingClientRect().width).toBe(112)
    await expect(canvas.queryByText(NO_CODE_ERROR)).toBeNull()
  },
}

export const SeveralEpisodesOfOneSeason: Story = {
  args: { value: 'S02E09-E10' },
  play: async ({ canvas }) => {
    const field = getField(canvas)
    await expect(field).toHaveValue('S02E09-E10')
    // The field shows the whole code.
    await expect(field.scrollWidth).toBeLessThanOrEqual(field.clientWidth)
  },
}

export const EpisodesThatCrossASeasonEnd: Story = {
  args: { value: 'S01E20-S02E01' },
  play: async ({ canvas }) => {
    await expect(getField(canvas)).toHaveValue('S01E20-S02E01')
  },
}

export const WrongCode: Story = {
  args: { wrongCode: { text: 'episode 8', error: NO_CODE_ERROR } },
  play: async ({ canvas, globals }) => {
    const field = getField(canvas)
    // The field keeps the typed text and not the code of the link.
    await expect(field).toHaveValue('episode 8')
    await expect(field).toBeInvalid()
    await expect(field).toHaveAccessibleDescription(NO_CODE_ERROR)
    const error = canvas.getByText(NO_CODE_ERROR)
    await expect(error).toBeVisible()
    const style = getComputedStyle(field)
    await expect(style.boxShadow).not.toBe('none')
    if (globals.theme === 'dark') {
      await expect(style.borderColor).toBe(DARK_COLORS.missing)
      await expect(getComputedStyle(error).color).toBe(DARK_COLORS.missing)
    }
  },
}

const ROWS_STORY = {
  render: () => (
    <MapperRowsWithState
      state={createLoadedMapper(SEASON_FOLDERS_PREVIEW)}
      onAction={onAction}
      onOpenPicker={onOpenPicker}
    />
  ),
  parameters: { isWholeTree: true, layout: 'fullscreen' },
}

/** Types the text into the code field of file 06, which is linked to S02E06, and presses Enter. */
async function setCodeOfFile06(canvas: StoryCanvas, scriptUser: Parameters<typeof getUser>[0], text: string) {
  const user = await getUser(scriptUser)
  const { codeField } = getRowControls(canvas, getNumberedName('06'))
  await user.clear(codeField)
  await user.type(codeField, `${text}{Enter}`)
  return codeField
}

/** A wrong code changes no link, so the row keeps its state and its reading text. */
async function expectWrongCodeInFile06(canvas: StoryCanvas, text: string, error: string) {
  const { codeField } = getRowControls(canvas, getNumberedName('06'))
  await expect(codeField).toHaveValue(text)
  await expect(codeField).toBeInvalid()
  await expect(codeField).toHaveAccessibleDescription(error)
  const row = getFileTreeRowByName(canvas, getNumberedName('06'))
  await expect(within(row).getByText(error)).toBeVisible()
  await expect(within(row).getByText('Linked, not selected')).toBeVisible()
  await expect(row).toHaveTextContent('06, #18')
}

export const ErrorForATextThatIsNotACode: Story = {
  ...ROWS_STORY,
  play: async ({ canvas, userEvent }) => {
    await setCodeOfFile06(canvas, userEvent, 'episode 8')
    // The text names the three forms of a code.
    await expectWrongCodeInFile06(canvas, 'episode 8', NO_CODE_ERROR)
  },
}

export const ErrorForALastEpisodeThatDoesNotComeAfterTheFirst: Story = {
  ...ROWS_STORY,
  play: async ({ canvas, userEvent }) => {
    await setCodeOfFile06(canvas, userEvent, 'S02E09-E08')
    await expectWrongCodeInFile06(
      canvas,
      'S02E09-E08',
      'The last episode of the code does not come after the first. Write two different episodes of the series ' +
        'with the earlier one first, and do not join a special with an episode of another season.',
    )
  },
}

export const ErrorForAnEpisodeThatTheSeriesDoesNotHave: Story = {
  ...ROWS_STORY,
  play: async ({ canvas, userEvent }) => {
    // Season 2 of the fixture has 12 episodes.
    await setCodeOfFile06(canvas, userEvent, 'S02E13')
    await expectWrongCodeInFile06(
      canvas,
      'S02E13',
      'Sonarr has no such episode for this series. Check the season and the episode number.',
    )
  },
}

export const AWrongCodeKeepsItsTextAndItsErrorAfterARedraw: Story = {
  ...ROWS_STORY,
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await setCodeOfFile06(canvas, userEvent, 'episode 8')

    // A tick on another row draws the rows again.
    await user.click(getRowControls(canvas, getNumberedName('05')).checkbox)
    await expect(getRowControls(canvas, getNumberedName('05')).checkbox).toBeChecked()
    await expectWrongCodeInFile06(canvas, 'episode 8', NO_CODE_ERROR)

    // Undo takes the tick back, and it ends the wrong code with its error.
    await user.click(canvas.getByRole('button', { name: 'Undo' }))
    const { codeField } = getRowControls(canvas, getNumberedName('06'))
    await expect(codeField).toHaveValue('S02E06')
    await expect(codeField).toBeValid()
    await expect(canvas.queryByText(NO_CODE_ERROR)).toBeNull()
  },
}

export const ANewTextEndsTheErrorOfAWrongCode: Story = {
  ...ROWS_STORY,
  play: async ({ canvas, userEvent }) => {
    await setCodeOfFile06(canvas, userEvent, 'episode 8')
    await expectWrongCodeInFile06(canvas, 'episode 8', NO_CODE_ERROR)

    const codeField = await setCodeOfFile06(canvas, userEvent, 's2e7')

    await expect(codeField).toHaveValue('S02E07')
    await expect(codeField).toBeValid()
    await expect(canvas.queryByText(NO_CODE_ERROR)).toBeNull()
  },
}

export const SuggestionListWithEveryEpisodeCode: Story = {
  ...ROWS_STORY,
  play: async ({ canvas }) => {
    const { codeField } = getRowControls(canvas, getNumberedName('06'))
    const suggestions = [...codeField.list!.options].map((option) => `${option.value}, ${option.label}`)
    // The 24 episodes of the series: Sonarr has season 1, and season 2 holds every other status of the fixture.
    await expect(suggestions).toHaveLength(24)
    await expect(suggestions.slice(0, 2)).toEqual(['S01E01, In Sonarr', 'S01E02, In Sonarr'])
    await expect(suggestions.slice(16)).toEqual([
      'S02E05, In Sonarr',
      'S02E06, Downloading',
      'S02E07, Downloading',
      'S02E08, Missing',
      'S02E09, Missing',
      'S02E10, Not aired yet',
      'S02E11, Not aired yet',
      'S02E12, Not aired yet',
    ])
    // Every code field of the tree offers the same list.
    await expect(getRowControls(canvas, getNumberedName('05')).codeField.list).toBe(codeField.list)
  },
}

export const EnterWithANewCodeInAnotherSpelling: Story = {
  ...ROWS_STORY,
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const undo = canvas.getByRole('button', { name: 'Undo' })
    await expect(undo).toBeDisabled()

    const codeField = await setCodeOfFile06(canvas, userEvent, 's2e7')

    await expect(codeField).toHaveValue('S02E07')
    await expect(codeField).toHaveFocus()
    await expect(onAction).toHaveBeenCalledTimes(1)
    await expect(onAction).toHaveBeenCalledWith({ kind: 'setCode', path: getNumberedPath('06'), text: 's2e7' })
    await expect(getFileTreeRowByName(canvas, getNumberedName('06'))).toHaveTextContent('06, #19')

    // The click takes the focus out of the field. Enter and this click together made one undo step.
    await user.click(undo)
    await expect(getRowControls(canvas, getNumberedName('06')).codeField).toHaveValue('S02E06')
    await expect(undo).toBeDisabled()
  },
}

export const EnterWithACodeThatNamesTheSameEpisodes: Story = {
  ...ROWS_STORY,
  play: async ({ canvas, userEvent }) => {
    const codeField = await setCodeOfFile06(canvas, userEvent, 's2e6')

    // The text is written in the form of a code, and the link did not change.
    await expect(codeField).toHaveValue('S02E06')
    await expect(codeField).toHaveFocus()
    await expect(canvas.getByRole('button', { name: 'Undo' })).toBeDisabled()
  },
}

export const TheFirstClickOutsideTheFieldWorks: Story = {
  ...ROWS_STORY,
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const { codeField } = getRowControls(canvas, getNumberedName('06'))
    await user.clear(codeField)
    await user.type(codeField, 's2e7')
    const otherCheckbox = getRowControls(canvas, getNumberedName('05')).checkbox
    await expect(otherCheckbox).not.toBeChecked()

    await user.click(otherCheckbox)

    // The one click set the code of the field that lost the focus, and it ticked the check box under the pointer.
    await expect(getRowControls(canvas, getNumberedName('06')).codeField).toHaveValue('S02E07')
    await expect(otherCheckbox).toBeChecked()
    await expect(otherCheckbox).toHaveFocus()
  },
}

export const TheFirstPressOnAButtonBelowAWrongCodeWorks: Story = {
  ...ROWS_STORY,
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const { codeField } = getRowControls(canvas, getNumberedName('06'))
    await user.clear(codeField)
    await user.type(codeField, 'episode 8')

    // The error line of the wrong code moves every row below the field down.
    await user.click(getRowControls(canvas, getNumberedName('07')).pickerButton)

    await expectWrongCodeInFile06(canvas, 'episode 8', NO_CODE_ERROR)
    await expect(onOpenPicker).toHaveBeenCalledTimes(1)
    await expect(onOpenPicker).toHaveBeenCalledWith(getNumberedPath('07'))
  },
}

export const TheFirstPressOnTheNextRowWorksWhenTheRowOfTheFieldLeaves: Story = {
  render: () => (
    <MapperRowsWithState
      state={createLoadedMapper(PREVIEW_WITH_NESTED_UNMAPPED_FILE)}
      onAction={onAction}
      onOpenPicker={onOpenPicker}
    />
  ),
  parameters: ROWS_STORY.parameters,
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const recapName = 'Moonlit Harbor - Recap [1080p].mkv'
    // Under 'Not mapped' the list shows two files: the recap in the folder 'Recaps', and a file below that folder.
    await user.click(canvas.getByRole('button', { name: 'Not mapped 2' }))
    await user.click(canvas.getByRole('button', { name: 'Expand Recaps' }))
    await user.type(getRowControls(canvas, recapName).codeField, 's1e3')
    const nextCheckbox = getRowControls(canvas, 'Staff talk [1080p].mkv').checkbox

    await user.click(nextCheckbox)

    // The recap has a link now, so its row and its folders left the list, and the next row moved up.
    // The check box of that row still got the click.
    await expect(canvas.getByRole('button', { name: 'Not mapped 1' })).toBeVisible()
    await expect(canvas.queryByText(recapName)).toBeNull()
    await expect(nextCheckbox).toBeChecked()
    await expect(nextCheckbox).toHaveFocus()
    await user.click(canvas.getByRole('button', { name: 'All 26' }))
    await expect(getRowControls(canvas, recapName).codeField).toHaveValue('S01E03')
  },
}

export const ALostFocusByTheKeyboardSetsTheCodeAtOnce: Story = {
  ...ROWS_STORY,
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const { codeField, pickerButton } = getRowControls(canvas, getNumberedName('06'))
    await user.clear(codeField)
    await user.type(codeField, 's2e7')

    await user.tab()

    await expect(pickerButton).toHaveFocus()
    await expect(codeField).toHaveValue('S02E07')
    await expect(onAction).toHaveBeenCalledWith({ kind: 'setCode', path: getNumberedPath('06'), text: 's2e7' })
  },
}

export const APressThatBecomesADragSetsTheCode: Story = {
  render: () => (
    <>
      {ROWS_STORY.render()}
      <a href="#topic">A link of the page</a>
    </>
  ),
  parameters: ROWS_STORY.parameters,
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const realUser = await getRealUser()
    // Only the real pointer of the story tests can drag a link.
    if (realUser === undefined) return
    const { codeField, pickerButton } = getRowControls(canvas, getNumberedName('06'))
    await user.clear(codeField)
    await user.type(codeField, 's2e7')

    // The press on the link takes the focus from the field. The browser sends no mouseup for a drag.
    await realUser.dragAndDrop(canvas.getByRole('link', { name: 'A link of the page' }), pickerButton)

    await expect(onAction).toHaveBeenLastCalledWith({ kind: 'setCode', path: getNumberedPath('06'), text: 's2e7' })

    // The press is over, so the Tab key sets a later change at once.
    await user.clear(codeField)
    await user.type(codeField, 's2e8')
    await user.tab()
    await expect(onAction).toHaveBeenLastCalledWith({ kind: 'setCode', path: getNumberedPath('06'), text: 's2e8' })
  },
}

export const EscapeRestoresTheTextOfTheCurrentLink: Story = {
  ...ROWS_STORY,
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const { codeField } = getRowControls(canvas, getNumberedName('06'))
    await user.clear(codeField)
    await user.type(codeField, 's2e11')

    await user.keyboard('{Escape}')

    await expect(codeField).toHaveValue('S02E06')
    await expect(codeField).toHaveFocus()
    await expect(onAction).not.toHaveBeenCalled()

    // The key also ends a wrong code that the field holds.
    await setCodeOfFile06(canvas, userEvent, 'episode 8')
    await user.keyboard('{Escape}')
    await expect(codeField).toHaveValue('S02E06')
    await expect(codeField).toBeValid()
    await expect(canvas.queryByText(NO_CODE_ERROR)).toBeNull()
    await expect(canvas.getByRole('button', { name: 'Undo' })).toBeDisabled()

    // The key also ends a wrong code after the owner typed the code of the link over it.
    await setCodeOfFile06(canvas, userEvent, 'episode 8')
    await user.clear(codeField)
    await user.type(codeField, 'S02E06')
    await expect(codeField).toBeInvalid()
    await user.keyboard('{Escape}')
    await expect(codeField).toHaveValue('S02E06')
    await expect(codeField).toBeValid()
    await expect(canvas.queryByText(NO_CODE_ERROR)).toBeNull()
  },
}

export const EmptyValueOnEnter: Story = {
  ...ROWS_STORY,
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const { checkbox, codeField } = getRowControls(canvas, getNumberedName('08'))
    await expect(checkbox).toBeChecked()

    await user.clear(codeField)
    await user.keyboard('{Enter}')

    // The link and the tick are gone. The mapper state gives the message for the toast with 'Undo'.
    await expect(codeField).toHaveValue('')
    await expect(codeField).toHaveFocus()
    await expect(checkbox).not.toBeChecked()
    const row = within(getFileTreeRowByName(canvas, getNumberedName('08')))
    await expect(row.getByText('Not mapped')).toBeVisible()
    await expect(row.getByText('link removed by hand')).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Undo' })).toBeEnabled()
  },
}

export const ColumnOf96PxAt1023PxAndBelow: Story = {
  args: { value: 'S01E12-S02E01' },
  globals: { viewport: { value: 'width1023', isRotated: false } },
  play: async ({ canvas }) => {
    const field = getField(canvas)
    await expect(field.getBoundingClientRect().width).toBe(96)
    // The narrow field still shows the whole of the longest code, which has 13 characters.
    await expect(field).toHaveValue('S01E12-S02E01')
    await expect(field.scrollWidth).toBeLessThanOrEqual(field.clientWidth)
  },
}

export const Below768PxTheFieldHas16PxTextAndHoldsTheLongestCode: Story = {
  args: { value: 'S01E12-S02E01' },
  globals: { viewport: { value: 'width767', isRotated: false } },
  play: async ({ canvas }) => {
    const field = getField(canvas)
    // iOS Safari zooms the page when a field with smaller text gets the focus.
    await expect(getComputedStyle(field).fontSize).toBe('16px')
    // The field keeps the size of its column, and it still shows the whole code of 13 characters.
    const box = field.getBoundingClientRect()
    await expect([Math.round(box.width), Math.round(box.height)]).toEqual([96, 36])
    await expect(field.scrollWidth).toBeLessThanOrEqual(field.clientWidth)
  },
}

export const AWrongCodeIsAnnouncedAfterTheCommit: Story = {
  ...ROWS_STORY,
  play: async ({ canvas, userEvent }) => {
    // The status region of the field exists before the commit, so assistive technology reads the new text in it.
    const region = within(getFileTreeRowByName(canvas, getNumberedName('06'))).getByRole('status')
    await expect(region).toHaveTextContent('')

    await setCodeOfFile06(canvas, userEvent, 'episode 8')

    await expect(region).toHaveTextContent(NO_CODE_ERROR)
    await expectWrongCodeInFile06(canvas, 'episode 8', NO_CODE_ERROR)
  },
}

export const PresentInEveryVideoRowAtEveryWidth: Story = {
  ...ROWS_STORY,
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas }) => {
    const rows = getFileTreeRows(canvas)
    const videoRows = rows.filter((row) => within(row).queryByRole('checkbox', { name: /\.mkv$/ }) !== null)
    // The 23 videos outside the collapsed folder 'Extras', also the second version and the sample.
    await expect(videoRows).toHaveLength(23)
    for (const row of videoRows) await expect(within(row).getByRole('combobox')).toBeVisible()
    await expect(canvas.getAllByRole('combobox')).toHaveLength(23)
  },
}

export const DisabledInABusyMapper: Story = {
  args: { isDisabled: true },
  play: async ({ canvas }) => {
    await expect(getField(canvas)).toBeDisabled()
  },
}
