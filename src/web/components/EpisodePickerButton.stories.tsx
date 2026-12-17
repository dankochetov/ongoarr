import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fn, within } from 'storybook/test'
import { getSeasons } from '../episode-grid'
import { expectClosedWithFocusOn, expectFocusRing, findOpenDialog, getUser } from '../stories/assertions'
import { SEASON_FOLDERS_PREVIEW, getNumberedName, getTreeFile } from '../stories/preview-fixture'
import { EpisodePicker } from './EpisodePicker'
import { EpisodePickerButton } from './EpisodePickerButton'
import { FileRow } from './FileRow'

const BUTTON_NAME = `Choose the episode for ${getNumberedName('08')}`

const meta = {
  title: 'Primitives/EpisodePickerButton',
  component: EpisodePickerButton,
  args: { episode: null, ariaLabel: BUTTON_NAME, onOpen: fn() },
} satisfies Meta<typeof EpisodePickerButton>

export default meta
type Story = StoryObj<typeof meta>

export const NoEpisode: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const button = canvas.getByRole('button', { name: BUTTON_NAME })
    await expect(button).toHaveTextContent(/^Choose$/)
    const box = button.getBoundingClientRect()
    await expect(box.height).toBeGreaterThanOrEqual(24)
    await expect(box.width).toBeGreaterThanOrEqual(24)

    await (await getUser(userEvent)).click(button)

    await expect(args.onOpen).toHaveBeenCalledTimes(1)
  },
}

export const WithAnEpisode: Story = {
  args: { episode: { code: 'S09E01', absoluteNumber: 168 }, ariaLabel: 'Choose the start episode' },
  play: async ({ canvas }) => {
    const button = canvas.getByRole('button', { name: 'Choose the start episode' })
    await expect(within(button).getByText('S09E01')).toBeVisible()
    await expect(within(button).getByText('#168')).toBeVisible()
    await expect(button).not.toHaveTextContent('Choose')
    // The code and the absolute number stand on one line.
    await expect(button.getBoundingClientRect().height).toBe(40)
  },
}

export const InAVideoRowOfTheListView: Story = {
  render: () => (
    <ul style={{ width: 720 }}>
      <FileRow
        file={getTreeFile(SEASON_FOLDERS_PREVIEW, getNumberedName('08'))}
        depth={0}
        codeOptionsId="story-code-options"
        onAction={() => {}}
        onOpenPicker={() => {}}
      />
    </ul>
  ),
  play: async ({ canvas }) => {
    const row = canvas.getByRole('listitem')
    // The file is linked to S02E08. The button prints no code, so the row has the code one time, in the code field.
    await expect(within(row).getByRole('button', { name: BUTTON_NAME })).toHaveTextContent(/^Choose$/)
    await expect(within(row).getByRole('combobox')).toHaveValue('S02E08')
    await expect(row).not.toHaveTextContent(/S\d+E\d+/)
  },
}

export const KeyboardFocus: Story = {
  play: async ({ canvas, userEvent, globals }) => {
    await (await getUser(userEvent)).tab()
    await expectFocusRing(canvas.getByRole('button', { name: BUTTON_NAME }), globals.theme)
  },
}

export const Disabled: Story = {
  args: { isDisabled: true },
  play: async ({ canvas, userEvent, args }) => {
    const button = canvas.getByRole('button', { name: BUTTON_NAME })
    await expect(button).toBeDisabled()
    await userEvent.click(button)
    await expect(args.onOpen).not.toHaveBeenCalled()
  },
}

/** Opens the episode picker like the mapper does. */
function ButtonWithPicker() {
  const [isOpen, setIsOpen] = useState(false)
  return (
    <>
      <EpisodePickerButton episode={null} ariaLabel={BUTTON_NAME} onOpen={() => setIsOpen(true)} />
      <EpisodePicker
        isOpen={isOpen}
        title="Choose the episode"
        fileName={getNumberedName('08')}
        seasons={getSeasons(SEASON_FOLDERS_PREVIEW.episodes)}
        currentCodes={['S02E08']}
        mode="single"
        onPick={() => setIsOpen(false)}
        onClose={() => setIsOpen(false)}
      />
    </>
  )
}

export const TheFocusIsBackOnTheButtonAfterThePickerCloses: Story = {
  render: () => <ButtonWithPicker />,
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const button = canvas.getByRole('button', { name: BUTTON_NAME })
    await expect(button).toHaveAttribute('aria-haspopup', 'dialog')

    await user.click(button)
    const picker = await findOpenDialog(canvas, BUTTON_NAME)
    await user.click(within(picker).getByRole('button', { name: 'S02E09, #21, Missing' }))

    await expectClosedWithFocusOn(canvas, button)
  },
}
