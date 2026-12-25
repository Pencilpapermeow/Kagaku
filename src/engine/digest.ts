// What is in each pack, in short: ids, formats, years, topics. Every count and list on the screens
// comes from here, so no screen has to walk through 20,000 questions. On an iPad each separate
// database request costs a few milliseconds and they wait for one another; one start used to make
// more than a thousand.
//
// A digest is written together with its pack (content/importer.ts). Packs from before this existed
// get theirs in the background (`fillDigests`). Whoever writes questions calls `touchContent`.

import { db, type KagakuDB, type QuestionRow, type RememberRow } from '../db/db'
import { onRevived } from '../db/health'
import { FORMATS, SHELVES, type ProofQuestion, type Question, type QuestionFormat } from '../content/schema'
import { factsOf, generateFrom, levelOf } from './generate'
import type { FamilyRow } from '../ask/types'
import { makeRng } from './rng'

/** Raise it when a digest gets something new: old ones are then made again (2: levels of the questions in To Remember). */
const versionOf = (id: string) => (isDrillPack(id) ? 2 : 1)
/** Written one by one by the app itself; they have no row in `packs`. */
const OWN_PACKS = ['user', 'family']
/** Made from solved questions. There can be very many: counted from their families, not read one by one. */
const FAMILY = 'family'
const REV = 'content-rev'

export const BANK_EXAMS = { ja: ['JEE Advanced', 'IIT-JEE'], jm: ['JEE Main', 'AIEEE'] } as const
const BANK_NO = ['ja', 'jm'] as const

export interface ChapterDigest {
  /** Questions in the order of the pack; for RA sir's problems the order of the notes. */
  ids: string[]
  /** Per question: index in FORMATS, year (0: none), bank (0: no PYQ, 1: ja, 2: jm). */
  format: Uint8Array
  year: Uint16Array
  bank: Uint8Array
  /** RA sir's problems only: topic names, and which one each problem belongs to. */
  topics?: string[]
  topic?: Uint16Array
  /** Level 1–4 (drill and solver's questions), and 1 if it asks a concept (solver) or was made from the notes (drill). */
  level?: Uint8Array
  concept?: Uint8Array
  /** Proof Ghar only: index in SHELVES, and 1 where the pack brings no answer. */
  shelf?: Uint8Array
  nil?: Uint8Array
  remember: number
  facts: number
  /** Formats of the questions its To Remember items turn into. */
  made: Partial<Record<QuestionFormat, number>>
}

export interface DigestRow {
  id: string
  v: number
  /** `importedAt` of the pack it was made from. */
  at: number
  chapters: Record<string, ChapterDigest>
  /** Ids that need his check: no official answer, or something the transcriber flagged. */
  careQ: string[]
  careR: string[]
  /** All To Remember items of the pack. */
  rem: string[]
  questions: number
}

export interface Part {
  pack: string
  d: ChapterDigest
}

export interface Content {
  /** False while some packs still wait for their digest. */
  complete: boolean
  missing: Set<string>
  rows: DigestRow[]
  byChapter: Map<string, Part[]>
  /** Proof Ghar. Kept apart, so no count, practice, test or PYQ list ever meets a question that can't be checked. */
  proofs: Map<string, Part[]>
  /** Chapter → cards made from solved questions. */
  families: Map<string, number>
}

export const isDrillPack = (pack: string) => pack.startsWith('drill-')
export const PROOF_PREFIX = 'proof-'
export const isProofPack = (pack: string) => pack.startsWith(PROOF_PREFIX)

type QuestionIn = Omit<QuestionRow, 'packId' | 'origin'>
type RememberIn = Omit<RememberRow, 'packId'>

