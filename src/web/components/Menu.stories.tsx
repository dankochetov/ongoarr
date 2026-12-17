import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import type { ComponentProps } from 'react'
import { expect, fn, waitFor } from 'storybook/test'
import { countRunningAnimations, expectFocusRing, expectWhileHovered, getUser } from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import { Menu } from './Menu'
import type { MenuItem } from './Menu'

const TRIGGER_LABEL = 'More actions for Moonlit Harbor'
const SECOND_TRIGGER_LABEL = 'More actions for Paper Lanterns'

type MenuStoryProps = ComponentProps<typeof Menu> & { hasSecondMenu?: boolean }

function MenuWithState({ isOpen: isOpenAtStart, onOpenChange, ...menu }: ComponentProps<typeof Menu>) {
  const [isOpen, setIsOpen] = useState(isOpenAtStart)
  return (
    <Menu
      {...menu}
      isOpen={isOpen}
      onOpenChange={(isOpenAfterChange) => {
        onOpenChange(isOpenAfterChange)
        setIsOpen(isOpenAfterChange)
      }}
    />
  )
}

function MenuStory({ hasSecondMenu = false, ...menu }: MenuStoryProps) {
  return (
    // The menus stand at the right, so that a list has room at the left of its button.
    <div style={{ display: 'flex', alignItems: 'center', gap: 16, minHeight: 240, justifyContent: 'flex-end' }}>
      <p style={{ marginRight: 'auto' }}>Text outside the menu</p>
      <MenuWithState {...menu} />
      {hasSecondMenu && <MenuWithState {...menu} triggerLabel={SECOND_TRIGGER_LABEL} isOpen={false} />}
      <input aria-label="Field outside the menu" style={{ width: 120 }} />
    </div>
  )
}

const onAddSource = fn()
const onFindRelease = fn()
const onStopFollowing = fn()

const ITEMS: MenuItem[] = [
  { kind: 'button', label: 'Add a source', icon: 'plus', onSelect: onAddSource },
  { kind: 'button', label: 'Find another release', icon: 'search', onSelect: onFindRelease },
  { kind: 'button', label: 'Stop following the series', icon: 'unfollow', isDanger: true, onSelect: onStopFollowing },
]

function withItemState(index: number, state: Pick<MenuItem, 'isDisabled' | 'isBusy'>): MenuItem[] {
  return ITEMS.map((item, itemIndex) => (itemIndex === index ? { ...item, ...state } : item))
}

const meta = {
  title: 'Composites/Menu',
  component: MenuStory,
  args: { triggerLabel: TRIGGER_LABEL, items: ITEMS, isOpen: false, onOpenChange: fn() },
  beforeEach: () => {
    onAddSource.mockReset()
    onFindRelease.mockReset()
    onStopFollowing.mockReset()
  },
} satisfies Meta<typeof MenuStory>

export default meta
type Story = StoryObj<typeof meta>

function getTrigger(canvas: StoryCanvas, name = TRIGGER_LABEL) {
  return canvas.getByRole('button', { name })
}

function getItem(canvas: StoryCanvas, name: string) {
  return canvas.getByRole('menuitem', { name })
}

export const Closed: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('button', { name: TRIGGER_LABEL, expanded: false })).toBeVisible()
    await expect(canvas.queryByRole('menu')).toBeNull()
  },
}

export const OpenedByAClick: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    const trigger = getTrigger(canvas)

    await user.click(trigger)

    await expect(args.onOpenChange).toHaveBeenCalledWith(true)
    const list = canvas.getByRole('menu', { name: TRIGGER_LABEL })
    await expect(getComputedStyle(list).animationName).toBe('menu-pop')
    await expect(getComputedStyle(list).animationDuration).toBe('0.15s')
    await waitFor(() => expect(list.getAnimations()).toHaveLength(0))
    const listBox = list.getBoundingClientRect()
    const triggerBox = trigger.getBoundingClientRect()
    await expect(listBox.right).toBe(triggerBox.right)
    await expect(listBox.top).toBe(triggerBox.bottom + 4)
    await expect(getItem(canvas, 'Add a source')).toHaveFocus()
  },
}

export const OpenedByEnter: Story = {
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await user.tab()
    await expect(getTrigger(canvas)).toHaveFocus()
    await user.keyboard('{Enter}')
    await expect(canvas.getByRole('menu', { name: TRIGGER_LABEL })).toBeInTheDocument()
    await expect(getItem(canvas, 'Add a source')).toHaveFocus()
  },
}

export const OpenedBySpace: Story = {
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await user.tab()
    await user.keyboard(' ')
    await expect(canvas.getByRole('menu', { name: TRIGGER_LABEL })).toBeInTheDocument()
    await expect(getItem(canvas, 'Add a source')).toHaveFocus()
  },
}

