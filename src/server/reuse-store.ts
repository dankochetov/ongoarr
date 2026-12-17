/**
 * Keeps each loaded value under its key for a time. A request inside that time gets the kept value,
 * and a later request loads again. The caller passes the current time, so the store reads no clock.
 * A fresh request does not take a kept value. It shares a load that still runs,
 * or it loads again and replaces the kept value.
 */
export function createReuseStore<Value>(lifetimeMilliseconds: number) {
  type Entry = { loadedAt: number; value: Promise<Value>; isLoading: boolean }
  const entries = new Map<string, Entry>()

  return function reuse(
    key: string,
    now: number,
    load: () => Promise<Value>,
    { isFresh = false }: { isFresh?: boolean } = {},
  ): Promise<Value> {
    const kept = entries.get(key)
    // A load that still runs is shared at every time, so a slow service gets one request and not one for each caller.
    if (kept !== undefined && (kept.isLoading || (!isFresh && now - kept.loadedAt < lifetimeMilliseconds))) {
      return kept.value
    }
    // An expired entry is removed here, because most keys are never asked for again.
    for (const [oldKey, old] of entries) {
      if (!old.isLoading && now - old.loadedAt >= lifetimeMilliseconds) entries.delete(oldKey)
    }
    const entry: Entry = { loadedAt: now, value: load(), isLoading: true }
    entries.set(key, entry)
    entry.value.then(
      () => {
        entry.isLoading = false
        if (lifetimeMilliseconds <= 0 && entries.get(key) === entry) entries.delete(key)
      },
      // A failed load is not kept. The key can already hold a later load, which stays.
      () => {
        if (entries.get(key) === entry) entries.delete(key)
      },
    )
    return entry.value
  }
}
