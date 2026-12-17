import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import type { ComponentProps } from 'react'
import { expect, fn, waitFor } from 'storybook/test'
import {
  expectFocusRing,
  expectWhileHovered,
  getCenter,
  getFilePort,
  getLineOnScreen,
  getRealUser,
  getUser,
  queryLinkLineTitles,
  scriptPointer,
} from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import { createLinesStory } from '../stories/MapperRowsWithState'
import { DARK_COLORS } from '../stories/dark-colors'
import { SEASON_FOLDERS_PREVIEW, TOP_FOLDER, createLoadedMapper, getSeasonOneName } from '../stories/preview-fixture'
import { LinkPort } from './LinkPort'

const NAME = 'Link Moonlit Harbor - 08 [1080p].mkv to an episode'

const onAction = fn()

const meta = {
  title: 'Primitives/LinkPort',
  component: LinkPort,
  args: { variant: 'file', ariaLabel: NAME, onArm: fn(), onDragStart: fn() },
  beforeEach: async () => {
    onAction.mockReset()
    // The real pointer rests where the story before left it, and a port under the pointer is larger.
    await (await getRealUser())?.unhover(document.body)
  },
} satisfies Meta<typeof LinkPort>

export default meta
type Story = StoryObj<typeof meta>

function getPort(canvas: StoryCanvas): HTMLElement {
  return canvas.getByRole('button', { name: NAME })
}

/** The style of the dot inside the button. */
function getDotStyle(canvas: StoryCanvas): CSSStyleDeclaration {
  return getComputedStyle(getPort(canvas), '::before')
}

export const NotLinked: Story = {
  play: async ({ canvas, userEvent, args, globals }) => {
    const port = getPort(canvas)
    // The target of the pointer is larger than the dot of 12 px.
    const box = port.getBoundingClientRect()
    await expect([box.width, box.height]).toEqual([32, 32])
    const dot = getDotStyle(canvas)
    await expect([dot.width, dot.height, dot.borderRadius]).toEqual(['12px', '12px', '50%'])
    if (globals.theme === 'dark') await expect(dot.borderColor).toBe(DARK_COLORS.borderStrong)
    await expect(port).toHaveAttribute('aria-pressed', 'false')

    await (await getUser(userEvent)).click(port)
    await expect(port).toHaveFocus()
    await expect(args.onArm).toHaveBeenCalledTimes(1)
  },
}

export const Linked: Story = {
  args: { isLinked: true },
  play: async ({ canvas, globals }) => {
    await expect(getPort(canvas)).toBeVisible()
    await expect(getDotStyle(canvas).borderRadius).toBe('50%')
    if (globals.theme !== 'dark') return
    await expect(getDotStyle(canvas).borderColor).toBe(DARK_COLORS.text)
    await expect(getDotStyle(canvas).backgroundColor).toBe(DARK_COLORS.surface)
  },
}

export const LinkedInARowWithTheStateDownloads: Story = {
  args: { isLinked: true, rowState: 'downloads' },
  play: async ({ canvas, globals }) => {
    await expect(getPort(canvas)).toBeVisible()
    if (globals.theme === 'dark') await expect(getDotStyle(canvas).backgroundColor).toBe(DARK_COLORS.accent)
  },
}

export const LinkedInARowWithTheStateConflict: Story = {
  args: { isLinked: true, rowState: 'conflict' },
  play: async ({ canvas, globals }) => {
    await expect(getPort(canvas)).toBeVisible()
    if (globals.theme === 'dark') await expect(getDotStyle(canvas).borderColor).toBe(DARK_COLORS.missing)
  },
}

export const FolderVariant: Story = {
  args: { variant: 'folder', ariaLabel: 'Map the videos in Season 1' },
  play: async ({ canvas }) => {
    const port = canvas.getByRole('button', { name: 'Map the videos in Season 1' })
    const box = port.getBoundingClientRect()
    await expect([box.width, box.height]).toEqual([32, 32])
    // The dot is a square with small round corners.
    const dot = getComputedStyle(port, '::before')
    await expect([dot.width, dot.height, dot.borderRadius]).toEqual(['14px', '14px', '3px'])
  },
}

export const Armed: Story = {
  args: { isLinked: true, isArmed: true },
  play: async ({ canvas }) => {
    const port = getPort(canvas)
    await expect(port).toHaveAttribute('aria-pressed', 'true')
    const dot = getDotStyle(canvas)
    await waitFor(() => expect(dot.scale).toBe('1.3'))
    await expect(dot.boxShadow).toMatch(/0px 0px 0px 4px$/)
    const box = port.getBoundingClientRect()
    await expect([box.width, box.height]).toEqual([32, 32])
  },
}

