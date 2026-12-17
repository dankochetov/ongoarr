import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import type { ComponentProps } from 'react'
import { expect, fn, waitFor } from 'storybook/test'
import { formatSize } from '../formats'
import { getMapperTitle } from '../mapper-state'
import { expectWhileHovered, getUser } from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import { FAILING_POSTER_URL, POSTER_URL } from '../stories/posters'
import { PREVIEW_ANSWER } from '../stories/preview-fixture'
import { MapperHead } from './MapperHead'

type MapperHeadStoryProps = Omit<ComponentProps<typeof MapperHead>, 'titleId'>

function MapperHeadStory({ isNameInFull: isNameInFullAtStart, onToggleName, ...head }: MapperHeadStoryProps) {
  const [isNameInFull, setIsNameInFull] = useState(isNameInFullAtStart)
  return (
    <MapperHead
      {...head}
      titleId="mapper-head-story-title"
      isNameInFull={isNameInFull}
      onToggleName={() => {
        onToggleName()
        setIsNameInFull(!isNameInFull)
      }}
    />
  )
}

const SERIES_TITLE = 'Moonlit Harbor'
const FILE_NAME = 'Moonlit Harbor S01.torrent'
const LONG_RELEASE_NAME =
  'Moonlit.Harbor.S01.1080p.WEB-DL.AAC2.0.H.264.Dual.Audio.With.Subtitles.And.Fonts.' +
  'And.Every.Other.Word.That.A.Release.Group.Can.Add.To.The.Name.Of.A.Torrent.Until.It.Fills.Two.Lines-ExampleGroup'

const WITHOUT_PREVIEW_DATA = {
  title: getMapperTitle('loading', SERIES_TITLE),
  releaseName: undefined,
  totalSizeText: undefined,
  fileCount: undefined,
  infoHash: undefined,
  topicLink: undefined,
}

const meta = {
  title: 'Composites/MapperHead',
  component: MapperHeadStory,
  args: {
    title: getMapperTitle('loaded', SERIES_TITLE),
    smallLabel: FILE_NAME,
    posterUrl: undefined,
    releaseName: PREVIEW_ANSWER.releaseName,
    isNameInFull: false,
    totalSizeText: formatSize(PREVIEW_ANSWER.totalSize),
    fileCount: PREVIEW_ANSWER.fileCount,
    infoHash: PREVIEW_ANSWER.infoHash,
    topicLink: PREVIEW_ANSWER.topicUrl ?? undefined,
    onToggleName: fn(),
    onChangeSeries: fn(),
    onClose: fn(),
  },
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'width1440', isRotated: false } },
} satisfies Meta<typeof MapperHeadStory>

export default meta
type Story = StoryObj<typeof meta>

function getReleaseName(canvas: StoryCanvas, name = PREVIEW_ANSWER.releaseName) {
  return canvas.getByRole('button', { name })
}

async function expectTitle(canvas: StoryCanvas, title: string) {
  await expect(canvas.getByRole('heading', { level: 2, name: title })).toBeVisible()
}

export const WithoutPreviewData: Story = {
  args: WITHOUT_PREVIEW_DATA,
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.getByText(FILE_NAME)).toBeVisible()
    await expectTitle(canvas, SERIES_TITLE)
    // The Close button is the only control.
    await expect(canvas.getAllByRole('button')).toHaveLength(1)
    await expect(canvas.queryByRole('term')).toBeNull()
    await expect(canvas.queryByRole('link')).toBeNull()

    await (await getUser(userEvent)).click(canvas.getByRole('button', { name: 'Close' }))
    await expect(args.onClose).toHaveBeenCalledTimes(1)
  },
}

export const WithPreviewData: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await expect(getReleaseName(canvas)).toBeVisible()
    await expect(canvas.getByText('4.3 GB')).toBeVisible()

    await (await getUser(userEvent)).click(canvas.getByRole('button', { name: 'Change series' }))
    await expect(args.onChangeSeries).toHaveBeenCalledTimes(1)
    await expect(args.onClose).not.toHaveBeenCalled()
  },
}

export const WithAPoster: Story = {
  args: { posterUrl: POSTER_URL },
  play: async ({ canvas }) => {
    // The poster has no name for assistive technology, because the title beside it names the series.
    const poster = canvas.getByRole<HTMLImageElement>('presentation')
    await waitFor(() => expect(poster.naturalWidth).toBeGreaterThan(0))
    await expect(poster.getBoundingClientRect().width).toBe(40)
  },
}

export const APosterThatFailsToLoad: Story = {
  args: { posterUrl: FAILING_POSTER_URL },
  play: async ({ canvas }) => {
    await waitFor(() => expect(canvas.queryByRole('presentation')).toBeNull())
    // Without the image the small label starts at the padding of 24 px.
    await expect(canvas.getByText(FILE_NAME).getBoundingClientRect().left).toBe(24)
  },
}

