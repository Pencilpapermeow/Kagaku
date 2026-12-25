// Sends questions to the queue in his private repo and brings the solutions back.
//
// A queue is one GitHub issue. Opening an issue starts his scheduled task "Kagaku: solve" (a new
// Claude chat); every question is a comment on it. While that chat is awake, further questions
// go to the same issue, so 100 questions don't start 100 chats. If nobody seems awake, a new
// issue "rings" again and names the older open queues, so nothing is lost.

import { useSyncExternalStore } from 'react'
import { useLiveQuery } from '../db/live'
import { db } from '../db/db'
import { getSettings } from '../db/settings'
import type { Question } from '../content/schema'
import type { Response as Response_ } from '../engine/marking'
import { buildAsk, type AskExtras } from './build'
import { isFamilyId, parseFamily, saveFamily, type ParsedFamily } from './family'
import { refreshTags } from './tags'
import type { AskRow, ClaudeSolution, FamilyRow, HisSolution, Lesson, SolutionMethod } from './types'

const API = 'https://api.github.com'
const MIN = 60_000
/** A chat stays awake 25 minutes after its last answer (WAIT in the solver's script); a little less, so nothing arrives as it leaves. */
const AWAKE = 23 * MIN
/** Questions for one chat (his rule); then the app calls the next one. The solver can't do that itself: an issue
 *  opened by a Claude chat starts no other chat. */
export const PER_CHAT = 25
/** No answer after this long: something is wrong (usually Claude's usage limit). */
export const LATE = 8 * MIN
const POLL_WAITING = 6_000
const POLL_LATE = 60_000
/** Cards follow the solution; after this long the app stops looking until he comes back. */
const CARDS_LATE = 20 * MIN
const FIRST_DAY = '2026-12-20T00:00:00Z'

class AskError extends Error {}

async function gh<T>(method: string, path: string, body?: unknown): Promise<T> {
  const { githubRepo, githubToken } = await getSettings()
  if (!githubToken) throw new AskError('Add your GitHub token in Settings first.')
  let res: Response
  try {
    res = await fetch(`${API}/repos/${githubRepo}${path}`, {
      method,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${githubToken}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    })
  } catch {
    throw new Error('No internet. The question will go when you are back online.')
  }
  if (res.ok) return (await res.json()) as T
  if (res.status === 401) throw new AskError('GitHub says the token is wrong or expired. Make a new one in Settings.')
  if (res.status === 403 || res.status === 404) {
    if (/rate limit|abuse|secondary/i.test(await res.text())) throw new Error('GitHub asked to slow down. Trying again in a minute.')
    throw new AskError('The GitHub token can’t open issues yet. On GitHub, give it "Issues: Read and write" for kagaku-content.')
  }
  throw new Error(`GitHub error ${res.status}`)
}

// ---------------------------------------------------------------------------- the queue

interface Issue {
  number: number
  state: string
  created_at: string
  body: string | null
  comments?: number
  pull_request?: unknown
}

const QUEUE = /<!-- kagaku-queue \{.*?\} -->/
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Issue number → last time a solution from it arrived here (that chat is awake). */
const heardFrom = new Map<number, number>()
const ANSWER = /<!-- kagaku-(solution|cards) -->/

async function openQueues(): Promise<Issue[]> {
  const all = await gh<Issue[]>('GET', '/issues?state=open&sort=created&direction=desc&per_page=30')
  return all.filter((i) => !i.pull_request && QUEUE.test(i.body ?? ''))
}

/** Is the chat of this queue still there? It opened just now, or it answered something lately. A chat that
 *  goes to sleep closes its queue, so this only matters when one broke off. */
async function awake(i: Issue): Promise<boolean> {
  const fresh = (at: number) => Date.now() - at < AWAKE
  if (fresh(Math.max(Date.parse(i.created_at), heardFrom.get(i.number) ?? 0))) return true
  // The app was opened anew, or the answers went to his other device: ask GitHub.
  const since = new Date(Date.now() - AWAKE).toISOString()
  const last = await gh<Comment[]>('GET', `/issues/${i.number}/comments?per_page=100&since=${encodeURIComponent(since)}`)
  const at = Math.max(0, ...last.filter((c) => ANSWER.test(c.body)).map((c) => Date.parse(c.created_at)))
  if (at) heardFrom.set(i.number, at)
  return fresh(at)
}

