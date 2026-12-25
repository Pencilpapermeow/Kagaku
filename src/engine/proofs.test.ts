import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { importPack } from '../content/importer'
import { db, KagakuDB, useDatabase } from '../db/db'
import { chapterStats } from '../db/queries'
import { NOT_YET } from '../db/live'
import { buildAsk } from '../ask/build'
import { makeBackup, restoreBackup } from '../db/backup'
import { KINDS } from '../sync/kinds'
import { deleteItem, proofById, proofList, proofRefs, saveAnswer, saveItem, setDone, type ProofRef } from './proofs'
import { pyqByChapter, pyqByYear, pyqRefs } from './pyq'
import { buildPractice, pickTestQuestions } from './session'
import { reviewCounts, reviewQueue } from './review'

const CH = 'math.complex-1'
const src = (year: number) => ({ exam: 'IIT-JEE', year, label: `IIT-JEE ${year}` })
const proof = (id: string, x = {}) => ({ id, chapter: CH, format: 'proof', shelf: 'ja', stem: `Prove ${id}`, source: src(1995), ...x })
const pack = (id: string, questions: unknown[]) => JSON.stringify({ format: 'kagaku-pack', version: 1, id, title: id, createdAt: '2026-12-26', questions })
const single = { id: 's1', chapter: CH, format: 'single', stem: 'Choose', options: [{ id: 'A', text: '1' }, { id: 'B', text: '2' }], answer: 'A', source: src(1995), verified: 'official' }

let n = 0
beforeEach(() => useDatabase(new KagakuDB(`proofs-${++n}`)))
afterEach(() => db.close())

const fill = async () => {
  await importPack(pack('pyq-ja-x', [single]), 'paste')
  await importPack(pack('proof-ja-x', [proof('w1', { answer: '$2$' }), proof('w2'), proof('w3', { source: src(2001) })]), 'paste')
}
const refs = async () => (await proofRefs()) as ProofRef[]

describe('Proof Ghar', () => {
  it('stays out of practice, tests, PYQ lists, counts and review', async () => {
    await fill()
    expect((await pyqRefs('ja')).map((r) => r.id)).toEqual(['s1'])
    expect((await pyqByChapter('ja', CH)).map((q) => q.id)).toEqual(['s1'])
    expect((await pyqByYear('ja', 1995)).map((q) => q.id)).toEqual(['s1'])
    const stats = await chapterStats()
    expect(stats !== NOT_YET && new Map(stats as [string, { total: number }][]).get(CH)?.total).toBe(1)
    for (const mode of ['mixed', 'questions', 'other'] as const) expect((await buildPractice({ mode, size: 20, seed: 1, chapters: [CH] })).some((q) => q.format === 'proof')).toBe(false)
    expect((await pickTestQuestions({ chapters: [CH], count: 20, includeGenerated: true, seed: 1 })).map((q) => q.id)).toEqual(['s1'])
    expect(await reviewCounts()).toEqual({ all: 1, care: 0 })
    expect((await reviewQueue('care')).length).toBe(0)
    await db.bookmarks.put({ qid: 'w1', chapter: CH, at: 1 })
    expect(await buildPractice({ mode: 'bookmarks', size: 5, seed: 1 })).toEqual([])
  })

  it('refuses a proof in another pack, and anything else in its own', async () => {
    expect((await importPack(pack('pyq-ja-y', [proof('w9')]), 'paste')).preview.ok).toBe(false)
    expect((await importPack(pack('proof-ja-y', [single]), 'paste')).preview.ok).toBe(false)
  })

  it('shows Nil until someone answers: he, or Chachu', async () => {
    await fill()
    const nil = async () => (await refs()).filter((r) => r.nil).map((r) => r.id).sort()
    expect(await nil()).toEqual(['w2', 'w3'])
    await saveAnswer('w2', '$x=3$')
    expect(await nil()).toEqual(['w3'])
    await db.solutions.put({ id: 'a1', qid: 'w3', at: 1, answer: 'proved', uses: [], methods: [{ name: 'Rotation', steps: ['x'] }] })
    expect(await nil()).toEqual([])
    await saveAnswer('w2', ' ')
    expect(await nil()).toEqual(['w2'])
    await setDone('w1', true)
    expect((await refs()).find((r) => r.id === 'w1')).toMatchObject({ done: true, nil: false })
    expect((await proofList('ja', CH)).map((q) => q.id)).toEqual(['w3', 'w1', 'w2'])
  })

  it('takes his own theorem, and gives it to Chachu whole, without a hidden key', async () => {
    const id = await saveItem({ shelf: 'theorem', chapter: CH, title: 'Triangle inequality', stem: '$|a+b|\\le|a|+|b|$', answer: '', label: '' })
    expect((await proofList('theorem', CH)).map((q) => q.title)).toEqual(['Triangle inequality'])
    await db.proofWork.put({ id: 'pw1', qid: id, kind: 'way', at: 2, name: 'By a picture', text: 'x' })
    const [body] = await buildAsk('a9', (await proofById(id))!)
    expect(body).toContain('**Triangle inequality**')
    expect(body).toContain('Proofs he already has here: By a picture (his own)')
    expect(body).toContain('No answer is printed')
    expect(body).toContain('"format":"proof"')
    expect(body).not.toContain('"k":')
    await deleteItem(id)
    expect(await db.proofWork.count()).toBe(0)
  })

  it('travels in backups and between devices, colons and all', async () => {
    await setDone('w1', true)
    await saveAnswer('w1', '$5$')
    await db.proofPhotos.put({ id: 'pp1', qid: 'w1', at: 1, data: 'data:image/jpeg;base64,AAAA' })
    const backup = await makeBackup()
    const sent: [string, string, string][] = []
    for (const k of KINDS.filter((k) => k.name.startsWith('proof'))) for (const id of (await k.list()).keys()) for (const f of await k.files(id, {} as never)) sent.push([k.name, id, f.data as string])
    expect(sent.map(([k, id]) => `${k}/${id}`).sort()).toEqual(['proofPhotos/pp1', 'proofWork/ans~w1', 'proofWork/done~w1'])
    useDatabase(new KagakuDB(`proofs-other-${n}`))
    for (const [k, id, data] of sent) await KINDS.find((x) => x.name === k)!.apply(id, new TextEncoder().encode(data), {} as never)
    expect((await db.proofWork.get('ans:w1'))?.text).toBe('$5$')
    expect((await db.proofPhotos.get('pp1'))?.data).toContain('AAAA')
    useDatabase(new KagakuDB(`proofs-new-${n}`))
    // jsdom's Blob can't be read with text().
    const text = await new Promise<string>((done) => {
      const r = new FileReader()
      r.onload = () => done(r.result as string)
      r.readAsText(backup)
    })
    await restoreBackup({ text: async () => text } as unknown as Blob)
    expect(await db.proofWork.count()).toBe(2)
    expect(await db.proofPhotos.count()).toBe(1)
  })
})
