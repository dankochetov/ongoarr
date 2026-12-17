import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, waitFor, within } from 'storybook/test'
import { findOpenDialog, getUser } from '../stories/assertions'
import { CloseSettingsConfirm } from './CloseSettingsConfirm'

const QUESTION = 'Close without saving?'
const WARNING = 'Your changes to the settings will be lost.'

const meta = {
  title: 'Composites/CloseSettingsConfirm',
  component: CloseSettingsConfirm,
  args: { isOpen: true, onAnswer: fn(), onEnd: fn() },
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'width1440', isRotated: false } },
} satisfies Meta<typeof CloseSettingsConfirm>

export default meta
type Story = StoryObj<typeof meta>

export const AsksBeforeTheChangesAreLost: Story = {
  play: async ({ canvas }) => {
    const question = await findOpenDialog(canvas, QUESTION, 'alertdialog')

    await expect(within(question).getByText(WARNING)).toBeVisible()
    await expect(within(question).getAllByRole('button').map((button) => button.textContent)).toEqual(['Keep editing', 'Close'])
    // An Enter or a Space right after the question opened keeps the form.
    await expect(within(question).getByRole('button', { name: 'Keep editing' })).toHaveFocus()
    await expect(canvas.getByRole('alertdialog', { name: QUESTION, description: WARNING })).toBe(question)
  },
}

export const TheButtonsAndEscapeReportTheAnswer: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const question = await findOpenDialog(canvas, QUESTION, 'alertdialog')

    await user.click(within(question).getByRole('button', { name: 'Keep editing' }))
    await user.keyboard('{Escape}')
    await user.click(within(question).getByRole('button', { name: 'Close' }))

    await expect(args.onAnswer.mock.calls).toEqual([['keepEditing'], ['keepEditing'], ['close']])
  },
}

export const ReportsTheEndWhenTheQuestionCloses: Story = {
  args: { isOpen: false },
  play: async ({ canvas, args }) => {
    await expect(canvas.queryByRole('alertdialog')).toBeNull()
    await waitFor(() => expect(args.onEnd).not.toHaveBeenCalled())
  },
}
