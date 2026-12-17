import { globSync, readFileSync } from 'node:fs'
import { storybookTest } from '@storybook/addon-vitest/vitest-plugin'
import { playwright } from '@vitest/browser-playwright'
import { defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config.ts'

const projectDirectory = decodeURIComponent(new URL('.', import.meta.url).pathname)

// A story with this tag runs in a browser that asks for reduced motion.
const REDUCED_MOTION_TAG = 'reduced-motion'
// A story with this tag runs in both browsers. Its play function asks the browser which motion setting it has.
const BOTH_MOTION_SETTINGS_TAG = 'both-motion-settings'
// A story with this tag runs in a browser whose language is German.
const OTHER_LANGUAGE_TAG = 'other-language'
// A story with this tag runs in a browser that forces the colors of the system, like a high contrast mode does.
const FORCED_COLORS_TAG = 'forced-colors'

type StoryProject = {
  name: string
  tags: { include: string[]; exclude?: string[] }
  contextOptions?: { reducedMotion?: 'reduce'; locale?: string; forcedColors?: 'active' }
}

const storyFiles = globSync('src/web/**/*.stories.tsx', { cwd: projectDirectory }).map((path) => ({
  path,
  text: readFileSync(`${projectDirectory}${path}`, 'utf8'),
}))

/**
 * The story files that hold none of the tags as a quoted text. A project for a few tagged stories skips these files,
 * because the browser loads every file that the project does not skip. A tag must be written in the story file itself.
 */
function getFilesWithoutTags(tags: string[]): string[] {
  return storyFiles.filter(({ text }) => !tags.some((tag) => text.includes(`'${tag}'`))).map(({ path }) => path)
}

function createStoryProject({ name, tags, contextOptions = {} }: StoryProject) {
  return {
    extends: true as const,
    plugins: [storybookTest({ configDir: `${projectDirectory}.storybook`, tags })],
    test: {
      name,
      // Every story has the tag 'test' without any text in its file, so this project skips no file.
      exclude: tags.include.includes('test') ? [] : getFilesWithoutTags(tags.include),
      setupFiles: ['./.storybook/fail-on-console-error.ts'],
      browser: {
        enabled: true,
        headless: true,
        provider: playwright({ contextOptions }),
        instances: [{ browser: 'chromium' as const }],
      },
    },
  }
}

// Vitest ignores vite.config.ts when this file exists, so the configuration is merged in here.
// Without the React plugin the browser cannot import React.
export default mergeConfig(
  viteConfig,
  defineConfig({
    root: projectDirectory,
    test: {
      projects: [
        createStoryProject({
          name: 'stories',
          tags: { include: ['test'], exclude: [REDUCED_MOTION_TAG, OTHER_LANGUAGE_TAG, FORCED_COLORS_TAG] },
        }),
        createStoryProject({
          name: 'stories with reduced motion',
          tags: { include: [REDUCED_MOTION_TAG, BOTH_MOTION_SETTINGS_TAG] },
          contextOptions: { reducedMotion: 'reduce' },
        }),
        createStoryProject({
          name: 'stories in another language',
          tags: { include: [OTHER_LANGUAGE_TAG] },
          contextOptions: { locale: 'de-DE' },
        }),
        createStoryProject({
          name: 'stories with forced colors',
          tags: { include: [FORCED_COLORS_TAG] },
          contextOptions: { forcedColors: 'active' },
        }),
      ],
    },
  }),
)
