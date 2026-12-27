import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import type { ComponentProps } from 'react'
import { expect, fireEvent, fn, waitFor, within } from 'storybook/test'
import { removeCellKey } from '../answer-changes'
import { NO_TORRENT_LIST, buildPaletteRows, getChipText, getPaletteTarget } from '../palette'
import type { PaletteState } from '../palette'
import { buildRemovalToast, getHiddenItems } from '../removals'
import type { SeriesRemovalTarget } from '../removals'
import type { InstallState } from '../install'
import { getRequestErrorText } from '../request-errors'
import { applyJump } from '../series-states'
import type { PageView } from '../series-states'
import {
  expectClosedWithFocusOn,
  expectHiddenFromViewOnly,
  findAnimatedElements,
  findAnimation,
  findOpenDialog,
  finishAnimation,
  finishAnimationsNamed,
  getRealUser,
  getUser,
  isStoryTest,
} from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import { POSTER_URL } from '../stories/posters'
import {
  ENGLISH_MOVIE_FILE,
  FAILED_IN_DOWNLOAD,
  FIXTURE_NOW,
  STATE_ANSWER,
  atLocalTime,
  createFollowedMovie,
  createSource,
} from '../stories/state-fixture'
import { CommandPalette } from './CommandPalette'
import { Dialog } from './Dialog'
import { MainPage } from './MainPage'

/** The page runs as an installed app, so it shows no install entry and no install banner. */
const INSTALLED_APP: InstallState = { device: 'other', isInstalled: true, isSecureContext: true, canPrompt: false, isBannerHidden: false }

const NO_ANSWER_TEXT = 'The service did not answer. Check that Ongoarr is running, then try again.'

/** Holds the filter, the last jump, the hidden items and the landing cells like the root component of the page. */
function MainPageStory(props: ComponentProps<typeof MainPage>) {
  const [view, setView] = useState<PageView>({ filter: props.filter, jump: props.jump })
  const [movieJump, setMovieJump] = useState(props.movieJump)
  const [hiddenItems, setHiddenItems] = useState(props.hiddenItems)
  const [isKeyBannerDismissed, setIsKeyBannerDismissed] = useState(props.isJellyfinKeyBannerDismissed)
  const [hiddenReleaseVersion, setHiddenReleaseVersion] = useState(props.hiddenReleaseVersion)
  const [isInstallBannerHidden, setIsInstallBannerHidden] = useState(props.install.isBannerHidden)
  const [importedCellKeys, setImportedCellKeys] = useState(props.importedCellKeys ?? new Set<string>())
  const { state } = props
  return (
    <MainPage
      {...props}
      filter={view.filter}
      jump={view.jump}
      movieJump={movieJump}
      onJumpToMovie={(movieId) => {
        props.onJumpToMovie(movieId)
        setMovieJump((current) => ({ movieId, count: (current?.count ?? 0) + 1 }))
      }}
      onMovieFlashEnd={() => {
        props.onMovieFlashEnd()
        setMovieJump(null)
      }}
      hiddenItems={hiddenItems}
      isJellyfinKeyBannerDismissed={isKeyBannerDismissed}
      onDismissJellyfinKeyBanner={() => {
        props.onDismissJellyfinKeyBanner()
        setIsKeyBannerDismissed(true)
      }}
      hiddenReleaseVersion={hiddenReleaseVersion}
      onHideReleaseBanner={(version) => {
        props.onHideReleaseBanner(version)
        setHiddenReleaseVersion(version)
      }}
      install={{ ...props.install, isBannerHidden: isInstallBannerHidden }}
      onHideInstallBanner={() => {
        props.onHideInstallBanner()
        setIsInstallBannerHidden(true)
      }}
      importedCellKeys={importedCellKeys}
      onLandingEnd={(cellKey) => {
        props.onLandingEnd?.(cellKey)
        setImportedCellKeys((current) => removeCellKey(current, cellKey))
      }}
      onUnfollow={(seriesId) => {
        props.onUnfollow(seriesId)
        setHiddenItems((current) => ({ ...current, seriesIds: new Set([...current.seriesIds, seriesId]) }))
      }}
      onRemoveSource={(sourceId) => {
        props.onRemoveSource(sourceId)
        setHiddenItems((current) => ({ ...current, sourceIds: new Set([...current.sourceIds, sourceId]) }))
      }}
      onChangeFilter={(filter) => {
        props.onChangeFilter(filter)
        setView((current) => ({ ...current, filter }))
      }}
      onJump={(seriesId) => {
        props.onJump(seriesId)
        if (state === null) return
        setView((current) => applyJump(current, state.followedSeries, state.jobs, seriesId))
      }}
      onFlashEnd={() => {
        props.onFlashEnd()
        setView((current) => ({ ...current, jump: null }))
      }}
    />
  )
}

const meta = {
  title: 'Screens/MainPage',
  component: MainPage,
  args: {
    state: STATE_ANSWER,
    loadStatus: 'loaded',
    errorText: null,
    now: FIXTURE_NOW,
    theme: 'dark',
    isApplePlatform: false,
    filter: 'all',
    toasts: [],
    isRetryBusy: false,
    isFileOverWindow: false,
    expandedKeys: new Set<string>(),
    busyKeys: new Set<string>(),
    shownSourceIds: null,
    jump: null,
    movieJump: null,
    hiddenItems: getHiddenItems([], 0),
    isJellyfinKeyBannerDismissed: false,
    onDismissJellyfinKeyBanner: fn(),
    hiddenReleaseVersion: null,
    onHideReleaseBanner: fn(),
    install: INSTALLED_APP,
    onHideInstallBanner: fn(),
    onPromptInstall: fn(async () => true),
    restoredSource: null,
    // No story sends a request, so every poster is the invented image.
    getPosterUrl: () => POSTER_URL,
    getMoviePosterUrl: () => POSTER_URL,
    onRetry: fn(),
    onToggleTheme: fn(),
    onOpenSettings: fn(),
    onContinueSetup: fn(),
    onNavigate: fn(),
    currentPage: 'onAir',
    onOpenPalette: fn(),
    onOpenAdd: fn(),
    onOpenActivity: fn(),
    onChangeFilter: fn(),
    onJump: fn(),
    onJumpToMovie: fn(),
    onFlashEnd: fn(),
    onMovieFlashEnd: fn(),
    onLandingEnd: fn(),
    onCheckNow: fn(),
    onAddSource: fn(),
    onFindMissing: fn(),
    onFindRelease: fn(),
    onUnfollow: fn(),
    onRemoveSource: fn(),
    onToggleDetails: fn(),
    onPauseToggle: fn(),
    onSavePriority: fn(async () => true),
    onSaveNyaaPriority: fn(async () => true),
    onToggleNyaa: fn(),
    onOpenMapper: fn(),
    onCheckSource: fn(),
    onMoveSource: fn(),
    onCopyLink: fn(),
    onRetryFailedJob: fn(),
    onOpenDetail: fn(),
    onPreviewCandidate: fn(),
    onDismissCandidate: fn(async () => true),
    onDismissToast: fn(),
    onFindMovieRelease: fn(),
    onUnfollowMovie: fn(),
    onDownloadMovieCandidate: fn(),
    onOpenMovieDetail: fn(),
  },
  parameters: { layout: 'fullscreen' },
  // The page shows the theme that the toolbar of Storybook sets.
  render: (args, { globals }) => <MainPageStory {...args} theme={globals.theme === 'light' ? 'light' : 'dark'} />,
  globals: { viewport: { value: 'width1440', isRotated: false } },
  beforeEach: async () => {
    // The real pointer rests where the story before left it. A pointer over a menu item changes its look,
    // and a pointer over a toast stops its timer.
    await (await getRealUser())?.unhover(document.body)
  },
} satisfies Meta<typeof MainPage>

export default meta
type Story = StoryObj<typeof meta>

function getFilterTexts(canvas: StoryCanvas) {
  const bar = canvas.getByRole('group', { name: 'Filter series' })
  return within(bar)
    .getAllByRole('button')
    .map((button) => button.textContent)
}

function getFilterButton(canvas: StoryCanvas, name: RegExp) {
  return within(canvas.getByRole('group', { name: 'Filter series' })).getByRole('button', { name })
}

function getPressedFilter(canvas: StoryCanvas) {
  return within(canvas.getByRole('group', { name: 'Filter series' })).getByRole('button', { pressed: true })
}

function getCardTitles(canvas: StoryCanvas) {
  return canvas.getAllByRole('article').map((card) => within(card).getByRole('heading', { level: 3 }).textContent)
}

const FIRST_LOAD = { state: null, loadStatus: 'loading' } as const
const FIRST_LOAD_THAT_FAILS = { state: null, loadStatus: 'failed', errorText: getRequestErrorText(null) } as const

export const FirstLoad: Story = {
  args: FIRST_LOAD,
  play: async ({ canvas }) => {
    const timeline = canvas.getByRole('region', { name: 'Release calendar' })
    const list = canvas.getByRole('region', { name: 'Followed series' })
    await expect(timeline).toHaveAttribute('aria-busy', 'true')
    await expect(list).toHaveAttribute('aria-busy', 'true')
    // Placeholder blocks stand for the timeline and for the list: one block of 120 px and three of 168 px.
    await expect(timeline.getBoundingClientRect().height).toBeGreaterThan(120)
    await expect(list.getBoundingClientRect().height).toBeGreaterThan(528)
    await expect(canvas.queryByRole('table')).toBeNull()
    await expect(canvas.queryByRole('article')).toBeNull()
    await expect(getFilterTexts(canvas)).toEqual([
      'All series',
      'Needs attention',
      'Downloading',
      'Waiting for a source',
      'Up to date',
    ])
    await expect(canvas.getByRole('list', { name: 'Episode colors' })).toBeVisible()
    await expect(canvas.queryByRole('alert')).toBeNull()
    await expect(canvas.queryByRole('button', { name: 'Try again' })).toBeNull()
  },
}

export const FirstLoadBelow768: Story = {
  args: FIRST_LOAD,
  globals: { viewport: { value: 'width767', isRotated: false } },
  play: async ({ canvas }) => {
    // The name is hidden from view here, and the placeholder blocks still show that the page loads.
    await expectHiddenFromViewOnly(canvas.getByRole('heading', { level: 1, name: 'Ongoarr' }))
    const list = canvas.getByRole('region', { name: 'Followed series' })
    await expect(list).toHaveAttribute('aria-busy', 'true')
    await expect(list.getBoundingClientRect().height).toBeGreaterThan(528)
  },
}

export const FirstLoadThatFails: Story = {
  args: FIRST_LOAD_THAT_FAILS,
  play: async ({ canvas, userEvent, args }) => {
    // The one alert is the error state. The connection banner does not show.
    await expect(canvas.getAllByRole('alert')).toHaveLength(1)
    await expect(canvas.getByRole('alert')).toHaveTextContent(NO_ANSWER_TEXT)
    await expect(canvas.queryByRole('region')).toBeNull()

    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }))

    await expect(args.onRetry).toHaveBeenCalledTimes(1)
  },
}

export const TheFocusStaysOnThePageAfterAGoodRetry: Story = {
  args: FIRST_LOAD_THAT_FAILS,
  // The retry of this story gets a good answer at once.
  render: (args, { globals }) => {
    const [isLoaded, setIsLoaded] = useState(false)
    const loaded = isLoaded ? ({ state: STATE_ANSWER, loadStatus: 'loaded', errorText: null } as const) : {}
    return (
      <MainPage
        {...args}
        {...loaded}
        theme={globals.theme === 'light' ? 'light' : 'dark'}
        onRetry={() => setIsLoaded(true)}
      />
    )
  },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)

    await user.click(canvas.getByRole('button', { name: 'Try again' }))

    // The button disappeared with the answer. The focus is on the main part and not on the document.
    await expect(await canvas.findByRole('heading', { level: 3, name: 'Moonlit Harbor' })).toBeVisible()
    await expect(canvas.queryByRole('button', { name: 'Try again' })).toBeNull()
    await expect(canvas.getByRole('main')).toHaveFocus()
  },
}

