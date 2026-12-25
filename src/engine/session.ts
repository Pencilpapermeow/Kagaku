// Builds practice sessions and test question lists from what is stored.

import { db, type GaltiRow, type QMetaRow } from '../db/db'
import { FORMATS, type Question, type QuestionFormat } from '../content/schema'
import { factsOf, generateFrom, generateOne, isGeneratedId, levelOf, LEVELS, parseGeneratedId, type Level } from './generate'
import type { ProblemPool, Slot } from './adaptive'
import { FAMILY_PACK, familyProblems } from '../ask/family'
import { loadAnswers, type Answers } from './answers'
import { chapterParts, fillDigests, isDrillPack, loadContent } from './digest'
import { nextDrill } from './drill'
import { makeRng, shuffle, type Rng } from './rng'

/** 'bhatthi': the solver's questions; 'remember': the questions of To Remember, 'facts': its cards only; 'other': questions that are no PYQ of the two banks. */
export type PracticeMode = 'mixed' | 'questions' | 'other' | 'generated' | 'mistakes' | 'bookmarks' | 'doubtful' | 'family' | 'drill' | 'bhatthi' | 'remember' | 'facts'
/** Solver: concepts or problems. To Remember: the notes' own problems, or those made from them. */
export type BhatthiKind = 'concept' | 'problem' | 'notes' | 'made'

