import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, waitFor, within } from 'storybook/test'
import { getRealUser, getUser } from '../stories/assertions'
import { POSTER_URL } from '../stories/posters'
import {
  ENGLISH_MOVIE_FILE,
  FIXTURE_NOW,
  atLocalTime,
  createCandidate,
  createFollowedMovie,
  createJob,
} from '../stories/state-fixture'
import { FollowedMovieCard } from './FollowedMovieCard'

const meta = {
  title: 'Composites/FollowedMovieCard',
  component: FollowedMovieCard,
  args: {
    movie: createFollowedMovie(),
    now: FIXTURE_NOW,
    posterUrl: POSTER_URL,
    busyKeys: new Set<string>(),
    onFindRelease: fn(),
    onUnfollow: fn(),
    onOpenDetail: fn(),
    onRetryFailedJob: fn(),
    onDownloadCandidate: fn(),
    onDismissCandidate: fn(async () => true),
  },
  decorators: [(Story) => <div style={{ maxWidth: 1040 }}>{Story()}</div>],
  beforeEach: async () => {
    // The real pointer rests where the story before left it, and a pointer over a menu item changes its look.
    await (await getRealUser())?.unhover(document.body)
  },
} satisfies Meta<typeof FollowedMovieCard>

export default meta
type Story = StoryObj<typeof meta>

export const AnnouncedMovie: Story = {
  args: { movie: createFollowedMovie({ status: 'announced', digitalRelease: null, searchedAt: null }) },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Waiting for a release')).toBeVisible()
    await expect(canvas.getByText('Announced')).toBeVisible()
    await expect(canvas.getByText('Searches start when the movie is in cinemas.')).toBeVisible()
    await expect(canvas.queryByText(/Searched daily/)).toBeNull()
  },
}

export const ReleasedMovieWithoutAFile: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Released')).toBeVisible()
    await expect(canvas.getByText('Searched daily. Last search 2 h ago.')).toBeVisible()
    await expect(canvas.getByText('Digital release on 29 Sep 2026.')).toBeVisible()
    await expect(canvas.getByText('Radarr has no file of this movie.')).toBeVisible()
  },
}

export const RadarrSentNoFacts: Story = {
  args: { movie: createFollowedMovie({ title: null, year: null, status: null, digitalRelease: null, file: null }) },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Radarr sent no facts about this movie.')).toBeVisible()
    await expect(canvas.queryByText('Waiting for a release')).toBeNull()
    await expect(canvas.queryByText(/Searches start|Searched daily/)).toBeNull()
    await expect(canvas.queryByText('Radarr has no file of this movie.')).toBeNull()
  },
}

export const TheMenuHasTwoItemsAndTheCardHasNoCheckNow: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await expect(canvas.queryByRole('button', { name: 'Check now' })).toBeNull()

    await user.click(canvas.getByRole('button', { name: 'More actions for Quiet Orbit' }))

    await expect(canvas.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Find a release',
      'Stop following the movie',
    ])

    await user.click(canvas.getByRole('menuitem', { name: 'Find a release' }))
    await user.click(canvas.getByRole('button', { name: 'More actions for Quiet Orbit' }))
    await user.click(canvas.getByRole('menuitem', { name: 'Stop following the movie' }))

    await expect(args.onFindRelease).toHaveBeenCalledWith(707)
    await expect(args.onUnfollow).toHaveBeenCalledWith(707)
  },
}

export const AFileWithEnglishSubtitles: Story = {
  args: { movie: createFollowedMovie({ file: ENGLISH_MOVIE_FILE, state: 'waitingForRussian' }) },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Has a file with English subtitles. Waiting for Russian subtitles.')).toBeVisible()
    const fileRow = canvas.getByText('File').closest('p')!
    await expect(within(fileRow).getByText('1080p')).toBeVisible()
    await expect(within(fileRow).getByText('English subtitles only')).toBeVisible()
    // A movie with a file has no line about the daily search.
    await expect(canvas.queryByText(/Searched daily/)).toBeNull()
  },
}

