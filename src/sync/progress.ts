// Practice progress in device sync: answers, Galti, bookmarks, key checks and submitted tests.
//
// He practises on both devices between two syncs, so nothing here is ever "one side wins":
//  - answers are a log that only grows: both logs are joined (the daily counts are made from them);
//  - Galti, bookmarks and key checks are merged row by row against what both sides last agreed on
//    (kept in `kv`), so removing a row travels too;
//  - a submitted test never changes; a test still being written stays on its device.

import { canonicalJson, sha256Hex } from '../content/hash'
import { db, type AttemptRow, type BookmarkRow, type GaltiRow, type QMetaRow, type TestRow } from '../db/db'
import { isEmpty, type Response } from '../engine/marking'
import { localDate } from '../engine/progress'
import type { Kind, LocalItem } from './kinds'

const dec = new TextDecoder()
const fpOf = async (text: string) => (await sha256Hex(text)).slice(0, 32)

// ---------------------------------------------------------------------------- answers: one file per day
type Answer = Omit<AttemptRow, 'id'>

/** Same on every device, whatever its time zone. */
const dayOf = (at: number) => new Date(at).toISOString().slice(0, 10)
const answerKey = (a: Answer) => `${a.at}|${a.qid}|${a.mode}`

function answersText(rows: AttemptRow[]): string {
  const list = rows.map(({ id: _id, ...a }) => a).sort((a, b) => a.at - b.at || (a.qid < b.qid ? -1 : a.qid > b.qid ? 1 : 0) || (a.mode < b.mode ? -1 : 1))
  return canonicalJson(list)
}
const ofDay = (day: string) => {
  const from = Date.parse(`${day}T00:00:00Z`)
  return db.attempts.where('at').between(from, from + 86_400_000, true, false).toArray()
}

/** Daily counts again from the log, for the days that got new answers. Never lower than before. */
async function recount(dates: Set<string>) {
  for (const date of dates) {
    const [y, m, d] = date.split('-').map(Number)
    const rows = (await db.attempts.where('at').between(new Date(y, m - 1, d).getTime(), new Date(y, m - 1, d + 1).getTime(), true, false).toArray()).filter((a) => !isEmpty(a.response as Response | undefined))
    const old = await db.days.get(date)
    const answered = Math.max(old?.answered ?? 0, rows.length)
    if (answered) await db.days.put({ date, answered, correct: Math.max(old?.correct ?? 0, rows.filter((a) => a.correct).length) })
  }
}

export const attempts: Kind = {
  name: 'attempts',
  dir: 'progress/answers',
  ext: '.json',
  keepAlways: true,
  async list() {
    const days = new Map<string, AttemptRow[]>()
    for (const a of await db.attempts.toArray()) {
      const d = dayOf(a.at)
      const g = days.get(d)
      if (g) g.push(a)
      else days.set(d, [a])
    }
    const out = new Map<string, LocalItem>()
    for (const [d, rows] of days) out.set(d, { fp: await fpOf(answersText(rows)) })
    return out
  },
  async fingerprint(day) {
    const rows = await ofDay(day)
    return rows.length ? fpOf(answersText(rows)) : undefined
  },
  async files(day) {
    const rows = await ofDay(day)
    return rows.length ? [{ path: `progress/answers/${day}.json`, data: answersText(rows) }] : []
  },
  async apply(day, main) {
    const text = dec.decode(main)
    const there = JSON.parse(text) as Answer[]
    if (!Array.isArray(there) || there.some((a) => typeof a.qid !== 'string' || typeof a.at !== 'number' || dayOf(a.at) !== day)) throw new Error('not a day of answers')
    let added = 0
    await db.transaction('rw', [db.attempts, db.days], async () => {
      const have = new Set((await ofDay(day)).map(answerKey))
      const fresh = there.filter((a) => !have.has(answerKey(a)))
      added = fresh.length
      if (!added) return
      await db.attempts.bulkAdd(fresh)
      await recount(new Set(fresh.map((a) => localDate(a.at))))
    })
    return { agreed: await fpOf(text), answers: added }
  },
  async remove() {},
  async resolve() {
    return 'pull' // joins both logs, then sends the joined one
  },
}