export const NoFollowedSeries: Story = {
  args: { state: { ...STATE_ANSWER, followedSeries: [] } },
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.getAllByRole('columnheader')).toHaveLength(16)
    await expect(canvas.getByText('No followed episode or movie has a known date.')).toBeVisible()
    await expect(getFilterTexts(canvas)).toEqual([
      'All series0',
      'Needs attention0',
      'Downloading0',
      'Waiting for a source0',
      'Up to date0',
    ])
    const list = canvas.getByRole('region', { name: 'Followed series' })
    await expect(list).not.toHaveAttribute('aria-busy')
    await expect(within(list).getByRole('heading', { level: 3, name: 'No followed series yet' })).toBeVisible()

    await userEvent.click(within(list).getByRole('button', { name: 'Add a series' }))

    await expect(args.onOpenAdd).toHaveBeenCalledTimes(1)
  },
}

export const FailedStateRequestAfterAGoodLoad: Story = {
  args: { loadStatus: 'failed', errorText: getRequestErrorText({ status: 502, bodyText: '' }) },
  // The second button stands in for the next state request, which gets a good answer.
  render: (args, { globals }) => {
    const [hasRecovered, setHasRecovered] = useState(false)
    const recovered = hasRecovered ? ({ loadStatus: 'loaded', errorText: null } as const) : {}
    return (
      <>
        <MainPage {...args} {...recovered} theme={globals.theme === 'light' ? 'light' : 'dark'} />
        <button type="button" onClick={() => setHasRecovered(true)}>
          Let the next request succeed
        </button>
      </>
    )
  },
  play: async ({ canvas, userEvent }) => {
    const banner = canvas.getByRole('alert')
    await expect(banner).toHaveTextContent('The service answered with status 502.')
    // The banner stands above the first section, and the last data is still on the page.
    const firstSection = canvas.getByRole('region', { name: 'Release calendar' })
    await expect(banner.getBoundingClientRect().bottom).toBeLessThanOrEqual(firstSection.getBoundingClientRect().top)
    await expect(canvas.getByRole('heading', { level: 3, name: 'Moonlit Harbor' })).toBeVisible()
    await expect(canvas.queryByRole('button', { name: 'Try again' })).toBeNull()

    await userEvent.click(canvas.getByRole('button', { name: 'Let the next request succeed' }))

    // The banner disappears after the next good answer.
    await waitFor(() => expect(canvas.queryByRole('alert')).toBeNull())
    await expect(canvas.getByRole('heading', { level: 3, name: 'Moonlit Harbor' })).toBeVisible()
  },
}

export const AFailedProviderRead: Story = {
  args: {
    state: {
      ...STATE_ANSWER,
      failedReads: [
        {
          provider: 'nyaa',
          readName: 'list by AniDB id',
          errorText: 'feed.animetosho.net answered with the status 503. Try the search again later.',
        },
      ],
    },
  },
  play: async ({ canvas }) => {
    const title = canvas.getByText('The nyaa list by AniDB id failed. The service reads it again in the next round.')
    await expect(title).toBeVisible()
    const banner = title.closest<HTMLElement>('[role="note"]')!
    await expect(within(banner).getByText('feed.animetosho.net answered with the status 503. Try the search again later.')).toBeVisible()
    // The banner stands above the first section, and the page still shows the followed series.
    const firstSection = canvas.getByRole('region', { name: 'Release calendar' })
    await expect(banner.getBoundingClientRect().bottom).toBeLessThanOrEqual(firstSection.getBoundingClientRect().top)
    await expect(canvas.getByRole('heading', { level: 3, name: 'Moonlit Harbor' })).toBeVisible()
  },
}

const NO_REPLACEMENT = 'Ongoarr does not replace files with better versions'

export const NoRecycleBinPath: Story = {
  args: { state: { ...STATE_ANSWER, librariesWithoutRecycleBin: ['Sonarr', 'Radarr'] } },
  play: async ({ canvas }) => {
    const title = canvas.getByText(`${NO_REPLACEMENT}, because the recycle bin paths of Sonarr and Radarr are empty.`)
    await expect(title).toBeVisible()
    const banner = title.closest<HTMLElement>('[role="note"]')!
    const message =
      'Without a recycle bin path, a replaced file is deleted permanently. ' +
      'In Settings > Media Management, set the path and a cleanup of 14 days.'
    await expect(within(banner).getByText(message)).toBeVisible()
    await expect(within(banner).queryByRole('button', { name: 'Dismiss' })).toBeNull()
    const firstSection = canvas.getByRole('region', { name: 'Release calendar' })
    await expect(banner.getBoundingClientRect().bottom).toBeLessThanOrEqual(firstSection.getBoundingClientRect().top)
  },
}

export const NoRecycleBinPathOfOneLibrary: Story = {
  args: { state: { ...STATE_ANSWER, librariesWithoutRecycleBin: ['Sonarr'] } },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(`${NO_REPLACEMENT}, because the recycle bin path of Sonarr is empty.`)).toBeVisible()
  },
}

export const UnreadRecycleBinPaths: Story = {
  args: { state: { ...STATE_ANSWER, librariesWithoutRecycleBin: null } },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(`${NO_REPLACEMENT}, because it has not read the recycle bin paths yet.`)).toBeVisible()
  },
}

const JELLYFIN_KEY_PAGE = 'http://192.168.1.20:8096/web/#/dashboard/keys'
const JELLYFIN_TITLE = 'Watch status functionality is limited, because Jellyfin is not connected.'

function getJellyfinBanner(canvas: StoryCanvas): HTMLElement {
  return canvas.getByText(JELLYFIN_TITLE).closest<HTMLElement>('[role="note"]')!
}

export const NoJellyfinKey: Story = {
  args: { state: { ...STATE_ANSWER, jellyfinProblem: { kind: 'keyIsEmpty', keyPageUrl: JELLYFIN_KEY_PAGE } } },
  play: async ({ canvas }) => {
    const banner = getJellyfinBanner(canvas)
    await expect(banner).toBeVisible()
    // The banner has its title, the button 'Learn more' and the dismiss button, and no message.
    await expect(banner.querySelector('.expandable-message')).toBeNull()
    await expect(within(banner).getByRole('button', { name: 'Learn more' })).toBeVisible()
    await expect(within(banner).getByRole('button', { name: 'Dismiss' })).toBeVisible()
    await expect(within(banner).queryByRole('link')).toBeNull()
  },
}

export const LearnMoreOpensTheDialogWithALinkToTheKeyPage: Story = {
  args: NoJellyfinKey.args,
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await user.click(within(getJellyfinBanner(canvas)).getByRole('button', { name: 'Learn more' }))

    const dialog = within(await findOpenDialog(canvas, 'What Jellyfin adds'))
    await expect(dialog.getByText(/^Without Jellyfin, Ongoarr still finds and downloads new and missing episodes and movies\.$/)).toBeVisible()
    await expect(dialog.getByText(/A watched file always stays\. Without an answer from Jellyfin, Ongoarr replaces no file by itself\./)).toBeVisible()
    await expect(dialog.getByText('With Jellyfin, the page also shows a checkmark on each watched episode.')).toBeVisible()
    await expect(dialog.getAllByRole('listitem')).toHaveLength(2)
    const link = dialog.getByRole('link', { name: 'Create an API key' })
    await expect(link).toHaveAttribute('href', JELLYFIN_KEY_PAGE)
    await expect(link).toHaveAttribute('target', '_blank')
    await expect(link).toHaveAttribute('rel', 'noreferrer')

    await user.click(dialog.getByRole('button', { name: 'Open Settings' }))

    await expect(args.onOpenSettings).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(canvas.queryByRole('dialog', { name: 'What Jellyfin adds' })).toBeNull())
  },
}

export const TheDialogClosesWithEscapeAndGivesTheFocusBackToLearnMore: Story = {
  args: NoJellyfinKey.args,
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const learnMore = within(getJellyfinBanner(canvas)).getByRole('button', { name: 'Learn more' })
    await user.click(learnMore)
    await canvas.findByRole('dialog', { name: 'What Jellyfin adds' })

    await user.keyboard('{Escape}')

    await waitFor(() => expect(canvas.queryByRole('dialog', { name: 'What Jellyfin adds' })).toBeNull())
    await waitFor(() => expect(learnMore).toHaveFocus())
  },
}

export const NoJellyfinKeyInTheLightTheme: Story = {
  ...NoJellyfinKey,
  globals: { theme: 'light', viewport: { value: 'width1440', isRotated: false } },
}

export const TheDialogNamesTheKeyPageInPlainTextWhenItsAddressIsNotKnown: Story = {
  args: { state: { ...STATE_ANSWER, jellyfinProblem: { kind: 'keyIsEmpty', keyPageUrl: null } } },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await user.click(within(getJellyfinBanner(canvas)).getByRole('button', { name: 'Learn more' }))

    const dialog = within(await findOpenDialog(canvas, 'What Jellyfin adds'))
    await expect(dialog.queryByRole('link')).toBeNull()
    await expect(dialog.getByText(/Create an API key in Jellyfin as an administrator\. You find the keys under Dashboard > API Keys\./)).toBeVisible()
  },
}

export const NoJellyfinKeyOnAPhone: Story = {
  ...NoJellyfinKey,
  globals: { viewport: { value: 'height667', isRotated: false } },
  play: async ({ canvas }) => {
    const banner = getJellyfinBanner(canvas)
    const dismiss = within(banner).getByRole('button', { name: 'Dismiss' })
    // The page has no horizontal scroll, and the dismiss button stays inside the banner and inside the window.
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
    await expect(dismiss.getBoundingClientRect().right).toBeLessThanOrEqual(banner.getBoundingClientRect().right)
    await expect(dismiss.getBoundingClientRect().width).toBeGreaterThanOrEqual(44)
    await expect(within(banner).getByRole('button', { name: 'Learn more' })).toBeVisible()
  },
}

export const DismissingTheJellyfinKeyBanner: Story = {
  args: { state: { ...STATE_ANSWER, jellyfinProblem: { kind: 'keyIsEmpty', keyPageUrl: null } } },
  play: async ({ canvas, userEvent, args }) => {
    const banner = getJellyfinBanner(canvas)

    await userEvent.click(within(banner).getByRole('button', { name: 'Dismiss' }))

    await expect(args.onDismissJellyfinKeyBanner).toHaveBeenCalledTimes(1)
    await expect(canvas.queryByText(JELLYFIN_TITLE)).toBeNull()
    // The focus does not stay on the removed button.
    await expect(document.activeElement).not.toBe(document.body)
    await expect(canvas.getByRole('region', { name: 'Release calendar' })).toBeVisible()
  },
}

export const DismissedJellyfinKeyBanner: Story = {
  args: {
    isJellyfinKeyBannerDismissed: true,
    state: { ...STATE_ANSWER, jellyfinProblem: { kind: 'keyIsEmpty', keyPageUrl: null } },
  },
  play: async ({ canvas }) => {
    await expect(canvas.queryByText(JELLYFIN_TITLE)).toBeNull()
    await expect(canvas.queryByRole('button', { name: 'Dismiss' })).toBeNull()
  },
}

export const FailedJellyfinRead: Story = {
  args: {
    // The choice to hide the banner for a missing key never hides a fault.
    isJellyfinKeyBannerDismissed: true,
    state: { ...STATE_ANSWER, jellyfinProblem: { kind: 'readFailed', errorText: 'Jellyfin answered 401 to Users: Unauthorized' } },
  },
  play: async ({ canvas }) => {
    const title = canvas.getByText('Watch status functionality is limited, because Ongoarr cannot read Jellyfin.')
    const banner = title.closest<HTMLElement>('[role="note"]')!
    await expect(within(banner).getByText('Jellyfin answered 401 to Users: Unauthorized.')).toBeVisible()
    await expect(within(banner).getByRole('button', { name: 'Learn more' })).toBeVisible()
    // The fault disappears by itself, so the banner has no dismiss button.
    await expect(within(banner).queryByRole('button', { name: 'Dismiss' })).toBeNull()
  },
}

