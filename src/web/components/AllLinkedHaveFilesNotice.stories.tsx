import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import type { PreviewAnswer } from '../api'
import { expectNotCovered, findOpenDialog, getRowControls } from '../stories/assertions'
import {
  PREVIEW_WITH_UNMAPPED_FOLDER,
  SEASON_FOLDERS_PREVIEW,
  SERIES_LIST,
  createLoadedMapper,
} from '../stories/preview-fixture'
import { useIsNarrow } from '../use-is-narrow'
import { AllLinkedHaveFilesNotice } from './AllLinkedHaveFilesNotice'
import { MapperScreen } from './MapperScreen'

const TITLE = 'The mapping holds nothing that Sonarr is missing'
const MAPPER_NAME = 'Map files to episodes of Moonlit Harbor'

const meta = {
  title: 'Composites/AllLinkedHaveFilesNotice',
  component: AllLinkedHaveFilesNotice,
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'width1440', isRotated: false } },
} satisfies Meta<typeof AllLinkedHaveFilesNotice>

export default meta
type Story = StoryObj<typeof meta>

const ignoreAction = () => {}

/** The mapper with the rows of a preview. The mapper decides whether it shows the notice. */
function MapperWithRows({ preview }: { preview: PreviewAnswer }) {
  const isNarrow = useIsNarrow()
  return (
    <MapperScreen
      state={createLoadedMapper(preview)}
      seriesList={SERIES_LIST}
      sourceCount={0}
      expandedKeys={new Set<string>()}
      isNarrow={isNarrow}
      onPickSeries={ignoreAction}
      onRetry={ignoreAction}
      onLaterPreview={ignoreAction}
      onChangeSeries={ignoreAction}
      onToggleDetails={ignoreAction}
      onAction={ignoreAction}
      onDownload={ignoreAction}
      onClose={ignoreAction}
      discardQuestion={null}
      onAskToDiscard={ignoreAction}
      onAnswerQuestion={ignoreAction}
      onQuestionEnd={ignoreAction}
    />
  )
}

function createMapperStory(preview: PreviewAnswer) {
  return { render: () => <MapperWithRows preview={preview} /> }
}

export const Visible: Story = {
  play: async ({ canvas }) => {
    const notice = canvas.getByRole('note')
    await expect(within(notice).getByText(TITLE)).toBeVisible()
    // The text points to the numbering control and to the range action.
    const message =
      'Every linked episode already has a file. If these files hold other episodes, change the numbering, ' +
      'or select them and map them from another episode.'
    await expect(within(notice).getByText(message)).toBeVisible()
    await expect(canvas.queryByRole('button')).toBeNull()
  },
}

export const NotRenderedWhenALinkedEpisodeIsMissing: Story = {
  // The files 08 and 09 of the fixture are linked to missing episodes.
  ...createMapperStory(SEASON_FOLDERS_PREVIEW),
  play: async ({ canvas }) => {
    await findOpenDialog(canvas, MAPPER_NAME)
    await expect(canvas.getByRole('region', { name: 'Torrent' })).toBeVisible()
    await expect(canvas.queryByRole('note')).toBeNull()
    await expect(canvas.queryByText(TITLE)).toBeNull()
  },
}

const FILES_WITHOUT_LINK = PREVIEW_WITH_UNMAPPED_FOLDER.files.filter(({ video }) => video?.episodes.length === 0)

export const NotRenderedWhenNoFileIsLinked: Story = {
  ...createMapperStory({ ...PREVIEW_WITH_UNMAPPED_FOLDER, files: FILES_WITHOUT_LINK }),
  play: async ({ canvas }) => {
    await findOpenDialog(canvas, MAPPER_NAME)
    // The six videos are an extra and five unmapped files.
    await expect(canvas.getByRole('button', { name: 'All 6' })).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Not mapped 5' })).toBeVisible()
    await expect(canvas.queryByRole('note')).toBeNull()
  },
}

export const PlaceAboveTheRowsAndUnderTheToolsBar: Story = {
  ...createMapperStory(PREVIEW_WITH_UNMAPPED_FOLDER),
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas }) => {
    await findOpenDialog(canvas, MAPPER_NAME)
    const noticeBox = canvas.getByRole('note').getBoundingClientRect()
    // Below 768 px the notice has 16 px of padding at each side of the window.
    await expect([noticeBox.left, noticeBox.right]).toEqual([16, 359])
    const tools = [
      canvas.getByRole('group', { name: 'Show files' }),
      canvas.getByRole('group', { name: 'Select files to download' }),
      canvas.getByRole('button', { name: 'Undo' }),
    ]
    const getToolsBottom = () => Math.max(...tools.map((tool) => tool.getBoundingClientRect().bottom))
    await expect(getToolsBottom()).toBeLessThanOrEqual(noticeBox.top)
    const getTreeTop = () => canvas.getByRole('region', { name: 'Torrent' }).getBoundingClientRect().top
    await expect(getTreeTop()).toBeGreaterThanOrEqual(noticeBox.bottom)
    const gapToTools = noticeBox.top - getToolsBottom()

    // Below 768 px the tools bar, the notice and the rows scroll as one area. The area shows the last row at its end,
    // and the notice still stands under the tools bar, at the same distance, and above the rows.
    const { checkbox } = getRowControls(canvas, 'Staff talk [1080p].mkv')
    checkbox.scrollIntoView({ block: 'end' })
    await expectNotCovered(checkbox)
    const scrolledNoticeBox = canvas.getByRole('note').getBoundingClientRect()
    await expect(scrolledNoticeBox.top - getToolsBottom()).toBeCloseTo(gapToTools, 1)
    await expect(getTreeTop()).toBeGreaterThanOrEqual(scrolledNoticeBox.bottom)
  },
}
