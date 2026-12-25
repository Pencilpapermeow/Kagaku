// PYQ Bank: previous-year questions by exam, chapter and year, newest paper first.
// Pure logic plus the two database reads; the screens are in pages/pyq/.

import Dexie from 'dexie'
import { db, type AttemptRow, type QuestionRow } from '../db/db'
import { isEmpty, type Response } from './marking'
import type { Question, QuestionFormat } from '../content/schema'
import { BASE_CHAPTERS } from '../content/syllabus'
import { BANK_EXAMS, isDrillPack, loadContent, PROOF_PREFIX, type ChapterDigest } from './digest'

export type BankId = 'ja' | 'jm'
export const BANK_IDS: BankId[] = ['ja', 'jm']
/** `exams`: every name the exam has had, as written in `source.exam` of the packs. */
export const BANKS: Record<BankId, { name: string; exams: string[] }> = {
  ja: { name: 'JEE Advanced', exams: [...BANK_EXAMS.ja] },
  jm: { name: 'JEE Main', exams: [...BANK_EXAMS.jm] },
}

/** What the exam was called that year (JEE Advanced was IIT-JEE until 2012). */
export function examName(bank: BankId, year: number): string {
  return bank === 'ja' && year < 2013 ? 'IIT-JEE' : BANKS[bank].name
}

export function bankOf(source: Question['source']): BankId | undefined {
  if (!source?.exam || !source.year) return undefined
  return BANK_IDS.find((b) => BANKS[b].exams.includes(source.exam!))
}

const INDEX = '[source.exam+source.year+chapter]'

export interface PyqRef {
  id: string
  year: number
  chapter: string
}

const yearRange = (exam: string, year: number) => db.questions.where(INDEX).between([exam, year, Dexie.minKey], [exam, year, Dexie.maxKey])
// One maxKey only: IndexedDB rejects a key that holds the same array object twice.
const examRange = (exam: string) => db.questions.where(INDEX).between([exam, Dexie.minKey], [exam, Dexie.maxKey])

/** Every PYQ of a bank as id + year + chapter, without reading any question. */
export async function pyqRefs(bank: BankId): Promise<PyqRef[]> {
  const { complete, byChapter } = await loadContent()
  if (!complete) return refsFromIndex(bank)
  const out: PyqRef[] = []
  for (const [chapter, parts] of byChapter) for (const { d } of parts) eachPyq(bank, d, (id, year) => out.push({ id, year, chapter }))
  return out
}

function eachPyq(bank: BankId, d: ChapterDigest, fn: (id: string, year: number) => void) {
  const no = BANK_IDS.indexOf(bank) + 1
  for (let i = 0; i < d.ids.length; i++) if (d.bank[i] === no) fn(d.ids[i], d.year[i])
}

/**
 * The same from the index, for the time until all digests are made. Works with whole
 * lists of ids (one per year, one per chapter): walking the index entry by entry takes
 * seconds on an iPad with 17,000 entries.
 */
async function refsFromIndex(bank: BankId): Promise<PyqRef[]> {
  const out: PyqRef[] = []
  const written = new Set(await db.questions.where('packId').startsWith(PROOF_PREFIX).primaryKeys())
  const chapterIds = [...new Set([...BASE_CHAPTERS.map((c) => c.id), ...(await db.chapters.toCollection().primaryKeys())])]
  const byChapter = await Promise.all(chapterIds.map((c) => db.questions.where('chapter').equals(c).primaryKeys()))
  const chapterOf = new Map<string, string>()
  byChapter.forEach((ids, i) => ids.forEach((id) => chapterOf.set(id, chapterIds[i])))
  for (const exam of BANKS[bank].exams) {
    const { from, to } = await yearSpan(exam)
    const years = Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i)
    const lists = await Promise.all(years.map((y) => yearRange(exam, y).primaryKeys()))
    lists.forEach((ids, i) =>
      ids.forEach((id) => {
        const chapter = chapterOf.get(id)
        if (chapter && !written.has(id)) out.push({ id, year: years[i], chapter })
      }),
    )
  }
  return out
}

async function yearSpan(exam: string): Promise<{ from: number; to: number }> {
  const [first, last] = await Promise.all([examRange(exam).first(), examRange(exam).last()])
  return first && last ? { from: first.source!.year!, to: last.source!.year! } : { from: 1, to: 0 }
}

/** One chapter's PYQs. RA sir's problems lie in the same chapter by the hundred, with drawings: they aren't read. */
export async function pyqByChapter(bank: BankId, chapter: string): Promise<QuestionRow[]> {
  const parts = (await loadContent()).byChapter.get(chapter) ?? []
  const rows = parts.some((p) => isDrillPack(p.pack))
    ? (await Promise.all(parts.filter((p) => p.d.bank.some((b) => b)).map((p) => db.questions.where('packId').equals(p.pack).toArray()))).flat().filter((q) => q.chapter === chapter)
    : await db.questions.where('chapter').equals(chapter).toArray()
  return rows.filter((q) => q.format !== 'proof' && bankOf(q.source) === bank)
}

export async function pyqByYear(bank: BankId, year: number): Promise<QuestionRow[]> {
  const lists = await Promise.all(
    BANKS[bank].exams.map((exam) => yearRange(exam, year).toArray()),
  )
  return lists.flat().filter((q) => q.format !== 'proof')
}

// ---- progress ----

export type PyqStatus = 'right' | 'wrong'

