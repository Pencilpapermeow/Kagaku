import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db, KagakuDB, useDatabase, type QuestionRow } from '../db/db'
import { setSetting } from '../db/settings'
import type { Question } from '../content/schema'
import { fakeIssues } from '../test/fakeIssues'
import { askText, buildAsk, hisAnswer, withShownLetters } from './build'
import { askClaude, flush, hisWays, parseSolution, poll, ringAgain, sendThaali } from './engine'
import family from '../test/family.json'
import { buildPractice, buildSlots, pickTestQuestions, type SessionParams } from '../engine/session'
import { chapterParts, touchContent } from '../engine/digest'
import { materialize } from '../engine/adaptive'
import { levelOf } from '../engine/generate'
import { makeRng } from '../engine/rng'
import { packMathProblems } from '../content/mathcheck'
import { recordAttempt } from '../engine/progress'
import { targetMs } from '../ui/Stopwatch'
import { nextRivals } from './family'
import { addToThaali, emptyThaali, MAX_THAALI, removeFromThaali, sentThaalis, served } from './thaali'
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
  await db.packs.put({ id: 'p', title: 'P', createdAt: '', importedAt: 1, via: 'repo', bytes: 1, chapters: [q.chapter], counts: { questions: 2, remember: 0, passages: 0, papers: 0, media: 0 } })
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

describe('his own solution under a question', () => {
  const his = (over: object = {}) => ({ name: 'Grid of $2^{a}5^{b}$', steps: ['$7+3+5+3=18$'], figure: 'data:image/svg+xml;base64,PHN2Zy8+', remark: 'Har number ka ek hi ghar.', ...over })
  it('is stored with its drawing and remark, once per name, the newest', async () => {
    await askClaude(q, { note: 'my way' })
    await flush()
    gh.solve(() => ({ answer: 'B', uses: [], methods: [], his: his() }))
    await poll()
    const s = (await db.solutions.where('qid').equals('jm-1').first())!
    expect(s.his).toEqual(his())
    expect(hisWays([s, { ...s, his: his({ steps: ['shorter'] }) }, { ...s, his: his({ name: 'Second way' }) }, { ...s, his: undefined }]).map((h) => [h.name, h.steps[0]])).toEqual([
      ['Grid of $2^{a}5^{b}$', 'shorter'],
      ['Second way', '$7+3+5+3=18$'],
    ])
  })
  it('takes no picture from the net and nothing empty', () => {
    const read = (h: unknown) => parseSolution('<!-- kagaku-solution -->\n```json\n' + JSON.stringify({ id: 'a', qid: 'b', his: h }) + '\n```', 0)?.his
    expect(read(his({ figure: 'https://example.com/x.png' }))?.figure).toBeUndefined()
    expect(read({ name: 'x', steps: [] })).toBeUndefined()
    expect(read(undefined)).toBeUndefined()
  })
  it('new questions come only when he asks', async () => {
    expect((await buildAsk('a1', q))[0]).toContain('"cards":false')
    await askClaude(q)
    await flush()
    gh.solve(answer)
    await poll()
    expect((await db.asks.toArray())[0].cardsAt).toBeUndefined()
  })
  it('asked again: Chachu gets what he said before', async () => {
    await askClaude(q)
    await flush()
    gh.solve(() => ({ ...answer(), note: 'Pehli baat' }))
    await poll()
    const [text] = await buildAsk('a9', q, { note: 'samajh nahi aaya' })
    expect(text).toContain('You answered him before on this question:\nPehli baat\nOhm: so [[B]]')
    expect(text.indexOf('Pehli baat')).toBeLessThan(text.indexOf('His note: samajh nahi aaya'))
  })
})

