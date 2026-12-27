import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, waitFor, within } from 'storybook/test'
import { SETTINGS } from '../../shared/settings'
import type { SettingsAnswer, SettingsOptionsAnswer } from '../api'
import type { InstallState } from '../install'
import { SettingsModalHarness, stubSettingsApi } from '../stories/settings-screen'
import type { SaveReply } from '../stories/settings-screen'
import { clickBackdrop, expectClosedWithFocusOn, expectFocusRing, findOpenDialog, getUser } from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import { SettingsModal } from './SettingsModal'

const ANSWER: SettingsAnswer = {
  values: Object.fromEntries(
    SETTINGS.filter((setting) => !['secret', 'readOnly'].includes(setting.kind)).map((setting) => [
      setting.name,
      { value: setting.default, saved: null, fallback: setting.default },
    ]),
  ),
  secrets: {
    SONARR_API_KEY: { isSet: true, isSaved: false },
    RADARR_API_KEY: { isSet: false, isSaved: false },
    QBIT_PASSWORD: { isSet: true, isSaved: false },
    JELLYFIN_API_KEY: { isSet: false, isSaved: false },
    JACKETT_API_KEY: { isSet: true, isSaved: false },
  },
  readOnly: { PORT: '8080', DB_PATH: '/data/ongoarr.db', ALLOWED_HOSTS: '' },
  lastNotificationError: null,
  version: '9.8.7',
  sourceUrl: 'https://example.test/ongoarr/tree/v9.8.7',
}

const OPTIONS: SettingsOptionsAnswer = {
  sonarr: {
    rootFolders: [
      { id: 1, name: '/media/series' },
      { id: 2, name: '/media/anime' },
    ],
    qualityProfiles: [
      { id: 4, name: 'HD' },
      { id: 5, name: 'Any' },
    ],
  },
  radarr: null,
}

const WITH_RADARR_KEY: SettingsAnswer = {
  ...ANSWER,
  secrets: { ...ANSWER.secrets, RADARR_API_KEY: { isSet: true, isSaved: false } },
}

const RADARR_OPTIONS: SettingsOptionsAnswer = {
  ...OPTIONS,
  radarr: { rootFolders: [{ id: 7, name: '/media/movies' }], qualityProfiles: [{ id: 8, name: 'Movies HD' }] },
}

const NOTIFICATIONS_ON: SettingsAnswer = {
  ...ANSWER,
  values: {
    ...ANSWER.values,
    TELEGRAM_ENABLED: { value: 'true', saved: 'true', fallback: 'false' },
    TELEGRAM_CHAT_ID: { value: '-1001234567890', saved: '-1001234567890', fallback: '' },
    PAGE_URL: { value: '', saved: null, fallback: 'http://ongoarr.example.test' },
  },
  secrets: { ...ANSWER.secrets, TELEGRAM_BOT_TOKEN: { isSet: true, isSaved: true } },
}

/** The page runs as an installed app, so 'Settings' shows no row 'Install as app'. */
const INSTALLED_APP: InstallState = { device: 'other', isInstalled: true, isSecureContext: true, canPrompt: false, isBannerHidden: false }
const IPHONE_VISIT: InstallState = { ...INSTALLED_APP, device: 'ios', isInstalled: false }

const meta = {
  title: 'Screens/SettingsModal',
  component: SettingsModal,
  args: {
    isOpen: true,
    answer: ANSWER,
    options: OPTIONS,
    errorText: null,
    isRetryBusy: false,
    onRetry: fn(),
    edits: {},
    removedSecrets: [],
    failure: null,
    hasChanges: false,
    isSaving: false,
    isSaved: false,
    onEdit: fn(),
    onSetSecretRemoval: fn(),
    onSave: fn(),
    tests: {},
    onTest: fn(),
    onTestAll: fn(),
    install: INSTALLED_APP,
    onPromptInstall: fn(async () => true),
    onRequestClose: fn(),
    onExitEnd: fn(),
    closeQuestion: { isOpen: false, onAnswer: fn(), onEnd: fn() },
  },
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'width1440', isRotated: false } },
} satisfies Meta<typeof SettingsModal>

export default meta
type Story = StoryObj<typeof meta>

export const Loading: Story = {
  args: { answer: null },
  play: async ({ canvas }) => {
    const modal = await findOpenDialog(canvas, 'Settings')
    await expect(within(modal).getByRole('form', { name: 'Settings' })).toHaveAttribute('aria-busy', 'true')
    await expect(canvas.queryByText('Address')).toBeNull()
    // Nothing can be saved or tested before the values have arrived.
    await expect(canvas.queryByRole('button', { name: 'Save' })).toBeNull()
  },
}

export const ShowsTheVersionAndTheLinkToItsSourceCode: Story = {
  play: async ({ canvas, userEvent, globals }) => {
    const modal = await findOpenDialog(canvas, 'Settings')
    const link = within(modal).getByRole('link', { name: 'Source code' })
    const user = await getUser(userEvent)

    await expect(within(modal).getByText(/Ongoarr 9\.8\.7/)).toBeVisible()
    await expect(link).toHaveAttribute('href', 'https://example.test/ongoarr/tree/v9.8.7')
    await expect(link).toHaveAttribute('target', '_blank')
    await expect(link).toHaveAttribute('rel', 'noreferrer')
    for (let step = 0; step < 80 && document.activeElement !== link; step += 1) await user.tab()
    await expectFocusRing(link, globals.theme)
  },
}

export const Loaded: Story = {
  play: async ({ canvas }) => {
    const modal = await findOpenDialog(canvas, 'Settings')
    await expect(within(modal).getByRole('form', { name: 'Settings' })).not.toHaveAttribute('aria-busy')
    await expect(within(modal).getByRole('heading', { level: 2 })).toHaveTextContent('Settings')
    const titles = canvas.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)
    await expect(titles).toEqual([
      'Sonarr',
      'Radarr',
      'qBittorrent',
      'Jellyfin',
      'Jackett and providers',
      'Checks',
      'Notifications',
      'Updates',
      'Read-only values',
    ])

    const sonarr = within(canvas.getByRole('region', { name: 'Sonarr' }))
    await expect(sonarr.getByRole('textbox', { name: 'Address' })).toHaveAttribute('placeholder', 'http://sonarr:8989')
    await expect(sonarr.getByRole('textbox', { name: 'Address' })).toHaveValue('')
    await expect(sonarr.getByLabelText('API key')).toHaveAttribute('placeholder', 'Set in the environment. Type a value to replace it.')
    await expect(sonarr.getByRole('combobox', { name: 'Root folder' })).toHaveDisplayValue('Not picked')
    await expect(within(canvas.getByRole('region', { name: 'Radarr' })).getByLabelText('API key')).toHaveAttribute('placeholder', 'Not set')
    await expect(canvas.getByRole('textbox', { name: 'Check interval in minutes' })).toHaveAttribute('placeholder', '60')
    const providers = within(canvas.getByRole('group', { name: 'Providers' }))
    await expect(providers.getAllByRole('checkbox').map((box) => (box as HTMLInputElement).checked)).toEqual([true, true, true])
    await expect(canvas.getByRole('button', { name: 'Save' })).toHaveAttribute('aria-disabled', 'true')
  },
}

export const ChoicesShowTheValuesOfTheLibrary: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const rootFolder = canvas.getByRole('combobox', { name: 'Root folder' })

    await expect(within(rootFolder).getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Not picked',
      '/media/series',
      '/media/anime',
    ])
    await expect(canvas.getByRole('combobox', { name: 'Quality profile' })).toHaveDisplayValue('Not picked')

    await userEvent.selectOptions(rootFolder, '/media/anime')
    await expect(args.onEdit).toHaveBeenCalledWith('SONARR_ROOT_FOLDER', '/media/anime')
  },
}

export const TheEmptyEntryNamesTheValueOfTheEnvironment: Story = {
  args: {
    answer: {
      ...ANSWER,
      values: { ...ANSWER.values, SONARR_QUALITY_PROFILE: { value: 'HD', saved: null, fallback: 'HD' } },
    },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('combobox', { name: 'Quality profile' })).toHaveDisplayValue('HD (value of the environment)')
  },
}

export const ASavedIdSelectsItsEntry: Story = {
  args: {
    answer: { ...ANSWER, values: { ...ANSWER.values, SONARR_QUALITY_PROFILE: { value: '5', saved: '5', fallback: '' } } },
  },
  play: async ({ canvas, args }) => {
    await expect(canvas.getByRole('combobox', { name: 'Quality profile' })).toHaveDisplayValue('Any')
    await expect(args.onEdit).not.toHaveBeenCalled()
  },
}

export const ASavedValueThatTheLibraryLacksIsMarkedAsNotFound: Story = {
  args: {
    answer: { ...ANSWER, values: { ...ANSWER.values, SONARR_ROOT_FOLDER: { value: '/old', saved: '/old', fallback: '' } } },
  },
  play: async ({ canvas, args }) => {
    await expect(canvas.getByRole('combobox', { name: 'Root folder' })).toHaveDisplayValue('/old (not found)')
    await expect(args.onEdit).not.toHaveBeenCalled()
  },
}

export const ALibraryThatCannotBeReachedShowsTheSavedValueAsText: Story = {
  args: {
    answer: { ...ANSWER, values: { ...ANSWER.values, SONARR_ROOT_FOLDER: { value: '/media/series', saved: '/media/series', fallback: '' } } },
    options: { sonarr: { errorText: 'Sonarr did not answer. Check SONARR_URL.' }, radarr: null },
  },
  play: async ({ canvas, args }) => {
    await findOpenDialog(canvas, 'Settings')
    const sonarr = within(canvas.getByRole('region', { name: 'Sonarr' }))

    await expect(sonarr.queryByRole('combobox')).toBeNull()
    await expect(sonarr.getByText('/media/series')).toBeVisible()
    await expect(sonarr.getAllByText('The list is not available. Sonarr did not answer. Check SONARR_URL.')).toHaveLength(2)
    await expect(args.onEdit).not.toHaveBeenCalled()
  },
}

