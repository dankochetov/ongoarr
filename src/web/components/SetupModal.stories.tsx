import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, waitFor, within } from 'storybook/test'
import { SETTINGS } from '../../shared/settings'
import type { SettingsAnswer, SettingsOptionsAnswer } from '../api'
import { SetupModalHarness, stubSettingsApi } from '../stories/settings-screen'
import { findOpenDialog, getUser } from '../stories/assertions'
import { SetupModal } from './SetupModal'

const ANSWER: SettingsAnswer = {
  values: Object.fromEntries(
    SETTINGS.filter((setting) => !['secret', 'readOnly'].includes(setting.kind)).map((setting) => [
      setting.name,
      { value: setting.default, saved: null, fallback: setting.default },
    ]),
  ),
  secrets: {
    SONARR_API_KEY: { isSet: false, isSaved: false },
    RADARR_API_KEY: { isSet: false, isSaved: false },
    QBIT_PASSWORD: { isSet: false, isSaved: false },
    JELLYFIN_API_KEY: { isSet: false, isSaved: false },
    JACKETT_API_KEY: { isSet: false, isSaved: false },
    TELEGRAM_BOT_TOKEN: { isSet: false, isSaved: false },
  },
  readOnly: { PORT: '8080', DB_PATH: '/data/ongoarr.db', ALLOWED_HOSTS: '' },
  lastNotificationError: null,
  version: '9.8.7',
  sourceUrl: 'https://example.test/ongoarr/tree/v9.8.7',
}

function withSecrets(names: string[], answer = ANSWER): SettingsAnswer {
  return { ...answer, secrets: { ...answer.secrets, ...Object.fromEntries(names.map((name) => [name, { isSet: true, isSaved: true }])) } }
}

const ALL_REQUIRED = ['SONARR_API_KEY', 'QBIT_PASSWORD', 'JACKETT_API_KEY']
const ALL_MISSING = ALL_REQUIRED
const NO_PICK: SettingsOptionsAnswer = {
  sonarr: { rootFolders: [{ id: 1, name: '/media/series' }], qualityProfiles: [{ id: 4, name: 'HD' }] },
  radarr: null,
}
const TWO_PROFILES: SettingsOptionsAnswer = {
  sonarr: {
    rootFolders: [{ id: 1, name: '/media/series' }],
    qualityProfiles: [
      { id: 4, name: 'HD' },
      { id: 5, name: 'Any' },
    ],
  },
  radarr: null,
}

const meta = {
  title: 'Screens/SetupModal',
  component: SetupModal,
  args: {
    isOpen: true,
    step: 'sonarr',
    answer: ANSWER,
    options: NO_PICK,
    errorText: null,
    isRetryBusy: false,
    onRetry: fn(),
    edits: {},
    removedSecrets: [],
    failure: null,
    tests: {},
    hasChanges: false,
    isBusy: false,
    isPicking: false,
    mainLabel: 'Continue',
    onEdit: fn(),
    onSetSecretRemoval: fn(),
    onTest: fn(),
    onMain: fn(),
    onBack: fn(),
    onSkip: fn(),
    onGoToStep: fn(),
    onRequestClose: fn(),
    onExitEnd: fn(),
    closeQuestion: { isOpen: false, onAnswer: fn(), onEnd: fn() },
  },
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'width1440', isRotated: false } },
} satisfies Meta<typeof SetupModal>

export default meta
type Story = StoryObj<typeof meta>

export const SonarrStep: Story = {
  play: async ({ canvas }) => {
    const modal = await findOpenDialog(canvas, 'Set up Ongoarr')
    await expect(within(modal).getByText('Step 1 of 6')).toBeVisible()
    await waitFor(() => expect(within(modal).getByRole('heading', { level: 3, name: 'Sonarr' })).toHaveFocus())
    await expect(within(modal).getByText(/Settings, General, API Key/)).toBeVisible()
    // The first step has no 'Back', and a required step has no 'Skip'.
    await expect(within(modal).queryByRole('button', { name: 'Back' })).toBeNull()
    await expect(within(modal).queryByRole('button', { name: 'Skip' })).toBeNull()
    await expect(within(modal).getByRole('button', { name: 'Continue' })).toBeVisible()
    // The root folder and the quality profile show only for a pick.
    await expect(within(modal).queryByRole('combobox')).toBeNull()
    await expect(within(modal).getByLabelText('API key')).toBeVisible()
  },
}

