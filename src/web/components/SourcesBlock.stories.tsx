import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fn, waitFor, within } from 'storybook/test'
import { getBusyKey } from '../actions'
import type { Source } from '../api'
import { findAnimation, finishAnimationsNamed, getUser } from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import { FIXTURE_NOW, createSource } from '../stories/state-fixture'
import { SourcesBlock } from './SourcesBlock'

const FIRST = createSource({ id: 11, siteName: 'rutracker', label: 'rutracker', name: 'Paper Lanterns S02 1080p' })
const SECOND = createSource({ id: 12, siteName: 'exampletracker', name: 'Paper Lanterns Season 2 720p' })
const THIRD = createSource({
  id: 13,
  siteName: 'files',
  label: 'files',
  name: 'Paper Lanterns - batch',
  topicUrl: null,
})

const meta = {
  title: 'Composites/SourcesBlock',
  component: SourcesBlock,
  args: {
    seriesId: 202,
    sources: [FIRST, SECOND, THIRD],
    nyaa: null,
    expandedKeys: new Set<string>(),
    busyKeys: new Set<string>(),
    shownSourceIds: null,
    now: FIXTURE_NOW,
    onAddSource: fn(),
    onToggleDetails: fn(),
    onPauseToggle: fn(),
    onSavePriority: fn(async (_sourceId: number, _priority: number) => true),
    onSaveNyaaPriority: fn(async (_seriesId: number, _priority: number) => true),
    onToggleNyaa: fn(),
    onOpenMapper: fn(),
    onCheckSource: fn(),
    onMoveSource: fn(),
    onCopyLink: fn(),
    onRemoveSource: fn(),
  },
  decorators: [(Story) => <div style={{ width: 720 }}>{Story()}</div>],
  globals: { viewport: { value: 'width1440', isRotated: false } },
} satisfies Meta<typeof SourcesBlock>

export default meta
type Story = StoryObj<typeof meta>

export const HeadingHelperTextAndButton: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.getByRole('heading', { level: 4, name: 'Sources' })).toBeVisible()
    const button = canvas.getByRole('button', { name: 'Add a source' })
    // A quiet button has no border and no fill.
    await expect(getComputedStyle(button).backgroundColor).toBe('rgba(0, 0, 0, 0)')
    await expect(button.getBoundingClientRect().height).toBe(36)

    await userEvent.click(button)

    await expect(args.onAddSource).toHaveBeenCalledTimes(1)
  },
}

export const OneSource: Story = {
  args: { sources: [FIRST] },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByText('Add a second topic to get each new episode from the tracker that has it first.'),
    ).toBeVisible()
    await expect(canvas.getAllByRole('listitem')).toHaveLength(1)
  },
}

export const SeveralSources: Story = {
  play: async ({ canvas }) => {
    await expect(
      canvas.getByText(
        'Each new episode downloads from the source that has it first. A tie goes to the source with the higher priority, and then to the source with the higher rank.',
      ),
    ).toBeVisible()
  },
}

export const HeadWrapsOnASmallWidth: Story = {
  decorators: [(Story) => <div style={{ width: 300 }}>{Story()}</div>],
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas }) => {
    const helper = canvas.getByText(/^Each new episode downloads/).getBoundingClientRect()
    const button = canvas.getByRole('button', { name: 'Add a source' }).getBoundingClientRect()
    await expect(button.top).toBeGreaterThanOrEqual(helper.bottom)
  },
}