/** The latest real answer to each question (skips don't count). Partly right counts as wrong. */
export function statusFrom(attempts: AttemptRow[]): Map<string, PyqStatus> {
  const at = new Map<string, number>()
  const out = new Map<string, PyqStatus>()
  for (const a of attempts) {
    if (isEmpty(a.response as Response | undefined)) continue
    if (a.at < (at.get(a.qid) ?? 0)) continue
    at.set(a.qid, a.at)
    out.set(a.qid, a.correct ? 'right' : 'wrong')
  }
  return out
}

// ---- order ----

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/** "26 Jun 2022 Shift 2" → day 626, sitting 2; "Paper 2" → day 0, sitting 2. */
export function paperOrder(paper: string | undefined): { day: number; sitting: number } {
  if (!paper) return { day: 0, sitting: 0 }
  const d = /(\d{1,2}) ([A-Za-z]{3})/.exec(paper)
  const n = /(?:Paper|Shift) (\d)/.exec(paper)
  return {
    day: d ? (MONTHS.indexOf(d[2].toLowerCase()) + 1) * 100 + Number(d[1]) : 0,
    sitting: n ? Number(n[1]) : /mains/i.test(paper) ? 2 : /screening/i.test(paper) ? 1 : 0,
  }
}

export type PyqSort = 'new' | 'old'

/** Newest (or oldest) paper first; inside a paper always in id order. */
export function sortPyqs<T extends Question>(list: T[], sort: PyqSort): T[] {
  const dir = sort === 'new' ? -1 : 1
  return list
    .map((q) => ({ q, y: q.source?.year ?? 0, p: paperOrder(q.source?.paper) }))
    .sort((a, b) => dir * (a.y - b.y) || dir * (a.p.day - b.p.day) || a.p.sitting - b.p.sitting || (a.q.id < b.q.id ? -1 : a.q.id > b.q.id ? 1 : 0))
    .map((x) => x.q)
}

// ---- filters and groups ----

export type StatusFilter = 'new' | 'wrong' | 'right' | 'saved'
export type GroupBy = 'topic' | 'paper' | 'chapter' | 'year'

export interface PyqFilter {
  subject?: string
  years?: number[]
  formats?: QuestionFormat[]
  status?: StatusFilter
  /** JEE Main level tag (see LEVEL_TAGS). */
  level?: string
  /** Hide questions marked outside the present syllabus. */
  syllabus?: boolean
  group?: { by: GroupBy; value: string }
}

export const LEVEL_TAGS: { tag: string; label: string }[] = [
  { tag: 'concept-builder', label: 'Concept builder' },
  { tag: 'must-do', label: 'Must do' },
  { tag: 'advanced', label: 'Tough' },
]
const OUT_TAGS = ['out-of-syllabus', 'out-of-syllabus-but-useful']
export const isOutOfSyllabus = (q: Question) => q.tags.some((t) => OUT_TAGS.includes(t))

export const NO_TOPIC = 'Other'
export const FULL_PAPER = 'Full paper'

export function groupValue(q: Question, by: GroupBy): string {
  if (by === 'topic') return q.topic || NO_TOPIC
  if (by === 'paper') return q.source?.paper || FULL_PAPER
  if (by === 'year') return String(q.source?.year ?? '')
  return q.chapter
}

export function filterPyqs<T extends Question>(list: T[], f: PyqFilter, status: Map<string, PyqStatus>, saved: Set<string>): T[] {
  return list.filter((q) => {
    if (f.subject && !q.chapter.startsWith(`${f.subject}.`)) return false
    if (f.years?.length && !f.years.includes(q.source?.year ?? 0)) return false
    if (f.formats?.length && !f.formats.includes(q.format)) return false
    if (f.level && !q.tags.includes(f.level)) return false
    if (f.syllabus && isOutOfSyllabus(q)) return false
    if (f.group && groupValue(q, f.group.by) !== f.group.value) return false
    if (f.status === 'new') return !status.has(q.id)
    if (f.status === 'saved') return saved.has(q.id)
    if (f.status) return status.get(q.id) === f.status
    return true
  })
}

export interface PyqGroup {
  value: string
  total: number
  done: number
}

/** Groups in the order they first appear in the (sorted) list; topics by size. */
export function groupPyqs(list: Question[], by: GroupBy, status: Map<string, PyqStatus>): PyqGroup[] {
  const m = new Map<string, PyqGroup>()
  for (const q of list) {
    const value = groupValue(q, by)
    let g = m.get(value)
    if (!g) m.set(value, (g = { value, total: 0, done: 0 }))
    g.total++
    if (status.has(q.id)) g.done++
  }
  const out = [...m.values()]
  return by === 'topic' || by === 'chapter' ? out.sort((a, b) => b.total - a.total || a.value.localeCompare(b.value)) : out
}

// ---- the set being solved (kept for this app session, so a reload doesn't lose the place) ----

export interface PyqSet {
  title: string
  ids: string[]
  at: number
}

/** The rows the list has already read: a tapped question is on the screen at once. */
let atHand = new Map<string, Question>()
export function keepAtHand(list: Question[]) {
  atHand = new Map(list.map((q) => [q.id, q]))
}
export const questionAtHand = (id: string | undefined) => (id ? atHand.get(id) : undefined)

const KEY = 'kagaku:pyq-set'

let current: PyqSet | undefined

export function savePyqSet(s: PyqSet) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    // Storage blocked: the set still works through `current`.
  }
  current = s
}

export function loadPyqSet(): PyqSet | undefined {
  if (current) return current
  try {
    const raw = sessionStorage.getItem(KEY)
    if (raw) current = JSON.parse(raw) as PyqSet
  } catch {
    return undefined
  }
  return current
}
