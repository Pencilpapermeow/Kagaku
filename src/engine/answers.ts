// The answer log in memory. It only grows, so after the first look only new answers are read.

import { db, type AttemptRow, type KagakuDB } from '../db/db'
import { onRevived } from '../db/health'
import { isEmpty, type Response } from './marking'
import { isDrillId } from './drillIds'

export type PyqStatus = 'right' | 'wrong'

export interface Answers {
  /** The latest real answer to each question (skips don't count). Partly right counts as wrong. */
  status: Map<string, PyqStatus>
  /** Right the last time it came, a skip counting as not right. */
  solved: Set<string>
  /** Chapter → stored questions he has met at least once. */
  met: Map<string, Set<string>>
  seen: Set<string>
  lastRight: Map<string, number>
}

interface State {
  answers: Answers
  /** Time of the latest real answer / of the latest row, per question. */
  statusAt: Map<string, number>
  solvedAt: Map<string, number>
  lastId: number
  count: number
  first?: Promise<void>
}

const fresh = (): State => ({
  answers: { status: new Map(), solved: new Set(), met: new Map(), seen: new Set(), lastRight: new Map() },
  statusAt: new Map(),
  solvedAt: new Map(),
  lastId: 0,
  count: 0,
})
const states = new WeakMap<KagakuDB, State>()
// A first reading that failed, or never ended, must not be waited for again.
onRevived(() => void states.delete(db))

function add(s: State, rows: AttemptRow[]) {
  const news = rows.filter((a) => a.id! > s.lastId)
  if (!news.length) return
  // New objects each time: the screens compare by identity.
  const a: Answers = { status: new Map(s.answers.status), solved: new Set(s.answers.solved), met: new Map(s.answers.met), seen: new Set(s.answers.seen), lastRight: new Map(s.answers.lastRight) }
  const copied = new Set<string>()
  for (const r of news) {
    s.lastId = Math.max(s.lastId, r.id!)
    s.count++
    a.seen.add(r.qid)
    if (r.correct) a.lastRight.set(r.qid, Math.max(a.lastRight.get(r.qid) ?? 0, r.at))
    if (r.at >= (s.solvedAt.get(r.qid) ?? 0)) {
      s.solvedAt.set(r.qid, r.at)
      if (r.correct) a.solved.add(r.qid)
      else a.solved.delete(r.qid)
    }
    if (!isEmpty(r.response as Response | undefined) && r.at >= (s.statusAt.get(r.qid) ?? 0)) {
      s.statusAt.set(r.qid, r.at)
      a.status.set(r.qid, r.correct ? 'right' : 'wrong')
    }
    if (r.qid.startsWith('g:') || r.qid.startsWith('p:') || isDrillId(r.qid)) continue
    if (!copied.has(r.chapter)) {
      copied.add(r.chapter)
      a.met.set(r.chapter, new Set(a.met.get(r.chapter)))
    }
    a.met.get(r.chapter)!.add(r.qid)
  }
  s.answers = a
}

export async function loadAnswers(): Promise<Answers> {
  const of = db
  let s = states.get(of)
  if (!s) states.set(of, (s = fresh()))
  const state = s
  // Several screens ask at the same moment on start: one reads, the others wait for it.
  await (state.first ??= of.attempts.toArray().then(
    (rows) => add(state, rows),
    (e: unknown) => {
      state.first = undefined
      throw e
    },
  ))
  const [rows, count] = await Promise.all([of.attempts.where(':id').above(state.lastId).toArray(), of.attempts.count()])
  add(state, rows)
  if (count < state.count) {
    // Rows went away (a backup was restored): start again from the whole log.
    states.set(of, fresh())
    return loadAnswers()
  }
  return state.answers
}

/** After a backup was restored: the log is another one. */
export const forgetAnswers = () => void states.delete(db)
