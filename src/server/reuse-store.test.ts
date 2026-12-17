import { expect, test } from 'bun:test'
import { createReuseStore } from './reuse-store'

/** Gives each load a new value, so an answer shows which load made it. */
function createLoader() {
  let loadCount = 0
  return { load: async () => `answer ${(loadCount += 1)}` }
}

test('a second request inside 15 seconds loads nothing, and a request after that time loads again', async () => {
  const reuse = createReuseStore<string>(15000)
  const loader = createLoader()

  expect(await reuse('series', 1000, loader.load)).toBe('answer 1')
  expect(await reuse('series', 15999, loader.load)).toBe('answer 1')
  expect(await reuse('series', 16000, loader.load)).toBe('answer 2')
  expect(await reuse('series', 30999, loader.load)).toBe('answer 2')
})

test('each key has its own value and its own time', async () => {
  const reuse = createReuseStore<string>(15000)
  const loader = createLoader()

  expect(await reuse('episodes of 101', 0, loader.load)).toBe('answer 1')
  expect(await reuse('episodes of 202', 10000, loader.load)).toBe('answer 2')
  expect(await reuse('episodes of 101', 14000, loader.load)).toBe('answer 1')
  expect(await reuse('episodes of 101', 20000, loader.load)).toBe('answer 3')
  expect(await reuse('episodes of 202', 20000, loader.load)).toBe('answer 2')
})

test('two requests at the same time share one load', async () => {
  const reuse = createReuseStore<string>(15000)
  const loader = createLoader()

  const answers = await Promise.all([reuse('series', 0, loader.load), reuse('series', 0, loader.load)])

  expect(answers).toEqual(['answer 1', 'answer 1'])
})

test('a failed load is not kept, so the next request loads again', async () => {
  const reuse = createReuseStore<string>(15000)
  const failingLoad = async () => {
    throw new Error('Sonarr cannot be reached.')
  }

  await expect(reuse('series', 0, failingLoad)).rejects.toThrow('Sonarr cannot be reached.')
  expect(await reuse('series', 1, async () => 'answer after the failure')).toBe('answer after the failure')
})

test('a load that still runs is shared also after the 15 seconds', async () => {
  const reuse = createReuseStore<string>(15000)
  const finishLoads: (() => void)[] = []
  const slowLoad = () =>
    new Promise<string>((resolve) => {
      const answer = `slow answer ${finishLoads.length + 1}`
      finishLoads.push(() => resolve(answer))
    })

  const first = reuse('series', 0, slowLoad)
  const second = reuse('series', 20000, slowLoad)
  for (const finishLoad of finishLoads) finishLoad()

  expect(await Promise.all([first, second])).toEqual(['slow answer 1', 'slow answer 1'])
  // The answer counts from the start of its load, so the next request loads again.
  expect(await reuse('series', 20001, async () => 'next answer')).toBe('next answer')
})

test('a fresh request loads again inside the time and replaces the kept value', async () => {
  const reuse = createReuseStore<string>(15000)
  const loader = createLoader()

  expect(await reuse('series', 0, loader.load)).toBe('answer 1')
  expect(await reuse('series', 1000, loader.load, { isFresh: true })).toBe('answer 2')
  expect(await reuse('series', 2000, loader.load)).toBe('answer 2')
})

test('a fresh request shares a load that still runs', async () => {
  const reuse = createReuseStore<string>(15000)
  const loader = createLoader()

  const first = reuse('series', 0, loader.load)
  const fresh = reuse('series', 0, loader.load, { isFresh: true })
  const answers = await Promise.all([first, fresh])

  expect(answers).toEqual(['answer 1', 'answer 1'])
})

test('with the lifetime 0 only requests at the same time share a load', async () => {
  const reuse = createReuseStore<string>(0)
  const loader = createLoader()

  const answers = await Promise.all([reuse('series', 0, loader.load), reuse('series', 0, loader.load)])

  expect(answers).toEqual(['answer 1', 'answer 1'])
  expect(await reuse('series', 0, loader.load)).toBe('answer 2')
})
