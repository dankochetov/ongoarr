import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const ROOT_DIRECTORY = join(import.meta.dir, '../..')
const ADDRESS = /https?:\/\/[^\s"'`)]+/g
// An address of a font, a style or a script. Other strings of the script, such as links to trackers, are allowed.
const LOADED_ADDRESS = /\.(woff2?|ttf|otf|css|m?js)([?#].*)?$|^https?:\/\/(fonts\.|cdn\.|[^/]*cdn)/

// The name of the SVG namespace in the image of a select arrow. A browser never loads it.
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'

let outputDirectory = ''
let files: string[] = []

beforeAll(async () => {
  outputDirectory = await mkdtemp(join(tmpdir(), 'ongoarr-build-'))
  const build = Bun.spawn([process.execPath, 'x', 'vite', 'build', '--outDir', outputDirectory, '--emptyOutDir'], {
    cwd: ROOT_DIRECTORY,
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const [output, exitCode] = await Promise.all([new Response(build.stderr).text(), build.exited])
  if (exitCode !== 0) throw new Error(`The build failed. Fix the error and run the test again.\n${output}`)
  files = await readdir(outputDirectory, { recursive: true })
}, 60_000)

afterAll(() => rm(outputDirectory, { recursive: true, force: true }))

async function findAddresses(extension: string): Promise<string[]> {
  const found: string[] = []
  for (const file of files.filter((name) => name.endsWith(extension))) {
    found.push(...((await readFile(join(outputDirectory, file), 'utf8')).match(ADDRESS) ?? []).filter((address) => address !== SVG_NAMESPACE))
  }
  return found
}

test('the HTML and the CSS of the built page hold no address of another host', async () => {
  expect([...(await findAddresses('.html')), ...(await findAddresses('.css'))]).toEqual([])
})

test('the script of the built page loads no font, style or script from another host', async () => {
  expect((await findAddresses('.js')).filter((address) => LOADED_ADDRESS.test(address))).toEqual([])
})

test('the built page carries the license of each font family', () => {
  expect(files.filter((file) => file.startsWith('licenses/')).sort()).toEqual([
    'licenses/JetBrainsMono-OFL.txt',
    'licenses/Onest-OFL.txt',
    'licenses/Unbounded-OFL.txt',
  ])
})