export const WhileTheListsLoadTheFieldShowsTheValueAsText: Story = {
  args: { options: null },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole('combobox')).toBeNull()
    await expect(within(canvas.getByRole('region', { name: 'Sonarr' })).getAllByText('Loading.')).toHaveLength(2)
  },
}

export const RadarrChoicesShowWithARadarrKey: Story = {
  args: { answer: WITH_RADARR_KEY, options: RADARR_OPTIONS },
  play: async ({ canvas }) => {
    const radarr = within(canvas.getByRole('region', { name: 'Radarr' }))

    await expect(within(radarr.getByRole('combobox', { name: 'Root folder' })).getAllByRole('option')).toHaveLength(1)
    await expect(radarr.getByRole('combobox', { name: 'Quality profile' })).toHaveDisplayValue('Movies HD')
  },
}

export const RadarrChoicesAreHiddenWithoutARadarrKey: Story = {
  play: async ({ canvas }) => {
    await findOpenDialog(canvas, 'Settings')
    const radarr = within(canvas.getByRole('region', { name: 'Radarr' }))

    await expect(radarr.queryByText('Root folder')).toBeNull()
    await expect(radarr.queryByText('Quality profile')).toBeNull()
    await expect(radarr.getByRole('textbox', { name: 'Address' })).toBeVisible()
  },
}

export const ASavedValueShowsInItsField: Story = {
  args: {
    answer: { ...ANSWER, values: { ...ANSWER.values, QBIT_USERNAME: { value: 'owner', saved: 'owner', fallback: 'admin' } } },
  },
  play: async ({ canvas }) => {
    const field = canvas.getByRole('textbox', { name: 'User name' })

    await expect(field).toHaveValue('owner')
    await expect(field).toHaveAttribute('placeholder', 'admin')
  },
}

export const AChangedFormEnablesSave: Story = {
  args: { edits: { QBIT_USERNAME: 'owner' }, hasChanges: true },
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.getByRole('textbox', { name: 'User name' })).toHaveValue('owner')

    await userEvent.click(canvas.getByRole('button', { name: 'Save' }))

    await expect(canvas.getByRole('button', { name: 'Save' })).toBeEnabled()
    await expect(args.onSave).toHaveBeenCalledTimes(1)
  },
}

export const TypingReportsTheText: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.type(canvas.getByRole('textbox', { name: 'User name' }), 'x')

    await expect(args.onEdit).toHaveBeenCalledWith('QBIT_USERNAME', 'x')
  },
}

export const EnterInAFieldSavesAChangedForm: Story = {
  args: { edits: { QBIT_USERNAME: 'owner' }, hasChanges: true },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.type(canvas.getByRole('textbox', { name: 'User name' }), '{Enter}')

    await expect(args.onSave).toHaveBeenCalledTimes(1)
  },
}

export const SaveWaitsWhileTheSaveRuns: Story = {
  args: { edits: { QBIT_USERNAME: 'owner' }, hasChanges: true, isSaving: true },
  play: async ({ canvas, userEvent, args }) => {
    const save = canvas.getByRole('button', { name: 'Save' })
    await expect(save).toHaveAttribute('aria-busy', 'true')

    await userEvent.click(save)
    await userEvent.type(canvas.getByRole('textbox', { name: 'User name' }), '{Enter}')

    await expect(args.onSave).not.toHaveBeenCalled()
  },
}

export const ARefusedSaveShowsItsMessageAtTheField: Story = {
  args: {
    edits: { SONARR_URL: 'sonarr:8989' },
    hasChanges: true,
    failure: {
      number: 1,
      setting: 'SONARR_URL',
      errorText: 'SONARR_URL must be an address that starts with http:// or https://, but it is "sonarr:8989".',
    },
  },
  play: async ({ canvas }) => {
    const field = canvas.getByRole('textbox', { name: 'Address', description: /must be an address that starts with http/ })

    await waitFor(() => expect(within(canvas.getByRole('region', { name: 'Sonarr' })).getByRole('textbox', { name: /Address/ })).toHaveFocus())
    await expect(field).toHaveAttribute('aria-invalid', 'true')
    await expect(field).toHaveValue('sonarr:8989')
    await expect(canvas.getByRole('button', { name: 'Save' })).toBeEnabled()
    await expect(canvas.queryByRole('alert')).toBeNull()
  },
}

export const ARefusedSaveWithoutAFieldShowsAnAlert: Story = {
  args: {
    edits: { QBIT_USERNAME: 'owner' },
    hasChanges: true,
    failure: { number: 1, setting: null, errorText: 'The service did not answer. Check that Ongoarr is running, then try again.' },
  },
  play: async ({ canvas }) => {
    const alert = canvas.getByRole('alert')
    await expect(alert).toHaveTextContent('The service did not answer.')
    // The foot is fixed, so the error stays in view while the body scrolls.
    await expect(alert.closest('.settings-modal-foot')).not.toBeNull()
    await expect(canvas.getByRole('textbox', { name: 'User name' })).not.toHaveAttribute('aria-invalid')
  },
}

export const ProvidersWithoutASavedValueShowTheFallback: Story = {
  args: {
    answer: { ...ANSWER, values: { ...ANSWER.values, PROVIDERS: { value: 'nyaa', saved: null, fallback: 'nyaa' } } },
  },
  play: async ({ canvas }) => {
    await findOpenDialog(canvas, 'Settings')
    const providers = within(canvas.getByRole('group', { name: 'Providers' }))

    await expect(providers.getByRole('checkbox', { name: 'nyaa' })).toBeChecked()
    await expect(providers.getByRole('checkbox', { name: 'rutracker' })).not.toBeChecked()
    await expect(providers.getByRole('checkbox', { name: 'nyaa' })).toBeDisabled()
    await expect(canvas.getByRole('group', { name: 'Providers', description: 'At least one provider must stay on.' })).toBeVisible()
    await expect(providers.queryByRole('button', { name: 'Reset' })).toBeNull()
  },
}

export const ARefusedProviderListShowsItsMessageAtTheGroup: Story = {
  args: { failure: { number: 1, setting: 'PROVIDERS', errorText: 'PROVIDERS holds "x", which is no provider.' } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('group', { name: 'Providers' })).toHaveAccessibleDescription(/no provider/)
    await expect(canvas.queryByRole('alert')).toBeNull()
  },
}

export const AProviderChoiceReportsTheNewList: Story = {
  args: { edits: { PROVIDERS: 'rutracker,kinozal' } },
  play: async ({ canvas, userEvent, args }) => {
    const providers = within(canvas.getByRole('group', { name: 'Providers' }))
    await expect(providers.getByRole('checkbox', { name: 'nyaa' })).not.toBeChecked()

    await userEvent.click(providers.getByRole('checkbox', { name: 'nyaa' }))
    await expect(args.onEdit).toHaveBeenLastCalledWith('PROVIDERS', '')

    await userEvent.click(providers.getByRole('button', { name: 'Reset' }))
    await expect(args.onEdit).toHaveBeenLastCalledWith('PROVIDERS', '')
  },
}

export const ReadFailed: Story = {
  args: { answer: null, errorText: 'The service did not answer. Check that Ongoarr is running, then try again.' },
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.getByRole('alert')).toHaveTextContent('The service did not answer.')

    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }))

    await expect(args.onRetry).toHaveBeenCalledTimes(1)
  },
}

export const ReadOnlyValuesArePlainTextWithOneHintAboveThem: Story = {
  play: async ({ canvas }) => {
    await findOpenDialog(canvas, 'Settings')
    const group = within(canvas.getByRole('region', { name: 'Read-only values' }))

    await expect(group.getByText('Only the environment variables PORT, DB_PATH and ALLOWED_HOSTS change these values.')).toBeVisible()
    for (const text of ['8080', '/data/ongoarr.db', 'Every host']) {
      const value = group.getByText(text)
      await expect(value.closest('button')).toBeNull()
      await expect(getComputedStyle(value).textDecorationLine).toBe('none')
      await expect(getComputedStyle(value).cursor).not.toBe('help')
    }
    await expect(group.queryByRole('button')).toBeNull()
  },
}

export const AllowedHostsShowTheirList: Story = {
  args: { answer: { ...ANSWER, readOnly: { ...ANSWER.readOnly, ALLOWED_HOSTS: 'ongoarr.example.com,192.168.1.20,[::1]' } } },
  play: async ({ canvas }) => {
    await findOpenDialog(canvas, 'Settings')
    await expect(canvas.getByText('ongoarr.example.com,192.168.1.20,[::1]')).toBeVisible()
  },
}

export const OnANarrowPhone: Story = {
  globals: { viewport: { value: 'width320', isRotated: false } },
  play: async ({ canvas }) => {
    const modal = await findOpenDialog(canvas, 'Settings')
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
    // The modal fills the width of the phone like the add modal does, with a margin of 16 px at each side.
    const box = modal.getBoundingClientRect()
    await expect([box.left, box.right]).toEqual([16, window.innerWidth - 16])
    await expect(modal.scrollWidth).toBeLessThanOrEqual(modal.clientWidth)
    const label = canvas.getAllByText('Address')[0]!.getBoundingClientRect()
    const field = canvas.getAllByRole('textbox', { name: 'Address' })[0]!.getBoundingClientRect()
    await expect(field.top).toBeGreaterThanOrEqual(label.bottom)
    await expect(field.right).toBeLessThanOrEqual(box.right)
    // The foot holds the buttons in view without scrolling.
    const save = canvas.getByRole('button', { name: 'Save' }).getBoundingClientRect()
    await expect(save.bottom).toBeLessThanOrEqual(box.bottom)
    await expect(save.right).toBeLessThanOrEqual(box.right)
  },
}