/** How many more questions this chat takes. */
async function roomIn(i: Issue): Promise<number> {
  if ((i.comments ?? 0) < PER_CHAT) return PER_CHAT - (i.comments ?? 0)
  let asked = 0
  for (let page = 1; ; page++) {
    const list = await gh<Comment[]>('GET', `/issues/${i.number}/comments?per_page=100&page=${page}`)
    asked += list.filter((c) => c.body.includes('<!-- kagaku-ask ')).length
    if (list.length < 100) return PER_CHAT - asked
  }
}

/** The queue whose chat is there and has room. A new one is called when there is none; it looks after the queues
 *  whose chat broke off, but not after a full one that is still being worked on. */
async function findQueue(count: number): Promise<{ queue: Issue; room: number }> {
  const alone: Issue[] = []
  for (const i of await openQueues()) {
    if (!(await awake(i))) {
      alone.push(i)
      continue
    }
    const room = await roomIn(i)
    if (room > 0) return { queue: i, room }
  }
  return { queue: await ring(alone, count), room: PER_CHAT }
}

/** Opens a new queue, which starts a new chat. It also covers the older open ones. */
async function ring(older: Issue[], count: number): Promise<Issue> {
  const more = older.map((i) => i.number)
  return gh<Issue>('POST', '/issues', {
    title: `Kagaku questions: ${count}`,
    body: `Sent from Kagaku. The questions are in the comments.\n\n<!-- kagaku-queue ${JSON.stringify({ v: 1, ...(more.length ? { more } : {}) })} -->`,
  })
}

// ---------------------------------------------------------------------------- sending

/** Remembers the question and sends it. Asking twice for the same question does nothing. */
export async function askClaude(shown: Question, extras: AskExtras = {}): Promise<void> {
  const { githubToken } = await getSettings()
  if (!githubToken) throw new AskError('Add your GitHub token in Settings first.')
  const pending = await db.asks.where('qid').equals(shown.id).toArray()
  if (pending.some((a) => a.status !== 'done')) return
  const id = newId('a')
  await db.asks.put({ id, qid: shown.id, at: Date.now(), status: 'sending', outbox: await buildAsk(id, shown, extras), rings: 0 })
  void flush()
}

const newId = (kind: string) => `${kind}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`

export interface ThaaliItem {
  q: Question
  response?: Response_
  timeMs?: number
}

/** Several questions with one message: they travel as one, and one chat answers them together. Returns the thaali's id. */
export async function sendThaali(items: ThaaliItem[], extras: Pick<AskExtras, 'note' | 'photos'>): Promise<string> {
  const { githubToken } = await getSettings()
  if (!githubToken) throw new AskError('Add your GitHub token in Settings first.')
  const busy = new Set((await db.asks.where('qid').anyOf(items.map((x) => x.q.id)).toArray()).filter((a) => a.status !== 'done').map((a) => a.qid))
  if (busy.size) throw new Error(busy.size === 1 ? 'Chachu is already working on one of these. Take it out, or wait for its answer.' : `Chachu is already working on ${busy.size} of these.`)
  const thaali = newId('t')
  const at = Date.now()
  // Built first and stored together: half a thaali never leaves.
  const rows: AskRow[] = []
  for (const [i, x] of items.entries()) {
    const id = newId('a')
    const outbox = await buildAsk(id, x.q, { response: x.response, timeMs: x.timeMs, ...(i === 0 && extras), thaali: { id: thaali, n: i + 1, of: items.length } })
    rows.push({ id, qid: x.q.id, at: at + i, status: 'sending', outbox, thaali, rings: 0 })
  }
  await db.asks.bulkPut(rows)
  void flush()
  return thaali
}

let flushing: Promise<void> | undefined

/** Sends everything that is still in the outbox, one question after the other. */
export function flush(): Promise<void> {
  flushing ??= send()
    .catch(() => {})
    .finally(() => (flushing = undefined))
  return flushing
}

async function send() {
  const rows = () => db.asks.where('status').equals('sending').sortBy('at')
  if (!(await rows()).length) return
  let queue: Issue | undefined
  let room = 0
  let thaali: string | undefined
  try {
    for (let list = await rows(); list.length; list = await rows()) {
      const a = list[0]
      // A thaali is never split between two chats.
      if (!queue || (room <= 0 && !(a.thaali && a.thaali === thaali))) ({ queue, room } = await findQueue(list.length))
      thaali = a.thaali
      room--
      while (a.outbox.length) {
        await gh('POST', `/issues/${queue.number}/comments`, { body: a.outbox[0] })
        a.outbox.shift()
        await db.asks.update(a.id, { outbox: a.outbox })
        if (list.length > 3) await wait(700) // GitHub dislikes bursts
      }
      // The chat may have closed the queue in the very moment the question arrived.
      const now = await gh<Issue>('GET', `/issues/${queue.number}`)
      if (now.state !== 'open') queue = await ring([now], list.length)
      await db.asks.update(a.id, { status: 'waiting', sentAt: Date.now(), rangAt: Date.now(), error: undefined })
      schedule(POLL_WAITING)
    }
  } catch (e) {
    await db.asks.where('status').equals('sending').modify({ error: (e as Error).message })
    if (!(e instanceof AskError)) setTimeout(() => void flush(), MIN)
  }
}