const FAILED_MOVIE_JOB = createJob({
  id: 6,
  seriesId: null,
  seriesTitle: null,
  movieId: 707,
  movieTitle: 'Quiet Orbit',
  codes: [],
  state: 'failed',
  failedStep: 'download',
  message: 'The torrent was removed from qBittorrent.',
  needsAttention: true,
  updatedAt: atLocalTime(2026, 10, 13, 7, 0),
})

export const TheLastDownloadFailed: Story = {
  args: { movie: createFollowedMovie({ state: 'attention', needsAttention: true, jobs: [FAILED_MOVIE_JOB] }) },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await expect(canvas.getByText('The last download failed')).toBeVisible()
    await expect(canvas.getByText('The torrent was removed from qBittorrent.')).toBeVisible()

    await user.click(canvas.getByRole('button', { name: 'Retry the download' }))

    await expect(args.onRetryFailedJob).toHaveBeenCalledWith(FAILED_MOVIE_JOB)
  },
}

export const Downloading: Story = {
  args: {
    movie: createFollowedMovie({
      state: 'downloading',
      jobs: [
        { ...FAILED_MOVIE_JOB, state: 'downloading', failedStep: null, message: null, progress: 0.42, needsAttention: false },
      ],
    }),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Downloading')).toBeVisible()
    const bar = canvas.getByRole('progressbar', { name: 'Download of Quiet Orbit' })
    await expect(bar).toHaveAttribute('aria-valuenow', '42')
  },
}

export const TheTitleOpensTheDetailPage: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const link = canvas.getByRole('link', { name: 'Quiet Orbit' })
    await expect(link).toHaveAttribute('href', '/library/movies/707')

    await user.click(link)

    await expect(args.onOpenDetail).toHaveBeenCalledWith(707)
  },
}

export const NarrowWidth: Story = {
  globals: { viewport: { value: 'width320', isRotated: false } },
  args: { movie: createFollowedMovie({ file: ENGLISH_MOVIE_FILE, state: 'waitingForRussian' }) },
  play: async () => {
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
  },
}

const RUSSIAN_CANDIDATE = createCandidate({
  id: 41,
  provider: 'kinozal',
  title: 'Тихая орбита / Quiet Orbit / 2026 / СТ / WEB-DL (2160p)',
  topicUrl: 'https://kinozal.example/details.php?id=990041',
  coveredCodes: [],
})
const ENGLISH_CANDIDATE = createCandidate({
  id: 42,
  title: 'Тихая орбита / Quiet Orbit [2026, фантастика, WEB-DL 1080p] Sub (Eng) + Original Eng',
  topicUrl: 'https://rutracker.example/forum/viewtopic.php?t=990042',
  coveredCodes: [],
  facts: {
    ...createCandidate().facts,
    subtitleLevel: { value: 'englishOnly', state: 'assumed', origin: 'rutracker tag Sub (Eng)' },
  },
})
const REPLACEMENT_OF_THE_ENGLISH_FILE = {
  episode: null,
  isBetter: true,
  from: { subtitleLevel: 'englishOnly', resolution: 1080 },
  to: { subtitleLevel: 'knownRussian', resolution: 1080 },
} as const
const MOVIE_WITH_CANDIDATES = createFollowedMovie({ candidates: [RUSSIAN_CANDIDATE, ENGLISH_CANDIDATE] })

type StoryCanvas = Parameters<NonNullable<Story['play']>>[0]['canvas']

function getCandidateRows(canvas: StoryCanvas): HTMLElement[] {
  return within(canvas.getByRole('region', { name: 'Candidates' })).getAllByRole('listitem')
}

