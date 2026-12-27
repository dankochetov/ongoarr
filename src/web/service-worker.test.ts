import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

type FetchEvent = { request: { mode: string }; respondWith: (answer: Promise<unknown>) => void }

async function runFetch(mode: string): Promise<{ answered: boolean; answer: unknown }> {
  const handlers: Record<string, (event: FetchEvent) => void> = {}
  const self = { addEventListener: (name: string, handler: (event: FetchEvent) => void) => (handlers[name] = handler) }
  const caches = { match: async (path: string) => `cached ${path}` }
  const fetchFails = () => Promise.reject(new Error('offline'))
  new Function('self', 'caches', 'fetch', readFileSync(new URL('./public/service-worker.js', import.meta.url), 'utf8'))(self, caches, fetchFails)
  let pending: Promise<unknown> | undefined
  handlers['fetch']!({ request: { mode }, respondWith: (answer) => (pending = answer) })
  return { answered: pending !== undefined, answer: await pending }
}

test('a failed navigation gets the cached offline page', async () => {
  expect(await runFetch('navigate')).toEqual({ answered: true, answer: 'cached /offline.html' })
})

test('another request is left to the browser', async () => {
  expect((await runFetch('cors')).answered).toBe(false)
})
