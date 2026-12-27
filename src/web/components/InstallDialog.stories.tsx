import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import type { ComponentProps } from 'react'
import { expect, fireEvent, fn, waitFor, within } from 'storybook/test'
import { ANDROID_HTTPS_NOTE, DESKTOP_NOTES, HTTPS_NOTE, SAFARI_NOTE } from '../install'
import type { InstallState } from '../install'
import { findOpenDialog, getUser } from '../stories/assertions'
import { useInstall } from '../use-install'
import { Button } from './Button'
import { InstallDialog } from './InstallDialog'

const BASE: InstallState = { device: 'other', isInstalled: false, isSecureContext: true, canPrompt: false, isBannerHidden: false }

/** The page takes the install event away from the dialog after the choice, like the root component does. */
function InstallDialogStory(props: ComponentProps<typeof InstallDialog>) {
  const [install, setInstall] = useState(props.install)
  const [isOpen, setIsOpen] = useState(props.isOpen)
  return (
    <InstallDialog
      isOpen={isOpen}
      install={install}
      onClose={() => {
        props.onClose()
        setIsOpen(false)
      }}
      onPrompt={async () => {
        const hasChosen = await props.onPrompt()
        setInstall((current) => ({ ...current, canPrompt: false }))
        return hasChosen
      }}
    />
  )
}

const meta = {
  title: 'Composites/InstallDialog',
  component: InstallDialogStory,
  args: { isOpen: true, install: BASE, onClose: fn(), onPrompt: fn(async () => true) },
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'width1440', isRotated: false } },
} satisfies Meta<typeof InstallDialogStory>

export default meta
type Story = StoryObj<typeof meta>

export const StepsForAnIPhone: Story = {
  args: { install: { ...BASE, device: 'ios' } },
  play: async ({ canvas, userEvent, args }) => {
    const dialog = within(await findOpenDialog(canvas, 'Install as app'))
    await expect(dialog.getByRole('list')).toBeVisible()
    await expect(dialog.getAllByRole('listitem')).toHaveLength(3)
    await expect(dialog.queryByRole('button', { name: 'Install' })).toBeNull()

    const user = await getUser(userEvent)
    await user.keyboard('{Escape}')

    await expect(args.onClose).toHaveBeenCalledTimes(1)
  },
}

export const StepsForAnIPhoneInTheLightTheme: Story = {
  ...StepsForAnIPhone,
  globals: { theme: 'light', viewport: { value: 'width1440', isRotated: false } },
}

export const StepsForAnIPhoneOnTheNarrowestPhone: Story = {
  ...StepsForAnIPhone,
  globals: { viewport: { value: 'width320', isRotated: false } },
  play: async ({ canvas }) => {
    const dialog = await findOpenDialog(canvas, 'Install as app')
    await expect(dialog.getBoundingClientRect().left).toBeGreaterThanOrEqual(0)
    await expect(dialog.getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth)
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
    await expect(within(dialog).getByRole('button', { name: 'Close' }).getBoundingClientRect().height).toBeGreaterThanOrEqual(40)
  },
}

export const AnIPhoneWithoutASecureContextAddsTheHttpsNote: Story = {
  args: { install: { ...BASE, device: 'ios', isSecureContext: false } },
  play: async ({ canvas }) => {
    const dialog = within(await findOpenDialog(canvas, 'Install as app'))
    await expect(dialog.getAllByRole('listitem')).toHaveLength(3)
    await expect(dialog.getByText(HTTPS_NOTE)).toBeVisible()
  },
}

export const AnIOSBrowserThatIsNotSafariAsksForSafari: Story = {
  args: { install: { ...BASE, device: 'ios-other-browser' } },
  play: async ({ canvas }) => {
    const dialog = within(await findOpenDialog(canvas, 'Install as app'))
    await expect(dialog.getByText(SAFARI_NOTE)).toBeVisible()
    await expect(dialog.queryByRole('list')).toBeNull()
    await expect(dialog.queryByRole('button', { name: 'Install' })).toBeNull()
  },
}

export const AndroidWithTheInstallEventShowsTheInstallButton: Story = {
  args: { install: { ...BASE, device: 'android', canPrompt: true } },
  play: async ({ canvas, userEvent, args }) => {
    const dialog = within(await findOpenDialog(canvas, 'Install as app'))
    const install = dialog.getByRole('button', { name: 'Install' })
    await expect(dialog.queryByRole('list')).toBeNull()
    await expect(install.getBoundingClientRect().height).toBeGreaterThanOrEqual(40)
    await expect(args.onPrompt).not.toHaveBeenCalled()

    const user = await getUser(userEvent)
    await user.click(install)

    await expect(args.onPrompt).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(args.onClose).toHaveBeenCalledTimes(1))
  },
}

export const AndroidWithoutTheInstallEventShowsTheSteps: Story = {
  args: { install: { ...BASE, device: 'android' } },
  play: async ({ canvas }) => {
    const dialog = within(await findOpenDialog(canvas, 'Install as app'))
    await expect(dialog.getAllByRole('listitem')).toHaveLength(2)
    await expect(dialog.queryByText(ANDROID_HTTPS_NOTE)).toBeNull()
    await expect(dialog.queryByRole('button', { name: 'Install' })).toBeNull()
  },
}

