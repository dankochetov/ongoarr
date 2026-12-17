import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, within } from 'storybook/test'
import { expectFocusRing, expectHiddenFromViewOnly, getUser } from '../stories/assertions'
import type { StoryCanvas } from '../stories/assertions'
import { DARK_COLORS } from '../stories/dark-colors'
import { TopBar } from './TopBar'

const meta = {
  title: 'Composites/TopBar',
  component: TopBar,
  args: {
    isApplePlatform: false,
    downloadingCount: 0,
    failedCount: 0,
    theme: 'dark',
    onOpenPalette: fn(),
    onOpenAdd: fn(),
    onOpenActivity: fn(),
    onToggleTheme: fn(),
    onOpenSettings: fn(),
    onNavigate: fn(),
    currentPage: 'onAir',
  },
  parameters: { layout: 'fullscreen' },
  // The bar shows the theme that the toolbar of Storybook sets.
  render: (args, { globals }) => <TopBar {...args} theme={globals.theme === 'light' ? 'light' : 'dark'} />,
  globals: { viewport: { value: 'width1440', isRotated: false } },
  beforeEach: () => {
    window.scrollTo(0, 0)
  },
} satisfies Meta<typeof TopBar>

export default meta
type Story = StoryObj<typeof meta>

export const Wide: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const bar = canvas.getByRole('banner')
    const name = canvas.getByRole('heading', { level: 1, name: 'Ongoarr' })
    const themeSwitch = canvas.getByRole('button', { name: /^Switch to the (light|dark) theme$/ })
    await expect(bar).toContainElement(name)
    // The theme switch stands at the right end of the bar, and the bar shows no text about the next check.
    await expect(canvas.queryByText(/^Checks every/)).toBeNull()
    await expect(themeSwitch.getBoundingClientRect().left).toBeGreaterThan(name.getBoundingClientRect().right)
    await expect(window.innerWidth - themeSwitch.getBoundingClientRect().right).toBeCloseTo(80 + 24, 0)
    // The command field stands between the page links and the theme switch, with its key hint.
    const commandField = canvas.getByRole('button', { name: /^Paste a link, drop a \.torrent, or search/ })
    await expect(commandField).toHaveTextContent('Ctrl K')
    await expect(commandField.getBoundingClientRect().left).toBeGreaterThan(canvas.getByRole('navigation', { name: 'Pages' }).getBoundingClientRect().right)
    await expect(commandField.getBoundingClientRect().right).toBeLessThan(themeSwitch.getBoundingClientRect().left)
    // The activity button stands between the command field and the theme switch.
    const activityBox = canvas.getByRole('button', { name: /^Downloads and imports/ }).getBoundingClientRect()
    await expect(activityBox.left).toBeGreaterThan(commandField.getBoundingClientRect().right)
    await expect(activityBox.right).toBeLessThan(themeSwitch.getBoundingClientRect().left)

    await userEvent.click(themeSwitch)
    await expect(args.onToggleTheme).toHaveBeenCalledTimes(1)
    await expect(args.onOpenPalette).not.toHaveBeenCalled()

    await userEvent.click(commandField)
    await expect(args.onOpenPalette).toHaveBeenCalledTimes(1)

    // The button that adds a series stands between the command field and the activity button.
    const addButton = canvas.getByRole('button', { name: 'Add a series or a movie' })
    await expect(addButton.getBoundingClientRect().left).toBeGreaterThan(commandField.getBoundingClientRect().right)
    await expect(addButton.getBoundingClientRect().right).toBeLessThan(activityBox.left)
    await userEvent.click(addButton)
    await expect(args.onOpenAdd).toHaveBeenCalledTimes(1)
  },
}

export const WithABlueDotOnTheActivityButton: Story = {
  args: { downloadingCount: 2 },
  play: async ({ canvas, userEvent, args, globals }) => {
    const button = canvas.getByRole('button', { name: 'Downloads and imports: 2 downloading, 0 failed' })
    const dot = button.querySelector('.activity-dot')!
    await expect(dot).toBeVisible()
    await expect(button.textContent).toBe('')
    if (globals.theme === 'dark') await expect(getComputedStyle(dot).backgroundColor).toBe(DARK_COLORS.downloading)

    await userEvent.click(button)
    await expect(args.onOpenActivity).toHaveBeenCalledTimes(1)
    await expect(args.onOpenPalette).not.toHaveBeenCalled()
  },
}