export const Hover: Story = {
  play: async ({ canvas }) => {
    const dot = getDotStyle(canvas)
    await expect(dot.scale).toBe('none')
    await expectWhileHovered(getPort(canvas), async () => {
      await waitFor(() => expect(dot.scale).toBe('1.25'))
    })
    await waitFor(() => expect(dot.scale).toBe('none'))
  },
}

export const KeyboardFocusRing: Story = {
  play: async ({ canvas, userEvent, globals }) => {
    await (await getUser(userEvent)).tab()
    await expectFocusRing(getPort(canvas), globals.theme)
  },
}

/** A port with the armed state behind it, so that a press changes the port. */
function PortWithState(props: ComponentProps<typeof LinkPort>) {
  const [isArmed, setIsArmed] = useState(false)
  return (
    <LinkPort
      {...props}
      isArmed={isArmed}
      onArm={() => {
        props.onArm()
        setIsArmed(!isArmed)
      }}
    />
  )
}

export const EnterArmsThePort: Story = {
  render: (args) => <PortWithState {...args} />,
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const port = getPort(canvas)
    await user.tab()
    await expect(port).toHaveFocus()

    await user.keyboard('{Enter}')

    await expect(args.onArm).toHaveBeenCalledTimes(1)
    await expect(port).toHaveAttribute('aria-pressed', 'true')
    await expect(port).toHaveFocus()
  },
}

export const ASecondPressDisarmsIt: Story = {
  render: (args) => <PortWithState {...args} />,
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const port = getPort(canvas)
    await user.click(port)
    await expect(port).toHaveAttribute('aria-pressed', 'true')

    await user.click(port)

    await expect(args.onArm).toHaveBeenCalledTimes(2)
    await expect(port).toHaveAttribute('aria-pressed', 'false')
    await waitFor(() => expect(getDotStyle(canvas).boxShadow).toBe('none'))
    await expect(port).toHaveFocus()
  },
}

const NAME_OF_S01E03 = getSeasonOneName(3)

export const AClickOnAnyPartOfTheDotArmsTheFile: Story = {
  ...createLinesStory(createLoadedMapper(SEASON_FOLDERS_PREVIEW), onAction),
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await waitFor(() => expect(queryLinkLineTitles(canvas)).toHaveLength(22))
    const port = getFilePort(canvas, NAME_OF_S01E03)
    const line = getLineOnScreen(canvas, NAME_OF_S01E03, 'S01E03')
    const center = getCenter(port)
    await expect(line.start.x).toBeCloseTo(center.x, 0)
    await expect(line.start.y).toBeCloseTo(center.y, 0)
    await expect(line.end.x).toBeGreaterThan(port.getBoundingClientRect().right)

    // The click goes to the right half of the dot, 3 px right of the middle of the port, where the line lies.
    await user.click(port, { position: { x: 19, y: 16 } })

    const path = `${TOP_FOLDER}/Season 1/${NAME_OF_S01E03}`
    await expect(onAction).toHaveBeenCalledTimes(1)
    await expect(onAction).toHaveBeenLastCalledWith({ kind: 'togglePort', port: { kind: 'file', id: path } })
    await expect(port).toHaveAttribute('aria-pressed', 'true')
    await expect(port).toHaveFocus()
  },
}

export const ADragStartsAfter5PxOfMovementFromAnyPartOfTheDot: Story = {
  play: async ({ canvas, args }) => {
    const port = getPort(canvas)
    const box = port.getBoundingClientRect()
    // The right half of the port, where the line of a linked file leaves it.
    const press = { x: box.left + 22, y: box.top + 16 }

    scriptPointer.press(port, press)
    scriptPointer.move({ x: press.x + 3, y: press.y + 3 })
    await expect(args.onDragStart).not.toHaveBeenCalled()
    scriptPointer.move({ x: press.x + 5, y: press.y })

    await expect(args.onDragStart).toHaveBeenCalledTimes(1)
    await expect(args.onDragStart).toHaveBeenLastCalledWith(
      expect.objectContaining({ clientX: press.x + 5, clientY: press.y }),
    )
    // The drag reports its start one time, however far the pointer goes.
    scriptPointer.move({ x: press.x + 50, y: press.y + 50 })
    scriptPointer.release({ x: press.x + 50, y: press.y + 50 })
    await expect(args.onDragStart).toHaveBeenCalledTimes(1)
  },
}

export const APressWithLessThan5PxOfMovementStartsNoDragAndStillArms: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const port = getPort(canvas)
    const press = getCenter(port)

    scriptPointer.press(port, press)
    scriptPointer.move({ x: press.x + 4, y: press.y })
    scriptPointer.release({ x: press.x + 4, y: press.y })
    // After the release the port watches the pointer no more.
    scriptPointer.move({ x: press.x + 40, y: press.y })
    await expect(args.onDragStart).not.toHaveBeenCalled()

    await (await getUser(userEvent)).click(port)
    await expect(args.onArm).toHaveBeenCalledTimes(1)
  },
}