export const AndroidWithoutASecureContextNamesTheHttpsAddress: Story = {
  args: { install: { ...BASE, device: 'android', isSecureContext: false } },
  play: async ({ canvas }) => {
    const dialog = within(await findOpenDialog(canvas, 'Install as app'))
    await expect(dialog.getByText(ANDROID_HTTPS_NOTE)).toBeVisible()
    await expect(dialog.getAllByRole('listitem')).toHaveLength(2)
  },
}

export const DesktopWithoutTheInstallEventShowsTheNotesAboutTheBrowsers: Story = {
  play: async ({ canvas }) => {
    const dialog = within(await findOpenDialog(canvas, 'Install as app'))
    for (const note of DESKTOP_NOTES) await expect(dialog.getByText(note)).toBeVisible()
    await expect(dialog.queryByRole('list')).toBeNull()
    await expect(dialog.queryByRole('button', { name: 'Install' })).toBeNull()
  },
}

export const DesktopWithoutASecureContextShowsTheHttpsNoteFirst: Story = {
  args: { install: { ...BASE, isSecureContext: false } },
  play: async ({ canvas }) => {
    const dialog = await findOpenDialog(canvas, 'Install as app')
    const https = within(dialog).getByText(HTTPS_NOTE)
    const browsers = within(dialog).getByText(DESKTOP_NOTES[0]!)
    await expect(https).toBeVisible()
    await expect(https.getBoundingClientRect().top).toBeLessThan(browsers.getBoundingClientRect().top)
  },
}

export const DesktopWithTheInstallEventShowsTheInstallButton: Story = {
  args: { install: { ...BASE, canPrompt: true } },
  play: async ({ canvas }) => {
    const dialog = within(await findOpenDialog(canvas, 'Install as app'))
    await expect(dialog.getByRole('button', { name: 'Install' })).toBeVisible()
    await expect(dialog.queryByText(DESKTOP_NOTES[0]!)).toBeNull()
  },
}

export const TheDialogKeepsTheInstallButtonWhileItFadesOutAfterTheChoice: Story = {
  args: { install: { ...BASE, device: 'android', canPrompt: true } },
  play: async ({ canvas, userEvent, args }) => {
    const dialog = await findOpenDialog(canvas, 'Install as app')
    const user = await getUser(userEvent)

    await user.click(within(dialog).getByRole('button', { name: 'Install' }))

    await waitFor(() => expect(args.onClose).toHaveBeenCalledTimes(1))
    await expect(dialog.querySelector('[data-variant="primary"]')).not.toBeNull()
    await expect(dialog.querySelectorAll('li')).toHaveLength(0)
  },
}

const memoryStorage = { getItem: () => null, setItem: () => {} }

/** Uses the hook of the page with the real event listeners. The device is fixed, because the user agent of the test browser is not an Android phone. */
function InstallHookStory() {
  const install = useInstall(() => memoryStorage)
  const [isOpen, setIsOpen] = useState(true)
  return (
    <>
      <p>{install.state.canPrompt ? 'The browser can install.' : 'The browser cannot install.'}</p>
      <Button
        label="Prompt twice"
        onClick={() => {
          void install.prompt()
          void install.prompt()
        }}
      />
      <InstallDialog
        isOpen={isOpen}
        install={{ ...install.state, device: 'android', isInstalled: false }}
        onClose={() => setIsOpen(false)}
        onPrompt={install.prompt}
      />
    </>
  )
}

function sendInstallEvent(prompt: () => Promise<void>): Event {
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt, userChoice: Promise.resolve({ outcome: 'accepted' }) })
  window.dispatchEvent(event)
  return event
}

export const TheInstallEventEnablesTheInstallButtonAndIsKeptForTheOwner: Story = {
  render: () => <InstallHookStory />,
  play: async ({ canvas }) => {
    await expect(canvas.getByText('The browser cannot install.')).toBeVisible()

    const event = sendInstallEvent(fn(async () => {}))

    await expect(event.defaultPrevented).toBe(true)
    await expect(await canvas.findByText('The browser can install.')).toBeVisible()
    await expect(within(await findOpenDialog(canvas, 'Install as app')).getByRole('button', { name: 'Install' })).toBeVisible()
  },
}

export const TheBrowserPromptStartsOnceEvenWhenTheOwnerPressesTwice: Story = {
  render: () => <InstallHookStory />,
  play: async ({ canvas }) => {
    const prompt = fn(async () => {})
    sendInstallEvent(prompt)
    await canvas.findByText('The browser can install.')

    fireEvent.click(canvas.getByRole('button', { name: 'Prompt twice' }))

    await waitFor(() => expect(canvas.getByText('The browser cannot install.')).toBeVisible())
    await expect(prompt).toHaveBeenCalledTimes(1)
  },
}

export const ARefusedBrowserPromptLeavesTheManualSteps: Story = {
  render: () => <InstallHookStory />,
  play: async ({ canvas, userEvent }) => {
    const prompt = fn(async () => {
      throw new Error('The prompt is not allowed.')
    })
    sendInstallEvent(prompt)
    const dialog = within(await findOpenDialog(canvas, 'Install as app'))
    const user = await getUser(userEvent)

    await user.click(await dialog.findByRole('button', { name: 'Install' }))

    await expect(prompt).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(dialog.getAllByRole('listitem')).toHaveLength(2))
    await expect(dialog.queryByRole('button', { name: 'Install' })).toBeNull()
  },
}
