// Builds practice sessions and test question lists from what is stored.

import { db, type AttemptRow, type GaltiRow, type QMetaRow, type QuestionRow } from '../db/db'
import type { Question, QuestionFormat } from '../content/schema'
import { factsOf, generateFrom, generateOne, isGeneratedId, LEVELS, parseGeneratedId } from './generate'
import type { ProblemPool, Slot } from './adaptive'
import { FAMILY_PACK, familyProblems } from '../ask/family'
import { isDrill, nextDrill } from './drill'
import { makeRng, shuffle, type Rng } from './rng'

export type PracticeMode = 'mixed' | 'questions' | 'generated' | 'mistakes' | 'bookmarks' | 'doubtful' | 'family' | 'drill'

export interface SessionParams {
  chapters?: string[]
  mode: PracticeMode
  /** Mode 'family': the solved question whose own problems are practised. */
  parent?: string
  /** Mode 'drill': one topic of the chapter's problems. */
  topic?: string
  format?: QuestionFormat
  size: number
  seed: number
}

/** Applies a "Key was wrong → fix" correction to a question. */
export function withFix(q: Question, meta?: QMetaRow): Question {
  return meta?.fixedAnswer !== undefined ? ({ ...q, answer: meta.fixedAnswer } as Question) : q
}

export async function generatedFor(chapters: string[] | undefined, rng: Rng): Promise<Question[]> {
  const items = chapters ? await db.remember.where('chapter').anyOf(chapters).toArray() : await db.remember.toArray()
  return items.flatMap((r) => generateFrom(r, rng))
}

/** Questions (stored, generated or Galti snapshots) for a list of ids. */
export async function questionsByIds(ids: string[], galti?: Map<string, GaltiRow>): Promise<Question[]> {
  const stored = await db.questions.bulkGet(ids)
  const out: Question[] = []
  ids.forEach((id, i) => {
    const q = stored[i] ?? galti?.get(id)?.snapshot
    if (q) out.push(q)
  })
  return out
}

/** Reading the whole log once is far faster than looking up hundreds of ids one by one. */
async function attemptsOf(ids: string[]): Promise<AttemptRow[]> {
  if (ids.length < 40) return db.attempts.where('qid').anyOf(ids).toArray()
  const wanted = new Set(ids)
  return (await db.attempts.toArray()).filter((a) => wanted.has(a.qid))
}

export async function buildPractice(p: SessionParams): Promise<Question[]> {
  // Easiest first, as they were written: each one prepares the next.
  if (p.mode === 'family') return p.parent ? familyProblems(p.parent) : []
  if (p.mode === 'drill') return p.chapters?.length ? nextDrill(p.chapters[0], p.topic, p.size) : []
  const rng = makeRng(p.seed)
  let pool: Question[] = []
  const inChapters = <T extends { chapter: string }>(x: T) => !p.chapters || p.chapters.includes(x.chapter)

  if (p.mode === 'mistakes') {
    const rows = (await db.galti.where('status').equals('active').toArray()).filter(inChapters)
    pool = await questionsByIds(
      rows.map((r) => r.qid),
      new Map(rows.map((r) => [r.qid, r])),
    )
  } else if (p.mode === 'bookmarks') {
    const rows = (await db.bookmarks.toArray()).filter(inChapters)
    const galti = new Map((await db.galti.bulkGet(rows.map((r) => r.qid))).filter(Boolean).map((g) => [g!.qid, g!]))
    pool = await questionsByIds(
      rows.map((r) => r.qid),
      galti,
    )
  } else if (p.mode === 'doubtful') {
    const rows = await db.qmeta.where('keyStatus').equals('doubtful').toArray()
    pool = (await questionsByIds(rows.map((r) => r.qid))).filter(inChapters)
  } else {
    if (p.mode !== 'generated') pool = p.chapters ? await db.questions.where('chapter').anyOf(p.chapters).toArray() : await db.questions.toArray()
    if (p.mode === 'questions') pool = pool.filter((q) => (q as QuestionRow).packId !== FAMILY_PACK && !isDrill(q))
    if (p.mode !== 'questions') pool = pool.concat(await generatedFor(p.chapters, rng))
  }
  if (p.format) pool = pool.filter((q) => q.format === p.format)
  if (!pool.length) return []

  // Prefer what he hasn't seen and what he got wrong; then mix the order.
  const ids = pool.map((q) => q.id)
  const [galti, metas, attempts] = await Promise.all([
    db.galti.bulkGet(ids),
    db.qmeta.bulkGet(ids),
    attemptsOf(ids),
  ])
  const seen = new Set(attempts.map((a) => a.qid))
  const lastRight = new Map<string, number>()
  for (const a of attempts) if (a.correct) lastRight.set(a.qid, Math.max(lastRight.get(a.qid) ?? 0, a.at))
  const weekAgo = Date.now() - 7 * 864e5
  const scored = pool.map((q, i) => {
    let s = rng()
    if (!seen.has(q.id)) s += 1
    if (galti[i]?.status === 'active') s += 0.7
    if ((lastRight.get(q.id) ?? 0) > weekAgo) s -= 0.5
    return { q: withFix(q, metas[i]), s }
  })
  scored.sort((a, b) => b.s - a.s)
  return shuffle(
    scored.slice(0, p.size).map((x) => x.q),
    rng,
  )
}

/**
 * A practice session as slots. "To Remember" content enters as facts (a table row, a trend) that
 * become questions only when reached, at the level he has climbed to by then (engine/adaptive.ts).
 * Stored questions are picked exactly as in buildPractice.
 */