const SAVED_ANSWER: SettingsAnswer = {
  ...ANSWER,
  values: { ...ANSWER.values, QBIT_USERNAME: { value: 'owner', saved: 'owner', fallback: 'admin' } },
}

export const TheFormSavesAChangeAndShowsTheSavedValue: Story = {
  render: () => <SettingsModalHarness startsOpen />,
  beforeEach: () => {
    const restoreFetch = stubSettingsApi(ANSWER, () => ({ status: 200, answer: SAVED_ANSWER }))
    return () => {
      restoreFetch()
    }
  },
  play: async ({ canvas, userEvent }) => {
    await findOpenDialog(canvas, 'Settings')
    const user = await getUser(userEvent)
    const field = await canvas.findByRole('textbox', { name: 'User name' })

    await user.type(field, 'owner')
    await user.click(canvas.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(canvas.getByRole('button', { name: 'Save' })).toHaveAttribute('aria-disabled', 'true'))
    await expect(canvas.getByRole('status', { name: 'Save result' })).toHaveTextContent('Saved')
    await expect(canvas.getByRole('button', { name: 'Save' })).toHaveFocus()
    await expect(field).toHaveValue('owner')
    await user.type(field, 'x')
    await waitFor(() => expect(canvas.getByRole('status', { name: 'Save result' })).toBeEmptyDOMElement())
    await expect(canvas.queryByRole('alert')).toBeNull()
  },
}

export const ARefusedSaveKeepsTheTypedTextAndMovesTheFocus: Story = {
  render: () => <SettingsModalHarness startsOpen />,
  beforeEach: () => {
    const restoreFetch = stubSettingsApi(ANSWER, () => ({
      status: 400,
      error: 'SONARR_URL must be an address that starts with http:// or https://, but it is "sonarr:8989".',
      setting: 'SONARR_URL',
    }))
    return () => {
      restoreFetch()
    }
  },
  play: async ({ canvas, userEvent }) => {
    await findOpenDialog(canvas, 'Settings')
    const user = await getUser(userEvent)
    await user.type(await canvas.findByRole('textbox', { name: 'User name' }), 'owner')
    const address = within(canvas.getByRole('region', { name: 'Sonarr' })).getByRole('textbox', { name: 'Address' })
    await user.type(address, 'sonarr:8989')

    await user.click(canvas.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(address).toHaveFocus())
    await expect(address).toHaveAttribute('aria-invalid', 'true')
    await expect(address).toHaveAccessibleDescription(/must be an address that starts with http/)
    await expect(address).toHaveValue('sonarr:8989')
    await expect(canvas.getByRole('textbox', { name: 'User name' })).toHaveValue('owner')
    await expect(canvas.getByRole('button', { name: 'Save' })).toBeEnabled()
    await user.type(address, '/')
    await waitFor(() => expect(address).not.toHaveAttribute('aria-invalid'))
  },
}

const SAVED_SECRET_ANSWER: SettingsAnswer = {
  ...ANSWER,
  secrets: { ...ANSWER.secrets, SONARR_API_KEY: { isSet: true, isSaved: true } },
}

export const ASecretThatIsSetAndOneThatIsNotSetShowNoValue: Story = {
  play: async ({ canvas }) => {
    const sonarr = within(canvas.getByRole('region', { name: 'Sonarr' }))
    const radarr = within(canvas.getByRole('region', { name: 'Radarr' }))

    await expect(sonarr.getByLabelText('API key')).toHaveValue('')
    await expect(sonarr.getByLabelText('API key')).toHaveAttribute('type', 'password')
    await expect(sonarr.getByLabelText('API key')).toHaveAttribute('autocomplete', 'new-password')
    await expect(sonarr.getByLabelText('API key')).toHaveAccessibleDescription('Set in the environment. Type a value to replace it.')
    await expect(radarr.getByLabelText('API key')).toHaveAccessibleDescription('Not set')
    await expect(canvas.queryByRole('button', { name: 'Remove' })).toBeNull()
    await expect(sonarr.getByLabelText('API key')).toHaveAttribute('placeholder', 'Set in the environment. Type a value to replace it.')
    await expect(sonarr.getByRole('textbox', { name: 'Address' })).toHaveAttribute('autocomplete', 'off')
  },
}

export const ASavedSecretOffersRemove: Story = {
  args: { answer: SAVED_SECRET_ANSWER },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)

    const field = canvas.getByLabelText('API key', { selector: '#setting-SONARR_API_KEY' })
    await expect(field).toHaveAttribute('placeholder', 'Saved. Type a new value to replace it.')
    await expect(field).toHaveAccessibleDescription('Saved. Type a new value to replace it.')
    // The button stands at the right end inside the frame of the field, on the same line.
    const frame = field.parentElement!.getBoundingClientRect()
    const button = canvas.getByRole('button', { name: 'Remove' }).getBoundingClientRect()
    await expect(frame.height).toBe(40)
    await expect(button.right).toBeLessThanOrEqual(frame.right)
    await expect(button.top).toBeGreaterThanOrEqual(frame.top)
    await expect(button.bottom).toBeLessThanOrEqual(frame.bottom)

    await user.click(canvas.getByRole('button', { name: 'Remove' }))

    await expect(args.onSetSecretRemoval).toHaveBeenCalledWith('SONARR_API_KEY', true)
  },
}

export const APendingRemovalSaysSoAndOffersKeep: Story = {
  args: { answer: SAVED_SECRET_ANSWER, removedSecrets: ['SONARR_API_KEY'], hasChanges: true },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)

    const field = canvas.getByLabelText('API key', { selector: '#setting-SONARR_API_KEY' })
    await expect(field).toHaveAccessibleDescription('Will be removed when you save.')
    await expect(field).toHaveAttribute('placeholder', 'Will be removed when you save.')
    await expect(canvas.queryByRole('button', { name: 'Remove' })).toBeNull()
    await user.click(canvas.getByRole('button', { name: 'Keep' }))

    await expect(args.onSetSecretRemoval).toHaveBeenCalledWith('SONARR_API_KEY', false)
  },
}

export const AChangedAddressAsksForTheSecretAgain: Story = {
  args: { edits: { SONARR_URL: 'http://other-host:8989' }, hasChanges: true },
  play: async ({ canvas }) => {
    const sonarr = within(canvas.getByRole('region', { name: 'Sonarr' }))

    await expect(sonarr.getByLabelText('API key')).toHaveAccessibleDescription(/Type this secret again before you save/)
    await expect(within(canvas.getByRole('region', { name: 'Radarr' })).queryByText(/Type this secret again/)).toBeNull()
  },
}

export const ARefusedAddressMovesTheFocusToTheSecret: Story = {
  args: {
    edits: { SONARR_URL: 'http://other-host:8989' },
    hasChanges: true,
    failure: {
      number: 1,
      setting: 'SONARR_API_KEY',
      errorText: 'The address of Sonarr changed. Type the API key of Sonarr again, then save.',
    },
  },
  play: async ({ canvas }) => {
    const field = within(canvas.getByRole('region', { name: 'Sonarr' })).getByLabelText('API key')

    await waitFor(() => expect(field).toHaveFocus())
    await expect(field).toHaveAttribute('aria-invalid', 'true')
    await expect(field).toHaveAccessibleDescription(/Type the API key of Sonarr again/)
    await expect(canvas.queryByRole('alert')).toBeNull()
  },
}

const sentSecretRequests: unknown[] = []

export const TheFormSendsATypedSecretAndForgetsItAfterTheSave: Story = {
  render: () => <SettingsModalHarness startsOpen />,
  beforeEach: () => {
    sentSecretRequests.length = 0
    const restoreFetch = stubSettingsApi(SAVED_SECRET_ANSWER, (request) => {
      sentSecretRequests.push(request)
      return { status: 200, answer: SAVED_SECRET_ANSWER }
    })
    return () => {
      restoreFetch()
    }
  },
  play: async ({ canvas, userEvent }) => {
    await findOpenDialog(canvas, 'Settings')
    const user = await getUser(userEvent)
    const field = await canvas.findByLabelText('API key', { selector: '#setting-SONARR_API_KEY' })

    await user.click(canvas.getByRole('button', { name: 'Remove' }))
    await expect(field).toHaveAttribute('placeholder', 'Will be removed when you save.')
    await user.type(field, 'invented-wrong-key')
    await user.click(canvas.getByRole('button', { name: 'Remove' }))
    await expect(field).toHaveValue('')
    await user.type(field, 'invented-new-key')
    await expect(field).not.toHaveAttribute('placeholder', 'Will be removed when you save.')
    await user.click(canvas.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(canvas.getByRole('status', { name: 'Save result' })).toHaveTextContent('Saved'))
    await expect(field).toHaveValue('')
    await expect(sentSecretRequests).toEqual([
      { values: {}, secrets: { SONARR_API_KEY: 'invented-new-key' }, removedSecrets: [] },
    ])
    await expect(JSON.stringify(localStorage)).not.toContain('invented-new-key')
  },
}

let optionReadCount = 0

export const ASaveOfAnAddressAsksForTheListsAgain: Story = {
  render: () => <SettingsModalHarness startsOpen />,
  beforeEach: () => {
    optionReadCount = 0
    const restoreFetch = stubSettingsApi(ANSWER, () => ({ status: 200, answer: ANSWER }), OPTIONS, () => (optionReadCount += 1))
    return () => {
      restoreFetch()
    }
  },
  play: async ({ canvas, userEvent }) => {
    await findOpenDialog(canvas, 'Settings')
    const user = await getUser(userEvent)
    await canvas.findByRole('combobox', { name: 'Root folder' })
    await expect(optionReadCount).toBe(1)

    await user.type(canvas.getByRole('textbox', { name: 'User name' }), 'owner')
    await user.click(canvas.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(canvas.getByRole('status', { name: 'Save result' })).toHaveTextContent('Saved'))
    await expect(optionReadCount).toBe(1)

    await user.type(within(canvas.getByRole('region', { name: 'Sonarr' })).getByRole('textbox', { name: 'Address' }), 'http://sonarr:8989')
    await user.click(canvas.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(optionReadCount).toBe(2))
    await canvas.findByRole('combobox', { name: 'Root folder' })
  },
}

