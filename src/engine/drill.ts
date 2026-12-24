// "RA sir ke sawaal": every practice problem of his organic notes, in the order of the notes (each
// one prepares the next). One pack per chapter, "drill-chem-goc"; they belong to To Remember.

import { db } from '../db/db'
import type { Question } from '../content/schema'
import { loadAnswers } from './answers'
import { chapterParts } from './digest'
export { isDrillId } from './drillIds'

export const drillPack = (chapter: string) => `drill-${chapter.replace('.', '-')}`
export const isDrill = (q: { tags: string[] }) => q.tags.includes('drill')

/** Ids of the chapter's problems in order, topic by topic. */
export async function drillTopics(chapter: string): Promise<{ topic: string; ids: string[] }[]> {
  const d = (await chapterParts(chapter)).find((p) => p.pack === drillPack(chapter))?.d
  if (!d?.topics) return []
  const out = d.topics.map((topic) => ({ topic, ids: [] as string[] }))
  d.ids.forEach((id, i) => out[d.topic![i]].ids.push(id))
  return out
}

/** The next ones to solve, in order; all from the start again when none is left. */
export async function nextDrill(chapter: string, topic: string | undefined, size: number): Promise<Question[]> {
  const [parts, { solved }] = await Promise.all([chapterParts(chapter), loadAnswers()])
  const d = parts.find((p) => p.pack === drillPack(chapter))?.d
  if (!d) return []
  const all = d.ids.filter((_, i) => !topic || d.topics?.[d.topic![i]] === topic)
  const left = all.filter((id) => !solved.has(id))
  return (await db.questions.bulkGet((left.length ? left : all).slice(0, size))).filter((q) => !!q)
}