export interface SessionParams {
  chapters?: string[]
  mode: PracticeMode
  /** Mode 'family': the solved question whose own problems are practised. */
  parent?: string
  /** Mode 'drill': one topic of the chapter's problems. */
  topic?: string
  /** Modes 'bhatthi' and 'remember': the toughness he chose (none: it climbs with him), and only concepts or only problems. */
  levels?: Level[]
  kind?: BhatthiKind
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

interface Candidate {
  id: string
  format: QuestionFormat
  chapter: string
  family: boolean
  drill: boolean
  pyq: boolean
  /** The solver's questions, and those of To Remember. */
  level?: number
  concept?: boolean
}

/** Every stored question of these chapters (all: undefined), in short: only the chosen ones are read. */
async function candidates(chapters: string[] | undefined): Promise<Candidate[]> {
  if (!chapters && !(await loadContent()).complete) await fillDigests()
  const list = chapters ?? [...(await loadContent()).byChapter.keys()]
  const parts = await Promise.all(list.map(chapterParts))
  return parts.flatMap((ps, i) =>
    ps.flatMap(({ pack, d }) => {
      const family = pack === FAMILY_PACK
      const drill = isDrillPack(pack)
      return d.ids.map((id, k) => ({ id, format: FORMATS[d.format[k]], chapter: list[i], family, drill, pyq: d.bank[k] > 0, level: d.level?.[k], concept: !!d.concept?.[k] }))
    }),
  )
}

/** One reading each instead of one per question. */
async function activeGalti(): Promise<Set<string>> {
  return new Set((await db.galti.where('status').equals('active').toArray()).map((g) => g.qid))
}

const WEEK = 7 * 864e5
/** Prefer what he hasn't seen and what he got wrong; what was right this week can wait. */
function weigh(id: string, rng: Rng, a: Pick<Answers, 'seen' | 'lastRight'>, galti: Set<string>): number {
  let s = rng()
  if (!a.seen.has(id)) s += 1
  if (galti.has(id)) s += 0.7
  if ((a.lastRight.get(id) ?? 0) > Date.now() - WEEK) s -= 0.5
  return s
}

/** The questions of these ids that are on this device, with his key corrections. */
async function readFixed(ids: string[]): Promise<Map<string, Question>> {
  const [qs, metas] = await Promise.all([db.questions.bulkGet(ids), db.qmeta.where('qid').anyOf(ids).toArray()])
  const fix = new Map(metas.map((m) => [m.qid, m]))
  return new Map(qs.flatMap((q) => (q ? [[q.id, withFix(q, fix.get(q.id))] as const] : [])))
}

export async function buildPractice(p: SessionParams): Promise<Question[]> {
  // Easiest first, as they were written: each one prepares the next.
  if (p.mode === 'family') return p.parent ? familyProblems(p.parent) : []
  if (p.mode === 'drill') return p.chapters?.length ? nextDrill(p.chapters[0], p.topic, p.size) : []
  const rng = makeRng(p.seed)
  // Either the question itself or only its id: those are read once chosen.
  let pool: { id: string; format: QuestionFormat; q?: Question }[] = []
  // Bookmarks can hold a proof: practice has nothing to check there.
  const whole = (list: Question[]) => list.filter((q) => q.format !== 'proof').map((q) => ({ id: q.id, format: q.format, q }))
  const inChapters = <T extends { chapter: string }>(x: T) => !p.chapters || p.chapters.includes(x.chapter)

  if (p.mode === 'mistakes') {
    const rows = (await db.galti.where('status').equals('active').toArray()).filter(inChapters)
    pool = whole(
      await questionsByIds(
        rows.map((r) => r.qid),
        new Map(rows.map((r) => [r.qid, r])),
      ),
    )
  } else if (p.mode === 'bookmarks') {
    const rows = (await db.bookmarks.toArray()).filter(inChapters)
    const galti = new Map((await db.galti.bulkGet(rows.map((r) => r.qid))).filter(Boolean).map((g) => [g!.qid, g!]))
    pool = whole(
      await questionsByIds(
        rows.map((r) => r.qid),
        galti,
      ),
    )
  } else if (p.mode === 'doubtful') {
    const rows = await db.qmeta.where('keyStatus').equals('doubtful').toArray()
    pool = whole((await questionsByIds(rows.map((r) => r.qid))).filter(inChapters))
  } else {
    const only = p.mode === 'questions' || p.mode === 'other'
    if (p.mode !== 'generated') pool = (await candidates(p.chapters)).filter((c) => !only || (!c.family && !c.drill && (p.mode === 'questions' || !c.pyq)))
    if (!only) pool = pool.concat(whole(await generatedFor(p.chapters, rng)))
  }
  if (p.format) pool = pool.filter((q) => q.format === p.format)
  if (!pool.length) return []

  const [answers, galti] = await Promise.all([loadAnswers(), activeGalti()])
  const chosen = pool
    .map((x) => ({ x, s: weigh(x.id, rng, answers, galti) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, p.size)
    .map(({ x }) => x)
  const read = await readFixed(chosen.map((x) => x.id))
  return shuffle(
    chosen.flatMap((x) => read.get(x.id) ?? x.q ?? []),
    rng,
  )
}

/**
 * A practice session as slots. "To Remember" content enters as facts (a table row, a trend) that
 * become questions only when reached, at the level he has climbed to by then (engine/adaptive.ts).
 * Stored questions are picked exactly as in buildPractice.
 */
export async function buildSlots(p: SessionParams): Promise<Slot[]> {
  if (p.mode === 'bhatthi' || p.mode === 'remember') return toughSlots(p)
  if (p.mode !== 'mixed' && p.mode !== 'generated' && p.mode !== 'facts') return (await buildPractice(p)).map((q) => ({ type: 'question', q }))

  const rng = makeRng(p.seed)
  // Problems from his solved questions wait in a pool: which one comes depends on the level by then.
  const pool: ProblemPool = { left: [] }
  const [answers, galti] = await Promise.all([loadAnswers(), activeGalti()])
  let stored = (p.mode === 'facts' ? [] : await candidates(p.chapters)).filter((c) => (!p.format || c.format === p.format) && (p.mode === 'mixed' || c.drill))
  // There are hundreds of sir's problems, and of the solver's: in a mixed session each takes at most a third of the places.
  const places = p.mode === 'mixed' ? Math.ceil(p.size / 3) : p.size * 2
  for (const kind of ['drill', 'family'] as const) {
    const many = stored.filter((c) => c[kind])
    if (many.length <= places) continue
    const few = new Set(best(many, places, rng, answers, galti))
    stored = stored.filter((c) => !c[kind] || few.has(c))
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
  const seenFacts = new Set<string>()
  const lastRightFact = new Map<string, number>()
  for (const id of answers.seen) {
    const info = isGeneratedId(id) ? parseGeneratedId(id) : undefined
    if (!info) continue
    const right = answers.lastRight.get(id) ?? 0
    for (const k of info.rows.length ? info.rows.map((row) => factKey(info.rid, [row])) : [factKey(info.rid, [])]) {
      seenFacts.add(k)
      if (right) lastRightFact.set(k, Math.max(lastRightFact.get(k) ?? 0, right))
    }
  }
  const galtiFacts = new Set<string>()
  for (const qid of galti) {
    const info = isGeneratedId(qid) ? parseGeneratedId(qid) : undefined
    if (info) for (const k of info.rows.length ? info.rows.map((row) => factKey(info.rid, [row])) : [factKey(info.rid, [])]) galtiFacts.add(k)
  }

  const scored: { s: number; own?: Candidate; fact?: (typeof facts)[number] }[] = [
    ...stored.map((c) => ({ s: weigh(c.id, rng, answers, galti), own: c })),
    ...facts.map((f) => {
      const k = factKey(f.r.id, f.rows)
      let s = rng()
      if (!seenFacts.has(k)) s += 1
      if (galtiFacts.has(k)) s += 0.7
      if ((lastRightFact.get(k) ?? 0) > Date.now() - WEEK) s -= 0.5
      return { s, fact: f }
    }),
  ]
  scored.sort((a, b) => b.s - a.s)
  const chosen = scored.slice(0, p.size)
  const problems = scored.flatMap((x) => (x.own && (x.own.family || x.own.drill) ? [x.own.id] : []))
  const read = await readFixed([...new Set([...problems, ...chosen.flatMap((x) => (x.own ? [x.own.id] : []))])])
  pool.left = problems.flatMap((id) => read.get(id) ?? [])
  return shuffle(
    chosen.flatMap((x): Slot[] => {
      if (x.fact) return [{ type: 'fact', r: x.fact.r, rows: x.fact.rows }]
      const q = read.get(x.own!.id)
      return !q ? [] : x.own!.family || x.own!.drill ? [{ type: 'problem', pool }] : [{ type: 'question', q }]
    }),
    rng,
  )
}

const best = (list: Candidate[], n: number, rng: Rng, answers: Answers, galti: Set<string>): Candidate[] =>
  list
    .map((c) => ({ c, s: weigh(c.id, rng, answers, galti) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, n)
    .map((x) => x.c)

/**
 * Chachu ki Bhatthi, and the questions of To Remember with all topics mixed: new ones and missed ones first, so every session goes on where the last one
 * stopped. With a toughness chosen, only that, from the easier to the harder; without, all places
 * share a pool and the next one is taken at the level he has by then.
 */
async function toughSlots(p: SessionParams): Promise<Slot[]> {
  const rng = makeRng(p.seed)
  const [answers, galti, all] = await Promise.all([loadAnswers(), activeGalti(), candidates(p.chapters)])
  const list = all.filter((c) => c[p.mode === 'remember' ? 'drill' : 'family'] && (!p.format || c.format === p.format) && (!p.kind || c.concept === (p.kind === 'concept' || p.kind === 'made')))
  if (p.levels?.length) {
    const chosen = best(list.filter((c) => p.levels!.includes(c.level as Level)), p.size, rng, answers, galti)
    const read = await readFixed(chosen.map((c) => c.id))
    const qs = chosen.flatMap((c) => read.get(c.id) ?? [])
    return qs.sort((a, b) => (levelOf(a) ?? 1) - (levelOf(b) ?? 1)).map((q) => ({ type: 'problem', pool: { left: [q] } }))
  }
  // Enough of every level, wherever he climbs to.
  const near = LEVELS.flatMap((level) => best(list.filter((c) => c.level === level), p.size, rng, answers, galti))
  const read = await readFixed(near.map((c) => c.id))
  const pool: ProblemPool = { left: near.flatMap((c) => read.get(c.id) ?? []) }
  return Array.from({ length: Math.min(p.size, pool.left.length) }, () => ({ type: 'problem', pool }))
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
  const byChapter = new Map<string, { id: string; format: QuestionFormat; chapter: string; q?: Question }[]>()
  const all: { id: string; format: QuestionFormat; chapter: string; q?: Question }[] = (await candidates(p.chapters)).filter((c) => p.includeGenerated || (!c.drill && !c.family))
  if (p.includeGenerated) all.push(...(await generatedFor(p.chapters, rng)).map((q) => ({ id: q.id, format: q.format, chapter: q.chapter, q })))
  for (const q of all) {
    if (p.formats?.length && !p.formats.includes(q.format)) continue
    byChapter.set(q.chapter, [...(byChapter.get(q.chapter) ?? []), q])
  }
  const lists = [...byChapter.values()].map((l) => shuffle(l, rng))
  const out: typeof all = []
  while (out.length < p.count && lists.some((l) => l.length)) for (const l of lists) if (l.length && out.length < p.count) out.push(l.pop()!)
  const read = await readFixed(out.map((x) => x.id))
  return out.flatMap((x) => read.get(x.id) ?? x.q ?? [])
}
