// Live queries that never show an empty or zero screen while they load.
//
// `useLiveQuery` starts from nothing on every visit, so with 17,000+ questions each screen
// first showed "0/0" and filled in seconds later. `useLive` starts from the last known answer
// (kept in memory; with `persist`, also for the next app start) and updates by itself as soon
// as the fresh one is ready.

import { useLiveQuery } from 'dexie-react-hooks'

const memory = new Map<string, unknown>()
const heavy: string[] = []
const HEAVY_KEPT = 4
const STORE = 'kagaku:last:'

function lastKnown<T>(key: string, persist: boolean): T | undefined {
  if (memory.has(key)) return memory.get(key) as T
  if (!persist) return undefined
  try {
    const raw = localStorage.getItem(STORE + key)
    if (raw !== null) {
      const v = JSON.parse(raw) as T
      memory.set(key, v)
      return v
    }
  } catch {
    // Storage blocked or damaged: the live answer comes anyway.
  }
  return undefined
}

export function keep(key: string, value: unknown, opts: { persist?: boolean; heavy?: boolean } = {}) {
  memory.set(key, value)
  if (opts.heavy) {
    // Whole question lists: only the last few are worth their memory.
    const at = heavy.indexOf(key)
    if (at >= 0) heavy.splice(at, 1)
    heavy.push(key)
    while (heavy.length > HEAVY_KEPT) memory.delete(heavy.shift()!)
  }
  if (opts.persist) {
    try {
      localStorage.setItem(STORE + key, JSON.stringify(value))
    } catch {
      // Full or blocked: memory still has it.
    }
  }
}

export interface LiveOptions {
  /** Also remember across app starts. Value must survive JSON; never use it for secrets. */
  persist?: boolean
  /** Big value (question rows): keep only the last few of these. */
  heavy?: boolean
}

/** `key` must name everything the query depends on, e.g. `rows:ja/phy.fluids`. */
export function useLive<T>(key: string, query: () => Promise<T>, opts: LiveOptions = {}): T | undefined {
  const live = useLiveQuery(async () => {
    const value = await query()
    keep(key, value, opts)
    return { key, value }
  }, [key])
  return live?.key === key ? live.value : lastKnown<T>(key, !!opts.persist)
}

/** For code that runs before React (theme at start). */
export function peek<T>(key: string): T | undefined {
  return lastKnown<T>(key, true)
}
