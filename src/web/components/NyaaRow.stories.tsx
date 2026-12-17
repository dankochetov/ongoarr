import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fn, waitFor } from 'storybook/test'
import { getUser } from '../stories/assertions'
import { NyaaRow } from './NyaaRow'

const meta = {
  title: 'Composites/NyaaRow',
  component: NyaaRow,
  args: {
    priority: 0,
    isEnabled: true,
    isPriorityBusy: false,
    isToggleBusy: false,
    onSavePriority: fn(async (_priority: number) => true),
    onToggle: fn(),
  },
  decorators: [(Story) => <ol style={{ width: 720 }}>{Story()}</ol>],
  globals: { viewport: { value: 'width1440', isRotated: false } },
} satisfies Meta<typeof NyaaRow>

export default meta
type Story = StoryObj<typeof meta>

const FIELD_NAME = 'Priority of the nyaa source'

export const Enabled: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await expect(canvas.getByText('nyaa')).toBeVisible()
    await expect(canvas.getByText('Enabled. The service reads the nyaa list about every hour when an episode is missing or can be replaced.')).toBeVisible()
    await expect(canvas.getByRole('spinbutton', { name: FIELD_NAME })).toHaveValue(0)
    const button = canvas.getByRole('button', { name: 'Disable the nyaa source', pressed: false })

    await user.click(button)

    await expect(args.onToggle).toHaveBeenCalledTimes(1)
  },
}

export const Disabled: Story = {
  args: { isEnabled: false, priority: 4 },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await expect(
      canvas.getByText('Disabled. The service reads no releases and starts no download. Its files keep their priority.'),
    ).toBeVisible()
    // A disabled nyaa source still has its priority, and the owner can change it.
    await expect(canvas.getByRole('spinbutton', { name: FIELD_NAME })).toHaveValue(4)
    await expect(canvas.getByRole('spinbutton', { name: FIELD_NAME })).not.toHaveAttribute('readonly')
    const button = canvas.getByRole('button', { name: 'Enable the nyaa source', pressed: true })

    await user.click(button)

    await expect(args.onToggle).toHaveBeenCalledTimes(1)
  },
}

export const OnlyTheActionsOfTheNyaaSource: Story = {
  play: async ({ canvas }) => {
    // No name button, no menu, no check, no move, no delete, no link and no mapping mark.
    await expect(canvas.getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual([
      'Disable the nyaa source',
    ])
    await expect(canvas.queryByRole('link')).toBeNull()
    await expect(canvas.queryByText(/Info hash|Mapping needs a check|wins/)).toBeNull()
  },
}

export const ToggleBusy: Story = {
  args: { isToggleBusy: true },
  play: async ({ canvas, userEvent, args }) => {
    const button = canvas.getByRole('button', { name: 'Disable the nyaa source' })
    await expect(button).toHaveAttribute('aria-busy', 'true')

    await userEvent.click(button)

    await expect(args.onToggle).not.toHaveBeenCalled()
  },
}

export const PriorityBusy: Story = {
  args: { isPriorityBusy: true },
  play: async ({ canvas }) => {
    const field = canvas.getByRole('spinbutton', { name: FIELD_NAME })
    await expect(field).toHaveAttribute('aria-busy', 'true')
    await expect(field).toHaveAttribute('readonly')
  },
}

export const EnterSavesAChangedPriorityOneTime: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const field = canvas.getByRole('spinbutton', { name: FIELD_NAME })

    await user.clear(field)
    await user.type(field, '8')
    await user.keyboard('{Enter}')
    await user.tab()

    await expect(args.onSavePriority).toHaveBeenCalledTimes(1)
    await expect(args.onSavePriority).toHaveBeenCalledWith(8)
  },
}

export const AnInvalidPriorityShowsAMessageAndSavesNothing: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const field = canvas.getByRole('spinbutton', { name: FIELD_NAME })

    await user.clear(field)
    await user.type(field, '100')
    await user.keyboard('{Enter}')

    await expect(field).toHaveAccessibleDescription('Enter a whole number from 0 to 99.')
    await expect(field).toHaveAttribute('aria-invalid', 'true')
    await expect(args.onSavePriority).not.toHaveBeenCalled()
  },
}

export const AStoredPriorityThatArrivesLaterShowsInTheField: Story = {
  render: (args) => {
    const [priority, setPriority] = useState(args.priority)
    return (
      <>
        <NyaaRow {...args} priority={priority} />
        <li>
          <button type="button" onClick={() => setPriority(6)}>
            Give the next state answer
          </button>
        </li>
      </>
    )
  },
  play: async ({ canvas }) => {
    const field = canvas.getByRole('spinbutton', { name: FIELD_NAME })

    canvas.getByRole<HTMLButtonElement>('button', { name: 'Give the next state answer' }).click()

    await waitFor(() => expect(field).toHaveValue(6))
  },
}

export const OnANarrowScreen: Story = {
  decorators: [(Story) => <ol style={{ width: 343 }}>{Story()}</ol>],
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas }) => {
    const row = canvas.getByRole('listitem')
    const field = canvas.getByRole('spinbutton', { name: FIELD_NAME })
    const button = canvas.getByRole('button', { name: 'Disable the nyaa source' })
    await expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth)
    await expect(field.getBoundingClientRect().height).toBeGreaterThanOrEqual(40)
    await expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(44)
    await expect(field.getBoundingClientRect().right).toBeLessThanOrEqual(button.getBoundingClientRect().left + 1)
  },
}

/** The stored priority changes when the page gets the next state answer. */
function renderWithStoredPriorityButtons(args: Parameters<NonNullable<Story['render']>>[0]) {
  const [priority, setPriority] = useState(args.priority)
  return (
    <>
      <NyaaRow {...args} priority={priority} />
      {[5, 8, 3].map((stored) => (
        <li key={stored}>
          <button type="button" onClick={() => setPriority(stored)}>
            Give the stored priority {stored}
          </button>
        </li>
      ))}
    </>
  )
}

async function saveAnAcceptedPriority({ canvas, userEvent }: Pick<Parameters<NonNullable<Story['play']>>[0], 'canvas' | 'userEvent'>) {
  const user = await getUser(userEvent)
  const field = canvas.getByRole('spinbutton', { name: FIELD_NAME })
  await user.clear(field)
  await user.type(field, '8')
  await user.keyboard('{Enter}')
  // The accepted save keeps the typed text until the stored priority changes.
  await waitFor(() => expect(field).not.toHaveAttribute('aria-busy'))
  await expect(field).toHaveValue(8)
  return field
}

export const AStoredPriorityEqualToTheSavedOneEndsTheDraft: Story = {
  render: renderWithStoredPriorityButtons,
  play: async (context) => {
    const field = await saveAnAcceptedPriority(context)

    context.canvas.getByRole<HTMLButtonElement>('button', { name: 'Give the stored priority 8' }).click()
    // The draft is over, so a later stored priority shows in the field.
    context.canvas.getByRole<HTMLButtonElement>('button', { name: 'Give the stored priority 3' }).click()

    await waitFor(() => expect(field).toHaveValue(3))
  },
}

export const AStoredPriorityOtherThanTheSavedOneEndsTheDraft: Story = {
  render: renderWithStoredPriorityButtons,
  play: async (context) => {
    const field = await saveAnAcceptedPriority(context)

    context.canvas.getByRole<HTMLButtonElement>('button', { name: 'Give the stored priority 5' }).click()

    await waitFor(() => expect(field).toHaveValue(5))
  },
}
