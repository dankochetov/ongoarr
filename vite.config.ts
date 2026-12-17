import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// The page sends its API requests to the port of the server, which the .env file can change.
const serverPort = loadEnv('development', process.cwd(), '').PORT ?? '8080'

export default defineConfig({
  root: 'src/web',
  plugins: [react()],
  build: { outDir: '../../dist', emptyOutDir: true },
  server: {
    // The prefix ends with a slash, so that the module /api.ts of the page is not sent to the server.
    proxy: { '/api/': `http://localhost:${serverPort}` },
  },
})
