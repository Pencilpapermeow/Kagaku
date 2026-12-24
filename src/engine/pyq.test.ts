import { beforeEach, describe, expect, it } from 'vitest'
import { KagakuDB, useDatabase, db, type AttemptRow } from '../db/db'
import { importPack } from '../content/importer'
import type { Question } from '../content/schema'
import { fillDigests } from './digest'
import { bankOf, examName, filterPyqs, groupPyqs, paperOrder, pyqByChapter, pyqByYear, pyqRefs, sortPyqs, statusFrom } from './pyq'

let n = 0
beforeEach(() => useDatabase(new KagakuDB(`pyq-${n++}`)))

const make = (id: string, chapter: string, exam: string | undefined, year: number | undefined, paper?: string, extra = {}) => ({
  id,
  chapter,
  format: 'integer' as const,
  stem: `Question ${id}`,
  answer: 1,
  verified: 'official' as const,
  source: exam ? { exam, year, ...(paper ? { paper } : {}) } : undefined,
  tags: [] as string[],
  ...extra,
})
const QS = [
  make('a24p2', 'phy.fluids', 'JEE Advanced', 2024, 'Paper 2'),
  make('a24p1', 'phy.fluids', 'JEE Advanced', 2024, 'Paper 1'),
  make('i98', 'phy.fluids', 'IIT-JEE', 1998),
  make('i98c', 'chem.amines', 'IIT-JEE', 1998),
  make('m22', 'phy.fluids', 'JEE Main', 2022, '26 Jun 2022 Shift 2', { tags: ['must-do'] }),
  make('m22b', 'phy.fluids', 'JEE Main', 2022, '28 Jul 2022 Shift 1', { tags: ['out-of-syllabus'] }),
  make('own', 'phy.fluids', undefined, undefined),
]
const load = () => importPack(JSON.stringify({ format: 'kagaku-pack', version: 1, id: 'p', title: 'P', createdAt: '2026-12-22', questions: QS }), 'paste')
const asQ = (list: typeof QS) => list as unknown as Question[]

describe('PYQ bank reads', () => {
  it('counts each exam from the index, old exam names included, other questions left out', async () => {
    await load()
    expect((await pyqRefs('ja')).map((r) => `${r.id}:${r.year}:${r.chapter}`).sort()).toEqual(['a24p1:2024:phy.fluids', 'a24p2:2024:phy.fluids', 'i98:1998:phy.fluids', 'i98c:1998:chem.amines'])
    expect((await pyqRefs('jm')).map((r) => r.id).sort()).toEqual(['m22', 'm22b'])
  })
  it('loads one chapter or one year', async () => {
    await load()
    expect((await pyqByChapter('ja', 'phy.fluids')).map((q) => q.id).sort()).toEqual(['a24p1', 'a24p2', 'i98'])
    expect((await pyqByYear('ja', 1998)).map((q) => q.id).sort()).toEqual(['i98', 'i98c'])
    expect(await pyqByYear('jm', 1998)).toEqual([])
  })
  it('adds the index to an existing database without losing questions', async () => {
    const name = `pyq-up-${n++}`
    const { default: Dexie } = await import('dexie')
    const old = new Dexie(name)
    old.version(3).stores({ questions: 'id, chapter, packId, format, passage, verified', packs: 'id, importedAt' })
    await old.table('packs').add({ id: 'p', title: 'P', createdAt: '', importedAt: 5, via: 'repo', bytes: 1, chapters: ['phy.fluids', 'chem.amines'], counts: {} })
    await old.table('questions').bulkAdd(QS.map((q) => ({ ...q, packId: 'p', origin: 'pack' })))
    old.close()
    useDatabase(new KagakuDB(name))
    expect(await db.questions.count()).toBe(QS.length)
    const before = await pyqRefs('ja')
    expect(before).toHaveLength(4)
    // The same answer once the pack has its digest.
    await fillDigests()
    expect(await db.digests.count()).toBe(1)
    const sort = (l: typeof before) => l.map((r) => JSON.stringify([r.id, r.year, r.chapter])).sort()
    expect(sort(await pyqRefs('ja'))).toEqual(sort(before))
  })
})

describe('order, filters, groups', () => {
  it('sorts by year and date; inside a year Paper 1 stays before Paper 2', () => {
    const ja = asQ(QS.filter((q) => bankOf(q.source) === 'ja'))
    expect(sortPyqs(ja, 'new').map((q) => q.id)).toEqual(['a24p1', 'a24p2', 'i98', 'i98c'])
    expect(sortPyqs(ja, 'old').map((q) => q.id)).toEqual(['i98', 'i98c', 'a24p1', 'a24p2'])
    const jm = asQ(QS.filter((q) => bankOf(q.source) === 'jm'))
    expect(sortPyqs(jm, 'new').map((q) => q.id)).toEqual(['m22b', 'm22'])
    expect(paperOrder('02 Apr 2026 Shift 1')).toEqual({ day: 402, sitting: 1 })
    expect(paperOrder('Mains').sitting).toBeGreaterThan(paperOrder('Screening').sitting)
  })
  it('status is the latest answer; skips never count', () => {
    const a = (qid: string, at: number, correct: boolean, answered = true) => ({ qid, at, correct, chapter: 'x', mode: 'practice', timeMs: 1, response: answered ? { kind: 'number', value: 1 } : undefined }) as AttemptRow
    const s = statusFrom([a('q', 1, false), a('q', 5, true), a('r', 9, true), a('r', 12, false), a('skip', 3, false, false)])
    expect([...s]).toEqual([['q', 'right'], ['r', 'wrong']])
  })
  it('filters by status, level, syllabus, year, subject and group', () => {
    const all = asQ(QS)
    const st = new Map([['a24p1', 'right'], ['i98', 'wrong']] as const)
    const f = (x: Parameters<typeof filterPyqs>[1]) => filterPyqs(all, x, st, new Set(['m22'])).map((q) => q.id)
    expect(f({ status: 'wrong' })).toEqual(['i98'])
    expect(f({ status: 'saved' })).toEqual(['m22'])
    expect(f({ status: 'new' })).not.toContain('a24p1')
    expect(f({ level: 'must-do' })).toEqual(['m22'])
    expect(f({ syllabus: true })).not.toContain('m22b')
    expect(f({ years: [1998], subject: 'chem' })).toEqual(['i98c'])
    expect(f({ group: { by: 'paper', value: 'Paper 2' } })).toEqual(['a24p2'])
    expect(groupPyqs(all, 'year', st).find((g) => g.value === '2024')).toEqual({ value: '2024', total: 2, done: 1 })
  })
  it('uses the name the exam had that year', () => {
    expect([examName('ja', 2012), examName('ja', 2013), examName('jm', 2019)]).toEqual(['IIT-JEE', 'JEE Advanced', 'JEE Main'])
  })
})