const SONARR_KEY_MISSING = [{ name: 'SONARR_API_KEY', label: 'API key of Sonarr' }] as const
const ALL_KEYS_MISSING = [
  { name: 'SONARR_API_KEY', label: 'API key of Sonarr' },
  { name: 'QBIT_PASSWORD', label: 'password of qBittorrent' },
  { name: 'JACKETT_API_KEY', label: 'API key of Jackett' },
] as const

export const OneMissingSettingWithNoFollowedSeries: Story = {
  args: { state: { ...STATE_ANSWER, followedSeries: [], missingSettings: [...SONARR_KEY_MISSING] } },
  play: async ({ canvas, userEvent, args }) => {
    const title = canvas.getByText('The service does no work, because the API key of Sonarr is not set.')
    await expect(title).toBeVisible()
    const banner = title.closest<HTMLElement>('[role="note"]')!
    await expect(within(banner).getByText(/Continue the setup to enter the missing values/)).toBeVisible()

    await userEvent.click(within(banner).getByRole('button', { name: 'Continue setup' }))

    await expect(args.onContinueSetup).toHaveBeenCalledTimes(1)
  },
}

export const SeveralMissingSettings: Story = {
  args: {
    state: {
      ...STATE_ANSWER,
      librariesWithoutRecycleBin: null,
      missingSettings: [...ALL_KEYS_MISSING],
    },
  },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByText(
        'The service does no work, because these settings are not set: API key of Sonarr, password of qBittorrent, API key of Jackett.',
      ),
    ).toBeVisible()
    // The recycle bin paths are unread only because of the missing settings, so no banner says it.
    await expect(canvas.queryByText(/has not read the recycle bin paths/)).toBeNull()
  },
}

export const MissingSettingsOnAnotherPage: Story = {
  args: {
    currentPage: 'library',
    state: { ...STATE_ANSWER, missingSettings: [...ALL_KEYS_MISSING] },
    children: <p>The content of the page</p>,
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/these settings are not set/)).toBeVisible()
    await expect(canvas.getByText('The content of the page')).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Continue setup' })).toBeVisible()
  },
}

export const WithAToastInTheToastStack: Story = {
  args: {
    toasts: [{ id: 7, message: 'The source is disabled. Enable the source first.', tone: 'bad', icon: 'alert' }],
  },
  play: async ({ userEvent, args }) => {
    const user = await getUser(userEvent)
    // The stack is drawn outside the canvas of the story.
    const stack = within(document.body).getByRole('status', { name: 'Messages' })
    await expect(stack).toHaveTextContent('The source is disabled. Enable the source first.')

    await user.click(within(stack).getByRole('button', { name: 'Close' }))
    await finishAnimation(stack, 'toast-leave')

    await waitFor(() => expect(args.onDismissToast).toHaveBeenCalledWith(7))
  },
}

export const Filled: Story = {
  play: async ({ canvas, userEvent, args }) => {
    // No drag is over the window, so the page shows no drop overlay.
    await expect(within(document.body).queryByText('Drop to preview')).toBeNull()
    // The timeline has one lane for each followed series with an episode that has an air time.
    const timeline = canvas.getByRole('region', { name: 'Release calendar' })
    const lanes = within(timeline).getAllByRole('rowheader')
    await expect(lanes.map((lane) => lane.textContent)).toEqual(['Paper Lanterns', 'Moonlit Harbor'])
    await expect(within(timeline).getByRole('columnheader', { name: 'Today Oct 13' })).toBeVisible()
    const list = canvas.getByRole('region', { name: 'Followed series' })
    await expect(within(list).getByRole('list', { name: 'Episode colors' })).toBeVisible()
    await expect(getFilterTexts(canvas)).toEqual([
      'All series3',
      'Needs attention1',
      'Downloading1',
      'Waiting for a source0',
      'Up to date1',
    ])
    const cards = within(list).getAllByRole('article')
    // One card for each followed series, with its strips and its sources block.
    await expect(getCardTitles(canvas)).toEqual(['Paper Lanterns', 'Moonlit Harbor', 'Unknown series'])
    const paperLanterns = within(cards[0]!)
    await expect(paperLanterns.getByText('Specials, Season 2')).toBeVisible()
    await expect(paperLanterns.getByText('2 topic sources')).toBeVisible()
    const seasonTwo = paperLanterns.getByRole('group', { name: 'Season 2: 2 in Sonarr, 1 missing, 1 not aired yet' })
    await expect(seasonTwo).toBeVisible()
    const sourcesBlock = within(paperLanterns.getByRole('region', { name: 'Sources' }))
    await expect(sourcesBlock.getAllByRole('listitem')).toHaveLength(2)

    await userEvent.click(paperLanterns.getByRole('button', { name: 'Find 1 missing' }))
    await userEvent.click(paperLanterns.getByRole('button', { name: 'Add a source' }))
    await userEvent.click(paperLanterns.getByRole('button', { name: 'Paper Lanterns S02 1080p' }))

    await expect(args.onFindMissing).toHaveBeenCalledWith(202, 2)
    await expect(args.onAddSource).toHaveBeenCalledWith(202)
    await expect(args.onToggleDetails).toHaveBeenCalledWith('source-2')
  },
}

export const FilledWithADownloadingJob: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const card = within(canvas.getByRole('article', { name: 'Moonlit Harbor' }))
    await expect(card.getByText('Downloading S01E06')).toBeVisible()
    await expect(card.getByRole('progressbar', { name: 'Download of S01E06' })).toHaveAttribute('aria-valuenow', '42')
    // The cell of the episode that downloads has the stripes of the look 'Downloading'.
    const cell = card.getByRole('button', { name: /^S01E06, .*\. Downloading$/ })
    await expect(getComputedStyle(cell).backgroundImage).toContain('repeating-linear-gradient')
    const activityButton = canvas.getByRole('button', { name: 'Downloads and imports: 1 downloading, 1 failed' })
    await expect(within(activityButton).getByText('1')).toBeVisible()
    await expect(activityButton.querySelector('.activity-dot')).not.toBeNull()

    await userEvent.click(activityButton)

    await expect(args.onOpenActivity).toHaveBeenCalledTimes(1)
  },
}

export const APollKeepsTheFocusInACard: Story = {
  args: { expandedKeys: new Set(['source-2']) },
  // Each press of the last button gives the page a state answer in new objects and a clock that is 15 seconds later.
  render: (args, { globals }) => {
    const [pollCount, setPollCount] = useState(0)
    return (
      <>
        <MainPage
          {...args}
          state={pollCount === 0 ? args.state : structuredClone(args.state)}
          now={new Date(FIXTURE_NOW.getTime() + pollCount * 15000)}
          theme={globals.theme === 'light' ? 'light' : 'dark'}
        />
        <button type="button" onClick={() => setPollCount((count) => count + 1)}>
          Poll the service
        </button>
      </>
    )
  },
  play: async ({ canvas }) => {
    // The entry of a row starts with no opacity.
    finishAnimationsNamed('source-row-enter')
    const nameButton = canvas.getByRole('button', { name: 'Paper Lanterns S02 1080p' })
    nameButton.focus()
    const pollButton = canvas.getByRole<HTMLButtonElement>('button', { name: 'Poll the service' })

    // Calls without a pointer, so that the focus stays on the release name.
    pollButton.click()
    pollButton.click()

    // The page draws the polled answer, and the same button still has the focus.
    await new Promise(requestAnimationFrame)
    await expect(nameButton).toHaveFocus()
    await expect(canvas.getByRole('button', { name: 'Paper Lanterns S02 1080p' })).toBe(nameButton)
    // The open details of the row survive the polls.
    await expect(nameButton).toHaveAttribute('aria-expanded', 'true')
    await expect(canvas.getByText('Info hash 89abcdef0123456789abcdef0123456789abcdef')).toBeVisible()
  },
}

export const ASeriesWhoseSourceHasAFailedCheck: Story = {
  // The fixture also holds a failed job of this series, which has a banner. The failed check has none.
  args: {
    expandedKeys: new Set(['source-2']),
    state: { ...STATE_ANSWER, jobs: STATE_ANSWER.jobs.filter((job) => job.state !== 'failed') },
  },
  play: async ({ canvas }) => {
    finishAnimationsNamed('source-row-enter')
    const card = within(canvas.getByRole('article', { name: 'Paper Lanterns' }))
    const [failedRow] = card.getAllByRole('listitem')
    await expect(within(failedRow!).getByText('The last check failed')).toBeVisible()
    // The open details of the row hold the error text. The card has no banner for the failed check.
    await expect(
      within(failedRow!).getByText('The torrent of the topic could not be downloaded: the tracker answered 503.'),
    ).toBeVisible()
    await expect(card.queryByRole('note')).toBeNull()
    await expect(canvas.queryByRole('alert')).toBeNull()
  },
}

const SERIES_WITH_THE_MARK = {
  ...STATE_ANSWER.followedSeries[0]!,
  sources: [createSource({ id: 31, needsMappingCheck: true })],
}

export const ASeriesWhoseSourceHasTheMarkMappingNeedsACheck: Story = {
  // The series only downloads in the fixture, so the mark is its one reason for 'Needs attention'.
  args: {
    state: { ...STATE_ANSWER, followedSeries: [SERIES_WITH_THE_MARK, ...STATE_ANSWER.followedSeries.slice(1)] },
  },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    finishAnimationsNamed('source-row-enter')
    const card = within(canvas.getByRole('article', { name: 'Moonlit Harbor' }))
    const button = card.getByRole('button', { name: 'Mapping needs a check' })
    await expect(button).toBeVisible()
    await expect(card.queryByRole('note')).toBeNull()
    await expect(getFilterTexts(canvas)).toEqual([
      'All series3',
      'Needs attention2',
      'Downloading0',
      'Waiting for a source0',
      'Up to date1',
    ])
    await expect(getCardTitles(canvas)).toEqual(['Moonlit Harbor', 'Paper Lanterns', 'Unknown series'])

    await user.click(button)

    await expect(args.onOpenMapper).toHaveBeenCalledWith(31)
  },
}

/** The series 'Moonlit Harbor' has this failed job and the downloading job of the fixture. */
const FAILED_JOB = { ...FAILED_IN_DOWNLOAD, id: 6, codes: ['S01E05'] }

export const ASeriesWithAFailedJobThatNeedsAttention: Story = {
  args: { state: { ...STATE_ANSWER, jobs: [FAILED_JOB, ...STATE_ANSWER.jobs] } },
  play: async ({ canvas, userEvent, args, globals }) => {
    const user = await getUser(userEvent)
    finishAnimationsNamed('source-row-enter')
    const card = within(canvas.getByRole('article', { name: 'Moonlit Harbor' }))
    const banner = card.getByRole('note')
    await expect(within(banner).getByText('The download of S01E05 failed')).toBeVisible()
    await expect(within(banner).getByText('The torrent was removed from qBittorrent.')).toBeVisible()
    const title = card.getByRole('heading', { level: 3 }).getBoundingClientRect()
    const strip = card.getByRole('group', { name: /^Season 1/ }).getBoundingClientRect()
    await expect(banner.getBoundingClientRect().top).toBeGreaterThan(title.bottom)
    await expect(banner.getBoundingClientRect().bottom).toBeLessThan(strip.top)
    await expect(card.getByText('Downloading S01E06')).toBeVisible()
    // The series downloads, and it counts under 'Needs attention' like the series with the failed job in the fixture.
    await expect(getFilterTexts(canvas)).toEqual([
      'All series3',
      'Needs attention2',
      'Downloading0',
      'Waiting for a source0',
      'Up to date1',
    ])
    await expect(getCardTitles(canvas)).toEqual(['Moonlit Harbor', 'Paper Lanterns', 'Unknown series'])
    const activityButton = canvas.getByRole('button', { name: 'Downloads and imports: 1 downloading, 2 failed' })
    const badge = within(activityButton).getByText('2')
    await expect(badge).toBeVisible()
    if (globals.theme === 'dark') await expect(getComputedStyle(badge).backgroundColor).toBe(DARK_COLORS.missing)

    await user.click(within(banner).getByRole('button', { name: 'Retry the download' }))

    await expect(args.onRetryFailedJob).toHaveBeenCalledTimes(1)
    await expect(args.onRetryFailedJob).toHaveBeenCalledWith(FAILED_JOB)
  },
}

