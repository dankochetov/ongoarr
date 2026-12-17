import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, waitFor } from 'storybook/test'
import { applyPreviewResult, getFollowSwitch, openMapper } from '../mapper-state'
import type { MapperState } from '../mapper-state'
import { getUser, pressBehindTheMapper } from '../stories/assertions'
import {
  MAPPER_SCREEN_CALLBACKS,
  MapperScreenStory,
  findMapperWithRows,
  renderMapperScreen,
} from '../stories/mapper-screen'
import { MAPPER_LOADED, PREVIEW_ANSWER, createCountingPreview, createLoadedMapper } from '../stories/preview-fixture'
import { FollowSwitch } from './FollowSwitch'

const NAME = 'Add as a source for Moonlit Harbor'
const HELP = 'The service checks this topic and downloads new episodes.'
const ALREADY_A_SOURCE_TEXT =
  'This topic is already a source of Paper Lanterns. Turn off "Add as a source" to download from it.'

/** What the mapper state derives for the switch of a mapper with rows, for the series 'Moonlit Harbor'. */
function getFacts(state: MapperState, sourceCount: number) {
  if (state.step.kind !== 'loaded') throw new Error('The mapper shows no rows.')
  return getFollowSwitch(state.step, 'Moonlit Harbor', sourceCount)!
}

const meta = {
  title: 'Composites/FollowSwitch',
  component: FollowSwitch,
  args: { ...getFacts(MAPPER_LOADED, 0), onChange: fn() },
} satisfies Meta<typeof FollowSwitch>

export default meta
type Story = StoryObj<typeof meta>

const IN_THE_MAPPER = {
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'width1440', isRotated: false } },
} as const

export const OnForAFollowedContinuingSeriesWithNoSources: Story = {
  ...IN_THE_MAPPER,
  // The series is followed, continuing and without sources. The preview has a topic link, so the topic can be followed.
  render: renderMapperScreen(MAPPER_LOADED),
  play: async ({ canvas }) => {
    await findMapperWithRows(canvas)
    const control = canvas.getByRole('switch', { name: NAME })
    await expect(control).toBeChecked()
    await expect(control).toBeEnabled()
    await expect(control).toHaveAccessibleDescription(HELP)
  },
}

export const OffForAFollowedSeriesThatEnded: Story = {
  ...IN_THE_MAPPER,
  render: renderMapperScreen(createLoadedMapper({ ...PREVIEW_ANSWER, seriesStatus: 'ended' })),
  play: async ({ canvas, userEvent }) => {
    await findMapperWithRows(canvas)
    const control = canvas.getByRole('switch', { name: NAME })
    await expect(control).not.toBeChecked()
    await expect(control).toBeEnabled()

    await (await getUser(userEvent)).click(control)

    await expect(control).toBeChecked()
  },
}

export const AbsentForASeriesThatIsNotFollowed: Story = {
  ...IN_THE_MAPPER,
  render: renderMapperScreen(createLoadedMapper({ ...PREVIEW_ANSWER, isSeriesFollowed: false })),
  play: async ({ canvas }) => {
    await findMapperWithRows(canvas)
    // The footer still holds its facts and the confirm button.
    await expect(canvas.getByRole('button', { name: 'Download 1 episode' })).toBeVisible()
    await expect(canvas.queryByRole('switch')).toBeNull()
  },
}

export const Off: Story = {
  args: { isChecked: false },
  play: async ({ canvas, userEvent, args }) => {
    const control = canvas.getByRole('switch', { name: NAME })
    await expect(control).not.toBeChecked()

    await userEvent.click(control)

    await expect(args.onChange).toHaveBeenCalledWith(true)
  },
}

export const HelpForASeriesWithNoSources: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const control = canvas.getByRole('switch', { name: NAME })
    await expect(control).toHaveAccessibleDescription(HELP)
    await expect(canvas.getByText(HELP)).toBeVisible()

    await userEvent.click(control)

    await expect(args.onChange).toHaveBeenCalledWith(false)
  },
}

export const SeriesAlreadyFollowed: Story = {
  args: getFacts(MAPPER_LOADED, 2),
  play: async ({ canvas }) => {
    const control = canvas.getByRole('switch', { name: 'Add as a source for Moonlit Harbor' })
    await expect(control).toBeChecked()
    await expect(control).toHaveAccessibleDescription(
      'Moonlit Harbor has 2 sources. Each new episode downloads from the source that has it first. ' +
        'A tie goes to the source with the higher priority, and then to the source with the higher rank.',
    )
  },
}

