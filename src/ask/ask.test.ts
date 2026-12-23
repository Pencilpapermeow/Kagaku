import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db, KagakuDB, useDatabase, type QuestionRow } from '../db/db'
import { setSetting } from '../db/settings'
import type { Question } from '../content/schema'
import { fakeIssues } from '../test/fakeIssues'
import { askText, buildAsk, hisAnswer, withShownLetters } from './build'
import { askClaude, flush, parseSolution, poll, ringAgain } from './engine'
import { findByTag, refreshTags, tagOf } from './tags'

const q = {
  id: 'jm-1',
  chapter: 'phy.current-electricity',
  format: 'single',
  stem: 'Find $I$.',
  options: [
    { id: 'A', text: '$1$' },
    { id: 'B', text: '$2$' },
    { id: 'C', text: '$3$' },
  ],
  answer: 'B',
  verified: 'official',
  tags: [],
} as unknown as Question
const shuffled = { ...q, options: [q.format === 'single' && q.options[2], q.format === 'single' && q.options[0], q.format === 'single' && q.options[1]] } as Question

let gh: ReturnType<typeof fakeIssues>
let n = 0
beforeEach(async () => {
  useDatabase(new KagakuDB(`ask-test-${n++}`))
  gh = fakeIssues()
  vi.stubGlobal('fetch', gh.fetch)
  await setSetting('githubToken', 'github_pat_x')
  await db.questions.bulkPut([{ ...q, packId: 'p', origin: 'pack' } as QuestionRow, { ...q, id: 'jm-2', packId: 'p', origin: 'pack' } as QuestionRow])
})
afterEach(() => vi.unstubAllGlobals())

const answer = () => ({ answer: 'B', agrees: true, uses: ['$V=IR$'], methods: [{ name: 'Ohm', time: '20 s', steps: ['so [[B]]'] }] })

describe('the text Claude gets', () => {
  it('names options by their own ids and hides the key', async () => {
    const [text] = await buildAsk('a1', shuffled, { response: { kind: 'options', ids: ['C'] }, timeMs: 61_000, note: 'by loop law <!-- x' })
    expect(text).toContain('[[A]] $1$\n[[B]] $2$\n[[C]] $3$')
    expect(text).toContain('He answered: [[C]]')
    expect(text).toContain('His time: 61 s')
    expect(text).toContain('His note: by loop law  x')
    expect(text).not.toMatch(/"answer"|key/i)
    const marker = JSON.parse(text.match(/<!-- kagaku-ask (\{.*?\}) -->/)![1])
    expect(JSON.parse(atob(marker.k))).toBe('B')
  })
  it('lists the codes of assertion questions and both sides of a match', () => {
    expect(askText({ ...q, format: 'assertion', assertion: 'a', reason: 'r', answer: 'a-only' } as unknown as Question)).toContain('a-only: A is true, but R is false')
    expect(askText({ ...q, format: 'match', left: [{ id: '1', text: 'x' }], right: [{ id: 'P', text: 'y' }], answer: {} } as unknown as Question)).toContain('Left:\n[[1]] x\nRight:\n[[P]] y')
  })
  it('tells "None of these" and extra wrong options in words', () => {
    expect(hisAnswer(q, q, { kind: 'options', ids: ['NOTA'] })).toBe('"None of these"')
    expect(hisAnswer(q, { ...q, options: [{ id: 'd1', text: 'five' }] } as Question, { kind: 'options', ids: ['d1'] })).toBe('five')
  })
  it('shows option letters as they are on his screen', () => {
    expect(withShownLetters('so [[B]], not [[C]]', shuffled)).toBe('so (C), not (A)')
  })
})

describe('the journey', () => {
  it('opens one queue, adds the next question to it, and stores the solutions', async () => {
    await askClaude(q)
    await flush()
    await askClaude({ ...q, id: 'jm-2' } as Question)
    await askClaude(q) // twice for the same question: nothing
    await flush()
    expect(gh.issues).toHaveLength(1)
    expect(gh.comments).toHaveLength(2)
    gh.solve(answer)
    expect(await poll()).toBe(2)
    expect((await db.solutions.where('qid').equals('jm-1').first())?.methods[0].steps).toEqual(['so [[B]]'])
    expect(await db.asks.where('status').equals('done').count()).toBe(2)
    expect(await poll()).toBe(0)
  })
  it('rings a new queue that covers the old one when nobody answers', async () => {
    await askClaude(q)
    await flush()
    await ringAgain()
    expect(gh.issues[1].body).toContain('"more":[1]')
    expect((await db.asks.toArray())[0].rings).toBe(1)
  })
  it('rings again when the chat closed the queue at the same moment', async () => {
    await askClaude(q)
    await flush()
    gh.issues[0].state = 'closed'
    const list = gh.fetch
    // The list still shows it as open, as GitHub's can for a few seconds.
    vi.stubGlobal('fetch', ((u: string, i?: RequestInit) =>
      /issues\?/.test(u) ? Promise.resolve(new Response(JSON.stringify([{ ...gh.issues[0], state: 'open' }]))) : list(u, i)) as typeof fetch)
    await askClaude({ ...q, id: 'jm-2' } as Question)
    await flush()
    expect(gh.issues).toHaveLength(2)
    expect(gh.issues[1].body).toContain('"more":[1]')
  })
  it('keeps the question and says what is missing when the token has no Issues permission', async () => {
    gh.denied = true
    await askClaude(q)
    await flush()
    const [a] = await db.asks.toArray()
    expect(a.status).toBe('sending')
    expect(a.error).toContain('Issues: Read and write')
    gh.denied = false
    await flush()
    expect((await db.asks.toArray())[0].status).toBe('waiting')
  })
  it('ignores broken or foreign comments', () => {
    expect(parseSolution('hello', 0)).toBeUndefined()
    expect(parseSolution('<!-- kagaku-solution -->\n```json\n{bad\n```', 0)).toBeUndefined()
    expect(parseSolution('<!-- kagaku-solution -->\n```json\n{"id":"a","qid":"b","methods":"x"}\n```', 0)?.methods).toEqual([])
  })
})

describe('tags', () => {
  it('finds a question by its tag, however he types it', async () => {
    gh.files['tags.json'] = { v: 1, tags: { JM19: ['x', 'jm-1'] } }
    await refreshTags(true)
    expect(await tagOf('jm-1')).toBe('JM19-002')
    expect(await findByTag('jm19-2')).toBe('jm-1')
    expect(await findByTag('JM 19 002')).toBe('jm-1')
    expect(await findByTag('jm19-9')).toBeUndefined()
    expect(await findByTag('current')).toBeUndefined()
  })
})