/** Calls a new chat for everything that is still waiting. */
export async function ringAgain(): Promise<void> {
  const list = await db.asks.where('status').equals('waiting').toArray()
  if (!list.length) return void flush()
  await ring(await openQueues(), list.length)
  await db.asks.bulkPut(list.map((a) => ({ ...a, rings: a.rings + 1, rangAt: Date.now() })))
  schedule(POLL_WAITING)
}

/** Forget a question that is still waiting (its answer is still shown if it comes). */
export async function cancelAsk(qid: string): Promise<void> {
  await db.asks.where('qid').equals(qid).delete()
}

// ---------------------------------------------------------------------------- receiving

interface Comment {
  body: string
  updated_at: string
  created_at: string
  issue_url: string
}

const SOLUTION = /<!-- kagaku-solution -->\s*```json\n([\s\S]*?)\n```/
const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined)
const texts = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

/** Only a drawing travels as a picture, never an address on the net. */
const drawing = (v: unknown) => (typeof v === 'string' && v.startsWith('data:image/svg+xml;base64,') ? v : undefined)

function parseHis(v: unknown): HisSolution | undefined {
  const x = (v ?? {}) as Record<string, unknown>
  const steps = texts(x.steps)
  const figure = drawing(x.figure)
  if (!steps.length && !figure) return undefined
  return { name: text(x.name) ?? 'Uttam ka tareeka', steps, figure, remark: text(x.remark) }
}

function parseLesson(v: unknown): Lesson | undefined {
  const x = (v ?? {}) as Record<string, unknown>
  const [title, body] = [text(x.title), text(x.text)]
  return title && body ? { title, text: body, figure: drawing(x.figure) } : undefined
}

export function parseSolution(body: string, at: number): ClaudeSolution | undefined {
  const m = body.match(SOLUTION)
  if (!m) return undefined
  let j: Record<string, unknown>
  try {
    j = JSON.parse(m[1])
  } catch {
    return undefined
  }
  if (typeof j.id !== 'string' || typeof j.qid !== 'string') return undefined
  const methods: SolutionMethod[] = (Array.isArray(j.methods) ? j.methods : []).map((x: Record<string, unknown>) => ({
    name: text(x.name) ?? 'Method',
    time: text(x.time),
    steps: texts(x.steps),
    new: text(x.new),
    limits: text(x.limits),
  }))
  return { id: j.id, qid: j.qid, tag: text(j.tag), at, answer: j.answer, agrees: typeof j.agrees === 'boolean' ? j.agrees : undefined, uses: texts(j.uses), methods, saved: text(j.saved), note: text(j.note), his: parseHis(j.his), lesson: parseLesson(j.lesson), thaali: text(j.thaali), place: typeof j.place === 'number' ? j.place : undefined, ...(j.more === true && { more: true }) }
}

/** Reads every comment since the last look. Returns how many solutions arrived. */
export async function poll(): Promise<number> {
  const cursor = await db.kv.get('ask-cursor')
  const since = (cursor?.value as string | undefined) ?? FIRST_DAY
  let arrived = 0
  for (let page = 1; page <= 50; page++) {
    const list = await gh<Comment[]>('GET', `/issues/comments?sort=updated&direction=asc&per_page=100&page=${page}&since=${encodeURIComponent(since)}`)
    const found: ClaudeSolution[] = []
    const families: [ParsedFamily, number][] = []
    for (const c of list) {
      const at = Date.parse(c.created_at)
      const s = parseSolution(c.body, at)
      const f = s ? undefined : parseFamily(c.body)
      if (!s && !f) continue
      if (s) found.push(s)
      if (f) families.push([f, at])
      const n = Number(c.issue_url.split('/').pop())
      heardFrom.set(n, Math.max(heardFrom.get(n) ?? 0, at))
    }
    if (found.length) {
      const known = await db.solutions.bulkGet(found.map((s) => s.id))
      arrived += known.filter((k) => !k).length
      await db.solutions.bulkPut(found)
      await db.asks.where('id').anyOf(found.map((s) => s.id)).modify((a) => {
        if (a.status !== 'done') a.cardsAt = Date.now()
        Object.assign(a, { status: 'done', outbox: [], error: undefined })
      })
      // New questions for the Bhatthi come only when he asked for them.
      for (const s of found) if (!s.more) await db.asks.update(s.id, { cardsAt: undefined })
    }
    for (const [f, at] of families) await saveFamily(f, at)
    if (list.length) await db.kv.put({ key: 'ask-cursor', value: list[list.length - 1].updated_at, at: Date.now() })
    if (list.length < 100) break
  }
  return arrived
}

