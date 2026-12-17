import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'
import { NumberingLine } from './NumberingLine'

const S09E01 = { code: 'S09E01', absoluteNumber: 168 }

const meta = {
  title: 'Primitives/NumberingLine',
  component: NumberingLine,
  args: { numbering: 'automatic', origin: 'releaseName', season: 2 },
} satisfies Meta<typeof NumberingLine>

export default meta
type Story = StoryObj<typeof meta>

export const AutomaticFromTheReleaseName: Story = {
  play: async ({ canvas }) => {
    await expect(
      canvas.getByText('Bare numbers are episodes of season 2. The season comes from the release name.'),
    ).toBeVisible()
  },
}

export const AutomaticFromAFolder: Story = {
  args: { origin: 'folder' },
  play: async ({ canvas }) => {
    const line = canvas.getByText(
      "The season of a bare number comes from a 'Season N' word of a folder or of a file name.",
    )
    await expect(line).toBeVisible()
    // The season can differ from file to file, so the line names no season number.
    await expect(line).not.toHaveTextContent(/\d/)
  },
}

export const AutomaticFromTheSource: Story = {
  args: { origin: 'source' },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByText('Bare numbers are episodes of season 2. The season is the single season of the source.'),
    ).toBeVisible()
  },
}

export const AutomaticFromTheAnimeIdLists: Story = {
  args: { origin: 'idLists' },
  play: async ({ canvas }) => {
    const line = canvas.getByText(
      'Bare numbers are episodes of the anime season of the release. The anime id lists give the TVDB episode of each number.',
    )
    await expect(line).toBeVisible()
  },
}

export const AutomaticWithoutASeason: Story = {
  args: { origin: 'noSeasonFound', season: undefined },
  play: async ({ canvas }) => {
    const line = canvas.getByText(
      'Bare numbers are absolute numbers that count from the first episode of the series. No season was found.',
    )
    await expect(line).toBeVisible()
    // The line does not say whether Sonarr sent these numbers.
    await expect(line).not.toHaveTextContent('Sonarr')
  },
}

export const SeasonChosenByTheOwner: Story = {
  args: { numbering: 'season', origin: 'yourChoice', season: 3 },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByText('Bare numbers are episodes of season 3. This numbering is your choice.'),
    ).toBeVisible()
  },
}

export const SeasonOfAReleaseSearch: Story = {
  args: { numbering: 'season', origin: 'releaseSearch', season: 2 },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByText('Bare numbers are episodes of season 2. This numbering comes from the release search.'),
    ).toBeVisible()
  },
}

export const AbsoluteNumbersChosenByTheOwner: Story = {
  args: { numbering: 'absolute', origin: 'yourChoice', startEpisode: S09E01 },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByText(
        'Bare numbers are absolute numbers that count from the start episode S09E01 #168. This numbering is your choice.',
      ),
    ).toBeVisible()
  },
}

export const StoredNumberingThatTheOwnerChose: Story = {
  args: { numbering: 'season', origin: 'source', season: 3 },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByText('Bare numbers are episodes of season 3. This numbering comes from the source.'),
    ).toBeVisible()
  },
}

export const StoredNumberingThatAutomaticFound: Story = {
  // Without a season 'Automatic' finds the absolute numbers that count from the first episode of the series.
  args: { numbering: 'absolute', origin: 'source', startEpisode: { code: 'S01E01', absoluteNumber: 1 } },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByText(
        'Bare numbers are absolute numbers that count from the start episode S01E01 #1. This numbering comes from the source.',
      ),
    ).toBeVisible()
  },
}

export const Below768Px: Story = {
  args: { numbering: 'absolute', origin: 'yourChoice', startEpisode: S09E01 },
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas }) => {
    const line = canvas.getByText(/^Bare numbers are absolute numbers/)
    const box = line.getBoundingClientRect()
    // The line of 18 px wraps to more lines and stays inside the window of 375 px.
    await expect(box.height).toBeGreaterThanOrEqual(36)
    await expect(box.right).toBeLessThanOrEqual(375)
    await expect(document.documentElement.scrollWidth).toBe(375)
  },
}