const MAGNET_URL = 'magnet:?xt=urn:btih:89abcdef0123456789abcdef0123456789abcdef'
const MAGNET_MAPPER = openMapper(1, { kind: 'magnet', url: MAGNET_URL }, 101)
const { requestNumber } = MAGNET_MAPPER
const LOADED_MAGNET_MAPPER = applyPreviewResult(MAGNET_MAPPER, 1, requestNumber, { answer: PREVIEW_ANSWER })!

export const PreviewFromAMagnetLinkWithAKnownTopicLink: Story = {
  ...IN_THE_MAPPER,
  // The comment of the torrent gave the topic link, so the preview answer says that the topic can be followed.
  render: renderMapperScreen(LOADED_MAGNET_MAPPER),
  play: async ({ canvas }) => {
    const mapper = await findMapperWithRows(canvas)
    await expect(mapper).toHaveTextContent('Magnet link')
    const control = canvas.getByRole('switch', { name: NAME })
    await expect(control).toBeEnabled()
    await expect(control).toBeChecked()
  },
}

const REASON = 'The torrent has no topic link and no download link to check.'

export const OffAndDisabledWithoutATopicLinkAndADownloadLink: Story = {
  args: getFacts(createLoadedMapper(createCountingPreview({ kind: 'automatic' })), 0),
  play: async ({ canvas, userEvent, args }) => {
    const control = canvas.getByRole('switch', { name: NAME })
    await expect(control).not.toBeChecked()
    await expect(control).toBeDisabled()
    await expect(control).toHaveAccessibleDescription(REASON)
    await expect(canvas.getByText(REASON)).toBeVisible()

    await userEvent.click(control)

    await expect(args.onChange).not.toHaveBeenCalled()
  },
}

export const ATopicThatIsASourceOfAnotherFollowedSeries: Story = {
  ...IN_THE_MAPPER,
  render: () => <MapperScreenStory {...MAPPER_SCREEN_CALLBACKS} refusalText={ALREADY_A_SOURCE_TEXT} />,
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await findMapperWithRows(canvas)
    const control = canvas.getByRole('switch', { name: NAME })
    // The page knows only the sources of the chosen series, so the switch is on and enabled before the request.
    await expect(control).toBeChecked()
    await expect(control).toBeEnabled()

    await user.click(canvas.getByRole('button', { name: 'Download 1 episode' }))
    pressBehindTheMapper(canvas, 'Let the download be refused')

    // The server refused the request and named the series. The switch stays enabled, so the owner can turn it off.
    await expect(await canvas.findByRole('alert')).toHaveTextContent(ALREADY_A_SOURCE_TEXT)
    await expect(control).toBeEnabled()
    await user.click(control)
    await expect(control).not.toBeChecked()
  },
}

export const NotRenderedInTheMapperOfAnExistingSource: Story = {
  ...IN_THE_MAPPER,
  render: renderMapperScreen(createLoadedMapper({ ...PREVIEW_ANSWER, sourceId: 4 })),
  play: async ({ canvas }) => {
    await findMapperWithRows(canvas)
    // The footer still holds its facts and the confirm button.
    await expect(canvas.getByRole('button', { name: 'Download 1 episode' })).toBeVisible()
    await expect(canvas.queryByRole('switch')).toBeNull()
  },
}

export const DisabledInABusyMapper: Story = {
  ...IN_THE_MAPPER,
  render: renderMapperScreen(MAPPER_LOADED),
  play: async ({ canvas, userEvent }) => {
    await findMapperWithRows(canvas)
    const control = canvas.getByRole('switch', { name: NAME })
    await expect(control).toBeEnabled()

    await (await getUser(userEvent)).click(canvas.getByRole('button', { name: 'Download 1 episode' }))

    await canvas.findByRole('button', { name: 'Starting' })
    await expect(control).toBeDisabled()
    // The switch keeps its value and its help text, because the topic can still be followed.
    await expect(control).toBeChecked()
    await expect(control).toHaveAccessibleDescription(HELP)

    pressBehindTheMapper(canvas, 'Let the download be refused')
    await waitFor(() => expect(control).toBeEnabled())
  },
}