const DISABLED_TEXT = 'Disabled. New episodes from this topic are skipped.'
const DISABLED_SOURCES = [
  createSource({ id: 31, siteName: 'rutracker', label: 'rutracker', isPaused: true }),
  createSource({ id: 32, siteName: 'nyaa', label: 'nyaa', name: 'Moonlit Harbor 720p', isPaused: true }),
]
const SERIES_WITH_EVERY_SOURCE_DISABLED = {
  ...STATE_ANSWER.followedSeries[0]!,
  isAllPaused: true,
  sources: DISABLED_SOURCES,
}
const SERIES_WITH_ONE_SOURCE_ENABLED = {
  ...SERIES_WITH_EVERY_SOURCE_DISABLED,
  isAllPaused: false,
  sources: [{ ...DISABLED_SOURCES[0]!, isPaused: false }, DISABLED_SOURCES[1]!],
}

export const ASeriesWithEverySourceDisabled: Story = {
  args: { state: { ...STATE_ANSWER, followedSeries: [SERIES_WITH_EVERY_SOURCE_DISABLED] } },
  // A press on an enable button gives the page the state answer in which the first source is active again.
  render: (args, { globals }) => {
    const [hasEnabled, setHasEnabled] = useState(false)
    return (
      <MainPage
        {...args}
        state={hasEnabled ? { ...STATE_ANSWER, followedSeries: [SERIES_WITH_ONE_SOURCE_ENABLED] } : args.state}
        theme={globals.theme === 'light' ? 'light' : 'dark'}
        onPauseToggle={(sourceId, isPaused) => {
          args.onPauseToggle(sourceId, isPaused)
          setHasEnabled(true)
        }}
      />
    )
  },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    // The entry of a row starts with no opacity.
    finishAnimationsNamed('source-row-enter')
    const card = within(canvas.getByRole('article', { name: 'Moonlit Harbor' }))
    const banner = card.getByRole('note')
    await expect(within(banner).getByText('Every source is disabled')).toBeVisible()
    await expect(
      within(banner).getByText('Ongoarr does not check this series. Enable a source to get new episodes.'),
    ).toBeVisible()
    await expect(within(banner).queryByRole('button')).toBeNull()
    // The banner stands between the head of the card and the season strips.
    const title = card.getByRole('heading', { level: 3 }).getBoundingClientRect()
    const strip = card.getByRole('group', { name: /^Season 1/ }).getBoundingClientRect()
    await expect(banner.getBoundingClientRect().top).toBeGreaterThan(title.bottom)
    await expect(banner.getBoundingClientRect().bottom).toBeLessThan(strip.top)
    // The series counts under 'Needs attention', and each of its rows says that it is disabled.
    await expect(getFilterTexts(canvas)).toContain('Needs attention1')
    await expect(card.getAllByText(DISABLED_TEXT)).toHaveLength(2)
    const button = card.getByRole('button', { name: 'Enable the rutracker source', pressed: true })

    await user.click(button)

    await expect(args.onPauseToggle).toHaveBeenCalledWith(31, false)
    await waitFor(() => expect(card.queryByRole('note')).toBeNull())
    await expect(button).toHaveAccessibleName('Disable the rutracker source')
    await expect(button).toHaveAttribute('aria-pressed', 'false')
    await expect(button).toHaveFocus()
    await expect(card.getAllByText(DISABLED_TEXT)).toHaveLength(1)
    await expect(getFilterTexts(canvas)).toContain('Needs attention0')
  },
}

const STALLED_SINCE = atLocalTime(2026, 10, 8, 19, 5)
const STALLED_SERIES = {
  ...STATE_ANSWER.followedSeries[0]!,
  isStalled: true,
  stalledSince: STALLED_SINCE,
  sources: [createSource({ id: 31, isStalled: true, changedAt: STALLED_SINCE })],
}

export const AStalledSeries: Story = {
  args: {
    state: { ...STATE_ANSWER, followedSeries: [STALLED_SERIES, ...STATE_ANSWER.followedSeries.slice(1)] },
  },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    finishAnimationsNamed('source-row-enter')
    const card = within(canvas.getByRole('article', { name: 'Moonlit Harbor' }))
    const banner = card.getByRole('note')
    await expect(within(banner).getByText('Stalled for 4 days')).toBeVisible()
    const title = card.getByRole('heading', { level: 3 }).getBoundingClientRect()
    const strip = card.getByRole('group', { name: /^Season 1/ }).getBoundingClientRect()
    await expect(banner.getBoundingClientRect().top).toBeGreaterThan(title.bottom)
    await expect(banner.getBoundingClientRect().bottom).toBeLessThan(strip.top)
    // The source row says it too. The series downloads, and the stalled state still puts it under 'Needs attention'.
    await expect(card.getByText('No change for 4 days')).toBeVisible()
    await expect(getFilterTexts(canvas)).toEqual([
      'All series3',
      'Needs attention2',
      'Downloading0',
      'Waiting for a source0',
      'Up to date1',
    ])
    await expect(getCardTitles(canvas)).toEqual(['Moonlit Harbor', 'Paper Lanterns', 'Unknown series'])

    await user.click(within(banner).getByRole('button', { name: 'Add a source' }))

    await expect(args.onAddSource).toHaveBeenCalledTimes(1)
    await expect(args.onAddSource).toHaveBeenCalledWith(101)

    await user.click(within(banner).getByRole('button', { name: 'Find another release' }))

    await expect(args.onFindRelease).toHaveBeenCalledTimes(1)
    await expect(args.onFindRelease).toHaveBeenCalledWith(101)
  },
}

export const DatesAndTimesInAnotherLanguage: Story = {
  tags: ['other-language'],
  play: async ({ canvas }) => {
    // The story test runs this story in a browser whose language is German.
    if (isStoryTest) await expect(navigator.language).toBe('de-DE')
    const card = within(canvas.getByRole('article', { name: 'Paper Lanterns' }))
    // The names of the day and of the month are English, and the time has 24 hours.
    await expect(card.getByRole('button', { name: 'S02E03, Aired Fri 9 Oct, 17:30. Missing' })).toBeVisible()
    await expect(card.getByRole('button', { name: 'S02E04, Airs Fri 16 Oct, 17:30. Not aired yet' })).toBeVisible()
    // A date outside the current year prints the year.
    await expect(card.getByRole('button', { name: 'S00E01, Aired Wed 24 Dec 2025, 12:00. In Sonarr' })).toBeVisible()
    const names = canvas.getAllByRole('button').map((button) => button.getAttribute('aria-label') ?? '')
    await expect(names.filter((name) => /\b(AM|PM|Okt|Dez|Fr\.|Mi\.)/.test(name))).toEqual([])
    await expect(canvas.getByRole('columnheader', { name: 'Fri Oct 9' })).toBeVisible()
    const eventName = 'Paper Lanterns S02E03, Fri 9 Oct, 17:30. Missing'
    await expect(canvas.getByRole('button', { name: eventName })).toBeVisible()
  },
}

export const HeadingsAndLandmarks: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    await expect(canvas.getByRole('banner')).toContainElement(canvas.getByRole('heading', { level: 1 }))
    const sectionTitles = canvas.getAllByRole('heading', { level: 2 }).map((title) => title.textContent)
    await expect(sectionTitles).toEqual(['Release calendar', 'Followed series'])
    // The title of each card is h3, and the heading of each sources block is h4.
    const cardTitles = canvas.getAllByRole('heading', { level: 3 }).map((title) => title.textContent)
    await expect(cardTitles).toEqual(['Paper Lanterns', 'Moonlit Harbor', 'Unknown series'])
    const blockTitles = canvas.getAllByRole('heading', { level: 4 }).map((title) => title.textContent)
    await expect(blockTitles).toEqual(['Sources', 'Sources', 'Sources'])
    await expect(canvas.getAllByRole('heading')).toHaveLength(9)
    // Both sections are inside the main element, and each one is named by its title.
    const main = canvas.getByRole('main')
    await expect(main).toContainElement(canvas.getByRole('region', { name: 'Release calendar' }))
    await expect(main).toContainElement(canvas.getByRole('region', { name: 'Followed series' }))
    const list = canvas.getByRole('region', { name: 'Followed series' })
    await expect(list).toContainElement(canvas.getByRole('group', { name: 'Filter series' }))
    await expect(list).toContainElement(canvas.getByRole('list', { name: 'Episode colors' }))
  },
}

export const NoRequestForAPoster: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('heading', { level: 3, name: 'Moonlit Harbor' })).toBeVisible()
    // The page asks the given function for each poster address, so a story loads no poster from the service.
    const requests = performance.getEntriesByType('resource').map((entry) => entry.name)
    await expect(requests.filter((address) => address.includes('/api/image/'))).toEqual([])
  },
}

export const WideLayoutAt768: Story = {
  globals: { viewport: { value: 'width768', isRotated: false } },
  play: async ({ canvas }) => {
    // The one breakpoint is at 768 px. At this width the app name is in view,
    // and the side padding of the page is 24 px.
    await expect(window.innerWidth).toBe(768)
    const name = canvas.getByRole('heading', { level: 1, name: 'Ongoarr' })
    await expect(name.getBoundingClientRect().width).toBeGreaterThan(1)
    await expect(canvas.getByRole('region', { name: 'Release calendar' }).getBoundingClientRect().left).toBe(24)
  },
}

const LONG_SITE_NAME = 'averylongtrackernamewithoutanyplacetobreakaline'
/** A release name of one long word, without a place where a line can break. */
const LONG_NAME = 'MoonlitHarborSeason01Complete1080pWebDownloadDualAudioMultipleSubtitlesInventedGroup'