export const RowsInTheOrderOfPriorityAndRank: Story = {
  args: { expandedKeys: new Set(['source-12']) },
  play: async ({ canvas, userEvent, args }) => {
    const rows = canvas.getAllByRole('listitem')
    // The row with the highest priority and then the first rank stands first, and each site tag carries its place number.
    await expect(rows.map((row) => within(row).getByText(/ #\d$/).textContent)).toEqual([
      'rutracker #1',
      'exampletracker #2',
      'files #3',
    ])
    const openRow = within(rows[1]!).getByRole('button', { expanded: true })
    await expect(openRow).toHaveTextContent('Paper Lanterns Season 2 720p')

    await userEvent.click(within(rows[2]!).getByRole('button', { name: 'Paper Lanterns - batch', expanded: false }))

    await expect(args.onToggleDetails).toHaveBeenCalledWith('source-13')
  },
}

export const RegionWithTheHeadingAsLabel: Story = {
  play: async ({ canvas }) => {
    const region = canvas.getByRole('region', { name: 'Sources' })
    await expect(within(within(region).getByRole('list')).getAllByRole('listitem')).toHaveLength(3)
  },
}

export const AMovedRowDoesNotEnterAgain: Story = {
  // The second button gives the block its first two sources in the other order, like a move of a source does.
  render: (args) => {
    const [isSwapped, setIsSwapped] = useState(false)
    const [first, second, ...others] = args.sources
    return (
      <>
        <SourcesBlock {...args} sources={isSwapped ? [second!, first!, ...others] : args.sources} />
        <button type="button" onClick={() => setIsSwapped(true)}>
          Swap the first two sources
        </button>
      </>
    )
  },
  play: async ({ canvas, userEvent }) => {
    const rows = canvas.getAllByRole('listitem')
    finishAnimationsNamed('source-row-enter')
    await waitFor(() => expect(findAnimation(canvas.getByRole('list'), 'source-row-enter')).toBeUndefined())

    await userEvent.click(canvas.getByRole('button', { name: 'Swap the first two sources' }))

    // The same two rows stand in the new order with their new place numbers, and no row enters again.
    await waitFor(() => expect(canvas.getAllByRole('listitem')[0]).toBe(rows[1]))
    await expect(within(rows[1]!).getByText('exampletracker #1')).toBeVisible()
    await expect(within(rows[0]!).getByText('rutracker #2')).toBeVisible()
    await expect(findAnimation(canvas.getByRole('list'), 'source-row-enter')).toBeUndefined()
  },
}

export const OnlyASourceThatArrivesLaterEnters: Story = {
  // The page has shown the first two sources. The button gives the block a third source, like a poll does after
  // the owner added a source.
  args: { shownSourceIds: new Set([FIRST.id, SECOND.id]) },
  render: (args) => {
    const [sources, setSources] = useState<readonly Source[]>(args.sources.slice(0, 2))
    return (
      <>
        <SourcesBlock {...args} sources={sources} />
        <button type="button" onClick={() => setSources(args.sources)}>
          Add the third source
        </button>
      </>
    )
  },
  play: async ({ canvas, userEvent }) => {
    // The rows that the page has shown do not enter, also when the card of the block is drawn again.
    await expect(findAnimation(canvas.getByRole('list'), 'source-row-enter')).toBeUndefined()

    await userEvent.click(canvas.getByRole('button', { name: 'Add the third source' }))

    const rows = await waitFor(() => {
      const found = canvas.getAllByRole('listitem')
      if (found.length !== 3) throw new Error('The third row is missing.')
      return found
    })
    await expect(findAnimation(rows[2]!, 'source-row-enter')).toBeDefined()
    await expect(findAnimation(rows[0]!, 'source-row-enter')).toBeUndefined()
  },
}

export const TheRowsOfABlockThatAppearsLaterEnter: Story = {
  // The block of a card that appears in a later state answer. The page has shown none of its sources.
  args: { shownSourceIds: new Set([99]) },
  play: async ({ canvas }) => {
    for (const row of canvas.getAllByRole('listitem')) {
      await expect(findAnimation(row, 'source-row-enter')).toBeDefined()
    }
  },
}

export const RowsReportTheirActionsWithTheSourceId: Story = {
  args: { sources: [FIRST, { ...SECOND, isPaused: true }, THIRD] },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    // The entry of a row starts with no opacity.
    finishAnimationsNamed('source-row-enter')
    const menuButton = canvas.getByRole('button', { name: 'More actions for the exampletracker source' })

    await user.click(canvas.getByRole('button', { name: 'Disable the rutracker source' }))
    await user.click(canvas.getByRole('button', { name: 'Enable the exampletracker source' }))

    await expect(args.onPauseToggle).toHaveBeenNthCalledWith(1, 11, true)
    await expect(args.onPauseToggle).toHaveBeenNthCalledWith(2, 12, false)

    await user.click(menuButton)
    await user.click(canvas.getByRole('menuitem', { name: 'Move up' }))

    await expect(args.onMoveSource).toHaveBeenLastCalledWith(12, 'up')
    await expect(canvas.getByRole('button', { name: 'Paper Lanterns Season 2 720p' })).toHaveFocus()

    await user.click(menuButton)
    await user.click(canvas.getByRole('menuitem', { name: 'Move down' }))

    await expect(args.onMoveSource).toHaveBeenLastCalledWith(12, 'down')
    await expect(args.onMoveSource).toHaveBeenCalledTimes(2)

    await user.click(menuButton)
    await user.click(canvas.getByRole('menuitem', { name: 'Copy the topic link' }))

    await expect(args.onCopyLink).toHaveBeenCalledWith('https://exampletracker.org/forum/viewtopic.php?t=640001')
  },
}