// ---------------------------------------------------------------------------- rows merged one by one
type Row = { qid: string }
type Rows<T> = Record<string, T>

const baseKey = (key: string) => `sync-base:${key}`

/** Three-way, row by row. A row that was removed on one side and changed on the other stays. */
export function mergeRows<T>(base: Rows<T>, here: Rows<T>, there: Rows<T>, both: (b: T | undefined, h: T, t: T) => T): Rows<T> {
  const out: Rows<T> = {}
  const same = (a: T | undefined, b: T | undefined) => (a === undefined || b === undefined ? a === b : canonicalJson(a) === canonicalJson(b))
  for (const k of new Set([...Object.keys(base), ...Object.keys(here), ...Object.keys(there)])) {
    const b = base[k] as T | undefined
    const h = here[k] as T | undefined
    const t = there[k] as T | undefined
    const v = same(h, t) || same(t, b) ? h : same(h, b) ? t : h === undefined ? t : t === undefined ? h : both(b, h, t)
    if (v !== undefined) out[k] = v
  }
  return out
}

interface RowTable<T> {
  toArray(): Promise<T[]>
  bulkPut(rows: T[]): PromiseLike<unknown>
  bulkDelete(keys: string[]): PromiseLike<unknown>
}

function rowKind<T extends Row>(name: string, table: () => RowTable<T>, shards: number, both: (b: T | undefined, h: T, t: T) => T): Kind {
  const dir = `progress/${name}`
  // One file would be sent again after every answer; many small ones keep each sync small.
  const shardOf = (qid: string) => {
    let h = 2166136261
    for (let i = 0; i < qid.length; i++) h = Math.imul(h ^ qid.charCodeAt(i), 16777619)
    return ((h >>> 0) % shards).toString(16).padStart(2, '0')
  }
  const index = (rows: T[]): Rows<T> => Object.fromEntries(rows.map((r) => [r.qid, r]))
  const local = async (id: string) => index((await table().toArray()).filter((r) => shardOf(r.qid) === id))
  const text = (rows: Rows<T>) => canonicalJson(rows)

  const merge = async (id: string, there: Rows<T>) => {
    const key = `${name}/${id}`
    await db.transaction('rw', [db.table(name), db.kv, db.syncBase], async () => {
      const agreed = (await db.syncBase.get(key)) && (await db.kv.get(baseKey(key)))
      const here = await local(id)
      const next = mergeRows<T>(agreed ? (JSON.parse(agreed.value as string) as Rows<T>) : {}, here, there, both)
      const changed = Object.keys(next).filter((k) => !here[k] || canonicalJson(here[k]) !== canonicalJson(next[k]))
      const gone = Object.keys(here).filter((k) => !next[k])
      if (changed.length) await table().bulkPut(changed.map((k) => next[k]))
      if (gone.length) await table().bulkDelete(gone)
    })
  }

  return {
    name,
    dir,
    ext: '.json',
    async list() {
      const groups = new Map<string, T[]>()
      for (const r of await table().toArray()) {
        const s = shardOf(r.qid)
        const g = groups.get(s)
        if (g) g.push(r)
        else groups.set(s, [r])
      }
      const out = new Map<string, LocalItem>()
      for (const [s, rows] of groups) out.set(s, { fp: await fpOf(text(index(rows))) })
      return out
    },
    async fingerprint(id) {
      const rows = await local(id)
      return Object.keys(rows).length ? fpOf(text(rows)) : undefined
    },
    async files(id) {
      const rows = await local(id)
      return Object.keys(rows).length ? [{ path: `${dir}/${id}.json`, data: text(rows) }] : []
    },
    async apply(id, main) {
      const t = dec.decode(main)
      const there = JSON.parse(t) as Rows<T>
      if (!there || typeof there !== 'object' || Object.entries(there).some(([k, r]) => r?.qid !== k)) throw new Error(`not a ${name} file`)
      await merge(id, there)
      return { agreed: await fpOf(t), answers: 0 }
    },
    async agreed(id, t) {
      await db.kv.put({ key: baseKey(`${name}/${id}`), value: t, at: Date.now() })
    },
    async remove(id) {
      await merge(id, {})
      await db.kv.delete(baseKey(`${name}/${id}`))
    },
    async resolve() {
      return 'pull' // merges row by row, then sends the result if it differs
    },
  }
}