export const ArrowKeysMoveBetweenTheItems: Story = {
  args: { isOpen: true },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await expect(getItem(canvas, 'Add a source')).toHaveFocus()
    await user.keyboard('{ArrowDown}')
    await expect(getItem(canvas, 'Find another release')).toHaveFocus()
    await user.keyboard('{ArrowDown}')
    await expect(getItem(canvas, 'Stop following the series')).toHaveFocus()
    await user.keyboard('{ArrowDown}')
    await expect(getItem(canvas, 'Add a source')).toHaveFocus()
    await user.keyboard('{ArrowUp}')
    await expect(getItem(canvas, 'Stop following the series')).toHaveFocus()
    await user.keyboard('{ArrowUp}')
    await expect(getItem(canvas, 'Find another release')).toHaveFocus()

    // A click on the edge of the list, beside the items, leaves the focus on the item, so the keys still work.
    await user.click(canvas.getByRole('menu', { name: TRIGGER_LABEL }), { position: { x: 2, y: 2 } })
    await expect(getItem(canvas, 'Find another release')).toHaveFocus()
    await user.keyboard('{ArrowDown}')
    await expect(getItem(canvas, 'Stop following the series')).toHaveFocus()
  },
}

export const ItemHover: Story = {
  args: { isOpen: true },
  play: async ({ canvas, userEvent }) => {
    const item = getItem(canvas, 'Find another release')
    await userEvent.hover(item)
    await expectWhileHovered(item, () =>
      waitFor(() => expect(getComputedStyle(item).backgroundColor).toBe(DARK_COLORS.surfaceRaised)),
    )
  },
}

export const ItemKeyboardFocus: Story = {
  play: async ({ canvas, userEvent, globals }) => {
    const user = await getUser(userEvent)
    await user.tab()
    await user.keyboard('{Enter}')
    await user.keyboard('{ArrowDown}')
    await expectFocusRing(getItem(canvas, 'Find another release'), globals.theme)
  },
}

export const DisabledItem: Story = {
  args: { isOpen: true, items: withItemState(1, { isDisabled: true }) },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const item = getItem(canvas, 'Find another release')
    await expect(item).toHaveAttribute('aria-disabled', 'true')
    await expect(getComputedStyle(item).opacity).toBe('0.45')

    await user.keyboard('{ArrowDown}')
    await expect(getItem(canvas, 'Stop following the series')).toHaveFocus()

    // The real click skips the wait for an enabled target, like the owner who clicks a dimmed item.
    await user.click(item, { force: true })
    await expect(onFindRelease).not.toHaveBeenCalled()
    await expect(canvas.getByRole('menu', { name: TRIGGER_LABEL })).toBeInTheDocument()

    // The click left the focus on the disabled item. The keys continue from its place in the list.
    await user.keyboard('{ArrowUp}')
    await expect(getItem(canvas, 'Add a source')).toHaveFocus()
  },
}

export const DangerItem: Story = {
  args: { isOpen: true },
  play: async ({ canvas, userEvent, globals }) => {
    const user = await getUser(userEvent)
    const item = getItem(canvas, 'Stop following the series')
    if (globals.theme === 'dark') await expect(getComputedStyle(item).color).toBe(DARK_COLORS.missing)
    // A layer that the callback opens returns the focus to the control that has it at this moment.
    let focusedDuringCallback: Element | null = null
    onStopFollowing.mockImplementation(() => {
      focusedDuringCallback = document.activeElement
    })

    await user.click(item)

    await expect(onStopFollowing).toHaveBeenCalledTimes(1)
    await expect(focusedDuringCallback).toBe(getTrigger(canvas))
    await expect(canvas.queryByRole('menu')).toBeNull()
    await expect(getTrigger(canvas)).toHaveFocus()
  },
}

export const LinkItem: Story = {
  args: {
    isOpen: true,
    items: [
      {
        kind: 'link',
        label: 'Open the topic page',
        icon: 'external',
        url: 'https://exampletracker.org/forum/viewtopic.php?t=640001',
      },
      ...ITEMS,
    ],
  },
  play: async ({ canvas }) => {
    const item = getItem(canvas, 'Open the topic page')
    await expect(item).toHaveAttribute('href', 'https://exampletracker.org/forum/viewtopic.php?t=640001')
    await expect(item).toHaveAttribute('target', '_blank')
    await expect(item).toHaveFocus()
  },
}

