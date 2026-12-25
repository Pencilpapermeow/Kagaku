// Accuracy layer 4: every new question or To Remember item waits here until Uttam has
// looked at it rendered, with its answer, and ticked it. Nothing counts as checked
// without his tick.

import { db, type QMetaRow, type QuestionRow, type RememberRow } from '../db/db'
import { NOT_YET, useLive } from '../db/live'
import { isProofPack, loadContent, PROOF_PREFIX } from './digest'

export type ReviewItem = { kind: 'question'; q: QuestionRow; meta?: QMetaRow } | { kind: 'remember'; r: RememberRow; meta?: QMetaRow }

export type ReviewFilter = 'care' | 'all'

/** Items needing extra care: answers nobody official gave, or something the transcriber flagged. */
export function needsCare(item: ReviewItem): boolean {
  const x = item.kind === 'question' ? item.q : item.r
  return x.verified === 'unverified' || !!x.uncertain
}

/** His own mistake photos were checked when he added them; the demo pack is only a demo;
 * problems made from solved questions were checked by the solver's script. */
const SKIP_PACKS = ['user', 'demo', 'family']

/** Ids still waiting for his tick, from indexes only (no question is read). */
async function waitingIds() {
  const reviewed = new Set((await db.qmeta.toArray()).filter((m) => m.reviewedAt).map((m) => m.qid))
  const of = async (t: typeof db.questions | typeof db.remember) => {
    const table = t as typeof db.questions
    const [all, unverified, uncertain, ...skip] = await Promise.all([
      table.toCollection().primaryKeys(),
      table.where('verified').equals('unverified').primaryKeys(),
      table.where('uncertain').above('').primaryKeys(),
      // A proof has no key to tick; it is checked by reading it.
      table.where('packId').startsWith(PROOF_PREFIX).primaryKeys(),
      ...SKIP_PACKS.map((p) => table.where('packId').equals(p).primaryKeys()),
    ])
    const skipped = new Set(skip.flat())
    const waiting = (id: string) => !reviewed.has(id) && !skipped.has(id)
    return { all: all.filter(waiting), care: [...new Set([...unverified, ...uncertain])].filter(waiting) }
  }
  const [questions, remember] = await Promise.all([of(db.questions), of(db.remember)])
  return { questions, remember }
}

/** Oldest pack first, then by chapter. `limit`: stop once this many are found. */
export async function reviewQueue(filter: ReviewFilter, limit = Infinity): Promise<ReviewItem[]> {
  const [ids, packs, metaRows] = await Promise.all([waitingIds(), db.packs.toArray(), db.qmeta.toArray()])
  const metas = new Map(metaRows.map((m) => [m.qid, m]))
  const packOrder = new Map(packs.sort((a, b) => a.importedAt - b.importedAt).map((p, i) => [p.id, i]))
  const key = (i: ReviewItem) => (i.kind === 'question' ? i.q : i.r)
  const sort = (items: ReviewItem[]) => items.sort((a, b) => (packOrder.get(key(a).packId) ?? 0) - (packOrder.get(key(b).packId) ?? 0) || key(a).chapter.localeCompare(key(b).chapter))
  const build = (remember: (RememberRow | undefined)[], questions: (QuestionRow | undefined)[]): ReviewItem[] => [
    ...remember.filter((r) => !!r).map((r): ReviewItem => ({ kind: 'remember', r, meta: metas.get(r.id) })),
    ...questions.filter((q) => !!q).map((q): ReviewItem => ({ kind: 'question', q, meta: metas.get(q.id) })),
  ]
  if (filter === 'care') {
    const [r, q] = await Promise.all([db.remember.bulkGet(ids.remember.care), db.questions.bulkGet(ids.questions.care)])
    return sort(build(r, q)).slice(0, limit)
  }
  const waiting = new Set([...ids.remember.all, ...ids.questions.all])
  const out: ReviewItem[] = []
  for (const p of packs) {
    if (out.length >= limit) break
    const [r, q] = await Promise.all([db.remember.where('packId').equals(p.id).toArray(), db.questions.where('packId').equals(p.id).toArray()])
    out.push(...sort(build(r, q).filter((i) => waiting.has(key(i).id))))
  }
  return out.slice(0, limit)
}

export async function reviewCounts(): Promise<{ all: number; care: number } | typeof NOT_YET> {
  const [{ complete, rows }, metas] = await Promise.all([loadContent(), db.qmeta.toArray()])
  if (!complete) return NOT_YET
  const mine = rows.filter((r) => !SKIP_PACKS.includes(r.id) && !isProofPack(r.id))
  const reviewed = new Set(metas.filter((m) => m.reviewedAt).map((m) => m.qid))
  let all = mine.reduce((n, r) => n + r.questions + r.rem.length, 0)
  if (reviewed.size) for (const r of mine) for (const ids of [r.rem, ...Object.values(r.chapters).map((d) => d.ids)]) for (const id of ids) if (reviewed.has(id)) all--
  return { all, care: mine.reduce((n, r) => n + [...r.careQ, ...r.careR].filter((id) => !reviewed.has(id)).length, 0) }
}

export function useReviewCounts() {
  return useLive('review-counts', reviewCounts, { persist: true }) ?? { all: 0, care: 0 }
}

export async function markReviewed(id: string, confirmKey: boolean) {
  const cur = await db.qmeta.get(id)
  await db.qmeta.put({ ...cur, qid: id, reviewedAt: Date.now(), keyStatus: confirmKey ? (cur?.keyStatus ?? 'confirmed') : cur?.keyStatus })
}

/** Checked by him, or came with an official key. Used to hide "unverified" labels. */
export function isTrusted(verified: string, meta?: QMetaRow): boolean {
  return verified !== 'unverified' || !!meta?.reviewedAt || meta?.keyStatus === 'confirmed' || meta?.keyStatus === 'fixed'
}