export const TheFocusGoesToAddASourceAfterARemoval: Story = {
  // The block hides a removed source like the page does during the Undo time.
  render: (args) => {
    const [hiddenIds, setHiddenIds] = useState<number[]>([])
    return (
      <SourcesBlock
        {...args}
        sources={args.sources.filter((source) => !hiddenIds.includes(source.id))}
        onRemoveSource={(sourceId) => {
          args.onRemoveSource(sourceId)
          setHiddenIds((ids) => [...ids, sourceId])
        }}
      />
    )
  },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    // The entry of a row starts with no opacity.
    finishAnimationsNamed('source-row-enter')
    const getSiteTags = () =>
      canvas.getAllByRole('listitem').map((row) => within(row).getByText(/ #\d$/).textContent)
    await expect(getSiteTags()).toEqual(['rutracker #1', 'exampletracker #2', 'files #3'])

    await user.click(canvas.getByRole('button', { name: 'More actions for the rutracker source' }))
    await user.click(canvas.getByRole('menuitem', { name: 'Delete this source' }))

    await expect(args.onRemoveSource).toHaveBeenCalledWith(11)
    await expect(args.onRemoveSource).toHaveBeenCalledTimes(1)
    // The two rows that stay get new place numbers.
    await waitFor(() => expect(getSiteTags()).toEqual(['exampletracker #1', 'files #2']))
    await expect(canvas.getByRole('button', { name: 'Add a source' })).toHaveFocus()
  },
}

export const TheBusyStateBelongsToOneActionOnOneSource: Story = {
  args: { busyKeys: new Set([getBusyKey('pause', 12), getBusyKey('move', 13)]) },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    // The entry of a row starts with no opacity.
    finishAnimationsNamed('source-row-enter')
    const getPauseButton = (siteName: string) => canvas.getByRole('button', { name: `Disable the ${siteName} source` })
    await expect(getPauseButton('exampletracker')).toHaveAttribute('aria-busy', 'true')
    await expect(getPauseButton('rutracker')).not.toHaveAttribute('aria-busy')
    await expect(getPauseButton('files')).not.toHaveAttribute('aria-busy')

    await user.click(canvas.getByRole('button', { name: 'More actions for the files source' }))

    await expect(canvas.getByRole('menuitem', { name: 'Move up' })).toHaveAttribute('aria-busy', 'true')

    await user.keyboard('{Escape}')
    await user.click(canvas.getByRole('button', { name: 'More actions for the exampletracker source' }))

    await expect(canvas.getByRole('menuitem', { name: 'Move up' })).not.toHaveAttribute('aria-busy')
  },
}

