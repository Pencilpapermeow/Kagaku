// Live queries that never show an empty or zero screen while they load.
//
// `useLiveQuery` starts from nothing on every visit, so with 17,000+ questions each screen
// first showed "0/0" and filled in seconds later. `useLive` starts from the last known answer
// (kept in memory; with `persist`, also for the next app start) and updates by itself as soon
// as the fresh one is ready.

import { liveQuery } from 'dexie'
import { useObservable } from 'dexie-react-hooks'
import { isStorageError, noteTrouble, onRevived, probe, revive } from './health'

/** What a query returns while it can't know yet: the last known answer stays on the screen. */
export const NOT_YET = Symbol('not yet')

/** No answer after this long: ask whether the storage is still there at all. */
const LATE = 6000

class Retry extends Error {
  constructor(readonly reason: unknown) {
    super('retry')
  }
}

/** A live query that never gives up: a failed one is asked again, after a new connection if needed. */
function steady<T>(query: () => Promise<T> | T) {
  // Dexie keeps quiet about a closed database: turned into an error of our own, we hear of it.
  const source = liveQuery(async () => {
    try {
      return await query()
    } catch (e) {
      throw new Retry(e)
    }
  })
  return {
    hasValue: () => false,
    subscribe(next: (v: T) => void) {
      let sub: { unsubscribe(): void } | undefined
      let timer: ReturnType<typeof setTimeout> | undefined
      let late: ReturnType<typeof setTimeout> | undefined
      let tries = 0
      let over = false
      const start = () => {
        clearTimeout(timer)
        clearTimeout(late)
        sub?.unsubscribe()
        if (over) return
        late = setTimeout(() => void probe(), LATE)
        sub = source.subscribe(
          (v) => {
            clearTimeout(late)
            tries = 0
            next(v)
          },
          (err: unknown) => {
            const e = err instanceof Retry ? err.reason : err
            noteTrouble('query', e)
            // A new connection starts all queries again by itself (onRevived).
            // Not for ever: some errors (one damaged row) stay the same on a new connection.
            if (isStorageError(e) && tries < 2) void revive()
            timer = setTimeout(start, Math.min(15_000, 500 * 2 ** tries++))
          },
        )
      }
      start()
      const off = onRevived(start)
      return {
        unsubscribe() {
          over = true
          clearTimeout(timer)
          clearTimeout(late)
          off()
          sub?.unsubscribe()
        },
      }
    },
  }
}

/** Same as the one of dexie-react-hooks, except that a failing query never takes the screen down. */
export function useLiveQuery<T>(query: () => Promise<T> | T, deps: unknown[]): T | undefined
export function useLiveQuery<T>(query: () => Promise<T> | T, deps: unknown[], initial: T): T
export function useLiveQuery<T>(query: () => Promise<T> | T, deps: unknown[], initial?: T): T | undefined {
  return useObservable(() => steady(query) as never, deps, initial) as T | undefined
}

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
export function useLive<T>(key: string, query: () => Promise<T | typeof NOT_YET>, opts: LiveOptions = {}): T | undefined {
  const live = useLiveQuery(async () => {
    const value = await query()
    if (value !== NOT_YET) keep(key, value, opts)
    return { key, value }
  }, [key])
  return live?.key === key && live.value !== NOT_YET ? (live.value as T) : lastKnown<T>(key, !!opts.persist)
}

/** For code that runs before React (theme at start). */
export function peek<T>(key: string): T | undefined {
  return lastKnown<T>(key, true)
}