const LONG_REASON =
  'Sonarr answered 401 to rootfolder: {"error":"The key that you sent is wrong and no request with this key can pass, so correct the API key of Sonarr"}'

export const EachTestableGroupHasATestButtonAndTestAllIsNextToSave: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await findOpenDialog(canvas, 'Settings')
    for (const title of ['Sonarr', 'Radarr', 'qBittorrent', 'Jellyfin', 'Jackett and providers']) {
      await expect(within(canvas.getByRole('region', { name: title })).getByRole('button', { name: `Test ${title}` })).toBeVisible()
    }
    await expect(within(canvas.getByRole('region', { name: 'Checks' })).queryByRole('button', { name: /Test/ })).toBeNull()

    await userEvent.click(within(canvas.getByRole('region', { name: 'qBittorrent' })).getByRole('button', { name: 'Test qBittorrent' }))
    await expect(args.onTest).toHaveBeenCalledWith('qbittorrent')
    await userEvent.click(canvas.getByRole('button', { name: 'Test all' }))
    await expect(args.onTestAll).toHaveBeenCalledTimes(1)
    const save = canvas.getByRole('button', { name: 'Save' })
    await expect(canvas.getByRole('button', { name: 'Test all' }).nextElementSibling).toBe(save)
  },
}

export const ARunningTestShowsItsStateAndTheButtonIsBusy: Story = {
  args: { tests: { sonarr: { kind: 'running' } } },
  play: async ({ canvas, userEvent, args }) => {
    const sonarr = within(canvas.getByRole('region', { name: 'Sonarr' }))
    await expect(sonarr.getByRole('status')).toHaveTextContent('Testing.')
    await expect(sonarr.getByRole('button', { name: 'Test Sonarr' })).toHaveAttribute('aria-busy', 'true')
    await expect(canvas.getByRole('button', { name: 'Test all' })).toHaveAttribute('aria-busy', 'true')

    await userEvent.click(sonarr.getByRole('button', { name: 'Test Sonarr' }))
    await expect(args.onTest).not.toHaveBeenCalled()
  },
}

export const APassedTestShowsItsMessage: Story = {
  args: { tests: { sonarr: { kind: 'done', isPassed: true, message: 'Sonarr accepted the API key.' } } },
  play: async ({ canvas }) => {
    const status = within(canvas.getByRole('region', { name: 'Sonarr' })).getByRole('status')
    await expect(status).toHaveTextContent('Passed. Sonarr accepted the API key.')
    await expect(status).toHaveAttribute('data-outcome', 'passed')
  },
}

export const AFailedTestShowsItsReasonAndLongTextWraps: Story = {
  globals: { viewport: { value: 'width320', isRotated: false } },
  args: { tests: { sonarr: { kind: 'done', isPassed: false, message: LONG_REASON } } },
  play: async ({ canvas }) => {
    const status = within(canvas.getByRole('region', { name: 'Sonarr' })).getByRole('status')
    await expect(status).toHaveTextContent(`Failed. ${LONG_REASON}`)
    await expect(status).toHaveAttribute('data-outcome', 'failed')
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
    await expect(status.getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth)
  },
}

export const AServiceThatIsOffShowsANeutralResult: Story = {
  args: { tests: { radarr: { kind: 'done', isPassed: null, message: 'Radarr is off, because it has no API key. Movies are off.' } } },
  play: async ({ canvas }) => {
    const status = within(canvas.getByRole('region', { name: 'Radarr' })).getByRole('status')
    await expect(status).toHaveTextContent('Not tested. Radarr is off')
    await expect(status).toHaveAttribute('data-outcome', 'off')
  },
}

export const TestAllShowsEachResultAtItsService: Story = {
  args: {
    tests: {
      sonarr: { kind: 'done', isPassed: true, message: 'Sonarr accepted the API key.' },
      radarr: { kind: 'done', isPassed: null, message: 'Radarr is off, because it has no API key. Movies are off.' },
      qbittorrent: { kind: 'running' },
      jellyfin: { kind: 'done', isPassed: false, message: 'Jellyfin answered 401 to Users: Unauthorized.' },
      jackett: { kind: 'running' },
    },
  },
  play: async ({ canvas }) => {
    const statusOf = (title: string) => within(canvas.getByRole('region', { name: title })).getByRole('status')
    await expect(statusOf('Sonarr')).toHaveTextContent('Passed.')
    await expect(statusOf('Radarr')).toHaveTextContent('Not tested.')
    await expect(statusOf('qBittorrent')).toHaveTextContent('Testing.')
    await expect(statusOf('Jellyfin')).toHaveTextContent('Failed. Jellyfin answered 401')
    await expect(statusOf('Jackett and providers')).toHaveTextContent('Testing.')
    await expect(canvas.getByRole('button', { name: 'Test all' })).toHaveAttribute('aria-busy', 'true')
  },
}

type TestRequestBody = { service: string; values: Record<string, string>; secrets: Record<string, string>; removedSecrets: string[] }

function startTestHarness(onTest: Parameters<typeof stubSettingsApi>[4], save?: Parameters<typeof stubSettingsApi>[1]) {
    const restoreFetch = stubSettingsApi(ANSWER, save ?? (() => ({ status: 200, answer: ANSWER })), OPTIONS, undefined, onTest)
  return () => {
    restoreFetch()
  }
}

const sentTests: TestRequestBody[] = []

export const TestUsesTheValuesInTheFieldsAndShowsTheResult: Story = {
  render: () => <SettingsModalHarness startsOpen />,
  beforeEach: () => {
    sentTests.length = 0
    return startTestHarness((request) => {
      sentTests.push(request as TestRequestBody)
      return { status: 200, result: { service: 'sonarr', isPassed: true, message: 'Sonarr accepted the API key.' } }
    })
  },
  play: async ({ canvas, userEvent }) => {
    await findOpenDialog(canvas, 'Settings')
    const user = await getUser(userEvent)
    const sonarr = within(await canvas.findByRole('region', { name: 'Sonarr' }))

    await user.type(sonarr.getByRole('textbox', { name: 'Address' }), 'http://other-host:8989')
    await user.type(sonarr.getByLabelText('API key'), 'invented-typed-key')
    await user.click(sonarr.getByRole('button', { name: 'Test Sonarr' }))

    await waitFor(() => expect(sonarr.getByRole('status')).toHaveTextContent('Passed. Sonarr accepted the API key.'))
    await expect(sentTests).toEqual([
      {
        service: 'sonarr',
        values: { SONARR_URL: 'http://other-host:8989' },
        secrets: { SONARR_API_KEY: 'invented-typed-key' },
        removedSecrets: [],
      },
    ])
    await expect(canvas.getByRole('button', { name: 'Save' })).not.toHaveAttribute('aria-busy')
  },
}

export const ARefusedTestShowsTheRefusalAsAFailedResult: Story = {
  render: () => <SettingsModalHarness startsOpen />,
  beforeEach: () =>
    startTestHarness(() => ({
      status: 400,
      error: 'The address of Sonarr changed. Type the API key of Sonarr again, then save.',
      setting: 'SONARR_API_KEY',
    })),
  play: async ({ canvas, userEvent }) => {
    await findOpenDialog(canvas, 'Settings')
    const user = await getUser(userEvent)
    const sonarr = within(await canvas.findByRole('region', { name: 'Sonarr' }))

    await user.type(sonarr.getByRole('textbox', { name: 'Address' }), 'http://other-host:8989')
    await user.click(sonarr.getByRole('button', { name: 'Test Sonarr' }))

    await waitFor(() => expect(sonarr.getByRole('status')).toHaveTextContent('Failed. The address of Sonarr changed.'))
  },
}

let holdTest: () => void = () => {}

export const AChangedFieldDropsTheResultAndALateResultOfOlderValues: Story = {
  render: () => <SettingsModalHarness startsOpen />,
  beforeEach: () =>
    startTestHarness(async () => {
      await new Promise<void>((resolve) => (holdTest = resolve))
      return { status: 200, result: { service: 'sonarr', isPassed: true, message: 'Sonarr accepted the API key.' } }
    }),
  play: async ({ canvas, userEvent }) => {
    await findOpenDialog(canvas, 'Settings')
    const user = await getUser(userEvent)
    const sonarr = within(await canvas.findByRole('region', { name: 'Sonarr' }))

    await user.click(sonarr.getByRole('button', { name: 'Test Sonarr' }))
    await expect(sonarr.getByRole('status')).toHaveTextContent('Testing.')
    await user.type(sonarr.getByRole('textbox', { name: 'Address' }), 'http://other-host:8989')
    await expect(sonarr.getByRole('status')).toBeEmptyDOMElement()

    holdTest()
    await new Promise((resolve) => setTimeout(resolve, 50))
    await expect(sonarr.getByRole('status')).toBeEmptyDOMElement()
  },
}

export const AFieldOfAnotherGroupKeepsTheResult: Story = {
  render: () => <SettingsModalHarness startsOpen />,
  beforeEach: () =>
    startTestHarness(() => ({ status: 200, result: { service: 'sonarr', isPassed: true, message: 'Sonarr accepted the API key.' } })),
  play: async ({ canvas, userEvent }) => {
    await findOpenDialog(canvas, 'Settings')
    const user = await getUser(userEvent)
    const sonarr = within(await canvas.findByRole('region', { name: 'Sonarr' }))

    await user.click(sonarr.getByRole('button', { name: 'Test Sonarr' }))
    await waitFor(() => expect(sonarr.getByRole('status')).toHaveTextContent('Passed.'))
    await user.type(canvas.getByRole('textbox', { name: 'User name' }), 'owner')

    await expect(sonarr.getByRole('status')).toHaveTextContent('Passed.')
  },
}