export function digestOf(id: string, at: number, questions: QuestionIn[], remember: RememberIn[]): DigestRow {
  const drill = isDrillPack(id)
  const proof = isProofPack(id)
  const qs = new Map<string, QuestionIn[]>()
  const rs = new Map<string, RememberIn[]>()
  const into = <T extends { chapter: string }>(m: Map<string, T[]>, x: T) => {
    const list = m.get(x.chapter)
    if (list) list.push(x)
    else m.set(x.chapter, [x])
  }
  for (const q of questions) into(qs, q)
  for (const r of remember) into(rs, r)
  const chapters: DigestRow['chapters'] = {}
  for (const c of new Set([...qs.keys(), ...rs.keys()])) {
    let list = qs.get(c) ?? []
    if (drill) {
      const place = (q: QuestionIn) => q.tags.find((t) => t.startsWith('n:')) ?? 'n:9999'
      list = list.map((q) => ({ q, p: place(q) })).sort((a, b) => a.p.localeCompare(b.p)).map((x) => x.q)
    }
    const items = (rs.get(c) ?? []) as RememberRow[]
    const made: ChapterDigest['made'] = {}
    // One sample question per fact (random level 1–4), just to know which formats come up.
    for (const q of items.flatMap((r) => generateFrom(r, makeRng(1), 1, 4))) made[q.format] = (made[q.format] ?? 0) + 1
    const topics = drill ? [...new Set(list.map((q) => q.topic ?? ''))] : undefined
    chapters[c] = {
      ids: list.map((q) => q.id),
      format: Uint8Array.from(list, (q) => FORMATS.indexOf(q.format)),
      year: Uint16Array.from(list, (q) => q.source?.year ?? 0),
      bank: Uint8Array.from(list, (q) => (q.source?.year ? BANK_NO.findIndex((b) => (BANK_EXAMS[b] as readonly string[]).includes(q.source?.exam ?? '')) + 1 : 0)),
      ...(topics && {
        topics,
        topic: Uint16Array.from(list, (q) => topics.indexOf(q.topic ?? '')),
        level: Uint8Array.from(list, (q) => levelOf(q as Question) ?? 1),
        concept: Uint8Array.from(list, (q) => (q.tags.includes('made') ? 1 : 0)),
      }),
      ...(proof && {
        shelf: Uint8Array.from(list, (q) => SHELVES.indexOf((q as ProofQuestion).shelf)),
        nil: Uint8Array.from(list, (q) => ((q as ProofQuestion).answer ? 0 : 1)),
      }),
      remember: items.length,
      facts: items.reduce((n, r) => n + factsOf(r).length, 0),
      made,
    }
  }
  const care = (x: { verified: string; uncertain?: string }) => !proof && (x.verified === 'unverified' || !!x.uncertain)
  return { id, v: versionOf(id), at, chapters, careQ: questions.filter(care).map((q) => q.id), careR: remember.filter(care).map((r) => r.id), rem: remember.map((r) => r.id), questions: questions.length }
}

/** Say that questions or cards changed. Call it inside the transaction that wrote them (with `db.kv`). */
export async function touchContent(changedPacks: string[] = []) {
  if (changedPacks.length) await db.digests.bulkDelete(changedPacks)
  await db.kv.put({ key: REV, value: `${Date.now()}-${Math.random()}`, at: Date.now() })
}

let filling: Promise<void> | undefined

interface Loaded {
  rev: unknown
  content: Promise<Content>
}
const loaded = new WeakMap<KagakuDB, Loaded>()
// A reading that was under way when the storage went silent never ends: ask anew.
onRevived(() => {
  loaded.delete(db)
  filling = undefined
})

/**
 * Everything that is installed. Read once and kept; inside a live query only the small `rev`
 * entry is asked, so the query runs again when content changes and costs nothing otherwise.
 */
export async function loadContent(): Promise<Content> {
  const of = db
  const rev = (await of.kv.get(REV))?.value
  const known = loaded.get(of)
  if (known && known.rev === rev) return known.content
  const content = read(of)
  loaded.set(of, { rev, content })
  content.catch(() => loaded.delete(of))
  return content
}

/** Digests by pack, kept between reads: a new pack doesn't make the others be read again. */
const kept = new WeakMap<KagakuDB, Map<string, DigestRow>>()

async function read(of: KagakuDB): Promise<Content> {
  const [packs, keys] = await Promise.all([of.packs.toArray(), of.digests.toCollection().primaryKeys()])
  let have = kept.get(of)
  // Taken away since the last read (its questions moved to another pack).
  if (have) for (const id of [...have.keys()].filter((id) => !keys.includes(id))) have.delete(id)
  const current = (id: string, at: number) => {
    const d = have?.get(id)
    return d && d.v === versionOf(id) && d.at === at ? d : undefined
  }
  const stale = packs.filter((p) => !current(p.id, p.importedAt)).map((p) => p.id)
  if (!have || stale.length > 20) have = new Map((await of.digests.toArray()).map((d) => [d.id, d]))
  else for (const d of await of.digests.bulkGet(stale)) if (d) have.set(d.id, d)
  kept.set(of, have)
  const rows: DigestRow[] = []
  const missing = new Set<string>()
  for (const p of packs) {
    const d = current(p.id, p.importedAt)
    if (d) rows.push(d)
    else missing.add(p.id)
  }
  // His own few questions: made on the spot whenever something changed.
  const [user, cards] = await Promise.all([of.questions.where('packId').equals('user').toArray(), of.families.toArray()])
  rows.push(digestOf('user', 0, user, []), await familyDigest(of, cards))
  const byChapter = new Map<string, Part[]>()
  const proofs = new Map<string, Part[]>()
  for (const r of rows)
    for (const [c, d] of Object.entries(r.chapters)) {
      const m = isProofPack(r.id) ? proofs : byChapter
      const list = m.get(c)
      if (list) list.push({ pack: r.id, d })
      else m.set(c, [{ pack: r.id, d }])
    }
  const families = new Map<string, number>()
  for (const f of cards) families.set(f.chapter, (families.get(f.chapter) ?? 0) + 1)
  // The missing ones are made a moment later, when the screen has what it needs.
  if (missing.size) setTimeout(() => void fillDigests().catch(() => {}), 1500)
  return { complete: !missing.size, missing, rows, byChapter, proofs, families }
}

