import { afterEach, beforeEach, expect, vi } from 'vitest'
import type { MockInstance } from 'vitest'

let consoleError: MockInstance

// React reports a wrong prop or a missing key through console.error, without an exception.
beforeEach(() => {
  consoleError = vi.spyOn(console, 'error')
})

afterEach(() => {
  try {
    expect(consoleError).not.toHaveBeenCalled()
  } finally {
    consoleError.mockRestore()
  }
})