const releaseTests: Record<string, () => void> = {}

export const TestAllSendsFiveRequestsAndEachResultShowsWhenItArrives: Story = {
  render: () => <SettingsModalHarness startsOpen />,
  beforeEach: () => {
    sentTests.length = 0
    return startTestHarness(async (request) => {
      const { service } = request as TestRequestBody
      sentTests.push(request as TestRequestBody)
      await new Promise<void>((resolve) => (releaseTests[service] = resolve))
      return {
        status: 200,
        result: { service: service as 'sonarr', isPassed: service !== 'jellyfin', message: `The ${service} test ended.` },
      }
    })
  },
  play: async ({ canvas, userEvent }) => {
    await findOpenDialog(canvas, 'Settings')
    const user = await getUser(userEvent)
    await canvas.findByRole('region', { name: 'Sonarr' })
    const statusOf = (title: string) => within(canvas.getByRole('region', { name: title })).getByRole('status')

    await user.click(canvas.getByRole('switch', { name: 'Send notifications' }))
    await user.click(canvas.getByRole('button', { name: 'Test all' }))

    await waitFor(() => expect(sentTests.map((request) => request.service).sort()).toEqual(['jackett', 'jellyfin', 'qbittorrent', 'radarr', 'sonarr']))
    await expect(statusOf('Radarr')).toHaveTextContent('Testing.')
    releaseTests.radarr!()
    await waitFor(() => expect(statusOf('Radarr')).toHaveTextContent('Passed. The radarr test ended.'))
    await expect(statusOf('Sonarr')).toHaveTextContent('Testing.')
    releaseTests.jellyfin!()
    await waitFor(() => expect(statusOf('Jellyfin')).toHaveTextContent('Failed. The jellyfin test ended.'))
    await expect(canvas.getByRole('button', { name: 'Test all' })).toHaveAttribute('aria-busy', 'true')
    for (const service of ['sonarr', 'qbittorrent', 'jackett']) releaseTests[service]!()
    await waitFor(() => expect(canvas.getByRole('button', { name: 'Test all' })).not.toHaveAttribute('aria-busy'))
    await expect(statusOf('Jackett and providers')).toHaveTextContent('Passed.')
    // The test of the notifications sends a message, so 'Test all' never starts it.
    await expect(statusOf('Notifications')).toBeEmptyDOMElement()
  },
}

export const ASaveShowsTheTestsOfTheChangedServicesAndAFailedTestKeepsTheSave: Story = {
  render: () => <SettingsModalHarness startsOpen />,
  beforeEach: () =>
    startTestHarness(undefined, () => ({
      status: 200,
      answer: SAVED_ANSWER,
      tests: [{ service: 'qbittorrent', isPassed: false, message: "qBittorrent rejected the login. Check QBIT_USERNAME and QBIT_PASSWORD in 'Settings'." }],
    })),
  play: async ({ canvas, userEvent }) => {
    await findOpenDialog(canvas, 'Settings')
    const user = await getUser(userEvent)
    const field = await canvas.findByRole('textbox', { name: 'User name' })

    await user.type(field, 'owner')
    await user.click(canvas.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(canvas.getByRole('status', { name: 'Save result' })).toHaveTextContent('Saved'))
    const qbittorrent = within(canvas.getByRole('region', { name: 'qBittorrent' }))
    await expect(qbittorrent.getByRole('status')).toHaveTextContent('Failed. qBittorrent rejected the login.')
    await expect(within(canvas.getByRole('region', { name: 'Sonarr' })).getByRole('status')).toBeEmptyDOMElement()
    await expect(canvas.queryByRole('alert')).toBeNull()
  },
}

let holdSave: () => void = () => {}

export const SaveShowsThatItIsBusyWhileTheTestsOfTheSaveRun: Story = {
  render: () => <SettingsModalHarness startsOpen />,
  beforeEach: () =>
    startTestHarness(undefined, async () => {
      await new Promise<void>((resolve) => (holdSave = resolve))
      return { status: 200, answer: SAVED_ANSWER, tests: [{ service: 'qbittorrent', isPassed: true, message: 'qBittorrent accepted the user name and the password.' }] }
    }),
  play: async ({ canvas, userEvent }) => {
    await findOpenDialog(canvas, 'Settings')
    const user = await getUser(userEvent)
    await user.type(await canvas.findByRole('textbox', { name: 'User name' }), 'owner')
    await user.click(canvas.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(canvas.getByRole('button', { name: 'Save' })).toHaveAttribute('aria-busy', 'true'))
    holdSave()
    await waitFor(() => expect(canvas.getByRole('button', { name: 'Save' })).not.toHaveAttribute('aria-busy'))
    await expect(within(canvas.getByRole('region', { name: 'qBittorrent' })).getByRole('status')).toHaveTextContent('Passed.')
  },
}

export const ATestResultOfAnEditDuringTheSaveIsDropped: Story = {
  render: () => <SettingsModalHarness startsOpen />,
  beforeEach: () =>
    startTestHarness(undefined, async () => {
      await new Promise<void>((resolve) => (holdSave = resolve))
      return { status: 200, answer: SAVED_ANSWER, tests: [{ service: 'qbittorrent', isPassed: true, message: 'qBittorrent accepted the user name and the password.' }] }
    }),
  play: async ({ canvas, userEvent }) => {
    await findOpenDialog(canvas, 'Settings')
    const user = await getUser(userEvent)
    const field = await canvas.findByRole('textbox', { name: 'User name' })
    await user.type(field, 'owner')
    await user.click(canvas.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(canvas.getByRole('button', { name: 'Save' })).toHaveAttribute('aria-busy', 'true'))

    await user.type(field, 'x')
    holdSave()

    await waitFor(() => expect(canvas.getByRole('button', { name: 'Save' })).not.toHaveAttribute('aria-busy'))
    await expect(within(canvas.getByRole('region', { name: 'qBittorrent' })).getByRole('status')).toBeEmptyDOMElement()
  },
}

const getNotifications = (canvas: { getByRole: (role: 'region', options: { name: string }) => HTMLElement }) =>
  within(canvas.getByRole('region', { name: 'Notifications' }))

export const NotificationsAreOffAndOnlyTheMainSwitchShows: Story = {
  play: async ({ canvas }) => {
    const group = getNotifications(canvas)

    await expect(group.getAllByRole('switch')).toHaveLength(1)
    await expect(group.getByRole('switch', { name: 'Send notifications' })).not.toBeChecked()
    await expect(group.queryByRole('textbox')).toBeNull()
    await expect(group.queryByRole('button')).toBeNull()
  },
}

export const TheSwitchesOfNewCandidatesAndStalledSeriesAreOff: Story = {
  args: { edits: { TELEGRAM_ENABLED: 'true' } },
  play: async ({ canvas, userEvent, args }) => {
    await findOpenDialog(canvas, 'Settings')
    const user = await getUser(userEvent)
    const group = getNotifications(canvas)
    const kind = group.getByRole('switch', { name: 'New candidates' })

    await expect(kind).not.toBeChecked()
    const switches = group.getAllByRole('switch')
    await user.click(kind)
    await expect(args.onEdit).toHaveBeenLastCalledWith('NOTIFY_NEW_CANDIDATES', 'true')
    const stalled = group.getByRole('switch', { name: 'Stalled series' })
    await expect(stalled).not.toBeChecked()
    await expect(group.getAllByRole('switch').indexOf(stalled)).toBe(switches.indexOf(kind) + 1)
    await user.click(stalled)
    await expect(args.onEdit).toHaveBeenLastCalledWith('NOTIFY_STALLED_SERIES', 'true')
  },
}

export const NotificationsAreOnWithTheTokenTheChatIdAndTheAddressOfTheBrowser: Story = {
  args: { answer: NOTIFICATIONS_ON },
  play: async ({ canvas }) => {
    await findOpenDialog(canvas, 'Settings')
    const group = getNotifications(canvas)

    await expect(group.getByRole('switch', { name: 'Send notifications' })).toBeChecked()
    await expect(group.getByLabelText('Bot token')).toHaveAttribute('placeholder', 'Saved. Type a new value to replace it.')
    await expect(group.getByLabelText('Bot token')).toHaveValue('')
    await expect(group.getByRole('textbox', { name: 'Chat id' })).toHaveValue('-1001234567890')
    await expect(group.getByRole('textbox', { name: 'Address of this page' })).toHaveAttribute('placeholder', 'http://ongoarr.example.test')
    await expect(group.getByRole('button', { name: 'Remove' })).toBeVisible()
  },
}

export const ASwitchReportsTheOtherValueAndGoesBackToTheFallback: Story = {
  args: { edits: { TELEGRAM_ENABLED: 'true' } },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const group = getNotifications(canvas)

    await user.click(group.getByRole('switch', { name: 'Failed jobs' }))
    await expect(args.onEdit).toHaveBeenLastCalledWith('NOTIFY_FAILED_JOBS', 'true')
    await user.click(group.getByRole('switch', { name: 'New content' }))
    await expect(args.onEdit).toHaveBeenLastCalledWith('NOTIFY_NEW_CONTENT', 'false')
  },
}