export const NoSidewaysScrollFrom320: Story = {
  args: {
    state: {
      ...STATE_ANSWER,
      followedSeries: STATE_ANSWER.followedSeries.map((series) => ({
        ...series,
        // Nine seasons make a long text in the meta line of each card.
        seasons: [0, 1, 2, 3, 4, 5, 6, 7, 8],
        sources: series.sources.map((source) => ({ ...source, name: LONG_NAME, siteName: LONG_SITE_NAME })),
      })),
    },
  },
  globals: { viewport: { value: 'width320', isRotated: false } },
  play: async ({ canvas }) => {
    await expect(window.innerWidth).toBe(320)
    await expect(canvas.getAllByText(new RegExp(LONG_NAME)).length).toBeGreaterThan(0)
    await expect(document.documentElement.scrollWidth).toBe(320)
    // Below 768 px the side padding of the page is 16 px, and the gap between the sections is 32 px.
    const timeline = canvas.getByRole('region', { name: 'Release calendar' }).getBoundingClientRect()
    const list = canvas.getByRole('region', { name: 'Followed series' }).getBoundingClientRect()
    await expect([timeline.left, timeline.right]).toEqual([16, 304])
    await expect(list.top - timeline.bottom).toBe(32)
    await expect(canvas.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  },
}

export const AFileDraggedOverTheWindow: Story = {
  args: { isFileOverWindow: true },
  play: async () => {
    // The overlay is drawn outside the canvas of the story.
    const page = within(document.body)
    const title = page.getByText('Drop to preview')
    finishAnimationsNamed('drop-overlay-enter')
    await expect(title).toBeVisible()
    await expect(
      page.getByText('Ongoarr reads the file list. Nothing reaches qBittorrent before you start the download.'),
    ).toBeVisible()
  },
}

const PASTED_LINK = 'https://rutracker.example/forum/viewtopic.php?t=7700001'

/** Sends the paste event that the browser sends for the paste shortcut. A story cannot fill the real clipboard. */
function pasteText(text: string) {
  const clipboardData = new DataTransfer()
  clipboardData.setData('text/plain', text)
  const target = document.activeElement ?? document.body
  target.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
}

/**
 * The page has no text field and no check box of its own, so the stories about a text field put both under
 * the page.
 */
function MainPageWithATextField(props: ComponentProps<typeof MainPage>) {
  return (
    <>
      <MainPage {...props} />
      <input aria-label="A text field of the story" />
      <input type="checkbox" aria-label="A check box of the story" />
    </>
  )
}

export const ALinkPastedOutsideATextField: Story = {
  render: (args, { globals }) => (
    <MainPageWithATextField {...args} theme={globals.theme === 'light' ? 'light' : 'dark'} />
  ),
  play: async ({ canvas, args }) => {
    pasteText(`  ${PASTED_LINK}\n`)
    await expect(args.onOpenPalette).toHaveBeenCalledWith(PASTED_LINK)

    // A text that is no link opens nothing.
    pasteText('Moonlit Harbor')
    await expect(args.onOpenPalette).toHaveBeenCalledTimes(1)

    // The palette says that a link is not complete, so such a link opens it too.
    pasteText('https://')
    await expect(args.onOpenPalette).toHaveBeenLastCalledWith('https://')

    canvas.getByRole('button', { name: /^Paste a link/ }).focus()
    pasteText(PASTED_LINK)
    await expect(args.onOpenPalette).toHaveBeenCalledTimes(3)

    canvas.getByRole('textbox', { name: 'A text field of the story' }).focus()
    pasteText(PASTED_LINK)
    await expect(args.onOpenPalette).toHaveBeenCalledTimes(3)

    // A check box holds no typed text, so it is no text field.
    canvas.getByRole('checkbox', { name: 'A check box of the story' }).focus()
    pasteText(PASTED_LINK)
    await expect(args.onOpenPalette).toHaveBeenCalledTimes(4)
  },
}

export const TheShortcutsOpenThePalette: Story = {
  render: (args, { globals }) => (
    <MainPageWithATextField {...args} theme={globals.theme === 'light' ? 'light' : 'dark'} />
  ),
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)

    await user.keyboard('{Meta>}k{/Meta}')
    await expect(args.onOpenPalette).toHaveBeenCalledTimes(1)
    await user.keyboard('{Control>}k{/Control}')
    await expect(args.onOpenPalette).toHaveBeenCalledTimes(2)
    await user.keyboard('/')
    await expect(args.onOpenPalette).toHaveBeenCalledTimes(3)
    // Every shortcut opens the palette with an empty text.
    await expect(args.onOpenPalette).toHaveBeenNthCalledWith(3, '')

    // A Cyrillic layout gives another letter for the key K, so the place of the key counts.
    // On a Latin layout that has another letter at that place, the shortcut belongs to that letter.
    await fireEvent.keyDown(document.body, { key: 'л', code: 'KeyK', ctrlKey: true })
    await expect(args.onOpenPalette).toHaveBeenCalledTimes(4)
    await fireEvent.keyDown(document.body, { key: 'e', code: 'KeyK', ctrlKey: true })
    await expect(args.onOpenPalette).toHaveBeenCalledTimes(4)

    // Inside a text field the slash key writes its character, and the key K with Control still opens the palette.
    const textField = canvas.getByRole<HTMLInputElement>('textbox', { name: 'A text field of the story' })
    await user.click(textField)
    await user.keyboard('/')
    await expect(textField).toHaveValue('/')
    await expect(args.onOpenPalette).toHaveBeenCalledTimes(4)
    await user.keyboard('{Control>}k{/Control}')
    await expect(args.onOpenPalette).toHaveBeenCalledTimes(5)
    await expect(textField).toHaveValue('/')

    // A check box holds no typed text, so the slash key opens the palette there.
    canvas.getByRole('checkbox', { name: 'A check box of the story' }).focus()
    await user.keyboard('/')
    await expect(args.onOpenPalette).toHaveBeenCalledTimes(6)
  },
}

/** A layer beside the page, like the command palette, a sheet and the mapper stand beside it. */
function MainPageWithALayer(props: ComponentProps<typeof MainPage>) {
  const [isOpen, setIsOpen] = useState(false)
  const [hasOpener, setHasOpener] = useState(true)
  return (
    <>
      {hasOpener && (
        <button type="button" onClick={() => setIsOpen(true)}>
          Open a layer
        </button>
      )}
      <MainPage {...props} />
      <Dialog isOpen={isOpen} ariaLabel="A layer of the story" closesOnBackdrop onClose={() => setIsOpen(false)}>
        <button type="button" onClick={() => setHasOpener(false)}>
          Remove the control that opened the layer
        </button>
      </Dialog>
    </>
  )
}

export const TheShortcutsDoNothingWhileADialogIsOpen: Story = {
  render: (args, { globals }) => <MainPageWithALayer {...args} theme={globals.theme === 'light' ? 'light' : 'dark'} />,
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await user.click(canvas.getByRole('button', { name: 'Open a layer' }))
    await canvas.findByRole('dialog', { name: 'A layer of the story' })

    await user.keyboard('{Meta>}k{/Meta}')
    await user.keyboard('{Control>}k{/Control}')
    await user.keyboard('/')
    pasteText(PASTED_LINK)
    await expect(args.onOpenPalette).not.toHaveBeenCalled()

    // The same key opens the palette after the layer is closed.
    await user.keyboard('{Escape}')
    await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull())
    await user.keyboard('/')
    await expect(args.onOpenPalette).toHaveBeenCalledTimes(1)
  },
}

export const TheFocusGoesToTheCommandFieldWhenTheOpenerOfALayerIsGone: Story = {
  render: (args, { globals }) => <MainPageWithALayer {...args} theme={globals.theme === 'light' ? 'light' : 'dark'} />,
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const opener = canvas.getByRole('button', { name: 'Open a layer' })
    await user.click(opener)
    await canvas.findByRole('dialog', { name: 'A layer of the story' })
    await user.keyboard('{Escape}')
    // The control that opened the layer gets the focus back.
    await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull())
    await expect(opener).toHaveFocus()

    await user.click(opener)
    await canvas.findByRole('dialog', { name: 'A layer of the story' })
    await user.click(canvas.getByRole('button', { name: 'Remove the control that opened the layer' }))
    await user.keyboard('{Escape}')

    await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(canvas.getByRole('button', { name: /^Paste a link/ })).toHaveFocus())
  },
}

/**
 * The page, the command palette and a layer that a row of the palette opens, like the root component of the page
 * holds them. Every 'Add a source' control opens the palette with its followed series as the target.
 */
function MainPageWithAPalette(props: ComponentProps<typeof MainPage>) {
  const [palette, setPalette] = useState<PaletteState>({ isOpen: false, query: '', targetSeriesId: null })
  const [isLayerOpen, setIsLayerOpen] = useState(false)
  const followedSeries = props.state?.followedSeries ?? []
  const target = followedSeries.find((series) => series.seriesId === palette.targetSeriesId) ?? null
  return (
    <>
      <MainPage
        {...props}
        onAddSource={(seriesId) => {
          props.onAddSource(seriesId)
          setPalette({ isOpen: true, query: '', targetSeriesId: seriesId })
        }}
      />
      <CommandPalette
        isOpen={palette.isOpen}
        query={palette.query}
        chipText={getChipText(palette.query)}
        target={getPaletteTarget(target, () => POSTER_URL)}
        rows={buildPaletteRows(palette.query, followedSeries, () => POSTER_URL, NO_TORRENT_LIST, target)}
        onQueryChange={(query) => setPalette((current) => ({ ...current, query }))}
        onRun={() => setIsLayerOpen(true)}
        onClearTarget={() => setPalette((current) => ({ ...current, targetSeriesId: null }))}
        onClose={() => setPalette((current) => ({ ...current, isOpen: false }))}
      />
      <Dialog
        isOpen={isLayerOpen}
        ariaLabel="A layer that the row opened"
        closesOnBackdrop
        onClose={() => setIsLayerOpen(false)}
      >
        <button type="button">A control of the layer</button>
      </Dialog>
    </>
  )
}

/** The control opened the palette. The first row runs, its layer closes, and the focus returns to the control. */
async function expectFocusBackAfterTheLayerOfTheRow(
  canvas: StoryCanvas,
  user: Awaited<ReturnType<typeof getUser>>,
  opener: HTMLElement,
) {
  const palette = within(await findOpenDialog(canvas, 'Add or search'))
  await expect(palette.getByText('Adding a source to Paper Lanterns')).toBeVisible()
  await expect(palette.getByRole('button', { name: 'Search everything' })).toBeVisible()
  const selectedRow = palette.getByRole('option', { selected: true })
  await expect(selectedRow).toHaveTextContent('Search the providers for Paper Lanterns')

  await user.keyboard('{Enter}')

  await findOpenDialog(canvas, 'A layer that the row opened')
  await user.keyboard('{Escape}')
  await expectClosedWithFocusOn(canvas, opener)
}

export const TheButtonAddASourceOpensThePaletteForItsSeriesAndGetsTheFocusBack: Story = {
  render: (args, { globals }) => (
    <MainPageWithAPalette {...args} theme={globals.theme === 'light' ? 'light' : 'dark'} />
  ),
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const addSource = within(canvas.getByRole('article', { name: 'Paper Lanterns' })).getByRole('button', {
      name: 'Add a source',
    })

    await user.click(addSource)

    await expect(args.onAddSource).toHaveBeenCalledWith(202)
    await expectFocusBackAfterTheLayerOfTheRow(canvas, user, addSource)
  },
}

export const TheItemAddASourceOfTheCardMenuOpensThePaletteForItsSeriesAndTheMenuButtonGetsTheFocusBack: Story = {
  render: (args, { globals }) => (
    <MainPageWithAPalette {...args} theme={globals.theme === 'light' ? 'light' : 'dark'} />
  ),
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const card = within(canvas.getByRole('article', { name: 'Paper Lanterns' }))
    const menuButton = card.getByRole('button', { name: 'More actions for Paper Lanterns' })

    await user.click(menuButton)
    await user.click(card.getByRole('menuitem', { name: 'Add a source' }))

    await expect(args.onAddSource).toHaveBeenCalledWith(202)
    await expectFocusBackAfterTheLayerOfTheRow(canvas, user, menuButton)
  },
}

export const TheCardsThatNeedAttentionStandAtTheTop: Story = {
  play: async ({ canvas, globals }) => {
    // 'Paper Lanterns' has a source whose last check failed. 'Moonlit Harbor' downloads.
    // The last series is up to date.
    await expect(getCardTitles(canvas)).toEqual(['Paper Lanterns', 'Moonlit Harbor', 'Unknown series'])
    const count = within(getFilterButton(canvas, /Needs attention/)).getByText('1')
    if (globals.theme === 'dark') await expect(getComputedStyle(count).color).toBe(DARK_COLORS.warning)
  },
}

export const AFilterShowsTheCardsOfItsState: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await expect(getPressedFilter(canvas)).toHaveTextContent('All series')

    await user.click(getFilterButton(canvas, /Downloading/))

    await expect(args.onChangeFilter).toHaveBeenCalledWith('downloading')
    await expect(getCardTitles(canvas)).toEqual(['Moonlit Harbor'])
    await expect(getPressedFilter(canvas)).toHaveTextContent('Downloading')
    // The timeline keeps the lanes of every followed series.
    await expect(canvas.getAllByRole('rowheader')).toHaveLength(2)

    await user.click(getFilterButton(canvas, /Downloading/))

    await expect(getCardTitles(canvas)).toHaveLength(3)
    await expect(getPressedFilter(canvas)).toHaveTextContent('All series')
  },
}

export const AFilterThatMatchesNothing: Story = {
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)

    await user.click(getFilterButton(canvas, /Waiting for a source/))

    const list = within(canvas.getByRole('region', { name: 'Followed series' }))
    await expect(list.getByRole('heading', { level: 3, name: 'Nothing here' })).toBeVisible()
    await expect(list.getByText('No followed series matches this filter.')).toBeVisible()
    await expect(canvas.queryByRole('article')).toBeNull()

    await user.click(list.getByRole('button', { name: 'Show all series' }))

    await expect(getCardTitles(canvas)).toHaveLength(3)
    await expect(getPressedFilter(canvas)).toHaveTextContent('All series')
    // The button disappeared with its click. The focus is on the filter button, and the page did not scroll.
    await expect(getPressedFilter(canvas)).toHaveFocus()
    await expect(window.scrollY).toBe(0)
  },
}