describe('Chachu ki thaali', () => {
  const lesson = { title: 'Ek formula', text: 'Zero se\n\n**Kahan nahi**' }
  it('holds each question once, ten at most, and forgets one he takes out', async () => {
    expect(await addToThaali([{ qid: 'jm-1', timeMs: 5 }, { qid: 'jm-2' }])).toBe(2)
    expect(await addToThaali([{ qid: 'jm-1' }])).toBe(0)
    expect(await addToThaali(Array.from({ length: 12 }, (_, i) => ({ qid: `x${i}` })))).toBe(MAX_THAALI - 2)
    await removeFromThaali('jm-1')
    expect(await addToThaali([{ qid: 'new' }])).toBe(1)
    await emptyThaali()
    expect(await addToThaali([{ qid: 'jm-2' }, { qid: 'gone' }])).toBe(2)
    expect((await served([{ qid: 'jm-2' }, { qid: 'gone' }])).map((x) => x.q.id)).toEqual(['jm-2'])
  })
  it('goes as one: the message once, every question marked, and comes back with the shared lesson', async () => {
    const two = { ...q, id: 'jm-2' } as Question
    const id = await sendThaali([{ q, timeMs: 61_000 }, { q: two }], { note: 'Ek formula se?' })
    await flush()
    expect(gh.issues).toHaveLength(1)
    const marks = gh.comments.map((c) => JSON.parse(c.body.match(/<!-- kagaku-ask (\{.*?\}) -->/)![1]))
    expect(marks.map((m) => [m.qid, m.g, m.gn, m.go])).toEqual([['jm-1', id, 1, 2], ['jm-2', id, 2, 2]])
    expect(gh.comments.map((c) => c.body.includes('His note: Ek formula se?'))).toEqual([true, false])
    expect(gh.comments[1].body).toContain(`THAALI ${id}: question 2 of 2`)
    await expect(sendThaali([{ q: two }], { note: 'x' })).rejects.toThrow('already working')
    expect(await sentThaalis()).toMatchObject([{ id, qids: ['jm-1', 'jm-2'], done: 0 }])
    gh.solve((a) => ({ ...answer(), lesson, thaali: a.g, place: a.gn }))
    expect(await poll()).toBe(2)
    expect(await sentThaalis()).toMatchObject([{ id, qids: ['jm-1', 'jm-2'], done: 2, lesson }])
    // On his other device there are no asks, only the answers.
    await db.asks.clear()
    expect(await sentThaalis()).toMatchObject([{ id, qids: ['jm-1', 'jm-2'], lesson }])
  })
})

describe('one chat for many questions', () => {
  const later = (min: number) => vi.useFakeTimers({ now: Date.now() + min * 60_000, toFake: ['Date'] })
  afterEach(() => void vi.useRealTimers())
  const second = async () => {
    await askClaude({ ...q, id: 'jm-2' } as Question)
    await flush()
    return gh.issues.length
  }
  it('20 minutes after its answer the chat is still there, also for an app that was closed in between', async () => {
    await askClaude(q)
    await flush()
    later(15)
    gh.solve(answer) // nothing polled: this app never heard of it
    later(20)
    expect(await second()).toBe(1)
  })
  it('takes 25 questions, then the app calls the next chat; a thaali stays together', async () => {
    const many = (n: number, from: number) => Array.from({ length: n }, (_, i) => ({ ...q, id: `m${from + i}` }) as Question)
    const counts = () => gh.issues.map((i) => gh.comments.filter((c) => c.issue === i.number && c.body.includes('kagaku-ask')).length)
    for (const x of many(23, 0)) await askClaude(x)
    await flush()
    await sendThaali(many(5, 100).map((x) => ({ q: x })), { note: 'saath mein' })
    await flush()
    expect(counts()).toEqual([28])
    await askClaude(q)
    await flush()
    expect(counts()).toEqual([28, 1])
    expect(gh.issues[1].body).not.toContain('more') // the first chat is still at work on its own
    await askClaude({ ...q, id: 'jm-2' } as Question)
    await flush()
    expect(counts()).toEqual([28, 2])
  }, 60_000)
  it('after a longer break a new chat is called, and it looks after the old queue too', async () => {
    await askClaude(q)
    await flush()
    gh.solve(answer)
    await poll()
    later(40)
    expect(await second()).toBe(2)
    expect(gh.issues[1].body).toContain('"more":[1]')
  })
})