export const WithARedBadgeOnTheActivityButton: Story = {
  args: { downloadingCount: 2, failedCount: 1 },
  play: async ({ canvas, userEvent, args, globals }) => {
    const button = canvas.getByRole('button', { name: 'Downloads and imports: 2 downloading, 1 failed' })
    const badge = within(button).getByText('1')
    await expect(badge).toBeVisible()
    if (globals.theme === 'dark') await expect(getComputedStyle(badge).backgroundColor).toBe(DARK_COLORS.missing)

    await userEvent.click(button)
    await expect(args.onOpenActivity).toHaveBeenCalledTimes(1)
  },
}

export const StickyAboveScrolledContent: Story = {
  decorators: [
    (Story) => (
      <>
        {Story()}
        <p style={{ height: 3000, padding: 24 }}>Content of the page</p>
      </>
    ),
  ],
  play: async ({ canvas }) => {
    const bar = canvas.getByRole('banner')
    const content = canvas.getByText('Content of the page')

    window.scrollTo(0, 400)

    await expect(window.scrollY).toBe(400)
    await expect(bar.getBoundingClientRect().top).toBe(0)
    // The content scrolled under the bar, which blurs it and lets it shine through.
    await expect(content.getBoundingClientRect().top).toBeLessThan(0)
    await expect(getComputedStyle(bar).backdropFilter).toContain('blur(14px)')
    await expect(getComputedStyle(bar).backgroundColor).toMatch(/\/ 0\.86\)$/)
  },
}

export const AControlThatGetsTheFocusStopsBelowTheBar: Story = {
  decorators: [
    (Story) => (
      <>
        {Story()}
        <div style={{ height: 3000, padding: '400px 24px 0' }}>
          <button type="button">First control of the page</button>
          <button type="button" style={{ display: 'block', marginTop: 24 }}>
            Second control of the page
          </button>
        </div>
      </>
    ),
  ],
  play: async ({ canvas, userEvent }) => {
    const user = await getUser(userEvent)
    const bar = canvas.getByRole('banner')
    const first = canvas.getByRole('button', { name: 'First control of the page' })
    const second = canvas.getByRole('button', { name: 'Second control of the page' })
    // The first control stands under the bar, and the second control stands below the bar.
    window.scrollTo(0, first.getBoundingClientRect().top + window.scrollY - 24)
    second.focus({ preventScroll: true })
    await expect(second.getBoundingClientRect().top).toBeGreaterThan(bar.getBoundingClientRect().bottom)

    await user.tab({ shift: true })

    await expect(first).toHaveFocus()
    await expect(first.getBoundingClientRect().top).toBeGreaterThanOrEqual(bar.getBoundingClientRect().bottom)
  },
}

export const Below768: Story = {
  globals: { viewport: { value: 'width767', isRotated: false } },
  play: async ({ canvas, userEvent, args }) => {
    await expectHiddenFromViewOnly(canvas.getByRole('heading', { level: 1, name: 'Ongoarr' }))
    const themeSwitch = canvas.getByRole('button', { name: /^Switch to the (light|dark) theme$/ })
    // The side padding of the bar is 16 px.
    await expect(window.innerWidth - themeSwitch.getBoundingClientRect().right).toBe(16)
    // The command field has its short text and no key hint. It is at most 560 px wide and ends before the switch.
    const commandField = canvas.getByRole('button', { name: 'Add or search' })
    await expect(canvas.getByText('Ctrl K')).not.toBeVisible()
    await expect(commandField.getBoundingClientRect().width).toBeLessThanOrEqual(560)
    await expect(commandField.getBoundingClientRect().right).toBeLessThan(themeSwitch.getBoundingClientRect().left)

    await userEvent.click(themeSwitch)
    await expect(args.onToggleTheme).toHaveBeenCalledTimes(1)

    await userEvent.click(commandField)
    await expect(args.onOpenPalette).toHaveBeenCalledTimes(1)
  },
}

