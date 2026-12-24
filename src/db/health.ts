// Keeps the database reachable. On an iPad the browser may cut the connection to the storage while
// the app is in the background ("Connection to Indexed Database server lost"), or simply never
// answer again. Without help every later question fails or waits for ever, and the screen stays
// empty. Here: notice it, open the connection again, and let the live queries ask once more.

import { db } from './db'

const PROBE_MS = 5000
const OPEN_MS = 6000
const LOG = 'kagaku:errors'

export interface Trouble {
  at: number
  where: string
  text: string
}

/** The last few problems, for the Settings page (so he can send a screenshot). */
export function troubles(): Trouble[] {
  try {
    return JSON.parse(localStorage.getItem(LOG) ?? '[]') as Trouble[]
  } catch {
    return []
  }
}

export function clearTroubles() {
  try {
    localStorage.removeItem(LOG)
  } catch {
    // Nothing to clear then.
  }
}

export function noteTrouble(where: string, e: unknown) {
  const x = e as { name?: string; message?: string } | undefined
  const text = [x?.name, x?.message ?? String(e)].filter(Boolean).join(': ').slice(0, 300)
  console.warn(`[${where}]`, e)
  try {
    const list = troubles()
    if (list[0]?.text === text && Date.now() - list[0].at < 60_000) return
    localStorage.setItem(LOG, JSON.stringify([{ at: Date.now(), where, text }, ...list].slice(0, 20)))
  } catch {
    // Storage blocked: the console has it.
  }
}

const NAMES = ['UnknownError', 'InvalidStateError', 'DatabaseClosedError', 'OpenFailedError', 'TransactionInactiveError', 'TimeoutError']
export function isStorageError(e: unknown): boolean {
  const x = e as { name?: string; message?: string; inner?: unknown } | undefined
  if (!x) return false
  return NAMES.includes(x.name ?? '') || /indexed ?d(ata)?b|database (server|connection|is closing)|connection .*lost/i.test(x.message ?? '') || (!!x.inner && isStorageError(x.inner))
}

export const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

function within<T>(p: PromiseLike<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(Object.assign(new Error('The storage did not answer.'), { name: 'TimeoutError' })), ms)
    p.then(
      (v) => (clearTimeout(t), resolve(v)),
      (e) => (clearTimeout(t), reject(e as Error)),
    )
  })
}

const again = new Set<() => void>()
/** Called after the connection was opened again: ask everything once more. */
export function onRevived(fn: () => void): () => void {
  again.add(fn)
  return () => void again.delete(fn)
}

const lost = new Set<() => void>()
let isLost = false
export const storageLost = () => isLost
export function onStorageLost(fn: () => void): () => void {
  lost.add(fn)
  return () => void lost.delete(fn)
}
function setLost(v: boolean) {
  if (isLost === v) return
  isLost = v
  for (const fn of lost) fn()
}

let reviving: Promise<boolean> | undefined
let lastRevive = 0

/** Opens the connection anew. False: the storage does not come back without a reload. */
export function revive(): Promise<boolean> {
  return (reviving ??= (async () => {
    // Several failures in a row: give it a moment instead of opening in a loop.
    const gap = Date.now() - lastRevive
    if (gap < 1000) await wait(1000 - gap)
    for (let i = 0; i < 2; i++) {
      lastRevive = Date.now()
      try {
        // A plain close also ends an opening that hangs.
        db.close()
        await within(db.open(), OPEN_MS)
        await within(db.settings.count(), PROBE_MS)
        setLost(false)
        for (const fn of [...again]) fn()
        return true
      } catch (e) {
        noteTrouble('storage', e)
        await wait(400)
      }
    }
    setLost(true)
    return false
  })().finally(() => (reviving = undefined)))
}

/** For writes and one-time reads: if the connection was cut, open it again and do it once more. */
export async function withStorage<T>(job: () => Promise<T>): Promise<T> {
  try {
    return await job()
  } catch (e) {
    if (!isStorageError(e)) throw e
    noteTrouble('storage', e)
    if (!(await revive())) throw e
    return job()
  }
}

let probing = false
/** Is the storage still there? Asked when the app comes back to the screen, or when an answer is overdue. */
export async function probe() {
  if (document.hidden || probing || reviving) return
  probing = true
  try {
    await within(db.settings.count(), PROBE_MS)
    if (isLost) await revive()
  } catch (e) {
    if (document.hidden) return
    noteTrouble('no answer', e)
    await revive()
  } finally {
    probing = false
  }
}

export function watchStorage(): () => void {
  const onBack = () => void probe()
  document.addEventListener('visibilitychange', onBack)
  window.addEventListener('pageshow', onBack)
  const onError = (e: ErrorEvent) => e.error && noteTrouble('app', e.error)
  const onRejection = (e: PromiseRejectionEvent) => {
    noteTrouble('app', e.reason)
    if (isStorageError(e.reason)) void revive()
  }
  window.addEventListener('error', onError)
  window.addEventListener('unhandledrejection', onRejection)
  // The very first question too: on a cold start it can be the one that never comes back.
  const t = setTimeout(onBack, 3000)
  return () => {
    clearTimeout(t)
    document.removeEventListener('visibilitychange', onBack)
    window.removeEventListener('pageshow', onBack)
    window.removeEventListener('error', onError)
    window.removeEventListener('unhandledrejection', onRejection)
  }
}
