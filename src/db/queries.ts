// Live queries used by pages. They re-render automatically when the database changes.

import { useMemo } from 'react'
import { db } from './db'
import { useLive } from './live'
import { BASE_CHAPTERS, PAPER_CHAPTERS, mergeChapters, type Chapter, type SubjectId } from '../content/syllabus'
import { drillPack, isDrillId } from '../engine/drill'
import { currentStreak, localDate } from '../engine/progress'

const ALL_BASE = [...BASE_CHAPTERS, ...PAPER_CHAPTERS]

/** Every chapter, including the hidden "From papers" buckets (filter `hidden` for lists). */
export function useChapters(): Chapter[] {
  return useLive('chapters', async () => mergeChapters(ALL_BASE, await db.chapters.toArray()), { persist: true }) ?? ALL_BASE
}

/** Chapters to list and pick from. */
export function useVisibleChapters(): Chapter[] {
  return useChapters().filter((c) => !c.hidden)
}

export function useChapter(id: string | undefined): Chapter | undefined {
  const chapters = useChapters()
  return chapters.find((c) => c.id === id)
}

export interface ChapterStat {
  total: number
  done: number
  remember: number
  galti: number
}

/** Per-chapter counts: stored questions, questions attempted at least once, remember items, active mistakes. */
export function useChapterStats(): Map<string, ChapterStat> | undefined {
  const entries = useLive('chapter-stats', chapterStats, { persist: true })
  return useMemo(() => (entries ? new Map(entries) : undefined), [entries])
}

/** Counts only (no rows are read), so it stays fast with any number of questions. */
export async function chapterStats(): Promise<[string, ChapterStat][]> {
  const [extra, attempts, galti] = await Promise.all([
    db.chapters.toCollection().primaryKeys(),
    db.attempts.toArray(),
    db.galti.where('status').equals('active').toArray(),
  ])
  const ids = [...new Set([...ALL_BASE.map((c) => c.id), ...extra, ...attempts.map((a) => a.chapter), ...galti.map((g) => g.chapter)])]
  const drills = await Promise.all(ids.map((c) => db.questions.where('packId').equals(drillPack(c)).count()))
  const [total, remember] = await Promise.all([
    Promise.all(ids.map(async (c, i) => (await db.questions.where('chapter').equals(c).count()) - drills[i])),
    Promise.all(ids.map(async (c, i) => (await db.remember.where('chapter').equals(c).count()) + (await db.families.where('chapter').equals(c).count()) + drills[i])),
  ])
  const m = new Map<string, ChapterStat>(ids.map((c, i) => [c, { total: total[i], done: 0, remember: remember[i], galti: 0 }]))
  const done = new Map<string, Set<string>>()
  for (const a of attempts) {
    if (a.qid.startsWith('g:') || a.qid.startsWith('p:') || isDrillId(a.qid)) continue
    if (!done.has(a.chapter)) done.set(a.chapter, new Set())
    done.get(a.chapter)!.add(a.qid)
  }
  for (const [c, x] of done) m.get(c)!.done = x.size
  for (const g of galti) m.get(g.chapter)!.galti++
  return [...m].filter(([, x]) => x.total || x.done || x.remember || x.galti)
}

export function subjectTotals(stats: Map<string, ChapterStat> | undefined, chapters: Chapter[], subject: SubjectId) {
  let total = 0
  let done = 0
  for (const c of chapters) {
    if (c.subject !== subject || c.hidden) continue
    const s = stats?.get(c.id)
    total += s?.total ?? 0
    done += s?.done ?? 0
  }
  return { total, done }
}

export function useToday() {
  const date = localDate()
  return (
    useLive(`today:${date}`, async () => {
      const day = await db.days.get(date)
      return { answered: day?.answered ?? 0, correct: day?.correct ?? 0, streak: await currentStreak() }
    }) ?? { answered: 0, correct: 0, streak: 0 }
  )
}

/** Undefined until known: "nothing installed" must not flash while the count is on its way. */
export function useContentCounts() {
  return useLive('content-counts', async () => ({ questions: await db.questions.count(), remember: await db.remember.count(), packs: await db.packs.count() }), { persist: true })
}

export function useGaltiCount(): number {
  return useLive('galti-count', () => db.galti.where('status').equals('active').count(), { persist: true }) ?? 0
}