export const ACheckAndAMoveOfOneSourceAreBothBusy: Story = {
  // A check can run for minutes, so the owner can move the source during that time.
  args: { busyKeys: new Set([getBusyKey('check', 12), getBusyKey('move', 12)]) },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    // The entry of a row starts with no opacity.
    finishAnimationsNamed('source-row-enter')

    await user.click(canvas.getByRole('button', { name: 'More actions for the exampletracker source' }))

    for (const name of ['Check this source now', 'Move up', 'Move down']) {
      const item = canvas.getByRole('menuitem', { name })
      await expect(item).toHaveAttribute('aria-busy', 'true')
      await expect(item).toHaveAttribute('aria-disabled', 'true')
    }
  },
}

const HELP_TEXT = 'A higher priority replaces unwatched episodes. Equal priorities do not replace each other.'
const NYAA_ROW_TEXT = 'The nyaa list'

const HIGH = createSource({ id: 21, siteName: 'rutracker', label: 'rutracker', name: 'High 1080p', priority: 5 })
const MIDDLE_ONE = createSource({ id: 22, siteName: 'exampletracker', label: 'exampletracker', name: 'Middle A 1080p', priority: 3 })
const MIDDLE_TWO = createSource({ id: 23, siteName: 'files', label: 'files', name: 'Middle B 1080p', priority: 3, topicUrl: null })
const LOW = createSource({ id: 24, siteName: 'kinozal', label: 'kinozal', name: 'Low 720p', priority: 1 })
const BY_PRIORITY = [HIGH, MIDDLE_ONE, MIDDLE_TWO, LOW]

function getRowTexts(canvas: StoryCanvas): string[] {
  return canvas.getAllByRole('listitem').map((row) => {
    if (within(row).queryByText(NYAA_ROW_TEXT) !== null) return 'nyaa'
    return within(row).getAllByRole('button')[0]!.textContent!
  })
}

export const TheNyaaRowStandsBeforeTheSourcesWithALowerPriority: Story = {
  args: { sources: BY_PRIORITY, nyaa: { priority: 4, isEnabled: true } },
  play: async ({ canvas }) => {
    await expect(getRowTexts(canvas)).toEqual(['High 1080p', 'nyaa', 'Middle A 1080p', 'Middle B 1080p', 'Low 720p'])
  },
}

export const TheNyaaRowStandsAfterTheSourcesWithTheSamePriority: Story = {
  args: { sources: BY_PRIORITY, nyaa: { priority: 3, isEnabled: true } },
  play: async ({ canvas }) => {
    await expect(getRowTexts(canvas)).toEqual(['High 1080p', 'Middle A 1080p', 'Middle B 1080p', 'nyaa', 'Low 720p'])
  },
}

export const TheNyaaRowStandsBeforeEverySourceWhenItsPriorityIsHigher: Story = {
  args: { sources: BY_PRIORITY, nyaa: { priority: 9, isEnabled: true } },
  play: async ({ canvas }) => {
    await expect(getRowTexts(canvas)).toEqual(['nyaa', 'High 1080p', 'Middle A 1080p', 'Middle B 1080p', 'Low 720p'])
  },
}

export const TheNyaaRowStandsAfterEverySourceWhenItsPriorityIsLower: Story = {
  args: { sources: BY_PRIORITY, nyaa: { priority: 0, isEnabled: false } },
  play: async ({ canvas }) => {
    await expect(getRowTexts(canvas)).toEqual(['High 1080p', 'Middle A 1080p', 'Middle B 1080p', 'Low 720p', 'nyaa'])
  },
}

export const ASeriesWithNoNyaaSourceHasNoNyaaRow: Story = {
  args: { sources: BY_PRIORITY, nyaa: null },
  play: async ({ canvas }) => {
    await expect(canvas.getAllByRole('listitem')).toHaveLength(4)
    await expect(canvas.queryByText(NYAA_ROW_TEXT)).toBeNull()
  },
}

