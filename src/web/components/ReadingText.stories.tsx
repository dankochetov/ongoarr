import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'
import { ReadingText } from './ReadingText'

const meta = {
  title: 'Primitives/ReadingText',
  component: ReadingText,
  args: { readNumbers: [45], absoluteNumbers: [45], digitCount: 2 },
} satisfies Meta<typeof ReadingText>

export default meta
type Story = StoryObj<typeof meta>

const EPISODE_CODE = /S\d+E\d+/i

export const BareNumberWithALink: Story = {
  // The highest read number of the torrent has three digits.
  args: { digitCount: 3 },
  play: async ({ canvasElement }) => {
    await expect(canvasElement).toHaveTextContent(/^045, #45$/)
  },
}

export const SeveralNumbers: Story = {
  args: { readNumbers: [1, 2], absoluteNumbers: [1, 2] },
  play: async ({ canvasElement }) => {
    await expect(canvasElement).toHaveTextContent(/^01-02, #1-#2$/)
  },
}

export const NameWithAnExplicitCode: Story = {
  args: { readNumbers: [], absoluteNumbers: [45] },
  play: async ({ canvasElement }) => {
    await expect(canvasElement).toHaveTextContent(/^#45$/)
  },
}

export const LinkChangedByHand: Story = {
  // The name carries the number 3, and the owner linked the file to the episode with the absolute number 27.
  args: { readNumbers: [3], absoluteNumbers: [27] },
  play: async ({ canvasElement }) => {
    await expect(canvasElement).toHaveTextContent(/^03, #27$/)
  },
}

export const ReadNumberWithoutALink: Story = {
  args: { readNumbers: [13], absoluteNumbers: [] },
  play: async ({ canvasElement }) => {
    await expect(canvasElement).toHaveTextContent(/^13$/)
  },
}

export const NoReadNumberAndNoLink: Story = {
  args: { readNumbers: [], absoluteNumbers: [] },
  play: async ({ canvasElement }) => {
    await expect(canvasElement).toBeEmptyDOMElement()
  },
}

export const LinkToASpecial: Story = {
  // A special has no absolute number.
  args: { readNumbers: [2], absoluteNumbers: [] },
  play: async ({ canvasElement }) => {
    await expect(canvasElement).toHaveTextContent(/^02$/)
  },
}

export const HoldsNoEpisodeCode: Story = {
  // A file with the episodes S01E12 and S02E01, which cross a season end.
  args: { readNumbers: [12, 13], absoluteNumbers: [12, 13] },
  play: async ({ canvasElement }) => {
    await expect(canvasElement).toHaveTextContent(/^12-13, #12-#13$/)
    await expect(canvasElement).not.toHaveTextContent(EPISODE_CODE)
  },
}
