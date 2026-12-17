import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'
import { Tag } from './Tag'

const meta = {
  title: 'Primitives/Tag',
  component: Tag,
} satisfies Meta<typeof Tag>

export default meta
type Story = StoryObj<typeof meta>

export const Site: Story = { args: { kind: 'site', text: 'Exampletracker' } }

export const SiteWithRank: Story = {
  args: { kind: 'site', text: 'exampletracker', rank: 2 },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('exampletracker #2')).toBeVisible()
  },
}

export const LinkKind: Story = { args: { kind: 'linkKind', text: 'exampletracker topic' } }

export const Best: Story = { args: { kind: 'best', text: 'Covers everything' } }

export const CodeInSonarrLook: Story = {
  args: { kind: 'code', text: 'S02E03', status: 'have' },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('S02E03')).toBeVisible()
    await expect(canvas.getByText(', In Sonarr')).toBeInTheDocument()
  },
}

export const CodeDashedLook: Story = {
  args: { kind: 'code', text: 'S02E04', status: 'upcoming' },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(', Not aired yet')).toBeInTheDocument()
  },
}

export const CodeMissingLook: Story = {
  args: { kind: 'code', text: 'S02E05', status: 'missing' },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(', Missing')).toBeInTheDocument()
  },
}

export const NoteWithFileCount: Story = { args: { kind: 'note', text: '2 files' } }

export const NoteSecondVersion: Story = { args: { kind: 'note', text: 'Second version' } }

export const NoteBadTone: Story = { args: { kind: 'note', tone: 'bad', text: '2 selected' } }

export const NoteGetTone: Story = {
  args: { kind: 'note', tone: 'get', icon: 'download', text: 'Downloads' },
  play: async ({ canvas }) => {
    // The icon stands for the text, and assistive technology reads the text as the name of the icon.
    await expect(canvas.getByRole('img', { name: 'Downloads' })).toBeVisible()
  },
}
