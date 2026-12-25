// Proof Ghar: everything that is worked out on paper. Three shelves: JEE Advanced / IIT-JEE written
// questions, olympiad problems, and formulas and theorems with as many proofs as he collects.
//
// Nothing here is checked by the app. The questions come in packs named "proof-…" (or he adds one
// himself); what he writes to them is his own data (`proofWork`, synced and in backups):
//   way     a proof of his: text, photos of his page
//   answer  the final result he wrote where the pack had none, or a better one
//   done    his own tick "I can prove this"
//   item    a problem or theorem he added
// Chachu's proofs come like every solution (ask/), all of them are kept and shown.

import { db } from '../db/db'
import { NOT_YET, useLive } from '../db/live'
import { SHELVES, type ProofQuestion, type Shelf } from '../content/schema'
import { base64, PHOTO_BYTES, shrink } from '../ask/build'
import { loadContent } from './digest'
import type { ProofPhotoRow, ProofWorkRow } from './proofTypes'
import { sortPyqs } from './pyq'

export const SHELF: Record<Shelf, { name: string; short: string; about: string; empty: string }> = {
  ja: {
    name: 'JEE Advanced written questions',
    short: 'JA written',
    about: '“Show that”, “prove that”, “find the locus”: IIT-JEE until 2005',
    empty: 'The written questions of the old IIT-JEE papers arrive as packs. Open the Update Center and tap “Check for new packs”.',
  },
  olympiad: {
    name: 'Olympiad problems',
    short: 'Olympiad',
    about: 'RMO, INMO, IMO, physics and chemistry olympiads',
    empty: 'This room is ready and waiting. Add a problem yourself, or give a paper to Claude and it comes as a pack.',
  },
  theorem: {
    name: 'Formulas & theorems',
    short: 'Theorems',
    about: 'Every formula with its proofs, as many roads as you find',
    empty: 'This room is ready and waiting. Add a formula with its first proof; the next proofs gather under it.',
  },
}

export const isShelf = (x: string | undefined): x is Shelf => SHELVES.includes(x as Shelf)