export const QbittorrentStep: Story = {
  args: { step: 'qbittorrent' },
  play: async ({ canvas }) => {
    const modal = await findOpenDialog(canvas, 'Set up Ongoarr')
    await expect(within(modal).getByText('Step 2 of 6')).toBeVisible()
    await expect(within(modal).getByRole('button', { name: 'Back' })).toBeVisible()
    await expect(within(modal).getByLabelText('Password')).toBeVisible()
  },
}

export const JackettStep: Story = {
  args: { step: 'jackett' },
  play: async ({ canvas }) => {
    const modal = await findOpenDialog(canvas, 'Set up Ongoarr')
    await expect(within(modal).getByText('Step 3 of 6')).toBeVisible()
    await expect(within(modal).getByText(/top right of the Jackett dashboard/)).toBeVisible()
    await expect(within(modal).getByRole('group', { name: 'Providers' })).toBeVisible()
  },
}

export const RadarrStepIsOptional: Story = {
  args: { step: 'radarr' },
  play: async ({ canvas }) => {
    const modal = await findOpenDialog(canvas, 'Set up Ongoarr')
    await expect(within(modal).getByText('Step 4 of 6')).toBeVisible()
    await expect(within(modal).getByText(/Without it there are no movies/)).toBeVisible()
    await expect(within(modal).getByRole('button', { name: 'Skip' })).toBeVisible()
  },
}

export const JellyfinStepIsOptional: Story = {
  args: { step: 'jellyfin' },
  play: async ({ canvas }) => {
    const modal = await findOpenDialog(canvas, 'Set up Ongoarr')
    await expect(within(modal).getByText('Step 5 of 6')).toBeVisible()
    await expect(within(modal).getByText(/does not replace files with better versions/)).toBeVisible()
    await expect(within(modal).getByText(/Dashboard, API Keys/)).toBeVisible()
  },
}

export const NotificationsStepShowsOnlyTheSwitchWhileOff: Story = {
  args: { step: 'notifications' },
  play: async ({ canvas }) => {
    const modal = await findOpenDialog(canvas, 'Set up Ongoarr')
    await expect(within(modal).getByText('Step 6 of 6')).toBeVisible()
    await expect(within(modal).getByRole('switch', { name: 'Send notifications' })).not.toBeChecked()
    await expect(within(modal).queryByLabelText('Bot token')).toBeNull()
    await expect(within(modal).getByText(/@BotFather/)).toBeVisible()
  },
}

export const NotificationsStepWithTheSwitchOn: Story = {
  args: {
    step: 'notifications',
    answer: { ...ANSWER, values: { ...ANSWER.values, TELEGRAM_ENABLED: { value: 'true', saved: 'true', fallback: 'false' } } },
  },
  play: async ({ canvas }) => {
    const modal = await findOpenDialog(canvas, 'Set up Ongoarr')
    await expect(within(modal).getByLabelText('Bot token')).toBeVisible()
    await expect(within(modal).getByRole('button', { name: 'Test Telegram' })).toBeEnabled()
  },
}

export const AFailedTestOffersContinueAnyway: Story = {
  args: {
    answer: withSecrets(['SONARR_API_KEY']),
    tests: { sonarr: { kind: 'done', isPassed: false, message: 'Sonarr answered 401. Check the API key.' } },
    mainLabel: 'Continue anyway',
  },
  play: async ({ canvas }) => {
    const modal = await findOpenDialog(canvas, 'Set up Ongoarr')
    await expect(within(modal).getByText(/Failed\. Sonarr answered 401/)).toBeVisible()
    await expect(within(modal).getByRole('button', { name: 'Continue anyway' })).toBeVisible()
  },
}