export const AStoredSwitchGoesBackToTheFallbackWithAnEmptyText: Story = {
  args: {
    edits: { TELEGRAM_ENABLED: 'true' },
    answer: { ...ANSWER, values: { ...ANSWER.values, NOTIFY_NEW_CONTENT: { value: 'false', saved: 'false', fallback: 'true' } } },
  },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const switchOfKind = getNotifications(canvas).getByRole('switch', { name: 'New content' })

    await expect(switchOfKind).not.toBeChecked()
    await user.click(switchOfKind)

    await expect(args.onEdit).toHaveBeenCalledWith('NOTIFY_NEW_CONTENT', '')
  },
}

export const ARefusedSaveOfNotificationsShowsItsMessageAtTheToken: Story = {
  args: {
    edits: { TELEGRAM_ENABLED: 'true' },
    hasChanges: true,
    failure: {
      number: 1,
      setting: 'TELEGRAM_BOT_TOKEN',
      errorText: 'Notifications are on, but the bot token is empty. Type the token, or turn notifications off.',
    },
  },
  play: async ({ canvas }) => {
    const field = getNotifications(canvas).getByLabelText('Bot token')

    await waitFor(() => expect(field).toHaveFocus())
    await expect(field).toHaveAttribute('aria-invalid', 'true')
    await expect(field).toHaveAccessibleDescription(/Notifications are on, but the bot token is empty/)
    await expect(canvas.getByRole('button', { name: 'Save' })).toBeEnabled()
    await expect(canvas.queryByRole('alert')).toBeNull()
  },
}

export const ALastErrorShowsWithItsTime: Story = {
  args: {
    answer: {
      ...NOTIFICATIONS_ON,
      lastNotificationError: { text: 'Telegram refused the message: Forbidden: bot was blocked by the user. Check the bot token and the chat id.', at: '2026-10-13T08:00:00+00:00' },
    },
  },
  play: async ({ canvas }) => {
    const group = getNotifications(canvas)
    const error = group.getByText(/Last sending error/)

    await expect(error).toHaveTextContent('Telegram refused the message: Forbidden: bot was blocked by the user.')
    await expect(error.querySelector('time')).toHaveAttribute('datetime', '2026-10-13T08:00:00+00:00')
    await expect(canvas.queryAllByText(/Last sending error/)).toHaveLength(1)
  },
}

type NotificationsTestBody = { values: Record<string, string>; secrets: Record<string, string>; removedSecrets: string[] }

const sentNotificationTests: NotificationsTestBody[] = []

export const TheTestOfTheNotificationsSendsTheFieldsAndShowsItsResult: Story = {
  render: () => <SettingsModalHarness startsOpen />,
  beforeEach: () => {
    sentNotificationTests.length = 0
    const restoreFetch = stubSettingsApi(
      ANSWER,
      () => ({ status: 200, answer: ANSWER }),
      OPTIONS,
      undefined,
      undefined,
      (request) => {
        sentNotificationTests.push(request as NotificationsTestBody)
        return { status: 200, result: { service: 'notifications', isPassed: true, message: 'Telegram accepted the test message. Look for it in the chat.' } }
      },
    )
    return () => {
      restoreFetch()
    }
  },
  play: async ({ canvas, userEvent }) => {
    await findOpenDialog(canvas, 'Settings')
    const user = await getUser(userEvent)
    const group = within(await canvas.findByRole('region', { name: 'Notifications' }))

    await user.click(group.getByRole('switch', { name: 'Send notifications' }))
    await user.type(group.getByLabelText('Bot token'), '123456:invented-bot-token')
    await user.type(group.getByRole('textbox', { name: 'Chat id' }), '-1001234567890')
    await user.click(group.getByRole('button', { name: 'Test Notifications' }))

    await waitFor(() => expect(group.getByRole('status')).toHaveTextContent('Passed. Telegram accepted the test message.'))
    await expect(sentNotificationTests).toEqual([
      { values: { TELEGRAM_ENABLED: 'true', TELEGRAM_CHAT_ID: '-1001234567890' }, secrets: { TELEGRAM_BOT_TOKEN: '123456:invented-bot-token' }, removedSecrets: [] },
    ])
  },
}

export const NotificationsOnANarrowPhone: Story = {
  globals: { viewport: { value: 'width320', isRotated: false } },
  args: {
    answer: {
      ...NOTIFICATIONS_ON,
      lastNotificationError: { text: 'Telegram cannot be reached (connection refused). Check the network of the server.', at: '2026-10-13T08:00:00+00:00' },
    },
  },
  play: async ({ canvas }) => {
    await findOpenDialog(canvas, 'Settings')
    const group = getNotifications(canvas)

    await expect(group.getByRole('switch', { name: 'Send notifications' })).toBeVisible()
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(document.documentElement.clientWidth)
  },
}

const getOpener = (canvas: StoryCanvas) => canvas.getByRole('button', { name: 'Open Settings' })

const CLOSE_QUESTION = 'Close without saving?'

/** Opens 'Settings' with the opener, and returns the dialog when its values have arrived. */
async function openSettings(canvas: StoryCanvas, user: Awaited<ReturnType<typeof getUser>>) {
  await user.click(getOpener(canvas))
  const modal = await findOpenDialog(canvas, 'Settings')
  await within(modal).findByRole('textbox', { name: 'User name' })
  return modal
}

/** Runs the callback at the moment when the exit of the dialog starts. */
function onExitStart(dialog: HTMLElement, callback: () => void) {
  const observer = new MutationObserver(() => {
    if (!dialog.hasAttribute('data-closing')) return
    observer.disconnect()
    callback()
  })
  observer.observe(dialog, { attributes: true, attributeFilter: ['data-closing'] })
}

function stubTheService() {
  const restoreFetch = stubSettingsApi(ANSWER, () => ({ status: 200, answer: ANSWER }), OPTIONS)
  return () => restoreFetch()
}

export const TheGearOpensItOverThePageAndTheCloseButtonClosesItAtOnce: Story = {
  render: () => <SettingsModalHarness />,
  beforeEach: stubTheService,
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await expect(canvas.queryByRole('dialog')).toBeNull()

    const modal = await openSettings(canvas, user)
    await user.click(within(modal).getByRole('button', { name: 'Close' }))

    await expectClosedWithFocusOn(canvas, getOpener(canvas))
    await expect(canvas.queryByRole('alertdialog')).toBeNull()
  },
}

export const EscapeClosesItAtOnceWithoutChanges: Story = {
  render: () => <SettingsModalHarness />,
  beforeEach: stubTheService,
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await openSettings(canvas, user)

    await user.keyboard('{Escape}')

    await expectClosedWithFocusOn(canvas, getOpener(canvas))
    await expect(canvas.queryByRole('alertdialog')).toBeNull()
  },
}

export const ABackdropClickClosesItAtOnceWithoutChanges: Story = {
  render: () => <SettingsModalHarness />,
  beforeEach: stubTheService,
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const modal = await openSettings(canvas, user)

    await clickBackdrop(modal, getOpener(canvas), userEvent)

    await expectClosedWithFocusOn(canvas, getOpener(canvas))
    await expect(canvas.queryByRole('alertdialog')).toBeNull()
  },
}

export const EveryWayToCloseAsksWhileTheFormHasChangesAndKeepEditingKeepsTheForm: Story = {
  render: () => <SettingsModalHarness />,
  beforeEach: stubTheService,
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const modal = await openSettings(canvas, user)
    const field = within(modal).getByRole('textbox', { name: 'User name' })
    await user.type(field, 'owner')
    const keepEditing = async () => {
      const question = await findOpenDialog(canvas, CLOSE_QUESTION, 'alertdialog')
      await expect(within(question).getByRole('button', { name: 'Keep editing' })).toHaveFocus()
      await user.click(within(question).getByRole('button', { name: 'Keep editing' }))
      await waitFor(() => expect(canvas.queryByRole('alertdialog')).toBeNull())
      await expect(modal).toBeVisible()
      await expect(field).toHaveValue('owner')
    }

    await user.click(within(modal).getByRole('button', { name: 'Close' }))
    await keepEditing()
    await expect(within(modal).getByRole('button', { name: 'Close' })).toHaveFocus()

    field.focus()
    await user.keyboard('{Escape}')
    await keepEditing()
    await expect(field).toHaveFocus()

    await clickBackdrop(modal, getOpener(canvas), userEvent)
    await keepEditing()
  },
}

export const EscapeOnTheQuestionKeepsEditing: Story = {
  render: () => <SettingsModalHarness />,
  beforeEach: stubTheService,
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const modal = await openSettings(canvas, user)
    const field = within(modal).getByRole('textbox', { name: 'User name' })
    await user.type(field, 'owner')
    await user.keyboard('{Escape}')
    await findOpenDialog(canvas, CLOSE_QUESTION, 'alertdialog')

    await user.keyboard('{Escape}')

    await waitFor(() => expect(canvas.queryByRole('alertdialog')).toBeNull())
    await expect(modal).toBeVisible()
    await expect(field).toHaveValue('owner')
    await expect(field).toHaveFocus()
  },
}

export const CloseOnTheQuestionClosesAndTheFocusGoesBackToTheOpener: Story = {
  render: () => <SettingsModalHarness />,
  beforeEach: stubTheService,
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const modal = await openSettings(canvas, user)
    await user.type(within(modal).getByRole('textbox', { name: 'User name' }), 'owner')
    await user.click(within(modal).getByRole('button', { name: 'Close' }))

    await user.click(within(await findOpenDialog(canvas, CLOSE_QUESTION, 'alertdialog')).getByRole('button', { name: 'Close' }))

    await expectClosedWithFocusOn(canvas, getOpener(canvas))
  },
}

