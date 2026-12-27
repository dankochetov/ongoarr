import { readFileSync } from 'node:fs'

/**
 * Names the built page. The built index.html holds the hashed file names of the assets, so every change of the page
 * changes the id. The id is an empty string when the file is missing, as in development.
 */
export function readBuildId(path = './dist/index.html'): string {
  try {
    return Bun.hash(readFileSync(path)).toString(36)
  } catch {
    return ''
  }
}
