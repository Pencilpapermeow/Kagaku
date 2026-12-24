import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { KagakuDB, useDatabase, db } from '../db/db'
import { chapterStats } from '../db/queries'
import { NOT_YET, useLive } from '../db/live'
import { importPack, removePack } from '../content/importer'
import { loadAnswers } from './answers'
import { chapterParts, fillDigests, loadContent } from './digest'
import { drillTopics, nextDrill } from './drill'
import { recordAttempt } from './progress'
import { buildSlots } from './session'
import type { Question } from '../content/schema'

let n = 0
beforeEach(() => useDatabase(new KagakuDB(`digest-${n++}`)))
afterEach(() => void vi.restoreAllMocks())

const C = 'chem.goc'
const q = (id: string, extra = {}) => ({ id, chapter: C, format: 'integer' as const, stem: `Question ${id}`, answer: 1, verified: 'checked' as const, tags: [] as string[], ...extra })
const pack = (id: string, questions: object[]) => importPack(JSON.stringify({ format: 'kagaku-pack', version: 1, id, title: id, createdAt: '2026-12-24', questions }), 'paste')
const answer = async (id: string, correct: boolean, at?: number) =>
  recordAttempt({ q: (await db.questions.get(id)) as Question, qid: id, verdict: { correct, attempted: true } as never, response: { kind: 'number', value: 1 } as never, mode: 'practice', timeMs: 1, at })
const stat = async () => new Map((await chapterStats()) as [string, { total: number; done: number; remember: number; galti: number }][]).get(C)

const DRILL = [
  q('d:goc:3', { topic: 'Resonance', tags: ['drill', 'n:0003'] }),
  q('d:goc:1', { topic: 'Inductive', tags: ['drill', 'n:0001'] }),
  q('d:goc:2', { topic: 'Inductive', tags: ['drill', 'n:0002'], format: 'truefalse', answer: true }),
]

describe('digests', () => {
  it('come with the pack, follow questions that move to another pack, and go with it', async () => {
    await pack('a', [q('1'), q('2')])
    expect(await stat()).toMatchObject({ total: 2, done: 0, remember: 0 })
    await pack('b', [q('2'), q('3')])
    // Pack a's digest is out of date now: nothing wrong is shown, and it is made again.
    expect(await chapterStats()).toBe(NOT_YET)
    expect((await chapterParts(C)).flatMap((p) => p.d.ids).sort()).toEqual(['1', '2', '3'])
    await fillDigests()
    expect(await stat()).toMatchObject({ total: 3 })
    await removePack('b')
    await fillDigests()
    expect(await stat()).toMatchObject({ total: 1 })
  })
  it('are made for packs that were installed before', async () => {
    await pack('a', [q('1'), q('2')])
    await pack('drill-chem-goc', DRILL)
    await db.digests.clear()
    await db.kv.clear()
    expect(await chapterStats()).toBe(NOT_YET)
    expect((await drillTopics(C)).map((t) => t.ids.length)).toEqual([2, 1])
    await fillDigests()
    expect(await stat()).toMatchObject({ total: 2, remember: 3 })
  })
  it("keep sir's problems in the order of the notes", async () => {
    await pack('drill-chem-goc', DRILL)
    expect(await drillTopics(C)).toEqual([
      { topic: 'Inductive', ids: ['d:goc:1', 'd:goc:2'] },
      { topic: 'Resonance', ids: ['d:goc:3'] },
    ])
    await answer('d:goc:1', true)
    expect((await nextDrill(C, undefined, 5)).map((x) => x.id)).toEqual(['d:goc:2', 'd:goc:3'])
    expect((await nextDrill(C, 'Resonance', 5)).map((x) => x.id)).toEqual(['d:goc:3'])
    expect(await stat()).toMatchObject({ total: 0, done: 0, remember: 3 })
  })
  it('a mixed session has every stored question once and at most a third from the notes', async () => {
    await pack('a', Array.from({ length: 9 }, (_, i) => q(`q${i}`)))
    await pack('drill-chem-goc', DRILL)
    const slots = await buildSlots({ mode: 'mixed', chapters: [C], size: 6, seed: 3 })
    expect(slots).toHaveLength(6)
    expect(slots.filter((s) => s.type === 'problem').length).toBeLessThanOrEqual(2)
    const ids = slots.flatMap((s) => (s.type === 'question' ? [s.q.id] : []))
    expect(new Set(ids).size).toBe(ids.length)
  })
})

describe('answers in memory', () => {
  it('read only what is new, and start again after the log was replaced', async () => {
    await pack('a', [q('1'), q('2')])
    await answer('1', false, 1000)
    expect((await loadAnswers()).status.get('1')).toBe('wrong')
    await answer('1', true, 2000)
    await answer('2', false, 2500)
    const a = await loadAnswers()
    expect([a.status.get('1'), a.status.get('2')]).toEqual(['right', 'wrong'])
    expect([...a.solved]).toEqual(['1'])
    expect(a.met.get(C)?.size).toBe(2)
    await db.attempts.clear()
    expect((await loadAnswers()).status.size).toBe(0)
  })
  it('an answer that arrives late from his other device does not win over a newer one', async () => {
    await pack('a', [q('1')])
    await answer('1', true, 5000)
    await loadAnswers()
    await answer('1', false, 3000)
    expect((await loadAnswers()).status.get('1')).toBe('right')
  })
})

describe('live queries', () => {
  it('survive a lost connection: no crash, and the answer comes after opening again', async () => {
    await pack('a', [q('1')])
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    let fail = 2
    const { result } = renderHook(() =>
      useLive('t:lost', async () => {
        const c = (await loadContent()).rows.length
        if (fail-- > 0) throw Object.assign(new Error('Connection to Indexed Database server lost. Please refresh the page'), { name: 'UnknownError' })
        return c
      }),
    )
    expect(result.current).toBeUndefined()
    await waitFor(() => expect(result.current).toBeGreaterThan(0), { timeout: 6000 })
    // And it is still live.
    await act(() => pack('b', [q('9')]))
    await waitFor(() => expect(result.current).toBe(4), { timeout: 3000 })
  }, 12_000)
  it('keep the last known answer while a new one is not possible yet', async () => {
    const { result, unmount } = renderHook(() => useLive('t:kept', async () => 5))
    await waitFor(() => expect(result.current).toBe(5))
    unmount()
    const again = renderHook(() => useLive<number>('t:kept', async () => NOT_YET))
    await new Promise((r) => setTimeout(r, 50))
    expect(again.result.current).toBe(5)
  })
})