describe('cards from a solved question', () => {
  const send = async () => {
    await askClaude(q, { note: 'Bhatthi banaiye' })
    await flush()
    gh.solve(() => ({ ...answer(), more: true }))
    await poll()
    expect((await db.asks.toArray())[0].cardsAt).toBeGreaterThan(0)
    gh.cards(() => ({ ...family, ja: { qid: 'jm-2', tag: 'JA19-001' } }))
    await poll()
  }
  it('come after the solution, once, with their problems', async () => {
    await send()
    const [f] = await db.families.toArray()
    expect(f).toMatchObject({ qid: 'jm-1', chapter: 'phy.current-electricity' })
    expect(f.problems).toHaveLength(6)
    expect((await db.asks.toArray())[0].cardsAt).toBeUndefined()
    // Asked again, or a problem of the family itself: no second family.
    expect((await buildAsk('a2', q))[0]).toContain('"cards":false')
    expect((await buildAsk('a3', (await db.questions.get(f.problems[0]))!))[0]).toContain('"cards":false')
    // Sent twice: still one family.
    gh.comments.push({ ...gh.comments.at(-1)!, at: new Date(Date.now() + 5000).toISOString() })
    await poll()
    expect(await db.families.count()).toBe(1)
    expect(await db.questions.where('packId').equals('family').count()).toBe(6)
  })
  it('asks the concepts first; an older family keeps its problems and results when its cards become questions', async () => {
    await send()
    const id = (await db.families.toArray())[0].problems[0]
    const first = (await db.questions.get(id))!
    const asks = ['statement', 'limit'].map((x) => ({ format: 'truefalse', level: 1, topic: 'The relation', stem: `Is the ${x} right?`, answer: false, solution: 'Why' }))
    const sent = gh.comments.at(-1)!
    const body = sent.body.replace(/```json\n([\s\S]*?)\n```/, (_, j) => '```json\n' + JSON.stringify({ ...JSON.parse(j), v: 2, cards: [], problems: [...family.problems, ...asks], times: [...family.problems.map(() => 0), 35, 5000] }) + '\n```')
    gh.comments.push({ ...sent, body, at: new Date(Date.now() + 5000).toISOString() })
    await poll()
    const [f] = await db.families.toArray()
    expect(f.cards).toEqual([])
    expect(await db.questions.get(id)).toMatchObject({ stem: first.stem })
    const all = await buildPractice({ mode: 'family', parent: 'jm-1', size: 15, seed: 1 })
    expect(all).toHaveLength(8)
    expect(all.map((x) => x.topic)).toEqual(['The relation', 'The relation', ...Array(6).fill(undefined)])
    expect(all[2].id).toBe(id)
    // The solver's own time for a question is the aim on the clock; nonsense is left out.
    expect(all.map((x) => x.seconds)).toEqual([35, ...Array(7).fill(undefined)])
    expect(targetMs(all[0])).toBe(35_000)
    expect(targetMs(all[1])).toBe(60_000)
  })
  it('has "Bachao bachao!": the book of the concept, then how to think about this question', async () => {
    await send()
    const sent = gh.comments.at(-1)!
    const books = { 'The relation': [{ title: 'Root kya hai', text: '*Root*: ...' }], Second: [{ title: 'Doosra', text: 'x' }, { title: 'broken' }] }
    const problems = [
      { format: 'truefalse', level: 1, topic: 'The relation', stem: 'One?', answer: false, solution: 'Why', think: 'Pehle root dekhiye' },
      { format: 'truefalse', level: 2, stem: 'Two?', answer: true, solution: 'Why' },
    ]
    const body = sent.body.replace(/```json\n([\s\S]*?)\n```/, (_, j) => '```json\n' + JSON.stringify({ ...JSON.parse(j), v: 2, cards: [], books, problems }) + '\n```')
    gh.comments.push({ ...sent, body, at: new Date(Date.now() + 5000).toISOString() })
    await poll()
    const all = await buildPractice({ mode: 'family', parent: 'jm-1', size: 15, seed: 1 })
    expect(all.map((x) => x.help?.map((h) => h.title))).toEqual([['Root kya hai', 'Is sawaal ko kaise sochein'], ['Root kya hai', 'Doosra']])
  })
  it('gives harder problems at a higher level, from the Bhatthi only', async () => {
    await send()
    const at = async (level: 1 | 4) => {
      const slots = await buildSlots({ mode: 'bhatthi', chapters: [q.chapter], size: 15, seed: 1 })
      expect(slots).toHaveLength(6)
      return slots.map((s) => levelOf(materialize(s, level, makeRng(1))!))
    }
    expect(await at(1)).toEqual([1, 2, 2, 3, 3, 4])
    expect(await at(4)).toEqual([4, 3, 3, 2, 2, 1])
    expect((await buildPractice({ mode: 'questions', chapters: [q.chapter], size: 15, seed: 1 })).map((x) => x.id).sort()).toEqual(['jm-1', 'jm-2'])
    expect((await buildPractice({ mode: 'family', parent: 'jm-1', size: 15, seed: 1 })).map(levelOf)).toEqual([1, 2, 2, 3, 3, 4])
    expect(await buildSlots({ mode: 'generated', chapters: [q.chapter], size: 15, seed: 1 })).toEqual([])
    // These two have no exam: "Other questions", without the solver's.
    expect((await buildPractice({ mode: 'other', chapters: [q.chapter], size: 15, seed: 1 })).map((x) => x.id).sort()).toEqual(['jm-1', 'jm-2'])
  })
  it('more questions, asked for on a Bhatthi question, join the family of its PYQ', async () => {
    await send()
    const [f] = await db.families.toArray()
    const one = (await db.questions.get(f.problems[0]))!
    await askClaude(one, { note: 'Repeats. Something cross-branch please' })
    await flush()
    gh.solve(() => ({ ...answer(), note: 'Haan, yeh repeat tha.', more: true }))
    await poll()
    const ask = (await db.asks.where('qid').equals(one.id).toArray())[0]
    expect(ask.cardsAt).toBeGreaterThan(0)
    gh.comments.push({ ...gh.comments.at(-1)!, at: new Date(Date.now() + 5000).toISOString(), body: '<!-- kagaku-cards -->\n```json\n' + JSON.stringify({ v: 2, id: ask.id, qid: one.id, ch: q.chapter, cards: [], problems: [{ format: 'truefalse', level: 4, stem: 'New?', answer: true, solution: 'Why' }] }) + '\n```' })
    await poll()
    expect((await db.families.toArray()).map((x) => [x.qid, x.tag, x.problems.length]).sort()).toEqual([['jm-1', f.tag, 1], ['jm-1', f.tag, 6]].sort())
    expect(await buildPractice({ mode: 'family', parent: 'jm-1', size: 20, seed: 1 })).toHaveLength(7)
  })
  it('the Bhatthi: he chooses the toughness and the kind; new and missed ones come first', async () => {
    await send()
    const sent = gh.comments.at(-1)!
    const asks = [1, 4].map((level) => ({ format: 'truefalse', level, topic: 'The relation', stem: `Level ${level}?`, answer: false, solution: 'Why' }))
    const body = sent.body.replace(/```json\n([\s\S]*?)\n```/, (_, j) => '```json\n' + JSON.stringify({ ...JSON.parse(j), v: 2, cards: [], problems: [...asks, ...family.problems] }) + '\n```')
    gh.comments.push({ ...sent, body, at: new Date(Date.now() + 5000).toISOString() })
    await poll()
    const get = async (p: Partial<SessionParams>) => {
      const slots = await buildSlots({ mode: 'bhatthi', chapters: [q.chapter], size: 15, seed: 3, ...p })
      return slots.map((s) => materialize(s, 1, makeRng(1))!)
    }
    // Always from the easier to the harder of the chosen ones, whatever level he is at.
    expect((await get({ levels: [4, 2] })).map(levelOf)).toEqual([2, 2, 4, 4])
    expect((await get({ levels: [4], kind: 'concept' })).map((x) => x.stem)).toEqual(['Level 4?'])
    expect((await get({ kind: 'problem' })).every((x) => !x.topic)).toBe(true)
    const [one, other] = await get({ levels: [4], size: 2 })
    await recordAttempt({ q: one, qid: one.id, verdict: { correct: true, partial: false, rightChosen: 1, attempted: true }, response: undefined, mode: 'practice', timeMs: 1 })
    expect((await get({ levels: [4], size: 1 }))[0].id).toBe(other.id)
    // Counted without reading them; families from before the count was stored too.
    const count = async () => (await chapterParts(q.chapter)).find((x) => x.pack === 'family')!.d
    const d = await count()
    expect([[...d.level!].sort(), [...d.concept!].filter(Boolean).length, d.ids.length]).toEqual([[1, 1, 2, 2, 3, 3, 4, 4], 2, 8])
    await db.families.toCollection().modify((f) => void delete f.brief)
    await touchContent()
    expect(await count()).toEqual(d)
    // Not in his own tests unless he wants To Remember questions there.
    expect((await pickTestQuestions({ chapters: [q.chapter], count: 20, includeGenerated: false, seed: 1 })).map((x) => x.id).sort()).toEqual(['jm-1', 'jm-2'])
  })
  it('after the parent is beaten, the JEE Advanced one is next', async () => {
    await send()
    expect((await nextRivals('jm-1')).map((r) => r.qid)).toEqual(['jm-1', 'jm-2'])
    await recordAttempt({ q, qid: 'jm-1', verdict: { correct: true, partial: false, rightChosen: 1, attempted: true }, response: undefined, mode: 'practice', timeMs: 1, at: Date.now() + 60_000 })
    expect((await nextRivals('jm-1')).map((r) => r.tag)).toEqual(['JA19-001'])
  })
  it('the sample family renders without a maths error', () => {
    const p = { questions: family.problems, remember: family.cards.map((c) => ({ kind: 'note', title: c.title, body: [c.ask, c.say, c.why, c.more, c.limits, c.trap].join('\n') })) }
    expect(packMathProblems(p as never)).toEqual([])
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
  it('a question moved to its right chapter is found by its new and by its old tag', async () => {
    gh.files['tags.json'] = { v: 1, tags: { JM06: ['~jm-1', 'jm-2'], JM19: ['x', 'jm-1'] } }
    await refreshTags(true)
    expect(await tagOf('jm-1')).toBe('JM19-002')
    expect(await tagOf('jm-2')).toBe('JM06-002')
    expect(await findByTag('jm06-1')).toBe('jm-1')
    expect(await findByTag('jm19-2')).toBe('jm-1')
  })
})
