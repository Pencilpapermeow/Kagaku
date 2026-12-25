// Chachu ki thaali: he collects questions that stand on the same idea, writes one message, and sends
// them together. The open thaali waits on this device (kv "thaali"); once sent, everything about it is
// read from the asks and solutions, so it is there on every device.

import { db } from '../db/db'
import { useLiveQuery } from '../db/live'
import type { Question } from '../content/schema'
import type { Response } from '../engine/marking'
import { originalOf } from './build'
import type { AskRow, ClaudeSolution, Lesson } from './types'

export const MAX_THAALI = 10
const KEY = 'thaali'

/** `q` is kept only for questions that aren't stored (made on the spot): they exist only as shown. */
export interface Plate {
  qid: string
  response?: Response
  timeMs?: number
  q?: Question
}

async function read(): Promise<Plate[]> {
  return ((await db.kv.get(KEY))?.value as Plate[] | undefined) ?? []
}
const write = (list: Plate[]) => db.kv.put({ key: KEY, value: list, at: Date.now() })

export const useThaali = (): Plate[] => useLiveQuery(read, [], [])

/** How many of them found a place. */
export async function addToThaali(items: Plate[]): Promise<number> {
  return db.transaction('rw', db.kv, async () => {
    const list = await read()
    const fresh = items.filter((x) => !list.some((y) => y.qid === x.qid)).slice(0, Math.max(0, MAX_THAALI - list.length))
    if (fresh.length) await write([...list, ...fresh])
    return fresh.length
  })
}

export async function removeFromThaali(qid: string): Promise<void> {
  await db.transaction('rw', db.kv, async () => write((await read()).filter((x) => x.qid !== qid)))
}

export const emptyThaali = () => write([])

/** The questions themselves, in order. One whose pack was removed is left out. */
export async function served(list: Plate[]): Promise<{ q: Question; response?: Response; timeMs?: number }[]> {
  const stored = await db.questions.bulkGet(list.map((x) => x.qid))
  const found = await Promise.all(list.map(async (x, i) => (stored[i] ? originalOf(stored[i] as Question) : x.q)))
  return list.flatMap((x, i) => (found[i] ? [{ q: found[i]!, response: x.response, timeMs: x.timeMs }] : []))
}

export interface Sent {
  id: string
  at: number
  qids: string[]
  lesson?: Lesson
  /** Answers that have arrived. */
  done: number
}

/** All thaalis that were sent, newest first (from his asks on this device, and from the answers on any). */
export async function sentThaalis(): Promise<Sent[]> {
  const [asks, sols] = await Promise.all([db.asks.filter((a) => !!a.thaali).toArray(), db.solutions.filter((s) => !!s.thaali).toArray()])
  const all = new Map<string, { asks: AskRow[]; sols: ClaudeSolution[] }>()
  const of = (id: string) => all.get(id) ?? all.set(id, { asks: [], sols: [] }).get(id)!
  for (const a of asks) of(a.thaali!).asks.push(a)
  for (const s of sols) of(s.thaali!).sols.push(s)
  return [...all]
    .map(([id, x]) => {
      const order = [...x.asks].sort((a, b) => a.at - b.at).map((a) => a.qid)
      const rest = [...x.sols].sort((a, b) => (a.place ?? 0) - (b.place ?? 0) || a.at - b.at).map((s) => s.qid)
      return { id, at: Math.min(...x.asks.map((a) => a.at), ...x.sols.map((s) => s.at)), qids: [...new Set([...order, ...rest])], lesson: x.sols.find((s) => s.lesson)?.lesson, done: new Set(x.sols.map((s) => s.qid)).size }
    })
    .sort((a, b) => b.at - a.at)
}
