// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db, KagakuDB, useDatabase, type TestRow } from '../db/db'
import { recordAttempt } from '../engine/progress'
import type { Question } from '../content/schema'
import { fakeGithub, type FakeGithub } from '../test/fakeGithub'
import { githubStore } from './github'
import { runSync } from './engine'
import { mergeRows } from './progress'

let n = 0
let gh: FakeGithub
let A: KagakuDB
let B: KagakuDB
async function on<T>(dev: KagakuDB, fn: () => Promise<T>): Promise<T> {
  useDatabase(dev)
  return fn()
}
const sync = (dev: KagakuDB) => on(dev, () => runSync(githubStore('me/content', 'token')))
const q = (id: string) => ({ id, chapter: 'chem.goc', topic: 't', format: 'single', stem: 's', options: [{ id: 'A', text: '1' }, { id: 'B', text: '2' }], answer: 'A', tags: [] }) as unknown as Question
const answer = (dev: KagakuDB, id: string, correct: boolean, at: number) =>
  on(dev, () => recordAttempt({ q: q(id), qid: id, verdict: { attempted: true, correct } as never, response: { kind: 'options', ids: [correct ? 'A' : 'B'] } as never, mode: 'practice', timeMs: 1000, at }))
const T = new Date(2026, 11, 24, 10, 0, 0).getTime()

beforeEach(() => {
  gh = fakeGithub()
  vi.stubGlobal('fetch', gh.fetch)
  A = new KagakuDB(`progA-${n}`)
  B = new KagakuDB(`progB-${n++}`)
})
afterEach(() => vi.unstubAllGlobals())

const state = (dev: KagakuDB) =>
  on(dev, async () => ({
    attempts: (await db.attempts.toArray()).map((a) => `${a.qid}@${a.at - T}`).sort(),
    galti: (await db.galti.toArray()).map((g) => `${g.qid}:${g.status}:${g.wrongCount}:${g.streak}`).sort(),
    days: await db.days.toArray(),
    marks: (await db.bookmarks.toArray()).map((b) => b.qid).sort(),
  }))

describe('progress on two devices', () => {
  it('joins the work of both devices that was done before the first sync', async () => {
    await answer(A, 'q1', true, T)
    await answer(A, 'q2', false, T + 1000)
    await answer(B, 'q2', false, T + 2000)
    await answer(B, 'q3', true, T + 3000)
    expect((await sync(A)).errors).toEqual([])
    const r = await sync(B)
    expect(r).toMatchObject({ errors: [], answers: 2 })
    expect(await sync(A)).toMatchObject({ errors: [], answers: 2 })
    const a = await state(A)
    expect(a).toEqual(await state(B))
    expect(a.attempts).toEqual(['q1@0', 'q2@1000', 'q2@2000', 'q3@3000'])
    expect(a.days).toEqual([{ date: '2026-12-24', answered: 4, correct: 2 }])
    expect(a.galti).toEqual(['q2:active:1:0'])
    // Quiet afterwards: nothing is sent back and forth.
    expect(await sync(B)).toMatchObject({ pushed: 0, pulled: 0 })
    expect(await sync(A)).toMatchObject({ pushed: 0, pulled: 0 })
    expect(await state(A)).toEqual(a)
  })

  it('answers given on both sides after a sync are all kept, and mistakes add up', async () => {
    await answer(A, 'q2', false, T)
    await sync(A)
    await sync(B)
    await answer(A, 'q2', false, T + 5000)
    await answer(B, 'q2', false, T + 6000)
    await answer(B, 'q2', true, T + 7000)
    await sync(A)
    await sync(B)
    await sync(A)
    const a = await state(A)
    expect(a).toEqual(await state(B))
    expect(a.attempts).toHaveLength(4)
    expect(a.days[0]).toMatchObject({ answered: 4, correct: 1 })
    expect(a.galti).toEqual(['q2:active:3:1'])
  })

  it('removed bookmarks and Galti rows disappear on the other device, new ones stay', async () => {
    await on(A, () => db.bookmarks.bulkPut(['q1', 'q2'].map((qid) => ({ qid, chapter: 'c', at: 1 }))))
    await answer(A, 'g1', false, T)
    await sync(A)
    await sync(B)
    await on(A, async () => {
      await db.bookmarks.clear()
      await db.galti.delete('g1')
    })
    await on(B, () => db.bookmarks.put({ qid: 'q9', chapter: 'c', at: 2 }))
    await sync(A)
    await sync(B)
    await sync(A)
    const a = await state(A)
    expect(a).toEqual(await state(B))
    expect(a.marks).toEqual(['q9'])
    expect(a.galti).toEqual([])
    expect(a.attempts).toHaveLength(1)
  })

  it('answers are never deleted by a sync', async () => {
    await answer(A, 'q1', true, T)
    await sync(A)
    await sync(B)
    await on(A, () => db.attempts.clear())
    await sync(A)
    await sync(B)
    expect((await state(A)).attempts).toEqual(['q1@0'])
    expect((await state(B)).attempts).toEqual(['q1@0'])
  })

  it('an answer given while the sync is running is not lost', async () => {
    await answer(A, 'q2', false, T)
    await sync(A)
    await sync(B)
    await answer(A, 'q2', false, T + 1)
    await sync(A)
    const store = githubStore('me/content', 'token')
    const get = store.get.bind(store)
    let once = true
    store.get = async (sha: string) => {
      const x = await get(sha)
      if (once) {
        once = false
        await answer(B, 'q2', true, T + 2)
        await answer(B, 'q5', false, T + 3)
      }
      return x
    }
    await on(B, () => runSync(store))
    await sync(B)
    await sync(A)
    const b = await state(B)
    expect(b).toEqual(await state(A))
    expect(b.attempts).toEqual(['q2@0', 'q2@1', 'q2@2', 'q5@3'])
    expect(b.galti).toEqual(['q2:active:2:1', 'q5:active:1:0'])
  })

  it('sends submitted tests only', async () => {
    const t = (id: string, state: TestRow['state']): TestRow => ({ id, title: id, kind: 'custom', createdAt: 1, durationSec: 60, sections: [], state, responses: {}, submittedAt: state === 'submitted' ? 5 : undefined })
    await on(A, () => db.tests.bulkPut([t('done', 'submitted'), t('open', 'running')]))
    await sync(A)
    await sync(B)
    expect(await on(B, async () => (await db.tests.toArray()).map((x) => x.id))).toEqual(['done'])
    expect(await sync(A)).toMatchObject({ pushed: 0, pulled: 0, errors: [] })
  })
})

it('merges rows three ways', () => {
  const both = (_b: number | undefined, h: number, t: number) => h + t
  expect(mergeRows({ a: 1, b: 1, c: 1, d: 1 }, { a: 2, b: 1, d: 3, e: 5 }, { a: 1, c: 1, d: 4, f: 6 }, both)).toEqual({ a: 2, d: 7, e: 5, f: 6 })
})