export const TheFormAndTheTypedSecretStayWhileTheExitRunsAndAreGoneWhenItOpensAgain: Story = {
  render: () => <SettingsModalHarness />,
  beforeEach: stubTheService,
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const modal = await openSettings(canvas, user)
    const field = within(modal).getByRole('textbox', { name: 'User name' })
    const secret = within(modal).getByLabelText('API key', { selector: '#setting-SONARR_API_KEY' })
    await user.type(field, 'owner')
    await user.type(secret, 'invented-new-key')
    const during: string[] = []
    onExitStart(modal, () => during.push((field as HTMLInputElement).value, (secret as HTMLInputElement).value))

    await user.keyboard('{Escape}')
    await user.click(within(await findOpenDialog(canvas, CLOSE_QUESTION, 'alertdialog')).getByRole('button', { name: 'Close' }))
    await expectClosedWithFocusOn(canvas, getOpener(canvas))

    await expect(during).toEqual(['owner', 'invented-new-key'])
    const reopened = await openSettings(canvas, user)
    await expect(within(reopened).getByRole('textbox', { name: 'User name' })).toHaveValue('')
    await expect(within(reopened).getByLabelText('API key', { selector: '#setting-SONARR_API_KEY' })).toHaveValue('')
    await expect(within(reopened).getByRole('button', { name: 'Save' })).toHaveAttribute('aria-disabled', 'true')
    await user.keyboard('{Escape}')
    await expectClosedWithFocusOn(canvas, getOpener(canvas))
  },
}

export const OpeningAgainBeforeTheExitEndsShowsACleanForm: Story = {
  render: () => <SettingsModalHarness />,
  beforeEach: stubTheService,
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const modal = await openSettings(canvas, user)
    const field = within(modal).getByRole('textbox', { name: 'User name' })
    await user.type(field, 'owner')
    // The script click reaches the opener behind the dialog, which a real pointer cannot reach.
    onExitStart(modal, () => getOpener(canvas).click())

    await user.keyboard('{Escape}')
    await user.click(within(await findOpenDialog(canvas, CLOSE_QUESTION, 'alertdialog')).getByRole('button', { name: 'Close' }))

    await waitFor(() => expect(field).toHaveValue(''))
    await waitFor(() => expect(modal).not.toHaveAttribute('data-closing'))
    await expect(modal.open).toBe(true)
    await expect(within(modal).getByRole('button', { name: 'Save' })).toHaveAttribute('aria-disabled', 'true')
  },
}

export const AClosingByTheBrowserNeverAsksAndLeavesACleanForm: Story = {
  render: () => <SettingsModalHarness />,
  beforeEach: stubTheService,
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const modal = await openSettings(canvas, user)
    await user.type(within(modal).getByRole('textbox', { name: 'User name' }), 'owner')

    // A back gesture of the browser closes the dialog without a cancel event that the page could refuse.
    modal.close()

    await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull())
    await expect(canvas.queryByRole('alertdialog')).toBeNull()
    const reopened = await openSettings(canvas, user)
    await expect(within(reopened).getByRole('textbox', { name: 'User name' })).toHaveValue('')
  },
}

export const TheBrowserAsksBeforeAReloadOnlyWhileTheFormHasChanges: Story = {
  render: () => <SettingsModalHarness startsOpen />,
  beforeEach: stubTheService,
  play: async ({ canvas, userEvent }) => {
    await findOpenDialog(canvas, 'Settings')
    const user = await getUser(userEvent)
    const field = await canvas.findByRole('textbox', { name: 'User name' })
    const askBrowser = () => {
      const event = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(event)
      return event.defaultPrevented
    }
    await expect(askBrowser()).toBe(false)

    await user.type(field, 'owner')
    await waitFor(() => expect(askBrowser()).toBe(true))

    await user.clear(field)
    await waitFor(() => expect(askBrowser()).toBe(false))
  },
}

const savedSpy = fn()
let answerTheSave: (reply: SaveReply) => void = () => {}

function stubASlowSave() {
  savedSpy.mockClear()
  return stubSettingsApi(ANSWER, () => new Promise((resolve) => (answerTheSave = resolve)), OPTIONS)
}

async function startASaveAndClose(canvas: StoryCanvas, user: Awaited<ReturnType<typeof getUser>>) {
  const modal = await openSettings(canvas, user)
  await user.type(within(modal).getByRole('textbox', { name: 'User name' }), 'owner')
  await user.click(within(modal).getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(within(modal).getByRole('button', { name: 'Save' })).toHaveAttribute('aria-busy', 'true'))
  await user.keyboard('{Escape}')
  await user.click(within(await findOpenDialog(canvas, CLOSE_QUESTION, 'alertdialog')).getByRole('button', { name: 'Close' }))
  await expectClosedWithFocusOn(canvas, getOpener(canvas))
}

export const ASaveThatRunsWhileTheModalClosesStillDeliversItsAnswer: Story = {
  render: () => <SettingsModalHarness onSaved={savedSpy} />,
  beforeEach: stubASlowSave,
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await startASaveAndClose(canvas, user)
    await expect(savedSpy).not.toHaveBeenCalled()

    answerTheSave({ status: 200, answer: SAVED_ANSWER })

    await waitFor(() => expect(savedSpy).toHaveBeenCalledTimes(1))
    const reopened = await openSettings(canvas, user)
    await expect(within(reopened).getByRole('status', { name: 'Save result' })).toBeEmptyDOMElement()
  },
}

export const ARefusalThatArrivesAfterTheCloseShowsNowhereLater: Story = {
  render: () => <SettingsModalHarness onSaved={savedSpy} />,
  beforeEach: stubASlowSave,
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await startASaveAndClose(canvas, user)

    answerTheSave({
      status: 400,
      error: 'SONARR_URL must be an address that starts with http:// or https://, but it is "sonarr:8989".',
      setting: 'SONARR_URL',
    })
    await new Promise((resolve) => setTimeout(resolve, 100))

    await expect(savedSpy).not.toHaveBeenCalled()
    const reopened = await openSettings(canvas, user)
    await expect(within(reopened).queryByRole('alert')).toBeNull()
    await expect(within(reopened).getByRole('textbox', { name: 'User name' })).toHaveValue('')
    await expect(within(reopened).getAllByRole('textbox', { name: 'Address' })[0]).not.toHaveAttribute('aria-invalid')
    await expect(within(reopened).getByRole('button', { name: 'Save' })).not.toHaveAttribute('aria-busy')
  },
}

export const TheFootStaysInViewWhileTheBodyScrolls: Story = {
  play: async ({ canvas }) => {
    const modal = await findOpenDialog(canvas, 'Settings')
    const body = modal.querySelector<HTMLElement>('.settings-modal-body')!
    const foot = modal.querySelector<HTMLElement>('.settings-modal-foot')!
    await expect(body.scrollHeight).toBeGreaterThan(body.clientHeight)
    const footTop = foot.getBoundingClientRect().top

    body.scrollTop = body.scrollHeight

    await expect(body.scrollTop).toBeGreaterThan(0)
    await expect(foot.getBoundingClientRect().top).toBe(footTop)
    await expect(foot.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight)
    // The foot has the general error, 'Saved', 'Test all' and 'Save', and the body has none of them.
    await expect(within(foot).getByRole('button', { name: 'Save' })).toBeVisible()
    await expect(within(foot).getByRole('button', { name: 'Test all' })).toBeVisible()
    await expect(within(body).queryByRole('button', { name: 'Save' })).toBeNull()
  },
}

export const ARefusedFieldFarDownScrollsIntoViewAndGetsTheFocus: Story = {
  args: {
    edits: { CHECK_INTERVAL_MINUTES: 'often' },
    hasChanges: true,
    failure: { number: 1, setting: 'CHECK_INTERVAL_MINUTES', errorText: 'CHECK_INTERVAL_MINUTES must be a positive whole number of minutes, but it is "often".' },
  },
  play: async ({ canvas }) => {
    const modal = await findOpenDialog(canvas, 'Settings')
    const body = modal.querySelector<HTMLElement>('.settings-modal-body')!
    const field = canvas.getByRole('textbox', { name: 'Check interval in minutes' })

    await waitFor(() => expect(field).toHaveFocus())

    await expect(body.scrollTop).toBeGreaterThan(0)
    const box = field.getBoundingClientRect()
    const area = body.getBoundingClientRect()
    await expect(box.top).toBeGreaterThanOrEqual(area.top)
    await expect(box.bottom).toBeLessThanOrEqual(area.bottom)
    await expect(field).toHaveAccessibleDescription(/must be a positive whole number/)
  },
}

export const OnALowWindow: Story = {
  globals: { viewport: { value: 'height350', isRotated: false } },
  args: {
    edits: { QBIT_USERNAME: 'owner' },
    hasChanges: true,
    failure: { number: 1, setting: null, errorText: 'The service did not answer. Check that Ongoarr is running, then try again.' },
  },
  play: async ({ canvas }) => {
    const modal = await findOpenDialog(canvas, 'Settings')
    const box = modal.getBoundingClientRect()
    const body = modal.querySelector<HTMLElement>('.settings-modal-body')!
    await expect(box.top).toBeGreaterThanOrEqual(0)
    await expect(box.bottom).toBeLessThanOrEqual(window.innerHeight)
    await expect(body.scrollHeight).toBeGreaterThan(body.clientHeight)
    await expect(body.clientHeight).toBeGreaterThan(0)
    // The head, the general error and the buttons stay in view.
    await expect(within(modal).getByRole('button', { name: 'Close' }).getBoundingClientRect().top).toBeGreaterThanOrEqual(box.top)
    await expect(canvas.getByRole('alert').getBoundingClientRect().bottom).toBeLessThanOrEqual(box.bottom)
    await expect(canvas.getByRole('button', { name: 'Save' }).getBoundingClientRect().bottom).toBeLessThanOrEqual(box.bottom)
  },
}

const LONG_VALUE = `http://${'a-very-long-host-name.'.repeat(6)}example.test:8989/a/long/path/that/has/no/spaces`