/** A problem in one number, so counting thousands of them reads none: format, 10 × level, 100 if it asks a concept. */
export const briefOf = (q: Question): number => FORMATS.indexOf(q.format) + 10 * (levelOf(q) ?? 1) + (q.topic ? 100 : 0)

async function familyDigest(of: KagakuDB, families: FamilyRow[]): Promise<DigestRow> {
  // Families from before `brief` existed: the few of them are read.
  const old = families.filter((f) => !f.brief).flatMap((f) => f.problems)
  const read = new Map((old.length ? await of.questions.bulkGet(old) : []).flatMap((q) => (q ? [[q.id, briefOf(q)] as const] : [])))
  const lists = new Map<string, [string, number][]>()
  for (const f of families) {
    const list = lists.get(f.chapter) ?? []
    f.problems.forEach((id, i) => {
      const b = f.brief?.[i] ?? read.get(id)
      if (b !== undefined) list.push([id, b])
    })
    lists.set(f.chapter, list)
  }
  const chapters: DigestRow['chapters'] = {}
  for (const [c, list] of lists)
    if (list.length)
      chapters[c] = {
        ids: list.map(([id]) => id),
        format: Uint8Array.from(list, ([, b]) => b % 10),
        year: new Uint16Array(list.length),
        bank: new Uint8Array(list.length),
        level: Uint8Array.from(list, ([, b]) => Math.floor(b / 10) % 10),
        concept: Uint8Array.from(list, ([, b]) => (b >= 100 ? 1 : 0)),
        remember: 0,
        facts: 0,
        made: {},
      }
  return { id: FAMILY, v: versionOf(FAMILY), at: 0, chapters, careQ: [], careR: [], rem: [], questions: families.reduce((n, f) => n + f.problems.length, 0) }
}

/** One chapter. Right even while other packs still wait for their digest. */
export async function chapterParts(chapter: string): Promise<Part[]> {
  const content = await loadContent()
  if (content.missing.size) {
    const waiting = (await db.packs.bulkGet([...content.missing])).some((p) => p?.chapters.includes(chapter))
    if (waiting) {
      const [qs, rs] = await Promise.all([db.questions.where('chapter').equals(chapter).toArray(), db.remember.where('chapter').equals(chapter).toArray()])
      const packs = [...new Set([...qs, ...rs].map((x) => x.packId))].filter((pack) => pack !== FAMILY && !isProofPack(pack))
      return [
        ...packs.map((pack) => ({
          pack,
          d: digestOf(pack, 0, qs.filter((q) => q.packId === pack), rs.filter((r) => r.packId === pack)).chapters[chapter],
        })),
        ...(content.byChapter.get(chapter) ?? []).filter((p) => p.pack === FAMILY),
      ]
    }
  }
  return content.byChapter.get(chapter) ?? []
}

/** Makes the digests that are missing, one pack at a time so the screens stay quick. */
export function fillDigests(): Promise<void> {
  if (filling) return filling
  const job: Promise<void> = fill().finally(() => {
    if (filling === job) filling = undefined
  })
  return (filling = job)
}

async function fill() {
  const of = db
  const [packs, rows] = await Promise.all([of.packs.toArray(), of.digests.toArray()])
  const have = new Map(rows.filter((r) => r.v === versionOf(r.id)).map((r) => [r.id, r.at]))
  const todo = packs.filter((p) => have.get(p.id) !== p.importedAt).map((p) => p.id)
  const gone = rows.map((r) => r.id).filter((id) => !OWN_PACKS.includes(id) && !packs.some((p) => p.id === id))
  for (const id of todo) {
    await of.transaction('rw', [of.packs, of.questions, of.remember, of.digests], async () => {
      const pack = await of.packs.get(id)
      if (!pack) return
      const [qs, rs] = await Promise.all([of.questions.where('packId').equals(id).toArray(), of.remember.where('packId').equals(id).toArray()])
      await of.digests.put(digestOf(id, pack.importedAt, qs, rs))
    })
    // Let a tap or a screen go first.
    await new Promise((r) => setTimeout(r, 0))
  }
  // Same `at`, other content: read them all once more.
  kept.delete(of)
  if (todo.length || gone.length)
    await of.transaction('rw', [of.digests, of.kv], async () => {
      await of.digests.bulkDelete(gone)
      await of.kv.put({ key: REV, value: `${Date.now()}-${Math.random()}`, at: Date.now() })
    })
}