// ---------------------------------------------------------------------------- in the background

let timer: ReturnType<typeof setTimeout> | undefined
let error: string | undefined
const listeners = new Set<() => void>()
const setError = (e?: string) => {
  if (e === error) return
  error = e
  listeners.forEach((l) => l())
}
export const useAskError = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => error,
  )

function schedule(ms: number) {
  clearTimeout(timer)
  timer = setTimeout(() => void tick(), ms)
}

async function tick() {
  const cardsComing = () => db.asks.filter((a) => !!a.cardsAt && Date.now() - a.cardsAt < CARDS_LATE).count()
  const waiting = await db.asks.where('status').equals('waiting').toArray()
  if (document.hidden || !(waiting.length || (await cardsComing()))) return
  let next = POLL_WAITING
  try {
    await poll()
    setError()
    const left = await db.asks.where('status').equals('waiting').toArray()
    if (!left.length) return (await cardsComing()) ? schedule(POLL_WAITING * 2) : undefined
    // A chat that never came (or stopped half-way) is called once more by itself, then he decides.
    const newest = Math.max(...left.map((a) => a.rangAt ?? a.at), ...heardFrom.values())
    // Ten questions with a lesson take their time.
    if (Date.now() - newest > (left.some((a) => a.thaali) ? 2 : 1) * LATE) {
      if (left.some((a) => a.rings === 0)) await ringAgain()
      else next = POLL_LATE
    }
  } catch (e) {
    setError((e as Error).message)
    next = POLL_LATE
  }
  schedule(next)
}

/** On start and whenever he comes back: send what is left, fetch what arrived (any device). */
export function startAsk(): () => void {
  let last = 0
  const wake = async (gap: number) => {
    if (document.hidden || Date.now() - last < gap) return
    last = Date.now()
    if (!(await getSettings()).githubToken) return
    void flush()
    void refreshTags().catch(() => {})
    // Only once he uses this: without "Issues" permission the token can't read comments.
    try {
      await poll()
    } catch {
      // Shown when he has something waiting.
    }
    schedule(POLL_WAITING)
  }
  const first = setTimeout(() => void wake(0), 5000)
  const onVis = () => void wake(20_000)
  const onOnline = () => void wake(0)
  document.addEventListener('visibilitychange', onVis)
  window.addEventListener('online', onOnline)
  return () => {
    clearTimeout(first)
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', onVis)
    window.removeEventListener('online', onOnline)
  }
}

// ---------------------------------------------------------------------------- for the screens

/** Says something itself, besides keeping his own solution. */
export const speaks = (s: ClaudeSolution) => !!(s.lesson || s.methods.length || s.uses.length || s.note || s.saved || s.agrees === false)

/** His own ways for this question, each once: sent again under the same name, the newer one counts. */
export function hisWays(sols: ClaudeSolution[]): HisSolution[] {
  return [...new Map(sols.flatMap((s) => (s.his ? [[s.his.name, s.his] as const] : []))).values()]
}

export function useAsk(qid: string | undefined): { ask?: AskRow; solution?: ClaudeSolution; his: HisSolution[]; family?: FamilyRow } | undefined {
  return useLiveQuery(async () => {
    if (!qid) return { his: [] }
    const [asks, sols, families] = await Promise.all([
      db.asks.where('qid').equals(qid).sortBy('at'),
      db.solutions.where('qid').equals(qid).sortBy('at'),
      db.families.where('qid').equals(qid).sortBy('at'),
    ])
    // More questions that he asked for on a Bhatthi question belong to the family of its PYQ.
    const own = isFamilyId(qid) && asks.length ? await db.families.get(asks.at(-1)!.id) : undefined
    const last = own ?? families.at(-1)
    const all = own ? [own] : families
    return {
      ask: asks.at(-1),
      solution: sols.filter(speaks).at(-1),
      his: hisWays(sols),
      family: last && { ...last, cards: all.flatMap((f) => f.cards), problems: all.flatMap((f) => f.problems) },
    }
  }, [qid])
}