export async function buildSlots(p: SessionParams): Promise<Slot[]> {
  if (p.mode !== 'mixed' && p.mode !== 'generated') return (await buildPractice(p)).map((q) => ({ type: 'question', q }))

  const rng = makeRng(p.seed)
  const rows = p.mode === 'generated' ? (await Promise.all([db.questions.where('packId').equals(FAMILY_PACK).toArray(), db.questions.where('packId').startsWith('drill-').toArray()])).flat() : p.chapters ? await db.questions.where('chapter').anyOf(p.chapters).toArray() : await db.questions.toArray()
  // Problems from his solved questions wait in a pool: which one comes depends on the level by then.
  const pool: ProblemPool = { left: [] }
  const inPool = (q: Question) => q.tags.includes('family') || isDrill(q)
  let stored: Question[] = rows.filter((q) => (!p.chapters || p.chapters.includes(q.chapter)) && (!p.format || q.format === p.format))
  // There are hundreds of sir's problems: in a mixed session they take at most a third of the places.
  if (p.mode === 'mixed') {
    const drills = stored.filter(isDrill)
    const few = new Set(shuffle(drills, rng).slice(0, Math.ceil(p.size / 3)))
    if (drills.length > few.size) stored = stored.filter((q) => !isDrill(q) || few.has(q))
  }
  const items = p.chapters ? await db.remember.where('chapter').anyOf(p.chapters).toArray() : await db.remember.toArray()
  let facts = items.flatMap(factsOf)
  if (p.format) {
    const probe = makeRng(1)
    facts = facts.filter((f) => LEVELS.some((level) => generateOne(f.r, { level, rng: probe, rows: f.rows.length ? f.rows : undefined, format: p.format })))
  }
  if (!stored.length && !facts.length) return []

  // What he has done with each fact before: seen? wrong and still in Galti? right recently?
  const factKey = (rid: string, rows: number[]) => `${rid}#${rows.length ? rows[0] : 't'}`
  const genAttempts = await db.attempts.where('qid').startsWith('g:').toArray()
  const seenFacts = new Set<string>()
  const lastRightFact = new Map<string, number>()
  for (const a of genAttempts) {
    const info = parseGeneratedId(a.qid)
    if (!info) continue
    for (const k of info.rows.length ? info.rows.map((row) => factKey(info.rid, [row])) : [factKey(info.rid, [])]) {
      seenFacts.add(k)
      if (a.correct) lastRightFact.set(k, Math.max(lastRightFact.get(k) ?? 0, a.at))
    }
  }
  const galtiFacts = new Set<string>()
  for (const g of await db.galti.where('status').equals('active').toArray()) {
    const info = isGeneratedId(g.qid) ? parseGeneratedId(g.qid) : undefined
    if (info) for (const k of info.rows.length ? info.rows.map((row) => factKey(info.rid, [row])) : [factKey(info.rid, [])]) galtiFacts.add(k)
  }

  const ids = stored.map((q) => q.id)
  const [galti, metas, attempts] = await Promise.all([db.galti.bulkGet(ids), db.qmeta.bulkGet(ids), attemptsOf(ids)])
  const seen = new Set(attempts.map((a) => a.qid))
  const lastRight = new Map<string, number>()
  for (const a of attempts) if (a.correct) lastRight.set(a.qid, Math.max(lastRight.get(a.qid) ?? 0, a.at))
  const weekAgo = Date.now() - 7 * 864e5

  const scored: { slot: Slot; s: number; own?: Question }[] = [
    ...stored.map((q, i) => {
      let s = rng()
      if (!seen.has(q.id)) s += 1
      if (galti[i]?.status === 'active') s += 0.7
      if ((lastRight.get(q.id) ?? 0) > weekAgo) s -= 0.5
      const own = withFix(q, metas[i])
      return { slot: (inPool(q) ? { type: 'problem', pool } : { type: 'question', q: own }) as Slot, s, own }
    }),
    ...facts.map((f) => {
      const k = factKey(f.r.id, f.rows)
      let s = rng()
      if (!seenFacts.has(k)) s += 1
      if (galtiFacts.has(k)) s += 0.7
      if ((lastRightFact.get(k) ?? 0) > weekAgo) s -= 0.5
      return { slot: { type: 'fact', r: f.r, rows: f.rows } as Slot, s }
    }),
  ]
  scored.sort((a, b) => b.s - a.s)
  pool.left = scored.filter((x) => x.slot.type === 'problem').map((x) => x.own!)
  return shuffle(
    scored.slice(0, p.size).map((x) => x.slot),
    rng,
  )
}

export interface CustomTestParams {
  chapters: string[]
  count: number
  includeGenerated: boolean
  formats?: QuestionFormat[]
  seed: number
}

/** Picks questions for "Create your own test", spread evenly over the chosen chapters. */
export async function pickTestQuestions(p: CustomTestParams): Promise<Question[]> {
  const rng = makeRng(p.seed)
  const byChapter = new Map<string, Question[]>()
  const stored: Question[] = (await db.questions.where('chapter').anyOf(p.chapters).toArray()).filter((q) => p.includeGenerated || !isDrill(q))
  const all = p.includeGenerated ? stored.concat(await generatedFor(p.chapters, rng)) : stored
  for (const q of all) {
    if (p.formats?.length && !p.formats.includes(q.format)) continue
    byChapter.set(q.chapter, [...(byChapter.get(q.chapter) ?? []), q])
  }
  const lists = [...byChapter.values()].map((l) => shuffle(l, rng))
  const out: Question[] = []
  while (out.length < p.count && lists.some((l) => l.length)) for (const l of lists) if (l.length && out.length < p.count) out.push(l.pop()!)
  const metas = await db.qmeta.bulkGet(out.map((q) => q.id))
  return out.map((q, i) => withFix(q, metas[i]))
}