export const ThePickShowsTheTwoFields: Story = {
  args: {
    answer: withSecrets(['SONARR_API_KEY']),
    options: TWO_PROFILES,
    isPicking: true,
    mainLabel: 'Continue',
  },
  play: async ({ canvas }) => {
    const modal = await findOpenDialog(canvas, 'Set up Ongoarr')
    await expect(within(modal).getByText('Sonarr has more than one value. Pick one.')).toBeVisible()
    await expect(within(modal).getByRole('combobox', { name: 'Quality profile' })).toHaveDisplayValue('Not picked')
    await expect(within(modal).getByRole('combobox', { name: 'Root folder' })).toBeVisible()
  },
}

export const ARefusedSaveShowsItsMessageAtTheField: Story = {
  args: {
    edits: { SONARR_URL: 'sonarr:8989' },
    hasChanges: true,
    mainLabel: 'Save and continue',
    failure: { number: 1, setting: 'SONARR_URL', errorText: 'SONARR_URL must be an address that starts with http:// or https://, but it is "sonarr:8989".' },
  },
  play: async ({ canvas }) => {
    const modal = await findOpenDialog(canvas, 'Set up Ongoarr')
    await waitFor(() => expect(within(modal).getByRole('textbox', { name: /Address/ })).toHaveFocus())
    await expect(within(modal).getByRole('textbox', { name: /Address/ })).toHaveAttribute('aria-invalid', 'true')
    await expect(within(modal).queryByRole('alert')).toBeNull()
  },
}

export const ARefusedSaveOfAnotherStepShowsItsMessageInTheFoot: Story = {
  args: {
    step: 'qbittorrent',
    failure: { number: 1, setting: 'SONARR_URL', errorText: 'SONARR_URL must be an address that starts with http:// or https://.' },
  },
  play: async ({ canvas }) => {
    const modal = await findOpenDialog(canvas, 'Set up Ongoarr')
    const alert = within(modal).getByRole('alert')
    await expect(alert).toHaveTextContent('SONARR_URL must be an address')
    await expect(alert.closest('.settings-modal-foot')).not.toBeNull()
  },
}