/** Every kind of row, with an invalid field, a running test, a failed test with a long text and a long value. */
const EVERY_ROW_ARGS: Story['args'] = {
  answer: {
    ...NOTIFICATIONS_ON,
    values: {
      ...NOTIFICATIONS_ON.values,
      SONARR_URL: { value: LONG_VALUE, saved: LONG_VALUE, fallback: 'http://sonarr:8989' },
      RADARR_URL: { value: 'http://radarr:7878', saved: 'http://radarr:7878', fallback: 'http://radarr:7878' },
    },
    secrets: {
      ...NOTIFICATIONS_ON.secrets,
      SONARR_API_KEY: { isSet: true, isSaved: true },
      RADARR_API_KEY: { isSet: true, isSaved: false },
      JELLYFIN_API_KEY: { isSet: false, isSaved: false },
    },
    readOnly: { ...ANSWER.readOnly, ALLOWED_HOSTS: 'ongoarr.example.com,192.168.1.20,[::1],another-long-host-name.example.com' },
  },
  options: { ...RADARR_OPTIONS, sonarr: { errorText: 'Sonarr did not answer. Check the address of Sonarr, then try again.' } },
  edits: { QBIT_USERNAME: ' ' },
  hasChanges: true,
  failure: { number: 1, setting: 'QBIT_USERNAME', errorText: 'QBIT_USERNAME must have a text. Type the user name of qBittorrent.' },
  tests: {
    sonarr: { kind: 'running' },
    radarr: { kind: 'done', isPassed: false, message: LONG_REASON },
  },
}

async function expectEveryControlOfSettingsToShareOneColumn(canvas: StoryCanvas, isLabelBesideControl: boolean) {
  const modal = await findOpenDialog(canvas, 'Settings')
  const rows = [...modal.querySelectorAll('.settings-row')]
  await expect(rows.length).toBeGreaterThan(20)
  const lines = rows.map((row) => ({
    label: row.querySelector('dt')!.getBoundingClientRect(),
    line: row.querySelector('dd')!.firstElementChild!.getBoundingClientRect(),
    name: row.querySelector('dd')!.getAttribute('data-setting'),
  }))
  await expect(new Set(lines.map(({ line }) => line.left)).size).toBe(1)
  await expect(new Set(lines.map(({ line }) => line.right)).size).toBe(1)
  for (const { line, label, name } of lines) {
    // A long value can wrap onto a second line. Every other first line is exactly 40 px high.
    if (name !== 'ALLOWED_HOSTS') await expect([name, line.height]).toEqual([name, 40])
    if (isLabelBesideControl) await expect(Math.abs(label.top + label.height / 2 - (line.top + 20))).toBeLessThanOrEqual(0.5)
    else await expect(label.bottom).toBeLessThanOrEqual(line.top)
  }
  // Text fields, selects and secret fields have the same box. The border color differs only for the invalid field.
  const frames = [...modal.querySelectorAll('input.text-field, select, .secret-field')].map((element) => getComputedStyle(element))
  await expect(new Set(frames.map((style) => [style.borderTopWidth, style.borderTopLeftRadius, style.paddingLeft, style.height, style.fontSize].join(' '))).size).toBe(1)
  // The buttons beside the group titles look like the buttons of the foot.
  const test = getComputedStyle(canvas.getByRole('button', { name: 'Test Sonarr' }))
  const testAll = getComputedStyle(canvas.getByRole('button', { name: 'Test all' }))
  await expect([test.fontSize, test.borderTopLeftRadius, test.borderTopWidth]).toEqual([testAll.fontSize, testAll.borderTopLeftRadius, testAll.borderTopWidth])
  await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
  await expect(modal.querySelector('form')!.scrollWidth).toBeLessThanOrEqual(modal.querySelector('form')!.clientWidth)
}

export const EveryControlStartsAtTheSameEdgeAt1280Px: Story = {
  args: EVERY_ROW_ARGS,
  globals: { viewport: { value: 'width1280', isRotated: false } },
  play: ({ canvas }) => expectEveryControlOfSettingsToShareOneColumn(canvas, true),
}

export const EveryControlStartsAtTheSameEdgeAt768Px: Story = {
  args: EVERY_ROW_ARGS,
  globals: { viewport: { value: 'width768', isRotated: false } },
  play: ({ canvas }) => expectEveryControlOfSettingsToShareOneColumn(canvas, true),
}

export const EveryControlStartsAtTheSameEdgeAt375Px: Story = {
  args: EVERY_ROW_ARGS,
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: ({ canvas }) => expectEveryControlOfSettingsToShareOneColumn(canvas, false),
}

export const TheInstallRowOpensTheStepsAboveSettingsAndGivesTheFocusBack: Story = {
  args: { install: IPHONE_VISIT },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await findOpenDialog(canvas, 'Settings')
    const install = canvas.getByRole('button', { name: 'Install as app' })
    await expect(canvas.getByText('Shows how to add Ongoarr to the home screen of this device.')).toBeVisible()
    await expect(install.getBoundingClientRect().height).toBeGreaterThanOrEqual(40)

    await user.click(install)

    const steps = within(await findOpenDialog(canvas, 'Install as app'))
    await expect(steps.getAllByRole('listitem')).toHaveLength(3)

    await user.keyboard('{Escape}')

    // Settings stays open under the steps, and the focus goes back to the row.
    await waitFor(() => expect(canvas.queryByRole('dialog', { name: 'Install as app' })).toBeNull())
    await waitFor(() => expect(install).toHaveFocus())
    await expect(args.onRequestClose).not.toHaveBeenCalled()
  },
}

export const NoInstallRowInTheInstalledApp: Story = {
  play: async ({ canvas }) => {
    await findOpenDialog(canvas, 'Settings')
    await expect(canvas.queryByRole('button', { name: 'Install as app' })).toBeNull()
    await expect(canvas.queryByText(/home screen of this device/)).toBeNull()
  },
}

export const TheInstallRowFitsOnTheNarrowestPhone: Story = {
  args: { install: IPHONE_VISIT },
  globals: { viewport: { value: 'width320', isRotated: false } },
  play: async ({ canvas }) => {
    const dialog = await findOpenDialog(canvas, 'Settings')
    const install = canvas.getByRole('button', { name: 'Install as app' })
    const hint = canvas.getByText('Shows how to add Ongoarr to the home screen of this device.')
    install.scrollIntoView()
    await expect(install.getBoundingClientRect().height).toBeGreaterThanOrEqual(40)
    await expect(hint.getBoundingClientRect().right).toBeLessThanOrEqual(dialog.getBoundingClientRect().right)
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
  },
}

const NEWER_RELEASE = { version: '9.8.8', url: 'https://example.test/ongoarr/releases/tag/v9.8.8' }
const UPDATE_COMMAND = 'docker compose pull && docker compose up -d'

export const ANewerReleaseShowsItsNotesAndTheUpdateCommand: Story = {
  args: { newerRelease: NEWER_RELEASE },
  play: async ({ canvas }) => {
    const modal = within(await findOpenDialog(canvas, 'Settings'))
    const link = modal.getByRole('link', { name: 'Release notes' })

    await expect(modal.getByText(/Ongoarr 9\.8\.7/)).toBeVisible()
    await expect(modal.getByText(/Version 9\.8\.8 is available\./)).toBeVisible()
    await expect(link).toHaveAttribute('href', NEWER_RELEASE.url)
    await expect(link).toHaveAttribute('target', '_blank')
    await expect(link).toHaveAttribute('rel', 'noreferrer')
    await expect(modal.getByText(UPDATE_COMMAND)).toBeVisible()
  },
}

export const APatchReleaseShowsNoImageTagSentence: Story = {
  args: { newerRelease: NEWER_RELEASE },
  play: async ({ canvas }) => {
    const modal = within(await findOpenDialog(canvas, 'Settings'))

    await expect(modal.getByText(/Version 9\.8\.8 is available\./)).toBeVisible()
    await expect(modal.queryByText(/Change the image tag/)).toBeNull()
  },
}

export const AMinorReleaseAsksForANewImageTagBeforeTheCommand: Story = {
  args: { newerRelease: { ...NEWER_RELEASE, version: '9.9.0' } },
  play: async ({ canvas }) => {
    const modal = within(await findOpenDialog(canvas, 'Settings'))
    const sentence = modal.getByText('Change the image tag in compose.yml to 9.9 first.')
    const command = modal.getByText(UPDATE_COMMAND)

    await expect(sentence).toBeVisible()
    await expect(sentence.compareDocumentPosition(command) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  },
}

export const WithoutANewerReleaseSettingsShowsNoUpdateNotice: Story = {
  play: async ({ canvas }) => {
    const modal = within(await findOpenDialog(canvas, 'Settings'))

    await expect(modal.queryByText(/is available\./)).toBeNull()
    await expect(modal.queryByRole('link', { name: 'Release notes' })).toBeNull()
  },
}

export const CopyingTheUpdateCommandTellsTheResult: Story = {
  args: { newerRelease: NEWER_RELEASE },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const modal = within(await findOpenDialog(canvas, 'Settings'))

    await user.click(modal.getByRole('button', { name: 'Copy the update command' }))

    await waitFor(() => expect(modal.getByText(/^(Copied\.|The browser refused to copy\.)/)).toBeVisible())
  },
}

export const TheUpdateCheckHasASwitchWithAHelpSentence: Story = {
  args: { answer: { ...ANSWER, values: { ...ANSWER.values, CHECK_FOR_UPDATES: { value: 'true', saved: null, fallback: 'true' } } } },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const modal = within(await findOpenDialog(canvas, 'Settings'))
    const updateSwitch = modal.getByRole('switch', { name: 'Check for updates' })

    await expect(updateSwitch).toBeChecked()
    await expect(modal.getByText('Asks GitHub one time per day whether a newer version of Ongoarr exists.')).toBeVisible()
    await user.click(updateSwitch)
    await expect(args.onEdit).toHaveBeenLastCalledWith('CHECK_FOR_UPDATES', 'false')
  },
}