export const ReleaseNameOnOneLine: Story = {
  args: { releaseName: LONG_RELEASE_NAME },
  play: async ({ canvas }) => {
    const name = getReleaseName(canvas, LONG_RELEASE_NAME)
    await expect(name).toHaveAttribute('aria-expanded', 'false')
    // One line of 18 px inside a target of 24 px. The end of the name is cut with an ellipsis.
    await expect(name.getBoundingClientRect().height).toBe(24)
    await expect(name.scrollWidth).toBeGreaterThan(name.clientWidth)
    await expect(getComputedStyle(name).textOverflow).toBe('ellipsis')
    // The full name is readable under the pointer.
    await expect(name).toHaveAttribute('title', LONG_RELEASE_NAME)
    await expect(getComputedStyle(name).textDecorationLine).toBe('none')
    await expectWhileHovered(name, async () => {
      await expect(getComputedStyle(name).textDecorationLine).toBe('underline')
    })
  },
}

export const ReleaseNameInFullAfterAPress: Story = {
  args: { releaseName: LONG_RELEASE_NAME },
  globals: { viewport: { value: 'width900', isRotated: false } },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const name = getReleaseName(canvas, LONG_RELEASE_NAME)

    await user.click(name)

    await expect(args.onToggleName).toHaveBeenCalledTimes(1)
    await expect(name).toHaveAttribute('aria-expanded', 'true')
    // The name wraps and nothing of it is cut.
    await expect(name.getBoundingClientRect().height).toBeGreaterThan(24)
    await expect(name.scrollWidth).toBe(name.clientWidth)

    await user.click(name)

    await expect(name).toHaveAttribute('aria-expanded', 'false')
    await expect(name.getBoundingClientRect().height).toBe(24)
  },
}

export const Facts: Story = {
  play: async ({ canvas }) => {
    // Each value stands with its caption: the total size with the number of files, and the start of the info hash.
    await expect(canvas.getAllByRole('term').map((caption) => caption.textContent)).toEqual([
      '6 files',
      'Info hash',
      'Topic',
    ])
    await expect(canvas.getAllByRole('definition').map((value) => value.textContent)).toEqual([
      '4.3 GB',
      '89abcdef01',
      'Open the topic',
    ])
    const link = canvas.getByRole('link', { name: 'Open the topic' })
    await expect(link).toHaveAttribute('href', 'https://exampletracker.org/forum/viewtopic.php?t=640001')
    await expect(link).toHaveAttribute('target', '_blank')
  },
}

export const FactsWithoutATopicLink: Story = {
  args: { topicLink: undefined },
  play: async ({ canvas }) => {
    await expect(canvas.getAllByRole('definition').map((value) => value.textContent)).toEqual(['4.3 GB', '89abcdef01'])
    await expect(canvas.queryByRole('link')).toBeNull()
  },
}

export const FactsOfATorrentWithOneFile: Story = {
  args: { fileCount: 1 },
  play: async ({ canvas }) => {
    await expect(canvas.getAllByRole('term')[0]).toHaveTextContent(/^1 file$/)
  },
}

export const FactsAt1024: Story = {
  globals: { viewport: { value: 'width1024', isRotated: false } },
  play: async ({ canvas }) => {
    await expect(window.innerWidth).toBe(1024)
    await expect(canvas.getByText('89abcdef01')).toBeVisible()
  },
}

export const FactsHiddenAt1023AndBelow: Story = {
  globals: { viewport: { value: 'width1023', isRotated: false } },
  play: async ({ canvas }) => {
    await expect(window.innerWidth).toBe(1023)
    await expect(canvas.queryByRole('definition')).toBeNull()
    await expect(canvas.queryByRole('link')).toBeNull()
    // The release name and the buttons stay.
    await expect(getReleaseName(canvas)).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Change series' })).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Close' })).toBeVisible()
  },
}

export const ALongFileNameStaysOnOneLine: Story = {
  args: { smallLabel: `${LONG_RELEASE_NAME}.torrent` },
  play: async ({ canvas }) => {
    const label = canvas.getByText(`${LONG_RELEASE_NAME}.torrent`)
    // One line of 12 px with the line height of 1.5. The end of the name is cut with an ellipsis.
    await expect(label.getBoundingClientRect().height).toBe(18)
    await expect(label.scrollWidth).toBeGreaterThan(label.clientWidth)
    await expect(getComputedStyle(label).textOverflow).toBe('ellipsis')
    await expect(canvas.getByRole('button', { name: 'Close' }).getBoundingClientRect().right).toBeLessThanOrEqual(1440)
  },
}

