import { expect, test } from 'bun:test'
import { loadTheme, parseTheme, saveTheme } from './theme'

/** A storage like the one of the browser, with only the two functions that the page uses. */
function createStorage(values: Record<string, string> = {}) {
  return {
    values,
    getItem: (key: string) => values[key] ?? null,
    setItem: (key: string, value: string) => {
      values[key] = value
    },
  }
}

const BLOCKED_STORAGE = {
  getItem: () => {
    throw new Error('The storage is blocked.')
  },
  setItem: () => {
    throw new Error('The storage is blocked.')
  },
}

test.each([
  ['light', 'light'],
  ['dark', 'dark'],
  [null, 'dark'],
  ['', 'dark'],
  ['Light', 'dark'],
  ['system', 'dark'],
] as const)('the stored value %p gives the theme %p', (value, theme) => {
  expect(parseTheme(value)).toBe(theme)
})

test('the theme is saved and loaded under a key that carries the app name', () => {
  const storage = createStorage()

  saveTheme(() => storage, 'light')

  expect(storage.values).toEqual({ 'ongoarr.theme': 'light' })
  expect(loadTheme(() => createStorage({ 'ongoarr.theme': 'light' }))).toBe('light')
})

test('a storage without a value for the page gives the dark theme', () => {
  expect(loadTheme(() => createStorage({ 'other-app.theme': 'light' }))).toBe('dark')
})

test('a blocked storage gives the dark theme and does not fail the page', () => {
  const refuseAccess = (): never => {
    throw new Error('The access to the storage is denied.')
  }

  expect(loadTheme(() => BLOCKED_STORAGE)).toBe('dark')
  expect(() => saveTheme(() => BLOCKED_STORAGE, 'light')).not.toThrow()
  expect(loadTheme(refuseAccess)).toBe('dark')
  expect(() => saveTheme(refuseAccess, 'light')).not.toThrow()
})

/**
 * Runs the script that the page holds in its head, with a stand-in for the storage and for the document.
 * Returns the theme attribute that the script set on the root element, or nothing.
 */
async function runThemeScriptOfPage(storage: { getItem: (key: string) => string | null }): Promise<string | undefined> {
  // The fetch of Bun reads a file address. The types of the page have no file functions.
  const html = await (await fetch(new URL('./index.html', import.meta.url))).text()
  const head = html.slice(0, html.indexOf('</head>'))
  const script = /<script>([\s\S]*?)<\/script>/.exec(head)![1]!
  const root = { dataset: {} as Record<string, string> }
  new Function('localStorage', 'document', script)(storage, { documentElement: root })
  return root.dataset.theme
}

test('the script in the head of the page sets a stored light theme', async () => {
  const saved = createStorage()
  saveTheme(() => saved, 'light')

  expect(await runThemeScriptOfPage(saved)).toBe('light')
})

test.each([
  ['a stored dark theme', createStorage({ 'ongoarr.theme': 'dark' })],
  ['an unknown stored value', createStorage({ 'ongoarr.theme': 'purple' })],
  ['no stored value', createStorage()],
  ['a blocked storage', BLOCKED_STORAGE],
])('the script in the head of the page leaves the dark theme for %s', async (_case, storage) => {
  expect(await runThemeScriptOfPage(storage)).toBeUndefined()
})