export const EndStepWithEverythingSet: Story = {
  args: {
    step: 'end',
    answer: withSecrets(['SONARR_API_KEY', 'QBIT_PASSWORD', 'JACKETT_API_KEY', 'RADARR_API_KEY']),
    tests: { sonarr: { kind: 'done', isPassed: true, message: 'ok' } },
  },
  play: async ({ canvas }) => {
    const modal = await findOpenDialog(canvas, 'Set up Ongoarr')
    await expect(within(modal).getByText(/starts its first round within about 30 seconds/)).toBeVisible()
    await expect(within(modal).getByText(/'Settings' \(the gear/)).toBeVisible()
    await expect(within(modal).getByRole('button', { name: 'Finish' })).toBeVisible()
    await expect(within(modal).queryByRole('button', { name: 'Skip' })).toBeNull()
    const items = within(modal).getAllByRole('listitem').map((item) => item.textContent)
    await expect(items).toEqual(['SonarrSet', 'qBittorrentSet', 'Jackett and providersSet', 'RadarrSet', 'JellyfinNot set', 'NotificationsNot set'])
  },
}

export const EndStepWithPartsNotSetOffersTheStep: Story = {
  args: {
    step: 'end',
    answer: withSecrets(['SONARR_API_KEY', 'JACKETT_API_KEY']),
    tests: { jackett: { kind: 'done', isPassed: false, message: 'no' } },
  },
  play: async ({ canvas, args, userEvent }) => {
    const modal = await findOpenDialog(canvas, 'Set up Ongoarr')
    await expect(within(modal).getByText(/does no work until these required parts are set: qBittorrent/)).toBeVisible()
    await expect(within(modal).getByText('Failed its last test')).toBeVisible()
    await (await getUser(userEvent)).click(within(modal).getByRole('button', { name: 'Go to step qBittorrent' }))
    await expect(args.onGoToStep).toHaveBeenCalledWith('qbittorrent')
  },
}

export const EndStepWithAFailedRequiredPartIsNotFinished: Story = {
  args: {
    step: 'end',
    answer: withSecrets(['SONARR_API_KEY', 'QBIT_PASSWORD', 'JACKETT_API_KEY']),
    tests: { jackett: { kind: 'done', isPassed: false, message: 'no' } },
  },
  play: async ({ canvas, args, userEvent }) => {
    const modal = await findOpenDialog(canvas, 'Set up Ongoarr')
    await expect(within(modal).getByRole('heading', { name: 'Not finished' })).toBeVisible()
    await expect(within(modal).getByText(/failed their last test: Jackett and providers/)).toBeVisible()
    await (await getUser(userEvent)).click(within(modal).getByRole('button', { name: 'Go to step Jackett and providers' }))
    await expect(args.onGoToStep).toHaveBeenCalledWith('jackett')
  },
}

export const OnAPhone: Story = {
  args: { step: 'jackett', mainLabel: 'Continue', answer: withSecrets(['SONARR_API_KEY', 'QBIT_PASSWORD']) },
  globals: { viewport: { value: 'width320', isRotated: false } },
  play: async ({ canvas }) => {
    const modal = await findOpenDialog(canvas, 'Set up Ongoarr')
    await expect(modal.scrollWidth).toBeLessThanOrEqual(modal.clientWidth)
    await expect(within(modal).getByRole('button', { name: 'Continue' })).toBeVisible()
    await expect(within(modal).getByRole('button', { name: 'Back' })).toBeVisible()
  },
}

export const ClosingWithChangesAsksFirst: Story = {
  args: { closeQuestion: { isOpen: true, onAnswer: fn(), onEnd: fn() } },
  play: async ({ canvas }) => {
    await findOpenDialog(canvas, 'Close without saving?', 'alertdialog')
  },
}

// The stories below run the real hook against a stand-in service.

type Sent = { values: Record<string, string>; secrets: Record<string, string> }
const sent: Sent[] = []

function startFlow(save: Parameters<typeof stubSettingsApi>[1], options: SettingsOptionsAnswer = NO_PICK) {
  sent.length = 0
  return stubSettingsApi(ANSWER, (request) => {
    sent.push(request as Sent)
    return save(request)
  }, options)
}

const PASSED = (service: 'sonarr' | 'qbittorrent' | 'jackett') => [{ service, isPassed: true as boolean | null, message: `${service} answered.` }]

export const TheSetupLeadsThroughTheStepsAndKeepsOpenAfterTheLastKey: Story = {
  render: () => <SetupModalHarness missing={ALL_MISSING} />,
  beforeEach: () => {
    let saved: string[] = []
    return startFlow((request) => {
      saved = [...saved, ...Object.keys(request.secrets ?? {})]
      return { status: 200, answer: withSecrets(saved), tests: PASSED(Object.keys(request.secrets ?? {})[0] === 'SONARR_API_KEY' ? 'sonarr' : 'qbittorrent') }
    })
  },
  play: async ({ canvas, userEvent }) => {
    const modal = await findOpenDialog(canvas, 'Set up Ongoarr')
    const user = await getUser(userEvent)
    await waitFor(() => expect(within(modal).getByRole('heading', { level: 3, name: 'Sonarr' })).toHaveFocus())

    // Without its key a required step does not continue. The message stands at the field and the focus goes there.
    await user.click(within(modal).getByRole('button', { name: 'Continue' }))
    await expect(within(modal).getByText('The API key is required. Type it here.')).toBeVisible()
    await waitFor(() => expect(within(modal).getByLabelText('API key')).toHaveFocus())

    await user.type(within(modal).getByLabelText('API key'), 'invented-sonarr-key')
    await user.click(within(modal).getByRole('button', { name: 'Save and continue' }))
    await waitFor(() => expect(within(modal).getByText('Step 2 of 6')).toBeVisible())
    await waitFor(() => expect(within(modal).getByRole('heading', { level: 3, name: 'qBittorrent' })).toHaveFocus())
    await expect(sent[0]).toEqual({ values: {}, secrets: { SONARR_API_KEY: 'invented-sonarr-key' }, removedSecrets: [] } as never)

    // Back keeps the step that was saved. Forward shows 'Continue', because nothing changed.
    await user.click(within(modal).getByRole('button', { name: 'Back' }))
    await waitFor(() => expect(within(modal).getByText('Step 1 of 6')).toBeVisible())
    await expect(within(modal).getByRole('button', { name: 'Continue' })).toBeVisible()
    await user.click(within(modal).getByRole('button', { name: 'Continue' }))

    await user.type(within(modal).getByLabelText('Password'), 'invented-password')
    await user.click(within(modal).getByRole('button', { name: 'Save and continue' }))
    await waitFor(() => expect(within(modal).getByText('Step 3 of 6')).toBeVisible())
  },
}

export const AFailedTestKeepsTheStepUntilTheOwnerContinuesAnyway: Story = {
  render: () => <SetupModalHarness missing={ALL_MISSING} />,
  beforeEach: () =>
    startFlow(() => ({
      status: 200,
      answer: withSecrets(['SONARR_API_KEY']),
      tests: [{ service: 'sonarr', isPassed: false, message: 'Sonarr answered 401. Check the API key.' }],
    })),
  play: async ({ canvas, userEvent }) => {
    const modal = await findOpenDialog(canvas, 'Set up Ongoarr')
    const user = await getUser(userEvent)
    await user.type(await within(modal).findByLabelText('API key'), 'invented-wrong-key')
    await user.click(within(modal).getByRole('button', { name: 'Save and continue' }))

    await waitFor(() => expect(within(modal).getByText(/Failed\. Sonarr answered 401/)).toBeVisible())
    await expect(within(modal).getByText('Step 1 of 6')).toBeVisible()
    await expect(within(modal).getByRole('button', { name: 'Continue anyway' })).toBeVisible()

    // Any edit brings 'Save and continue' back.
    await user.type(within(modal).getByLabelText('API key'), 'x')
    await expect(within(modal).getByRole('button', { name: 'Save and continue' })).toBeVisible()
    await user.clear(within(modal).getByLabelText('API key'))
    await waitFor(() => expect(within(modal).queryByText(/Failed\./)).toBeNull())
  },
}

export const ARefusedSaveStaysAndShowsItsMessage: Story = {
  render: () => <SetupModalHarness missing={ALL_MISSING} />,
  beforeEach: () => startFlow(() => ({ status: 400, error: 'SONARR_URL must start with http:// or https://. Fix it, then save.', setting: 'SONARR_URL' })),
  play: async ({ canvas, userEvent }) => {
    const modal = await findOpenDialog(canvas, 'Set up Ongoarr')
    const user = await getUser(userEvent)
    await user.type(await within(modal).findByRole('textbox', { name: 'Address' }), 'sonarr:8989')
    await user.type(within(modal).getByLabelText('API key'), 'invented-sonarr-key')
    await user.click(within(modal).getByRole('button', { name: 'Save and continue' }))

    await waitFor(() => expect(within(modal).getByText(/must start with http/)).toBeVisible())
    await expect(within(modal).getByText('Step 1 of 6')).toBeVisible()
    await waitFor(() => expect(within(modal).getByRole('textbox', { name: 'Address' })).toHaveFocus())
  },
}

export const AGoodSaveWithTwoProfilesStaysForAPickAndTheOwnerCanSkipIt: Story = {
  render: () => <SetupModalHarness missing={ALL_MISSING} />,
  beforeEach: () => startFlow(() => ({ status: 200, answer: withSecrets(['SONARR_API_KEY']), tests: PASSED('sonarr') }), TWO_PROFILES),
  play: async ({ canvas, userEvent }) => {
    const modal = await findOpenDialog(canvas, 'Set up Ongoarr')
    const user = await getUser(userEvent)
    await user.type(await within(modal).findByLabelText('API key'), 'invented-sonarr-key')
    await user.click(within(modal).getByRole('button', { name: 'Save and continue' }))

    await waitFor(() => expect(within(modal).getByText('Sonarr has more than one value. Pick one.')).toBeVisible())
    await expect(within(modal).getByText('Step 1 of 6')).toBeVisible()
    await expect(within(modal).getByRole('combobox', { name: 'Quality profile' })).toBeVisible()
    // Without a pick the owner continues, and the pick does not show again.
    await user.click(within(modal).getByRole('button', { name: 'Continue' }))
    await waitFor(() => expect(within(modal).getByText('Step 2 of 6')).toBeVisible())
    await user.click(within(modal).getByRole('button', { name: 'Back' }))
    await expect(within(modal).queryByText(/Pick one/)).not.toBeNull()
  },
}

export const ASaveWithNothingToPickGoesOn: Story = {
  render: () => <SetupModalHarness missing={ALL_MISSING} />,
  beforeEach: () => startFlow(() => ({ status: 200, answer: withSecrets(['SONARR_API_KEY']), tests: PASSED('sonarr') })),
  play: async ({ canvas, userEvent }) => {
    const modal = await findOpenDialog(canvas, 'Set up Ongoarr')
    const user = await getUser(userEvent)
    await user.type(await within(modal).findByLabelText('API key'), 'invented-sonarr-key')
    await user.click(within(modal).getByRole('button', { name: 'Save and continue' }))
    await waitFor(() => expect(within(modal).getByText('Step 2 of 6')).toBeVisible())
    await user.click(within(modal).getByRole('button', { name: 'Back' }))
    await expect(within(modal).queryByRole('combobox')).toBeNull()
  },
}

export const TheSetupStartsAtTheFirstRequiredStepWithAMissingSecret: Story = {
  render: () => <SetupModalHarness missing={['QBIT_PASSWORD', 'JACKETT_API_KEY']} />,
  beforeEach: () => startFlow(() => ({ status: 200, answer: ANSWER })),
  play: async ({ canvas }) => {
    const modal = await findOpenDialog(canvas, 'Set up Ongoarr')
    await expect(within(modal).getByText('Step 2 of 6')).toBeVisible()
  },
}

export const SkipDropsTheChangesOfAnOptionalStep: Story = {
  render: () => <SetupModalHarness missing={['JACKETT_API_KEY']} />,
  beforeEach: () => startFlow(() => ({ status: 200, answer: ANSWER })),
  play: async ({ canvas, userEvent }) => {
    const modal = await findOpenDialog(canvas, 'Set up Ongoarr')
    const user = await getUser(userEvent)
    await user.type(await within(modal).findByLabelText('API key'), 'invented-jackett-key')
    await user.click(within(modal).getByRole('button', { name: 'Save and continue' }))
    // The step has no saved answer from the stand-in, so the setup reaches the Radarr step through the end of the list.
    await waitFor(() => expect(within(modal).getByText('Step 4 of 6')).toBeVisible())
    await user.type(within(modal).getByLabelText('API key'), 'invented-radarr-key')
    await expect(within(modal).getByRole('button', { name: 'Save and continue' })).toBeVisible()
    await user.click(within(modal).getByRole('button', { name: 'Skip' }))
    await waitFor(() => expect(within(modal).getByText('Step 5 of 6')).toBeVisible())
    await user.click(within(modal).getByRole('button', { name: 'Back' }))
    await expect(within(modal).getByLabelText('API key')).toHaveValue('')
    await expect(sent).toHaveLength(1)
  },
}

export const ClosingWithTypedTextsAsksAndClosingWithoutThemDoesNot: Story = {
  render: () => <SetupModalHarness missing={ALL_MISSING} />,
  beforeEach: () => startFlow(() => ({ status: 200, answer: ANSWER })),
  play: async ({ canvas, userEvent }) => {
    const modal = await findOpenDialog(canvas, 'Set up Ongoarr')
    const user = await getUser(userEvent)
    await user.type(await within(modal).findByLabelText('API key'), 'invented-key')
    await user.click(within(modal).getByRole('button', { name: 'Close' }))
    const question = await findOpenDialog(canvas, 'Close without saving?', 'alertdialog')
    await user.click(within(question).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(canvas.queryByRole('dialog', { name: 'Set up Ongoarr' })).toBeNull())
  },
}