/** Wrong on both devices: every mistake counts, the later answer decides where the question stands. */
export function mergeGalti(b: GaltiRow | undefined, h: GaltiRow, t: GaltiRow): GaltiRow {
  const [last, first] = h.lastAt >= t.lastAt ? [h, t] : [t, h]
  const wrongCount = b ? Math.max(h.wrongCount, t.wrongCount, h.wrongCount + t.wrongCount - b.wrongCount) : Math.max(h.wrongCount, t.wrongCount)
  const out: GaltiRow = { ...last, addedAt: Math.min(h.addedAt, t.addedAt), wrongCount }
  const reason = last.reason ?? first.reason
  const note = last.note ?? first.note
  const snapshot = last.snapshot ?? first.snapshot
  if (reason) out.reason = reason
  if (note) out.note = note
  if (snapshot) out.snapshot = snapshot
  return out
}

export const galti = rowKind<GaltiRow>('galti', () => db.galti as unknown as RowTable<GaltiRow>, 64, mergeGalti)
export const bookmarks = rowKind<BookmarkRow>('bookmarks', () => db.bookmarks as unknown as RowTable<BookmarkRow>, 1, (_b, h, t) => (h.at >= t.at ? h : t))
export const qmeta = rowKind<QMetaRow>('qmeta', () => db.qmeta as unknown as RowTable<QMetaRow>, 8, (b, h, t) => {
  // Field by field: what this device changed stays, everything else comes from the other one.
  const out: Record<string, unknown> = { qid: h.qid }
  const f = (r: QMetaRow | undefined, k: string) => (r as unknown as Record<string, unknown> | undefined)?.[k]
  for (const k of new Set([...Object.keys(h), ...Object.keys(t)])) {
    const v = canonicalJson(f(h, k) ?? null) === canonicalJson(f(b, k) ?? null) ? f(t, k) : f(h, k)
    if (v !== undefined) out[k] = v
  }
  return out as unknown as QMetaRow
})

// ---------------------------------------------------------------------------- submitted tests
export const tests: Kind = {
  name: 'tests',
  dir: 'progress/tests',
  ext: '.json',
  keepAlways: true,
  async list() {
    const out = new Map<string, LocalItem>()
    for (const t of await db.tests.toArray()) out.set(t.id, { fp: await fpOf(canonicalJson(t)), busy: t.state !== 'submitted' })
    return out
  },
  async fingerprint(id) {
    const t = await db.tests.get(id)
    return t ? fpOf(canonicalJson(t)) : undefined
  },
  async files(id) {
    const t = await db.tests.get(id)
    return t ? [{ path: `progress/tests/${id}.json`, data: canonicalJson(t) }] : []
  },
  async apply(id, main) {
    const t = JSON.parse(dec.decode(main)) as TestRow
    if (t.id !== id || t.state !== 'submitted' || !Array.isArray(t.sections) || !t.responses) throw new Error('not a submitted test')
    await db.tests.put(t)
  },
  async remove() {},
  async resolve(id, main) {
    const here = await db.tests.get(id)
    if (!here) return 'pull'
    if (canonicalJson(here) === dec.decode(main)) return 'same'
    return ((JSON.parse(dec.decode(main)) as TestRow).submittedAt ?? 0) > (here.submittedAt ?? 0) ? 'pull' : 'push'
  },
}

export const PROGRESS_KINDS: Kind[] = [attempts, galti, bookmarks, qmeta, tests]