export const FieldTextFitsOnAPhone: Story = {
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas }) => {
    const text = canvas.getByText('Add or search')
    await expect(text.scrollWidth).toBeLessThanOrEqual(text.clientWidth)
    await expect(text.getClientRects()).toHaveLength(1)
  },
}

export const PageLinks: Story = {
  args: { currentPage: 'library' },
  play: async ({ canvas, userEvent, args }) => {
    const pages = canvas.getByRole('navigation', { name: 'Pages' })
    const library = within(pages).getByRole('link', { name: 'Library' })
    const onAir = within(pages).getByRole('link', { name: 'On air' })
    await expect(library).toHaveAttribute('aria-current', 'page')
    await expect(onAir).not.toHaveAttribute('aria-current')
    await expect(onAir).toHaveAttribute('href', '/')

    await userEvent.click(onAir)

    await expect(args.onNavigate).toHaveBeenCalledWith('/')
  },
}

export const PageLinksBelow768: Story = {
  globals: { viewport: { value: 'width320', isRotated: false } },
  play: async ({ canvas }) => {
    // The links take a row of their own under the command field, so the bar has no horizontal scroll.
    const links = canvas.getByRole('navigation', { name: 'Pages' }).getBoundingClientRect()
    const commandField = canvas.getByRole('button', { name: 'Add or search' }).getBoundingClientRect()
    await expect(links.top).toBeGreaterThanOrEqual(commandField.bottom)
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
    // The scroll padding of the page keeps a focused control below the bar.
    const bar = canvas.getByRole('banner').getBoundingClientRect()
    await expect(Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop)).toBe(bar.height + 16)
  },
}

export const GearOpensSettingsAndStandsBeforeTheThemeSwitch: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const gear = canvas.getByRole('button', { name: 'Settings' })
    const activity = canvas.getByRole('button', { name: /^Downloads and imports/ })
    const themeSwitch = canvas.getByRole('button', { name: /^Switch to the (light|dark) theme$/ })
    // The gear is a button of the tools, not a page link.
    await expect(within(canvas.getByRole('navigation', { name: 'Pages' })).queryByRole('link', { name: 'Settings' })).toBeNull()
    await expect(gear.getBoundingClientRect().left).toBeGreaterThan(activity.getBoundingClientRect().right)
    await expect(gear.getBoundingClientRect().right).toBeLessThan(themeSwitch.getBoundingClientRect().left)
    await expect(args.onOpenSettings).not.toHaveBeenCalled()

    await userEvent.click(gear)

    await expect(args.onOpenSettings).toHaveBeenCalledTimes(1)
    await expect(args.onNavigate).not.toHaveBeenCalled()
  },
}

export const GearFitsOnTheNarrowestPhone: Story = {
  globals: { viewport: { value: 'width320', isRotated: false } },
  play: async ({ canvas, userEvent, args }) => {
    const gear = canvas.getByRole('button', { name: 'Settings' })
    const gearBox = gear.getBoundingClientRect()
    const field = canvas.getByRole('button', { name: 'Add or search' }).getBoundingClientRect()
    const add = canvas.getByRole('button', { name: 'Add a series or a movie' }).getBoundingClientRect()
    const activity = canvas.getByRole('button', { name: /^Downloads and imports/ }).getBoundingClientRect()
    const themeSwitch = canvas.getByRole('button', { name: /^Switch to the (light|dark) theme$/ }).getBoundingClientRect()
    const links = canvas.getByRole('navigation', { name: 'Pages' })
    const library = within(links).getByRole('link', { name: 'Library' }).getBoundingClientRect()
    // The gear stands at the end of the row of the links, under the theme switch.
    await expect(gearBox.right).toBeLessThanOrEqual(window.innerWidth - 16)
    await expect(gearBox.right).toBe(themeSwitch.right)
    await expect(gearBox.left).toBeGreaterThan(library.right)
    await expect(gearBox.top).toBeGreaterThanOrEqual(field.bottom)
    await expect(Math.abs(gearBox.top + gearBox.height / 2 - (library.top + library.height / 2))).toBeLessThanOrEqual(1)
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
    // The first row has the same gaps as without the gear, so the command field keeps its width.
    await expect(add.left - field.right).toBe(8)
    await expect(activity.left - add.right).toBe(4)
    await expect(themeSwitch.left - activity.right).toBe(4)
    await expect(field.width).toBeGreaterThanOrEqual(92)

    await userEvent.click(gear)

    await expect(args.onOpenSettings).toHaveBeenCalledTimes(1)
  },
}