export const ASeriesWithOnlyTheNyaaSource: Story = {
  args: { sources: [], nyaa: { priority: 0, isEnabled: true } },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    // The nyaa source is no topic source, so the text for no sources still tells the truth.
    await expect(
      canvas.getByText('The series has no topic source. Add a topic to download new episodes automatically.'),
    ).toBeVisible()
    await expect(canvas.getAllByRole('listitem')).toHaveLength(1)
    await expect(canvas.getByText(NYAA_ROW_TEXT)).toBeVisible()
    await expect(canvas.queryByText(/ #\d$/)).toBeNull()
    // The priority field has its help text, and the block has the one button to add a source.
    await expect(canvas.getByText(HELP_TEXT)).toBeVisible()

    await user.click(canvas.getByRole('button', { name: 'Add a source' }))

    await expect(args.onAddSource).toHaveBeenCalledTimes(1)
  },
}

export const ASeriesWithNoSourceAtAllHasNoPriorityHelp: Story = {
  args: { sources: [], nyaa: null },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole('listitem')).toBeNull()
    await expect(canvas.queryByText(HELP_TEXT)).toBeNull()
  },
}

export const TheHelpTextOfThePriorityStandsOneTime: Story = {
  args: { sources: BY_PRIORITY, nyaa: { priority: 3, isEnabled: true } },
  play: async ({ canvas }) => {
    await expect(canvas.getAllByText(HELP_TEXT)).toHaveLength(1)
    await expect(canvas.getAllByRole('spinbutton')).toHaveLength(5)
  },
}

export const MoveActionsShowOnlyForSourcesThatShareAPriority: Story = {
  args: { sources: BY_PRIORITY, nyaa: { priority: 3, isEnabled: true } },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    finishAnimationsNamed('source-row-enter')
    const getMenuTexts = async (siteName: string) => {
      await user.click(canvas.getByRole('button', { name: `More actions for the ${siteName} source` }))
      const items = canvas.getAllByRole('menuitem').map((item) => [item.textContent, item.getAttribute('aria-disabled')])
      await user.keyboard('{Escape}')
      return items.filter(([text]) => text!.startsWith('Move'))
    }

    await expect(await getMenuTexts('rutracker')).toEqual([])
    await expect(await getMenuTexts('exampletracker')).toEqual([['Move up', 'true'], ['Move down', null]])
    await expect(await getMenuTexts('files')).toEqual([['Move up', null], ['Move down', 'true']])
    await expect(await getMenuTexts('kinozal')).toEqual([])
  },
}

