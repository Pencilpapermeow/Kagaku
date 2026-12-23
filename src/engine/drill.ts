// "RA sir ke sawaal": every practice problem of his organic notes, in the order of the notes (each
// one prepares the next). One pack per chapter, "drill-chem-goc"; they belong to To Remember.

import { db } from '../db/db'
import type { Question } from '../content/schema'

export const drillPack = (chapter: string) => `drill-${chapter.replace('.', '-')}`
export const isDrill = (q: { tags: string[] }) => q.tags.includes('drill')
export const isDrillId = (qid: string) => qid.startsWith('d:')

const place = (q: Question) => q.tags.find((t) => t.startsWith('n:')) ?? 'n:9999'

export async function drillProblems(chapter: string, topic?: string): Promise<Question[]> {
  const rows = await db.questions.where('packId').equals(drillPack(chapter)).toArray()
  return rows.filter((q) => !topic || q.topic === topic).sort((a, b) => place(a).localeCompare(place(b)))
}

/** Problems whose latest answer was right. */
export async function drillSolved(chapter: string): Promise<Set<string>> {
  const last = new Map<string, { at: number; ok: boolean }>()
  await db.attempts
    .where('qid')
    .startsWith(`d:${chapter.split('.')[1]}:`)
    .each((a) => {
      if ((last.get(a.qid)?.at ?? 0) <= a.at) last.set(a.qid, { at: a.at, ok: a.correct })
    })
  return new Set([...last].filter(([, v]) => v.ok).map(([id]) => id))
}

/** The next ones to solve, in order; all from the start again when none is left. */
export async function nextDrill(chapter: string, topic: string | undefined, size: number): Promise<Question[]> {
  const [all, solved] = await Promise.all([drillProblems(chapter, topic), drillSolved(chapter)])
  const left = all.filter((q) => !solved.has(q.id))
  return (left.length ? left : all).slice(0, size)
}