export const SpaceOpensALinkItem: Story = {
  args: LinkItem.args,
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const item = getItem(canvas, 'Open the topic page')
    await expect(item).toHaveFocus()
    // The story records the click on the link and stops it, so that no tab opens.
    const clickedLinks: EventTarget[] = []
    const recordClick = (event: MouseEvent) => {
      if (event.target !== item) return
      clickedLinks.push(event.target)
      event.preventDefault()
    }
    document.addEventListener('click', recordClick, true)
    try {
      await user.keyboard(' ')
    } finally {
      document.removeEventListener('click', recordClick, true)
    }

    // Space opens the link like Enter does, and the page does not scroll.
    await expect(clickedLinks).toEqual([item])
    await expect(window.scrollY).toBe(0)
    await waitFor(() => expect(canvas.queryByRole('menu')).toBeNull())
    await expect(getTrigger(canvas)).toHaveFocus()
  },
}

export const BusyItem: Story = {
  args: { isOpen: true, items: withItemState(0, { isBusy: true }) },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const item = getItem(canvas, 'Add a source')
    await expect(item).toHaveAttribute('aria-disabled', 'true')
    await expect(item).toHaveAttribute('aria-busy', 'true')
    await waitFor(() => expect(countRunningAnimations(item)).toBe(1))
    // The focus is on the first item that can run.
    await expect(getItem(canvas, 'Find another release')).toHaveFocus()

    await user.click(item, { force: true })

    await expect(onAddSource).not.toHaveBeenCalled()
    await expect(canvas.getByRole('menu', { name: TRIGGER_LABEL })).toBeInTheDocument()
  },
}

export const ClickOutsideClosesIt: Story = {
  args: { isOpen: true },
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await expect(canvas.getByRole('menu', { name: TRIGGER_LABEL })).toBeInTheDocument()

    await user.click(canvas.getByText('Text outside the menu'))

    await expect(args.onOpenChange).toHaveBeenLastCalledWith(false)
    await expect(canvas.queryByRole('menu')).toBeNull()
    // The click took the focus from the item, and no control got it. It does not stay on the document.
    await expect(getTrigger(canvas)).toHaveFocus()

    await user.click(getTrigger(canvas))
    await expect(canvas.getByRole('menu', { name: TRIGGER_LABEL })).toBeInTheDocument()
    const field = canvas.getByRole('textbox', { name: 'Field outside the menu' })

    await user.click(field)

    await expect(canvas.queryByRole('menu')).toBeNull()
    // A control that the owner clicked keeps the focus.
    await expect(field).toHaveFocus()
  },
}

export const EscapeClosesIt: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const user = await getUser(userEvent)
    await user.click(getTrigger(canvas))
    await expect(getItem(canvas, 'Add a source')).toHaveFocus()

    await user.keyboard('{Escape}')

    await expect(args.onOpenChange).toHaveBeenLastCalledWith(false)
    await expect(canvas.queryByRole('menu')).toBeNull()
    await expect(getTrigger(canvas)).toHaveFocus()
  },
}

export const OpeningASecondMenuClosesTheFirst: Story = {
  args: { hasSecondMenu: true },
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    await user.click(getTrigger(canvas))
    await expect(canvas.getByRole('menu', { name: TRIGGER_LABEL })).toBeInTheDocument()

    await user.click(getTrigger(canvas, SECOND_TRIGGER_LABEL))

    await expect(canvas.getAllByRole('menu')).toHaveLength(1)
    const secondList = canvas.getByRole('menu', { name: SECOND_TRIGGER_LABEL })
    await expect(secondList).toContainElement(document.activeElement as HTMLElement)
    await expect(canvas.getByRole('button', { name: TRIGGER_LABEL, expanded: false })).toBeVisible()

    // With the keyboard alone: the first menu closes when the focus leaves it for the button of the second menu.
    await user.keyboard('{Escape}')
    await user.tab({ shift: true })
    await user.keyboard('{Enter}')
    await expect(canvas.getByRole('menu', { name: TRIGGER_LABEL })).toBeInTheDocument()
    await user.tab()
    await user.tab()
    await user.tab()
    await expect(getTrigger(canvas, SECOND_TRIGGER_LABEL)).toHaveFocus()
    await expect(canvas.queryByRole('menu')).toBeNull()
    await user.keyboard('{Enter}')
    await expect(canvas.getAllByRole('menu')).toHaveLength(1)
    await expect(canvas.getByRole('menu', { name: SECOND_TRIGGER_LABEL })).toBeInTheDocument()
  },
}

export const MenuRoles: Story = {
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const trigger = canvas.getByRole('button', { name: TRIGGER_LABEL, expanded: false })
    await expect(trigger).toHaveAttribute('aria-haspopup', 'menu')

    await user.click(trigger)

    await expect(canvas.getByRole('button', { name: TRIGGER_LABEL, expanded: true })).toBe(trigger)
    await expect(canvas.getByRole('menu', { name: TRIGGER_LABEL })).toBeInTheDocument()
    await expect(canvas.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Add a source',
      'Find another release',
      'Stop following the series',
    ])
  },
}
