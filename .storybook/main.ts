import type { StorybookConfig } from '@storybook/react-vite'
import type { Plugin } from 'vite'

// A request to this path never gets an answer. A story uses it to show a poster before its image loads.
// The story data in src/web/stories/posters.ts has the same path under the same name.
const PENDING_IMAGE_PATH = '/pending-image'

const pendingImage: Plugin = {
  name: 'pending-image',
  configureServer(server) {
    server.middlewares.use(PENDING_IMAGE_PATH, () => {})
  },
}

const config: StorybookConfig = {
  framework: '@storybook/react-vite',
  stories: ['../src/web/**/*.stories.tsx'],
  addons: ['@storybook/addon-vitest'],
  staticDirs: ['../src/web/public'],
  core: { disableTelemetry: true },
  viteFinal: (viteConfig) => ({ ...viteConfig, plugins: [...(viteConfig.plugins ?? []), pendingImage] }),
}

export default config
