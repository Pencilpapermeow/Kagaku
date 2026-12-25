// Search index: plain lower-case text of every question and To Remember item. Built only when
// he starts typing, in small steps so the screen never freezes, and kept until packs change.

import { db, type QuestionRow, type RememberRow } from '../db/db'
import { plainText } from '../ui/rich'

interface Entry {
  kind: 'q' | 'r'
  id: string
  text: string
}

interface Index {
  sig: string
  entries: Entry[]
  /** Question ids not read yet. */
  todo: string[]
}

const STEP = 400
let index: Index | undefined

export function rememberText(r: RememberRow): string {
  const parts = [r.title, r.topic ?? '']
  if (r.kind === 'formula') parts.push(r.latex, r.condition ?? '', r.note ?? '')
  if (r.kind === 'note') parts.push(r.body)
  if (r.kind === 'table') parts.push(...r.columns.map((c) => c.label), ...r.rows.flatMap((row) => Object.values(row)))
  if (r.kind === 'trend') parts.push(r.property, ...r.order, r.exceptions ?? '')
  return parts.map(plainText).join(' ').toLowerCase()
}

export function questionText(x: QuestionRow): string {
  return [x.stem, x.topic ?? '', 'options' in x ? x.options.map((o) => o.text ?? '').join(' ') : '', 'assertion' in x ? `${x.assertion} ${x.reason}` : '', x.format === 'proof' ? (x.title ?? '') : '', x.source?.label ?? '']
    .map(plainText)
    .join(' ')
    .toLowerCase()
}

async function signature(): Promise<string> {
  const [packs, q, r] = await Promise.all([db.packs.toArray(), db.questions.count(), db.remember.count()])
  return `${db.name}|${packs.length}|${Math.max(0, ...packs.map((p) => p.importedAt))}|${q}|${r}`
}

/** Builds (or continues) the index. Returns false when stopped early because `alive()` said no. */
export async function buildSearchIndex(alive: () => boolean, onProgress?: (done: number, total: number) => void): Promise<boolean> {
  const sig = await signature()
  if (index?.sig !== sig) {
    const [rem, ids] = await Promise.all([db.remember.toArray(), db.questions.toCollection().primaryKeys()])
    index = { sig, entries: rem.map((r) => ({ kind: 'r', id: r.id, text: rememberText(r) })), todo: ids }
  }
  const own = index
  const total = own.todo.length + own.entries.length
  while (own.todo.length) {
    if (!alive()) return false
    const step = own.todo.slice(0, STEP)
    const rows = await db.questions.bulkGet(step)
    if (index !== own) return false
    // Another run of the same index may have done this step meanwhile.
    if (own.todo[0] === step[0]) {
      own.todo.splice(0, step.length)
      for (const x of rows) if (x) own.entries.push({ kind: 'q', id: x.id, text: questionText(x) })
    }
    onProgress?.(own.entries.length, total)
    await new Promise((r) => setTimeout(r, 0))
  }
  return true
}

export interface Hits {
  rem: RememberRow[]
  qs: QuestionRow[]
}

export async function searchIndex(words: string[], limit = 40): Promise<Hits> {
  const ids = { q: [] as string[], r: [] as string[] }
  for (const e of index?.entries ?? []) {
    if (ids[e.kind].length < limit && words.every((w) => e.text.includes(w))) ids[e.kind].push(e.id)
  }
  const [rem, qs] = await Promise.all([db.remember.bulkGet(ids.r), db.questions.bulkGet(ids.q)])
  return { rem: rem.filter((x) => !!x), qs: qs.filter((x) => !!x) }
}