export const BrandOpensTheOnAirPage: Story = {
  args: { currentPage: 'library' },
  play: async ({ canvas, userEvent, args, globals }) => {
    const brand = canvas.getByRole('link', { name: 'Ongoarr, On air' })
    const name = within(brand).getByRole('heading', { level: 1, name: 'Ongoarr' })
    await expect(brand).toHaveAttribute('href', '/')
    // The mark and the name are inside the one link, and the page has one heading of the first level.
    await expect(canvas.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    await expect(brand.querySelector('img')).not.toBeNull()
    // The click area is 44 px high and covers the mark and the name, and the link has no underline.
    await expect(brand.getBoundingClientRect().height).toBeGreaterThanOrEqual(44)
    await expect(brand.getBoundingClientRect().right).toBeGreaterThanOrEqual(name.getBoundingClientRect().right)
    await expect(getComputedStyle(brand).textDecorationLine).toBe('none')
    // The name balances the mark of 40 px.
    await expect(getComputedStyle(name).fontSize).toBe('20px')

    // The brand is the first stop of the keyboard, and its focus ring is the ring of the other links.
    const user = await getUser(userEvent)
    await user.tab()
    await expectFocusRing(brand, globals.theme)

    await userEvent.click(name)

    await expect(args.onNavigate).toHaveBeenCalledWith('/')
  },
}

export const BrandOpensTheOnAirPageInTheLightTheme: Story = {
  ...BrandOpensTheOnAirPage,
  globals: { theme: 'light', viewport: { value: 'width1440', isRotated: false } },
}

export const BrandLinkBelow768: Story = {
  globals: { viewport: { value: 'width375', isRotated: false } },
  play: async ({ canvas, userEvent, args }) => {
    // The name is hidden, and the link keeps its own name.
    const brand = canvas.getByRole('link', { name: 'Ongoarr, On air' })
    await expectHiddenFromViewOnly(within(brand).getByRole('heading', { level: 1, name: 'Ongoarr' }))
    await expect(brand.getBoundingClientRect().height).toBeGreaterThanOrEqual(44)
    await expect(brand.getBoundingClientRect().width).toBe(40)

    await userEvent.click(brand)

    await expect(args.onNavigate).toHaveBeenCalledWith('/')
  },
}

async function expectRoomForTheControls(canvas: StoryCanvas) {
  const bar = canvas.getByRole('banner').getBoundingClientRect()
  const brand = canvas.getByRole('link', { name: 'Ongoarr, On air' }).getBoundingClientRect()
  const links = canvas.getByRole('navigation', { name: 'Pages' }).getBoundingClientRect()
  const commandField = canvas.getByRole('button', { name: /^Paste a link, drop a \.torrent, or search/ }).getBoundingClientRect()
  const themeSwitch = canvas.getByRole('button', { name: /^Switch to the (light|dark) theme$/ }).getBoundingClientRect()
  await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
  await expect(bar.height).toBe(65)
  // The controls stand in one row in this order, and each of them keeps its room.
  await expect(links.left).toBeGreaterThanOrEqual(brand.right)
  await expect(commandField.left).toBeGreaterThanOrEqual(links.right)
  await expect(themeSwitch.left).toBeGreaterThanOrEqual(commandField.right)
  await expect(commandField.width).toBeGreaterThanOrEqual(160)
}

export const ControlsHaveRoomAt768 = {
  ...Wide,
  globals: { viewport: { value: 'width768', isRotated: false } },
  play: async ({ canvas }: { canvas: StoryCanvas }) => expectRoomForTheControls(canvas),
} satisfies Story

export const ControlsHaveRoomAt1024 = {
  ...Wide,
  globals: { viewport: { value: 'width1024', isRotated: false } },
  play: async ({ canvas }: { canvas: StoryCanvas }) => expectRoomForTheControls(canvas),
} satisfies Story

export const ControlsHaveRoomAt1440 = {
  ...Wide,
  play: async ({ canvas }: { canvas: StoryCanvas }) => expectRoomForTheControls(canvas),
} satisfies Story