export const AJumpFromATimelineEvent: Story = {
  tags: ['both-motion-settings'],
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const isMotionReduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    await user.click(getFilterButton(canvas, /Needs attention/))
    await expect(getCardTitles(canvas)).toEqual(['Paper Lanterns'])

    await user.click(canvas.getByRole('button', { name: /^Moonlit Harbor S01E06/ }))

    await expect(args.onJump).toHaveBeenCalledWith(101)
    await expect(getPressedFilter(canvas)).toHaveTextContent('All series')
    const card = canvas.getByRole('article', { name: 'Moonlit Harbor' })
    await expect(within(card).getByRole('heading', { level: 3 })).toHaveFocus()
    const flash = await waitFor(() => {
      const animation = findAnimation(card, isMotionReduced ? 'card-flash-without-fade' : 'card-flash')
      if (animation === undefined) throw new Error('The card does not flash.')
      return animation
    })
    await expect(flash.effect!.getComputedTiming().duration).toBe(1600)
    const topBar = canvas.getByRole('banner').getBoundingClientRect()
    await waitFor(() => expect(card.getBoundingClientRect().top).toBeLessThan(window.innerHeight - 100))
    await expect(card.getBoundingClientRect().top).toBeGreaterThanOrEqual(topBar.bottom)

    flash.finish()

    await waitFor(() => expect(args.onFlashEnd).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(findAnimation(card, flash.animationName)).toBeUndefined())
  },
}

export const AJumpScrollsTheCardUnderTheTopBar: Story = {
  args: {
    state: {
      ...STATE_ANSWER,
      // 'Amber Tide' is up to date, so its card stands under the two cards of the fixture that are not.
      // More cards stand under it, so the page can scroll its card to the top.
      followedSeries: [
        ...STATE_ANSWER.followedSeries,
        ...[11, 12, 13, 14, 15, 16].map((seriesId) => ({
          ...STATE_ANSWER.followedSeries[2]!,
          seriesId,
          title: `Glass Orchard ${seriesId}`,
        })),
        { ...STATE_ANSWER.followedSeries[0]!, seriesId: 707, title: 'Amber Tide', missingCodes: [], sources: [] },
      ],
    },
  },
  play: async ({ canvas, userEvent }) => {
    const card = canvas.getByRole('article', { name: 'Amber Tide' })
    await expect(getCardTitles(canvas).indexOf('Amber Tide')).toBe(2)
    await expect(card.getBoundingClientRect().top).toBeGreaterThan(600)

    await (await getUser(userEvent)).click(canvas.getByRole('button', { name: /^Amber Tide S01E06/ }))

    const topBar = canvas.getByRole('banner').getBoundingClientRect()
    await waitFor(() => expect(card.getBoundingClientRect().top).toBeCloseTo(topBar.bottom + 16, 0), { timeout: 4000 })
    await expect(within(card).getByRole('heading', { level: 3 })).toHaveFocus()
  },
}

export const TheFocusStaysOnAFilterButtonAfterNewData: Story = {
  // The last button gives the page a state answer in new objects and a clock that is 15 seconds later.
  render: (args, { globals }) => {
    const [pollCount, setPollCount] = useState(0)
    return (
      <>
        <MainPageStory
          {...args}
          state={pollCount === 0 ? args.state : structuredClone(args.state)}
          now={new Date(FIXTURE_NOW.getTime() + pollCount * 15000)}
          theme={globals.theme === 'light' ? 'light' : 'dark'}
        />
        <button type="button" onClick={() => setPollCount((count) => count + 1)}>
          Poll the service
        </button>
      </>
    )
  },
  play: async ({ canvas, userEvent }) => {
    const filterButton = getFilterButton(canvas, /Downloading/)
    await (await getUser(userEvent)).click(filterButton)
    await expect(filterButton).toHaveFocus()
    const pollButton = canvas.getByRole<HTMLButtonElement>('button', { name: 'Poll the service' })

    // Calls without a pointer, so that the focus stays on the filter button.
    pollButton.click()
    pollButton.click()

    await new Promise(requestAnimationFrame)
    await expect(filterButton).toHaveFocus()
    await expect(getPressedFilter(canvas)).toBe(filterButton)
    await expect(getCardTitles(canvas)).toEqual(['Moonlit Harbor'])
  },
}

export const TheLineAtTheCurrentTimeMovesWithTheClock: Story = {
  // The button moves only the clock of the page. The state answer stays the same object.
  render: (args, { globals }) => {
    const [hours, setHours] = useState(0)
    return (
      <>
        <MainPageStory
          {...args}
          now={new Date(FIXTURE_NOW.getTime() + hours * 3_600_000)}
          theme={globals.theme === 'light' ? 'light' : 'dark'}
        />
        <button type="button" onClick={() => setHours(6)}>
          Let six hours pass
        </button>
      </>
    )
  },
  play: async ({ canvas, userEvent }) => {
    const timeline = canvas.getByRole('region', { name: 'Release calendar' })
    const line = timeline.querySelector('.timeline-now')
    const today = canvas.getByRole('columnheader', { name: 'Today Oct 13' }).getBoundingClientRect()
    const getLineCenter = () => line!.getBoundingClientRect().left + 1
    // At 08:00 one third of the day has passed.
    await expect(getLineCenter()).toBeCloseTo(today.left + today.width / 3, 0)

    await userEvent.click(canvas.getByRole('button', { name: 'Let six hours pass' }))

    // At 14:00 the line stands at 14 of 24 parts of today's column.
    await waitFor(() => expect(getLineCenter()).toBeCloseTo(today.left + (today.width * 14) / 24, 0))
  },
}

export const FilledAt900: Story = {
  globals: { viewport: { value: 'width900', isRotated: false } },
  play: async ({ canvas }) => {
    await expect(window.innerWidth).toBe(900)
    // The box is 850 px wide inside: (850 px - 184 px of the title column) / 52 px is 12 day columns.
    await expect(canvas.getAllByRole('columnheader')).toHaveLength(13)
    await expect(canvas.getByRole('columnheader', { name: 'Today Oct 13' })).toBeVisible()
    await expect(document.documentElement.scrollWidth).toBe(900)
    await expect(getCardTitles(canvas)).toHaveLength(3)
  },
}

export const Below768: Story = {
  globals: { viewport: { value: 'width767', isRotated: false } },
  play: async ({ canvas }) => {
    await expect(window.innerWidth).toBe(767)
    const section = canvas.getByRole('region', { name: 'Release calendar' }).getBoundingClientRect()
    await expect([section.left, section.right]).toEqual([16, 751])
    const box = canvas.getByRole('group', { name: 'Release calendar' })
    // The title column shows only the poster, and the day columns fill the rest of the box.
    const label = canvas.getByRole('rowheader', { name: 'Moonlit Harbor' })
    await expect(label.getBoundingClientRect().width).toBe(60)
    await expect(label.getBoundingClientRect().left).toBe(box.getBoundingClientRect().left + box.clientLeft)
    await expect(canvas.getAllByRole('columnheader')).toHaveLength(1 + Math.floor((box.clientWidth - 60) / 52))
    await expect(canvas.getByRole('columnheader', { name: 'Today Oct 13' })).toBeVisible()
    await expect(document.documentElement.scrollWidth).toBe(767)
    await expect(within(label).getByRole('presentation')).toBeVisible()
    const card = within(canvas.getByRole('article', { name: 'Moonlit Harbor' }))
    const strip = card.getByRole('group', { name: /^Season 1/ }).getBoundingClientRect()
    await expect(strip.top).toBeGreaterThan(card.getByRole('heading', { level: 3 }).getBoundingClientRect().bottom)
  },
}

async function expectNoSmallTarget(canvas: StoryCanvas) {
  const targets = [...canvas.getAllByRole('button'), ...canvas.queryAllByRole('link')]
  const smallTargets = targets.filter((target) => {
    const box = target.getBoundingClientRect()
    return box.width < 24 || box.height < 24
  })
  await expect(targets.length).toBeGreaterThan(30)
  await expect(smallTargets.map((target) => target.getAttribute('aria-label') ?? target.textContent)).toEqual([])
}

export const NoInteractiveTargetIsSmallerThan24By24Px: Story = {
  args: { expandedKeys: new Set(['source-1', 'source-2', 'source-3', 'source-4']) },
  play: async ({ canvas }) => {
    finishAnimationsNamed('source-row-enter')
    await expectNoSmallTarget(canvas)
  },
}

export const NoSmallTargetAt320: Story = {
  args: { expandedKeys: new Set(['source-1', 'source-2', 'source-3', 'source-4']) },
  globals: { viewport: { value: 'width320', isRotated: false } },
  play: async ({ canvas }) => {
    finishAnimationsNamed('source-row-enter')
    await expectNoSmallTarget(canvas)
  },
}

export const ASecondJumpDuringTheHighlight: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const title = within(canvas.getByRole('article', { name: 'Moonlit Harbor' })).getByRole('heading', { level: 3 })
    await user.click(canvas.getByRole('button', { name: /^Moonlit Harbor S01E06/ }))
    await expect(title).toHaveFocus()

    // The second click comes while the card is still highlighted, and it takes the focus away from the title.
    await user.click(canvas.getByRole('button', { name: /^Moonlit Harbor S01E07/ }))

    await expect(args.onJump).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(title).toHaveFocus())
  },
}

export const AHighlightEndsWhenTheFilterHidesItsCard: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await user.click(canvas.getByRole('button', { name: /^Moonlit Harbor S01E06/ }))
    const card = canvas.getByRole('article', { name: 'Moonlit Harbor' })
    await expect(within(card).getByRole('heading', { level: 3 })).toHaveFocus()

    // The card leaves the list during its highlight, so it cannot report the end of its animation.
    await user.click(getFilterButton(canvas, /Needs attention/))
    await waitFor(() => expect(args.onFlashEnd).toHaveBeenCalledTimes(1))
    await user.click(getFilterButton(canvas, /All series/))

    // The card is back without a new highlight: the focus stays on the filter button, and the page does not scroll.
    await expect(getCardTitles(canvas)).toHaveLength(3)
    await expect(getFilterButton(canvas, /All series/)).toHaveFocus()
    await expect(findAnimation(canvas.getByRole('article', { name: 'Moonlit Harbor' }), 'card-flash')).toBeUndefined()
  },
}

/**
 * Hides one item behind its Undo toast. A press on 'Undo' brings the item back with the values that
 * the root component of the page sets at that moment.
 */
function MainPageWithAnUndoToast({ target, ...props }: ComponentProps<typeof MainPage> & { target: SeriesRemovalTarget }) {
  const [isUndone, setIsUndone] = useState(false)
  const [jump] = useState(target.kind === 'series' ? { seriesId: target.seriesId, count: 1 } : null)
  const [restoredSource] = useState(target.kind === 'source' ? { sourceId: target.sourceId } : null)
  const series = props.state!.followedSeries.find((item) => item.seriesId === target.seriesId)!
  const removal = { target, toastId: 1, isSent: false, lastStateRequestNumber: null }
  const toast = buildRemovalToast(series, target, () => setIsUndone(true), () => {})
  return (
    <MainPage
      {...props}
      hiddenItems={getHiddenItems(isUndone ? [] : [removal], 0)}
      toasts={isUndone ? [] : [{ ...toast, id: 1 }]}
      jump={isUndone ? jump : null}
      restoredSource={isUndone ? restoredSource : null}
    />
  )
}

function renderWithAnUndoToast(target: SeriesRemovalTarget): NonNullable<Story['render']> {
  return (args, { globals }) => (
    <MainPageWithAnUndoToast {...args} target={target} theme={globals.theme === 'light' ? 'light' : 'dark'} />
  )
}

function getToastStack() {
  // A toast enters with no opacity.
  finishAnimationsNamed('toast-enter')
  // The stack is drawn outside the canvas of the story.
  return within(document.body).getByRole('status', { name: 'Messages' })
}

function getLaneTitles(canvas: StoryCanvas) {
  const timeline = canvas.getByRole('region', { name: 'Release calendar' })
  return within(timeline)
    .queryAllByRole('rowheader')
    .map((lane) => lane.textContent)
}

const UNFOLLOW_OF_PAPER_LANTERNS: SeriesRemovalTarget = { kind: 'series', seriesId: 202 }

