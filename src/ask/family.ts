// Questions made from a solved question: the "children" of that question. Claude writes them right after
// the solution. First come questions on the concepts themselves (is this statement right, does this
// explanation hold, is this its limit), each with its concept's name in `topic`; then problems that use
// them. All are ordinary questions (pack "family"), so practice, Galti, bookmarks and tests treat them like
// any other. Older families have cards to read instead of the concept questions (db.families).

import { db, type QuestionRow } from '../db/db'
import { zQuestion, type Question } from '../content/schema'
import { clampLevel } from '../engine/generate'
import { briefOf, touchContent } from '../engine/digest'
import type { FamilyCard, FamilyRow } from './types'

export const FAMILY_PACK = 'family'

/** "c:<ask id>:<n>" */
export const isFamilyId = (qid: string) => qid.startsWith('c:')

/** One part of an open book ("Bachao bachao!"). */
export interface BookPart {
  title: string
  text: string
  image?: string
}

const CARDS = /<!-- kagaku-cards -->\s*```json\n([\s\S]*?)\n```/
const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined)

export interface ParsedFamily {
  id: string
  qid: string
  tag?: string
  chapter?: string
  cards: FamilyCard[]
  problems: Record<string, unknown>[]
  /** Per problem: the seconds it deserves, as the solver judged it (0: not said). */
  times?: number[]
  /** Concept → its open book from zero. Written once, shown in the Bachao of every question that stands on it. */
  books?: Record<string, BookPart[]>
  ja?: { qid: string; tag: string }
}

function parseBooks(v: unknown): Record<string, BookPart[]> | undefined {
  if (!v || typeof v !== 'object') return undefined
  return Object.fromEntries(
    Object.entries(v as Record<string, unknown>).map(([concept, parts]) => [
      concept,
      (Array.isArray(parts) ? parts : []).flatMap((p: Record<string, unknown>): BookPart[] => {
        const [title, body] = [text(p.title), text(p.text)]
        return title && body ? [{ title, text: body, ...(text(p.image) && { image: p.image as string }) }] : []
      }),
    ]),
  )
}

export function parseFamily(body: string): ParsedFamily | undefined {
  const m = body.match(CARDS)
  if (!m) return undefined
  let j: Record<string, unknown>
  try {
    j = JSON.parse(m[1])
  } catch {
    return undefined
  }
  if (typeof j.id !== 'string' || typeof j.qid !== 'string') return undefined
  const cards = (Array.isArray(j.cards) ? j.cards : []).flatMap((c: Record<string, unknown>): FamilyCard[] => {
    const [title, ask, say, why] = [text(c.title), text(c.ask), text(c.say), text(c.why)]
    if (!title || !ask || !say || !why) return []
    return [{ title, ask, say, why, more: text(c.more), limits: text(c.limits), trap: text(c.trap), figure: text(c.figure) }]
  })
  const ja = (j.ja ?? {}) as Record<string, unknown>
  const rival = text(ja.qid) && text(ja.tag) ? { qid: ja.qid as string, tag: ja.tag as string } : undefined
  return { id: j.id, qid: j.qid, ja: rival, tag: text(j.tag), chapter: text(j.ch), books: parseBooks(j.books), cards, problems: Array.isArray(j.problems) ? j.problems : [], times: Array.isArray(j.times) ? j.times.map(Number) : undefined }
}

/** "Bachao bachao!" of one question: the book of its concept (of every concept, for a problem that says none), then how to think here. */
function bachao(books: ParsedFamily['books'], topic: string | undefined, think: string | undefined): BookPart[] {
  const parts = topic ? (books?.[topic] ?? []) : Object.values(books ?? {}).flat()
  return [...parts, ...(think ? [{ title: 'Is sawaal ko kaise sochein', text: think }] : [])].slice(0, 24)
}

/** Stores a family (again, if it was sent again). False: this device doesn't know its chapter. */
export async function saveFamily(f: ParsedFamily, at: number): Promise<boolean> {
  // Asked for on a Bhatthi question: they join the family of the PYQ behind it.
  const parent = await familyOf(f.qid)
  const [qid, tag] = parent ? [parent.qid, parent.tag] : [f.qid, f.tag]
  const chapter = f.chapter ?? parent?.chapter ?? (await db.questions.get(f.qid))?.chapter
  if (!chapter) return false
  const problems = f.problems.flatMap((p, i): QuestionRow[] => {
    const { level, think, ...rest } = p
    const help = bachao(f.books, text(p.topic), text(think))
    const t = f.times?.[i]
    const seconds = t && t >= 10 && t <= 900 ? Math.round(t) : undefined
    const r = zQuestion.safeParse({ ...rest, ...(seconds && { seconds }), ...(help.length && { help }), id: `c:${f.id}:${i + 1}`, chapter, verified: 'checked', tags: ['family', `lv:${clampLevel(Number(level))}`] })
    return r.success ? [{ ...(r.data as Question), packId: FAMILY_PACK, origin: 'user' }] : []
  })
  await db.transaction('rw', [db.families, db.questions, db.asks, db.digests, db.kv], async () => {
    const old = await db.families.get(f.id)
    if (old) await db.questions.bulkDelete(old.problems)
    await db.questions.bulkPut(problems)
    await db.families.put({ id: f.id, qid, tag, chapter, at, cards: f.cards, title: problems.find((p) => p.topic)?.topic ?? f.cards[0]?.title, brief: problems.map(briefOf), problems: problems.map((p) => p.id), ja: f.ja })
    await db.asks.where('id').equals(f.id).modify((a) => void delete a.cardsAt)
    await touchContent([FAMILY_PACK])
  })
  return true
}

/** The family a problem belongs to. */
export async function familyOf(qid: string): Promise<FamilyRow | undefined> {
  return isFamilyId(qid) ? db.families.get(qid.split(':')[1]) : undefined
}

/** The concepts first, each with its questions as they were written; then the problems that use them. */
export const inOrder = (qs: Question[]): Question[] => [...qs.filter((q) => q.topic), ...qs.filter((q) => !q.topic)]

export async function familyProblems(parent: string): Promise<Question[]> {
  const rows = await db.families.where('qid').equals(parent).sortBy('at')
  return inOrder((await db.questions.bulkGet(rows.flatMap((r) => r.problems))).filter((q) => !!q))
}

/** What he should face now that the children are right: the parent, then the JEE Advanced one. */
export async function nextRivals(parent: string): Promise<{ qid: string; tag?: string }[]> {
  const rows = await db.families.where('qid').equals(parent).sortBy('at')
  if (!rows.length) return []
  const list = [{ qid: parent, tag: rows[0].tag }, ...rows.flatMap((r) => (r.ja ? [r.ja] : []))].filter((x, i, all) => all.findIndex((y) => y.qid === x.qid) === i)
  const known = await db.questions.bulkGet(list.map((x) => x.qid))
  // Beaten = right the last time, and tried since the cards came.
  const beaten = await solvedNow(list.map((x) => x.qid), rows[0].at)
  return list.filter((x, i) => known[i] && !beaten.has(x.qid))
}

/** Which of these problems he got right the last time he tried them. */
export async function solvedNow(ids: string[], since = 0): Promise<Set<string>> {
  if (!ids.length) return new Set()
  const last = new Map<string, { at: number; correct: boolean }>()
  for (const a of await db.attempts.where('qid').anyOf(ids).toArray()) if (a.at >= Math.max(since, last.get(a.qid)?.at ?? 0)) last.set(a.qid, a)
  return new Set([...last].filter(([, a]) => a.correct).map(([id]) => id))
}