export const Below768: Story = {
  args: { posterUrl: POSTER_URL },
  globals: { viewport: { value: 'width767', isRotated: false } },
  play: async ({ canvas }) => {
    // The head shows no poster here, and the title is smaller.
    await expect(canvas.queryByRole('presentation')).toBeNull()
    await expect(canvas.getByText(FILE_NAME).getBoundingClientRect().left).toBe(16)
    await expect(getComputedStyle(canvas.getByRole('heading', { level: 2 })).fontSize).toBe('16px')
  },
}

export const PosterAt768: Story = {
  args: { posterUrl: POSTER_URL },
  globals: { viewport: { value: 'width768', isRotated: false } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('presentation')).toBeVisible()
    await expect(getComputedStyle(canvas.getByRole('heading', { level: 2 })).fontSize).toBe('20px')
  },
}

export const NothingLeavesTheHeadAt320: Story = {
  args: { releaseName: LONG_RELEASE_NAME, posterUrl: POSTER_URL },
  globals: { viewport: { value: 'width320', isRotated: false } },
  play: async ({ canvas }) => {
    await expect(document.documentElement.scrollWidth).toBe(320)
    await expect(canvas.getByRole('button', { name: 'Close' }).getBoundingClientRect().right).toBeLessThanOrEqual(320)
  },
}

export const At320TheTitleUsesTheWidthOfTheHead: Story = {
  globals: { viewport: { value: 'width320', isRotated: false } },
  play: async ({ canvas }) => {
    const title = canvas.getByRole('heading', { level: 2 }).getBoundingClientRect()
    const changeSeries = canvas.getByRole('button', { name: 'Change series' }).getBoundingClientRect()
    const close = canvas.getByRole('button', { name: 'Close' }).getBoundingClientRect()
    // 'Change series' stands under the titles, so the titles share the row only with the close button.
    await expect(changeSeries.top).toBeGreaterThanOrEqual(title.bottom)
    await expect(changeSeries.left).toBeLessThan(title.right)
    await expect(close.right).toBeLessThanOrEqual(304)
    await expect(close.left - title.left).toBeGreaterThan(220)
    await expect(document.documentElement.scrollWidth).toBe(320)
  },
}

export const TitleInTheSeriesPickerStep: Story = {
  args: { ...WITHOUT_PREVIEW_DATA, title: getMapperTitle('seriesPicker', null) },
  play: async ({ canvas }) => expectTitle(canvas, 'Which series is this?'),
}

export const SeriesTitleDuringTheLoading: Story = {
  args: { ...WITHOUT_PREVIEW_DATA, posterUrl: POSTER_URL },
  play: async ({ canvas }) => expectTitle(canvas, 'Moonlit Harbor'),
}

export const TitleInTheMappingStep: Story = {
  play: async ({ canvas }) => expectTitle(canvas, 'Map files to episodes of Moonlit Harbor'),
}

export const TitleOfASeriesWithoutATitle: Story = {
  args: { ...WITHOUT_PREVIEW_DATA, title: getMapperTitle('loading', null) },
  play: async ({ canvas }) => expectTitle(canvas, 'Unknown series'),
}

export const SmallLabelWithTheLinkKind: Story = {
  args: { smallLabel: 'rutracker topic' },
  play: async ({ canvas, globals }) => {
    const label = canvas.getByText('rutracker topic')
    await expect(label).toBeVisible()
    // The small label has the accent tone and shows a file name as it is written.
    await expect(getComputedStyle(label).textTransform).toBe('none')
    if (globals.theme === 'dark') await expect(getComputedStyle(label).color).toBe(DARK_COLORS.accent)
  },
}

export const SmallLabelForATorrentInQbittorrent: Story = {
  args: { smallLabel: 'Torrent in qBittorrent' },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Torrent in qBittorrent')).toBeVisible()
  },
}

export const SmallLabelWithTheNameOfTheTorrentFile: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Moonlit Harbor S01.torrent')).toBeVisible()
  },
}

export const SmallLabelForASearchResult: Story = {
  args: { smallLabel: 'ExampleIndexer release' },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('ExampleIndexer release')).toBeVisible()
  },
}

export const SmallLabelForASource: Story = {
  args: { smallLabel: 'Preview' },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Preview')).toBeVisible()
  },
}

export const DisabledInABusyMapper: Story = {
  args: { isDisabled: true },
  play: async ({ canvas, userEvent, args }) => {
    const buttons = canvas.getAllByRole('button')
    await expect(buttons.map((button) => button.textContent || button.getAttribute('aria-label'))).toEqual([
      PREVIEW_ANSWER.releaseName,
      'Change series',
      'Close',
    ])
    for (const button of buttons) {
      await expect(button).toBeDisabled()
      await userEvent.click(button)
    }
    await expect(args.onToggleName).not.toHaveBeenCalled()
    await expect(args.onChangeSeries).not.toHaveBeenCalled()
    await expect(args.onClose).not.toHaveBeenCalled()
  },
}