export const AFollowedSeriesThatIsHiddenDuringAnUndoTime: Story = {
  render: renderWithAnUndoToast(UNFOLLOW_OF_PAPER_LANTERNS),
  play: async ({ canvas }) => {
    // 'Paper Lanterns' has no card and no lane, and no filter button counts it.
    await expect(getCardTitles(canvas)).toEqual(['Moonlit Harbor', 'Unknown series'])
    await expect(getLaneTitles(canvas)).toEqual(['Moonlit Harbor'])
    await expect(getFilterTexts(canvas)).toEqual([
      'All series2',
      'Needs attention0',
      'Downloading1',
      'Waiting for a source0',
      'Up to date1',
    ])
    const stack = getToastStack()
    const message = 'Stopped following Paper Lanterns and its 2 sources. Files and torrents stay.'
    await expect(stack).toHaveTextContent(message)
    await expect(within(stack).getByRole('button', { name: 'Undo' })).toBeVisible()
  },
}

export const AHiddenSeriesIsNotCounted: Story = {
  args: { state: { ...STATE_ANSWER, followedSeries: [STATE_ANSWER.followedSeries[1]!] } },
  render: renderWithAnUndoToast(UNFOLLOW_OF_PAPER_LANTERNS),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('heading', { level: 3, name: 'No followed series yet' })).toBeVisible()
    await expect(canvas.getByText('No followed episode or movie has a known date.')).toBeVisible()
    await expect(getFilterTexts(canvas)[0]).toBe('All series0')
  },
}

export const ACardThatReturnsWithAJumpGetsTheFocusOnItsTitle: Story = {
  render: renderWithAnUndoToast(UNFOLLOW_OF_PAPER_LANTERNS),
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await expect(canvas.queryByRole('article', { name: 'Paper Lanterns' })).toBeNull()

    await user.click(within(getToastStack()).getByRole('button', { name: 'Undo' }))

    const card = await canvas.findByRole('article', { name: 'Paper Lanterns' })
    await expect(within(card).getByRole('heading', { level: 3 })).toHaveFocus()
    await expect(getCardTitles(canvas)).toEqual(['Paper Lanterns', 'Moonlit Harbor', 'Unknown series'])
    await expect(getLaneTitles(canvas)).toEqual(['Paper Lanterns', 'Moonlit Harbor'])
    await expect(getFilterTexts(canvas)[0]).toBe('All series3')
  },
}

const PAPER_LANTERNS = STATE_ANSWER.followedSeries[1]!
const THIRD_SOURCE = createSource({ id: 6, siteName: 'nyaa', label: 'nyaa', name: 'Paper Lanterns S02 WEB' })
const STATE_WITH_THREE_SOURCES = {
  ...STATE_ANSWER,
  followedSeries: [
    STATE_ANSWER.followedSeries[0]!,
    { ...PAPER_LANTERNS, sources: [...PAPER_LANTERNS.sources, THIRD_SOURCE] },
    STATE_ANSWER.followedSeries[2]!,
  ],
}
const REMOVAL_OF_THE_FIRST_SOURCE: SeriesRemovalTarget = { kind: 'source', sourceId: 2, seriesId: 202 }

/** The site tags of the source rows of the card 'Paper Lanterns'. With several sources a tag ends with the place number. */
function getSiteTagsOfPaperLanterns(canvas: StoryCanvas) {
  const card = within(canvas.getByRole('article', { name: 'Paper Lanterns' }))
  return within(card.getByRole('region', { name: 'Sources' }))
    .getAllByRole('listitem')
    .map((row) => within(row).getByText(/ #\d$/).textContent)
}

export const ASourceThatIsHiddenDuringAnUndoTime: Story = {
  args: { state: STATE_WITH_THREE_SOURCES },
  render: renderWithAnUndoToast(REMOVAL_OF_THE_FIRST_SOURCE),
  play: async ({ canvas }) => {
    // The source at the first place has no row, and the two other rows have the places 1 and 2.
    await expect(getSiteTagsOfPaperLanterns(canvas)).toEqual(['rutracker #1', 'nyaa #2'])
    const card = within(canvas.getByRole('article', { name: 'Paper Lanterns' }))
    await expect(card.queryByRole('button', { name: 'Paper Lanterns S02 1080p' })).toBeNull()
    await expect(card.getByText('2 topic sources')).toBeVisible()
    const stack = getToastStack()
    await expect(stack).toHaveTextContent('Deleted rutracker #1 from Paper Lanterns. Episodes that it downloaded stay.')
    await expect(within(stack).getByRole('button', { name: 'Undo' })).toBeVisible()
  },
}

export const UndoAfterASourceRemovalPutsTheFocusOnTheNameButton: Story = {
  args: { state: STATE_WITH_THREE_SOURCES },
  render: renderWithAnUndoToast(REMOVAL_OF_THE_FIRST_SOURCE),
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)

    await user.click(within(getToastStack()).getByRole('button', { name: 'Undo' }))

    await waitFor(() => expect(canvas.getByRole('button', { name: 'Paper Lanterns S02 1080p' })).toHaveFocus())
    await expect(getSiteTagsOfPaperLanterns(canvas)).toEqual(['rutracker #1', 'rutracker #2', 'nyaa #3'])
  },
}

export const UndoPutsTheFocusOnTheSectionTitleWhenTheFilterHidesTheCardOfTheSource: Story = {
  // 'Paper Lanterns' needs attention, so the filter 'Downloading' shows no card for it.
  args: { state: STATE_WITH_THREE_SOURCES, filter: 'downloading' },
  render: renderWithAnUndoToast(REMOVAL_OF_THE_FIRST_SOURCE),
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await expect(getCardTitles(canvas)).toEqual(['Moonlit Harbor'])

    await user.click(within(getToastStack()).getByRole('button', { name: 'Undo' }))

    await waitFor(() => expect(canvas.getByRole('heading', { level: 2, name: 'Followed series' })).toHaveFocus())
  },
}

function getCardMenuButton(canvas: StoryCanvas, title: string) {
  return canvas.getByRole('button', { name: `More actions for ${title}` })
}

export const StopFollowingMovesTheFocusToTheTitleOfTheNextCard: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)

    await user.click(getCardMenuButton(canvas, 'Paper Lanterns'))
    await user.click(canvas.getByRole('menuitem', { name: 'Stop following the series' }))

    await expect(args.onUnfollow).toHaveBeenCalledWith(202)
    await waitFor(() => expect(getCardTitles(canvas)).toEqual(['Moonlit Harbor', 'Unknown series']))
    const nextCard = canvas.getByRole('article', { name: 'Moonlit Harbor' })
    await expect(within(nextCard).getByRole('heading', { level: 3 })).toHaveFocus()
    await expect(getLaneTitles(canvas)).toEqual(['Moonlit Harbor'])
    await expect(getFilterTexts(canvas)[0]).toBe('All series2')
  },
}

export const StopFollowingTheLastCardMovesTheFocusToTheSectionTitle: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)

    await user.click(getCardMenuButton(canvas, 'Unknown series'))
    await user.click(canvas.getByRole('menuitem', { name: 'Stop following the series' }))

    await expect(args.onUnfollow).toHaveBeenCalledWith(909)
    await waitFor(() => expect(getCardTitles(canvas)).toEqual(['Paper Lanterns', 'Moonlit Harbor']))
    await expect(canvas.getByRole('heading', { level: 2, name: 'Followed series' })).toHaveFocus()
  },
}

export const RemovingASourceMovesTheFocusToAddASource: Story = {
  args: { state: STATE_WITH_THREE_SOURCES },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    // The entry of a row starts with no opacity.
    finishAnimationsNamed('source-row-enter')
    const card = within(canvas.getByRole('article', { name: 'Paper Lanterns' }))
    await expect(getSiteTagsOfPaperLanterns(canvas)).toEqual(['rutracker #1', 'rutracker #2', 'nyaa #3'])

    await user.click(card.getByRole('button', { name: 'More actions for the nyaa source' }))
    await user.click(card.getByRole('menuitem', { name: 'Delete this source' }))

    await expect(args.onRemoveSource).toHaveBeenCalledWith(6)
    await expect(args.onUnfollow).not.toHaveBeenCalled()
    await waitFor(() => expect(getSiteTagsOfPaperLanterns(canvas)).toEqual(['rutracker #1', 'rutracker #2']))
    await expect(card.getByText('2 topic sources')).toBeVisible()
    await expect(card.getByRole('button', { name: 'Add a source' })).toHaveFocus()
  },
}

export const RemovingTheLastSourceKeepsTheCardWithAnEmptySourcesBlock: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    // The entry of a row starts with no opacity.
    finishAnimationsNamed('source-row-enter')

    await user.click(canvas.getByRole('button', { name: 'More actions for the exampletracker source' }))
    await user.click(canvas.getByRole('menuitem', { name: 'Delete this source' }))

    await expect(args.onRemoveSource).toHaveBeenCalledWith(1)
    await expect(args.onUnfollow).not.toHaveBeenCalled()
    const card = within(canvas.getByRole('article', { name: 'Moonlit Harbor' }))
    const sources = within(card.getByRole('region', { name: 'Sources' }))
    await waitFor(() => expect(sources.queryAllByRole('listitem')).toEqual([]))
    await expect(card.getByText('0 topic sources')).toBeVisible()
    await expect(sources.getByRole('button', { name: 'Add a source' })).toHaveFocus()
  },
}

// The key names the episode 2 of season 2 of 'Paper Lanterns', which Sonarr has in the fixture.
const IMPORTED_CELL = { importedCellKeys: new Set(['202:S02E02']) }

export const OnlyTheCellThatWasJustImportedLands: Story = {
  args: IMPORTED_CELL,
  play: async ({ canvas, canvasElement }) => {
    const card = within(canvas.getByRole('article', { name: 'Paper Lanterns' }))
    await expect(await findAnimatedElements(canvasElement, 'episode-cell-land')).toEqual([
      card.getByRole('button', { name: /^S02E02/ }),
    ])
  },
}

export const ACellDoesNotLandAgainWhenItsCardReturns: Story = {
  args: IMPORTED_CELL,
  play: async ({ canvas, canvasElement, userEvent, args }) => {
    const user = await getUser(userEvent)
    await finishAnimation(canvasElement, 'episode-cell-land')
    await waitFor(() => expect(args.onLandingEnd).toHaveBeenCalledWith('202:S02E02'))

    // The filter removes the card of 'Paper Lanterns' from the list, and 'All series' creates it again.
    await user.click(getFilterButton(canvas, /Downloading/))
    await expect(getCardTitles(canvas)).toEqual(['Moonlit Harbor'])
    await user.click(getFilterButton(canvas, /All series/))

    await expect(getCardTitles(canvas)).toHaveLength(3)
    await expect(findAnimation(canvasElement, 'episode-cell-land')).toBeUndefined()
  },
}

export const ASourceRowDoesNotEnterAgainWhenItsCardReturns: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    const user = await getUser(userEvent)
    await expect(findAnimation(canvasElement, 'source-row-enter')).toBeUndefined()

    // The filter removes the cards of two series from the list, and 'All series' creates them again.
    await user.click(getFilterButton(canvas, /Downloading/))
    await expect(getCardTitles(canvas)).toEqual(['Moonlit Harbor'])
    await user.click(getFilterButton(canvas, /All series/))

    await expect(getCardTitles(canvas)).toHaveLength(3)
    await expect(findAnimation(canvasElement, 'source-row-enter')).toBeUndefined()
  },
}

export const ALandingEndsWhenTheFilterHidesItsCard: Story = {
  args: IMPORTED_CELL,
  play: async ({ canvas, canvasElement, userEvent, args }) => {
    const user = await getUser(userEvent)
    const [cell] = await findAnimatedElements(canvasElement, 'episode-cell-land')
    // The landing is paused, so that it cannot end before the filter hides the card.
    findAnimation(cell!, 'episode-cell-land')!.pause()

    // The card leaves the list during the landing, so its cell cannot report the end of the animation.
    await user.click(getFilterButton(canvas, /Downloading/))
    await waitFor(() => expect(args.onLandingEnd).toHaveBeenCalledWith('202:S02E02'))
    await user.click(getFilterButton(canvas, /All series/))

    await expect(getCardTitles(canvas)).toHaveLength(3)
    await expect(findAnimation(canvasElement, 'episode-cell-land')).toBeUndefined()
  },
}