export const TheNyaaSourceNeverCountsForTheMoves: Story = {
  // The nyaa source has the priority of the one topic source, and the topic source has no one to swap with.
  args: { sources: [HIGH], nyaa: { priority: 5, isEnabled: true } },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    finishAnimationsNamed('source-row-enter')

    await user.click(canvas.getByRole('button', { name: 'More actions for the rutracker source' }))

    await expect(canvas.queryByRole('menuitem', { name: 'Move up' })).toBeNull()
    await expect(canvas.queryByRole('menuitem', { name: 'Move down' })).toBeNull()
    // The tag has no place number for one topic source, and the stats have no count of wins.
    await expect(canvas.queryByText(/#\d/)).toBeNull()
    await expect(canvas.queryByText('wins')).toBeNull()
  },
}

export const TheNyaaRowDoesNotChangeTheRanksOfTheTopicSources: Story = {
  args: { sources: BY_PRIORITY, nyaa: { priority: 4, isEnabled: true } },
  play: async ({ canvas }) => {
    const tags = canvas
      .getAllByRole('listitem')
      .flatMap((row) => within(row).queryAllByText(/ #\d$/).map((tag) => tag.textContent))
    await expect(tags).toEqual(['rutracker #1', 'exampletracker #2', 'files #3', 'kinozal #4'])
  },
}

export const TheNyaaRowReportsItsActionsWithTheSeriesId: Story = {
  args: { sources: [HIGH], nyaa: { priority: 0, isEnabled: true } },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    finishAnimationsNamed('source-row-enter')

    await user.click(canvas.getByRole('button', { name: 'Disable the nyaa source' }))
    const field = canvas.getByRole('spinbutton', { name: 'Priority of the nyaa source' })
    await user.clear(field)
    await user.type(field, '6')
    await user.keyboard('{Enter}')

    await expect(args.onToggleNyaa).toHaveBeenCalledWith(202, false)
    await expect(args.onSaveNyaaPriority).toHaveBeenCalledWith(202, 6)
    await expect(args.onSaveNyaaPriority).toHaveBeenCalledTimes(1)
  },
}

export const TheBusyStateOfTheNyaaRowBelongsToTheSeries: Story = {
  args: {
    sources: [HIGH],
    nyaa: { priority: 0, isEnabled: true },
    busyKeys: new Set([getBusyKey('nyaaToggle', 202), getBusyKey('priority', 99)]),
  },
  play: async ({ canvas }) => {
    finishAnimationsNamed('source-row-enter')
    await expect(canvas.getByRole('button', { name: 'Disable the nyaa source' })).toHaveAttribute('aria-busy', 'true')
    await expect(canvas.getByRole('spinbutton', { name: 'Priority of the nyaa source' })).not.toHaveAttribute('aria-busy')
    await expect(canvas.getByRole('spinbutton', { name: 'Priority of the rutracker source' })).not.toHaveAttribute('aria-busy')
  },
}

export const ASavedPriorityMovesTheRowAndKeepsTheFocus: Story = {
  // The harness saves like the page does: the new priority arrives in the next state answer, in the API order.
  args: { sources: BY_PRIORITY, nyaa: { priority: 3, isEnabled: true }, shownSourceIds: new Set(BY_PRIORITY.map((source) => source.id)) },
  render: (args) => {
    const [priorities, setPriorities] = useState(new Map(BY_PRIORITY.map((source) => [source.id, source.priority])))
    const sources = BY_PRIORITY.map((source) => ({ ...source, priority: priorities.get(source.id)! })).sort(
      (first, second) => second.priority - first.priority,
    )
    return (
      <SourcesBlock
        {...args}
        sources={sources}
        onSavePriority={async (sourceId, priority) => {
          await args.onSavePriority(sourceId, priority)
          setPriorities((current) => new Map(current).set(sourceId, priority))
          return true
        }}
      />
    )
  },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    finishAnimationsNamed('source-row-enter')
    const field = canvas.getByRole('spinbutton', { name: 'Priority of the kinozal source' })
    const lowRow = canvas.getAllByRole('listitem')[4]!
    await expect(lowRow).toContainElement(field)

    await user.clear(field)
    await user.type(field, '9')
    await user.keyboard('{Enter}')

    // The row of kinozal moves to the first place, the nyaa row stays after the sources of its priority or higher.
    await waitFor(() => expect(canvas.getAllByRole('listitem')[0]).toBe(lowRow))
    await expect(getRowTexts(canvas)).toEqual(['Low 720p', 'High 1080p', 'Middle A 1080p', 'Middle B 1080p', 'nyaa'])
    await expect(args.onSavePriority).toHaveBeenCalledWith(24, 9)
    // The same row moved, so it does not enter again, and the focus stays in its field.
    await expect(findAnimation(lowRow, 'source-row-enter')).toBeUndefined()
    await expect(field).toHaveFocus()
    await expect(field).toHaveValue(9)
    // The second event of the field does not save again.
    await user.tab()
    await expect(args.onSavePriority).toHaveBeenCalledTimes(1)
  },
}

export const ASavedPriorityThatMovesTheFocusedRowDownKeepsTheFocus: Story = {
  args: { sources: BY_PRIORITY, nyaa: null, shownSourceIds: new Set(BY_PRIORITY.map((source) => source.id)) },
  render: (args) => {
    const [priorities, setPriorities] = useState(new Map(BY_PRIORITY.map((source) => [source.id, source.priority])))
    const sources = BY_PRIORITY.map((source) => ({ ...source, priority: priorities.get(source.id)! })).sort(
      (first, second) => second.priority - first.priority,
    )
    return (
      <SourcesBlock
        {...args}
        sources={sources}
        onSavePriority={async (sourceId, priority) => {
          setPriorities((current) => new Map(current).set(sourceId, priority))
          return true
        }}
      />
    )
  },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    finishAnimationsNamed('source-row-enter')
    const field = canvas.getByRole('spinbutton', { name: 'Priority of the rutracker source' })
    const highRow = canvas.getAllByRole('listitem')[0]!

    await user.clear(field)
    await user.type(field, '0')
    await user.keyboard('{Enter}')

    await waitFor(() => expect(canvas.getAllByRole('listitem')[3]).toBe(highRow))
    await expect(getRowTexts(canvas)).toEqual(['Middle A 1080p', 'Middle B 1080p', 'Low 720p', 'High 1080p'])
    await expect(findAnimation(highRow, 'source-row-enter')).toBeUndefined()
    await expect(field).toHaveFocus()
  },
}