export const DownloadOnACandidateOfAMovieWithoutAFile: Story = {
  args: { movie: MOVIE_WITH_CANDIDATES },
  play: async ({ canvas, userEvent, args }) => {
    const rows = getCandidateRows(canvas)
    await expect(rows).toHaveLength(2)
    await expect(rows[0]).toHaveTextContent(/^kinozal/)
    for (const row of rows) await expect(within(row).getByText('Adds the movie.')).toBeVisible()
    await expect(canvas.queryByRole('button', { name: 'Replace' })).toBeNull()
    await expect(canvas.getByRole('region', { name: 'Candidates' })).toHaveTextContent('Download one or dismiss it.')

    await userEvent.click(within(rows[1]!).getByRole('button', { name: 'Download' }))

    await expect(args.onDownloadCandidate).toHaveBeenCalledWith(707, 42)
  },
}

export const ReplaceOnACandidateOfAMovieWithAFile: Story = {
  args: {
    movie: createFollowedMovie({
      file: ENGLISH_MOVIE_FILE,
      state: 'waitingForRussian',
      candidates: [RUSSIAN_CANDIDATE],
    }),
  },
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.queryByRole('button', { name: 'Download' })).toBeNull()
    await expect(canvas.getByRole('region', { name: 'Candidates' })).toHaveTextContent(
      'Replace the file with one or dismiss it.',
    )

    await userEvent.click(canvas.getByRole('button', { name: 'Replace' }))

    await expect(args.onDownloadCandidate).toHaveBeenCalledWith(707, 41)
  },
}

export const DismissRemovesTheCandidateRow: Story = {
  args: { movie: MOVIE_WITH_CANDIDATES },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const [first, second] = getCandidateRows(canvas)

    await user.click(within(first!).getByRole('button', { name: 'Dismiss' }))

    await expect(args.onDismissCandidate).toHaveBeenCalledWith(41)
    await expect(first).not.toBeInTheDocument()
    await expect(getCandidateRows(canvas)).toEqual([second])
    // The button left with its row, so the focus is on the title of the card.
    await waitFor(() => expect(canvas.getByRole('heading', { level: 3 })).toHaveFocus())

    // The last candidate takes the block with it.
    await user.click(within(second!).getByRole('button', { name: 'Dismiss' }))

    await expect(canvas.queryByRole('region', { name: 'Candidates' })).toBeNull()
  },
}

export const ARefusedDismissBringsTheCandidateBack: Story = {
  args: { movie: MOVIE_WITH_CANDIDATES, onDismissCandidate: fn(async () => false) },
  play: async ({ canvas, userEvent, args }) => {
    const [first] = getCandidateRows(canvas)

    await userEvent.click(within(first!).getByRole('button', { name: 'Dismiss' }))

    await expect(args.onDismissCandidate).toHaveBeenCalledWith(41)
    await waitFor(() => expect(getCandidateRows(canvas)).toHaveLength(2))
  },
}

export const NoCandidatesBlockWithoutACandidate: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole('region', { name: 'Candidates' })).toBeNull()
  },
}

export const TheHintNamesTheBetterCandidateAndTakesNoAction: Story = {
  args: {
    movie: createFollowedMovie({
      file: ENGLISH_MOVIE_FILE,
      state: 'waitingForRussian',
      candidates: [{ ...RUSSIAN_CANDIDATE, replacements: [REPLACEMENT_OF_THE_ENGLISH_FILE], isBetterThanFile: true }],
    }),
  },
  play: async ({ canvas, userEvent, args }) => {
    const [row] = getCandidateRows(canvas)
    await expect(within(row!).getByText('Replaces the file: English subtitles to Russian subtitles.')).toBeVisible()
    const hint = canvas.getByText(/^A candidate is better than a file in the library\./).closest('[role="note"]') as HTMLElement
    await expect(hint).toBeVisible()
    await expect(hint).toHaveTextContent('To replace the file, press Replace on the candidate.')
    await expect(within(hint).queryAllByRole('listitem')).toEqual([])
    await expect(within(hint).queryAllByRole('button')).toEqual([])
    await expect(within(hint).queryAllByRole('link')).toEqual([])

    await userEvent.click(hint)

    await expect(args.onDownloadCandidate).not.toHaveBeenCalled()
    await expect(args.onFindRelease).not.toHaveBeenCalled()
    await expect(args.onDismissCandidate).not.toHaveBeenCalled()
  },
}