const FOLLOWED_MOVIES = [
  createFollowedMovie({
    movieId: 707,
    title: 'Quiet Orbit',
    digitalRelease: '2026-10-14T00:00:00Z',
    file: ENGLISH_MOVIE_FILE,
    state: 'waitingForRussian',
  }),
  createFollowedMovie({ movieId: 808, title: 'Amber Signal', status: 'announced', digitalRelease: null, searchedAt: null }),
  createFollowedMovie({ movieId: 909, title: 'Copper Bell', file: { ...ENGLISH_MOVIE_FILE, subtitleLevel: 'unseen' }, state: 'subtitlesUnknown' }),
]

export const FollowedMoviesBelowTheFollowedSeries: Story = {
  args: { state: { ...STATE_ANSWER, followedMovies: FOLLOWED_MOVIES } },
  play: async ({ canvas }) => {
    const movies = canvas.getByRole('region', { name: 'Followed movies' })
    const series = canvas.getByRole('region', { name: 'Followed series' })
    // The movie section stands below the series section.
    await expect(series.compareDocumentPosition(movies) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const titles = within(movies)
      .getAllByRole('article')
      .map((card) => within(card).getByRole('heading', { level: 3 }).textContent)
    await expect(titles).toEqual(['Amber Signal', 'Copper Bell', 'Quiet Orbit'])
    // The movie section has no filter bar. The one filter bar belongs to the series.
    await expect(within(movies).queryByRole('group', { name: 'Filter series' })).toBeNull()
    await expect(canvas.getAllByRole('group', { name: 'Filter series' })).toHaveLength(1)
    // The calendar has a lane for each movie with a digital release date. The movie that is out already stands last, and the movie without a date has none.
    const timeline = canvas.getByRole('region', { name: 'Release calendar' })
    await expect(within(timeline).getAllByRole('rowheader').map((label) => label.textContent)).toEqual([
      'Quiet Orbit',
      'Paper Lanterns',
      'Moonlit Harbor',
      'Copper Bell',
    ])
  },
}

export const AJumpFromAMovieMark: Story = {
  args: { state: { ...STATE_ANSWER, followedMovies: FOLLOWED_MOVIES } },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)

    await user.click(canvas.getByRole('button', { name: /^Quiet Orbit, release/ }))

    await expect(args.onJumpToMovie).toHaveBeenCalledWith(707)
    const card = canvas.getByRole('article', { name: 'Quiet Orbit' })
    await expect(within(card).getByRole('heading', { level: 3 })).toHaveFocus()
    await waitFor(() => expect(card.getBoundingClientRect().top).toBeLessThan(window.innerHeight - 100))
    await waitFor(() => expect(findAnimation(card, 'card-flash') ?? findAnimation(card, 'card-flash-without-fade')).toBeDefined())
  },
}

export const AnUnfollowedMovieLeavesTheCalendarWithItsCard: Story = {
  args: {
    state: { ...STATE_ANSWER, followedMovies: FOLLOWED_MOVIES },
    hiddenItems: { ...getHiddenItems([], 0), movieIds: new Set([707]) },
  },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole('article', { name: 'Quiet Orbit' })).toBeNull()
    await expect(canvas.queryByRole('button', { name: /^Quiet Orbit, release/ })).toBeNull()
    await expect(canvas.queryByRole('rowheader', { name: 'Quiet Orbit' })).toBeNull()
  },
}

export const NoMovieSectionWhenMoviesAreOff: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole('region', { name: 'Followed movies' })).toBeNull()
  },
}

export const NoFollowedMovie: Story = {
  args: { state: { ...STATE_ANSWER, followedMovies: [] } },
  play: async ({ canvas }) => {
    const movies = canvas.getByRole('region', { name: 'Followed movies' })
    await expect(within(movies).getByRole('heading', { name: 'No followed movies' })).toBeVisible()
  },
}

const IPHONE_VISIT: InstallState = { device: 'ios', isInstalled: false, isSecureContext: true, canPrompt: false, isBannerHidden: false }
const INSTALL_BANNER_TITLE = 'Ongoarr can run as an app on this device.'

function getInstallBanner(canvas: StoryCanvas): HTMLElement {
  return canvas.getByText(INSTALL_BANNER_TITLE).closest<HTMLElement>('[role="note"]')!
}

export const FirstVisitFromAnIPhoneShowsTheInstallBanner: Story = {
  args: { install: IPHONE_VISIT },
  play: async ({ canvas, globals }) => {
    const banner = getInstallBanner(canvas)
    await expect(banner).toBeVisible()
    await expect(within(banner).getByRole('button', { name: 'How to install' }).getBoundingClientRect().height).toBeGreaterThanOrEqual(40)
    await expect(within(banner).getByRole('button', { name: 'Dismiss' }).getBoundingClientRect().height).toBeGreaterThanOrEqual(40)
    if (globals.theme === 'dark') {
      await expect(getComputedStyle(banner).backgroundColor).toBe(DARK_COLORS.downloadingTint)
      await expect(getComputedStyle(banner.querySelector('.icon')!).color).toBe(DARK_COLORS.downloading)
    }
  },
}

export const InstallBannerInTheLightTheme: Story = {
  ...FirstVisitFromAnIPhoneShowsTheInstallBanner,
  globals: { theme: 'light', viewport: { value: 'width1440', isRotated: false } },
}

export const InstallBannerWrapsOnTheNarrowestPhone: Story = {
  args: { install: IPHONE_VISIT },
  globals: { viewport: { value: 'width320', isRotated: false } },
  play: async ({ canvas }) => {
    const banner = getInstallBanner(canvas)
    await expect(banner.getBoundingClientRect().left).toBeGreaterThanOrEqual(0)
    await expect(banner.getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth)
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
    // The title needs more than one line at this width.
    await expect(canvas.getByText(INSTALL_BANNER_TITLE).getBoundingClientRect().height).toBeGreaterThan(24)
    await expect(within(banner).getByRole('button', { name: 'How to install' }).getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth)
  },
}

export const ClosingTheInstallBannerHidesItForGood: Story = {
  args: { install: IPHONE_VISIT },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await user.click(within(getInstallBanner(canvas)).getByRole('button', { name: 'Dismiss' }))

    await expect(args.onHideInstallBanner).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(canvas.queryByText(INSTALL_BANNER_TITLE)).toBeNull())
    await expect(canvas.queryByRole('dialog', { name: 'Install as app' })).toBeNull()
  },
}

export const HowToInstallOpensTheStepsAndHidesTheBanner: Story = {
  args: { install: IPHONE_VISIT },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await user.click(within(getInstallBanner(canvas)).getByRole('button', { name: 'How to install' }))

    const dialog = within(await findOpenDialog(canvas, 'Install as app'))
    await expect(dialog.getAllByRole('listitem')).toHaveLength(3)
    await expect(args.onHideInstallBanner).toHaveBeenCalledTimes(1)
    await expect(canvas.queryByText(INSTALL_BANNER_TITLE)).toBeNull()

    await user.keyboard('{Escape}')

    // The button of the banner is gone, so the focus goes to the command field.
    await waitFor(() => expect(canvas.queryByRole('dialog', { name: 'Install as app' })).toBeNull())
    await waitFor(() => expect(canvas.getByRole('button', { name: /^Paste a link/ })).toHaveFocus())
  },
}

export const AlreadyHiddenInstallBannerStaysHidden: Story = {
  args: { install: { ...IPHONE_VISIT, isBannerHidden: true } },
  play: async ({ canvas }) => {
    await expect(canvas.queryByText(INSTALL_BANNER_TITLE)).toBeNull()
  },
}

export const NoInstallBannerOnAComputer: Story = {
  args: { install: { ...IPHONE_VISIT, device: 'other' } },
  play: async ({ canvas }) => {
    await expect(canvas.queryByText(INSTALL_BANNER_TITLE)).toBeNull()
  },
}

export const NoInstallBannerInTheInstalledApp: Story = {
  args: { install: { ...IPHONE_VISIT, isInstalled: true } },
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.queryByText(INSTALL_BANNER_TITLE)).toBeNull()
    const user = await getUser(userEvent)

    await user.click(canvas.getByRole('button', { name: 'Settings' }))

    await expect(args.onOpenSettings).toHaveBeenCalledTimes(1)
  },
}

export const TheInstallButtonStartsTheInstallOfTheBrowserAndClosesTheSteps: Story = {
  args: { install: { ...IPHONE_VISIT, device: 'android', canPrompt: true } },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await user.click(within(getInstallBanner(canvas)).getByRole('button', { name: 'How to install' }))

    await user.click(within(await findOpenDialog(canvas, 'Install as app')).getByRole('button', { name: 'Install' }))

    await expect(args.onPromptInstall).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(canvas.queryByRole('dialog', { name: 'Install as app' })).toBeNull())
  },
}

const NEWER_RELEASE = { version: '0.1.3', url: 'https://github.com/dankochetov/ongoarr/releases/tag/v0.1.3' }
const RELEASE_BANNER_TITLE = 'Ongoarr 0.1.3 is available.'

function getReleaseBanner(canvas: StoryCanvas): HTMLElement {
  return canvas.getByText(RELEASE_BANNER_TITLE).closest<HTMLElement>('[role="note"]')!
}

export const ANewerReleaseShowsTheReleaseBanner: Story = {
  args: { state: { ...STATE_ANSWER, newerRelease: NEWER_RELEASE } },
  play: async ({ canvas }) => {
    const banner = getReleaseBanner(canvas)
    await expect(banner).toBeVisible()
    const link = within(banner).getByRole('link', { name: 'Release notes' })
    await expect(link).toHaveAttribute('href', NEWER_RELEASE.url)
    await expect(link).toHaveAttribute('target', '_blank')
    await expect(link).toHaveAttribute('rel', 'noreferrer')
    await expect(within(banner).getByRole('button', { name: 'Dismiss' })).toBeVisible()
  },
}

export const NoNewerReleaseShowsNoReleaseBanner: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.queryByText(/is available\./)).toBeNull()
  },
}

export const HidingTheReleaseBannerStoresItsVersion: Story = {
  args: { state: { ...STATE_ANSWER, newerRelease: NEWER_RELEASE } },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await user.click(within(getReleaseBanner(canvas)).getByRole('button', { name: 'Dismiss' }))

    await expect(args.onHideReleaseBanner).toHaveBeenCalledTimes(1)
    await expect(args.onHideReleaseBanner).toHaveBeenCalledWith('0.1.3')
    await waitFor(() => expect(canvas.queryByText(RELEASE_BANNER_TITLE)).toBeNull())
  },
}

export const AHiddenReleaseStaysHidden: Story = {
  args: { state: { ...STATE_ANSWER, newerRelease: NEWER_RELEASE }, hiddenReleaseVersion: '0.1.3' },
  play: async ({ canvas }) => {
    await expect(canvas.queryByText(RELEASE_BANNER_TITLE)).toBeNull()
  },
}

export const ADifferentReleaseShowsTheBannerAgain: Story = {
  args: {
    state: { ...STATE_ANSWER, newerRelease: { ...NEWER_RELEASE, version: '0.1.4' } },
    hiddenReleaseVersion: '0.1.3',
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Ongoarr 0.1.4 is available.')).toBeVisible()
  },
}

export const TheReleaseBannerReplacesTheInstallBanner: Story = {
  args: { state: { ...STATE_ANSWER, newerRelease: NEWER_RELEASE }, install: IPHONE_VISIT },
  play: async ({ canvas }) => {
    await expect(getReleaseBanner(canvas)).toBeVisible()
    await expect(canvas.queryByText(INSTALL_BANNER_TITLE)).toBeNull()
  },
}

export const ReleaseBannerWrapsOnTheNarrowestPhone: Story = {
  ...ANewerReleaseShowsTheReleaseBanner,
  globals: { viewport: { value: 'width320', isRotated: false } },
  play: async ({ canvas }) => {
    const banner = getReleaseBanner(canvas)
    await expect(banner.getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth)
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
  },
}