export const TheBlockOnANarrowScreen: Story = {
  args: { sources: BY_PRIORITY, nyaa: { priority: 3, isEnabled: true } },
  decorators: [(Story) => <div style={{ width: 343 }}>{Story()}</div>],
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas }) => {
    finishAnimationsNamed('source-row-enter')
    for (const row of canvas.getAllByRole('listitem')) {
      await expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth)
    }
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(document.documentElement.clientWidth)
  },
}

const SOURCE_OF_THE_SERIES_ID = createSource({ id: 202, siteName: 'rutracker', label: 'rutracker', name: 'Same id 1080p' })

export const ThePriorityBusyStateOfASourceDoesNotBelongToTheNyaaRowOfTheSeriesWithTheSameId: Story = {
  args: {
    sources: [SOURCE_OF_THE_SERIES_ID],
    nyaa: { priority: 0, isEnabled: true },
    busyKeys: new Set([getBusyKey('priority', 202)]),
  },
  play: async ({ canvas }) => {
    finishAnimationsNamed('source-row-enter')
    await expect(canvas.getByRole('spinbutton', { name: 'Priority of the rutracker source' })).toHaveAttribute('aria-busy', 'true')
    await expect(canvas.getByRole('spinbutton', { name: 'Priority of the nyaa source' })).not.toHaveAttribute('aria-busy')
  },
}

export const ThePriorityBusyStateOfTheNyaaRowDoesNotBelongToTheSourceWithTheSeriesId: Story = {
  args: {
    sources: [SOURCE_OF_THE_SERIES_ID],
    nyaa: { priority: 0, isEnabled: true },
    busyKeys: new Set([getBusyKey('nyaaPriority', 202)]),
  },
  play: async ({ canvas }) => {
    finishAnimationsNamed('source-row-enter')
    await expect(canvas.getByRole('spinbutton', { name: 'Priority of the nyaa source' })).toHaveAttribute('aria-busy', 'true')
    await expect(canvas.getByRole('spinbutton', { name: 'Priority of the rutracker source' })).not.toHaveAttribute('aria-busy')
  },
}

export const ADisabledNyaaRowIsDimmedLikeADisabledTopicRow: Story = {
  args: {
    sources: [{ ...HIGH, isPaused: true }, MIDDLE_ONE],
    nyaa: { priority: 0, isEnabled: false },
  },
  play: async ({ canvas }) => {
    finishAnimationsNamed('source-row-enter')
    const [disabledRow, enabledRow, nyaaRow] = canvas.getAllByRole('listitem') as [HTMLElement, HTMLElement, HTMLElement]
    const getLook = (row: HTMLElement, name: string) => {
      const rowStyle = getComputedStyle(row)
      return {
        background: rowStyle.backgroundColor,
        border: rowStyle.boxShadow,
        site: getComputedStyle(row.querySelector('.tag')!).color,
        name: getComputedStyle(within(row).getByText(name)).color,
      }
    }

    const topicLook = getLook(disabledRow, 'High 1080p')
    await expect(getLook(nyaaRow, NYAA_ROW_TEXT)).toEqual(topicLook)
    // An enabled row has another look.
    await expect(getLook(enabledRow, 'Middle A 1080p')).not.toEqual(topicLook)
  },
}