const newId = (p: string) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`

export interface ProofRef {
  id: string
  chapter: string
  shelf: Shelf
  /** No final answer from anyone yet. */
  nil: boolean
  done: boolean
  /** Has at least one proof: his, Chachu's or the pack's own. */
  proved: boolean
}

interface Marks {
  done: Set<string>
  answered: Set<string>
  proved: Set<string>
  items: ProofQuestion[]
}

/** What he and Chachu have done so far, without reading a photo or a question. */
async function marks(): Promise<Marks> {
  const [work, solved] = await Promise.all([db.proofWork.toArray(), db.solutions.orderBy('qid').uniqueKeys()])
  const of = (kind: ProofWorkRow['kind']) => new Set(work.filter((w) => w.kind === kind).map((w) => w.qid))
  return {
    done: of('done'),
    answered: of('answer'),
    proved: new Set([...of('way'), ...(solved as string[])]),
    items: work.flatMap((w) => (w.kind === 'item' && w.q ? [w.q] : [])),
  }
}

export async function proofRefs(): Promise<ProofRef[] | typeof NOT_YET> {
  const [content, m] = await Promise.all([loadContent(), marks()])
  if (!content.complete) return NOT_YET
  const out: ProofRef[] = []
  const add = (id: string, chapter: string, shelf: Shelf, nil: boolean, own = false) =>
    out.push({ id, chapter, shelf, nil: nil && !m.answered.has(id) && !m.proved.has(id), done: m.done.has(id), proved: own || m.proved.has(id) })
  for (const [chapter, parts] of content.proofs) for (const { d } of parts) d.ids.forEach((id, i) => add(id, chapter, SHELVES[d.shelf?.[i] ?? 0], !!d.nil?.[i]))
  for (const q of m.items) add(q.id, q.chapter, q.shelf, !q.answer, !!q.proofs?.length)
  return out
}

export const useProofRefs = () => useLive('proof-refs', proofRefs)

/** Small numbers for Home and the chapter page. */
export const useProofTotals = (chapter?: string) =>
  useLive(
    `proof-totals:${chapter ?? ''}`,
    async () => {
      const refs = await proofRefs()
      if (refs === NOT_YET) return NOT_YET
      const mine = (refs as ProofRef[]).filter((r) => !chapter || r.chapter === chapter)
      return { total: mine.length, done: mine.filter((r) => r.done).length, shelves: SHELVES.map((s) => mine.filter((r) => r.shelf === s).length) }
    },
    { persist: true },
  )

/** One chapter of a shelf: the JA questions newest first, everything else in the order it was put there. */
export async function proofList(shelf: Shelf, chapter: string): Promise<ProofQuestion[]> {
  const [content, { items }] = await Promise.all([loadContent(), marks()])
  const ids = (content.proofs.get(chapter) ?? []).flatMap(({ d }) => d.ids.filter((_, i) => SHELVES[d.shelf?.[i] ?? 0] === shelf))
  const stored = (await db.questions.bulkGet(ids)).filter((q) => q?.format === 'proof') as ProofQuestion[]
  const own = items.filter((q) => q.shelf === shelf && q.chapter === chapter)
  return [...(shelf === 'ja' ? sortPyqs(stored, 'new') : stored), ...own]
}

export async function proofById(id: string): Promise<ProofQuestion | undefined> {
  const q = (await db.questions.get(id)) ?? (await db.proofWork.get(id))?.q
  return q?.format === 'proof' ? (q as ProofQuestion) : undefined
}

// ---------------------------------------------------------------------------- writing

export async function photoData(file: Blob): Promise<string> {
  const small = await shrink(file, PHOTO_BYTES)
  return `data:image/jpeg;base64,${base64(new Uint8Array(await small.arrayBuffer()))}`
}

export async function saveWay(qid: string, way: { id?: string; name: string; text: string; photos: string[]; files: Blob[] }) {
  const fresh = await Promise.all(way.files.map(async (f): Promise<ProofPhotoRow> => ({ id: newId('pp'), qid, at: Date.now(), data: await photoData(f) })))
  const id = way.id ?? newId('pw')
  await db.transaction('rw', [db.proofWork, db.proofPhotos], async () => {
    const old = (await db.proofWork.get(id))?.photos ?? []
    await db.proofPhotos.bulkDelete(old.filter((p) => !way.photos.includes(p)))
    await db.proofPhotos.bulkPut(fresh)
    await db.proofWork.put({ id, qid, kind: 'way', at: Date.now(), name: way.name.trim(), text: way.text.trim(), photos: [...way.photos, ...fresh.map((p) => p.id)] })
  })
}

export async function deleteWay(id: string) {
  await db.transaction('rw', [db.proofWork, db.proofPhotos], async () => {
    await db.proofPhotos.bulkDelete((await db.proofWork.get(id))?.photos ?? [])
    await db.proofWork.delete(id)
  })
}

export async function saveAnswer(qid: string, text: string) {
  const id = `ans:${qid}`
  if (text.trim()) await db.proofWork.put({ id, qid, kind: 'answer', at: Date.now(), text: text.trim() })
  else await db.proofWork.delete(id)
}

export async function setDone(qid: string, on: boolean) {
  const id = `done:${qid}`
  if (on) await db.proofWork.put({ id, qid, kind: 'done', at: Date.now() })
  else await db.proofWork.delete(id)
}

export async function saveItem(x: { shelf: Shelf; chapter: string; title: string; stem: string; answer: string; label: string; picture?: Blob }): Promise<string> {
  const id = newId('own-')
  const q: ProofQuestion = {
    id,
    format: 'proof',
    shelf: x.shelf,
    chapter: x.chapter,
    stem: x.stem.trim(),
    verified: 'checked',
    // "generated": it exists only here, so it goes to Chachu whole (ask/).
    tags: ['own', 'generated'],
    ...(x.title.trim() && { title: x.title.trim() }),
    ...(x.answer.trim() && { answer: x.answer.trim() }),
    ...(x.label.trim() && { source: { label: x.label.trim() } }),
    ...(x.picture && { image: await photoData(x.picture) }),
  }
  await db.proofWork.put({ id, qid: id, kind: 'item', at: Date.now(), q })
  return id
}

/** A problem he added, with everything written to it. */
export async function deleteItem(id: string) {
  await db.transaction('rw', [db.proofWork, db.proofPhotos], async () => {
    await db.proofPhotos.where('qid').equals(id).delete()
    await db.proofWork.where('qid').equals(id).delete()
  })
}
